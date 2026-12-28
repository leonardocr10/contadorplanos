// Correções da varredura de dezembro de 2026: documentos do cliente, dados estragados e limites de envio.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Banco } from "../server/db.js";
import { criarApp } from "../server/app.js";
import { criarAppPublica } from "../server/publico.js";
import { MAX_ARQUIVOS_DO_CONTRATO } from "../server/arquivos.js";
import { subir as subirLeads } from "./apoio-leads.js";

const raiz = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const vidas = [0, 0, 1, 0, 0, 0, 0, 0, 0, 0], PDF = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n");
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 1)]);
const ouvir = (app) => new Promise((ok) => { const s = app.listen(0, "127.0.0.1", () => ok(s)); });

async function subir(t, extras = {}) {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-var-")), banco = new Banco(join(pasta, "c.db"), join(raiz, "dados", "planos.json"));
  const pastas = { pastaPublica: join(raiz, "public"), pastaUploads: join(pasta, "u") };
  const s1 = await ouvir(criarApp({ banco, ...pastas, pastaBackups: join(pasta, "b"), env: {}, linkPublico: () => ({ estado: "ativo", url: "https://teste.exemplo.com" }), ...extras }));
  const s2 = await ouvir(criarAppPublica({ banco, ...pastas }));
  t.after(() => new Promise((fim) => { s1.closeAllConnections(); s2.closeAllConnections(); s1.close(() => s2.close(() => { banco.fechar(); rmSync(pasta, { recursive: true, force: true }); fim(); })); }));
  const base = `http://127.0.0.1:${s1.address().port}`, publico = `http://127.0.0.1:${s2.address().port}`;
  const pedir = async (metodo, rota, json) => {
    const r = await fetch(base + rota, { method: metodo, headers: { "Content-Type": "application/json" }, body: json === undefined ? undefined : JSON.stringify(json) });
    return { status: r.status, corpo: await r.json().catch(() => null) };
  };
  return { banco, base, publico, pedir };
}

test("sair dos documentos encerra o acesso de verdade, e pelo HTTPS o cookie é protegido", async (t) => {
  const { pedir, publico } = await subir(t);
  const { links } = (await pedir("POST", "/api/propostas", { planos: ["plam-saude-pf"], vidas, over: {}, cliente: "Maria", fone: "34999990000" })).corpo;
  const url = publico + new URL(links[0].url).pathname;
  const form = (rota, campos = {}, headers = {}) => fetch(url + rota, { method: "POST", redirect: "manual", headers: { "Content-Type": "application/x-www-form-urlencoded", ...headers }, body: new URLSearchParams(campos) });
  await form("/aceite", { acomodacao: "Enfermaria", confirmo: "1", fone: "34999990000" });
  const entrou = await form("/documentos/entrar", { fone: "34999990000" }, { "x-forwarded-proto": "https" });
  assert.match(entrou.headers.get("set-cookie"), /HttpOnly; SameSite=Lax; Max-Age=\d+; Secure$/);
  const local = await form("/documentos/entrar", { fone: "34999990000" });
  assert.ok(!/Secure/.test(local.headers.get("set-cookie")));
  const cookie = local.headers.get("set-cookie").split(";")[0], estado = (c) => fetch(url + "/documentos/estado", { headers: { cookie: c } });
  assert.equal((await estado(cookie)).status, 200);
  // Quem tem só o link não tira o cliente da página.
  await form("/documentos/sair");
  assert.equal((await estado(cookie)).status, 200);
  await form("/documentos/sair", {}, { cookie });
  assert.equal((await estado(cookie)).status, 401);
  // Entrando de novo com o telefone, volta a abrir, com outra chave.
  const novo = (await form("/documentos/entrar", { fone: "34999990000" })).headers.get("set-cookie").split(";")[0];
  assert.notEqual(novo, cookie);
  assert.equal((await estado(novo)).status, 200);
  // O nome que o cliente digita não leva código para a tela do vendedor.
  const concluir = (nome) => fetch(url + "/documentos/concluir", { method: "POST", headers: { cookie: novo, "Content-Type": "application/json" }, body: JSON.stringify({ nome, email: "maria@teste.com" }) });
  const ruim = await concluir('<a href="https://mau.test">Clique</a>');
  assert.equal(ruim.status, 400);
  assert.equal((await ruim.json()).campo, "nome");
  assert.equal((await concluir("Maria D'Ávila de Souza-Lima")).status, 200);
});

test("dados que quebram a conversão em texto voltam com aviso, e não com erro interno", async (t) => {
  const { base, publico, pedir } = await subir(t), mau = { toString: 1 };
  for (const [metodo, rota, corpo] of [
    ["PUT", "/api/site/empresa", { nome: mau }], ["POST", "/api/usuarios", { nome: mau }], ["POST", "/api/assistente/mensagens", { texto: mau }],
    ["POST", "/api/assistente/avaliacoes", { conversaId: mau }], ["POST", "/api/assistente/conhecimento", { perguntas: mau }],
    ["POST", "/api/assistente/conhecimento-teste", { texto: { valueOf: 1 } }], ["POST", "/api/cotacoes", { lista: [{ dentro: mau }] }],
  ]) {
    const r = await pedir(metodo, rota, corpo);
    assert.equal(r.status, 400, rota);
    assert.equal(r.corpo.erro, "Os dados enviados são inválidos.", rota);
  }
  const pedido = await fetch(publico + "/cotacao/visita", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ post: mau }) });
  assert.equal(pedido.status, 400);
  // As mesmas palavras no texto continuam valendo.
  assert.equal((await pedir("PUT", "/api/config", { nome: "toString valueOf", fone: "", empresa: "" })).status, 200);
  assert.equal((await fetch(base + "/api/status")).status, 200);
});

