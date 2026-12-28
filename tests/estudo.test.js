// Estudo de Troca de Plano: as contas, os textos que mudam com o resultado, os 3 modelos e a rota.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MODELOS_DO_ESTUDO, custosDaTabela, mensagemDoEstudo, montarEstudo, separarCusto, textoDaCopart } from "../public/js/estudo-conta.js";
import { TAMANHO_DO_ESTUDO, renderizarEstudo } from "../server/estudo-html.js";
import { Banco } from "../server/db.js";
import { criarApp } from "../server/app.js";

const raiz = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const seed = join(raiz, "dados", "planos.json");
const HOJE = new Date(2026, 11, 28);
const corretor = { nome: "Carla Mendes", empresa: "Corretora Exemplo", fone: "(34) 99999-0011" };
const MODELOS = Object.keys(TAMANHO_DO_ESTUDO);

const pedro = () => ({
  cliente: "Pedro Lima", vidas: 3,
  atual: { operadora: "Operadora A", plano: "Básico", valor: 870.05, acomodacao: "enfermaria", copart: "total", copartPct: 40 },
  novo: { operadora: "Operadora B", plano: "Prata", valor: 702.97, acomodacao: "enfermaria", copart: "total", copartPct: 30, carencia: "sem" },
  hospitais: [{ nome: "Santa Clara", atual: true, novo: true }],
  diferenciais: ["Telemedicina 24h"], custos: ["Consulta: R$ 33,37"], produto: "", observacao: "",
});
const com = (mudar) => { const d = pedro(); mudar(d); return d; };
// O texto da página, sem as marcações e com os espaços normais.
const texto = (html) => html.replace(/<style[\s\S]*?<\/style>|<title>[\s\S]*?<\/title>/g, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;|\u00a0/g, " ").replace(/\s+/g, " ");
const pagina = (d, modelo) => renderizarEstudo(d, { modelo, corretor, hoje: HOJE });
const paginas = (d) => MODELOS.map((m) => [m, texto(pagina(d, m))]);

test("estudo: a conta da economia por mês, em 12 meses e em porcentagem", () => {
  const { conta, manchete } = montarEstudo(pedro(), HOJE);
  assert.equal(conta.dif, 167.08);
  assert.equal(conta.dif12, 2004.96);
  assert.equal(conta.pct, 19.2);
  assert.deepEqual([manchete.tipo, manchete.valor], ["economia", 167.08]);
  assert.equal(conta.meses.length, 12);
  assert.deepEqual([conta.meses[0].mes, conta.meses[0].ano], [0, 2027], "a conta começa no mês que vem");
});

test("estudo: o reajuste entra a partir do mês dele, e sem o mês não entra na conta", () => {
  const abril = montarEstudo(com((d) => Object.assign(d.atual, { valor: 1000, reajuste: 10, mesReajuste: 4 })), HOJE).conta;
  assert.deepEqual(abril.meses.map((m) => m.atual), [1000, 1000, 1000, ...Array(9).fill(1100)]);
  assert.equal(abril.total.atual, 12900);
  const semMes = montarEstudo(com((d) => Object.assign(d.atual, { valor: 1000, reajuste: 10 })), HOJE).conta;
  assert.equal(semMes.total.atual, 12000);
  assert.equal(semMes.reajustado, 1100);
  const taxa = montarEstudo(com((d) => { d.novo.taxa = 100; }), HOJE).conta;
  assert.equal(taxa.dif12, 1904.96, "a taxa de adesão diminui a economia");
});

test("estudo: a frase principal só fala em economia quando ela existe", () => {
  const manchete = (atual, novo, extra = {}) => montarEstudo(com((d) => { d.atual.valor = atual; d.novo.valor = novo; Object.assign(d.atual, extra); }), HOJE).manchete;
  assert.equal(manchete(1000, 900).tipo, "economia");
  assert.equal(manchete(1000, 1000).tipo, "igual");
  assert.equal(manchete(1000, 1100).tipo, "acrescimo");
  const depois = manchete(1000, 1100, { reajuste: 20, mesReajuste: 6 });
  assert.deepEqual([depois.tipo, depois.valor], ["economia", 100]);
  assert.match(depois.frase, /Hoje o plano novo custa R\$ 100,00 a mais/);
  for (const [m, t] of paginas(com((d) => { d.novo.valor = 1100; }))) {
    assert.ok(!/econom|de graça|a menos/i.test(t), `${m}: promete economia num plano mais caro`);
    assert.match(t, /Mensalidade R\$ 229,95 maior que a de hoje/, m);
  }
});

