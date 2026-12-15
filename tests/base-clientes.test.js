// Base de Clientes: só administradores, com mensagem e ritmo próprios, pelo mesmo WhatsApp do Resgate.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Banco } from "../server/db.js";
import { criarApp } from "../server/app.js";
import { MAX_TENTATIVAS, criarResgate } from "../server/resgate.js";

const raiz = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const seed = join(raiz, "dados", "planos.json");
const MINUTO = 60_000;
// Segunda-feira, 16/11/2026, 14h em Brasília.
const SEGUNDA_14H = new Date("2026-11-16T17:00:00Z");

function evolutionFalsa(responder = () => ({ ok: true })) {
  const enviadas = [];
  return {
    enviadas,
    estado: async () => ({ estado: "open", numero: "5534999990000" }),
    conectar: async (instancia) => ({ qr: `QR-${instancia}`, codigo: "" }),
    desconectar: async () => {},
    enviarTexto: async (instancia, numero, texto) => {
      const r = responder(numero);
      if (r.ok) enviadas.push({ instancia, numero, texto });
      return r;
    },
  };
}

function montar(t, responder) {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-base-"));
  const banco = new Banco(join(pasta, "c.db"), seed);
  t.after(() => { banco.fechar(); rmSync(pasta, { recursive: true, force: true }); });
  const evolution = evolutionFalsa(responder), relogio = { agora: SEGUNDA_14H };
  const resgate = criarResgate({ banco, evolution, relogio: () => relogio.agora, sorteio: () => 0 });
  const passar = (minutos) => { relogio.agora = new Date(relogio.agora.getTime() + minutos * MINUTO); };
  const rodadas = async (n, minutos = 2) => { for (let i = 0; i < n; i++) { await resgate.rodada(); passar(minutos); } };
  return { pasta, banco, evolution, enviadas: evolution.enviadas, resgate, passar, rodadas };
}

test("nada sai com o envio desligado ou sem mensagem; ligado, cada cliente recebe uma vez", async (t) => {
  const { banco, enviadas, rodadas } = montar(t);
  const ana = banco.criarUsuario({ login: "ana", senhaHash: "x", perfil: "admin", nome: "Ana Souza" });
  banco.criarBaseCliente({ usuarioId: ana.id, cliente: "MARIA ALVES", fone: "34999990001" });
  banco.criarBaseCliente({ usuarioId: ana.id, cliente: "João", fone: "34999990002" });
  await rodadas(2);
  banco.gravarConfigBaseClientes(ana.id, { ativo: true });
  await rodadas(2);
  assert.equal(enviadas.length, 0);
  banco.gravarConfigBaseClientes(ana.id, { mensagem: "Oi, {nome}! Aqui é {corretor}." });
  await rodadas(5);
  assert.deepEqual(enviadas.map((e) => [e.numero, e.texto]), [["5534999990001", "Oi, Maria! Aqui é Ana Souza."], ["5534999990002", "Oi, João! Aqui é Ana Souza."]]);
  assert.ok(banco.listarBaseClientes(ana.id).every((c) => c.status === "enviado" && c.enviadoEm && c.mensagem));
});

test("quem não é administrador não envia pela Base de Clientes", async (t) => {
  const { banco, enviadas, rodadas } = montar(t);
  const bia = banco.criarUsuario({ login: "bia", senhaHash: "x", perfil: "usuario" });
  banco.criarBaseCliente({ usuarioId: bia.id, cliente: "Maria", fone: "34999990001" });
  banco.gravarConfigBaseClientes(bia.id, { ativo: true, mensagem: "Oi" });
  await rodadas(3);
  assert.equal(enviadas.length, 0);
});

test("respeita o limite do dia e o intervalo, mesmo colocando todos na fila de novo", async (t) => {
  const { banco, enviadas, resgate, passar, rodadas } = montar(t);
  const ana = banco.criarUsuario({ login: "ana", senhaHash: "x", perfil: "admin" });
  for (let i = 1; i <= 3; i++) banco.criarBaseCliente({ usuarioId: ana.id, cliente: `C${i}`, fone: `3499999000${i}` });
  banco.gravarConfigBaseClientes(ana.id, { ativo: true, mensagem: "Oi", limite: 2, intervaloMin: 10, intervaloMax: 10 });
  await resgate.rodada();
  passar(9);
  await resgate.rodada();
  assert.equal(enviadas.length, 1);
  passar(1);
  await rodadas(3, 10);
  assert.equal(enviadas.length, 2);
  assert.equal(banco.reenviarBaseClientes(ana.id), 2);
  await rodadas(3, 10);
  assert.equal(enviadas.length, 2);
  passar(24 * 60);
  await rodadas(2, 10);
  assert.equal(enviadas.length, 4);
});

