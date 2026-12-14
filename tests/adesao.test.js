// Administradora e entidade dos planos de pessoa física por adesão: cadastro e escolha no plano selecionado (não aparecem na mensagem nem na proposta).
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { adesaoDoPlano, entidadesDoPlano, gruposDeAdesao, vendidoEm } from "../public/js/calculo.js";
import { buildMsg } from "../public/js/mensagem.js";
import { montarSnapshot, renderizarProposta } from "../server/proposta-html.js";
import { Banco } from "../server/db.js";

const raiz = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const seed = join(raiz, "dados", "planos.json");
const planos = JSON.parse(readFileSync(seed, "utf8"));
const pf = planos.filter((p) => p.categoria === "PF");
const plano = (id) => planos.find((p) => p.id === id);

test("todo plano de pessoa física por adesão tem a administradora das tabelas", () => {
  // O Hapvida individual (PF) é contratado direto com a operadora: sem administradora e sem entidade.
  const individual = (p) => p.id.startsWith("hapvida-pf-");
  for (const p of pf.filter((x) => !individual(x))) assert.ok(p.administradora, p.id);
  for (const p of pf.filter(individual)) assert.deepEqual([p.administradora, p.entidades], ["", ""], p.id);
  assert.equal(plano("sulamerica-executivo-pleno").administradora, "Qualicorp");
  assert.equal(plano("hapvida-nosso-plano-total").administradora, "Unicor");
  assert.equal(plano("aurora-saude-pf").administradora, "Quali");
  // Plano CNPJ não tem administradora.
  assert.ok(planos.filter((p) => p.categoria === "CNPJ").every((p) => !p.administradora));
});

test("as entidades são lidas uma por linha, com a sigla e o público", () => {
  assert.deepEqual(entidadesDoPlano(plano("hapvida-nosso-plano-total")).map((e) => e.sigla), ["ASPROFI", "CAEEPP", "Mais Comerciários"]);
  const sula = entidadesDoPlano(plano("sulamerica-direto-nacional"));
  assert.equal(sula.length, 25);
  assert.deepEqual(sula[0], { sigla: "ANAPROLIE", publico: "Médicos, dentistas, direito, enfermagem, engenharia e outras (tabela 002)" });
  assert.deepEqual(sula.find((e) => e.sigla === "AMB Magistrados"), { sigla: "AMB Magistrados", publico: "Magistrados (Associação dos Magistrados Brasileiros)" });
  assert.deepEqual(entidadesDoPlano({ entidades: "ABC\n  \nXYZ - Médicos" }), [{ sigla: "ABC", publico: "" }, { sigla: "XYZ", publico: "Médicos" }]);
});

test("o plano selecionado traz a administradora e a entidade escolhida; com uma entidade só, ela já vem escolhida", () => {
  const hap = plano("hapvida-nosso-plano-total"), sula = plano("sulamerica-direto-nacional");
  assert.equal(adesaoDoPlano(hap).administradora, "Unicor");
  assert.equal(adesaoDoPlano(hap).entidade, null);
  assert.deepEqual(adesaoDoPlano(hap, { [hap.id]: { entidade: "caeepp" } }).entidade, { sigla: "CAEEPP", publico: "Estudantes" });
  // Com várias entidades, nenhuma vem escolhida; com uma só (tabela 001 da ANAPROLIE), ela já vem.
  assert.equal(adesaoDoPlano(sula).entidade, null);
  assert.equal(adesaoDoPlano(sula, { [sula.id]: { entidade: "aasp" } }).entidade.sigla, "AASP");
  const sula001 = plano("sulamerica-direto-nacional-anaprolie-001");
  assert.equal(adesaoDoPlano(sula001).entidade.sigla, "ANAPROLIE");
  // "Nenhuma" escolhida de propósito fica sem entidade.
  assert.equal(adesaoDoPlano(sula001, { [sula001.id]: { entidade: "" } }).entidade, null);
  // Entidade que o plano não aceita não vale.
  assert.equal(adesaoDoPlano(hap, { [hap.id]: { entidade: "ANAPROLIE" } }).entidade, null);
  // Plano CNPJ não tem administradora.
  assert.deepEqual(adesaoDoPlano(plano("plam-total-cnpj")), { administradora: "", entidades: [], entidade: null });
});

