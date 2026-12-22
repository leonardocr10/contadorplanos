// Financeiro: corretoras, regras de comissão e a comissão de cada contrato vendido.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Banco } from "../server/db.js";
import { criarApp } from "../server/app.js";
import { calcularComissao, parcelaDe, rotuloDoSegmento, somarMeses, totalDaRegra } from "../public/js/comissao.js";

const raiz = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

function subir(t) {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-fin-"));
  const banco = new Banco(join(pasta, "cotador.db"), join(raiz, "dados", "planos.json"));
  const app = criarApp({ banco, pastaPublica: join(raiz, "public"), pastaUploads: join(pasta, "uploads"), pastaBackups: join(pasta, "backups"), env: {} });
  return new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => {
      t.after(() => new Promise((fim) => { s.closeAllConnections(); s.close(() => { banco.fechar(); rmSync(pasta, { recursive: true, force: true }); fim(); }); }));
      const base = `http://127.0.0.1:${s.address().port}`;
      const api = async (rota, metodo = "GET", json) => {
        const r = await fetch(base + rota, { method: metodo, headers: json ? { "Content-Type": "application/json" } : {}, body: json ? JSON.stringify(json) : undefined });
        return { status: r.status, corpo: r.status === 204 ? null : await r.json() };
      };
      resolve({ banco, api });
    });
  });
}

test("regra: segmentos, parcelas por posição e total", () => {
  assert.equal(rotuloDoSegmento("PF"), "Pessoa física");
  assert.equal(rotuloDoSegmento("PME"), "PME");
  assert.equal(parcelaDe({ parcelas: [100, 50] }, 1), 50);
  assert.equal(parcelaDe({ parcelas: [100, 50] }, 3), 0);
  assert.equal(totalDaRegra({ angariacao: 100, parcelas: [100, 0, 25] }), 225);
  assert.equal(somarMeses("2026-01-31", 1), "2026-02-28");
  assert.equal(somarMeses("2026-11-20", 2), "2027-01-20");
});

test("comissão: angariação no ato da venda e parcelas mês a mês, tudo sobre a mensalidade", () => {
  const contrato = { valor: 400, ativacao: "2026-12-10", adesao: 150 };
  const pme = calcularComissao(contrato, { angariacao: 0, parcelas: [100, 100, 50] });
  assert.deepEqual(pme.itens.map((i) => [i.rotulo, i.data, i.valor]), [["1ª parcela", "2026-12-10", 400], ["2ª parcela", "2027-01-10", 400], ["3ª parcela", "2027-02-10", 200]]);
  assert.equal(pme.total, 1000);
  const pulando = calcularComissao(contrato, { angariacao: 50, parcelas: [0, 25] });
  assert.deepEqual(pulando.itens.map((i) => [i.rotulo, i.data, i.valor]), [["Angariação", "2026-12-10", 200], ["2ª parcela", "2027-01-10", 100]]);
  assert.equal(pulando.total, 300);
  assert.equal(calcularComissao(contrato, null).total, 0);
});