test("com as duas filas cheias, o Resgate e a Base se revezam no mesmo intervalo", async (t) => {
  const { banco, enviadas, rodadas } = montar(t);
  const ana = banco.criarUsuario({ login: "ana", senhaHash: "x", perfil: "admin" });
  for (const n of [1, 2]) {
    banco.criarBaseCliente({ usuarioId: ana.id, cliente: `Base ${n}`, fone: `3499999000${n}` });
    const { cotacao } = banco.salvarCotacao({ fone: `3498888000${n}`, cliente: `Cot ${n}`, tipo: "PF", idades: "35", vidas: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0], over: {}, planos: [{ id: "p", nome: "P", enf: 1, apto: 2 }], mensagem: `m${n}`, usuarioId: ana.id });
    banco.db.prepare("UPDATE cotacoes SET criado_em = '2026-01-0' || ? || 'T12:00:00.000Z' WHERE id = ?").run(String(n), cotacao.id);
  }
  banco.gravarConfigBaseClientes(ana.id, { ativo: true, mensagem: "Oi" });
  await rodadas(5);
  assert.deepEqual(enviadas.map((e) => e.numero), ["5534988880001", "5534999990001", "5534988880002", "5534999990002"]);
});

test("falha certa tenta de novo e desiste; envio incerto não se repete", async (t) => {
  let vezes = 0;
  const { banco, rodadas } = montar(t, (numero) => { vezes++; return numero.endsWith("1") ? { ok: false, erro: "falhou" } : { ok: false, incerto: true }; });
  const ana = banco.criarUsuario({ login: "ana", senhaHash: "x", perfil: "admin" });
  const falha = banco.criarBaseCliente({ usuarioId: ana.id, cliente: "A", fone: "34999990001" });
  const incerto = banco.criarBaseCliente({ usuarioId: ana.id, cliente: "B", fone: "34999990002" });
  banco.gravarConfigBaseClientes(ana.id, { ativo: true, mensagem: "Oi" });
  await rodadas(8);
  assert.equal(vezes, MAX_TENTATIVAS + 1);
  assert.deepEqual([banco.obterBaseCliente(falha.id).status, banco.obterBaseCliente(falha.id).enviadoEm], ["erro", null]);
  assert.equal(banco.obterBaseCliente(incerto.id).status, "incerto");
});

test("importar atualiza quem já está na base, sem duplicar nem mexer no envio", (t) => {
  const { banco } = montar(t);
  const ana = banco.criarUsuario({ login: "ana", senhaHash: "x", perfil: "admin" });
  const criar = (cliente, fone) => banco.criarBaseCliente({ usuarioId: ana.id, cliente, fone });
  const a = criar("Maria", "34999990001"), b = criar("João da Silva", "34999990002");
  criar("Ana", "34999990003"); criar("José Lima", "34999990004"); criar("José Lima", "34999990005"); criar("Rui Reis", "34999990006");
  banco.marcarBaseCliente(a.id, { status: "enviado", enviadoEm: "2026-11-16T17:00:00.000Z", mensagem: "Oi" });
  const planilha = [
    { cliente: "Maria Alves", fone: "34999990001" }, // mesmo telefone: muda o nome
    { cliente: "JOAO DA  SILVA", fone: "34988880002" }, // mesmo nome completo: muda o telefone
    { cliente: "Ana", fone: "34988880003" }, // só o primeiro nome não identifica
    { cliente: "José Lima", fone: "34988880004" }, // dois com este nome na base
    { cliente: "Rui Reis", fone: "34999990006" }, { cliente: "Rui Reis", fone: "34988880006" }, // o antigo continua na planilha
  ];
  assert.deepEqual(banco.importarBaseClientes(ana.id, planilha), { novos: 3, atualizados: 2 });
  assert.deepEqual([banco.obterBaseCliente(a.id).cliente, banco.obterBaseCliente(a.id).status, banco.obterBaseCliente(a.id).enviadoEm], ["Maria Alves", "enviado", "2026-11-16T17:00:00.000Z"]);
  assert.equal(banco.obterBaseCliente(b.id).fone, "34988880002");
  assert.equal(banco.listarBaseClientes(ana.id).length, 9);
  // A mesma planilha outra vez não muda nada.
  assert.deepEqual(banco.importarBaseClientes(ana.id, planilha), { novos: 0, atualizados: 0 });
});

