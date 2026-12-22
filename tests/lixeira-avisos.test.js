// Lixeira, registro de alterações, avisos, alertas do servidor, pedido para não receber mensagens e histórico por partes.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Banco } from "../server/db.js";
import { criarApp } from "../server/app.js";
import { criarAvisos } from "../server/avisos.js";
import { criarAlertas, esquecerConexao } from "../server/alertas.js";
import { FRASE_SAIR, comAvisoDeSaida, criarEvolution, criarResgate, pediuParaSair } from "../server/resgate.js";

const raiz = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const seed = join(raiz, "dados", "planos.json");
const DIA = 86_400_000;
const SEGUNDA_14H = new Date("2026-11-16T17:00:00Z");
const PDF = Buffer.from("%PDF-1.4\nRG");
const VIDAS = [0, 0, 0, 0, 1, 0, 0, 0, 0, 0];
const cotacao = (fone, cliente, extra = {}) => ({ fone, cliente, tipo: "PF", idades: "35", vidas: VIDAS, over: {}, planos: [{ id: "amil-prata", nome: "AMIL PRATA", enf: 300, apto: 400 }], mensagem: `Cotação de ${cliente}`, ...extra });
const contrato = (extra = {}) => ({ nome: "Maria Silva", fone: "34999990000", email: "", plano: "AMIL OURO", valor: 300, ativacao: "2026-12-01", ...extra });

function abrirBanco(t) {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-lix-"));
  const banco = new Banco(join(pasta, "c.db"), seed);
  t.after(() => { banco.fechar(); rmSync(pasta, { recursive: true, force: true }); });
  return banco;
}

async function subir(t) {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-lix-"));
  const banco = new Banco(join(pasta, "c.db"), seed);
  const app = criarApp({ banco, pastaPublica: join(raiz, "public"), pastaUploads: join(pasta, "u"), pastaBackups: join(pasta, "b"), env: { LOGIN_USUARIO: "chefe", LOGIN_SENHA: "senha-do-chefe" }, exigirLogin: true, sistema: { versao: async () => ({}) }, enviarEmail: null });
  const servidor = await new Promise((ok) => { const s = app.listen(0, "127.0.0.1", () => ok(s)); });
  t.after(() => new Promise((fim) => { servidor.closeAllConnections(); servidor.close(() => { banco.fechar(); rmSync(pasta, { recursive: true, force: true }); fim(); }); }));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  const entrar = async (usuario, senha) => (await fetch(base + "/login", { method: "POST", redirect: "manual", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ usuario, senha }) })).headers.getSetCookie()[0].split(";")[0];
  const pedir = async (cookie, rota, metodo = "GET", json) => {
    const r = await fetch(base + rota, { method: metodo, headers: { cookie, ...(json ? { "Content-Type": "application/json" } : {}) }, body: json && JSON.stringify(json) });
    return { status: r.status, dados: r.status === 204 ? null : await r.json().catch(() => null) };
  };
  const admin = await entrar("chefe", "senha-do-chefe");
  const criar = async (login, permissoes) => {
    const r = await pedir(admin, "/api/usuarios", "POST", { nome: `Corretor ${login}`, login, email: `${login}@exemplo.com`, senha: "senha-do-corretor", ...(permissoes ? { permissoes } : {}) });
    assert.equal(r.status, 201);
    return { id: r.dados.id, cookie: await entrar(login, "senha-do-corretor") };
  };
  return { banco, pedir, admin, criar };
}

