import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { carenciaDaColuna, colunasDeCarencia, completarCarencias, gruposDeVidas, lerArea, planPrices, locaisDosPlanos, redeDaCidade, resumoDaRede, vendidoEm } from "../public/js/calculo.js";
import { buildMsg } from "../public/js/mensagem.js";
import { montarSnapshot, renderizarProposta } from "../server/proposta-html.js";
import { renderizarComparativo } from "../server/comparativo-html.js";
import { Banco } from "../server/db.js";
import { criarApp } from "../server/app.js";

const raiz = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const seed = join(raiz, "dados", "planos.json");
const planos = JSON.parse(readFileSync(seed, "utf8"));
const nomesEm = (uf, cidade) => planos.filter((p) => vendidoEm(p, uf, cidade)).map((p) => p.id);

test("lê a área por estado e aponta linhas fora do formato", () => {
  const { estados, invalidas } = lerArea("MG: Uberlândia, Araguari.\ngo: Catalão\nUberaba\nXX: Lugar\nSP:");
  assert.deepEqual(estados, [{ uf: "MG", cidades: ["Uberlândia", "Araguari"] }, { uf: "GO", cidades: ["Catalão"] }]);
  assert.deepEqual(invalidas, ["Uberaba", "XX: Lugar", "SP:"]);
});

test("filtra por estado e cidade, sem diferenciar acento", () => {
  const p = { areaComercializacao: "MG: Uberlândia\nGO: Catalão" };
  assert.ok(vendidoEm(p, "", ""));
  assert.ok(vendidoEm(p, "GO", ""));
  assert.ok(vendidoEm(p, "MG", "uberlandia"));
  assert.ok(!vendidoEm(p, "MG", "Catalão"));
  assert.ok(!vendidoEm(p, "SP", ""));
});

test("a rede mostra só a cidade escolhida", () => {
  const plamedh = planos.find((p) => p.id === "plamedh-pf");
  assert.deepEqual(redeDaCidade(plamedh, "Uberlândia"), ["Hospital UMC", "Hospital do Triângulo"]);
  assert.deepEqual(redeDaCidade(plamedh, "araxa"), ["Melhoramentos Dom Bosco"]);
  assert.deepEqual(redeDaCidade(plamedh, "Prata"), []);
  // Sem cidade escolhida, a rede fica completa.
  assert.equal(redeDaCidade(plamedh, "").length, 6);
});

test("linha sem cidade é da cidade do plano, e traço no nome não é cidade", () => {
  const basic = planos.find((p) => p.id === "plamedh-basic-pme");
  assert.ok(redeDaCidade(basic, "Uberlândia").includes("LABAC – Laboratório de Análises Clínicas"));
  assert.deepEqual(redeDaCidade(basic, "Uberaba"), []);
  const plam = planos.find((p) => p.id === "plam-saude-pf");
  assert.ok(redeDaCidade(plam, "Uberlândia").includes("Laboratório Exame – Unidade Hospital do Triângulo"));
});