test("corretoras e regras: cadastro com os planos do sistema, edição e exclusão", async (t) => {
  const { api } = await subir(t);
  assert.deepEqual((await api("/api/financeiro/corretoras")).corpo, []);
  const c = (await api("/api/financeiro/corretoras", "POST", { nome: "Corretora PJ" })).corpo;
  assert.equal((await api("/api/financeiro/corretoras", "POST", { nome: "corretora pj" })).status, 400);
  assert.equal((await api("/api/financeiro/corretoras", "POST", { nome: " " })).status, 400);

  const regra = (extra) => ({ nome: "AMIL PRATA 30%", segmento: "PME", parcelas: [100, 100, 50], ...extra });
  const amil = (await api(`/api/financeiro/corretoras/${c.id}/regras`, "POST", regra())).corpo;
  assert.deepEqual([amil.nome, amil.segmento, amil.parcelas], ["AMIL PRATA 30%", "PME", [100, 100, 50]]);
  // Plano fora da lista do sistema ou de outro segmento (PF usa planos PF; PME, planos CNPJ) não passa.
  for (const ruim of [{ nome: "" }, { nome: "Plano Inventado" }, { nome: "AMIL OURO" }, { segmento: "PF" }, { segmento: "Adesão PF" }, { parcelas: [-1] }, { parcelas: [10, 10, 10, 10, 10] }, { parcelas: [] }, { parcelas: [0, 0] }, { nome: "AMIL OURO", segmento: "PF", angariacao: -1 }]) {
    assert.equal((await api(`/api/financeiro/corretoras/${c.id}/regras`, "POST", regra(ruim))).status, 400, JSON.stringify(ruim));
  }
  // Parcelas em branco no fim não contam; só a angariação também vale.
  const pf = (await api(`/api/financeiro/corretoras/${c.id}/regras`, "POST", regra({ nome: "AMIL OURO", segmento: "PF", angariacao: 100, parcelas: [100, 50, null, ""] }))).corpo;
  assert.deepEqual([pf.segmento, pf.angariacao, pf.parcelas], ["PF", 100, [100, 50]]);
  // No PME a angariação é ignorada.
  const p4 = (await api(`/api/financeiro/corretoras/${c.id}/regras`, "POST", regra({ nome: "PLAMEDH BASIC", angariacao: 100, parcelas: [0, 30, 0, 20] }))).corpo;
  assert.deepEqual([p4.angariacao, p4.parcelas], [0, [0, 30, 0, 20]]);
  assert.equal((await api(`/api/financeiro/corretoras/${c.id}/regras`, "POST", regra({ nome: "PLAM TOTAL", angariacao: 80, parcelas: [] }))).status, 400);
  assert.equal((await api(`/api/financeiro/corretoras/${c.id}/regras`, "POST", regra({ nome: "PLAM SAÚDE", segmento: "PF", angariacao: 80, parcelas: [] }))).status, 201);
  let [lista] = (await api("/api/financeiro/corretoras")).corpo;
  assert.deepEqual(lista.regras.map((r) => r.nome), ["AMIL PRATA 30%", "AMIL OURO", "PLAMEDH BASIC", "PLAM SAÚDE"]);

  const editada = (await api(`/api/financeiro/regras/${amil.id}`, "PUT", regra({ parcelas: [100, 50] }))).corpo;
  assert.deepEqual(editada.parcelas, [100, 50]);
  assert.equal((await api(`/api/financeiro/corretoras/${c.id}`, "PUT", { nome: "Corretora Freelancer" })).corpo.nome, "Corretora Freelancer");
  assert.equal((await api(`/api/financeiro/regras/${amil.id}`, "DELETE")).status, 204);
  assert.equal((await api(`/api/financeiro/regras/${amil.id}`, "DELETE")).status, 404);
  // Editar com um plano que não existe não passa.
  assert.equal((await api(`/api/financeiro/regras/${pf.id}`, "PUT", regra({ nome: "Plano Inventado", segmento: "PF" }))).status, 400);
  [lista] = (await api("/api/financeiro/corretoras")).corpo;
  assert.equal(lista.regras.length, 3);
  assert.equal((await api(`/api/financeiro/corretoras/${c.id}`, "DELETE")).status, 204);
  assert.deepEqual((await api("/api/financeiro/corretoras")).corpo, []);
});