test("documentos do contrato, imagens e fotos respeitam o espaço em disco e o limite por contrato", async (t) => {
  let livre = 10 * 1024 ** 3;
  const { banco, base, pedir } = await subir(t, { espacoLivre: () => livre });
  const contrato = (await pedir("POST", "/api/contratos", { nome: "Ana", fone: "34999990000", plano: "Plano", valor: 100, ativacao: "2026-12-14" })).corpo;
  const enviar = (rota, corpo, tipo) => fetch(base + rota, { method: "POST", headers: { "Content-Type": tipo }, body: corpo });
  const rota = `/api/contratos/${contrato.id}/arquivos`;
  assert.equal((await enviar(rota, PDF, "application/pdf")).status, 201);
  livre = 100 * 1024 * 1024;
  for (const [r, corpo, tipo] of [[rota, PDF, "application/pdf"], ["/api/uploads", PNG, "image/png"]]) {
    const recusado = await enviar(r, corpo, tipo);
    assert.equal(recusado.status, 507, r);
    assert.match((await recusado.json()).erro, /sem espaço/);
  }
  livre = 10 * 1024 ** 3;
  assert.equal((await enviar("/api/uploads", PNG, "image/png")).status, 201);
  const incluir = banco.db.prepare("INSERT INTO contratos_arquivos (id, contrato_id, nome, tipo, tamanho, dados, arquivo, criado_em) VALUES (?, ?, 'x.pdf', 'application/pdf', 10, x'00', '', '2026-12-14')");
  for (let i = 1; i < MAX_ARQUIVOS_DO_CONTRATO; i++) incluir.run(`x${i}`, contrato.id);
  const cheio = await enviar(rota, PDF, "application/pdf");
  assert.equal(cheio.status, 400);
  assert.match((await cheio.json()).erro, /limite de 120 documentos ou 400 MB/);
});

test("pico de pedidos: a conta certa põe o pedido na fila normal, e quem não responde fica para conferir", async (t) => {
  const { banco, emails, entrar, pedir, criarLink, enviar, tela, id } = await subirLeads(t, { perguntarPorDestino: 2, perguntarPorEndereco: 100 });
  const ana = await entrar("ana"), post = await criarLink(ana), fone = (n) => ({ fone: `(34) 98888-71${String(n).padStart(2, "0")}`, nome: `Cliente ${"ABCDEFGH"[n]}` });
  for (const n of [0, 1]) assert.deepEqual(await (await enviar(post, fone(n))).json(), { ok: true });
  emails.length = 0;
  const responder = (json) => pedir("/cotacao/conferir", { metodo: "POST", json }), soma = (p) => p.match(/\d+/g).reduce((s, n) => s + Number(n), 0);
  const r = await enviar(post, fone(2)), pergunta = await r.json();
  assert.equal(r.status, 201);
  assert.match(pergunta.pergunta, /^Quanto é \d \+ \d\?$/);
  const lead = async (n) => (await tela(ana)).leads.find((l) => l.cliente === fone(n).nome);
  // O pedido já está guardado, sem aviso: se a pessoa fechar a página, ele fica para conferir.
  assert.equal((await lead(2)).suspeito, true);
  const avisos = () => banco.listarAvisos(id("ana")).itens.length, antes = avisos();
  // Errou: vem outra conta, e a de antes não vale mais.
  const errou = await responder({ conferir: pergunta.conferir, resposta: "1" }), outra = await errou.json();
  assert.equal(errou.status, 400);
  assert.match(outra.erro, /outra conta/);
  assert.equal((await responder({ conferir: pergunta.conferir, resposta: soma(pergunta.pergunta) })).status, 200);
  assert.equal((await lead(2)).suspeito, true);
  assert.equal((await responder({ conferir: outra.conferir, resposta: ` ${soma(outra.pergunta)} ` })).status, 200);
  assert.equal((await lead(2)).suspeito, false);
  assert.equal(avisos(), antes + 1);
  // Três erros: a página segue como se tivesse terminado, e o pedido espera a conferência.
  let p = await (await enviar(post, fone(3))).json();
  for (const status of [400, 400, 200]) { const x = await responder({ conferir: p.conferir, resposta: "0" }); assert.equal(x.status, status); p = await x.json(); }
  assert.deepEqual(p, { ok: true });
  assert.equal((await lead(3)).suspeito, true);
  for (const ruim of [{}, { conferir: "x" }, { conferir: ["a"], resposta: {} }]) assert.equal((await responder(ruim)).status, 200);
  // Lead que um robô deixou separado: o cliente de verdade confirma, e valem os dados dele.
  banco.db.prepare("UPDATE pedidos_site SET cliente = 'Robo Falso' WHERE id = ?").run((await lead(3)).id);
  p = await (await enviar(post, { ...fone(3), cidade: "Araguari - MG" })).json();
  await responder({ conferir: p.conferir, resposta: soma(p.pergunta) });
  assert.deepEqual([(await lead(3)).suspeito, (await lead(3)).municipio], [false, "Araguari"]);
  // Quem já é lead da equipe não confirma nada, e outro destino não entra na conta.
  assert.deepEqual(await (await enviar(post, { ...fone(0), cidade: "Araguari - MG" })).json(), { ok: true });
  assert.deepEqual(await (await enviar(null, fone(5))).json(), { ok: true });
});

test("muitos pedidos do mesmo endereço também pedem a conta", async (t) => {
  const { enviar } = await subirLeads(t);
  const respostas = [];
  for (let i = 0; i < 7; i++) respostas.push(!!(await (await enviar(null, { fone: `(34) 98888-72${i}0` }, "198.51.100.9")).json()).conferir);
  assert.deepEqual(respostas, [false, false, false, false, false, true, true]);
});