test("a mensagem e a proposta não citam a administradora nem a entidade, mas usam o preço do plano escolhido", () => {
  const hap = plano("hapvida-nosso-plano-total");
  const vidas = [0, 0, 0, 1, 0, 0, 0, 0, 0, 0];
  const over = { [hap.id]: { entidade: "CAEEPP" } };
  const msg = buildMsg({ items: [hap], vidas, over, nome: "Maria", corretor: { nome: "", fone: "", empresa: "" }, opts: {} });
  assert.ok(!msg.includes("Administradora") && !msg.includes("CAEEPP"));
  assert.ok(msg.includes("R$"));
  const html = renderizarProposta(montarSnapshot(hap, { vidas, over, cliente: "Maria", opts: {} }, { nome: "", fone: "", empresa: "" }));
  assert.ok(!html.includes("Administradora") && !html.includes("CAEEPP"));
});

test("ao atualizar, os planos recebem administradora e entidades; o que foi editado à mão fica", (t) => {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-adesao-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const caminho = join(pasta, "c.db");
  const antigo = new Banco(caminho, seed);
  antigo.db.exec("UPDATE planos SET administradora = '', entidades = ''; UPDATE planos SET administradora = 'Outra' WHERE id = 'plam-saude-pf'; PRAGMA user_version = 64");
  antigo.fechar();
  const novo = new Banco(caminho, seed);
  try {
    assert.equal(novo.obterPlano("sulamerica-direto-nacional").administradora, "Qualicorp");
    assert.equal(novo.obterPlano("sulamerica-direto-nacional").entidades, plano("sulamerica-direto-nacional").entidades);
    assert.equal(novo.obterPlano("plam-saude-pf").administradora, "Outra");
    // Gravar o plano guarda os dois campos.
    const p = novo.obterPlano("aurora-saude-pf");
    novo.gravarPlano(p.id, { ...p, entidades: "ABC – Teste" });
    assert.equal(novo.obterPlano(p.id).entidades, "ABC – Teste");
  } finally {
    novo.fechar();
  }
});

