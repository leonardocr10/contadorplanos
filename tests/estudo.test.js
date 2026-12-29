// Estudo de Troca de Plano: as contas, os textos que mudam com o resultado, os 3 modelos e a rota.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MODELOS_DO_ESTUDO, copartDoPlano, copartPctDoPlano, copartTravada, custosDaTabela, montarEstudo, redeDoEstudo, separarCusto, textoDaCopart } from "../public/js/estudo-conta.js";
import { TAMANHO_DO_ESTUDO, renderizarEstudo } from "../server/estudo-html.js";
import { limiteDoPreco, planPrices } from "../public/js/calculo.js";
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
  novo: { operadora: "Operadora B", plano: "Prata", valor: 702.97, acomodacao: "enfermaria", copart: "total", copartPct: 30 },
  rede: { cidade: "Uberlândia", hospitais: ["Hospital Santa Clara", "Hospital UMC"] },
  diferenciais: ["Telemedicina 24h"], custos: ["Consulta: R$ 33,37"], observacao: "",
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
  assert.deepEqual(manchete, { tipo: "economia", frase: "A mensalidade cai de R$ 870,05 para R$ 702,97." });
  assert.deepEqual(conta.total, { atual: 10440.6, novo: 8435.64 });
});

test("estudo: a frase principal só fala em economia quando ela existe", () => {
  const manchete = (atual, novo) => montarEstudo(com((d) => { d.atual.valor = atual; d.novo.valor = novo; }), HOJE).manchete;
  assert.equal(manchete(1000, 900).tipo, "economia");
  assert.equal(manchete(1000, 1000).tipo, "igual");
  assert.equal(manchete(1000, 1100).tipo, "acrescimo");
  for (const [m, t] of paginas(com((d) => { d.novo.valor = 1100; }))) {
    assert.ok(!/econom|de graça|a menos/i.test(t), `${m}: promete economia num plano mais caro`);
    assert.match(t, /Mensalidade R\$ 229,95 maior que a de hoje/, m);
  }
});

test("estudo: o que piora com a troca aparece nos três modelos", () => {
  const d = com((x) => {
    x.atual.acomodacao = "apartamento"; x.atual.copart = "sem"; x.atual.copartPct = 0; x.atual.abrangencia = "nacional"; x.novo.abrangencia = "estadual";
  });
  const e = montarEstudo(d, HOJE);
  assert.deepEqual(e.perdas, [
    "Internação em enfermaria (quarto compartilhado), no lugar de apartamento",
    "Passa a ter coparticipação de 30%: além da mensalidade, paga uma parte quando usar",
    "Atendimento estadual, no lugar de nacional",
  ]);
  for (const perda of e.perdas) for (const [m, t] of paginas(d)) assert.ok(t.includes(perda), `${m}: ${perda}`);
  for (const [m, t] of paginas(d)) assert.ok(!/mesma acomodação e menos|O que você ganha com a troca/i.test(t), m);
  // Os hospitais do plano de hoje não são informados: o estudo nunca garante que o cliente não perde nada.
  for (const [m, t] of paginas(pedro())) assert.ok(!/mesma proteção|não perde nada|só ganha/i.test(t), m);
  assert.match(texto(pagina(pedro(), "comparativo")), /Pedro, mesma acomodação e menos custo todo mês\./);
  assert.match(texto(pagina(pedro(), "impacto")), /O que você ganha com a troca/);
});

test("estudo: coparticipação em porcentagem", () => {
  const situacao = (atual, novo) => montarEstudo(com((d) => { Object.assign(d.atual, { copart: "", copartPct: 0 }, atual); Object.assign(d.novo, { copart: "", copartPct: 0 }, novo); }), HOJE);
  assert.equal(situacao({ copartPct: 40 }, { copartPct: 30 }).situacao.copart, "melhor");
  assert.equal(situacao({ copartPct: 30 }, { copartPct: 40 }).situacao.copart, "pior");
  assert.equal(situacao({ copart: "total" }, { copart: "sem", copartPct: 30 }).novo.copartPct, 0, "sem coparticipação não tem porcentagem");
  assert.match(situacao({}, { copartPct: 30 }).perdas.join(), /O plano novo tem coparticipação de 30%/);
  assert.equal(textoDaCopart({ copart: "parcial", copartPct: 12.5 }), "Parcial, 12,5%");
  assert.equal(textoDaCopart({ copart: "sem" }), "Não tem");
});