test("a Hapvida segue a tabela: total e parcial, área, coparticipação, carências e logo", (t) => {
  const total = planos.find((p) => p.id === "hapvida-nosso-plano-total");
  const parcial = planos.find((p) => p.id === "hapvida-nosso-plano-parcial");
  assert.deepEqual([total.faixasEnf[0], total.faixasApto[0], total.faixasEnf[9], total.faixasApto[9]], [209, 274.63, 1138.78, 1529.99]);
  assert.deepEqual([parcial.faixasEnf[0], parcial.faixasApto[0], parcial.faixasEnf[9], parcial.faixasApto[9]], [294.02, 389.36, 1645.5, 2213.85]);
  for (const p of [total, parcial]) {
    assert.equal(p.faixasEnf.length, 10);
    assert.equal(p.faixasApto.length, 10);
    assert.ok(vendidoEm(p, "MG", "Uberlândia") && !vendidoEm(p, "MG", "Uberaba"));
    assert.equal(p.taxa, 7);
    assert.ok(!p.subtitulo.includes("Affix"));
  }
  const pedido = { vidas: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0], over: {}, cliente: "", opts: { copart: true, rede: true, acom: true }, municipio: "Uberlândia" };
  const corretor = { nome: "C", fone: "34999990000", empresa: "E" };
  const html = renderizarComparativo([total, parcial].map((p) => montarSnapshot(p, pedido, corretor)));
  assert.ok(html.includes("/img/logo-hapvida.png"));
  assert.ok(html.includes("R$ 209,00") && html.includes("R$ 389,36"));
  const linha = (titulo) => [...html.matchAll(new RegExp(`<th scope="row">${titulo}</th>((?:<td[^>]*>.*?</td>)+)`, "g"))][0]?.[1].match(/<td[^>]*>(.*?)<\/td>/g).map((c) => c.replace(/<[^>]+>/g, ""));
  assert.deepEqual(linha("Consulta")?.slice(0, 2), ["R$ 27,83", "—"]);
  assert.deepEqual(linha("Pronto-socorro"), ["R$ 47,77", "—"]);
  assert.equal(linha("Exames básicos")[0], "30 dias");
  assert.equal(linha("Internação")[0], "180 dias");
  assert.equal(linha("Parto")[0], "300 dias");
  assert.equal(linha("Preexistência")[0], "24 meses");
  assert.deepEqual(redeDaCidade(total, "Uberlândia"), ["Hospital e Maternidade Madrecor", "Clínica e Diagnóstico Uberlândia", "Clínica Marechal Deodoro"]);
  assert.deepEqual(redeDaCidade(parcial, "Uberlândia"), redeDaCidade(total, "Uberlândia"));
  // Com a Amil, o Madrecor aparece numa linha só, marcado nos dois planos.
  const amil = planos.find((p) => p.id === "amil-prata-mg1-total");
  const lado = renderizarComparativo([total, amil].map((p) => montarSnapshot(p, pedido, corretor)));
  assert.equal(lado.match(/Madrecor/g).length, 1);
  // O banco da versão anterior recebe a rede, e a rede já cadastrada à mão não muda.
  const pasta = mkdtempSync(join(tmpdir(), "cotador-hapvida-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const caminho = join(pasta, "c.db");
  const antigo = new Banco(caminho, seed);
  antigo.db.exec("UPDATE planos SET rede = '', taxa = NULL, subtitulo = subtitulo || ' (Affix)' WHERE id = 'hapvida-nosso-plano-total'; UPDATE planos SET rede = 'Minha rede', taxa = 12 WHERE id = 'hapvida-nosso-plano-parcial'; PRAGMA user_version = 22");
  antigo.fechar();
  const novo = new Banco(caminho, seed);
  assert.equal(novo.obterPlano("hapvida-nosso-plano-total").rede, "Hospital e Maternidade Madrecor\nClínica e Diagnóstico Uberlândia\nClínica Marechal Deodoro");
  assert.equal(novo.obterPlano("hapvida-nosso-plano-parcial").rede, "Minha rede");
  assert.equal(novo.obterPlano("hapvida-nosso-plano-total").taxa, 7);
  assert.equal(novo.obterPlano("hapvida-nosso-plano-total").subtitulo, "Coparticipação total – Enfermaria e Apartamento, coletivo por adesão");
  assert.equal(novo.obterPlano("hapvida-nosso-plano-parcial").taxa, 12);
  novo.fechar();
});

test("os planos PME da Hapvida seguem as cotações de Uberlândia e Uberaba", (t) => {
  const plano = (id) => planos.find((p) => p.id === id);
  const soma = (v) => Math.round(v.reduce((a, b) => a + b, 0) * 100) / 100;
  const ids = ["hapvida-nosso-plano-pme-total", "hapvida-nosso-plano-pme-parcial", "hapvida-nosso-plano-pme-uberaba-total", "hapvida-nosso-plano-pme-uberaba-parcial"];
  // Total de cada PDF com uma pessoa em cada faixa: enfermaria e apartamento.
  assert.deepEqual(ids.map((id) => [soma(plano(id).faixasEnf), soma(plano(id).faixasApto)]), [[2871.61, 3187.04], [4225.55, 4690.03], [4281.32, 5766.67], [6273.81, 8461.8]]);
  assert.deepEqual(ids.map((id) => plano(id).nome), ["HAPVIDA NOSSO PLANO UBERLÂNDIA", "HAPVIDA NOSSO PLANO UBERLÂNDIA PARCIAL", "HAPVIDA NOSSO PLANO UBERABA", "HAPVIDA NOSSO PLANO UBERABA PARCIAL"]);
  for (const id of ids) {
    const p = plano(id);
    assert.equal(p.categoria, "CNPJ", id);
    // PME de 1 a 99 vidas, com uma tabela só.
    assert.equal(p.vidasMinimas, undefined, id);
    assert.equal(p.tabelasPorVidas, undefined, id);
    const cidade = id.includes("uberaba") ? "Uberaba" : "Uberlândia";
    assert.ok(vendidoEm(p, "MG", cidade) && !vendidoEm(p, "MG", cidade === "Uberaba" ? "Uberlândia" : "Uberaba"), id);
    assert.ok(p.carenciaTabela.includes("Parto a termo | 300 dias"), id);
    assert.ok(p.extras.includes(cidade === "Uberaba" ? "R$ 15,00" : "Taxa de cadastro de R$ 20,00"), id);
    assert.ok(p.copartTabela.includes(id.endsWith("total") ? "Consultas eletivas | R$ 47,77" : "Terapias neurológicas especiais | R$ 86,36"), id);
  }
  assert.ok(!plano("hapvida-nosso-plano-pme-parcial").copartTabela.includes("Consultas"));
  assert.equal(plano("hapvida-nosso-plano-pme-uberaba-total").rede, "");
  assert.equal(planPrices(plano("hapvida-nosso-plano-pme-uberaba-total"), [1, 0, 0, 0, 0, 0, 0, 0, 0, 0], {}).enf, 174.44);
  // O banco das versões anteriores recebe a tabela atual; plano editado à mão fica como está.
  const pasta = mkdtempSync(join(tmpdir(), "cotador-hapvida-pme-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const caminho = join(pasta, "c.db");
  const antigo = new Banco(caminho, seed);
  const promo = (id, primeira, extra = {}) => antigo.gravarPlano(id, { ...plano(id), faixasEnf: [primeira, ...plano(id).faixasEnf.slice(1)], vidasMinimas: 2, tabelasPorVidas: [{ aPartirDe: 30, ate: 99, faixasEnf: plano(id).faixasEnf, faixasApto: plano(id).faixasApto }], ...extra });
  promo("hapvida-nosso-plano-pme-total", 170.72, { nome: "HAPVIDA NOSSO PLANO" });
  promo("hapvida-nosso-plano-pme-parcial", 999);
  promo("hapvida-nosso-plano-pme-uberaba-total", 120.59);
  antigo.db.exec("PRAGMA user_version = 34");
  antigo.fechar();
  const novoBanco = new Banco(caminho, seed);
  const udi = novoBanco.obterPlano("hapvida-nosso-plano-pme-total");
  assert.deepEqual([udi.nome, udi.faixasEnf[0], udi.vidasMinimas ?? null, udi.tabelasPorVidas ?? null], ["HAPVIDA NOSSO PLANO UBERLÂNDIA", 114.32, null, null]);
  assert.equal(novoBanco.obterPlano("hapvida-nosso-plano-pme-parcial").faixasEnf[0], 999);
  assert.equal(novoBanco.obterPlano("hapvida-nosso-plano-pme-uberaba-total").faixasEnf[0], 174.44);
  novoBanco.fechar();
});

test("o Hapvida pessoa física de Uberaba segue a tabela: valores, área, taxa e coparticipação", (t) => {
  const total = planos.find((p) => p.id === "hapvida-nosso-plano-uberaba-total");
  const parcial = planos.find((p) => p.id === "hapvida-nosso-plano-uberaba-parcial");
  const soma = (v) => Math.round(v.reduce((a, b) => a + b, 0) * 100) / 100;
  // Total do PDF com uma pessoa em cada faixa.
  assert.deepEqual([soma(total.faixasEnf), soma(total.faixasApto), soma(parcial.faixasEnf), soma(parcial.faixasApto)], [3780.26, 5103.31, 5704.89, 7702.31]);
  for (const p of [total, parcial]) {
    assert.equal(p.categoria, "PF");
    assert.equal(p.taxa, 7);
    assert.ok(vendidoEm(p, "MG", "Uberaba") && !vendidoEm(p, "MG", "Uberlândia"));
    assert.ok(p.carenciaTabela.includes("Cobertura Parcial Temporária (doenças e lesões preexistentes) | 24 meses"));
  }
  assert.ok(total.copartTabela.includes("Consultas eletivas | R$ 27,83"));
  assert.ok(!parcial.copartTabela.includes("Consultas"));
  // O banco da versão anterior recebe os dois planos.
  const pasta = mkdtempSync(join(tmpdir(), "cotador-hapvida-pf-uba-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const caminho = join(pasta, "c.db");
  const antigo = new Banco(caminho, seed);
  antigo.db.exec("DELETE FROM planos WHERE id LIKE 'hapvida-nosso-plano-uberaba-%'; PRAGMA user_version = 33");
  antigo.fechar();
  const novo = new Banco(caminho, seed);
  assert.equal(novo.obterPlano("hapvida-nosso-plano-uberaba-parcial").faixasApto[9], 1882.53);
  novo.fechar();
});

test("os planos PME da Unimed seguem a tabela: valores, área, coparticipação e carências", (t) => {
  const ids = ["unimed-pleno-on-pme", "unimed-udiplan-on-pme", "unimed-pontual-on-pme", "unimed-uniplan-on-pme"];
  const pme = ids.map((id) => planos.find((p) => p.id === id));
  // Total do PDF com uma pessoa em cada faixa.
  const soma = (v) => Math.round(v.reduce((a, b) => a + b, 0) * 100) / 100;
  assert.deepEqual(pme.map((p) => [soma(p.faixasEnf), soma(p.faixasApto)]), [[4317.56, 5574.13], [5155.74, 6663.75], [6161.14, 7971.04], [7166.42, 9277.28]]);
  for (const p of pme) {
    assert.equal(p.categoria, "CNPJ");
    // Contratação a partir de 2 vidas.
    assert.equal(p.vidasMinimas, 2);
    assert.ok(p.subtitulo.includes("(2 a 99 vidas)"));
    assert.equal(planPrices(p, [1, 0, 0, 0, 0, 0, 0, 0, 0, 0]).minimo, 2);
    // Tabela 2027: o preço depende do número de vidas.
    const grupo = (n) => planPrices(p, [n, 0, 0, 0, 0, 0, 0, 0, 0, 0]).tabelaVidas;
    assert.deepEqual([2, 10, 11, 29, 30, 79, 80, 99].map(grupo), ["2 a 10 vidas", "2 a 10 vidas", "11 a 29 vidas", "11 a 29 vidas", "30 a 79 vidas", "30 a 79 vidas", "80 a 99 vidas", "80 a 99 vidas"]);
    assert.equal(planPrices(p, [100, 0, 0, 0, 0, 0, 0, 0, 0, 0]).maximo, 99);
    assert.ok(p.descricao.includes("filhos até 30 anos incompletos. Agregados"));
    assert.ok(vendidoEm(p, "MG", "Uberlândia") && vendidoEm(p, "MG", "Centralina") && !vendidoEm(p, "MG", "Uberaba"));
  }
  const pedido = { vidas: [2, 0, 0, 0, 0, 0, 0, 0, 0, 0], over: {}, cliente: "", opts: { copart: true, rede: true, acom: true }, municipio: "Uberlândia" };
  const corretor = { nome: "C", fone: "34999990000", empresa: "E" };
  const html = renderizarComparativo(pme.map((p) => montarSnapshot(p, pedido, corretor)));
  assert.ok(html.includes("/img/logo-unimed.png"));
  assert.ok(html.includes("R$ 391,56") && html.includes("R$ 824,68"));
  const linha = (titulo) => [...html.matchAll(new RegExp(`<th scope="row">${titulo}</th>((?:<td[^>]*>.*?</td>)+)`, "g"))][0]?.[1].match(/<td[^>]*>(.*?)<\/td>/g).map((c) => c.replace(/<[^>]+>/g, ""));
  assert.deepEqual(linha("Consulta"), Array(4).fill("R$ 40,00"));
  assert.deepEqual(linha("Pronto-socorro"), Array(4).fill("R$ 55,00"));
  assert.deepEqual(linha("Internação em apartamento"), Array(4).fill("R$ 150,00"));
  assert.ok(html.includes("Prazo de fidelidade") || html.includes("Fidelidade"));
  // Carências com as três colunas de redução (PRC 10, 20 e 50).
  for (const p of pme) {
    const car = p.carenciaTabela.split("\n");
    assert.ok(car[0].startsWith("Procedimentos | PRC 10") && car[0].includes("| PRC 20") && car[0].includes("| PRC 50"), p.id);
    assert.ok(car.includes("Exames Especializados | 180 dias | 120 dias | 24 horas"), p.id);
    assert.ok(car.includes("CPT | 720 dias | 720 dias | 720 dias"), p.id);
  }
  // O banco das versões anteriores recebe a tabela nova; carência editada à mão fica como está.
  const pasta = mkdtempSync(join(tmpdir(), "cotador-unimed-car-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const caminho = join(pasta, "c.db");
  const antigo = new Banco(caminho, seed);
  const tabelaAntiga = "Procedimentos | PRC 10 – contratual\nPronto Socorro | 24 horas\nConsulta Eletiva | 24 horas\nExames de Rotina | 24 horas\nExames Básicos | 60 dias\nExames Intermediário | 90 dias\nExames Avançados | 180 dias\nExames Especializado | 180 dias\nInternações | 180 dias\nParto | 300 dias\nTerapias | 180 dias\nCPT | 720 dias";
  antigo.gravarPlano(ids[0], { ...pme[0], carenciaTabela: tabelaAntiga });
  antigo.gravarPlano(ids[1], { ...pme[1], carenciaTabela: "Item | Prazo\nParto | 300 dias\nTerapias | 180 dias\nCPT | 720 dias" });
  antigo.db.exec("PRAGMA user_version = 35");
  antigo.fechar();
  const novo = new Banco(caminho, seed);
  assert.equal(novo.obterPlano(ids[0]).carenciaTabela, pme[0].carenciaTabela);
  assert.equal(novo.obterPlano(ids[1]).carenciaTabela, "Item | Prazo\nParto | 300 dias\nTerapias | 180 dias\nCPT | 720 dias");
  novo.fechar();
  // Rede de cada plano conforme a tabela da Unimed: hospitais e os dois laboratórios.
  const rede = (id) => pme[ids.indexOf(id)].rede.split("\n");
  assert.deepEqual(pme.map((p) => p.rede.split("\n").length), [7, 7, 6, 7]);
  for (const p of pme) assert.ok(["Hospital UMC", "Hospital Santa Clara", "Orthomed Center", "Laboratório Labormed", "Laboratório Check Up"].every((h) => p.rede.split("\n").includes(h)), p.id);
  assert.ok(rede("unimed-pleno-on-pme").includes("APS (Atenção Primária à Saúde)") && !rede("unimed-pleno-on-pme").includes("Hospital Santa Genoveva"));
  assert.ok(!rede("unimed-pontual-on-pme").includes("Hospital Santa Marta"));
  // Banco antigo: rede original troca pela nova; rede editada à mão fica.
  const pastaRede = mkdtempSync(join(tmpdir(), "cotador-unimed-rede-"));
  t.after(() => rmSync(pastaRede, { recursive: true, force: true }));
  const caminhoRede = join(pastaRede, "c.db");
  const velho = new Banco(caminhoRede, seed);
  velho.gravarPlano(ids[0], { ...pme[0], rede: "Hospital Santa Clara\nHospital Santa Marta\nHospital UMC\nHospital Orthomed" });
  velho.gravarPlano(ids[2], { ...pme[2], rede: "" });
  velho.gravarPlano(ids[3], { ...pme[3], rede: "Minha rede" });
  velho.db.exec("PRAGMA user_version = 36");
  velho.fechar();
  const atual = new Banco(caminhoRede, seed);
  assert.equal(atual.obterPlano(ids[0]).rede, pme[0].rede);
  assert.equal(atual.obterPlano(ids[2]).rede, pme[2].rede);
  assert.equal(atual.obterPlano(ids[3]).rede, "Minha rede");
  atual.fechar();
});

test("a Aurora segue a tabela: valores, área, rede por cidade e comparativo", (t) => {
  const aurora = planos.find((p) => p.id === "aurora-saude-pf");
  assert.equal(aurora.faixasEnf.length, 10);
  assert.equal(aurora.faixasApto.length, 10);
  assert.equal(aurora.faixasEnf[0], 188.56);
  assert.equal(aurora.faixasApto[9], 1564.38);
  assert.ok(vendidoEm(aurora, "MG", "Uberaba") && vendidoEm(aurora, "MG", "Campo Florido") && !vendidoEm(aurora, "MG", "Uberlândia"));
  assert.equal(redeDaCidade(aurora, "Uberaba").length, 10);
  assert.equal(redeDaCidade(aurora, "Patos de Minas").length, 15);
  assert.ok(redeDaCidade(aurora, "Uberaba").includes("Hospital Santa Lúcia"));
  assert.deepEqual(redeDaCidade(aurora, "Araxá"), []);
  const pedido = { vidas: [0, 1, 0, 0, 0, 0, 0, 0, 0, 0], over: {}, cliente: "", opts: { copart: true, rede: true, acom: true }, municipio: "Uberaba" };
  const corretor = { nome: "C", fone: "34999990000", empresa: "E" };
  // Os produtos adicionais são pagos à parte: não podem aparecer como inclusos na proposta.
  assert.deepEqual(montarSnapshot(aurora, pedido, corretor).plano.beneficios, []);
  const amil = planos.find((p) => p.id === "amil-ouro-total");
  const html = renderizarComparativo([aurora, amil].map((p) => montarSnapshot(p, pedido, corretor)));
  assert.ok(html.includes("/img/logo-aurora.png"));
  assert.ok(html.includes("R$ 207,69") && html.includes("R$ 314,07"));
  const linha = (titulo) => html.match(new RegExp(`<th scope="row">${titulo}</th><td[^>]*>(.*?)</td>`))?.[1];
  assert.equal(linha("Consulta"), "R$ 45,00");
  assert.equal(linha("Pronto-socorro"), "R$ 60,00");
  assert.equal(linha("Internação em enfermaria"), "R$ 130,00");
  assert.equal(linha("Internação em apartamento"), "R$ 200,00");
  assert.equal(linha("Exames básicos"), "24 horas");
  assert.equal(linha("Internação"), "180 dias");
  assert.equal(linha("Parto"), "300 dias");
  assert.equal(linha("Preexistência"), "24 meses");
  const pasta = mkdtempSync(join(tmpdir(), "cotador-aurora-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const caminho = join(pasta, "c.db");
  const antigo = new Banco(caminho, seed);
  antigo.excluirPlano("aurora-saude-pf");
  antigo.db.exec("PRAGMA user_version = 13");
  antigo.fechar();
  const novo = new Banco(caminho, seed);
  assert.equal(novo.obterPlano("aurora-saude-pf").nome, "AURORA SAÚDE");
  // Entra uma vez só: quem excluir o plano depois não o recebe de volta.
  novo.excluirPlano("aurora-saude-pf");
  novo.fechar();
  const depois = new Banco(caminho, seed);
  assert.ok(!depois.obterPlano("aurora-saude-pf"));
  depois.fechar();
});

test("a SulAmérica tem a rede de cada cidade, conforme a tabela", () => {
  const especial = planos.find((p) => p.id === "sulamerica-especial-100-rc");
  const direto = planos.find((p) => p.id === "sulamerica-direto-nacional");
  assert.deepEqual(redeDaCidade(especial, "Uberaba"), ["Hospital São Marcos", "Hospital Universitário Mário Palmerio", "Hospital da Criança", "Laboratório Santa Lucilia"]);
  assert.deepEqual(redeDaCidade(especial, "Prata"), ["Hospital e Mat. Renascer", "Biomed"]);
  // Nova Lima: Labclass não atende o Clássico, mas atende o Especial. Na tabela do Direto as colunas são outras.
  assert.ok(redeDaCidade(especial, "Nova Lima").includes("Labclass"));
  assert.ok(redeDaCidade(especial, "Ituiutaba").includes("Arantes Medicina Laboratorial"));
  assert.ok(!redeDaCidade(direto, "Ituiutaba").includes("Arantes Medicina Laboratorial"));
  // Uberlândia continua com a mesma lista, e sem cidade escolhida a proposta não traz centenas de linhas.
  assert.deepEqual(redeDaCidade(direto, ""), ["Madrecor Hospital", "Uberlândia Medical Center", "Anatomo", "Check Up Laboratório de Análises Clínicas", "Labormed"]);
  assert.deepEqual(redeDaCidade(direto, "Uberlândia"), redeDaCidade(direto, ""));
  // Toda cidade da rede está na área, senão a linha seria tomada como de Uberlândia.
  for (const p of planos.filter((x) => x.id.startsWith("sulamerica-") && x.categoria === "PF")) {
    const area = lerArea(p.areaComercializacao).estados[0].cidades;
    assert.ok(area.includes("Timóteo") && area.includes("Tiradentes"));
    // O Clássico 100 não chega ao Triângulo Mineiro.
    assert.equal(area.includes("Uberlândia"), !p.id.startsWith("sulamerica-classico-100"), p.id);
    for (const l of p.rede.split("\n")) {
      const m = l.match(/ – ([^–]+)$/);
      if (m) assert.ok(vendidoEm(p, "MG", m[1]), `${p.id}: ${l}`);
    }
  }
});

test("ao atualizar, recebe a rede por cidade sem trocar rede editada", (t) => {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-rede-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const caminho = join(pasta, "c.db");
  const antigo = new Banco(caminho, seed);
  const direto = planos.find((p) => p.id === "sulamerica-direto-nacional");
  const especial = planos.find((p) => p.id === "sulamerica-especial-100-rc");
  antigo.db.prepare("UPDATE planos SET rede = ? WHERE id = ?").run(redeDaCidade(direto, "").join("\n"), direto.id);
  antigo.db.prepare("UPDATE planos SET rede = ? WHERE id = ?").run("Hospital Meu", especial.id);
  antigo.db.exec("UPDATE planos SET area_comercializacao = REPLACE(area_comercializacao, 'Timóteo, Tiradentes', 'Timóteo Tiradentes')");
  antigo.db.exec("PRAGMA user_version = 12");
  antigo.fechar();
  const novo = new Banco(caminho, seed);
  assert.equal(novo.obterPlano(direto.id).rede, direto.rede);
  assert.equal(novo.obterPlano(especial.id).rede, "Hospital Meu");
  assert.ok(novo.obterPlano(direto.id).areaComercializacao.includes("Timóteo, Tiradentes"));
  novo.fechar();
});

test("uma tabela nova, no formato da leitura, já separa a rede por cidade", () => {
  const novo = {
    cidade: "Triângulo Mineiro",
    areaComercializacao: "MG: Uberaba, Patos de Minas, Araxá",
    rede: "Hospital Santa Lúcia – Uberaba\nLaboratório Salk – Uberaba\nHospital Vera Cruz – Patos de Minas\nCLIMA – Clínica de Imagem",
  };
  assert.deepEqual(redeDaCidade(novo, "Patos de Minas"), ["Hospital Vera Cruz", "CLIMA – Clínica de Imagem"]);
  assert.ok(vendidoEm(novo, "MG", "Araxá"));
  assert.deepEqual(resumoDaRede(novo), {
    cidades: [{ cidade: "Patos de Minas", total: 1 }, { cidade: "Uberaba", total: 2 }],
    semCidade: 1,
    destinoSemCidade: "",
  });
  assert.equal(resumoDaRede({ ...novo, cidade: "uberaba" }).destinoSemCidade, "Uberaba");
});

test("plano sem área ou com região no lugar da cidade não perde a rede", () => {
  assert.deepEqual(redeDaCidade({ rede: "Hospital A\nHospital B – Araxá", cidade: "Uberlândia", areaComercializacao: "" }, "Uberaba"), ["Hospital A", "Hospital B – Araxá"]);
  assert.deepEqual(redeDaCidade({ rede: "Hospital A\nHospital B – Araxá", cidade: "Triângulo Mineiro", areaComercializacao: "MG: Araxá, Prata" }, "Prata"), ["Hospital A"]);
});

test("mensagem, imagem e comparativo usam a rede da cidade", () => {
  const plamedh = planos.find((p) => p.id === "plamedh-pf"), amil = planos.find((p) => p.id === "amil-ouro-total");
  const corretor = { nome: "C", fone: "34999990000", empresa: "E" }, opts = { copart: true, rede: true, acom: true };
  const pedido = { vidas: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0], over: {}, cliente: "", opts, municipio: "Ituiutaba" };
  const msg = buildMsg({ items: [plamedh], vidas: pedido.vidas, over: {}, nome: "", corretor, opts, cidade: "Ituiutaba" });
  assert.ok(msg.includes("🏨 *Rede Credenciada em Ituiutaba*\n• Hospital Nossa Senhora da Abadia\n"));
  assert.ok(!msg.includes("Hospital UMC"));
  const snap = montarSnapshot(plamedh, pedido, corretor);
  assert.deepEqual(snap.plano.rede, ["Hospital Nossa Senhora da Abadia"]);
  const pagina = renderizarProposta(snap, {}, { paraImagem: true });
  assert.ok(pagina.includes("Rede Credenciada em Ituiutaba") && pagina.includes("Hospital Nossa Senhora da Abadia") && !pagina.includes("Hospital UMC"));
  const comparativo = renderizarComparativo([plamedh, plamedh].map((p) => montarSnapshot(p, pedido, corretor)));
  assert.ok(comparativo.includes("Rede credenciada em Ituiutaba") && !comparativo.includes("Hospital UMC"));
  // Sem rede na cidade, a seção some em vez de mostrar outra cidade.
  const semRede = buildMsg({ items: [amil], vidas: pedido.vidas, over: {}, nome: "", corretor, opts, cidade: "Uberaba" });
  assert.ok(!semRede.includes("Rede Credenciada") && !semRede.includes("Madrecor"));
  // Sem cidade, nada muda.
  const completa = buildMsg({ items: [plamedh], vidas: pedido.vidas, over: {}, nome: "", corretor, opts });
  assert.ok(completa.includes("🏨 *Rede Credenciada*\n• Hospital UMC – Uberlândia\n"));
});

test("a cotação guarda a cidade, e a cotação antiga continua abrindo", (t) => {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-cid-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const caminho = join(pasta, "c.db");
  const banco = new Banco(caminho, seed);
  const base = { fone: "34999990000", cliente: "Maria", tipo: "PF", idades: "", vidas: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0], over: {}, planos: [{ id: "amil-ouro-total", nome: "AMIL OURO", enf: 1, apto: 2 }], mensagem: "m" };
  const antiga = banco.salvarCotacao(base).cotacao;
  assert.equal(antiga.municipio, "");
  const { cotacao, duplicada } = banco.salvarCotacao({ ...base, uf: "MG", municipio: "Uberaba" });
  // Mesma mensagem em outra cidade é outra cotação.
  assert.equal(duplicada, false);
  assert.equal(cotacao.uf, "MG");
  assert.equal(cotacao.municipio, "Uberaba");
  assert.equal(banco.salvarCotacao({ ...base, uf: "MG", municipio: "Uberaba" }).duplicada, true);
  banco.db.exec("PRAGMA user_version = 14");
  banco.fechar();
  const depois = new Banco(caminho, seed);
  assert.equal(depois.obterCotacao(cotacao.id).municipio, "Uberaba");
  depois.fechar();
});

test("toda tabela de carências traz terapias e preexistência", () => {
  assert.equal(completarCarencias("Item | A | B\nParto | 300 dias | 300 dias"), "Item | A | B\nParto | 300 dias | 300 dias\nTerapias | 180 dias | 180 dias\nDoenças e lesões preexistentes | 24 meses | 24 meses");
  // Fica antes da preexistência que já existe.
  assert.equal(completarCarencias("Item | A\nParto | 300 dias\nCPT | 720 dias"), "Item | A\nParto | 300 dias\nTerapias | 180 dias\nCPT | 720 dias");
  // O que já existe não muda, inclusive prazos reduzidos.
  const pronta = "Item | A | B\nTerapias Simples | 180 dias | 60 dias\nCobertura Parcial Temporária | 720 dias | 720 dias";
  assert.equal(completarCarencias(pronta), pronta);
  // Citações que não são a linha do assunto não contam.
  const citacoes = completarCarencias("Item | A\nExames, Exceto em Terapias | 1 dia\nInternação (Não Relacionada a Doenças Preexistentes) | 180 dias");
  assert.ok(citacoes.includes("Terapias | 180 dias") && citacoes.includes("Doenças e lesões preexistentes | 24 meses"));
  assert.equal(completarCarencias(""), "");
  for (const p of planos) assert.equal(completarCarencias(p.carenciaTabela), p.carenciaTabela, p.id);
});

test("o comparativo mostra terapias e preexistência em todos os planos", () => {
  const corretor = { nome: "C", fone: "34999990000", empresa: "E" };
  const pedido = { vidas: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0], over: {}, cliente: "", opts: { copart: true, rede: true, acom: true } };
  for (let i = 0; i < planos.length; i += 6) {
    const grupo = planos.slice(i, i + 6);
    const html = renderizarComparativo((grupo.length > 1 ? grupo : [grupo[0], planos[0]]).map((p) => montarSnapshot(p, pedido, corretor)));
    const secao = html.slice(html.indexOf(">Carências<"));
    for (const titulo of ["Terapias", "Preexistência"]) {
      const linha = secao.match(new RegExp(`<th scope="row">${titulo}</th>(.*?)</tr>`))[1];
      const valores = [...linha.matchAll(/<td[^>]*>(.*?)<\/td>/g)].map((m) => m[1]);
      assert.deepEqual([...new Set(valores)], [titulo === "Terapias" ? "180 dias" : "24 meses"], `${titulo}: ${grupo.map((p) => p.id)}`);
    }
  }
});

test("ao atualizar e ao salvar, a tabela recebe as duas linhas", async (t) => {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-car-"));
  const caminho = join(pasta, "c.db");
  const antigo = new Banco(caminho, seed);
  antigo.gravarPlano("meu-plano", { ...planos[0], id: "meu-plano", nome: "MEU", carenciaTabela: "Item | Prazo\nParto | 300 dias" });
  antigo.db.exec("PRAGMA user_version = 15");
  antigo.fechar();
  const banco = new Banco(caminho, seed);
  assert.equal(banco.obterPlano("meu-plano").carenciaTabela, "Item | Prazo\nParto | 300 dias\nTerapias | 180 dias\nDoenças e lesões preexistentes | 24 meses");
  const app = criarApp({ banco, pastaPublica: join(raiz, "public"), pastaUploads: join(pasta, "u"), pastaBackups: join(pasta, "b"), env: {} });
  const servidor = await new Promise((ok) => { const s = app.listen(0, "127.0.0.1", () => ok(s)); });
  t.after(() => new Promise((fim) => { servidor.closeAllConnections(); servidor.close(() => { banco.fechar(); rmSync(pasta, { recursive: true, force: true }); fim(); }); }));
  const r = await fetch(`http://127.0.0.1:${servidor.address().port}/api/planos`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ nome: "NOVO CAR", categoria: "PF", carenciaTabela: "Item | Prazo\nParto | 300 dias" }) });
  assert.ok(r.ok);
  assert.ok(banco.listarPlanos().find((p) => p.nome === "NOVO CAR").carenciaTabela.includes("Terapias | 180 dias"));
});

test("Amil PME: o preço muda com o total de vidas, de 2 a 99", () => {
  const amil = planos.filter((p) => p.id.startsWith("amil-pme-"));
  assert.equal(amil.length, 48);
  assert.equal(new Set(amil.map((p) => p.nome)).size, 48);
  const prata = amil.find((p) => p.id === "amil-pme-prata-30");
  const grupo = (n, faixa = 0) => { const vidas = Array(10).fill(0); vidas[faixa] = n; return planPrices(prata, vidas); };
  assert.deepEqual(gruposDeVidas(prata).map((g) => g.nome), ["2 a 4 vidas", "5 a 29 vidas", "30 a 99 vidas"]);
  // Valores do PDF, 0 a 18 anos: 188,99 (2 a 4), 169,98 (5 a 29) e 164,99 (30 a 99, compulsório).
  assert.deepEqual([2, 4, 5, 29, 30, 99].map((n) => [grupo(n).enf, grupo(n).tabelaVidas]), [[377.98, "2 a 4 vidas"], [755.96, "2 a 4 vidas"], [849.9, "5 a 29 vidas"], [4929.42, "5 a 29 vidas"], [4949.7, "30 a 99 vidas"], [16334.01, "30 a 99 vidas"]]);
  assert.deepEqual([grupo(1).minimo, grupo(1).enf], [2, null]);
  assert.deepEqual([grupo(100).maximo, grupo(100).apto], [99, null]);
  // MEI tem preço próprio; o Platinum é só apartamento.
  const mei = amil.find((p) => p.id === "amil-pme-prata-30-mei");
  assert.equal(planPrices(mei, [2, 0, 0, 0, 0, 0, 0, 0, 0, 0]).enf, 451.7);
  const r2 = amil.find((p) => p.id === "amil-pme-platinum-r2-parcial");
  const v = planPrices(r2, [0, 0, 0, 0, 0, 0, 0, 0, 0, 5]);
  assert.deepEqual([v.enf, v.apto], [null, 11576.1]);
  // A mensagem e a proposta dizem qual tabela de vidas foi usada.
  const pedido = { vidas: [5, 0, 0, 0, 0, 0, 0, 0, 0, 0], over: {}, cliente: "", opts: { copart: true, rede: true, acom: true }, municipio: "Uberlândia" };
  const msg = buildMsg({ items: [prata], vidas: pedido.vidas, over: {}, nome: "", corretor: { nome: "C", fone: "", empresa: "" }, opts: pedido.opts });
  assert.ok(msg.includes("5 vidas · preço para empresas de 5 a 29 vidas"));
  const snap = montarSnapshot(prata, pedido, { nome: "C", fone: "34999990000", empresa: "E" });
  assert.equal(snap.precos.tabelaVidas, "5 a 29 vidas");
  assert.ok(renderizarProposta(snap, { token: "x".repeat(24) }).includes("preço de 5 a 29 vidas"));
  // Rede dos PDFs da Amil: o UMC atende Ouro e Platinum, mas não Prata.
  const ouro = amil.find((p) => p.id === "amil-pme-ouro-30");
  assert.ok(redeDaCidade(ouro, "Uberlândia").includes("Uberlândia Medical Center - UMC"));
  assert.ok(!redeDaCidade(prata, "Uberlândia").includes("Uberlândia Medical Center - UMC"));
  assert.ok(redeDaCidade(prata, "Uberlândia").includes("Hospital Santa Genoveva"));
  assert.ok(redeDaCidade(prata, "Uberaba").includes("Hospital São Marcos de Uberaba"));
  // Benefícios exclusivos Amil em todos, e o reembolso só onde existe.
  for (const p of amil) {
    assert.ok(p.mostrarExtras && p.extras.startsWith("🦷 Plano odontológico sem custo por 12 meses"), p.id);
    assert.ok(p.extras.includes("🚑 Amil Resgate sem custo por 12 meses"), p.id);
    assert.equal(p.extras.includes("Reembolso"), !/^amil-pme-(interior-mg1-)?prata/.test(p.id), p.id);
  }
  assert.ok(montarSnapshot(prata, pedido, { nome: "C", fone: "34999990000", empresa: "E" }).plano.beneficios.includes("📱 Telemedicina"));
  // Carências: as mesmas do plano adesão da Amil.
  assert.equal(prata.carenciaTabela, planos.find((p) => p.id === "amil-prata-mg1-total").carenciaTabela);
  // Coparticipação da Linha Amil: Platinum tem limites próprios.
  assert.ok(amil.find((p) => p.id === "amil-pme-platinum-r1-30").copartTabela.includes("Internação | – | 400,00"));
  // No comparativo, a Santa Clara da Amil e a da Unimed ficam numa linha só.
  const unimed = planos.find((p) => p.id === "unimed-pleno-on-pme");
  const lado = renderizarComparativo([ouro, unimed].map((p) => montarSnapshot(p, pedido, { nome: "C", fone: "34999990000", empresa: "E" })));
  assert.equal(lado.match(/Santa Clara/g).length, 1);
});

test("restaurar um backup antigo traz os planos e as correções das versões seguintes", (t) => {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-restaura-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  // Um backup feito antes da Amil PME (versão 25): sem os planos e sem as colunas de vidas.
  const antigo = new Banco(join(pasta, "antigo.db"), seed);
  for (const p of planos.filter((x) => x.id.startsWith("amil-pme-"))) antigo.excluirPlano(p.id);
  antigo.db.exec("UPDATE planos SET vidas_minimas = NULL WHERE id LIKE 'unimed-%-pme'; ALTER TABLE planos DROP COLUMN vidas_minimas; ALTER TABLE planos DROP COLUMN tabelas_por_vidas; PRAGMA user_version = 25");
  const backup = antigo.gerarBackup();
  antigo.fechar();
  const banco = new Banco(join(pasta, "atual.db"), seed);
  banco.restaurar(backup);
  assert.equal(banco.listarPlanos().filter((p) => p.id.startsWith("amil-pme-")).length, 48);
  assert.ok(banco.obterPlano("amil-pme-prata-30").carenciaTabela.startsWith("Tipo de Carência"));
  assert.ok(banco.obterPlano("amil-pme-prata-30").extras.includes("📱 Telemedicina"));
  assert.equal(banco.obterPlano("unimed-pleno-on-pme").vidasMinimas, 2);
  banco.fechar();
});

test("proposta com plano que não aceita o tamanho do grupo é recusada, sem salvar link pela metade", async (t) => {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-minimo-"));
  const banco = new Banco(join(pasta, "c.db"), seed);
  const app = criarApp({ banco, pastaPublica: join(raiz, "public"), pastaUploads: join(pasta, "u"), pastaBackups: join(pasta, "b"), env: {}, linkPublico: () => ({ estado: "ativo", url: "http://exemplo" }) });
  const servidor = await new Promise((ok) => { const s = app.listen(0, "127.0.0.1", () => ok(s)); });
  t.after(() => new Promise((fim) => { servidor.closeAllConnections(); servidor.close(() => { banco.fechar(); rmSync(pasta, { recursive: true, force: true }); fim(); }); }));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  const pedir = (rota, vidas, planosIds) => fetch(base + rota, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ planos: planosIds, vidas, fone: "34999990000", cliente: "Teste" }) });
  const umaVida = [1, 0, 0, 0, 0, 0, 0, 0, 0, 0], duas = [2, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const contar = () => banco.db.prepare("SELECT COUNT(*) AS n FROM propostas").get().n;
  const antes = contar();
  const r = await pedir("/api/propostas", umaVida, ["plam-total-cnpj", "amil-pme-prata-30"]);
  assert.equal(r.status, 400);
  assert.match((await r.json()).erro, /AMIL PRATA 30% é para grupos a partir de 2 vidas/);
  assert.equal(contar(), antes);
  assert.equal((await pedir("/api/propostas/previa", umaVida, ["unimed-pleno-on-pme"])).status, 400);
  assert.equal((await pedir("/api/propostas", duas, ["plam-total-cnpj", "amil-pme-prata-30"])).status, 201);
  assert.equal(contar(), antes + 2);
});

test("o corretor escolhe qual coluna de carência vai na proposta", async (t) => {
  const unimed = planos.find((p) => p.id === "unimed-pleno-on-pme");
  assert.deepEqual(colunasDeCarencia(unimed.carenciaTabela), ["PRC 10 – contratual", "PRC 20 – 3 a 11 meses", "PRC 50 – mais de 12 meses"]);
  assert.deepEqual(colunasDeCarencia("Item | Prazo\nParto | 300 dias"), []);
  const so50 = carenciaDaColuna(unimed.carenciaTabela, 3).split("\n");
  assert.equal(so50[0], "Procedimentos | PRC 50 – mais de 12 meses");
  assert.ok(so50.includes("Exames Especializados | 24 horas"));
  // Sem escolha (ou coluna que não existe), a tabela vai inteira e o cliente escolhe na página.
  assert.equal(carenciaDaColuna(unimed.carenciaTabela, 0), unimed.carenciaTabela);
  assert.equal(carenciaDaColuna(unimed.carenciaTabela, 9), unimed.carenciaTabela);
  const pedido = (over) => ({ vidas: [2, 0, 0, 0, 0, 0, 0, 0, 0, 0], over, cliente: "", opts: { copart: true, rede: true, acom: true }, municipio: "Uberlândia" });
  const corretor = { nome: "C", fone: "34999990000", empresa: "E" };
  assert.equal(montarSnapshot(unimed, pedido({}), corretor).plano.carenciaTabela, unimed.carenciaTabela);
  const escolhida = montarSnapshot(unimed, pedido({ [unimed.id]: { carencia: 2 } }), corretor);
  assert.equal(escolhida.plano.carenciaTabela.split("\n")[0], "Procedimentos | PRC 20 – 3 a 11 meses");
  const html = renderizarProposta(escolhida, {});
  assert.ok(!html.includes('id="situacao"') && html.includes("120 dias"));
  // A escolha chega pelo link da proposta.
  const pasta = mkdtempSync(join(tmpdir(), "cotador-car-coluna-"));
  const banco = new Banco(join(pasta, "c.db"), seed);
  const app = criarApp({ banco, pastaPublica: join(raiz, "public"), pastaUploads: join(pasta, "u"), pastaBackups: join(pasta, "b"), env: {}, linkPublico: () => ({ estado: "ativo", url: "http://exemplo" }) });
  const servidor = await new Promise((ok) => { const s = app.listen(0, "127.0.0.1", () => ok(s)); });
  t.after(() => new Promise((fim) => { servidor.closeAllConnections(); servidor.close(() => { banco.fechar(); rmSync(pasta, { recursive: true, force: true }); fim(); }); }));
  const r = await fetch(`http://127.0.0.1:${servidor.address().port}/api/propostas`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ planos: [unimed.id], vidas: [2, 0, 0, 0, 0, 0, 0, 0, 0, 0], over: { [unimed.id]: { carencia: 3 } }, fone: "34999990000", cliente: "Teste" }) });
  assert.equal(r.status, 201);
  const token = (await r.json()).links[0].url.split("/p/")[1];
  assert.equal(banco.obterProposta(token).dados.plano.carenciaTabela.split("\n")[0], "Procedimentos | PRC 50 – mais de 12 meses");
});