test("lixeira: o contrato volta com os documentos e com a venda; depois de 30 dias sai de vez", (t) => {
  const banco = abrirBanco(t), u = banco.criarUsuario({ login: "ana", senhaHash: "x" });
  const { cotacao: c } = banco.salvarCotacao({ ...cotacao("34999990000", "Maria Silva"), usuarioId: u.id });
  const { contrato: k } = banco.venderCotacao(c.id, { ...contrato(), usuarioId: u.id });
  banco.guardarArquivoDoContrato(k.id, { nome: "rg.pdf", tipo: "application/pdf", dados: PDF });
  assert.equal(banco.obterCotacao(c.id).status, "Vendida");

  assert.equal(banco.excluirContrato(k.id, "Ana"), true);
  assert.equal(banco.obterContrato(k.id), null);
  assert.equal(banco.obterCotacao(c.id).status, "Em Negociação");
  const [l] = banco.listarLixeira([u.id]);
  assert.deepEqual([l.tipo, l.titulo, l.autor, l.arquivos], ["contrato", "Maria Silva", "Ana", 1]);

  banco.restaurarDaLixeira(l.id);
  assert.equal(banco.obterCotacao(c.id).status, "Vendida");
  const [doc] = banco.arquivosDosContratos([k.id]).get(k.id);
  assert.ok(banco.lerArquivoDoContrato(k.id, doc.id).dados.equals(PDF));
  assert.equal(banco.listarLixeira([u.id]).length, 0);

  banco.excluirContrato(k.id, "Ana");
  assert.equal(banco.limparLixeira(new Date(Date.now() + 29 * DIA)), 0);
  assert.equal(readdirSync(banco.pastaDocumentos).length, 1);
  assert.equal(banco.limparLixeira(new Date(Date.now() + 31 * DIA)), 1);
  assert.deepEqual(readdirSync(banco.pastaDocumentos), []);
});

test("lixeira pela API: só o dono vê e restaura; contrato repetido não volta; tudo fica no registro", async (t) => {
  const { pedir, admin, criar } = await subir(t), ana = await criar("ana"), joao = await criar("joao");
  const k = (await pedir(ana.cookie, "/api/contratos", "POST", contrato())).dados;
  assert.equal((await pedir(ana.cookie, `/api/contratos/${k.id}`, "DELETE")).status, 204);
  const [l] = (await pedir(ana.cookie, "/api/lixeira")).dados;
  assert.equal(l.podeMexer, true);
  assert.ok(!("usuarioId" in l));
  for (const outro of [joao.cookie, admin]) {
    assert.deepEqual((await pedir(outro, "/api/lixeira")).dados, []);
    assert.equal((await pedir(outro, `/api/lixeira/${l.id}/restaurar`, "POST")).status, 404);
    assert.equal((await pedir(outro, `/api/lixeira/${l.id}`, "DELETE")).status, 404);
  }
  // O mesmo contrato foi cadastrado de novo: restaurar repetiria.
  const novo = (await pedir(ana.cookie, "/api/contratos", "POST", contrato())).dados;
  assert.equal((await pedir(ana.cookie, `/api/lixeira/${l.id}/restaurar`, "POST")).status, 409);
  await pedir(ana.cookie, `/api/contratos/${novo.id}`, "DELETE");
  assert.equal((await pedir(ana.cookie, `/api/lixeira/${l.id}/restaurar`, "POST")).status, 200);
  assert.equal((await pedir(ana.cookie, "/api/contratos")).dados.length, 1);
  const [resto] = (await pedir(ana.cookie, "/api/lixeira")).dados;
  assert.equal((await pedir(ana.cookie, `/api/lixeira/${resto.id}`, "DELETE")).status, 204);

  assert.equal((await pedir(ana.cookie, "/api/registro")).status, 403);
  const registro = (await pedir(admin, "/api/registro")).dados;
  assert.deepEqual(registro.filter((r) => r.autor === "Corretor ana").map((r) => r.acao), ["Apagou de vez", "Restaurou", "Excluiu", "Cadastrou", "Excluiu", "Cadastrou"]);
  // Nome e telefone completos do cliente não aparecem para o administrador.
  const texto = JSON.stringify(registro);
  assert.ok(texto.includes("Maria S. (final 0000)"));
  assert.ok(!texto.includes("Maria Silva") && !texto.includes("34999990000"));
});