test("estudo: o plano que não aceita as idades é bloqueado pela mesma regra da Nova Cotação", () => {
  const vidas = (...faixas) => { const v = Array(10).fill(0); for (const f of faixas) v[f]++; return v; };
  const limite = (p, ...faixas) => limiteDoPreco(planPrices(p, vidas(...faixas)));
  const planos = JSON.parse(readFileSync(seed, "utf8")), de = (nome) => planos.find((p) => p.nome === nome);
  const mei = de("SULAMÉRICA DIRETO NACIONAL MEI 12 MESES");
  assert.equal(limite(mei, 0, 0), "Para grupos a partir de 3 vidas", "1 e 8 anos são 2 vidas");
  assert.equal(limite(mei, 0, 0, 4), "");
  assert.equal(limite(mei), "", "sem as idades, nada é bloqueado");
  assert.equal(limite(de("PLAMEDH KIDS"), 4), "Só para a faixa de 0 a 18 anos");
  assert.equal(limite(planos.find((p) => p.exigeAdulto), 0, 0), "Não cota só menores de 18 anos");
  const faixas = Array(10).fill(100);
  assert.equal(limite({ nome: "X", faixasEnf: faixas, vidasMinimas: 1, tabelasPorVidas: [{ aPartirDe: 2, ate: 3, faixasEnf: faixas }] }, 1, 1, 1, 1), "Para grupos de até 3 vidas");
  // As duas telas usam a regra de calculo.js: nenhuma tem uma cópia dela.
  for (const tela of ["cotacao", "estudo"]) {
    const codigo = readFileSync(join(raiz, "public", "js", `${tela}.js`), "utf8");
    assert.match(codigo, /import \{[^}]*\blimiteDoPreco\b[^}]*\} from "\.\/calculo\.js"/, tela);
    assert.doesNotMatch(codigo, /Para grupos/, tela);
  }
});

test("estudo: com as idades, a coparticipação do plano cadastrado não pode ser mudada", () => {
  const plano = (nome, subtitulo = "") => ({ nome, subtitulo, copartTexto: "", copartTabela: "" });
  const de = (p) => [copartDoPlano(p), copartPctDoPlano(p)];
  assert.deepEqual(de(plano("OPERADORA PRATA 30%", "Coparticipação 30%")), ["total", "30"]);
  assert.deepEqual(de(plano("OPERADORA PRATA PARCIAL", "Coparticipação parcial (só terapias)")), ["parcial", ""]);
  assert.deepEqual(de(plano("OPERADORA PRATA", "Estadual, sem coparticipação")), ["sem", ""]);
  const p = plano("OPERADORA PRATA 30%");
  assert.equal(copartTravada(p, 2), true);
  assert.equal(copartTravada(p, 0), false, "sem as idades, continua livre");
  assert.equal(copartTravada(undefined, 2), false, "com os dados digitados não há cadastro para seguir");
  assert.equal(copartTravada(plano("OPERADORA PRATA"), 2), false, "o cadastro que não informa a coparticipação deixa preencher");
  // Todo plano que vem com o sistema informa a coparticipação: a trava vale para todos.
  for (const x of JSON.parse(readFileSync(seed, "utf8"))) assert.notEqual(copartDoPlano(x), "", x.nome);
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
    // Plano com coparticipação sempre traz os valores; sem coparticipação, nunca.
    assert.equal(linhas.length > 0, copartDoPlano(p) !== "sem", p.id);
  }
});

test("estudo: sem mensagem pronta, detalhes do produto nem o campo Carências; o aviso de cancelamento está nas imagens", () => {
  const tela = readFileSync(join(raiz, "public", "index.html"), "utf8").split('id="v-estudo"')[1].split("</section>")[0];
  assert.ok(!/Copiar mensagem|Detalhes do produto|>Carências</.test(tela));
  assert.ok(tela.includes("Abrir no WhatsApp") && tela.includes("Detalhes das carências"));
  for (const [m, t] of paginas(com((d) => { d.produto = "Produto 557"; d.novo.carencia = "sem"; }))) {
    // Sem os detalhes preenchidos, o quadro de carências não aparece.
    assert.ok(!/Produto 557|Carências|novas carências/.test(t), m);
    assert.match(t, /Só cancele o plano atual depois que o novo estiver ativo|o plano atual só é cancelado com o novo ativo/, m);
  }
});