test("plano antigo, sem tabela por vidas, continua com o preço de família a partir de 3 vidas", () => {
  const p = { faixasEnf: [100, ...Array(9).fill(100)], faixasApto: Array(10).fill(null), faixasEnfFamilia: Array(10).fill(80) };
  assert.equal(planPrices(p, [2, 0, 0, 0, 0, 0, 0, 0, 0, 0]).enf, 200);
  assert.equal(planPrices(p, [3, 0, 0, 0, 0, 0, 0, 0, 0, 0]).enf, 240);
  assert.equal(planPrices(p, [3, 0, 0, 0, 0, 0, 0, 0, 0, 0]).tabelaVidas, "");
});

test("banco da versão anterior recebe as colunas de vidas e os planos Amil PME; a API valida as tabelas", async (t) => {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-vidas-"));
  const caminho = join(pasta, "c.db");
  const antigo = new Banco(caminho, seed);
  for (const p of planos.filter((x) => x.id.startsWith("amil-pme-"))) antigo.excluirPlano(p.id);
  antigo.db.exec("ALTER TABLE planos DROP COLUMN vidas_minimas; ALTER TABLE planos DROP COLUMN tabelas_por_vidas; PRAGMA user_version = 25");
  antigo.fechar();
  const banco = new Banco(caminho, seed);
  const prata = banco.obterPlano("amil-pme-prata-40-mei");
  assert.equal(prata.vidasMinimas, 2);
  assert.equal(prata.tabelasPorVidas[1].ate, 99);
  assert.equal(prata.tabelasPorVidas[0].faixasEnf[0], 184.01);
  assert.equal(banco.obterPlano("plam-saude-pf").vidasMinimas, null);
  banco.fechar();
  // Banco que recebeu a Amil PME com os prazos da lei troca pela tabela do plano adesão; a editada à mão fica.
  const provisoria = "Cobertura | Prazo máximo (Lei 9.656/98)\nUrgência e emergência | 24 horas";
  const v26 = new Banco(caminho, seed);
  v26.db.exec(`UPDATE planos SET carencia_tabela = '${provisoria}' WHERE id LIKE 'amil-pme-%'; UPDATE planos SET carencia_tabela = 'Minha | tabela' WHERE id = 'amil-pme-ouro-30'; PRAGMA user_version = 26`);
  v26.fechar();
  banco.abrir();
  assert.ok(banco.obterPlano("amil-pme-prata-40-mei").carenciaTabela.startsWith("Tipo de Carência | Sem plano anterior (PRC 607)"));
  assert.equal(banco.obterPlano("amil-pme-ouro-30").carenciaTabela, "Minha | tabela");
  banco.fechar();
  // Banco da versão 27 recebe os benefícios; benefício editado à mão fica.
  const v27 = new Banco(caminho, seed);
  v27.db.exec("UPDATE planos SET extras = '', mostrar_extras = 0 WHERE id = 'amil-pme-prata-30'; UPDATE planos SET extras = '💳 Reembolso por livre escolha' WHERE id = 'amil-pme-ouro-40'; UPDATE planos SET extras = 'Meu benefício' WHERE id = 'amil-pme-ouro-30'; PRAGMA user_version = 27");
  v27.fechar();
  banco.abrir();
  assert.ok(banco.obterPlano("amil-pme-prata-30").mostrarExtras);
  assert.ok(banco.obterPlano("amil-pme-prata-30").extras.includes("📱 Telemedicina"));
  assert.ok(banco.obterPlano("amil-pme-ouro-40").extras.includes("🌎 Abrangência nacional"));
  assert.equal(banco.obterPlano("amil-pme-ouro-30").extras, "Meu benefício");
  banco.fechar();
  // Banco da versão 29 recebe a área da Amil CNPJ na ordem da tabela; a editada à mão fica.
  const v29 = new Banco(caminho, seed);
  const areaAntiga = "MG: Araguari, Belo Horizonte, Belo Vale, Betim, Bonfim, Brumadinho, Cachoeira de Minas, Caeté, Confins, Congonhas, Conselheiro Lafaiete, Contagem, Cristiano Otoni, Esmeraldas, Espírito Santo do Dourado, Florestal, Ibirité, Igarapé, Indianópolis, Itabirito, Itaverava, Jaboticatubas, Juatuba, Juiz de Fora, Lagoa Santa, Mariana, Mário Campos, Mateus Leme, Matozinhos, Moeda, Monte Alegre de Minas, Montes Claros, Nova Lima, Nova União, Ouro Branco, Ouro Preto, Pedro Leopoldo, Pouso Alegre, Prata, Queluzito, Raposos, Ribeirão das Neves, Rio Acima, Rio Manso, Sabará, Santa Luzia, Santana dos Montes, São Joaquim de Bicas, São José da Lapa, Sarzedo, Taquaraçu de Minas, Tupaciguara, Uberaba, Uberlândia, Vespasiano, Janaúba, Bocaiúva";
  v29.db.exec(`UPDATE planos SET area_comercializacao = '${areaAntiga}' WHERE id LIKE 'amil-pme-%'; UPDATE planos SET area_comercializacao = 'MG: Uberlândia' WHERE id = 'amil-pme-ouro-30'; PRAGMA user_version = 29`);
  v29.fechar();
  banco.abrir();
  assert.equal(banco.obterPlano("amil-pme-prata-40-mei").areaComercializacao, planos.find((p) => p.id === "amil-pme-prata-40-mei").areaComercializacao);
  assert.ok(banco.obterPlano("amil-pme-prata-40-mei").areaComercializacao.includes("Betim, Bocaiúva, Bonfim"));
  assert.equal(banco.obterPlano("amil-pme-ouro-30").areaComercializacao, "MG: Uberlândia");
  assert.ok(banco.obterPlano("amil-prata-mg1-total").areaComercializacao.endsWith("Janaúba, Bocaiúva"));
  const app = criarApp({ banco, pastaPublica: join(raiz, "public"), pastaUploads: join(pasta, "u"), pastaBackups: join(pasta, "b"), env: {} });
  const servidor = await new Promise((ok) => { const s = app.listen(0, "127.0.0.1", () => ok(s)); });
  t.after(() => new Promise((fim) => { servidor.closeAllConnections(); servidor.close(() => { banco.fechar(); rmSync(pasta, { recursive: true, force: true }); fim(); }); }));
  const url = `http://127.0.0.1:${servidor.address().port}/api/planos/amil-pme-prata-40-mei`;
  const salvar = (mudanca) => fetch(url, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...prata, ...mudanca }) });
  // Salvar o plano sem mexer nas tabelas mantém tudo como estava.
  assert.ok((await salvar({ subtitulo: "Novo" })).ok);
  assert.deepEqual(banco.obterPlano("amil-pme-prata-40-mei").tabelasPorVidas, prata.tabelasPorVidas);
  assert.equal((await salvar({ tabelasPorVidas: [{ aPartirDe: 5, faixasEnf: [1], faixasApto: null }] })).status, 400);
  assert.equal((await salvar({ tabelasPorVidas: [{ aPartirDe: 30, faixasEnf: null, faixasApto: null }, { aPartirDe: 5, faixasEnf: null, faixasApto: null }] })).status, 400);
  assert.equal((await salvar({ vidasMinimas: 2.5 })).status, 400);
  assert.ok((await salvar({ vidasMinimas: 1 })).ok);
  assert.equal(banco.obterPlano("amil-pme-prata-40-mei").vidasMinimas, null);
});

