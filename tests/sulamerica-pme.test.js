import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lerArea, planPrices, redeDaCidade, vendidoEm } from "../public/js/calculo.js";
import { buildMsg } from "../public/js/mensagem.js";
import { montarSnapshot, renderizarProposta } from "../server/proposta-html.js";
import { renderizarComparativo } from "../server/comparativo-html.js";
import { Banco } from "../server/db.js";

const raiz = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const seed = join(raiz, "dados", "planos.json");
const planos = JSON.parse(readFileSync(seed, "utf8"));
const plano = (id) => planos.find((p) => p.id === id);
const vidas = (n) => [n, 0, 0, 0, 0, 0, 0, 0, 0, 0];
const sula = planos.filter((p) => p.id.startsWith("sulamerica-pme-"));

test("SulAmérica PME MG-TM: 7 produtos em PME, Flex e MEI, com e sem coparticipação, 12 e 24 meses", () => {
  assert.equal(sula.length, 84);
  assert.equal(new Set(sula.map((p) => p.nome)).size, 84);
  for (const p of sula) {
    assert.equal(p.categoria, "CNPJ", p.id);
    assert.equal(p.vidasMinimas, 3, p.id);
    assert.ok(p.fidelidade, p.id);
    assert.equal(p.fidelidadeMeses, p.id.endsWith("-24m") ? 24 : null, p.id);
    assert.equal(!!p.copartTabela, /-30-(12|24)m$/.test(p.id), p.id);
  }
});

test("SulAmérica PME: o preço segue a tabela de cada grupo de vidas", () => {
  // Executivo R1, PME compulsória, 12 meses, sem coparticipação, 0 a 18 anos.
  const r1 = plano("sulamerica-pme-executivo-r1-pme-12m");
  assert.equal(planPrices(r1, vidas(3)).apto, 2124.09);
  assert.equal(planPrices(r1, vidas(5)).apto, 3009.1);
  assert.equal(planPrices(r1, vidas(30)).apto, 16413.3);
  assert.equal(planPrices(r1, vidas(100)).maximo, 99);
  // 24 meses sai mais barato; com coparticipação também.
  assert.equal(plano("sulamerica-pme-executivo-r1-pme-24m").faixasApto[0], 643.67);
  assert.equal(plano("sulamerica-pme-executivo-r1-pme-30-12m").faixasApto[0], 601.82);
  // Direto Nacional tem enfermaria e apartamento; os demais, só apartamento.
  const direto = planPrices(plano("sulamerica-pme-direto-nacional-flex-30-24m"), vidas(5));
  assert.deepEqual([direto.enf, direto.apto, direto.tabelaVidas], [750.25, 825.25, "5 a 29 vidas"]);
  assert.equal(planPrices(r1, vidas(3)).enf, null);
  // Flex e MEI têm os mesmos preços; o MEI vai até 29 vidas.
  const mei = plano("sulamerica-pme-prestige-mei-24m"), flex = plano("sulamerica-pme-prestige-flex-24m");
  assert.deepEqual(mei.faixasApto, flex.faixasApto);
  assert.equal(planPrices(mei, vidas(30)).maximo, 29);
  // A tabela não traz o Prestige MEI de 12 meses para 5 a 29 vidas: ele vai só até 4.
  assert.equal(planPrices(plano("sulamerica-pme-prestige-mei-12m"), vidas(5)).maximo, 4);
  assert.equal(planPrices(plano("sulamerica-pme-prestige-mei-12m"), vidas(4)).apto, 6016);
});