test("estudo: o que piora com a troca aparece nos três modelos e na mensagem", () => {
  const d = com((x) => {
    x.atual.acomodacao = "apartamento"; x.atual.copart = "sem"; x.atual.copartPct = 0; x.atual.abrangencia = "nacional"; x.novo.abrangencia = "estadual";
    x.hospitais.push({ nome: "Orthomed", atual: true, novo: false }, { nome: "Triângulo", atual: false, novo: true });
  });
  const e = montarEstudo(d, HOJE);
  assert.deepEqual(e.hospitais.perde, ["Orthomed"]);
  assert.deepEqual(e.perdas, [
    "Internação em enfermaria (quarto compartilhado), no lugar de apartamento",
    "Passa a ter coparticipação de 30%: além da mensalidade, paga uma parte quando usar",
    "Atendimento estadual, no lugar de nacional",
    "Deixa de ter Orthomed",
  ]);
  const msg = mensagemDoEstudo(d, corretor, HOJE);
  for (const perda of e.perdas) {
    assert.ok(msg.includes(perda), perda);
    for (const [m, t] of paginas(d)) assert.ok(t.includes(perda), `${m}: ${perda}`);
  }
  for (const [m, t] of paginas(d)) assert.ok(!/mesma proteção|não perde nada/i.test(t), m);
});

test("estudo: coparticipação em porcentagem", () => {
  const situacao = (atual, novo) => montarEstudo(com((d) => { Object.assign(d.atual, { copart: "", copartPct: 0 }, atual); Object.assign(d.novo, { copart: "", copartPct: 0 }, novo); }), HOJE);
  assert.equal(situacao({ copartPct: 40 }, { copartPct: 30 }).situacao.copart, "melhor");
  assert.equal(situacao({ copartPct: 30 }, { copartPct: 40 }).situacao.copart, "pior");
  assert.equal(situacao({ copart: "total" }, { copart: "sem", copartPct: 30 }).novo.copartPct, 0, "sem coparticipação não tem porcentagem");
  assert.match(situacao({}, { copartPct: 30 }).atencao.join(), /O plano novo tem coparticipação de 30%/);
  assert.equal(textoDaCopart({ copart: "parcial", copartPct: 12.5 }), "Parcial, 12,5%");
  assert.equal(textoDaCopart({ copart: "sem" }), "Não tem");
});

test("estudo: valores de coparticipação digitados e tirados da tabela do plano", () => {
  assert.deepEqual(separarCusto("Consulta: R$ 33,37"), { nome: "Consulta", valor: "R$ 33,37" });
  assert.deepEqual(separarCusto("Consulta R$ 33,37"), { nome: "Consulta", valor: "R$ 33,37" });
  assert.deepEqual(separarCusto("Terapias 30%"), { nome: "Terapias", valor: "30%" });
  assert.deepEqual(separarCusto("Consultas em geral"), { nome: "Consultas em geral", valor: "" });
  const tabela = "Procedimento | Valor\nConsulta eletiva | R$ 30,00\nConsulta em pronto-socorro | R$ 50,00\nExames simples | R$ 15,00\nInternação enfermaria | R$ 100,00\nInternação apartamento | R$ 150,00";
  assert.deepEqual(custosDaTabela(tabela, "enfermaria"), ["Consulta: R$ 30,00", "Pronto-socorro: R$ 50,00", "Exames simples: R$ 15,00", "Internação: R$ 100,00"]);
  assert.equal(custosDaTabela(tabela, "apartamento").at(-1), "Internação: R$ 150,00");
  assert.deepEqual(custosDaTabela(""), []);
  // Nenhuma tabela cadastrada passa dos limites que a rota aceita.
  for (const p of JSON.parse(readFileSync(seed, "utf8"))) {
    const linhas = custosDaTabela(p.copartTabela, "enfermaria");
    assert.ok(linhas.length <= 8 && linhas.every((l) => l.length <= 90 && separarCusto(l).valor), p.id);
  }
});

test("estudo: a mensagem do WhatsApp leva os valores, o aviso de cancelamento e a assinatura", () => {
  const msg = mensagemDoEstudo(pedro(), corretor, HOJE);
  assert.match(msg, /^Olá, \*Pedro Lima\*!/);
  assert.ok(msg.includes("Hoje, Operadora A Básico: R$ 870,05") && msg.includes("Novo, Operadora B Prata: *R$ 702,97*"));
  assert.ok(msg.includes("✅ *Você economiza R$ 167,08 por mês*") && msg.includes("Sem novas carências no plano novo"));
  assert.ok(msg.includes("Só cancele o plano atual depois que o novo estiver ativo."));
  assert.ok(msg.endsWith("*Carla Mendes*\nCorretora Exemplo · (34) 99999-0011"));
  assert.match(mensagemDoEstudo(com((d) => { d.cliente = ""; }), {}, HOJE), /^Olá! Tudo bem\?/);
});