test("plano sem área cadastrada continua aparecendo", () => {
  assert.ok(vendidoEm({ areaComercializacao: "" }, "SP", "Santos"));
});

test("todos os planos da base têm área válida", () => {
  for (const p of planos) {
    const { estados, invalidas } = lerArea(p.areaComercializacao);
    assert.deepEqual(invalidas, [], p.id);
    assert.ok(estados.length, p.id);
  }
});

test("as tabelas definem quais planos aparecem em cada cidade", () => {
  // Uberlândia está na área de todos os planos, menos da Aurora, dos planos de Uberaba da Hapvida e da Unimed BH.
  assert.deepEqual(planos.filter((p) => !vendidoEm(p, "MG", "Uberlândia") && !p.id.startsWith("unimed-bh-") && !p.id.startsWith("sulamerica-classico-100")).map((p) => p.id), ["aurora-saude-pf", "hapvida-nosso-plano-pme-uberaba-total", "hapvida-nosso-plano-pme-uberaba-parcial", "hapvida-nosso-plano-uberaba-total", "hapvida-nosso-plano-uberaba-parcial", "evo-saude-uberaba", "hapvida-pf-uberaba-total", "hapvida-pf-uberaba-parcial"]);
  // Só a tabela Union da Plamedh chega a Goiás.
  assert.deepEqual(nomesEm("GO", ""), ["plamedh-pf", "plamedh-kids-pf"]);
  assert.deepEqual(nomesEm("GO", "Catalão"), ["plamedh-pf", "plamedh-kids-pf"]);
  const uberaba = nomesEm("MG", "Uberaba");
  assert.ok(uberaba.includes("plamedh-basic-pme") && uberaba.includes("amil-ouro-total") && uberaba.includes("sulamerica-direto-nacional"));
  assert.ok(!uberaba.includes("plam-saude-pf") && !uberaba.includes("plamedh-pf") && !uberaba.includes("unimed-pleno-on-pf"));
  // Belo Horizonte: Amil, SulAmérica e Unimed BH; a Unimed BH não chega a Uberlândia.
  assert.ok(nomesEm("MG", "Belo Horizonte").every((id) => /^(amil|sulamerica|unimed-bh)-/.test(id)));
  assert.ok(planos.filter((p) => p.id.startsWith("unimed-bh-")).every((p) => !vendidoEm(p, "MG", "Uberlândia")));
  assert.equal(nomesEm("MG", "Cidade Que Não Existe").length, 0);
});

