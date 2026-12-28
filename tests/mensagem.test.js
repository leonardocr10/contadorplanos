import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { idadesParaVidas } from "./apoio.js";
import { buildMsg, linkConversaDireta, linkWhatsApp, textoDosLinks, mensagemDocumentos, mensagemDocumentosDoPlano, waHtml } from "../public/js/mensagem.js";

const planos = JSON.parse(readFileSync(new URL("../dados/planos.json", import.meta.url), "utf8"));
const plano = (id) => planos.find((p) => p.id === id);
const corretor = { nome: "Diego Araújo", empresa: "Corretora", fone: "(34) 91234-5678" };

const OPTS = { copart: true, rede: true, acom: true };
const CORRETOR = { nome: "Diego Araújo", empresa: "Corretora Exemplo", fone: "(34) 99999-1234" };
const COPART_MODELO = "Você paga a mensalidade normalmente e, caso utilize consultas, exames ou procedimentos, paga apenas um pequeno valor conforme a tabela de coparticipação. Esses valores vêm no boleto do mês seguinte.";
const montar = (ids, idades, extra = {}) => buildMsg({ items: ids.map(plano), vidas: idadesParaVidas(idades), over: {}, nome: "Maria", corretor: CORRETOR, opts: OPTS, ...extra });

test("teste 1: PLAM SAÚDE é idêntico ao modelo", () => {
  // O texto da coparticipação vem do cadastro do plano; aqui usa o do modelo.
  const msg = buildMsg({ items: [{ ...plano("plam-saude-pf"), copartTexto: COPART_MODELO }], vidas: idadesParaVidas("7, 20"), over: {}, nome: "Maria", corretor: CORRETOR, opts: OPTS, cidade: "Uberlândia" });
  assert.equal(msg, [
    "Olá, *Maria*! Tudo bem? 😊",
    "Preparamos esta proposta para que você conheça as condições do plano *PLAM SAÚDE*.",
    "",
    "━━━━━━━━━━━━━━",
    "🏥 *PLAM SAÚDE*",
    "_Plam Total Adesão – plano com coparticipação_",
    "",
    "💰 *Mensalidade* (2 vidas)",
    "",
    "🛏️ *Enfermaria¹*: *R$ 396,81*",
    "```",
    " 0 a 18 (1): R$ 173,03",
    "19 a 23 (1): R$ 223,78",
    "```",
    "",
    "🏨 *Apartamento²*: *R$ 597,81*",
    "```",
    " 0 a 18 (1): R$ 271,74",
    "19 a 23 (1): R$ 326,07",
    "```",
    "",
    "➕ R$ 7,00 de taxa associativa",
    "",
    "🏨 *Rede Credenciada em Uberlândia*",
    "• Hospital do Triângulo",
    "• Hospital Santa Marta",
    "• Hospital Madrecor",
    "• Laboratório Exame",
    "• Laboratório Exame – Unidade Hospital do Triângulo",
    "━━━━━━━━━━━━━━",
    "",
    "*Como funciona a coparticipação?*",
    COPART_MODELO,
    "",
    "_¹ Enfermaria: quarto compartilhado._",
    "_² Apartamento: quarto individual._",
    "",
    "📎 As tabelas de coparticipação e carência seguem na imagem.",
    "",
    "*Diego Araújo*",
    "Corretora Exemplo · (34) 99999-1234",
  ].join("\n"));
});

test("teste 2: idades 35, 32 e 7", () => {
  const msg = montar(["plam-saude-pf"], "35, 32, 7");
  assert.ok(msg.includes("💰 *Mensalidade* (3 vidas)"));
  assert.ok(msg.includes("🛏️ *Enfermaria¹*: *R$ 769,76*\n```\n 0 a 18 (1): R$ "));
  assert.ok(msg.includes("🏨 *Apartamento²*: *R$ 1.198,87*\n```\n"));
  for (const f of ["\n29 a 33 (1): R$ ", "\n34 a 38 (1): R$ "]) assert.equal(msg.split(f).length, 3, f);
  assert.ok(!msg.includes("Total Enfermaria"));
});

test("teste 3: duas pessoas na mesma faixa: a linha traz o valor da tabela e o total, a soma das duas", () => {
  const msg = montar(["plam-saude-pf"], "25, 26");
  assert.ok(msg.includes("🛏️ *Enfermaria¹*: *R$ 501,28*\n```\n24 a 28 (2): R$ 250,64\n```\n"));
  assert.ok(msg.includes("🏨 *Apartamento²*: *R$ 750,02*\n```\n24 a 28 (2): R$ 375,01\n```\n"));
});