test("cada contrato guarda a regra; apagar a regra deixa o contrato sem regra", async (t) => {
  const { api } = await subir(t);
  const c = (await api("/api/financeiro/corretoras", "POST", { nome: "Corretora A" })).corpo;
  const r = (await api(`/api/financeiro/corretoras/${c.id}/regras`, "POST", { nome: "PLAM SAÚDE", segmento: "PF", parcelas: [100, 50] })).corpo;
  const contrato = (await api("/api/contratos", "POST", { nome: "Maria", fone: "34999990000", plano: "PLAM SAÚDE", valor: 300, ativacao: "2026-12-01" })).corpo;
  assert.equal(contrato.regraId, null);
  // O valor da adesão não é mais guardado nem devolvido.
  const salvo = (await api(`/api/contratos/${contrato.id}/comissao`, "PATCH", { regraId: r.id, adesao: "120.5" })).corpo;
  assert.deepEqual([salvo.regraId, "adesao" in salvo], [r.id, false]);
  assert.equal((await api(`/api/contratos/${contrato.id}/comissao`, "PATCH", { regraId: "nao-existe" })).status, 400);
  assert.equal((await api("/api/contratos/nao-existe/comissao", "PATCH", { regraId: r.id })).status, 404);
  // Editar o contrato não perde a comissão.
  await api(`/api/contratos/${contrato.id}`, "PUT", { nome: "Maria Souza", fone: "34999990000", plano: "PLAM SAÚDE", valor: 310, ativacao: "2026-12-01" });
  let [x] = (await api("/api/contratos")).corpo;
  assert.deepEqual([x.nome, x.regraId], ["Maria Souza", r.id]);
  await api(`/api/financeiro/regras/${r.id}`, "DELETE");
  [x] = (await api("/api/contratos")).corpo;
  assert.equal(x.regraId, null);
});

test("sem acesso ao Financeiro, as rotas ficam fechadas; o padrão de quem não é administrador é sem acesso", async () => {
  const { permissoesDoUsuario } = await import("../server/permissoes.js");
  assert.equal(permissoesDoUsuario("usuario", "{}").financeiro, "nenhum");
  assert.equal(permissoesDoUsuario("usuario", JSON.stringify({ financeiro: "ver" })).financeiro, "ver");
  assert.equal(permissoesDoUsuario("admin", "{}").financeiro, "editar");
});

test("ao atualizar, saem as regras antigas que não são de um plano cadastrado", () => {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-fin-mig-"));
  const arquivo = join(pasta, "cotador.db"), planos = join(raiz, "dados", "planos.json");
  try {
    let banco = new Banco(arquivo, planos);
    const c = banco.criarCorretora("Nexyun");
    banco.criarRegras(c.id, [
      { nome: "Bradesco Dental", segmento: "PF", angariacao: 0, parcelas: [100] },
      { nome: "Affix", segmento: "Adesão PF", angariacao: 100, parcelas: [25] },
      { nome: "AMIL OURO", segmento: "PME", angariacao: 0, parcelas: [100] },
      { nome: "AMIL OURO", segmento: "PF", angariacao: 100, parcelas: [100, 50] },
      { nome: "AMIL OURO 30%", segmento: "PME", angariacao: 0, parcelas: [100] },
    ]);
    const antiga = banco.listarCorretoras()[0].regras[0].id;
    const contrato = banco.criarContrato({ nome: "Maria", fone: "34999990000", plano: "AMIL OURO", valor: 300, ativacao: "2026-12-01" });
    banco.definirComissaoDoContrato(contrato.id, antiga);
    // Volta antes da limpeza das regras antigas.
    banco.db.exec("PRAGMA user_version = 50");
    banco.fechar();
    banco = new Banco(arquivo, planos);
    assert.deepEqual(banco.listarCorretoras()[0].regras.map((r) => `${r.nome}|${r.segmento}`), ["AMIL OURO|PF", "AMIL OURO 30%|PME"]);
    assert.equal(banco.listarContratos().find((x) => x.id === contrato.id).regraId, null);
    banco.fechar();
  } finally {
    rmSync(pasta, { recursive: true, force: true });
  }
});