test("lista estados e cidades uma vez só, em ordem", () => {
  const locais = locaisDosPlanos([{ areaComercializacao: "MG: Uberlândia, Araguari\nGO: Catalão" }, { areaComercializacao: "MG: Uberlandia, Prata" }, { areaComercializacao: "" }]);
  assert.deepEqual(locais.map((l) => l.nome), ["Goiás", "Minas Gerais"]);
  assert.deepEqual(locais[1].cidades, ["Araguari", "Prata", "Uberlândia"]);
});

test("ao atualizar, preenche a área sem apagar a informada nem mexer em plano próprio", (t) => {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-area-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const caminho = join(pasta, "c.db");
  const antigo = new Banco(caminho, seed);
  antigo.gravarPlano("meu-plano", { ...planos[0], id: "meu-plano", nome: "MEU PLANO", areaComercializacao: "" });
  antigo.db.exec("UPDATE planos SET area_comercializacao = ''");
  antigo.db.exec("UPDATE planos SET area_comercializacao = 'MG: Prata' WHERE id = 'plamedh-pf'");
  antigo.db.exec("PRAGMA user_version = 11");
  antigo.fechar();
  const novo = new Banco(caminho, seed);
  assert.equal(novo.obterPlano("plam-saude-pf").areaComercializacao, "MG: Uberlândia");
  assert.equal(novo.obterPlano("plamedh-pf").areaComercializacao, "MG: Prata");
  assert.equal(novo.obterPlano("meu-plano").areaComercializacao, "");
  novo.fechar();
});