test("com uma vida só, fica a acomodação com o valor, sem a linha da faixa", () => {
  const msg = montar(["plam-saude-pf"], "25");
  assert.ok(msg.includes("💰 *Mensalidade* (1 vida)\n\n🛏️ *Enfermaria¹*: *R$ 250,64*\n\n🏨 *Apartamento²*: *R$ 375,01*\n\n"));
  assert.ok(!msg.includes("24 a 28"));
  assert.ok(!msg.includes("```"));
});

test("as faixas ficam em letra de largura fixa, alinhadas e curtas para não quebrar no celular", () => {
  const msg = montar(["amil-prata-mg1-total"], "5, 6, 25, 40, 45, 50, 55, 60, 61, 62, 63, 70");
  assert.ok(msg.includes("💰 *Mensalidade* (12 vidas)"));
  assert.ok(msg.includes("🛏️ *Enfermaria¹*: *R$ 12.111,97*\n```\n"));
  assert.ok(msg.includes("🏨 *Apartamento²*: *R$ 13.443,33*\n```\n"));
  assert.ok(msg.includes("\n 0 a 18 (2): R$   276,83\n"));
  assert.ok(msg.includes("\n59 ou + (5): R$ 1.647,31\n```"));
  const blocos = msg.match(/```\n[\s\S]*?\n```/g).map((b) => b.split("\n").slice(1, -1));
  assert.equal(blocos.length, 2);
  for (const linhas of blocos) {
    assert.equal(linhas.length, 7);
    // Todas do mesmo tamanho, com parênteses e vírgulas um embaixo do outro.
    assert.equal(new Set(linhas.map((l) => l.length)).size, 1);
    assert.equal(new Set(linhas.map((l) => l.indexOf("("))).size, 1);
    assert.equal(new Set(linhas.map((l) => l.lastIndexOf(","))).size, 1);
    // Até 27 letras a linha de largura fixa não quebra no celular; a lista fica abaixo disso.
    for (const l of linhas) assert.ok(l.length <= 26, l);
  }
  // Com 10 vidas ou mais numa faixa, a quantidade é completada à esquerda.
  const muitas = montar(["amil-prata-mg1-total"], "5,5,5,5,5,5,5,5,5,5,5,5, 30, 60");
  assert.ok(muitas.includes("\n 0 a 18 (12): R$   276,83\n29 a 33 ( 1): R$   474,17\n59 ou + ( 1): R$ 1.647,31\n"));
});

test("teste 4: AMIL PLATINUM R1 só com apartamento e com benefícios", () => {
  const msg = montar(["amil-platinum-r1-total"], "40");
  assert.ok(!msg.includes("Enfermaria") && !msg.includes("—"));
  // Só uma acomodação: a nota dela é a ¹.
  assert.ok(msg.includes("🏨 *Apartamento¹*: *R$ ") && msg.includes("\n_¹ Apartamento: quarto individual._\n"));
  assert.ok(msg.includes("🎁 *Benefícios do plano*"));
});

test("sem a legenda das acomodações, sem índices e sem notas", () => {
  const msg = montar(["plam-saude-pf"], "35", { opts: { ...OPTS, acom: false } });
  assert.ok(msg.includes("🛏️ *Enfermaria*: *R$ ") && msg.includes("🏨 *Apartamento*: *R$ "));
  assert.ok(!msg.includes("¹") && !msg.includes("²") && !msg.includes("quarto compartilhado"));
});

test("teste 5: dois planos", () => {
  const msg = montar(["plam-saude-pf", "amil-ouro-total"], "35");
  assert.ok(msg.includes("dos planos *PLAM SAÚDE* e *AMIL OURO*"));
  assert.equal(msg.split("Como funciona a coparticipação?").length, 2);
  assert.ok(msg.includes("seguem nas imagens."));
});

test("cada plano mostra a sua coparticipação, e texto igual aparece uma vez", () => {
  const dois = montar(["plam-saude-pf", "amil-ouro-total"], "35");
  assert.ok(dois.includes(`*PLAM SAÚDE*\n${plano("plam-saude-pf").copartTexto}`));
  assert.ok(dois.includes(`*AMIL OURO*\n${plano("amil-ouro-total").copartTexto}`));
  const iguais = montar(["amil-prata-mg1-total", "amil-ouro-total"], "35");
  assert.equal(iguais.split(plano("amil-ouro-total").copartTexto).length, 2);
});