test("lixeira: quem só vê a tela não restaura, e quem não tem a tela nem vê o item", async (t) => {
  const { banco, pedir, admin, criar } = await subir(t), ana = await criar("ana");
  const k = (await pedir(ana.cookie, "/api/contratos", "POST", contrato())).dados;
  await pedir(ana.cookie, `/api/contratos/${k.id}`, "DELETE");
  const u = banco.obterUsuario(ana.id);
  const mudar = (contratos) => pedir(admin, `/api/usuarios/${ana.id}`, "PUT", { permissoes: { ...u.permissoes, contratos } });
  assert.equal((await mudar("ver")).status, 200);
  const [l] = (await pedir(ana.cookie, "/api/lixeira")).dados;
  assert.equal(l.podeMexer, false);
  assert.equal((await pedir(ana.cookie, `/api/lixeira/${l.id}/restaurar`, "POST")).status, 400);
  await mudar("nenhum");
  assert.deepEqual((await pedir(ana.cookie, "/api/lixeira")).dados, []);
});

test("avisos: aceite e documentos avisam o corretor, sem o nome completo; e-mail com falha não atrapalha", async (t) => {
  const banco = abrirBanco(t), emails = [], erro = console.error;
  console.error = () => {};
  t.after(() => { console.error = erro; });
  const ana = banco.criarUsuario({ login: "ana", email: "ana@exemplo.com", senhaHash: "x" }), chefe = banco.criarUsuario({ login: "chefe", perfil: "admin", senhaHash: "x" });
  const avisos = criarAvisos({ banco, enviarEmail: async (m) => { emails.push(m); throw new Error("sem rede"); } });
  const proposta = (usuarioId) => ({ token: "tok", docsNome: "", dados: { cliente: "Maria Silva", plano: { nome: "AMIL OURO" }, corretor: { usuarioId } } });
  avisos.aceitou(proposta(ana.id));
  avisos.concluiu(proposta(ana.id));
  avisos.aceitou(proposta(""));
  await new Promise((ok) => setImmediate(ok));
  const { itens, novos } = banco.listarAvisos(ana.id);
  assert.equal(novos, 2);
  assert.deepEqual(itens.map((a) => [a.tipo, a.alvo]), [["documentos", "tok"], ["aceite", "tok"]]);
  assert.equal(itens[1].texto, "Maria aceitou a proposta do plano AMIL OURO.");
  assert.equal(emails.length, 2);
  assert.ok(!JSON.stringify(emails).includes("Silva"));
  // Proposta sem dono: o aviso vai para o administrador.
  assert.equal(banco.listarAvisos(chefe.id).novos, 1);
  banco.marcarAvisosLidos(ana.id, itens[0].id);
  assert.equal(banco.listarAvisos(ana.id).novos, 0);
});

test("avisos pela API são de cada um", async (t) => {
  const { banco, pedir, admin, criar } = await subir(t), ana = await criar("ana");
  banco.criarAviso({ usuarioId: ana.id, tipo: "aceite", texto: "Maria aceitou." });
  const { dados } = await pedir(ana.cookie, "/api/avisos");
  assert.equal(dados.novos, 1);
  assert.equal((await pedir(admin, "/api/avisos")).dados.novos, 0);
  await pedir(admin, "/api/avisos/lidos", "POST", { ate: 9999 });
  assert.equal((await pedir(ana.cookie, "/api/avisos")).dados.novos, 1);
  assert.equal((await pedir(ana.cookie, "/api/avisos/lidos", "POST", { ate: "x" })).status, 400);
  assert.equal((await pedir(ana.cookie, "/api/avisos/lidos", "POST", { ate: dados.itens[0].id })).status, 204);
  assert.equal((await pedir(ana.cookie, "/api/avisos")).dados.novos, 0);
  // Limpar: apaga só os da própria pessoa, até o mais novo que ela viu; o que chegou depois fica.
  banco.criarAviso({ usuarioId: ana.id, tipo: "aceite", texto: "Pedro aceitou." });
  await pedir(admin, "/api/avisos/limpar", "POST", { ate: 9999 });
  assert.equal((await pedir(ana.cookie, "/api/avisos")).dados.itens.length, 2);
  assert.equal((await pedir(ana.cookie, "/api/avisos/limpar", "POST", {})).status, 400);
  assert.equal((await pedir(ana.cookie, "/api/avisos/limpar", "POST", { ate: dados.itens[0].id })).status, 204);
  const resto = (await pedir(ana.cookie, "/api/avisos")).dados;
  assert.deepEqual([resto.itens.map((a) => a.texto), resto.novos], [["Pedro aceitou."], 1]);
});