test("estudo: os três modelos trazem os mesmos números e o contato do corretor", () => {
  assert.deepEqual(MODELOS_DO_ESTUDO.map((m) => m.id), MODELOS);
  const d = com((x) => { x.observacao = "Válido até sexta."; x.carencias = "Parto em 300 dias."; });
  for (const [m, t] of paginas(d)) {
    for (const parte of ["R$ 870,05", "R$ 702,97", "R$ 167,08", "R$ 2.004,96", "Telemedicina 24h", "Consulta", "R$ 33,37", "Hospitais do plano novo", "Hospital Santa Clara", "Hospital UMC", "Rede credenciada em Uberlândia, sujeita a alteração pela operadora.", "Válido até sexta.", "Parto em 300 dias.", "Carla Mendes", "(34) 99999-0011", "Conta de 12 meses"]) assert.ok(t.includes(parte), `${m}: ${parte}`);
    assert.ok(!/undefined|null|NaN|\[object/.test(t), m);
  }
});

test("estudo: o tamanho dos modelos cabe na tela do celular, para a letra não sumir no WhatsApp", () => {
  for (const m of ["comparativo", "impacto"]) assert.ok(TAMANHO_DO_ESTUDO[m].proporcaoMaxima <= 2 && TAMANHO_DO_ESTUDO[m].largura >= 1080, m);
  assert.ok(TAMANHO_DO_ESTUDO.horizontal.proporcaoMaxima <= 1);
  for (const [m, t] of Object.entries(TAMANHO_DO_ESTUDO)) assert.ok(t.larguraMaxima > t.largura, `${m}: a página precisa poder alargar`);
  // Sem os limites, a imagem das outras telas (proposta, comparativo e mensagens) continua na largura pedida.
  assert.match(readFileSync(join(raiz, "public", "js", "imagem-proposta.js"), "utf8"), /proporcaoMaxima = Infinity, larguraMaxima = larguraInicial/);
  // Nenhuma letra miúda: na largura da página, o texto dos modelos em pé tem 17 pixels ou mais e o do deitado, 15.
  for (const m of MODELOS) {
    const css = pagina(pedro(), m).match(/<style>([\s\S]*?)<\/style>/)[1];
    const letras = [...css.matchAll(/font-size:([\d.]+)px/g)].map((x) => Number(x[1]));
    assert.ok(Math.min(...letras) >= (m === "horizontal" ? 15 : 17), `${m}: letra de ${Math.min(...letras)} px`);
  }
});

test("estudo: hospitais e coparticipação só ficam lado a lado quando as listas são parecidas", () => {
  const lado = (hospitais, custos, modelo) => pagina(com((d) => {
    d.rede.hospitais = Array.from({ length: hospitais }, (_, i) => `Hospital ${i + 1}`);
    d.custos = Array.from({ length: custos }, (_, i) => `Item ${i + 1}: R$ 10,00`);
  }), modelo).includes('<div class="par"');
  for (const m of ["comparativo", "impacto"]) {
    assert.ok(lado(6, 6, m) && lado(8, 5, m) && lado(5, 8, m), m);
    assert.ok(!lado(1, 8, m) && !lado(12, 8, m) && !lado(6, 0, m) && !lado(0, 6, m), m);
  }
  assert.ok(!lado(6, 6, "horizontal"));
});

test("estudo: o quadro da economia é o de 1 ano, com a mesma conta de 12 meses do resto", () => {
  for (const m of ["horizontal", "impacto"]) assert.match(texto(pagina(pedro(), m)), /R\$ 2\.004,96 em 1 ano/, m);
  assert.match(texto(pagina(pedro(), "impacto")), /R\$ 2\.004,96 em 1 ano É a diferença em 12 meses, sem contar reajustes\./);
  assert.match(texto(pagina(com((d) => { d.atual.valor = 1700; }), "horizontal")), /R\$ 11,9 mil em 1 ano/);
  assert.match(texto(pagina(com((d) => { d.atual.valor = 1700; d.atual.copartPct = 0; }), "impacto")), /R\$ 11,9 mil em 1 ano R\$ 11\.964,36 de diferença em 12 meses/);
  for (const [m, t] of paginas(pedro())) assert.ok(!/5 anos|60 meses/.test(t), m);
});

test("estudo: as mensalidades que a economia cobre saem sem sinal, sem o texto de graça e nunca arredondadas para cima", () => {
  const com12 = (atual, novo, m) => texto(pagina(com((d) => { d.atual.valor = atual; d.novo.valor = novo; }), m));
  for (const m of ["horizontal", "impacto"]) {
    // R$ 1.800,00 em um ano: 5,1 mensalidades de R$ 350,00 e 4,6 de R$ 390,00.
    assert.match(com12(500, 350, m), / 5 mensalidades /, m);
    assert.match(com12(540, 390, m), / 4 mensalidades /, m);
    assert.ok(!/\d mensalidades? /.test(com12(400, 390, m)), `${m}: menos de uma mensalidade`);
    assert.ok(!/~|de graça/.test(com12(500, 350, m)), m);
  }
});

test("estudo: os hospitais são os do cadastro do plano novo", () => {
  const planos = JSON.parse(readFileSync(seed, "utf8")), lista = planos.planos ?? planos, de = (id) => redeDoEstudo(lista.find((p) => p.id === id));
  // Só hospitais: laboratórios e clínicas ficam de fora.
  const basic = de("plamedh-basic-pme");
  assert.deepEqual([basic.cidade, basic.hospitais.length], ["Uberlândia", 2]);
  assert.ok(basic.hospitais.every((h) => /^Hospital/.test(h)));
  // A rede que junta várias cidades mostra a cidade em cada hospital, e não no texto.
  const varias = redeDoEstudo({ cidade: "Triângulo Mineiro", areaComercializacao: "MG: Uberaba, Araguari", rede: "Hospital São Marcos – Uberaba\nHospital Santo Antônio – Araguari\nHospital São Marcos – Uberaba\nLaboratório Central – Uberaba" });
  assert.deepEqual(varias, { cidade: "", hospitais: ["Hospital São Marcos – Uberaba", "Hospital Santo Antônio – Araguari"] });
  // O mesmo hospital com dois nomes entra uma vez só.
  assert.deepEqual(redeDoEstudo({ cidade: "Uberlândia", areaComercializacao: "", rede: "Hospital UMC\nUberlândia Medical Center - UMC" }).hospitais, ["Hospital UMC"]);
  assert.deepEqual(redeDoEstudo({ cidade: "Uberlândia", areaComercializacao: "", rede: "" }), { cidade: "", hospitais: [] });
  for (const p of lista) assert.ok(redeDoEstudo(p).hospitais.length <= 20, p.id);
  // Sem hospitais, nem o título aparece.
  const sem = com((d) => { delete d.rede; });
  for (const [m, t] of paginas(sem)) assert.ok(!/Hospita|Rede credenciada/.test(t), m);
  assert.ok(!readFileSync(join(raiz, "public", "index.html"), "utf8").includes("Hospitais que o cliente usa"));
});

test("estudo: reajuste e taxa de adesão não existem na tela nem mudam o estudo", () => {
  const antigo = com((d) => { d.atual.reajuste = 15; d.atual.mesReajuste = 4; d.novo.taxa = 100; });
  assert.deepEqual(montarEstudo(antigo, HOJE).conta, montarEstudo(pedro(), HOJE).conta);
  for (const m of MODELOS) assert.equal(pagina(antigo, m), pagina(pedro(), m), m);
  for (const [m, t] of paginas(antigo)) assert.ok(!/reajuste previsto|após o reajuste|depois do reajuste|taxa de adesão/i.test(t), m);
  const tela = readFileSync(join(raiz, "public", "index.html"), "utf8").split('id="v-estudo"')[1].split("</section>")[0];
  assert.ok(!/reajuste|taxa de adesão/i.test(tela));
  assert.ok(!/<datalist|list=/.test(tela), "as listas da tela são as do sistema, e não as do navegador");
});

test("estudo: só com o obrigatório, os três modelos saem sem campo vazio", () => {
  const minimo = { cliente: "", vidas: 0, atual: { operadora: "A", valor: 500 }, novo: { operadora: "B", valor: 400 } };
  for (const m of MODELOS) assert.ok(!/undefined|null|NaN|\[object/.test(texto(renderizarEstudo(minimo, { modelo: m, corretor: {}, hoje: HOJE }))), m);
});

test("estudo: o que o corretor digita sai como texto, nunca como marcação", () => {
  const mau = "<img src=x onerror=alert(1)>";
  const d = com((x) => {
    x.cliente = mau; x.carencias = mau; x.observacao = mau; x.diferenciais = [mau]; x.custos = [`${mau}: ${mau}`]; x.rede = { cidade: mau, hospitais: [mau] };
    x.atual.operadora = mau; x.atual.plano = mau; x.novo.operadora = mau; x.novo.plano = mau;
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
    const { html, ...tamanho } = await r.json();
    assert.deepEqual(tamanho, TAMANHO_DO_ESTUDO[modelo]);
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
    "hospitais demais": (d) => { d.rede.hospitais = Array(31).fill("X"); },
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