test("ajustes do contrato: percentual e data prevista de cada pagamento, por cima da regra", async (t) => {
  const regraPF = { segmento: "PF", angariacao: 100, parcelas: [50, 50] };
  const conta = calcularComissao({ valor: 400, ativacao: "2026-12-01", ajustes: { p1: { percentual: 30, data: "2027-02-15" }, ang: { data: "2026-12-05" } } }, regraPF);
  assert.deepEqual(conta.itens.map((i) => [i.chave, i.percentual, i.data, i.valor, i.ajustado]), [
    ["ang", 100, "2026-12-05", 400, true], ["p0", 50, "2026-12-01", 200, false], ["p1", 30, "2027-02-15", 120, true]]);
  assert.equal(conta.total, 720);

  const { api } = await subir(t);
  const c = (await api("/api/financeiro/corretoras", "POST", { nome: "Corretora A" })).corpo;
  const r = (await api(`/api/financeiro/corretoras/${c.id}/regras`, "POST", { nome: "PLAM SAÚDE", ...regraPF })).corpo;
  const contrato = (await api("/api/contratos", "POST", { nome: "Maria", fone: "34999990000", plano: "PLAM SAÚDE", valor: 400, ativacao: "2026-12-01" })).corpo;
  const ajustes = { p1: { percentual: "30", data: "2027-02-15" } };
  const salvo = (await api(`/api/contratos/${contrato.id}/comissao`, "PATCH", { regraId: r.id, ajustes })).corpo;
  assert.deepEqual(salvo.ajustes, { p1: { percentual: 30, data: "2027-02-15" } });
  for (const ruim of [{ p9: { percentual: 1 } }, { p0: { percentual: -1 } }, { p0: { data: "2027-02-30" } }, [1]]) {
    assert.equal((await api(`/api/contratos/${contrato.id}/comissao`, "PATCH", { regraId: r.id, ajustes: ruim })).status, 400, JSON.stringify(ruim));
  }
  // Excluir a regra apaga os ajustes junto.
  await api(`/api/financeiro/regras/${r.id}`, "DELETE");
  const [x] = (await api("/api/contratos")).corpo;
  assert.deepEqual([x.regraId, x.ajustes], [null, {}]);
});

test("pagamento marcado como pago fica no contrato, sem contar como alteração", async (t) => {
  const conta = calcularComissao({ valor: 400, ativacao: "2026-12-01", ajustes: { p0: { pago: true } } }, { segmento: "PF", angariacao: 0, parcelas: [50, 50] });
  assert.deepEqual(conta.itens.map((i) => [i.chave, i.pago, i.ajustado]), [["p0", true, false], ["p1", false, false]]);
  const { api } = await subir(t);
  const c = (await api("/api/financeiro/corretoras", "POST", { nome: "Corretora A" })).corpo;
  const r = (await api(`/api/financeiro/corretoras/${c.id}/regras`, "POST", { nome: "PLAM SAÚDE", segmento: "PF", parcelas: [50, 50] })).corpo;
  const contrato = (await api("/api/contratos", "POST", { nome: "Maria", fone: "34999990000", plano: "PLAM SAÚDE", valor: 400, ativacao: "2026-12-01" })).corpo;
  const salvo = (await api(`/api/contratos/${contrato.id}/comissao`, "PATCH", { regraId: r.id, ajustes: { p0: { pago: true }, p1: { pago: false } } })).corpo;
  assert.deepEqual(salvo.ajustes, { p0: { pago: true, recibo: { percentual: 50, data: "2026-12-01", base: 400, valor: 200, corretoraId: c.id, corretora: "Corretora A" } } });
  assert.equal((await api(`/api/contratos/${contrato.id}/comissao`, "PATCH", { regraId: r.id, ajustes: { p0: { pago: "sim" } } })).status, 400);
});