test("teste 6: sem nome e sem Meus dados", () => {
  const msg = montar(["plam-saude-pf"], "35", { nome: "", corretor: {} });
  assert.ok(msg.startsWith("Olá! Tudo bem? 😊\n"));
  assert.ok(msg.endsWith("seguem na imagem."));
});

test("regras: sem idades, assinatura parcial, sem link, sem descrição e sem linhas sobrando", () => {
  const p = plano("plam-saude-pf");
  const semIdades = montar(["plam-saude-pf"], "", { over: { [p.id]: { enf: 100, apto: 200 } } });
  assert.ok(semIdades.includes("🛏️ *Enfermaria¹*: *R$ 100,00*\n\n🏨 *Apartamento²*: *R$ 200,00*\n") && !semIdades.includes("```"));
  const vazio = buildMsg({ items: [{ ...p, faixasEnf: null, faixasApto: null, enfermaria: null, apartamento: null }], vidas: Array(10).fill(0), over: {}, nome: "", corretor: {}, opts: OPTS });
  assert.ok(vazio.includes("• Valores sob consulta"));
  assert.ok(montar(["plam-saude-pf"], "35", { corretor: { nome: "D", fone: "1" } }).endsWith("*D*\n1"));
  const msg = montar(["plam-saude-pf"], "35");
  assert.ok(!msg.includes("[link") && !msg.includes("Proposta completa"));
  if (p.descricao) assert.ok(!msg.includes(p.descricao));
  assert.ok(!/\n\n\n/.test(msg) && !/[ \t]\n/.test(msg));
});

test("link do WhatsApp preserva os emojis e não passa pelo wa.me", () => {
  const url = new URL(linkWhatsApp("34999990000", "Olá 😊 ✅"));
  assert.equal(url.hostname, "api.whatsapp.com");
  assert.equal(url.searchParams.get("phone"), "5534999990000");
  assert.equal(url.searchParams.get("text"), "Olá 😊 ✅");
  assert.ok(url.search.includes("%F0%9F%98%8A"));
  assert.equal(new URL(linkWhatsApp("", "Oi")).searchParams.has("phone"), false);
});

test("mensagem de documentos lista um documento por linha e traz a assinatura", () => {
  const msg = mensagemDocumentos({ cliente: "Maria", plano: "PLAM SAÚDE", acomodacao: "Apartamento", documentos: ["RG", "CPF"], corretor });
  assert.match(msg, /aceite da proposta do plano \*PLAM SAÚDE\* \(Apartamento\)/);
  assert.ok(msg.includes("• RG\n• CPF"));
  assert.ok(msg.endsWith("(34) 91234-5678"));
});

test("mensagem da tela Documentos lista os documentos do plano para qualquer cliente", () => {
  const msg = mensagemDocumentosDoPlano({ plano: "UNIMED", tipo: "CNPJ", documentos: ["Cartão CNPJ", "RG"], corretor });
  assert.ok(msg.startsWith("Olá! Tudo bem?"));
  assert.ok(msg.includes("contratação do plano *UNIMED* (empresarial)"));
  assert.ok(msg.includes("• Cartão CNPJ\n• RG"));
  assert.ok(msg.endsWith("(34) 91234-5678"));
  assert.ok(!mensagemDocumentosDoPlano({ plano: "PLAM SAÚDE", tipo: "PF", documentos: ["RG"], corretor: {} }).includes("empresarial"));
});

test("filtro dos selects ignora acentos e maiúsculas e procura também no grupo", async () => {
  const { comOpcaoLivre, filtrarOpcoes, normalizar } = await import("../public/js/filtro-select.js");
  assert.equal(normalizar(" PLAM Saúde "), "plam saude");
  const opcoes = [{ texto: "PLAM SAÚDE", grupo: "Pessoa física" }, { texto: "AMIL OURO", grupo: "Pessoa física" }, { texto: "Plano X", grupo: "CNPJ" }];
  assert.deepEqual(filtrarOpcoes(opcoes, "saude").map((o) => o.texto), ["PLAM SAÚDE"]);
  assert.deepEqual(filtrarOpcoes(opcoes, "cnpj").map((o) => o.texto), ["Plano X"]);
  assert.deepEqual(filtrarOpcoes([{ texto: "Unimed – carências" }, { texto: "Unimed – coparticipação" }], "unimed car").map((o) => o.texto), ["Unimed – carências"]);
  assert.equal(filtrarOpcoes(opcoes, "").length, 3);
  assert.equal(filtrarOpcoes(opcoes, "nada").length, 0);
  // A lista que aceita um nome de fora oferece o que foi digitado, menos quando ele já está nela.
  const livres = (termo) => comOpcaoLivre(filtrarOpcoes(opcoes, termo), opcoes, termo).filter((o) => o.livre).map((o) => o.valor);
  assert.deepEqual(livres("  Porto   Saúde "), ["Porto Saúde"]);
  assert.deepEqual(livres("amil"), ["amil"]);
  assert.deepEqual(livres("plam saude"), []);
  assert.deepEqual(livres(" "), []);
});