test("estudo: os três modelos trazem os mesmos números e o contato do corretor", () => {
  assert.deepEqual(MODELOS_DO_ESTUDO.map((m) => m.id), MODELOS);
  const d = com((x) => { x.observacao = "Válido até sexta."; x.novo.carenciaTexto = "Parto em 300 dias."; x.novo.carencia = "contratual"; });
  for (const [m, t] of paginas(d)) {
    for (const parte of ["R$ 870,05", "R$ 702,97", "R$ 167,08", "R$ 2.004,96", "Telemedicina 24h", "Consulta", "R$ 33,37", "Santa Clara", "Válido até sexta.", "Parto em 300 dias.", "Carla Mendes", "(34) 99999-0011", "Conta de 12 meses"]) assert.ok(t.includes(parte), `${m}: ${parte}`);
    assert.ok(!/undefined|null|NaN|\[object/.test(t), m);
  }
});

test("estudo: o quadro da economia é o de 1 ano, com a mesma conta de 12 meses do resto", () => {
  for (const m of ["horizontal", "impacto"]) assert.match(texto(pagina(pedro(), m)), /R\$ 2\.004,96 em 1 ano/, m);
  assert.match(texto(pagina(pedro(), "impacto")), /R\$ 2\.004,96 em 1 ano É a diferença em 12 meses, sem contar reajustes\./);
  const reajuste = com((d) => Object.assign(d.atual, { reajuste: 10, mesReajuste: 4, copartPct: 0 }));
  assert.match(texto(pagina(reajuste, "impacto")), /R\$ 2\.788,05 em 1 ano É a diferença em 12 meses, já com o reajuste previsto de 10% em abril\./);
  assert.equal(montarEstudo(reajuste, HOJE).conta.dif12, 2788.05);
  assert.match(texto(pagina(com((d) => { d.atual.valor = 1700; }), "horizontal")), /R\$ 11,9 mil em 1 ano/);
  assert.match(texto(pagina(com((d) => { d.atual.valor = 1700; d.atual.copartPct = 0; }), "impacto")), /R\$ 11,9 mil em 1 ano R\$ 11\.964,36 de diferença em 12 meses/);
  // A taxa de adesão pode comer a economia do primeiro ano: aí o quadro não aparece.
  for (const [m, t] of paginas(com((d) => { d.novo.taxa = 3000; }))) assert.ok(!t.includes("em 1 ano"), m);
  for (const [m, t] of paginas(pedro())) assert.ok(!/5 anos|60 meses/.test(t), m);
});

test("estudo: só com o obrigatório, os três modelos saem sem campo vazio", () => {
  const minimo = { cliente: "", vidas: 0, atual: { operadora: "A", valor: 500 }, novo: { operadora: "B", valor: 400 } };
  for (const m of MODELOS) assert.ok(!/undefined|null|NaN|\[object/.test(texto(renderizarEstudo(minimo, { modelo: m, corretor: {}, hoje: HOJE }))), m);
});

test("estudo: o que o corretor digita sai como texto, nunca como marcação", () => {
  const mau = "<img src=x onerror=alert(1)>";
  const d = com((x) => {
    x.cliente = mau; x.produto = mau; x.observacao = mau; x.diferenciais = [mau]; x.custos = [`${mau}: ${mau}`]; x.hospitais = [{ nome: mau, atual: true, novo: false }];
    x.atual.operadora = mau; x.atual.plano = mau; x.novo.operadora = mau; x.novo.plano = mau; x.novo.carenciaTexto = mau;
  });
  for (const m of MODELOS) assert.ok(!renderizarEstudo(d, { modelo: m, corretor: { nome: mau, empresa: mau, fone: mau }, hoje: HOJE }).includes("<img src=x"), m);
});

test("estudo: o logotipo da Unimed é só o de Uberlândia", () => {
  const de = (operadora) => pagina(com((d) => { d.novo.operadora = operadora; }), "comparativo");
  assert.match(de("Unimed Uberlândia"), /<img class="logo-plano"[^>]*unimed/i);
  assert.ok(!/<img class="logo-plano"[^>]*unimed/i.test(de("Unimed Goiânia")));
});

/* ---------- rota ---------- */
const SENHA = "senha-de-teste-1";
async function subir(t) {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-est-"));
  const banco = new Banco(join(pasta, "c.db"), seed);
  const app = criarApp({ banco, pastaPublica: join(raiz, "public"), pastaUploads: join(pasta, "u"), pastaBackups: join(pasta, "b"), env: { LOGIN_USUARIO: "chefe", LOGIN_SENHA: SENHA }, exigirLogin: true });
  const servidor = await new Promise((ok) => { const s = app.listen(0, "127.0.0.1", () => ok(s)); });
  t.after(() => new Promise((fim) => { servidor.closeAllConnections(); servidor.close(() => { banco.fechar(); rmSync(pasta, { recursive: true, force: true }); fim(); }); }));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  const entrar = async (usuario) => (await fetch(base + "/login", { method: "POST", redirect: "manual", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ usuario, senha: SENHA }) })).headers.get("set-cookie")?.split(";")[0] ?? "";
  const pedir = (cookie, rota, json) => fetch(base + rota, { method: json ? "POST" : "GET", redirect: "manual", headers: { cookie, ...(json ? { "Content-Type": "application/json" } : {}) }, body: json && JSON.stringify(json) });
  return { entrar, pedir };
}