test("a API recusa área fora do formato e guarda a válida", async (t) => {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-area-"));
  const banco = new Banco(join(pasta, "c.db"), seed);
  const app = criarApp({ banco, pastaPublica: join(raiz, "public"), pastaUploads: join(pasta, "u"), pastaBackups: join(pasta, "b"), env: {} });
  const servidor = await new Promise((ok) => { const s = app.listen(0, "127.0.0.1", () => ok(s)); });
  t.after(() => new Promise((fim) => { servidor.closeAllConnections(); servidor.close(() => { banco.fechar(); rmSync(pasta, { recursive: true, force: true }); fim(); }); }));
  const url = `http://127.0.0.1:${servidor.address().port}/api/planos`;
  const enviar = (areaComercializacao) => fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ nome: "NOVO", categoria: "PF", areaComercializacao }) });
  const ruim = await enviar("Uberlândia e Araguari");
  assert.equal(ruim.status, 400);
  assert.match((await ruim.json()).erro ?? "", /MG: Uberlândia/);
  const bom = await enviar("MG: Uberlândia");
  assert.ok(bom.ok);
  assert.ok(banco.listarPlanos().some((p) => p.nome === "NOVO" && p.areaComercializacao === "MG: Uberlândia"));
});

test("Amil PME Interior MG 1 (30%): planos novos ao lado dos atuais, com a tabela da região e as 7 cidades", (t) => {
  const ids = ["prata-30", "prata-30-mei", "ouro-30", "ouro-30-mei", "platinum-r1-30", "platinum-r1-30-mei", "platinum-r2-30", "platinum-r2-30-mei"];
  const novos = ids.map((s) => planos.find((p) => p.id === `amil-pme-interior-mg1-${s}`));
  assert.ok(novos.every(Boolean));
  assert.deepEqual(novos.map((p) => p.nome), ["AMIL PRATA INTERIOR MG 1 30%", "AMIL PRATA INTERIOR MG 1 30% MEI", "AMIL OURO INTERIOR MG 1 30%", "AMIL OURO INTERIOR MG 1 30% MEI",
    "AMIL PLATINUM R1 INTERIOR MG 1 30%", "AMIL PLATINUM R1 INTERIOR MG 1 30% MEI", "AMIL PLATINUM R2 INTERIOR MG 1 30%", "AMIL PLATINUM R2 INTERIOR MG 1 30% MEI"]);
  const [prata, prataMei, , , r1] = novos;
  // 2 a 4 vidas, 5 a 29 e 30 a 99 (compulsório), da tabela impressa em 19/11/2026.
  assert.deepEqual([prata.faixasEnf[0], prata.faixasApto[9], prataMei.faixasEnf[0], r1.faixasApto[0]], [170.1, 1123.55, 203.27, 289.15]);
  assert.equal(r1.faixasEnf[0], null);
  assert.equal(planPrices(prata, [5, 0, 0, 0, 0, 0, 0, 0, 0, 0]).enf, 5 * 152.99);
  assert.equal(planPrices(prata, [30, 0, 0, 0, 0, 0, 0, 0, 0, 0]).enf, 30 * 148.5);
  // As 7 cidades da tabela; os planos Amil atuais continuam como estavam, inclusive nessas cidades.
  assert.ok(nomesEm("MG", "Uberaba").includes("amil-pme-interior-mg1-ouro-30"));
  assert.ok(nomesEm("MG", "Uberlândia").includes("amil-pme-ouro-30"));
  assert.ok(!nomesEm("MG", "Belo Horizonte").includes("amil-pme-interior-mg1-ouro-30"));
  assert.equal(planos.find((p) => p.id === "amil-pme-prata-30").faixasEnf[0], 188.99);
  // O banco da versão anterior recebe os 8 planos, com os documentos do plano Amil de mesma linha.
  const pasta = mkdtempSync(join(tmpdir(), "cotador-amil-interior-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const caminho = join(pasta, "c.db");
  const antigo = new Banco(caminho, seed);
  const doc = Number(antigo.db.prepare("INSERT INTO documentos (nome, tipo) VALUES (?, ?)").run("Contrato social", "CNPJ").lastInsertRowid);
  for (const s of ids) antigo.db.prepare("INSERT OR IGNORE INTO documentos_planos (documento_id, plano_id) VALUES (?, ?)").run(doc, `amil-pme-${s}`);
  antigo.db.exec("DELETE FROM documentos_planos WHERE plano_id LIKE 'amil-pme-interior-mg1-%'; DELETE FROM planos WHERE id LIKE 'amil-pme-interior-mg1-%'; PRAGMA user_version = 60");
  antigo.fechar();
  const novo = new Banco(caminho, seed);
  const docs = (id) => novo.db.prepare("SELECT documento_id FROM documentos_planos WHERE plano_id = ? ORDER BY documento_id").all(id).map((l) => l.documento_id);
  for (const s of ids) {
    assert.ok(novo.obterPlano(`amil-pme-interior-mg1-${s}`));
    assert.ok(docs(`amil-pme-${s}`).length > 0);
    assert.deepEqual(docs(`amil-pme-interior-mg1-${s}`), docs(`amil-pme-${s}`));
  }
  novo.fechar();
});

test("Amil PME Interior MG 1 (40% e parcial): planos novos ao lado dos 30%, com a tabela da região", (t) => {
  const ids = ["prata", "ouro", "platinum-r1", "platinum-r2"].flatMap((prod) => ["40", "parcial"].flatMap((c) => ["", "-mei"].map((s) => `amil-pme-interior-mg1-${prod}-${c}${s}`)));
  const novos = ids.map((id) => planos.find((p) => p.id === id));
  assert.ok(novos.every(Boolean));
  const plano = (id) => planos.find((p) => p.id === id);
  assert.equal(plano("amil-pme-interior-mg1-prata-40").nome, "AMIL PRATA INTERIOR MG 1 40%");
  assert.equal(plano("amil-pme-interior-mg1-platinum-r2-parcial-mei").nome, "AMIL PLATINUM R2 INTERIOR MG 1 PARCIAL MEI");
  // 2 a 4 vidas, 5 a 29 e 30 a 99 (compulsório), da tabela impressa em 10/12/2026.
  const prata40 = plano("amil-pme-interior-mg1-prata-40"), ouroParcialMei = plano("amil-pme-interior-mg1-ouro-parcial-mei"), r1Parcial = plano("amil-pme-interior-mg1-platinum-r1-parcial");
  assert.deepEqual([prata40.faixasEnf[0], prata40.faixasApto[9], plano("amil-pme-interior-mg1-prata-40-mei").faixasEnf[0], plano("amil-pme-interior-mg1-prata-parcial").faixasEnf[0]], [154.08, 1017.77, 184.13, 226.79]);
  assert.equal(r1Parcial.faixasEnf[0], null);
  assert.equal(planPrices(prata40, [5, 0, 0, 0, 0, 0, 0, 0, 0, 0]).enf, 692.9);
  assert.equal(planPrices(prata40, [30, 0, 0, 0, 0, 0, 0, 0, 0, 0]).enf, 4035.6);
  assert.equal(planPrices(plano("amil-pme-interior-mg1-prata-parcial-mei"), [5, 0, 0, 0, 0, 0, 0, 0, 0, 0]).enf, 1218.8);
  // Coparticipação da linha da capital; o resto, do plano Interior 30% do mesmo produto.
  for (const p of novos) {
    const capital = plano(p.id.replace("interior-mg1-", "")), base = plano(p.id.replace(/-(40|parcial)(-mei)?$/, "-30$2"));
    assert.equal(p.copartTexto, capital.copartTexto, p.id);
    assert.equal(p.copartTabela, capital.copartTabela, p.id);
    for (const k of ["rede", "areaComercializacao", "extras", "carenciaTabela", "descricao", "vidasMinimas"]) assert.deepEqual(p[k], base[k], `${p.id} ${k}`);
  }
  assert.ok(nomesEm("MG", "Uberaba").includes("amil-pme-interior-mg1-ouro-parcial"));
  assert.ok(!nomesEm("MG", "Belo Horizonte").includes("amil-pme-interior-mg1-ouro-40"));
  // O banco da versão anterior recebe os 16 planos ao lado dos 30%, com os documentos do plano Interior 30%.
  const pasta = mkdtempSync(join(tmpdir(), "cotador-amil-interior-40-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const caminho = join(pasta, "c.db");
  const antigo = new Banco(caminho, seed);
  const doc = Number(antigo.db.prepare("INSERT INTO documentos (nome, tipo) VALUES (?, ?)").run("Contrato social", "CNPJ").lastInsertRowid);
  antigo.db.prepare("INSERT INTO documentos_planos (documento_id, plano_id) VALUES (?, ?)").run(doc, "amil-pme-interior-mg1-ouro-30-mei");
  const ordemAntes = antigo.db.prepare("SELECT id FROM planos ORDER BY ordem, nome").all().map((l) => l.id);
  antigo.db.exec(`DELETE FROM planos WHERE id LIKE 'amil-pme-interior-mg1-%-40%' OR id LIKE 'amil-pme-interior-mg1-%-parcial%';
    UPDATE planos SET ordem = ordem - 8 WHERE ordem >= 308;
    UPDATE planos SET ordem = 284 + (SELECT COUNT(*) FROM planos b WHERE b.id LIKE 'amil-pme-interior-mg1-%' AND b.ordem < planos.ordem) WHERE id LIKE 'amil-pme-interior-mg1-%';
    PRAGMA user_version = 83`);
  antigo.fechar();
  const novo = new Banco(caminho, seed);
  for (const id of ids) assert.ok(novo.obterPlano(id), id);
  assert.deepEqual(novo.db.prepare("SELECT id FROM planos ORDER BY ordem, nome").all().map((l) => l.id), ordemAntes);
  const docs = (id) => novo.db.prepare("SELECT documento_id FROM documentos_planos WHERE plano_id = ?").all(id).map((l) => l.documento_id);
  assert.ok(docs("amil-pme-interior-mg1-ouro-40-mei").includes(doc));
  assert.ok(docs("amil-pme-interior-mg1-ouro-parcial-mei").includes(doc));
  assert.ok(!docs("amil-pme-interior-mg1-ouro-40").includes(doc));
  novo.fechar();
});

test("Amil Interior MG 1: a rede de cada cidade é a do plano Amil de mesma linha, sem prestadores de outras cidades", (t) => {
  const novos = planos.filter((p) => p.id.startsWith("amil-pme-interior-mg1-"));
  assert.equal(novos.length, 24);
  for (const p of novos) {
    const base = planos.find((x) => x.id === p.id.replace("interior-mg1-", ""));
    for (const cidade of ["Uberlândia", "Uberaba", "Araguari", "Indianópolis", "Monte Alegre de Minas", "Prata", "Tupaciguara"]) {
      assert.deepEqual(redeDaCidade(p, cidade), redeDaCidade(base, cidade), `${p.id} ${cidade}`);
    }
    assert.ok(!redeDaCidade(p, "Uberlândia").some((l) => /Sabar|Pouso Alegre|Nova Lima/.test(l)), p.id);
  }
  // O banco que recebeu a rede copiada inteira é corrigido ao atualizar; rede editada à mão fica.
  const pasta = mkdtempSync(join(tmpdir(), "cotador-amil-rede-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const caminho = join(pasta, "c.db");
  const antigo = new Banco(caminho, seed);
  antigo.db.exec(`UPDATE planos SET rede = (SELECT rede FROM planos b WHERE b.id = replace(planos.id, 'interior-mg1-', '')) WHERE id LIKE 'amil-pme-interior-mg1-%';
    UPDATE planos SET rede = 'Minha rede' WHERE id = 'amil-pme-interior-mg1-ouro-30-mei'; PRAGMA user_version = 62`);
  antigo.fechar();
  const novo = new Banco(caminho, seed);
  assert.equal(novo.obterPlano("amil-pme-interior-mg1-prata-30").rede, novos.find((p) => p.id === "amil-pme-interior-mg1-prata-30").rede);
  assert.equal(novo.obterPlano("amil-pme-interior-mg1-ouro-30-mei").rede, "Minha rede");
  novo.fechar();
});

test("o Hapvida individual (PF) de Uberlândia e Uberaba segue as tabelas: valores, área e coparticipação", (t) => {
  const p = (id) => planos.find((x) => x.id === id);
  const soma = (v) => Math.round(v.reduce((a, b) => a + b, 0) * 100) / 100;
  // Uberlândia usa a coluna "Médica ¹" (com o odontológico contratado junto).
  assert.deepEqual([p("hapvida-pf-uberlandia-total").faixasEnf[0], p("hapvida-pf-uberlandia-total").faixasApto[9], p("hapvida-pf-uberlandia-parcial").faixasEnf[0], p("hapvida-pf-uberlandia-parcial").faixasApto[9]], [234.3, 1714.06, 340.57, 2491.16]);
  assert.deepEqual([p("hapvida-pf-uberaba-total").faixasEnf[0], p("hapvida-pf-uberaba-total").faixasApto[9], p("hapvida-pf-uberaba-parcial").faixasEnf[0], p("hapvida-pf-uberaba-parcial").faixasApto[9]], [192.53, 1417.38, 276.02, 2032.25]);
  assert.equal(soma(p("hapvida-pf-uberaba-total").faixasEnf), 4414.18);
  for (const [cidade, outra] of [["uberlandia", "Uberaba"], ["uberaba", "Uberlândia"]]) {
    for (const tipo of ["total", "parcial"]) {
      const x = p(`hapvida-pf-${cidade}-${tipo}`);
      assert.equal(x.categoria, "PF");
      assert.equal(x.taxa, null);
      assert.ok(!vendidoEm(x, "MG", outra), x.id);
      assert.equal(x.copartTabela.includes("Consultas"), tipo === "total", x.id);
    }
  }
  assert.ok(p("hapvida-pf-uberaba-total").copartTabela.includes("Consultas eletivas | 30% limitado a R$ 20,00"));
  // O banco da versão anterior recebe os quatro planos.
  const pasta = mkdtempSync(join(tmpdir(), "cotador-hapvida-pf-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const caminho = join(pasta, "c.db");
  const antigo = new Banco(caminho, seed);
  antigo.db.exec("DELETE FROM planos WHERE id LIKE 'hapvida-pf-%'; PRAGMA user_version = 68");
  antigo.fechar();
  const novo = new Banco(caminho, seed);
  try {
    assert.equal(novo.listarPlanos().filter((x) => x.id.startsWith("hapvida-pf-")).length, 4);
    assert.equal(novo.obterPlano("hapvida-pf-uberlandia-parcial").faixasEnf[0], 340.57);
  } finally {
    novo.fechar();
  }
});

test("Unimed PME: a tabela 2027 entra no banco que tem a anterior; preço e texto editados à mão ficam", (t) => {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-unimed-2027-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const caminho = join(pasta, "c.db");
  const de = (id) => planos.find((p) => p.id === id);
  const antigo = new Banco(caminho, seed);
  const por = antigo.db.prepare("UPDATE planos SET faixas_enf = ?, faixas_apto = ?, tabelas_por_vidas = NULL, descricao = ? WHERE id = ?");
  por.run("[182.41,217.92,249.92,286.92,329.7,379.15,436.32,578.8,769.23,1023.73]", "[230.88,276.55,317.71,365.29,420.29,483.89,557.41,740.64,985.52,1312.81]", "Minha nota.", "unimed-pleno-on-pme");
  por.run("[224.61,268.95,308.92,355.13,408.55,470.31,541.71,719.66,957.48,1275.33]", "[288.46,346.2,398.22,458.37,527.91,608.3,701.24,932.87,1242.44,1656.17]", "A. Dependentes: cônjuge ou companheiro(a) até 69 anos; filhos, enteados e netos até 30 anos. B.", "unimed-udiplan-on-pme");
  const meu = JSON.stringify(Array(10).fill(500));
  por.run(meu, meu, "", "unimed-pontual-on-pme");
  // Com a observação na proposta, a regra de dependentes não entra no texto.
  antigo.db.exec("UPDATE planos SET descricao = 'Nota do cliente.', mostrar_observacao = 1 WHERE id = 'unimed-uniplan-on-pme'");
  antigo.db.exec("PRAGMA user_version = 104");
  antigo.fechar();
  const novo = new Banco(caminho, seed);
  try {
    for (const id of ["unimed-pleno-on-pme", "unimed-udiplan-on-pme"]) {
      const p = novo.obterPlano(id);
      assert.deepEqual([p.faixasEnf, p.faixasApto, p.tabelasPorVidas], [de(id).faixasEnf, de(id).faixasApto, de(id).tabelasPorVidas]);
    }
    assert.match(novo.obterPlano("unimed-pleno-on-pme").descricao, /^Minha nota\.\n\nDependentes: cônjuge e filhos até 30 anos incompletos\. Agregados/);
    assert.match(novo.obterPlano("unimed-udiplan-on-pme").descricao, /^A\. Dependentes: cônjuge e filhos .* 29 dias\. B\.$/);
    assert.equal(novo.obterPlano("unimed-uniplan-on-pme").descricao, "Nota do cliente.");
    const pontual = novo.obterPlano("unimed-pontual-on-pme");
    assert.deepEqual([JSON.stringify(pontual.faixasEnf), pontual.tabelasPorVidas], [meu, null]);
  } finally {
    novo.fechar();
  }
});

test("PLAMEDH PF não cota só menores de 18 anos; o banco anterior recebe a regra e o link recusa", async (t) => {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-adulto-"));
  const caminho = join(pasta, "c.db");
  const antigo = new Banco(caminho, seed);
  antigo.db.exec("ALTER TABLE planos DROP COLUMN exige_adulto; PRAGMA user_version = 105");
  antigo.fechar();
  const banco = new Banco(caminho, seed);
  assert.equal(banco.obterPlano("plamedh-pf").exigeAdulto, true);
  assert.equal(banco.obterPlano("plamedh-kids-pf").exigeAdulto, false);
  // Os demais de pessoa física também, menos PLAM e Hapvida; CNPJ não.
  const com = (id) => banco.obterPlano(id).exigeAdulto;
  assert.deepEqual(["amil-ouro-total", "unimed-pleno-on-pf", "sulamerica-classico-100", "aurora-saude-pf", "evo-saude-uberaba", "unimed-bh-unimax-afae"].map(com), Array(6).fill(true));
  assert.deepEqual(["plam-saude-pf", "hapvida-nosso-plano-total", "hapvida-pf-uberaba-total", "hapvida-nosso-plano-affix-total", "unimed-pleno-on-pme", "plam-total-cnpj"].map(com), Array(6).fill(false));
  for (const p of planos) assert.equal(!!p.exigeAdulto, com(p.id), p.id);
  const app = criarApp({ banco, pastaPublica: join(raiz, "public"), pastaUploads: join(pasta, "u"), pastaBackups: join(pasta, "b"), env: {}, linkPublico: () => ({ estado: "ativo", url: "http://exemplo" }) });
  const servidor = await new Promise((ok) => { const s = app.listen(0, "127.0.0.1", () => ok(s)); });
  t.after(() => new Promise((fim) => { servidor.closeAllConnections(); servidor.close(() => { banco.fechar(); rmSync(pasta, { recursive: true, force: true }); fim(); }); }));
  const pedir = (vidas) => fetch(`http://127.0.0.1:${servidor.address().port}/api/propostas`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ planos: ["plamedh-pf"], vidas, over: { "plamedh-pf": { entidade: "ANEC" } }, fone: "34999990000", cliente: "Teste" }) });
  const r = await pedir([2, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.equal(r.status, 400);
  assert.match((await r.json()).erro, /não cota só menores de 18 anos/);
  assert.notEqual((await pedir([1, 0, 0, 1, 0, 0, 0, 0, 0, 0])).status, 400);
});