test("as rotas são só do administrador, e cada um vê só a própria base", async (t) => {
  const { pasta, banco, resgate, evolution } = montar(t);
  const SENHA = "senha-bem-comprida";
  const app = criarApp({ banco, pastaPublica: join(raiz, "public"), pastaUploads: join(pasta, "u"), pastaBackups: join(pasta, "b"), env: { LOGIN_USUARIO: "chefe", LOGIN_SENHA: SENHA }, exigirLogin: true, resgate });
  const servidor = await new Promise((ok) => { const s = app.listen(0, "127.0.0.1", () => ok(s)); });
  t.after(() => new Promise((fim) => { servidor.closeAllConnections(); servidor.close(fim); }));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  const entrar = async (usuario) => (await fetch(base + "/login", { method: "POST", redirect: "manual", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ usuario, senha: SENHA }) })).headers.get("set-cookie")?.split(";")[0];
  const pedir = async (cookie, metodo, rota, json) => {
    const r = await fetch(base + rota, { method: metodo, redirect: "manual", headers: { cookie, ...(json ? { "Content-Type": "application/json" } : {}) }, body: json ? JSON.stringify(json) : undefined });
    return { status: r.status, dados: await r.json().catch(() => null) };
  };
  const chefe = await entrar("chefe");
  for (const [login, perfil] of [["corretor1", "usuario"], ["gerente", "admin"]]) {
    assert.equal((await pedir(chefe, "POST", "/api/usuarios", { nome: "Pessoa de Teste", login, email: `${login}@exemplo.com`, senha: SENHA, perfil })).status, 201);
  }
  const comum = await entrar("corretor1"), gerente = await entrar("gerente");

  const c = await pedir(chefe, "POST", "/api/clientes", { cliente: "Maria", fone: "+55 (34) 99999-0001" });
  assert.deepEqual([c.status, c.dados.fone, c.dados.status, c.dados.usuarioId], [201, "34999990001", "pendente", undefined]);
  const rotaDoCliente = `/api/clientes/${c.dados.id}`;

  for (const [metodo, rota] of [["GET", "/api/clientes"], ["POST", "/api/clientes"], ["PUT", "/api/clientes/config"], ["POST", "/api/clientes/reenviar"], ["POST", "/api/clientes/importar"], ["GET", "/api/clientes/whatsapp"],
    ["POST", "/api/clientes/whatsapp/conectar"], ["POST", "/api/clientes/whatsapp/desconectar"], ["PUT", rotaDoCliente], ["PATCH", rotaDoCliente], ["DELETE", rotaDoCliente]]) {
    assert.equal((await pedir(comum, metodo, rota, metodo === "GET" ? undefined : {})).status, 403, `${metodo} ${rota}`);
  }
  assert.equal((await pedir(gerente, "GET", "/api/clientes")).dados.itens.length, 0);
  assert.equal((await pedir(gerente, "DELETE", rotaDoCliente)).status, 404);

  // Cadastro: nome e telefone com DDD, sem repetir o telefone na mesma base.
  assert.equal((await pedir(chefe, "POST", "/api/clientes", { cliente: "", fone: "34999990002" })).status, 400);
  assert.equal((await pedir(chefe, "POST", "/api/clientes", { cliente: "Z", fone: "99990002" })).status, 400);
  assert.match((await pedir(chefe, "POST", "/api/clientes", { cliente: "Z", fone: "34999990001" })).dados.erro, /já está na base, no nome de Maria/);
  assert.equal((await pedir(gerente, "POST", "/api/clientes", { cliente: "Z", fone: "34999990001" })).status, 201);
  assert.equal((await pedir(chefe, "PUT", rotaDoCliente, { cliente: "Maria Alves", fone: "34999990001" })).dados.cliente, "Maria Alves");

  // Planilha: quem já está na base é atualizado, e uma linha inválida não deixa nada pela metade.
  const importar = (clientes) => pedir(gerente, "POST", "/api/clientes/importar", { clientes });
  assert.deepEqual((await importar([{ cliente: "Outro nome", fone: "34999990001" }, { cliente: "Novo", fone: "(34) 99999-0007" }])).dados, { novos: 1, atualizados: 1 });
  assert.equal((await importar([{ cliente: "Certo", fone: "34999990008" }, { cliente: "Errado", fone: "123" }])).status, 400);
  assert.equal((await importar([])).status, 400);
  assert.deepEqual((await pedir(gerente, "GET", "/api/clientes")).dados.itens.map((c) => c.cliente).sort(), ["Novo", "Outro nome"]);

  // O envio só liga com mensagem, e ela não pode ser apagada com o envio ligado.
  const config = (json) => pedir(chefe, "PUT", "/api/clientes/config", json);
  assert.equal((await config({ ativo: true })).status, 400);
  assert.equal((await config({ limite: 0 })).status, 400);
  assert.equal((await config({ intervaloMin: 9, intervaloMax: 3 })).status, 400);
  assert.equal((await config({ mensagem: "Oi", ativo: true })).dados.ativo, true);
  assert.equal((await config({ mensagem: " " })).status, 400);

  const acao = (nome) => pedir(chefe, "PATCH", rotaDoCliente, { acao: nome });
  assert.equal((await acao("constructor")).status, 400);
  assert.equal((await acao("reenviar")).status, 400);
  assert.equal((await acao("cancelar")).dados.status, "cancelado");
  assert.equal((await acao("reenviar")).dados.status, "pendente");
  assert.equal((await pedir(chefe, "GET", "/api/clientes/whatsapp")).dados.estado, "open");
  assert.equal((await pedir(chefe, "DELETE", rotaDoCliente)).status, 204);
  assert.equal(evolution.enviadas.length, 0);
});