test("Amil por adesão (Supermed) tem as entidades ASPROLI e AAFP; ao atualizar, o banco recebe as duas", (t) => {
  const amil = pf.filter((p) => p.id.startsWith("amil-"));
  assert.equal(amil.length, 8);
  for (const p of amil) {
    assert.equal(p.administradora, "Supermed");
    assert.deepEqual(entidadesDoPlano(p), [{ sigla: "ASPROLI", publico: "Profissionais liberais" }, { sigla: "AAFP", publico: "Servidores públicos" }]);
  }
  const pasta = mkdtempSync(join(tmpdir(), "cotador-amil-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const caminho = join(pasta, "c.db");
  const antigo = new Banco(caminho, seed);
  antigo.db.exec("UPDATE planos SET entidades = '' WHERE id LIKE 'amil-%'; UPDATE planos SET entidades = 'XYZ – Outra' WHERE id = 'amil-ouro-parcial'; PRAGMA user_version = 65");
  antigo.fechar();
  const novo = new Banco(caminho, seed);
  try {
    assert.equal(novo.obterPlano("amil-ouro-total").entidades, "ASPROLI – Profissionais liberais\nAAFP – Servidores públicos");
    assert.equal(novo.obterPlano("amil-ouro-parcial").entidades, "XYZ – Outra");
    assert.equal(novo.obterPlano("amil-pme-prata-30").entidades, "");
  } finally {
    novo.fechar();
  }
});

test("Unimed BH por adesão: uma tabela por produto e entidade da Qualicorp, agrupadas pelo nome do plano", (t) => {
  const bh = planos.filter((p) => p.id.startsWith("unimed-bh-"));
  assert.equal(bh.length, 43);
  for (const p of bh) {
    assert.equal(p.administradora, "Qualicorp", p.id);
    assert.equal(entidadesDoPlano(p).length, 1, p.id);
    assert.ok(p.faixasEnf.every((v) => v > 0), p.id);
  }
  const porNome = Object.groupBy(bh, (p) => p.nome);
  assert.deepEqual(Object.keys(porNome).sort(), ["UNIMED BH PLENO COPART", "UNIMED BH UNIFÁCIL FLEX", "UNIMED BH UNIMAX", "UNIMED BH UNIPART FLEX", "UNIMED BH UNIPART FLEX REGIONAL"]);
  assert.equal(porNome["UNIMED BH UNIMAX"].length, 13);
  assert.equal(porNome["UNIMED BH UNIPART FLEX"].length, 15);
  // Mesmo plano, entidades diferentes, preços diferentes.
  const crp = plano("unimed-bh-unimax-crp-mg"), crn = plano("unimed-bh-unimax-crn-9-mg");
  assert.deepEqual([crp.faixasEnf[0], crn.faixasEnf[0]], [395.9, 577.46]);
  // Unifácil é só enfermaria.
  assert.ok(porNome["UNIMED BH UNIFÁCIL FLEX"].every((p) => p.faixasApto.every((v) => v == null)));
  // Bancos existentes recebem os planos novos.
  const pasta = mkdtempSync(join(tmpdir(), "cotador-unimedbh-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const caminho = join(pasta, "c.db");
  const antigo = new Banco(caminho, seed);
  antigo.db.exec("DELETE FROM planos WHERE id LIKE 'unimed-bh-%'; PRAGMA user_version = 66");
  antigo.fechar();
  const novo = new Banco(caminho, seed);
  try {
    assert.equal(novo.obterPlano("unimed-bh-unipart-flex-2-afae").entidades, "AFAE – Funcionários aposentados de MG · Flex 2, com coparticipação na internação");
    assert.equal(novo.listarPlanos().filter((p) => p.id.startsWith("unimed-bh-")).length, 43);
  } finally {
    novo.fechar();
  }
});

test("SulAmérica por adesão: a tabela das 24 entidades e da ANAPROLIE 002, o Clássico 100 e a tabela 001 da ANAPROLIE", (t) => {
  const sula = planos.filter((p) => p.id.startsWith("sulamerica-") && p.categoria === "PF");
  assert.equal(sula.length, 10);
  const porNome = Object.groupBy(sula, (p) => p.nome);
  assert.deepEqual(Object.values(porNome).map((v) => v.length), [2, 2, 2, 2, 2]);
  // A tabela 001 é 20% mais cara para titular sozinho ou com 1 dependente.
  const d2 = plano("sulamerica-direto-nacional"), d1 = plano("sulamerica-direto-nacional-anaprolie-001");
  assert.deepEqual([d2.faixasEnf[0], d1.faixasEnf[0], d1.faixasEnfFamilia[0]], [219.83, 263.8, 219.83]);
  // Clássico 100: só enfermaria e fora do Triângulo Mineiro.
  const classico = plano("sulamerica-classico-100");
  assert.deepEqual([classico.faixasEnf[0], classico.faixasEnfFamilia[0]], [301.83, 251.53]);
  assert.ok(classico.faixasApto.every((v) => v == null));
  assert.ok(!vendidoEm(classico, "MG", "Uberlândia") && vendidoEm(classico, "MG", "Belo Horizonte"));
  assert.ok(!classico.rede.includes("Mater Dei") && !classico.rede.includes("Labclass"));
  // Banco existente: a entidade antiga vira a lista nova; os planos novos entram.
  const pasta = mkdtempSync(join(tmpdir(), "cotador-sula-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const caminho = join(pasta, "c.db");
  const antigo = new Banco(caminho, seed);
  antigo.db.exec("DELETE FROM planos WHERE id LIKE 'sulamerica-classico%' OR id LIKE '%-anaprolie-001'; UPDATE planos SET entidades = 'ANAPROLIE – Profissionais liberais', descricao = '' WHERE id LIKE 'sulamerica-%'; UPDATE planos SET entidades = 'XYZ – Editada' WHERE id = 'sulamerica-executivo-pleno'; PRAGMA user_version = 67");
  antigo.fechar();
  const novo = new Banco(caminho, seed);
  try {
    assert.equal(novo.obterPlano("sulamerica-especial-100-rc").entidades, plano("sulamerica-especial-100-rc").entidades);
    assert.equal(novo.obterPlano("sulamerica-executivo-pleno").entidades, "XYZ – Editada");
    assert.equal(novo.listarPlanos().filter((p) => p.id.startsWith("sulamerica-") && p.categoria === "PF").length, 10);
  } finally {
    novo.fechar();
  }
});

test("Unicor é a administradora: o nome do plano editado com UNICOR perde a palavra", (t) => {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-unicor-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const caminho = join(pasta, "c.db");
  const antigo = new Banco(caminho, seed);
  antigo.db.exec("UPDATE planos SET nome = 'HAPVIDA NOSSO PLANO UNICOR' WHERE id = 'hapvida-nosso-plano-uberaba-total'; UPDATE planos SET nome = 'HAPVIDA NOSSO PLANO UNICOR PARCIAL' WHERE id = 'hapvida-nosso-plano-uberaba-parcial'; PRAGMA user_version = 69");
  antigo.fechar();
  const novo = new Banco(caminho, seed);
  try {
    assert.equal(novo.obterPlano("hapvida-nosso-plano-uberaba-total").nome, "HAPVIDA NOSSO PLANO");
    assert.equal(novo.obterPlano("hapvida-nosso-plano-uberaba-parcial").nome, "HAPVIDA NOSSO PLANO PARCIAL");
    assert.equal(novo.obterPlano("hapvida-nosso-plano-total").nome, "HAPVIDA NOSSO PLANO");
  } finally {
    novo.fechar();
  }
});

test("Nosso Plano por adesão: a administradora é a Unicor, com ASPROFI, CAEEPP e Mais Comerciários", (t) => {
  const ids = ["hapvida-nosso-plano-total", "hapvida-nosso-plano-parcial", "hapvida-nosso-plano-uberaba-total", "hapvida-nosso-plano-uberaba-parcial"];
  for (const id of ids) {
    assert.equal(plano(id).administradora, "Unicor", id);
    assert.deepEqual(entidadesDoPlano(plano(id)).map((e) => e.sigla), ["ASPROFI", "CAEEPP", "Mais Comerciários"], id);
    assert.ok(!/Affix|FNEL|entidade CAEEPP/.test(plano(id).descricao), id);
  }
  // Banco existente: troca a administradora, as entidades e os trechos da descrição.
  const pasta = mkdtempSync(join(tmpdir(), "cotador-unicor-adm-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const caminho = join(pasta, "c.db");
  const antigo = new Banco(caminho, seed);
  antigo.db.exec("UPDATE planos SET administradora = 'Affix', entidades = 'FNEL – Estudantes', descricao = 'Plano coletivo por adesão (Affix Administradora de Benefícios), atendimento. Minha nota.' WHERE id = 'hapvida-nosso-plano-total'; UPDATE planos SET entidades = 'CAEEPP – Estudantes', descricao = 'Plano coletivo por adesão (Unicor, entidade CAEEPP), em Uberaba.' WHERE id = 'hapvida-nosso-plano-uberaba-total'; PRAGMA user_version = 70");
  antigo.fechar();
  const novo = new Banco(caminho, seed);
  try {
    for (const id of ids) assert.equal(novo.obterPlano(id).administradora, "Unicor", id);
    assert.equal(novo.obterPlano("hapvida-nosso-plano-total").descricao, "Plano coletivo por adesão (Unicor), atendimento. Minha nota.");
    assert.equal(novo.obterPlano("hapvida-nosso-plano-uberaba-total").descricao, "Plano coletivo por adesão (Unicor), em Uberaba.");
    assert.equal(novo.obterPlano("hapvida-nosso-plano-uberaba-total").entidades, plano("hapvida-nosso-plano-uberaba-total").entidades);
  } finally {
    novo.fechar();
  }
});

test("EVO Saúde Uberaba por adesão: Unicor, 4 entidades, odonto incluso e a tabela de outubro de 2026", (t) => {
  const evo = plano("evo-saude-uberaba");
  assert.equal(evo.nome, "EVO SAÚDE");
  assert.equal(evo.administradora, "Unicor");
  assert.equal(evo.taxa, 7);
  assert.deepEqual(entidadesDoPlano(evo).map((e) => e.sigla), ["ASPROFI", "CESP", "Mais Comerciários", "SINDIMÓVEIS/MG"]);
  assert.deepEqual([evo.faixasEnf[0], evo.faixasEnf[9], evo.faixasApto[0], evo.faixasApto[9]], [174.8, 1048.29, 249.33, 1499.27]);
  // Como na tabela: o apartamento de 59 ou mais (1.499,27) passa um pouco de 6 vezes a primeira faixa (1.495,98).
  assert.ok(evo.faixasEnf[9] <= 6 * evo.faixasEnf[0] + 0.01);
  // Só em Uberaba; a rede é toda de lá.
  assert.ok(vendidoEm(evo, "MG", "Uberaba") && !vendidoEm(evo, "MG", "Uberlândia"));
  assert.ok(evo.rede.split("\n").every((l) => l.endsWith(" – Uberaba")));
  // O odonto faz parte do plano o tempo todo: fica nos extras, não no "12 meses de odontológico incluso".
  assert.equal(evo.odonto, false);
  assert.ok(evo.extras.includes("🦷 Odontológico incluso"));
  // Banco existente recebe o plano, com os documentos do Nosso Plano Uberaba.
  const pasta = mkdtempSync(join(tmpdir(), "cotador-evo-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const caminho = join(pasta, "c.db");
  const antigo = new Banco(caminho, seed);
  const doc = Number(antigo.db.prepare("INSERT INTO documentos (nome, tipo) VALUES (?, ?)").run("RG e CPF", "PF").lastInsertRowid);
  antigo.db.prepare("INSERT INTO documentos_planos (documento_id, plano_id) VALUES (?, ?)").run(doc, "hapvida-nosso-plano-uberaba-total");
  antigo.db.exec("DELETE FROM planos WHERE id = 'evo-saude-uberaba'; PRAGMA user_version = 84");
  antigo.fechar();
  const novo = new Banco(caminho, seed);
  try {
    assert.equal(novo.obterPlano("evo-saude-uberaba").nome, "EVO SAÚDE");
    assert.ok(novo.db.prepare("SELECT 1 FROM documentos_planos WHERE plano_id = 'evo-saude-uberaba' AND documento_id = ?").get(doc));
  } finally {
    novo.fechar();
  }
});

test("Nosso Plano de Uberlândia pela Affix: mesmos preços da Unicor, com as entidades e as taxas da Affix", (t) => {
  const TAXAS = { "": [10, ["FNEL", "ASCOSERVI", "ANSP"]], "-unipro": [5, ["UNIPRO"]], "-fadesp": [7, ["FADESP"]] };
  const ids = [];
  for (const c of ["total", "parcial"]) {
    const unicor = plano(`hapvida-nosso-plano-${c}`);
    for (const [s, [taxa, siglas]] of Object.entries(TAXAS)) {
      const p = plano(`hapvida-nosso-plano-affix-${c}${s}`);
      ids.push(p.id);
      assert.equal(p.administradora, "Affix");
      assert.equal(p.taxa, taxa, p.id);
      assert.deepEqual(entidadesDoPlano(p).map((e) => e.sigla), siglas);
      // Mesmo nome: na cotação é um cartão só, com a administradora a escolher.
      for (const k of ["nome", "ordem", "faixasEnf", "faixasApto", "carenciaTabela", "rede", "areaComercializacao"]) assert.deepEqual(p[k], unicor[k], `${p.id} ${k}`);
      // O desconto de 15% é da Unicor.
      assert.ok(!/15%|Unicor/.test(p.extras + p.descricao), p.id);
    }
  }
  const pasta = mkdtempSync(join(tmpdir(), "cotador-affix-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const caminho = join(pasta, "c.db");
  const antigo = new Banco(caminho, seed);
  const doc = Number(antigo.db.prepare("INSERT INTO documentos (nome, tipo) VALUES (?, ?)").run("RG e CPF", "PF").lastInsertRowid);
  antigo.db.prepare("INSERT INTO documentos_planos (documento_id, plano_id) VALUES (?, ?)").run(doc, "hapvida-nosso-plano-total");
  antigo.db.exec("DELETE FROM planos WHERE id LIKE 'hapvida-nosso-plano-affix-%'; UPDATE planos SET taxa = 8 WHERE id = 'hapvida-nosso-plano-total'; PRAGMA user_version = 89");
  antigo.fechar();
  const novo = new Banco(caminho, seed);
  try {
    for (const id of ids) assert.equal(novo.obterPlano(id).administradora, "Affix", id);
    assert.ok(novo.db.prepare("SELECT 1 FROM documentos_planos WHERE plano_id = 'hapvida-nosso-plano-affix-total-fadesp' AND documento_id = ?").get(doc));
    // O cadastro da Unicor fica como está, e continua o primeiro do cartão.
    assert.equal(novo.obterPlano("hapvida-nosso-plano-total").taxa, 8);
    assert.equal(novo.listarPlanos().filter((p) => p.categoria === "PF" && p.nome === "HAPVIDA NOSSO PLANO")[0].id, "hapvida-nosso-plano-total");
  } finally {
    novo.fechar();
  }
});

test("cadastros do mesmo plano por adesão se juntam num grupo só; CNPJ e outra cidade ficam separados", () => {
  const grupos = gruposDeAdesao(planos);
  const grupo = (id) => grupos.find((g) => g.some((p) => p.id === id)).map((p) => p.id);
  assert.equal(grupos.flat().length, planos.length);
  assert.deepEqual(grupo("hapvida-nosso-plano-affix-total-fadesp"), ["hapvida-nosso-plano-total", "hapvida-nosso-plano-affix-total", "hapvida-nosso-plano-affix-total-unipro", "hapvida-nosso-plano-affix-total-fadesp"]);
  assert.equal(grupo("hapvida-nosso-plano-parcial").length, 4);
  assert.equal(grupo("sulamerica-direto-nacional").length, 2);
  assert.deepEqual(grupo("hapvida-nosso-plano-uberaba-total"), ["hapvida-nosso-plano-uberaba-total"]);
  assert.ok(grupos.filter((g) => g[0].categoria === "CNPJ").every((g) => g.length === 1));
  const p = { categoria: "PF", nome: "X" };
  assert.equal(gruposDeAdesao([{ ...p, cidade: "Uberaba" }, { ...p, cidade: "Uberlândia" }]).length, 2);
});

test("Unimed por adesão da Allcare: as entidades da tabela, sem mudar o preço nem a observação que o cliente vê", (t) => {
  const ids = ["unimed-pleno-on-pf", "unimed-udiplan-on-pf"];
  for (const id of ids) {
    assert.deepEqual(entidadesDoPlano(plano(id)).map((e) => e.sigla), ["ANCEPLA", "UNASFEM", "SAEMG"]);
    assert.equal(plano(id).taxa, 4);
  }
  const pasta = mkdtempSync(join(tmpdir(), "cotador-allcare-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const caminho = join(pasta, "c.db");
  // Antes: sem entidades. O Pleno mostra a observação para o cliente; o Udiplan não.
  const preparar = (entidades) => {
    const b = new Banco(caminho, seed);
    b.db.prepare("UPDATE planos SET entidades = ?, descricao = 'Minha nota.', mostrar_observacao = (id = 'unimed-pleno-on-pf') WHERE id IN ('unimed-pleno-on-pf', 'unimed-udiplan-on-pf')").run(entidades);
    b.db.exec("PRAGMA user_version = 90");
    b.fechar();
    const novo = new Banco(caminho, seed);
    const r = ids.map((id) => novo.obterPlano(id));
    novo.fechar();
    return r;
  };
  const [pleno, udiplan] = preparar("");
  for (const p of [pleno, udiplan]) {
    assert.equal(p.entidades, plano(p.id).entidades);
    assert.deepEqual([p.faixasEnf, p.faixasApto, p.taxa], [plano(p.id).faixasEnf, plano(p.id).faixasApto, 4]);
  }
  assert.equal(pleno.descricao, "Minha nota.");
  assert.ok(udiplan.descricao.startsWith("Minha nota. O titular precisa") && plano(udiplan.id).descricao.endsWith(udiplan.descricao.slice("Minha nota. ".length)));
  // Entidades informadas à mão ficam.
  for (const p of preparar("XYZ – Outra")) assert.deepEqual([p.entidades, p.descricao], ["XYZ – Outra", "Minha nota."]);
});

test("Aurora, Plamedh e PLAM: as entidades das tabelas entram no banco que não tinha, sem mudar preço nem taxa", (t) => {
  const SIGLAS = {
    "aurora-saude-pf": [12, ["CAPLA", "ASSEMES", "CAEEPP", "CAVA", "CAEBS", "CASDOM"]],
    "plam-saude-pf": [7, ["ABEEPP", "ABIGRAF", "ASPROFI", "CESP", "Mais Comerciários", "SINESCONTÁBIL/MG"]],
    "plamedh-pf": [15, ["ANEC", "ANE BRASIL", "INDED", "INAPROF"]],
    "plamedh-kids-pf": [15, ["ANEC", "ANE BRASIL", "INDED", "INAPROF"]],
  };
  const pasta = mkdtempSync(join(tmpdir(), "cotador-aurora-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const caminho = join(pasta, "c.db");
  const antigo = new Banco(caminho, seed);
  antigo.db.exec("UPDATE planos SET entidades = '', descricao = 'Minha nota.' WHERE id IN ('aurora-saude-pf', 'plam-saude-pf', 'plamedh-pf', 'plamedh-kids-pf'); UPDATE planos SET entidades = 'XYZ – Outra' WHERE id = 'plamedh-kids-pf'; PRAGMA user_version = 91");
  antigo.fechar();
  const novo = new Banco(caminho, seed);
  try {
    for (const [id, [taxa, siglas]] of Object.entries(SIGLAS)) {
      assert.deepEqual(entidadesDoPlano(plano(id)).map((e) => e.sigla), siglas, id);
      const p = novo.obterPlano(id);
      assert.deepEqual([p.taxa, p.faixasEnf, p.faixasApto], [taxa, plano(id).faixasEnf, plano(id).faixasApto], id);
      if (id === "plamedh-kids-pf") assert.deepEqual([p.entidades, p.descricao], ["XYZ – Outra", "Minha nota."]);
      else {
        assert.equal(p.entidades, plano(id).entidades);
        assert.ok(p.descricao.startsWith("Minha nota. ") && plano(id).descricao.endsWith(p.descricao.slice("Minha nota. ".length)), id);
      }
    }
  } finally {
    novo.fechar();
  }
});

test("toda entidade diz de quem é; no banco, a sigla sozinha ganha o público e o que foi editado à mão fica", (t) => {
  for (const p of pf) for (const e of entidadesDoPlano(p)) assert.ok(e.publico, `${p.id}: ${e.sigla}`);
  const pasta = mkdtempSync(join(tmpdir(), "cotador-publico-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const caminho = join(pasta, "c.db");
  const antigo = new Banco(caminho, seed);
  antigo.db.exec("UPDATE planos SET entidades = 'ASPROFI' || char(10) || 'CAEEPP – Estudantes' || char(10) || 'Mais Comerciários' WHERE id = 'hapvida-nosso-plano-total'; UPDATE planos SET entidades = 'ASPROFI – Meu texto' || char(10) || 'ASPROFISSIONAL' WHERE id = 'hapvida-nosso-plano-parcial'; UPDATE planos SET entidades = REPLACE(entidades, 'Magistrados (Associação dos Magistrados Brasileiros)', 'Associação dos Magistrados Brasileiros') WHERE id = 'sulamerica-direto-nacional'; PRAGMA user_version = 93");
  antigo.fechar();
  const novo = new Banco(caminho, seed);
  try {
    for (const id of ["hapvida-nosso-plano-total", "sulamerica-direto-nacional"]) assert.equal(novo.obterPlano(id).entidades, plano(id).entidades);
    assert.equal(novo.obterPlano("hapvida-nosso-plano-parcial").entidades, "ASPROFI – Meu texto\nASPROFISSIONAL");
  } finally {
    novo.fechar();
  }
});

test("Nosso Plano de Uberlândia pela Unicor: taxa e coparticipação da tabela da Unicor, sem mexer na Affix", (t) => {
  const AFFIX = { total: "hapvida-nosso-plano-affix-total", parcial: "hapvida-nosso-plano-affix-parcial" };
  for (const c of ["total", "parcial"]) {
    const p = plano(`hapvida-nosso-plano-${c}`), uberaba = plano(`hapvida-nosso-plano-uberaba-${c}`);
    assert.deepEqual([p.taxa, p.copartTabela, p.copartTexto], [7, uberaba.copartTabela, uberaba.copartTexto]);
    assert.ok(plano(AFFIX[c]).copartTabela.includes("R$ 78,87"));
  }
  const pasta = mkdtempSync(join(tmpdir(), "cotador-unicor-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const caminho = join(pasta, "c.db");
  const antigo = new Banco(caminho, seed);
  const por = antigo.db.prepare("UPDATE planos SET taxa = ?, copart_tabela = ?, copart_texto = ? WHERE id = ?");
  for (const c of ["total", "parcial"]) por.run(c === "total" ? 10 : 8, plano(AFFIX[c]).copartTabela, plano(AFFIX[c]).copartTexto, `hapvida-nosso-plano-${c}`);
  antigo.db.exec("PRAGMA user_version = 94");
  antigo.fechar();
  const novo = new Banco(caminho, seed);
  try {
    for (const c of ["total", "parcial"]) {
      const p = novo.obterPlano(`hapvida-nosso-plano-${c}`), certo = plano(p.id);
      assert.deepEqual([p.copartTabela, p.copartTexto, p.faixasEnf, p.faixasApto], [certo.copartTabela, certo.copartTexto, certo.faixasEnf, certo.faixasApto]);
      // Taxa informada à mão fica.
      assert.equal(p.taxa, c === "total" ? 7 : 8);
      const affix = novo.obterPlano(AFFIX[c]);
      assert.deepEqual([affix.taxa, affix.copartTabela], [10, plano(AFFIX[c]).copartTabela]);
    }
  } finally {
    novo.fechar();
  }
});