test("Corrigir dados do lead: a cidade é a lista do sistema e aceita um nome de fora", () => {
  const tela = readFileSync(new URL("../public/js/leads.js", import.meta.url), "utf8");
  assert.ok(!/<datalist|\slist="/.test(tela));
  // O limite do nome digitado é o mesmo do servidor.
  assert.match(tela, /<select id="lead-cidade"[^>]* data-livre="120"/);
});

test("prévia escapa HTML e aplica negrito", () => {
  assert.equal(waHtml("*<b>*"), "<b>&lt;b&gt;</b>");
});

test("Copiar link: um plano traz só o endereço; vários trazem o nome de cada um", () => {
  assert.equal(textoDosLinks([{ nome: "A", url: "http://x/p/1" }]), "http://x/p/1");
  assert.equal(textoDosLinks([{ nome: "A", url: "http://x/p/1" }, { nome: "B", url: "http://x/p/2" }]), "*A*\nhttp://x/p/1\n\n*B*\nhttp://x/p/2");
});

test("observação entra na mensagem só quando marcada", () => {
  const p = { ...plano("plam-saude-pf"), descricao: "Observação de teste" };
  const base = { vidas: idadesParaVidas("35"), over: {}, nome: "", corretor: {}, opts: OPTS };
  assert.ok(!buildMsg({ ...base, items: [p] }).includes("Observação de teste"));
  assert.ok(buildMsg({ ...base, items: [{ ...p, mostrarObservacao: true }] }).includes("📝 *Observação*\nObservação de teste"));
});

test("mensagem de documentos informa o valor aceito", () => {
  const msg = mensagemDocumentos({ cliente: "Maria", plano: "PLAM SAÚDE", acomodacao: "Enfermaria", valor: 1234.5, documentos: ["RG"], corretor });
  assert.match(msg, /\(Enfermaria\), no valor de \*R\$ 1\.234,50\* por mês\./);
  assert.ok(!mensagemDocumentos({ cliente: "", plano: "X", acomodacao: "Enfermaria", documentos: [], corretor: {} }).includes("no valor"));
});

test("enviar documentos abre direto o WhatsApp Web no computador e o aplicativo no celular", () => {
  const web = new URL(linkConversaDireta("34999990000", "Olá 😊", "Mozilla/5.0 (Windows NT 10.0)"));
  assert.equal(web.hostname, "web.whatsapp.com");
  assert.equal(web.searchParams.get("phone"), "5534999990000");
  assert.equal(web.searchParams.get("text"), "Olá 😊");
  assert.equal(new URL(linkConversaDireta("34999990000", "Oi", "Mozilla/5.0 (Linux; Android 14)")).hostname, "api.whatsapp.com");
});

test("conversa direta sem número ou sem texto não deixa parâmetro vazio", () => {
  assert.equal(linkConversaDireta("", "Oi"), "https://web.whatsapp.com/send?text=Oi");
  assert.equal(linkConversaDireta("34999990000"), "https://web.whatsapp.com/send?phone=5534999990000");
});

test("a prévia mostra o texto entre crases triplas em letra de largura fixa, sem negrito nem itálico dentro", () => {
  assert.equal(waHtml("*Oi*\n```A *b* _c_ <x>\nd```\n_fim_"), '<b>Oi</b>\n<span class="wa-mono">A *b* _c_ &lt;x&gt;\nd</span>\n<i>fim</i>');
  // Crases em linhas próprias: a prévia não mostra linha em branco no começo nem no fim do bloco.
  assert.equal(waHtml("```\nA\nB\n```"), '<span class="wa-mono">A\nB</span>');
});