test("SulAmérica PME: área MG-TM e rede só das cidades da área", () => {
  const esp = plano("sulamerica-pme-especial-rc-pme-12m");
  const area = lerArea(esp.areaComercializacao).estados[0].cidades;
  assert.equal(area.length, 78);
  assert.ok(area.includes("Uberlândia") && area.includes("Uberaba") && area.includes("Unaí"));
  assert.ok(vendidoEm(esp, "MG", "Uberlândia") && !vendidoEm(esp, "MG", "Belo Horizonte"));
  assert.deepEqual(redeDaCidade(esp, "Uberaba"), ["Hospital São Marcos de Uberaba", "Hospital Universitário Mario Palmerio"]);
  assert.ok(redeDaCidade(esp, "Uberlândia").includes("Hospital Madrecor"));
  assert.ok(!esp.rede.includes("Juiz de Fora"));
  assert.equal(plano("sulamerica-pme-direto-nacional-pme-12m").rede, "");
  // Coparticipação com o teto da família do plano.
  assert.ok(plano("sulamerica-pme-prestige-pme-30-12m").copartTabela.includes("Consultas médicas | 30% | R$ 207,45"));
  assert.ok(plano("sulamerica-pme-direto-nacional-mei-30-12m").copartTabela.includes("Internações, exceto psiquiátricas | – | R$ 329,49"));
});

test("a fidelidade de 24 meses aparece na proposta, na mensagem e no comparativo", () => {
  const p24 = plano("sulamerica-pme-executivo-r1-pme-24m"), p12 = plano("sulamerica-pme-executivo-r1-pme-12m");
  const corretor = { nome: "C", fone: "34999990000", empresa: "E" }, opts = { copart: true, rede: true, acom: true };
  const pedido = { vidas: vidas(3), over: {}, cliente: "", opts, municipio: "Uberlândia" };
  const pagina = renderizarProposta(montarSnapshot(p24, pedido, corretor), {}, { paraImagem: true });
  assert.ok(pagina.includes("Prazo de fidelidade de 24 meses"));
  assert.ok(buildMsg({ items: [p24], vidas: pedido.vidas, over: {}, nome: "", corretor, opts }).includes("fidelidade de 24 meses"));
  assert.ok(buildMsg({ items: [p12], vidas: pedido.vidas, over: {}, nome: "", corretor, opts }).includes("fidelidade de 12 meses"));
  const comparativo = renderizarComparativo([p12, p24].map((p) => montarSnapshot(p, pedido, corretor)));
  assert.ok(comparativo.includes("12 meses") && comparativo.includes("24 meses"));
  // Proposta antiga, sem os meses guardados, continua com 12.
  const antiga = montarSnapshot(p12, pedido, corretor);
  delete antiga.plano.fidelidadeMeses;
  assert.ok(renderizarProposta(antiga, {}, { paraImagem: true }).includes("Prazo de fidelidade de 12 meses"));
});

test("o banco da versão anterior ganha os meses de fidelidade e os planos SulAmérica PME", (t) => {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-sula-pme-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const caminho = join(pasta, "c.db");
  const antigo = new Banco(caminho, seed);
  antigo.db.exec("DELETE FROM planos WHERE id LIKE 'sulamerica-pme-%'; ALTER TABLE planos DROP COLUMN fidelidade_meses; PRAGMA user_version = 71");
  const doc = Number(antigo.db.prepare("INSERT INTO documentos (nome, tipo) VALUES ('Cartão CNPJ', 'CNPJ')").run().lastInsertRowid);
  antigo.db.prepare("INSERT INTO documentos_planos (documento_id, plano_id) VALUES (?, 'amil-pme-prata-30')").run(doc);
  antigo.fechar();
  const novo = new Banco(caminho, seed);
  try {
    assert.equal(novo.listarPlanos().filter((p) => p.id.startsWith("sulamerica-pme-")).length, 84);
    assert.equal(novo.obterPlano("sulamerica-pme-especial-100-r1-flex-24m").fidelidadeMeses, 24);
    assert.equal(novo.obterPlano("sulamerica-pme-especial-100-r1-flex-12m").fidelidadeMeses, null);
    assert.equal(novo.obterPlano("amil-pme-prata-30").fidelidadeMeses, null);
    // Os documentos são os da lista empresarial.
    const docs = (id) => novo.db.prepare("SELECT COUNT(*) AS n FROM documentos_planos WHERE plano_id = ?").get(id).n;
    assert.equal(docs("sulamerica-pme-prestige-pme-12m"), 1);
  } finally {
    novo.fechar();
  }
});