test("comissão paga não muda quando a regra, o contrato ou a corretora mudam depois", async (t) => {
  const { api } = await subir(t);
  const c = (await api("/api/financeiro/corretoras", "POST", { nome: "Corretora A" })).corpo;
  const b = (await api("/api/financeiro/corretoras", "POST", { nome: "Corretora B" })).corpo;
  const regra = { nome: "PLAM SAÚDE", segmento: "PF", angariacao: 0, parcelas: [100, 50] };
  const r = (await api(`/api/financeiro/corretoras/${c.id}/regras`, "POST", regra)).corpo;
  const rb = (await api(`/api/financeiro/corretoras/${b.id}/regras`, "POST", { ...regra, parcelas: [80, 80] })).corpo;
  const dados = { nome: "Maria", fone: "34999990000", plano: "PLAM SAÚDE", valor: 1000, ativacao: "2026-10-01" };
  const { id } = (await api("/api/contratos", "POST", dados)).corpo;
  const regras = async () => (await api("/api/financeiro/corretoras")).corpo.flatMap((x) => x.regras.map((y) => ({ ...y, corretora: x.nome })));
  const itens = async () => {
    const x = (await api("/api/contratos")).corpo.find((y) => y.id === id), lista = await regras();
    return calcularComissao(x, lista.find((y) => y.id === x.regraId) ?? null).itens.map((i) => [i.chave, i.percentual, i.data, i.valor, i.pago, i.corretora]);
  };
  const definir = (regraId, ajustes) => api(`/api/contratos/${id}/comissao`, "PATCH", { regraId, ajustes });
  const pago = ["p0", 100, "2026-10-01", 1000, true, "Corretora A"];

  await definir(r.id, { p0: { pago: true } });
  // Percentual da regra, mensalidade e ativação mudam: só o que falta receber acompanha.
  await api(`/api/financeiro/regras/${r.id}`, "PUT", { ...regra, parcelas: [50, 20] });
  await api(`/api/contratos/${id}`, "PUT", { ...dados, valor: 2000, ativacao: "2026-11-01" });
  assert.deepEqual(await itens(), [pago, ["p1", 20, "2026-12-01", 400, false, "Corretora A"]]);
  // Reenviar o pago com outro percentual ou um recibo inventado não altera o que foi gravado.
  await definir(r.id, { p0: { pago: true, percentual: 1, recibo: { valor: 9 } }, p1: { percentual: 30 } });
  assert.deepEqual(await itens(), [pago, ["p1", 30, "2026-12-01", 600, false, "Corretora A"]]);
  // Parcela que sai da regra continua se já foi paga.
  await api(`/api/financeiro/regras/${r.id}`, "PUT", { ...regra, parcelas: [0, 20] });
  assert.deepEqual((await itens())[0], pago);
  // Trocar a regra do contrato: o que falta vem da nova; o pago fica com quem pagou.
  await definir(rb.id, {});
  assert.deepEqual(await itens(), [pago, ["p1", 80, "2026-12-01", 1600, false, "Corretora B"]]);
  // Excluir a regra ou a corretora deixa só o que já foi pago.
  await api(`/api/financeiro/corretoras/${b.id}`, "DELETE");
  assert.deepEqual(await itens(), [pago]);
  await definir(r.id, {});
  await api(`/api/financeiro/regras/${r.id}`, "DELETE");
  assert.deepEqual(await itens(), [pago]);
  // Voltar para Não solta o pagamento.
  await definir(null, {});
  assert.deepEqual(await itens(), []);
});

test("ao atualizar, a comissão que já estava paga guarda os valores atuais", () => {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-fin-recibo-"));
  const arquivo = join(pasta, "cotador.db"), planos = join(raiz, "dados", "planos.json");
  let banco = new Banco(arquivo, planos);
  try {
    const c = banco.criarCorretora("Alfa");
    const [r] = banco.criarRegras(c.id, [{ nome: "AMIL OURO", segmento: "PF", angariacao: 100, parcelas: [50] }]);
    const { id } = banco.criarContrato({ nome: "Maria", fone: "34999990000", plano: "AMIL OURO", valor: 389, ativacao: "2026-12-01" });
    banco.db.prepare("UPDATE contratos SET regra_id = ?, comissao_ajustes = ? WHERE id = ?")
      .run(r.id, '{"ang":{"percentual":77.12,"data":"2026-11-18","pago":true},"p0":{"data":"2026-12-20"}}', id);
    banco.db.exec("PRAGMA user_version = 87");
    banco.fechar();
    banco = new Banco(arquivo, planos);
    assert.deepEqual(banco.obterContrato(id).ajustes, {
      ang: { percentual: 77.12, data: "2026-11-18", pago: true, recibo: { percentual: 77.12, data: "2026-11-18", base: 389, valor: 300, corretoraId: c.id, corretora: "Alfa" } },
      p0: { data: "2026-12-20" },
    });
  } finally {
    banco.fechar();
    rmSync(pasta, { recursive: true, force: true });
  }
});