test("alertas: backup, disco e WhatsApp avisam uma vez por dia, e desconectar pelo botão não é queda", async (t) => {
  const banco = abrirBanco(t);
  const chefe = banco.criarUsuario({ login: "chefe", perfil: "admin", senhaHash: "x" }), ana = banco.criarUsuario({ login: "ana", nome: "Ana", senhaHash: "x" });
  let agora = new Date("2026-11-16T12:00:00Z"), livre = 50 * 1024 ** 3, situacao = { erro: null, erroExtra: null, faltando: 0, ultima: { quando: agora.toISOString() } };
  let estado = () => "open";
  const evolution = { estado: async (i) => { const e = estado(i); if (e === "fora") throw new Error("fora"); return { estado: e }; } };
  const alertas = criarAlertas({ banco, avisos: criarAvisos({ banco }), backup: { situacao: () => situacao }, evolution, espacoLivre: () => livre, relogio: () => agora });
  const textos = (u) => banco.listarAvisos(u.id).itens.map((a) => a.texto);
  await alertas.rodada();
  assert.deepEqual(textos(chefe), []);

  livre = 1024 ** 3;
  situacao = { ...situacao, erro: "sem espaço" };
  await alertas.rodada();
  await alertas.rodada();
  assert.equal(textos(chefe).length, 2);
  assert.ok(textos(chefe).some((x) => x.includes("restam 1 GB")) && textos(chefe).some((x) => x.includes("sem espaço")));
  assert.deepEqual(textos(ana), []);
  agora = new Date(agora.getTime() + DIA);
  await alertas.rodada();
  assert.equal(textos(chefe).length, 4);
  // Resolveu e voltou a falhar: avisa na hora.
  situacao = { ...situacao, erro: null, ultima: { quando: agora.toISOString() } };
  livre = 50 * 1024 ** 3;
  await alertas.rodada();
  livre = 1024 ** 3;
  await alertas.rodada();
  assert.equal(textos(chefe).length, 5);
  livre = 50 * 1024 ** 3;

  // Uma conferência sem conexão não basta; a segunda avisa, uma vez só.
  estado = (i) => (i.includes(ana.id) ? "close" : "open");
  await alertas.rodada();
  assert.equal(textos(ana).length, 0);
  await alertas.rodada();
  await alertas.rodada();
  await alertas.rodada();
  assert.equal(textos(ana).length, 1);
  assert.equal(textos(chefe).filter((x) => x.includes("WhatsApp de Ana")).length, 1);
  // Conectou e desconectou pelo botão: sem aviso.
  estado = () => "open";
  await alertas.rodada();
  esquecerConexao(banco, ana.id);
  estado = (i) => (i.includes(ana.id) ? "close" : "open");
  for (let i = 0; i < 3; i++) await alertas.rodada();
  assert.equal(textos(ana).length, 1);
  // O serviço fora do ar não vira "WhatsApp caiu" para cada login.
  estado = () => "fora";
  for (let i = 0; i < 3; i++) await alertas.rodada();
  assert.equal(textos(chefe).filter((x) => x.includes("Evolution API")).length, 1);
  assert.equal(textos(ana).length, 1);
});

test("SAIR: só a palavra sozinha conta, e a frase do fim não se repete", () => {
  for (const x of ["SAIR", "sair.", " Parar! ", "Não quero receber mais", "não quero mais receber mensagens", "stop"]) assert.equal(pediuParaSair(x), true, x);
  for (const x of ["quero sair do plano atual", "cancelar", "sair quando?", "", "não"]) assert.equal(pediuParaSair(x), false, x);
  assert.equal(comAvisoDeSaida("Oi", true), `Oi\n\n${FRASE_SAIR}`);
  assert.equal(comAvisoDeSaida("Oi", false), "Oi");
  assert.equal(comAvisoDeSaida("Oi, responda SAIR para parar", true), "Oi, responda SAIR para parar");
});