test("rota do estudo: devolve a página e o tamanho de cada modelo e recusa dados errados", async (t) => {
  const { entrar, pedir } = await subir(t);
  const admin = await entrar("chefe"), previa = (d) => pedir(admin, "/api/estudos/previa", d);
  for (const modelo of MODELOS) {
    const r = await previa({ ...pedro(), modelo });
    assert.equal(r.status, 200, modelo);
    const { html, largura, alturaMinima } = await r.json();
    assert.deepEqual({ largura, alturaMinima }, TAMANHO_DO_ESTUDO[modelo]);
    assert.ok(texto(html).includes("R$ 702,97"));
  }
  const errados = {
    "modelo que não existe": (d) => { d.modelo = "constructor"; },
    "sem operadora": (d) => { d.atual.operadora = " "; },
    "sem mensalidade": (d) => { d.novo.valor = 0; },
    "mensalidade negativa": (d) => { d.novo.valor = -5; },
    "sem o plano novo": (d) => { delete d.novo; },
    "acomodação fora da lista": (d) => { d.atual.acomodacao = "suíte"; },
    "coparticipação acima de 100%": (d) => { d.novo.copartPct = 101; },
    "reajuste acima de 200%": (d) => { d.atual.reajuste = 201; },
    "mês 13": (d) => { d.atual.mesReajuste = 13; },
    "hospitais demais": (d) => { d.hospitais = Array(11).fill({ nome: "X", atual: true, novo: true }); },
    "benefícios demais": (d) => { d.diferenciais = Array(9).fill("X"); },
    "custos demais": (d) => { d.custos = Array(9).fill("X: 1"); },
    "texto longo demais": (d) => { d.observacao = "x".repeat(401); },
  };
  for (const [caso, mudar] of Object.entries(errados)) {
    const r = await previa(com(mudar));
    assert.equal(r.status, 400, caso);
    assert.ok((await r.json()).erro, caso);
  }
});

test("rota do estudo: precisa da tela, que começa igual à Nova Cotação", async (t) => {
  const { entrar, pedir } = await subir(t);
  const admin = await entrar("chefe");
  const criar = async (login, permissoes) => {
    assert.equal((await pedir(admin, "/api/usuarios", { nome: "Corretor de Teste", login, email: `${login}@exemplo.com`, senha: SENHA, permissoes })).status, 201);
    return entrar(login);
  };
  const acesso = async (cookie) => (await (await pedir(cookie, "/api/eu")).json()).permissoes.estudo;
  const situacao = async (cookie) => (await pedir(cookie, "/api/estudos/previa", pedro())).status;
  assert.notEqual(await situacao(""), 200);
  const semCotacao = await criar("semcotacao", { cotacao: "nenhum" });
  assert.deepEqual([await acesso(semCotacao), await situacao(semCotacao)], ["nenhum", 403]);
  const soVe = await criar("sove", { cotacao: "nenhum", estudo: "ver" });
  assert.deepEqual([await acesso(soVe), await situacao(soVe)], ["ver", 200]);
  // A tela usa a lista de planos para preencher o plano novo.
  assert.equal((await pedir(soVe, "/api/planos")).status, 200);
});
