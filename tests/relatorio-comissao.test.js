// Importação do relatório de pagamentos da corretora: leitura, cruzamento com os contratos e gravação. Dados fictícios.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Banco } from "../server/db.js";
import { criarApp } from "../server/app.js";
import { linhasDaPlanilha } from "../public/js/ler-planilha.js";
import { cruzar, lerData, lerNumero, lerPagamentos, linhasDoTextoDoPdf, pagamentosParaGravar, situacaoDoPagamento } from "../public/js/relatorio-comissao.js";

const raiz = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const TITULOS = ["VENDEDOR", "CPF VENDEDOR", "CODIGO BENEFICIARIO", "NOME BENEFICIÁRIO ", "DATA DE ADESÃO", "DATA CADASTRO BENEFICIÁRIO", "CPF BENEFICIÁRIO", "EMPRESA", "DT VENC", "DT CONCIL", "PARCELA", "VALOR BOLETA", "VALOR PAGO", "COMISSÃO", "PERC_COMISSAO", "ESTORNO", "ESTORNO PAGO", "CPF TITULAR PLANO"];
const linha = (nome, { adesao = "46023", concil = "46055", parcela = "1", boleta = "200", comissao = "100", estorno = "0", titular = "111.111.111-11" } = {}) =>
  ["CORRETOR", "0", "1-1", nome, adesao, adesao, "", "ASSOCIACAO", concil, concil, parcela, boleta, "0", comissao, "50", estorno, "0", titular];
const planilha = (...l) => [TITULOS, ...l].map((celulas, i) => ({ numero: i + 1, celulas }));
const regra = { id: "r", corretora: "Unicor", corretoraId: "u", segmento: "PF", angariacao: 0, parcelas: [50], vitalicio: 1 };
const contrato = (id, nome, extra = {}) => ({ id, nome, plano: "PLAM SAÚDE", valor: 300, ativacao: "2026-01-01", ajustes: {}, regraId: "r", ...extra });

test("números e datas do relatório: do Excel e escritos em português", () => {
  assert.deepEqual(["274.79000000000002", "R$ 1.274,79", "(10,00)", "-5,5", "", "abc"].map(lerNumero), [274.79000000000002, 1274.79, -10, -5.5, null, null]);
  assert.deepEqual(["46023", "05/01/2026", "5/1/26", "2026-01-05", "31/02/2026", "x"].map(lerData), ["2026-01-01", "2026-01-05", "2026-01-05", "2026-01-05", "", ""]);
});

test("a família vira um pagamento por parcela, e a linha de total fica de fora", () => {
  const pessoas = lerPagamentos(planilha(linha("MARIA DA SILVA"), linha("JOÃO DA SILVA", { boleta: "100", comissao: "50" }), linha("MARIA DA SILVA", { parcela: "2", comissao: "2" }), linha("ANA LIMA", { titular: "222" }), linha("", { comissao: "252" })));
  const g = cruzar(pessoas, [contrato("a", "Maria da Silva"), contrato("b", "Ana Souza Lima"), contrato("c", "Maria Souza")]);
  assert.deepEqual(g.map((x) => [x.pessoas, x.chaveLida, x.valor, x.base, x.data, x.contratoId, x.certeza]), [
    [["MARIA DA SILVA", "JOÃO DA SILVA"], "p0", 150, 300, "2026-02-02", "a", true],
    [["MARIA DA SILVA"], "p1", 2, 200, "2026-02-02", "a", true],
    [["ANA LIMA"], "p0", 100, 200, "2026-02-02", "b", false]]);
});

test("quando cada pessoa da família tem o próprio contrato, os valores não se misturam", () => {
  const g = cruzar(lerPagamentos(planilha(linha("LUCAS SILVA"), linha("PEDRO SILVA", { comissao: "80" }))), [contrato("a", "Lucas Silva"), contrato("b", "Pedro Silva")]);
  assert.deepEqual(g.map((x) => [x.contratoId, x.valor]), [["a", 100], ["b", 80]]);
});

test("dois contratos com o mesmo nome: vale o da data de adesão; sem isso, a pessoa escolhe", () => {
  const dois = [contrato("a", "Maria Silva", { ativacao: "2025-01-01" }), contrato("b", "Maria Silva")];
  assert.equal(cruzar(lerPagamentos(planilha(linha("MARIA SILVA"))), dois)[0].contratoId, "b");
  const [g] = cruzar(lerPagamentos(planilha(linha("MARIA SILVA", { adesao: "46030" }))), dois);
  assert.equal(situacaoDoPagamento(g, null, null).tipo, "escolher");
});

test("situação de cada pagamento no contrato", () => {
  const ver = (dados, c = contrato("a", "Maria Silva"), r = regra) => {
    const [g] = cruzar(lerPagamentos(planilha(linha("MARIA SILVA", dados))), c ? [c] : []);
    const s = situacaoDoPagamento(g, g.contratoId ? c : null, r);
    return [s.tipo, s.chave, s.previsto ?? null, !!s.difere];
  };
  assert.deepEqual(ver({ comissao: "150" }), ["pronto", "p0", 150, false]);
  assert.deepEqual(ver({ comissao: "2", parcela: "7" }), ["pronto", "p6", 3, true]);
  assert.deepEqual(ver({}, contrato("a", "Maria Silva", { ajustes: { p0: { pago: true, recibo: { valor: 1, data: "2026-01-01" } } } })), ["ja-pago", "p0", null, false]);
  assert.deepEqual(ver({ parcela: "3" }, undefined, { ...regra, vitalicio: 0 }), ["conferir", "p2", null, false]);
  assert.equal(ver({}, contrato("a", "Maria Souza Silva"))[0], "conferir");
  assert.equal(ver({}, null)[0], "nao-achado");
  assert.equal(ver({}, undefined, null)[0], "sem-regra");
  assert.equal(ver({ estorno: "10" })[0], "estorno");
  // Sem o número da parcela, vale a do mês do pagamento, para conferir.
  assert.deepEqual(ver({ parcela: "" }).slice(0, 2), ["conferir", "p1"]);
});