test("SAIR: quem recebeu a mensagem e respondeu sai das filas, com aviso; os demais não", async (t) => {
  const banco = abrirBanco(t), u = banco.criarUsuario({ login: "ana", nome: "Ana", senhaHash: "x" });
  banco.gravarConfigResgate(u.id, { ativo: true, avisarSair: true });
  const cotou = (fone, cliente) => {
    const { cotacao: c } = banco.salvarCotacao({ ...cotacao(fone, cliente), usuarioId: u.id });
    banco.db.prepare("UPDATE cotacoes SET criado_em = ? WHERE id = ?").run(new Date(SEGUNDA_14H.getTime() - 120 * DIA).toISOString(), c.id);
  };
  cotou("34999990001", "Maria Silva");
  let agora = SEGUNDA_14H, recebidas = [];
  const enviadas = [];
  const evolution = {
    estado: async () => ({ estado: "open", numero: "5534999990000" }), recebidas: async () => recebidas,
    enviarTexto: async (_i, numero, texto) => { enviadas.push({ numero, texto }); return { ok: true }; },
  };
  const resgate = criarResgate({ banco, env: {}, evolution, avisos: criarAvisos({ banco }), relogio: () => agora });
  await resgate.rodada();
  assert.equal(enviadas.length, 1);
  assert.ok(enviadas[0].texto.endsWith(FRASE_SAIR));

  const em = new Date(agora.getTime() + 60_000).toISOString();
  agora = new Date(agora.getTime() + 10 * 60_000);
  recebidas = [
    { id: "1", em, texto: "Sair", fones: ["34999990001"] },
    { id: "2", em, texto: "sair", fones: ["34988887777"] }, // nunca recebeu mensagem automática
    { id: "3", em, texto: "parar", fones: [] }, // o WhatsApp não informou o número
  ];
  await resgate.rodada();
  await resgate.rodada();
  assert.ok(banco.saidaDe(u.id, "34999990001"));
  assert.equal(banco.saidaDe(u.id, "34988887777"), null);
  const textos = banco.listarAvisos(u.id).itens.map((a) => a.texto);
  assert.equal(textos.length, 2);
  assert.ok(textos.some((x) => x.startsWith("Maria pediu para não receber")) && textos.some((x) => x.includes("não informou o número")));
  assert.equal(enviadas.length, 1);
});

test("SAIR pela API: o corretor marca, reenviar é recusado e voltar a receber libera", async (t) => {
  const { banco, pedir, criar } = await subir(t), ana = await criar("ana", { cotacao: "editar", historico: "editar", aceites: "editar", planos: "ver", documentos: "ver", contratos: "editar", financeiro: "editar", resgate: "editar", clientes: "editar", mensagens: "editar" });
  const { cotacao: c } = banco.salvarCotacao({ ...cotacao("34999990001", "Maria Silva"), usuarioId: ana.id });
  banco.db.prepare("UPDATE cotacoes SET criado_em = ? WHERE id = ?").run(new Date(Date.now() - 120 * DIA).toISOString(), c.id);
  banco.coletarResgates(new Date().toISOString());
  const [r] = (await pedir(ana.cookie, "/api/resgate")).dados.itens;
  assert.equal(r.saiuEm, null);
  const agir = (acao) => pedir(ana.cookie, `/api/resgate/${r.id}`, "PATCH", { acao });
  assert.ok((await agir("sair")).dados.saiuEm);
  assert.equal((await agir("reenviar")).status, 400);
  assert.equal(banco.proximoResgate(ana.id, new Date().toISOString()) ?? null, null);
  assert.equal((await agir("liberar")).dados.saiuEm, null);
  assert.equal((await agir("liberar")).status, 400);
  assert.equal((await pedir(ana.cookie, "/api/resgate/config", "PUT", { avisarSair: "sim" })).status, 400);
  assert.equal((await pedir(ana.cookie, "/api/resgate/config", "PUT", { avisarSair: true })).dados.avisarSair, true);
});

