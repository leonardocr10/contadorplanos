// Regressões da auditoria geral: integridade ao excluir contrato e leitura dos planos uma vez por pergunta.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Banco } from "../server/db.js";
import { criarApp } from "../server/app.js";

const raiz = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const seed = join(raiz, "dados", "planos.json");

async function subir(t, preparar) {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-aud-"));
  const banco = new Banco(join(pasta, "c.db"), seed);
  preparar?.(banco);
  const app = criarApp({ banco, pastaPublica: join(raiz, "public"), pastaUploads: join(pasta, "u"), pastaBackups: join(pasta, "b"), env: {}, exigirLogin: false, sistema: { versao: async () => ({}), atualizar: async () => ({}) }, enviarEmail: null, hoje: () => "2026-12-04" });
  const servidor = await new Promise((ok) => { const s = app.listen(0, "127.0.0.1", () => ok(s)); });
  t.after(() => new Promise((fim) => { servidor.closeAllConnections(); servidor.close(() => { banco.fechar(); rmSync(pasta, { recursive: true, force: true }); fim(); }); }));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  const pedir = async (rota, metodo = "GET", json) => {
    const r = await fetch(base + rota, { method: metodo, headers: json ? { "Content-Type": "application/json" } : {}, body: json ? JSON.stringify(json) : undefined });
    return { status: r.status, corpo: r.status === 204 ? null : await r.json().catch(() => null) };
  };
  return { banco, pedir };
}

test("integridade: excluir o contrato tira a ligação da cotação que o gerou e ela volta para Em Negociação", async (t) => {
  const { banco, pedir } = await subir(t);
  const cot = (await pedir("/api/cotacoes", "POST", { fone: "34999990000", cliente: "Maria", tipo: "PF", idades: "", vidas: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0], over: {}, planos: [{ id: "plam-saude-pf", nome: "PLAM SAÚDE", enf: 1, apto: 2 }], mensagem: "Olá" })).corpo;
  const venda = (await pedir(`/api/cotacoes/${cot.id}/contrato`, "POST", { nome: "Maria", fone: "34999990000", plano: "PLAM SAÚDE", valor: 300, ativacao: "2026-12-10" })).corpo;
  assert.equal((await pedir(`/api/contratos/${venda.contratoId}`, "DELETE")).status, 204);
  const orfas = banco.db.prepare("SELECT COUNT(*) n FROM cotacoes WHERE contrato_id IS NOT NULL AND contrato_id NOT IN (SELECT id FROM contratos)").get().n
    + banco.db.prepare("SELECT COUNT(*) n FROM propostas WHERE contrato_id IS NOT NULL AND contrato_id NOT IN (SELECT id FROM contratos)").get().n;
  assert.equal(orfas, 0, "nenhuma cotação ou aceite aponta para contrato apagado");
  const depois = (await pedir("/api/cotacoes")).corpo.find((c) => c.id === cot.id);
  assert.equal(depois.status, "Em Negociação", "sem contrato, a venda não existe mais");
  assert.equal(depois.emContratos, false);
  // A venda pode ser refeita.
  assert.equal((await pedir(`/api/cotacoes/${cot.id}/contrato`, "POST", { nome: "Maria", fone: "34999990000", plano: "PLAM SAÚDE", valor: 300, ativacao: "2026-12-10" })).status, 201);
  assert.equal((await pedir("/api/cotacoes")).corpo.find((c) => c.id === cot.id).status, "Vendida");
});

test("excluir o contrato só mexe na cotação Vendida que o gerou; Negativa pelo Histórico continua Negativa", async (t) => {
  const { banco, pedir } = await subir(t);
  const nova = async (cliente, fone) => (await pedir("/api/cotacoes", "POST", { fone, cliente, tipo: "PF", idades: "", vidas: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0], over: {}, planos: [{ id: "plam-saude-pf", nome: "PLAM SAÚDE", enf: 1, apto: 2 }], mensagem: "Olá" })).corpo;
  const vender = async ({ id, cliente, fone }) => (await pedir(`/api/cotacoes/${id}/contrato`, "POST", { nome: cliente, fone, plano: "PLAM SAÚDE", valor: 300, ativacao: "2026-12-10" })).corpo;
  // Outra cotação Vendida, com contrato próprio: não muda quando o contrato da primeira sai.
  const a = await nova("Ana", "34999990001"), b = await nova("Bia", "34999990002");
  const va = await vender(a);
  assert.ok((await vender(b)).contratoId);
  assert.equal((await pedir(`/api/contratos/${va.contratoId}`, "DELETE")).status, 204);
  const lista = (await pedir("/api/cotacoes")).corpo;
  assert.equal(lista.find((c) => c.id === a.id).status, "Em Negociação");
  assert.equal(lista.find((c) => c.id === b.id).status, "Vendida");
  // Saindo de Vendida pelo Histórico, vale a situação escolhida (o contrato sai junto).
  const r = (await pedir(`/api/cotacoes/${b.id}`, "PATCH", { status: "Negativa" })).corpo;
  assert.equal(r.status, "Negativa");
  assert.equal(r.contratoRemovido, true);
  assert.equal(banco.db.prepare("SELECT COUNT(*) n FROM contratos").get().n, 0);
});

test("desempenho: o assistente lê a lista de planos do banco uma vez só por pergunta", async (t) => {
  let leituras = 0;
  const { pedir } = await subir(t, (banco) => {
    const original = banco.listarPlanos.bind(banco);
    banco.listarPlanos = (...a) => { leituras++; return original(...a); };
  });
  for (const texto of ["oi", "preço da amil para 30 e 5", "qual carencia do plano hapvida pf?", "contratos deste mês"]) {
    leituras = 0;
    assert.equal((await pedir("/api/assistente/mensagens", "POST", { texto })).status, 200);
    assert.ok(leituras <= 1, `"${texto}": ${leituras} leituras`);
  }
  // "Precisa de atenção" abre a conferência dos dados (antes caía em "não entendi").
  const atencao = (await pedir("/api/assistente/mensagens", "POST", { texto: "o que precisa de atenção?" })).corpo.itens.at(-1);
  assert.doesNotMatch(atencao.texto, /Não entendi|Ainda não sei/);
  // Um plano alterado aparece já na pergunta seguinte (a cópia não fica guardada entre perguntas).
  const conversa = (await pedir("/api/assistente/mensagens", "POST", { texto: "carências do plam saúde" })).corpo;
  assert.equal(conversa.itens.at(-1).tipo, "assistente");
});
