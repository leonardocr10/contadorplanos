// Avisos no sino de que o cliente abriu a proposta ou respondeu uma mensagem automática.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Banco } from "../server/db.js";
import { criarAppPublica } from "../server/publico.js";
import { criarAvisos } from "../server/avisos.js";
import { criarEvolution, criarResgate } from "../server/resgate.js";

const raiz = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const MINUTO = 60_000, DIA = 86_400_000;
const proposta = (dono, plano = "AMIL PRATA", cliente = "Maria Silva") => ({ cliente, corretor: { usuarioId: dono, nome: "Ana", fone: "" }, plano: { nome: plano }, vidas: [1] });

function abrir(t) {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-avi-")), banco = new Banco(join(pasta, "c.db"), join(raiz, "dados", "planos.json"));
  t.after(() => { banco.fechar(); rmSync(pasta, { recursive: true, force: true }); });
  return { pasta, banco, textos: (u) => banco.listarAvisos(u.id).itens.map((a) => a.texto) };
}

test("proposta aberta: um aviso por visita do cliente, mesmo com vários planos, e outro se ele volta depois", (t) => {
  const { banco } = abrir(t), ana = banco.criarUsuario({ login: "ana", senhaHash: "x" }), joao = banco.criarUsuario({ login: "joao", senhaHash: "x" });
  const [a, b] = banco.salvarPropostas([proposta(ana.id), proposta(ana.id, "AMIL OURO")], "34999990001");
  const [outroCliente] = banco.salvarPropostas([proposta(ana.id, "AMIL PRATA", "Carlos")], "34999990002");
  const [doJoao] = banco.salvarPropostas([proposta(joao.id)], "34999990001");
  const inicio = Date.now(), em = (horas) => new Date(inicio + horas * 3_600_000);
  assert.equal(banco.verProposta(a, em(0)), true);
  assert.equal(banco.verProposta(a, em(0.1)), false);
  assert.equal(banco.verProposta(b, em(1)), false);
  assert.equal(banco.verProposta(outroCliente, em(1)), true);
  assert.equal(banco.verProposta(doJoao, em(1)), true);
  assert.equal(banco.verProposta(a, em(14)), true);
  // Depois do aceite, abrir a página é para mandar os documentos.
  banco.aceitarProposta(a, "Enfermaria", 300, { fone: "34999990001" });
  assert.equal(banco.verProposta(a, em(48)), false);
  assert.equal(banco.verProposta("naoexiste-Amil", em(0)), false);
});

test("proposta aberta pela página: avisa o dono só no sino; o corretor com o sistema aberto não conta", async (t) => {
  const { banco, pasta, textos } = abrir(t), ana = banco.criarUsuario({ login: "ana", senhaHash: "x", email: "ana@exemplo.com" });
  const emails = [], avisos = criarAvisos({ banco, enviarEmail: async (m) => { emails.push(m); } });
  const app = criarAppPublica({ banco, pastaPublica: join(raiz, "public"), pastaUploads: join(pasta, "u"), avisos });
  const servidor = await new Promise((ok) => { const s = app.listen(0, "127.0.0.1", () => ok(s)); });
  t.after(() => { servidor.closeAllConnections(); servidor.close(); });
  const [token] = banco.salvarPropostas([proposta(ana.id)], "34999990001");
  const aberta = (qual, headers = {}) => fetch(`http://127.0.0.1:${servidor.address().port}/p/${qual}/aberta`, { method: "POST", headers }).then((r) => r.status);
  assert.equal(await aberta(token, { cookie: "outro=1; cotador_sessao=abc" }), 204);
  assert.equal(await aberta("naoexiste-Amil"), 204);
  assert.deepEqual(textos(ana), []);
  assert.equal(await aberta(token), 204);
  assert.equal(await aberta(token), 204);
  assert.deepEqual(textos(ana), ["Maria abriu a proposta do plano AMIL PRATA."]);
  assert.equal(banco.listarAvisos(ana.id).itens[0].alvo, "34999990001");
  assert.equal(emails.length, 0);
});

test("resposta: só a primeira depois de cada mensagem automática vira aviso, e o texto não é guardado", async (t) => {
  const { banco, textos } = abrir(t), ana = banco.criarUsuario({ login: "ana", nome: "Ana", senhaHash: "x" });
  const inicio = new Date("2026-11-14T15:00:00Z"); // sábado: nada é enviado, só lido
  const cliente = banco.criarBaseCliente({ usuarioId: ana.id, cliente: "Maria Silva", fone: "34999990001" });
  const mudo = banco.criarBaseCliente({ usuarioId: ana.id, cliente: "Paulo", fone: "34999990002" });
  const enviar = (c, quando) => banco.marcarBaseCliente(c.id, { status: "enviado", enviadoEm: new Date(quando).toISOString() });
  enviar(cliente, inicio); enviar(mudo, inicio.getTime() - 40 * DIA);
  let agora = inicio, recebidas = [];
  const evolution = { estado: async () => ({ estado: "open" }), recebidas: async () => recebidas, enviarTexto: async () => ({ ok: true }) };
  const resgate = criarResgate({ banco, env: {}, evolution, avisos: criarAvisos({ banco }), relogio: () => agora });
  const chegou = async (minutos, mensagens) => {
    agora = new Date(inicio.getTime() + minutos * MINUTO);
    recebidas = mensagens.map((m, i) => ({ id: `${minutos}-${i}`, em: agora.toISOString(), texto: "Tenho interesse", fones: ["34999990001"], ...m }));
    await resgate.rodada();
  };
  await chegou(5, [{ conteudo: false }, { fones: ["34988887777"] }, { fones: [] }, { fones: ["34999990002"] }]);
  assert.deepEqual(textos(ana), []);
  // Sem o nono dígito é o mesmo cliente; áudio chega sem texto.
  await chegou(10, [{ texto: "", fones: ["3499990001"] }, { texto: "Pode me ligar?" }]);
  await chegou(20, [{}]);
  assert.deepEqual(textos(ana), ["Maria respondeu a mensagem da Base de Clientes. Veja a conversa no seu WhatsApp."]);
  const [aviso] = banco.listarAvisos(ana.id).itens;
  assert.deepEqual([aviso.tipo, aviso.alvo], ["respondeu-base", "34999990001"]);
  // Outra mensagem automática: a resposta a ela avisa de novo. SAIR tem o aviso próprio.
  enviar(cliente, inicio.getTime() + 60 * MINUTO);
  await chegou(70, [{}]);
  assert.equal(textos(ana).length, 2);
  enviar(cliente, inicio.getTime() + 80 * MINUTO);
  await chegou(90, [{ texto: "SAIR" }]);
  assert.equal(textos(ana).length, 3);
  assert.match(textos(ana)[0], /pediu para não receber/);
});

test("recebidas: registro interno do WhatsApp não é resposta; áudio e figurinha são", async () => {
  const msg = (id, message) => ({ key: { id, fromMe: false, remoteJid: "5534999990001@s.whatsapp.net" }, messageTimestamp: 1_790_000_000, message });
  const records = [msg("a", { protocolMessage: {} }), msg("b", { audioMessage: {}, messageContextInfo: {} }), msg("c", { stickerMessage: {} }), msg("d", null)];
  const evolution = criarEvolution({ EVOLUTION_URL: "http://127.0.0.1:1", EVOLUTION_API_KEY: "x" }, async () => new Response(JSON.stringify({ messages: { records } }), { status: 200, headers: { "Content-Type": "application/json" } }));
  assert.deepEqual((await evolution.recebidas("i", new Date(0), new Date())).map((m) => m.conteudo), [false, true, true, false]);
});
