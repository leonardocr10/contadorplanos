// Base de Clientes: começa liberada só para administradores, com mensagem e ritmo próprios, pelo mesmo WhatsApp do Resgate.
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
  return { pasta, banco, evolution, enviadas: evolution.enviadas, resgate, relogio, passar, rodadas };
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

test("sem acesso à tela, nada sai pela Base de Clientes; liberada, sai", async (t) => {
  const { banco, enviadas, rodadas } = montar(t);
  const bia = banco.criarUsuario({ login: "bia", senhaHash: "x", perfil: "usuario" });
  banco.criarBaseCliente({ usuarioId: bia.id, cliente: "Maria", fone: "34999990001" });
  banco.gravarConfigBaseClientes(bia.id, { ativo: true, mensagem: "Oi" });
  await rodadas(3);
  assert.equal(enviadas.length, 0);
  banco.alterarAcessoDoUsuario(bia.id, { permissoes: { clientes: "editar" } });
  await rodadas(3);
  assert.equal(enviadas.length, 1);
});

test("respeita o limite do dia e o intervalo, mesmo colocando todos na fila de novo", async (t) => {
  const { banco, enviadas, resgate, relogio, passar, rodadas } = montar(t);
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
  // No dia seguinte, às 9h, o limite já zerou: não espera completar 24 horas do último envio.
  relogio.agora = new Date("2026-11-17T12:00:00Z");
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

test("envio sem confirmação: o sistema confere sozinho e só repete quando a mensagem não saiu", async (t) => {
  let vezes = 0, saiu = true;
  const perguntas = [];
  const { banco, evolution, resgate, passar } = montar(t, () => { vezes++; return { ok: false, incerto: true }; });
  evolution.mensagemSaiu = async (...dados) => { perguntas.push(dados); if (saiu instanceof Error) throw saiu; return saiu; };
  const ana = banco.criarUsuario({ login: "ana", senhaHash: "x", perfil: "admin" });
  const c = banco.criarBaseCliente({ usuarioId: ana.id, cliente: "Maria", fone: "34999990001" });
  banco.gravarConfigBaseClientes(ana.id, { ativo: true, mensagem: "Oi, {nome}!" });
  const ver = () => { const x = banco.obterBaseCliente(c.id); return [x.status, x.tentativas, vezes]; };
  const depois = async (minutos) => { passar(minutos); await resgate.rodada(); return ver(); };
  const deNovo = () => banco.marcarBaseCliente(c.id, { status: "pendente", enviadoEm: null, tentativas: 0 });

  // Saiu: vira enviada, com a data do envio.
  assert.deepEqual(await depois(0), ["incerto", 0, 1]);
  assert.match(banco.obterBaseCliente(c.id).erro, /confere sozinho/);
  assert.deepEqual(await depois(2), ["incerto", 0, 1]);
  assert.equal(perguntas.length, 0);
  assert.deepEqual(await depois(1), ["enviado", 0, 1]);
  assert.deepEqual(perguntas, [["cotador-" + ana.id, "5534999990001", "Oi, Maria!", SEGUNDA_14H.toISOString()]]);
  assert.deepEqual([banco.obterBaseCliente(c.id).enviadoEm, banco.obterBaseCliente(c.id).erro], [SEGUNDA_14H.toISOString(), ""]);

  // Não saiu: depois de 10 minutos volta para a fila e é enviada de novo, uma vez só.
  deNovo(); saiu = false;
  assert.deepEqual(await depois(1), ["incerto", 0, 2]);
  assert.deepEqual(await depois(9), ["incerto", 0, 2]);
  assert.deepEqual(await depois(1), ["incerto", 1, 3]);
  assert.deepEqual(await depois(30), ["incerto", 1, 3]);
  assert.match(banco.obterBaseCliente(c.id).erro, /Confira na conversa/);

  // Não dá para saber, ou a Evolution fora do ar: fica para conferir, sem repetir.
  for (saiu of [null, new Error("fora do ar")]) {
    deNovo();
    const antes = vezes;
    await depois(1);
    assert.deepEqual(await depois(30), ["incerto", 0, antes + 1]);
  }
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

// Cotação e contrato com data escolhida, direto no banco.
const cotar = (banco, dono, fone, em, status = "Enviada") => banco.db.prepare("INSERT INTO cotacoes (id, usuario_id, fone, cliente, criado_em, tipo, uf, municipio, idades, vidas, overrides, planos, mensagem, status) VALUES (?,?,?,'X',?,'pf','','','','[]','{}','[{\"nome\":\"Plano A\"}]','',?)")
  .run(`c${Math.random()}`, dono, fone, em, status);
const contratar = (banco, dono, fone, em) => banco.db.prepare("INSERT INTO contratos (id, usuario_id, nome, fone, email, plano, valor, ativacao, criado_em) VALUES (?,?,'X',?,'','Plano B',1,'2026-11-20',?)").run(`k${Math.random()}`, dono, fone, em);

test("resultado: só as cotações e os contratos do próprio login, em até 30 dias depois da mensagem", (t) => {
  const { banco } = montar(t);
  const ana = banco.criarUsuario({ login: "ana", senhaHash: "x", perfil: "admin" }), bia = banco.criarUsuario({ login: "bia", senhaHash: "x", perfil: "usuario" });
  const AGORA = new Date("2026-12-28T12:00:00Z"), ENVIO = "2026-11-16T17:00:00.000Z";
  const casos = {
    sem_retorno: () => {}, cotou: (f) => cotar(banco, ana.id, f, "2026-11-20T12:00:00.000Z"),
    vendido: (f) => { cotar(banco, ana.id, f, "2026-11-20T12:00:00.000Z"); contratar(banco, ana.id, f, "2026-12-27T12:00:00.000Z"); },
    negativa: (f) => cotar(banco, ana.id, f, "2026-11-20T12:00:00.000Z", "Negativa"),
    atendimento: (f) => cotar(banco, ana.id, f, "2026-12-20T12:00:00.000Z"), // depois dos 30 dias
    deOutroLogin: (f) => { cotar(banco, bia.id, f, "2026-11-20T12:00:00.000Z"); contratar(banco, bia.id, f, "2026-11-21T12:00:00.000Z"); },
    negativaAntiga: (f) => cotar(banco, ana.id, f, "2026-11-01T12:00:00.000Z", "Negativa"),
  };
  const ids = {};
  Object.entries(casos).forEach(([nome, preparar], i) => {
    const c = banco.criarBaseCliente({ usuarioId: ana.id, cliente: nome, fone: `3499999000${i}` });
    ids[nome] = c.id;
    banco.marcarBaseCliente(c.id, { status: "enviado", enviadoEm: ENVIO });
    preparar(c.fone);
  });
  const tipos = () => Object.fromEntries(banco.comResultado(ana.id, banco.listarBaseClientes(ana.id), AGORA).map((c) => [c.cliente, c.resultado.tipo]));
  assert.deepEqual(tipos(), { sem_retorno: "sem_retorno", cotou: "cotou", vendido: "vendido", negativa: "negativa", atendimento: "atendimento", deOutroLogin: "sem_retorno", negativaAntiga: "sem_retorno" });

  // Prazo menor: a cotação de 4 dias depois deixa de ser resultado da mensagem. Maior: a de 34 dias depois passa a ser.
  banco.gravarConfigBaseClientes(ana.id, { prazoDias: 2 });
  assert.deepEqual([tipos().cotou, tipos().vendido, tipos().negativa], ["atendimento", "atendimento", "sem_retorno"]);
  banco.gravarConfigBaseClientes(ana.id, { prazoDias: 60 });
  assert.equal(tipos().atendimento, "cotou");
  banco.gravarConfigBaseClientes(ana.id, { prazoDias: 30 });

  // Enviar de novo: só quem está sem retorno. Marcado à mão também fica de fora.
  banco.marcarCotou(ids.negativaAntiga, "2026-12-01T12:00:00.000Z");
  assert.equal(tipos().negativaAntiga, "cotou");
  assert.equal(banco.reenviarBaseClientes(ana.id, AGORA), 2);
  assert.deepEqual(banco.listarBaseClientes(ana.id).filter((c) => c.status === "pendente").map((c) => c.cliente).sort(), ["deOutroLogin", "sem_retorno"]);
});

test("quem está em negociação ou comprou há pouco não recebe; com a cotação Negativa, recebe", async (t) => {
  const { banco, enviadas, rodadas } = montar(t);
  const ana = banco.criarUsuario({ login: "ana", senhaHash: "x", perfil: "admin" });
  for (const [i, nome] of ["Aberta", "Comprou", "Negativa", "Comprou faz tempo"].entries()) banco.criarBaseCliente({ usuarioId: ana.id, cliente: nome, fone: `3499999000${i}` });
  cotar(banco, ana.id, "34999990000", "2026-11-10T12:00:00.000Z", "Em Negociação");
  contratar(banco, ana.id, "34999990001", "2026-11-10T12:00:00.000Z");
  cotar(banco, ana.id, "34999990002", "2026-11-10T12:00:00.000Z", "Negativa");
  contratar(banco, ana.id, "34999990003", "2026-01-10T12:00:00.000Z");
  banco.gravarConfigBaseClientes(ana.id, { ativo: true, mensagem: "Oi" });
  await rodadas(6);
  assert.deepEqual(enviadas.map((e) => e.numero), ["5534999990002", "5534999990003"]);
});

test("sem retorno, a mensagem se repete depois de 6 meses; quem cotou ou foi cancelado não recebe", async (t) => {
  const { banco, enviadas, rodadas, passar } = montar(t);
  const ana = banco.criarUsuario({ login: "ana", senhaHash: "x", perfil: "admin" });
  banco.gravarConfigResgate(ana.id, { ativo: false }); // a cotação aberta entraria no Resgate
  const [quieto, cotou, cancelado] = ["Quieto", "Cotou", "Cancelado"].map((cliente, i) => banco.criarBaseCliente({ usuarioId: ana.id, cliente, fone: `3499999000${i}` }));
  banco.gravarConfigBaseClientes(ana.id, { ativo: true, mensagem: "Oi" });
  await rodadas(4);
  assert.equal(enviadas.length, 3);
  cotar(banco, ana.id, cotou.fone, "2026-11-20T12:00:00.000Z", "Em Negociação");
  banco.marcarBaseCliente(cancelado.id, { status: "cancelado" });
  // 14/05/2027 (sexta): ainda não fez 6 meses. 17/05/2027 (segunda): fez.
  passar(179 * 24 * 60);
  await rodadas(3);
  assert.equal(enviadas.length, 3);
  passar(3 * 24 * 60);
  banco.gravarConfigBaseClientes(ana.id, { repetirMeses: 0 });
  await rodadas(2);
  assert.equal(enviadas.length, 3);
  banco.gravarConfigBaseClientes(ana.id, { repetirMeses: 6, mensagem: "Oi de novo" });
  await rodadas(4);
  assert.deepEqual(enviadas.slice(3).map((e) => [e.numero, e.texto]), [["5534999990000", "Oi de novo"]]);
  assert.ok(banco.obterBaseCliente(quieto.id).enviadoEm.startsWith("2027-05-17"));
});

test("do Resgate para a Base: 30 dias depois sai de lá, espera 3 meses e entra na fila, menos quem comprou", async (t) => {
  const { banco, enviadas, resgate, passar, rodadas } = montar(t);
  const DIAS = 24 * 60, ana = banco.criarUsuario({ login: "ana", senhaHash: "x", perfil: "admin" }), bia = banco.criarUsuario({ login: "bia", senhaHash: "x", perfil: "usuario" });
  const nomes = ["Sumiu", "Comprou", "Já na base", "Cancelado", "Cotou de novo", "Comprou depois", "Apagado"];
  const fone = (nome) => `3499999000${nomes.indexOf(nome)}`;
  for (const u of [ana, bia]) {
    banco.gravarConfigResgate(u.id, { limite: 200, intervaloMin: 1, intervaloMax: 1 });
    for (const n of nomes) cotar(banco, u.id, fone(n), "2026-06-01T12:00:00.000Z"); // cotação aberta, como quase toda do Resgate
  }
  banco.criarBaseCliente({ usuarioId: ana.id, cliente: "Nome da base", fone: fone("Já na base") });
  banco.marcarBaseCliente(banco.criarBaseCliente({ usuarioId: ana.id, cliente: "Cancelado", fone: fone("Cancelado") }).id, { status: "cancelado" });
  await rodadas(10);
  assert.equal(enviadas.length, 14);
  enviadas.length = 0;
  banco.gravarConfigBaseClientes(ana.id, { ativo: true, mensagem: "Oi da base" });
  contratar(banco, ana.id, fone("Comprou"), "2026-11-20T12:00:00.000Z");
  cotar(banco, ana.id, fone("Cotou de novo"), "2026-12-10T12:00:00.000Z");
  const naBase = () => Object.fromEntries(banco.listarBaseClientes(ana.id).map((c) => [c.fone, c.status]));
  banco.marcarBaseCliente(banco.baseClientePorFone(ana.id, fone("Já na base")).id, { status: "cancelado" }); // não sai antes da hora neste teste
  passar(29 * DIAS);
  resgate.coletar();
  assert.equal(Object.keys(naBase()).length, 2);
  banco.marcarBaseCliente(banco.baseClientePorFone(ana.id, fone("Já na base")).id, { status: "enviado", enviadoEm: "2026-10-01T12:00:00.000Z" });

  // 30 dias: sai do Resgate e espera na base. Quem cotou há pouco e quem comprou continuam lá; sem a tela, ninguém sai.
  passar(1 * DIAS);
  resgate.coletar();
  assert.deepEqual(naBase(), { [fone("Sumiu")]: "aguardando", [fone("Já na base")]: "aguardando", [fone("Cancelado")]: "cancelado", [fone("Comprou depois")]: "aguardando", [fone("Apagado")]: "aguardando" });
  assert.equal(banco.baseClientePorFone(ana.id, fone("Já na base")).cliente, "Nome da base");
  assert.deepEqual(banco.listarResgates(ana.id).map((r) => r.fone).sort(), [fone("Comprou"), fone("Cotou de novo")]);
  assert.equal(banco.listarResgates(bia.id).length, 7);
  assert.equal(banco.listarBaseClientes(bia.id).length, 0);
  banco.excluirBaseCliente(banco.baseClientePorFone(ana.id, fone("Apagado")).id);
  contratar(banco, ana.id, fone("Comprou depois"), "2026-12-20T12:00:00.000Z");
  await rodadas(3);
  assert.equal(enviadas.length, 0);

  // A cotação nova também completa 30 dias; o excluído não volta.
  passar(30 * DIAS);
  resgate.coletar();
  assert.equal(naBase()[fone("Cotou de novo")], "aguardando");
  assert.equal(naBase()[fone("Apagado")], undefined);

  // 16/12 + 3 meses = 16/03/2027. Quem comprou na espera não recebe, e a cotação antiga não segura a mensagem.
  passar(59 * DIAS); // 15/03/2027
  await rodadas(3);
  assert.equal(enviadas.length, 0);
  passar(1 * DIAS);
  await rodadas(8);
  assert.deepEqual(enviadas.map((e) => [e.numero, e.texto]).sort(), [["55" + fone("Sumiu"), "Oi da base"], ["55" + fone("Já na base"), "Oi da base"]]);
  assert.equal(banco.comResultado(ana.id, [banco.baseClientePorFone(ana.id, fone("Sumiu"))], new Date("2027-03-20T12:00:00Z"))[0].resultado.tipo, "sem_retorno");
  // Ninguém volta para o Resgate.
  assert.ok(!banco.listarResgates(ana.id).some((r) => r.fone === fone("Sumiu")));

  // Parâmetros: sem espera, entra logo na fila; com 0 dias, ninguém sai do Resgate.
  assert.equal(naBase()[fone("Cotou de novo")], "aguardando");
  banco.gravarConfigBaseClientes(ana.id, { resgateMeses: 0 });
  resgate.coletar();
  assert.equal(naBase()[fone("Cotou de novo")], "pendente");
  banco.alterarAcessoDoUsuario(bia.id, { permissoes: { clientes: "editar" } });
  banco.gravarConfigResgate(bia.id, { baseDias: 0 });
  resgate.coletar();
  assert.equal(banco.listarBaseClientes(bia.id).length, 0);
  banco.gravarConfigResgate(bia.id, { baseDias: 10 });
  resgate.coletar();
  assert.equal(banco.listarBaseClientes(bia.id).length, 7);
});

test("as rotas começam só do administrador, seguem a permissão da tela, e cada um vê só a própria base", async (t) => {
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
  // Liberado para ver: consulta, sem alterar. Para editar: usa a própria base, sem alcançar a dos outros.
  const corretor = (await pedir(chefe, "GET", "/api/usuarios")).dados.find((u) => u.login === "corretor1");
  const liberar = (nivel) => pedir(chefe, "PUT", `/api/usuarios/${corretor.id}`, { permissoes: { ...corretor.permissoes, clientes: nivel } });
  assert.equal(corretor.permissoes.clientes, "nenhum");
  assert.equal((await liberar("ver")).status, 200);
  assert.deepEqual((await pedir(comum, "GET", "/api/clientes")).dados.itens, []);
  assert.equal((await pedir(comum, "POST", "/api/clientes", { cliente: "Z", fone: "34999990001" })).status, 403);
  assert.equal((await liberar("editar")).status, 200);
  assert.equal((await pedir(comum, "POST", "/api/clientes", { cliente: "Z", fone: "34999990001" })).status, 201);
  assert.equal((await pedir(comum, "PATCH", rotaDoCliente, { acao: "cancelar" })).status, 404);
  assert.equal((await liberar("nenhum")).status, 200);
  assert.equal((await pedir(comum, "GET", "/api/clientes")).status, 403);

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
  assert.equal((await config({ repetirMeses: 25 })).status, 400);
  assert.equal((await config({ repetirMeses: 3 })).dados.repetirMeses, 3);
  assert.equal((await config({ prazoDias: 0 })).status, 400);
  assert.deepEqual((({ prazoDias, repetirMeses }) => [prazoDias, repetirMeses])((await config({ prazoDias: 45 })).dados), [45, 3]);
  assert.equal((await config({ mensagem: "Oi", ativo: true })).dados.ativo, true);
  assert.equal((await config({ mensagem: " " })).status, 400);

  const acao = (nome) => pedir(chefe, "PATCH", rotaDoCliente, { acao: nome });
  assert.equal((await acao("constructor")).status, 400);
  assert.equal((await acao("reenviar")).status, 400);
  assert.equal((await acao("cancelar")).dados.status, "cancelado");
  assert.equal((await acao("reenviar")).dados.status, "pendente");
  // Marcar Cotou à mão: só depois da mensagem, e quem cotou não volta para a fila.
  assert.equal((await acao("cotou")).status, 400);
  banco.marcarBaseCliente(c.dados.id, { status: "enviado", enviadoEm: new Date(Date.now() - 1000).toISOString() });
  assert.deepEqual((({ tipo, marcado }) => [tipo, marcado])((await acao("cotou")).dados.resultado), ["cotou", true]);
  assert.match((await acao("reenviar")).dados.erro, /em negociação ou comprou/);
  assert.equal((await acao("desmarcar")).dados.resultado.tipo, "sem_retorno");
  assert.equal((await acao("desmarcar")).status, 400);
  assert.equal((await pedir(chefe, "GET", "/api/clientes/whatsapp")).dados.estado, "open");
  assert.equal((await pedir(chefe, "DELETE", rotaDoCliente)).status, 204);
  assert.equal(evolution.enviadas.length, 0);
});