test("recebidas: ignora as enviadas e as de grupo, e acha o número de quem vem com código", async () => {
  const msg = (key, texto) => ({ key: { id: texto, fromMe: false, ...key }, messageTimestamp: 1_790_000_000, message: { conversation: texto } });
  const records = [
    msg({ remoteJid: "5534999990001@s.whatsapp.net" }, "a"), msg({ remoteJid: "5534999990001@s.whatsapp.net", fromMe: true }, "b"),
    msg({ remoteJid: "123@g.us" }, "c"), msg({ remoteJid: "999@lid", remoteJidAlt: "5534999990002@s.whatsapp.net" }, "d"), msg({ remoteJid: "999@lid" }, "e"),
  ];
  const evolution = criarEvolution({ EVOLUTION_URL: "http://127.0.0.1:1", EVOLUTION_API_KEY: "x" }, async () => new Response(JSON.stringify({ messages: { records } }), { status: 200, headers: { "Content-Type": "application/json" } }));
  const lidas = await evolution.recebidas("i", new Date(0), new Date());
  assert.deepEqual(lidas.map((m) => [m.texto, m.fones]), [["a", ["34999990001"]], ["d", ["34999990002"]], ["e", []]]);
});

test("histórico por partes: vêm os meses novos primeiro, e depois só o que mudou", async (t) => {
  const { banco, pedir, criar } = await subir(t), ana = await criar("ana"), joao = await criar("joao");
  const ids = [], gravar = banco.db.prepare("UPDATE cotacoes SET criado_em = ? WHERE id = ?");
  // Repete uma cotação de verdade, com outro código e outra data.
  const { cotacao: modelo } = banco.salvarCotacao({ ...cotacao("34999990000", "Cliente"), usuarioId: ana.id });
  const linha = banco.db.prepare("SELECT * FROM cotacoes WHERE id = ?").get(modelo.id), colunas = Object.keys(linha);
  banco.excluirCotacao(modelo.id);
  const inserir = banco.db.prepare(`INSERT INTO cotacoes (${colunas.join(", ")}) VALUES (${colunas.map(() => "?").join(", ")})`);
  banco.db.exec("BEGIN");
  for (let i = 0; i < 2400; i++) {
    const id = `c-parte-${i}`;
    inserir.run(...colunas.map((c) => (c === "id" ? id : c === "criado_em" ? `2026-0${1 + (i % 3)}-10T12:00:00.000Z` : linha[c])));
    ids.push(id);
  }
  banco.db.exec("COMMIT");
  const guardados = new Map(), itens = new Map();
  let voltas = 0, r;
  const pegar = async () => {
    const tem = [...guardados].map(([m, x]) => `${m}:${x}`).join(",");
    r = (await pedir(ana.cookie, `/api/cotacoes?partes=1&tem=${tem}`)).dados;
    for (const m of r.meses) if (m.itens) { guardados.set(m.mes, m.marca); itens.set(m.mes, m.itens); }
    return r.meses.filter((m) => m.itens).map((m) => m.mes);
  };
  do { await pegar(); voltas++; } while (r.faltam);
  assert.equal(voltas, 2);
  assert.equal([...itens.values()].flat().length, 2400);
  assert.ok(![...itens.values()].flat()[0].mensagem);
  // Nada mudou: nenhum mês volta. Mudou uma situação: só o mês dela.
  assert.deepEqual(await pegar(), []);
  banco.mudarStatus(ids[0], "Negativa");
  assert.deepEqual(await pegar(), ["2026-01"]);
  gravar.run("2026-02-11T12:00:00.000Z", ids[3]);
  assert.deepEqual((await pegar()).sort(), ["2026-01", "2026-02"]);
  assert.deepEqual((await pedir(joao.cookie, "/api/cotacoes?partes=1")).dados, { meses: [], faltam: false });
});

test("a página não repete nenhum id: dois iguais fazem uma tela mexer na outra", async () => {
  const { readFileSync } = await import("node:fs");
  const ids = [...readFileSync(join(raiz, "public", "index.html"), "utf8").matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), []);
});