test("o PDF vira linhas pelas posições do texto, com o título repetido em cada página", () => {
  const it = (str, x, y, w = str.length * 5) => ({ str, x, y, w, h: 10 });
  const titulo = (y) => [it("Beneficiário", 10, y), it("Parcela", 200, y), it("Data", 260, y, 20), it("Pagamento", 283, y), it("Comissão", 400, y)];
  const linhas = linhasDoTextoDoPdf([
    [it("Relatório de comissões", 10, 800), ...titulo(780), it("MARIA", 10, 760), it("DA", 38, 760), it("SILVA", 51, 760), it("1", 210, 760), it("02/02/2026", 262, 760), it("1.150,00", 405, 761)],
    [...titulo(780), it("ANA LIMA", 10, 760), it("2", 210, 760), it("03/02/2026", 262, 760), it("3,00", 420, 760), it("Total", 10, 740), it("1.153,00", 405, 740)]]);
  assert.deepEqual(lerPagamentos(linhas).map((p) => [p.nome, p.chave, p.data, p.comissao]), [["MARIA DA SILVA", "p0", "2026-02-02", 1150], ["ANA LIMA", "p1", "2026-02-03", 3]]);
});

test("arquivo sem as colunas do relatório é recusado com explicação", async () => {
  const csv = (t) => linhasDaPlanilha(new TextEncoder().encode(t), "r.csv");
  assert.throws(() => lerPagamentos([{ numero: 1, celulas: ["Produto", "Preço"] }]), /linha de títulos/);
  assert.equal(lerPagamentos(await csv("Cliente;Parcela;Valor Comissão\nMaria Silva;2/12;\"1.234,50\"\n"))[0].comissao, 1234.5);
});

test("gravação: valor e data do relatório, sem mudar o que já estava pago nem aceitar contrato de outro login", async (t) => {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-rel-"));
  const banco = new Banco(join(pasta, "c.db"), join(raiz, "dados", "planos.json"));
  const app = criarApp({ banco, pastaPublica: join(raiz, "public"), pastaUploads: join(pasta, "u"), pastaBackups: join(pasta, "b"), env: {} });
  const s = await new Promise((ok) => { const x = app.listen(0, "127.0.0.1", () => ok(x)); });
  t.after(() => new Promise((fim) => { s.closeAllConnections(); s.close(() => { banco.fechar(); rmSync(pasta, { recursive: true, force: true }); fim(); }); }));
  const enviar = async (corpo) => { const r = await fetch(`http://127.0.0.1:${s.address().port}/api/financeiro/pagamentos`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) }); return [r.status, await r.json()]; };
  const c = banco.criarCorretora("Unicor"), [r] = banco.criarRegras(c.id, [{ nome: "PLAM SAÚDE", segmento: "PF", angariacao: 0, parcelas: [50], vitalicio: 1 }]);
  const novo = (nome, usuarioId = "") => banco.criarContrato({ nome, fone: "34999990000", plano: "PLAM SAÚDE", valor: 300, ativacao: "2026-01-01", usuarioId }).id;
  const id = novo("Maria"), alheio = novo("Ana", "outro"), semRegra = novo("Bia");
  banco.definirComissaoDoContrato(id, r.id);
  banco.definirComissaoDoContrato(alheio, r.id);
  const p = { contratoId: id, chave: "p0", valor: 137.4, base: 274.79, data: "2026-02-10" };
  assert.deepEqual(await enviar([p, { ...p, chave: "p14", valor: 2.75 }]), [200, { marcados: 2 }]);
  assert.deepEqual(banco.obterContrato(id).ajustes.p0, { pago: true, recibo: { percentual: 50, data: "2026-02-10", base: 274.79, valor: 137.4, corretoraId: c.id, corretora: "Unicor" } });
  // Importar o mesmo relatório de novo não muda nada.
  assert.deepEqual(await enviar([{ ...p, valor: 1 }]), [200, { marcados: 0 }]);
  assert.equal(banco.obterContrato(id).ajustes.p0.recibo.valor, 137.4);
  const q = { ...p, chave: "p1" };
  for (const ruim of [[], {}, [null], [{ ...q, contratoId: alheio }], [{ ...q, contratoId: semRegra }], [{ ...q, valor: 0 }], [{ ...q, base: 0 }], [{ ...q, data: "2026-02-30" }], [{ ...q, chave: "p01" }], [q, q]]) assert.equal((await enviar(ruim))[0], 400, JSON.stringify(ruim));
  assert.equal(banco.obterContrato(id).ajustes.p1, undefined);
  assert.deepEqual(pagamentosParaGravar([{ contrato: { id }, chave: "p1", valor: 1.1, base: 100, data: "2026-02-01" }, { contrato: { id }, chave: "p1", valor: 2.2, base: 50, data: "2026-02-03" }]), [{ contratoId: id, chave: "p1", valor: 3.3, base: 150, data: "2026-02-03" }]);
});