test("comissão vitalícia: 50% na 1ª mensalidade e 1% todo mês enquanto o contrato estiver ativo", async (t) => {
  const regra = { nome: "PLAM SAÚDE", segmento: "PF", angariacao: 0, parcelas: [50], vitalicio: 1 };
  const contrato = { valor: 1000, ativacao: "2026-01-31" };
  const conta = (extra = {}, hoje = "2026-12-22") => calcularComissao({ ...contrato, ...extra }, regra, hoje).itens;
  const itens = conta();
  assert.deepEqual(itens.slice(0, 3).map((i) => [i.chave, i.data, i.percentual, i.valor]), [["p0", "2026-01-31", 50, 500], ["p1", "2026-02-28", 1, 10], ["p2", "2026-03-31", 1, 10]]);
  // Vai até 12 meses contando o atual, e segue andando com o tempo.
  assert.deepEqual([itens.length, itens.at(-1).data], [23, "2027-11-30"]);
  assert.equal(conta({}, "2031-01-05").at(-1).data, "2031-12-31");
  // O cancelamento encerra o vitalício, mas não tira o que já foi pago.
  assert.deepEqual(conta({ comissaoFim: "2026-03-31" }).map((i) => i.chave), ["p0", "p1", "p2"]);
  assert.deepEqual(conta({ comissaoFim: "2026-03-31", ajustes: { p5: { pago: true, recibo: { valor: 10, data: "2026-06-30" } } } }).map((i) => i.chave), ["p0", "p1", "p2", "p5"]);

  const { api } = await subir(t);
  const nova = async (nome) => (await api("/api/financeiro/corretoras", "POST", { nome })).corpo;
  const u = await nova("Unicor"), outra = await nova("Corretora A");
  const r = (await api(`/api/financeiro/corretoras/${u.id}/regras`, "POST", regra)).corpo;
  const ra = (await api(`/api/financeiro/corretoras/${outra.id}/regras`, "POST", { ...regra, vitalicio: undefined })).corpo;
  assert.deepEqual([r.vitalicio, ra.vitalicio], [1, 0]);
  assert.equal((await api(`/api/financeiro/corretoras/${u.id}/regras`, "POST", { ...regra, vitalicio: -1 })).status, 400);
  assert.equal((await api(`/api/financeiro/regras/${r.id}`, "PUT", { ...regra, vitalicio: 2 })).corpo.vitalicio, 2);
  await api(`/api/financeiro/regras/${r.id}`, "PUT", regra);

  const { id } = (await api("/api/contratos", "POST", { nome: "Maria", fone: "34999990000", plano: "PLAM SAÚDE", ...contrato })).corpo;
  const definir = (json) => api(`/api/contratos/${id}/comissao`, "PATCH", json);
  const pago = (await definir({ regraId: r.id, ajustes: { p6: { pago: true } } })).corpo;
  assert.deepEqual([pago.ajustes.p6.recibo.valor, pago.ajustes.p6.recibo.data, pago.comissaoFim], [10, "2026-07-31", null]);
  for (const ruim of ["2026-02-30", "2025-12-01", "x"]) assert.equal((await definir({ regraId: r.id, ajustes: {}, comissaoFim: ruim })).status, 400, ruim);
  assert.equal((await definir({ regraId: r.id, ajustes: pago.ajustes, comissaoFim: "2026-09-10" })).corpo.comissaoFim, "2026-09-10");
  // Outro ajuste sem a data não mexe no cancelamento; vazia, o contrato volta a ativo.
  assert.equal((await definir({ regraId: r.id, ajustes: pago.ajustes })).corpo.comissaoFim, "2026-09-10");
  assert.equal((await definir({ regraId: r.id, ajustes: pago.ajustes, comissaoFim: null })).corpo.comissaoFim, null);
  // Numa regra comum não existe 5ª parcela, mas o que já foi pago fica e pode ser reenviado.
  assert.equal((await definir({ regraId: ra.id, ajustes: { p7: { pago: true } } })).status, 400);
  const trocado = (await definir({ regraId: ra.id, ajustes: {} })).corpo;
  assert.deepEqual(Object.keys(trocado.ajustes), ["p6"]);
  assert.equal((await definir({ regraId: ra.id, ajustes: trocado.ajustes })).status, 200);
});
