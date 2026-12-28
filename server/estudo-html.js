// Estudo de Troca de Plano: as páginas que viram imagem e PDF. São 3 modelos com os mesmos números (estudo-conta.js):
// "comparativo" (em pé, os dois planos lado a lado), "horizontal" (deitado, tudo em uma tela) e "impacto" (em pé, com a
// diferença de preço em destaque). Título e destaque mudam com o resultado: só prometem economia quando ela existe.
import { ACOMODACOES, AVISO_DO_CANCELAMENTO, juntar, montarEstudo, reais } from "../public/js/estudo-conta.js";
import { percentual } from "../public/js/calculo.js";
import { normalizar } from "../public/js/rede-nomes.js";
import { ICONES, esc as escHtml, logoDoPlano } from "./proposta-html.js";

// O "R$" não fica sozinho no fim da linha.
const esc = (t) => escHtml(t).replaceAll("R$ ", "R$\u00a0");

// O WhatsApp reduz o lado maior da imagem para uns 1600 pixels: comprida demais, ela chega estreita e a letra some. Por isso
// a página em pé não passa da proporção da tela do celular e a deitada não passa de um quadrado: com mais assuntos, a
// página fica mais larga (imagem-proposta.js) em vez de mais comprida.
const EM_PE = { largura: 1080, alturaMinima: 1080, proporcaoMaxima: 1.9, larguraMaxima: 1480 };
export const TAMANHO_DO_ESTUDO = {
  comparativo: EM_PE,
  horizontal: { largura: 1280, alturaMinima: 800, proporcaoMaxima: 1, larguraMaxima: 1600 },
  impacto: EM_PE,
};

// O logotipo da Unimed é o de Uberlândia: a Unimed de outra cidade fica só com o nome.
function logo(p) {
  if (/^unimed/i.test(p.operadora) && !/uberl[aâ]ndia/i.test(p.operadora)) return "";
  if (/^bradesco/i.test(p.operadora)) return '<img class="logo-plano" src="/img/logo-bradesco.png" alt="Bradesco Saúde">';
  return logoDoPlano(`${p.operadora} `);
}
const marca = (p) => logo(p) || `<b class="marca-nome">${esc(p.operadora)}</b>`;

const DESENHOS = {
  ...ICONES,
  igual: '<path d="M5 12h14"/>',
  alerta: '<path d="M12 8v5"/><path d="M12 17h.01"/><path d="M10.3 3.9 2 18a2 2 0 0 0 1.7 3h16.6a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/>',
  dente: '<path d="M12 5.6C10.4 4.3 8.9 3.7 7.3 4 5 4.5 4 6.6 4 9c0 2 .8 3.3 1.3 5 .5 2 .6 6 2.2 6 1.9 0 1.4-5.2 4.5-5.2s2.6 5.2 4.5 5.2c1.6 0 1.7-4 2.2-6 .5-1.7 1.3-3 1.3-5 0-2.4-1-4.5-3.3-5-1.6-.3-3.1.3-4.7 1.6Z"/>',
  haltere: '<path d="M6.5 6v12M17.5 6v12M3 9.5v5M21 9.5v5M6.5 12h11"/>',
  globo: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a14.5 14.5 0 0 1 0 20 14.5 14.5 0 0 1 0-20Z"/>',
  carteira: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/>',
  selo: '<circle cx="12" cy="12" r="10"/><path d="m8 12.5 2.7 2.7L16 9.5"/>',
};
const desenho = (n, lado = 20) => `<svg class="d-${n}" width="${lado}" height="${lado}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${DESENHOS[n]}</svg>`;

// O ícone só ilustra: benefício fora da lista fica com o selo.
const ICONE_DO_BENEFICIO = [
  [/odonto|dental|dente/, "dente"], [/seguro de vida|\bvida\b/, "escudo"], [/wellhub|gympass|totalpass|academia/, "haltere"],
  [/telemedicina|aplicativo|\bapp\b|online|na tela/, "phone"], [/farmac|medicament|remedio/, "pill"], [/resgate|\bsos\b|ambulanc|aeromedic|urgencia|emergencia/, "ambulancia"],
  [/reembolso|desconto|cashback/, "carteira"], [/nacional|viagem|exterior|internacional|brasil/, "globo"], [/clinica|medico|consulta/, "estetoscopio"],
];
const iconeDoBeneficio = (texto) => ICONE_DO_BENEFICIO.find(([regra]) => regra.test(normalizar(texto)))?.[1] ?? "selo";

/* ---------- textos ---------- */
const vidas = (n) => (n ? `${n} ${n === 1 ? "vida" : "vidas"}` : "");
// Nome de empresa não vira "Padaria, você está pagando".
const EMPRESA = /\d|&|\b(ltda|eireli|epp|me|mei|s\/?a|cia|grupo|empresa|com[eé]rcio|servi[cç]os|associa[cç][aã]o|igreja|col[eé]gio|escola|cl[ií]nica|restaurante|padaria|mercado|transportes?|constru\S+|ind[uú]stria)\b/i;
function chamar(cliente, frase) {
  const nomes = cliente.trim().split(/\s+/), nome = !cliente || EMPRESA.test(cliente) ? "" : nomes.slice(0, /^(sra?|dra?|dona|seu)\.?$/i.test(nomes[0]) ? 2 : 1).join(" ");
  return nome ? `${nome}, ${frase}` : frase.charAt(0).toUpperCase() + frase.slice(1);
}

// O estudo não sabe em quais hospitais o plano de hoje atende: nenhum título diz que o cliente não perde nada.
function tituloDoComparativo(e) {
  const tipo = e.manchete.tipo, acomodacao = !e.perdas.length && { igual: "mesma acomodação", melhor: "acomodação melhor" }[e.situacao.acomodacao];
  return chamar(e.cliente, tipo === "igual" ? "a mesma mensalidade, em outro plano." : tipo === "acrescimo" ? "veja o que muda com o plano novo."
    : acomodacao ? `${acomodacao} e menos custo todo mês.` : "o plano novo custa menos todo mês.");
}
function resumoDoComparativo(e) {
  const s = e.situacao, partes = [
    { igual: "acomodação equivalente", melhor: "acomodação melhor" }[s.acomodacao],
    s.copart === "melhor" && (e.novo.copart === "sem" ? "sem coparticipação" : "coparticipação menor"),
    s.abrangencia === "melhor" && "atendimento em mais lugares", e.diferenciais.length > 0 && "benefícios inclusos",
  ].filter(Boolean);
  return partes.length ? `Comparativo entre o seu plano atual e uma alternativa com ${juntar(partes)}.` : `Comparativo entre o seu plano atual, ${e.atual.nome}, e o ${e.novo.nome}.`;
}
// O título do impacto, em três partes: a do meio fica colorida.
function tituloDoImpacto(e) {
  const c = e.conta, m = e.manchete;
  const [antes, meio, depois] = m.tipo === "igual" ? ["troque de plano e continue pagando", reais(c.novo), "por mês."]
    : m.tipo === "acrescimo" ? ["o plano novo custa", `${reais(-c.dif)} a mais`, "por mês. Veja o que muda."]
      : ["você está pagando", `${reais(c.dif12)} a mais`, "por ano no plano de saúde."];
  return `${esc(chamar(e.cliente, antes))} <em class="${m.tipo}">${esc(meio)}</em> ${esc(depois)}`;
}
function resumoDoImpacto(e) {
  if (e.conta.dif <= 0) return e.manchete.frase;
  const mesma = e.situacao.acomodacao === "igual" ? `Com a mesma acomodação em ${ACOMODACOES.find(([v]) => v === e.novo.acomodacao)[1].toLowerCase()}, dá` : "Dá";
  const partes = ["pagar menos", e.situacao.copart === "melhor" && (e.novo.copart === "sem" ? "usar sem coparticipação" : "gastar menos a cada uso"), e.diferenciais.length > 0 && "ainda ter benefícios inclusos"].filter(Boolean);
  return `${mesma} para ${juntar(partes)}.`;
}

// Os três números do alto do comparativo.
function numeros(e) {
  const c = e.conta, cor = c.dif > 0 ? "bom" : c.dif < 0 ? "ruim" : "";
  return [
    [c.dif > 0 ? "Economia mensal" : c.dif < 0 ? "A mais por mês" : "Diferença por mês", reais(Math.abs(c.dif)), cor],
    [c.dif > 0 ? "Economia anual" : c.dif < 0 ? "A mais em um ano" : "Diferença em um ano", reais(Math.abs(c.dif12)), cor],
    [c.dif >= 0 ? "Redução na mensalidade" : "Aumento na mensalidade", c.dif ? `${c.dif > 0 ? "-" : "+"}${percentual(c.pct)}` : "0%", cor],
  ];
}

// O aviso logo abaixo dos dois planos, quando a mensalidade e a coparticipação caem.
function economiaEmDobro(e) {
  if (e.conta.dif <= 0 || e.situacao.copart !== "melhor") return "";
  return e.novo.copart === "sem" ? "você deixa de pagar coparticipação. Consultas e exames não geram cobrança extra."
    : e.atual.copartPct && e.novo.copartPct ? `a coparticipação cai de ${percentual(e.atual.copartPct)} para ${percentual(e.novo.copartPct)}. A sua parte em cada consulta, exame ou procedimento também diminui.`
      : "a coparticipação passa a ser parcial e vale para menos atendimentos.";
}

// O que a economia quer dizer no dia a dia: até 3 quadros, só com o que dá para afirmar.
function naPratica(e) {
  // Só mensalidades inteiras, sem arredondar para cima: o número sai sem "cerca de" e não pode prometer a mais.
  const c = e.conta, quadros = [], gratis = Math.floor(c.dif12 / c.novo);
  if (gratis >= 1) quadros.push([`${gratis}`, gratis === 1 ? "mensalidade de graça" : "mensalidades de graça", `A economia de um ano cobre cerca de ${gratis} ${gratis === 1 ? "mensalidade" : "mensalidades"} do plano novo.`]);
  const [a, n] = [e.atual.copartPct, e.novo.copartPct];
  if (a && n && n < a) quadros.push([`-${Math.round((a - n) / a * 100)}%`, "no custo de cada uso", `Coparticipação de ${percentual(a)} para ${percentual(n)}: a cada R$ 100 em procedimentos, você paga ${reais(n).replace(",00", "")}, e não ${reais(a).replace(",00", "")}.`]);
  // Valor alto é arredondado para baixo, para caber sem prometer a mais: R$ 11.648,52 vira "R$ 11,6 mil".
  const exato = c.dif12 < 10000;
  if (c.dif > 0) quadros.push([exato ? reais(c.dif12) : `R$ ${String(Math.floor(c.dif12 / 100) / 10).replace(".", ",")} mil`, "em 1 ano", `${exato ? "É a diferença" : `${reais(c.dif12)} de diferença`} em 12 meses, sem contar reajustes.`]);
  return quadros;
}

function rodape(e) {
  return [
    `Valores${e.vidas ? ` para ${vidas(e.vidas)}` : ""}, sujeitos a confirmação pela operadora, análise documental e condições contratuais vigentes.`, "Conta de 12 meses com os valores de hoje, sem reajustes.",
    "Aproveitamento de carências sujeito às regras da operadora e da ANS.", `Estudo feito em ${e.data}.`,
  ].join(" ");
}

/* ---------- blocos usados pelos modelos ---------- */
const lista = (itens, icone, classe = "") => `<ul class="itens ${classe}">${itens.map((t) => `<li>${desenho(icone)}<span>${esc(t)}</span></li>`).join("")}</ul>`;
const beneficios = (e) => `<ul class="beneficios">${e.diferenciais.map((t) => `<li${t.length > 24 ? ' class="longo"' : ""}>${desenho(iconeDoBeneficio(t), 28)}<span>${esc(t)}</span></li>`).join("")}</ul>`;
const custos = (e) => `<dl class="custos c${e.custos.length}">${e.custos.map((c) => `<div><dt>${esc(c.nome)}</dt><dd>${esc(c.valor)}</dd></div>`).join("")}</dl>`;
const quadros = (e, explicar) => `<div class="quadros q${naPratica(e).length}">${naPratica(e).map(([v, r, t]) => `<div><b>${esc(v)}</b><strong>${esc(r)}</strong>${explicar ? `<p>${esc(t)}</p>` : ""}</div>`).join("")}</div>`;
// Lista de linhas curtas (as carências, quase sempre) ocupa duas colunas nos modelos em pé.
const texto = (t) => `<p class="texto${t.includes("\n") && t.split("\n").every((l) => l.length <= 40) ? " curto" : ""}">${esc(t)}</p>`;
const consultor = (c) => `<p class="consultor"><b>${esc(c.nome || "Seu consultor")}</b>${[c.empresa, c.fone].filter(Boolean).map((t) => `<span>${esc(t)}</span>`).join("")}</p>`;
const hospitais = (e) => `${lista(e.rede.hospitais, "check", "rede")}<p class="miudo">Rede credenciada${e.rede.cidade ? ` em ${esc(e.rede.cidade)},` : ""} sujeita a alteração pela operadora.</p>`;
// Nos modelos em pé, os hospitais e a coparticipação ficam lado a lado quando as duas listas são curtas e parecidas.
function cabemLadoALado(e) {
  const h = e.rede.hospitais.length, c = e.custos.length;
  return h > 0 && c > 0 && h <= 8 && Math.abs(h - c) <= 3;
}
const secao = (titulo, corpo, quebra = true) => `<section${quebra ? ' data-quebra="bloco"' : ""}><h2>${esc(titulo)}</h2>${corpo}</section>`;
const ladoALado = (...secoes) => `<div class="par" data-quebra="bloco">${secoes.map((s) => secao(...s, false)).join("")}</div>`;
// Benefício com preço, prazo ou opcional não é "sem custo adicional".
const tituloDosBeneficios = (e) => (e.diferenciais.some((t) => /R\$|\d\s*mes|opcional|adicional|depois|até \d/i.test(t)) ? "Benefícios do plano novo" : "Benefícios inclusos sem custo adicional");
const passos = (e) => `<ol class="passos">${[
  ["Você aprova a proposta", "Uma conversa rápida para tirar todas as dúvidas."],
  ["Nós cuidamos da papelada", "Documentação, análise de carências e envio à operadora."],
  [e.conta.dif > 0 ? "Você começa a economizar" : "Você começa a usar o plano novo", "Sem ficar descoberto: o plano atual só é cancelado com o novo ativo."],
].map(([t, d], i) => `<li><i>${i + 1}</i><div><b>${t}</b><p>${d}</p></div></li>`).join("")}</ol>`;
const chamada = (e) => (e.conta.dif > 0 ? `Cada mês que passa são ${reais(e.conta.dif)} que ficam com a operadora.` : "Vamos conversar sobre a troca?");

// O preço de hoje e o do plano novo. Só há preço riscado quando o novo é mais barato.
function precos(e) {
  const c = e.conta, m = e.manchete, economia = c.dif > 0;
  const detalhe = (p) => ["por mês", vidas(e.vidas), p.copart === "sem" ? "sem copart" : p.copartPct ? `copart ${percentual(p.copartPct)}` : p.copart === "parcial" ? "copart parcial" : p.copart ? "com copart" : ""].filter(Boolean).join(" · ");
  const saldo = { economia: "Dinheiro que volta para o seu bolso", acrescimo: "Quanto você paga a mais" }[m.tipo];
  return `<div class="precos">
    <div class="hoje">${logo(e.atual)}<p class="rot">Você paga hoje (${esc(e.atual.operadora)})</p><p class="valor${economia ? " riscado" : ""}">${reais(c.atual)}</p><p class="det">${esc(detalhe(e.atual))}</p></div>
    <div class="novo">${logo(e.novo)}<p class="rot">${economia ? "Pode pagar" : "Plano novo"} (${esc(e.novo.operadora)})</p><p class="valor">${reais(c.novo)}</p><p class="det">${esc(detalhe(e.novo))}</p></div>
    ${saldo ? `<div class="saldo ${m.tipo}"><p>${saldo}</p><div><span><b>${reais(Math.abs(c.dif))}</b>/mês</span><span><b>${reais(Math.abs(c.dif12))}</b>/ano</span></div></div>` : ""}
  </div>`;
}

const CORES = "--marinho:#0b1a30;--tinta:#111d30;--apoio:#55627a;--risco:#e1e6ee;--fundo:#f4f6fa;--verde:#0b7a4b;--verde-claro:#e6f5ed;--amarelo:#ffcf5f;--coral:#ff8d7c;--ruim:#b3261e;--alerta:#9a4a00;--alerta-claro:#fff6e9";
const BASE = `@font-face{font-family:Bricolage;font-weight:200 800;src:url(/fonts/bricolage-grotesque-latin-wght-normal.woff2) format("woff2")}
@font-face{font-family:Figtree;font-weight:300 900;src:url(/fonts/figtree-latin-wght-normal.woff2) format("woff2")}
*{box-sizing:border-box}
body{margin:0;color:var(--tinta);font-family:Figtree,"Segoe UI Emoji",system-ui,sans-serif;overflow-wrap:anywhere}
h1,h2,h3,p,ul,ol,dl,dd{margin:0;padding:0}
ul,ol{list-style:none}
em,i{font-style:normal}
svg{flex:none}
.page{${CORES};display:flex;flex-direction:column}
h1,h2,.num,.valor,.quadros b,.saldo b,.chamada{font-family:Bricolage,Figtree,sans-serif}
.logo-plano{display:block;width:auto;object-fit:contain}
.capa{background:var(--marinho);color:#fff}
.capa h1{font-weight:700;letter-spacing:-.02em;line-height:1.08;text-wrap:balance}
.capa .sub{color:#c6d0e2;text-wrap:pretty}
.pilula{display:inline-block;border-radius:99px;background:var(--amarelo);color:var(--marinho);font-weight:800;letter-spacing:.06em;text-transform:uppercase}
h1 em.economia{color:var(--coral)}
h1 em.igual,h1 em.acrescimo{color:var(--amarelo)}
.bom{color:var(--verde)}
.ruim{color:var(--ruim)}
.itens li{display:flex;align-items:flex-start}
.itens .d-check{color:var(--verde)}
.itens .d-igual{color:var(--apoio)}
.itens .d-alerta{color:var(--alerta)}
.beneficios{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}
.beneficios li{display:flex;align-items:center;font-weight:700}
.beneficios li:last-child:nth-child(odd){grid-column:1/-1}
.custos{display:grid;grid-template-columns:repeat(4,minmax(0,1fr))}
.custos:is(.c3,.c5,.c6){grid-template-columns:repeat(3,minmax(0,1fr))}
.par{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}
.par section{display:flex;flex-direction:column}
.par .itens.rede{grid-template-columns:minmax(0,1fr)}
.par .custos{display:block}
.par .custos div{display:flex;align-items:baseline;justify-content:space-between;gap:14px;padding:6px 0;border:0;border-radius:0;background:none}
.par .custos div+div{border-top:1px solid var(--risco)}
.par .custos dt{flex:none}
.par .custos dd{margin:0;text-align:right}
.custos dt{color:var(--apoio);font-weight:600}
.custos dd{font-weight:800}
.miudo,.rodape{color:var(--apoio)}
.texto{white-space:pre-line}
.consultor b,.consultor span{display:block}`;

// Os modelos de impacto (em pé e deitado) usam as mesmas peças.
const PECAS_DO_IMPACTO = `.precos{display:grid;grid-template-columns:minmax(0,1fr) auto;border:1px solid var(--risco);background:#fff;color:var(--tinta)}
.precos>div{display:flex;flex-direction:column;justify-content:flex-end;align-items:flex-start}
.precos .logo-plano{margin-bottom:10px}
.precos .rot{font-weight:700;color:var(--apoio)}
.precos .novo .rot{color:var(--verde)}
.precos .valor{font-weight:700;letter-spacing:-.03em;line-height:1.1;white-space:nowrap}
.precos .hoje .valor.riscado{color:#8590a3;text-decoration:line-through;text-decoration-color:var(--ruim);text-decoration-thickness:2px}
.precos .det{color:var(--apoio)}
.precos .saldo{grid-column:1/-1;background:var(--verde-claro);color:#075c38}
.precos .saldo.acrescimo{background:var(--fundo);color:var(--tinta)}
.saldo p{font-weight:700}
.saldo div{display:flex;flex-wrap:wrap;gap:2px 28px}
.saldo span{font-weight:600;white-space:nowrap}
.saldo b{letter-spacing:-.02em}
.quadros{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr)}
.quadros>div{background:var(--fundo)}
.quadros b,.quadros strong{display:block}
.quadros b{letter-spacing:-.02em;white-space:nowrap}
.quadros p{color:var(--apoio)}
.caixa{border:1px solid var(--risco)}
.caixa.ganha{border:2px solid var(--verde);background:#f5fbf8}
.caixa.olho{border:2px solid #e0a65a;background:var(--alerta-claro)}
.caixa h3{letter-spacing:.09em;text-transform:uppercase;color:var(--apoio)}
.ganha h3{color:var(--verde)}
.olho h3{color:var(--alerta)}
.ganha li,.olho li{font-weight:600}
.beneficios li{background:var(--marinho);color:#fff}
.beneficios svg{color:var(--amarelo)}
.custos div{border:1px solid var(--risco)}
.passos i{display:flex;flex:none;align-items:center;justify-content:center;border-radius:50%;background:var(--amarelo);font-weight:800}
.passos p{color:var(--apoio)}
.fim{display:flex;align-items:center;justify-content:space-between;gap:32px;background:var(--verde);color:#fff}
.fim .consultor{flex:none;max-width:360px;padding-left:32px;border-left:1px solid rgba(255,255,255,.35)}
.chamada{font-weight:700;letter-spacing:-.02em;line-height:1.15;text-wrap:balance}`;

function pagina(css, corpo) {
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Estudo de troca de plano</title>
<style>${BASE}
${css}</style>
</head>
<body>
<div class="page">${corpo}</div>
</body>
</html>`;
}

/* ---------- modelo 1: comparativo ---------- */
function comparativo(e, corretor) {
  const c = e.conta;
  // O que melhora sai em verde no plano novo e em vermelho no atual, e o contrário quando piora.
  const cartao = (lado, titulo) => {
    const cor = (s) => (s !== "melhor" && s !== "pior" ? "" : (s === "melhor") === (lado === "novo") ? "bom" : "ruim");
    return `<div class="cartao ${lado}">${lado === "novo" && e.manchete.tipo === "economia" ? '<span class="selo">Recomendado</span>' : ""}
      <div class="topo"><h3>${titulo}</h3>${marca(e[lado])}</div>
      <div class="preco"><p>Mensalidade</p><b class="num">${reais(c[lado])}</b></div>
      ${e.linhas.map((l) => `<div class="linha"><span>${esc(l.rotulo)}</span><b class="${cor(l.situacao)}">${esc(l[lado])}</b></div>`).join("")}</div>`;
  };
  const dobro = economiaEmDobro(e), par = cabemLadoALado(e);
  const rede = ["Hospitais do plano novo", `<div class="quadro">${hospitais(e)}</div>`], copart = [`Valores de coparticipação${par ? "" : ` ${e.novo.operadora}`}`, custos(e)];
  return pagina(`body,.page{background:#f4f6fa}
.page{--marinho:#0f2747}
.capa{padding:42px 48px 84px}
.olho-da-capa{font-size:20px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#8fb4f0}
.capa h1{margin-top:12px;font-size:58px}
.capa .sub{margin-top:14px;font-size:25px;line-height:1.35}
.numeros{display:grid;grid-template-columns:repeat(3,auto);justify-content:space-between;margin:-52px 44px 0;padding:20px 32px 22px;border:1px solid var(--risco);border-radius:20px;background:#fff}
.numeros div+div{padding-left:26px;border-left:1px solid var(--risco)}
.numeros p{font-size:21px;font-weight:600;color:var(--apoio)}
.numeros b{display:block;margin-top:2px;font-size:43px;font-weight:700;letter-spacing:-.025em;line-height:1.15;white-space:nowrap}
section{padding:26px 44px 0}
h2{margin-bottom:12px;font-size:32px;font-weight:700;letter-spacing:-.015em;line-height:1.2}
.lado{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:repeat(${e.linhas.length + 2},auto);gap:0 20px}
.cartao{position:relative;display:grid;grid-row:1/-1;grid-template-rows:subgrid;padding:20px 26px 10px;border:2px solid var(--risco);border-radius:20px;background:#fff}
.cartao.novo{border-color:var(--verde)}
.selo{position:absolute;top:-19px;right:24px;padding:6px 16px;border-radius:99px;background:var(--verde);color:#fff;font-size:17px;font-weight:800;letter-spacing:.06em;text-transform:uppercase}
.topo{display:flex;align-items:center;justify-content:space-between;gap:16px;min-height:48px}
.topo h3{flex:none;font-size:20px;font-weight:800;letter-spacing:.07em;text-transform:uppercase;color:var(--apoio)}
.novo .topo h3{color:var(--verde)}
.topo .logo-plano{height:46px;max-width:170px}
.marca-nome{font-size:26px;font-weight:800;line-height:1.1;text-align:right}
.preco{padding:8px 0 12px}
.preco p{font-size:21px;color:var(--apoio)}
.preco b{font-size:54px;font-weight:700;letter-spacing:-.03em;line-height:1.1;white-space:nowrap}
.linha{display:flex;align-items:baseline;justify-content:space-between;gap:14px;padding:8px 0;border-top:1px solid #edf0f5;font-size:22px;line-height:1.28}
.linha span{flex:none;color:var(--apoio)}
.linha b{min-width:0;font-weight:700;text-align:right}
.recado{margin-top:16px;padding:14px 24px;border-radius:16px;background:#e5eefb;font-size:22px;line-height:1.36;color:#1c3557}
.par{gap:20px;padding:0 44px}
.par section{padding-inline:0}
.par .quadro{flex:1}
.quadro{padding:18px 26px;border:1px solid var(--risco);border-radius:16px;background:#fff}
.itens{display:flex;flex-direction:column;gap:9px}
.itens li{gap:11px;font-size:22px;font-weight:600;line-height:1.3}
.itens svg{width:24px;height:24px;margin-top:2px}
.itens.rede{display:grid;grid-template-columns:repeat(auto-fill,minmax(390px,1fr));gap:9px 24px}
.olho{border-color:#e0a65a;background:var(--alerta-claro)}
.texto{font-size:22px;line-height:1.38}
.texto.curto{columns:2;column-gap:24px}
.beneficios{gap:12px 14px}
.beneficios li{gap:15px;min-height:64px;padding:11px 22px;border:1px solid var(--risco);border-radius:16px;background:#fff;font-size:22px;line-height:1.25}
.beneficios svg{width:32px;height:32px;color:var(--verde)}
.custos{gap:12px}
.custos div{padding:11px 16px 12px;border:1px solid var(--risco);border-radius:14px;background:#fff}
.custos dt{font-size:20px;line-height:1.25}
.custos dd{margin-top:1px;font-size:23px;line-height:1.22}
.miudo{margin-top:10px;font-size:18px;line-height:1.35}
.fim{display:flex;align-items:center;justify-content:space-between;gap:32px;margin:28px 44px 0;padding:22px 32px;border-radius:20px;background:var(--marinho);color:#fff}
.fim h2{margin:0 0 4px;font-size:31px}
.fim p{font-size:21px;line-height:1.35;color:#c6d0e2}
.fim .consultor{flex:none;max-width:340px;text-align:right}
.fim .consultor b{font-size:26px;color:#fff}
.rodape{margin-top:auto;padding:16px 46px 24px;font-size:17px;line-height:1.38}`, `
  <header class="capa"><p class="olho-da-capa">${["Estudo comparativo", "Plano de saúde", vidas(e.vidas)].filter(Boolean).join(" · ")}</p><h1>${esc(tituloDoComparativo(e))}</h1><p class="sub">${esc(resumoDoComparativo(e))}</p></header>
  <div class="numeros">${numeros(e).map(([r, v, cor]) => `<div><p>${r}</p><b class="num ${cor}">${v}</b></div>`).join("")}</div>
  <section data-quebra="bloco"><h2>Comparativo lado a lado</h2><div class="lado">${cartao("atual", "Plano atual")}${cartao("novo", "Proposta")}</div>
    ${dobro ? `<p class="recado"><b>Economia em dobro:</b> além da mensalidade menor, ${esc(dobro)}</p>` : ""}</section>
  ${par ? ladoALado(rede, [copart[0], `<div class="quadro">${copart[1]}</div>`]) : e.rede.hospitais.length ? secao(...rede) : ""}
  ${e.perdas.length ? secao("Para ficar de olho", `<div class="quadro olho">${lista(e.perdas, "alerta")}</div>`) : ""}
  ${e.diferenciais.length ? secao(tituloDosBeneficios(e), beneficios(e)) : ""}
  ${e.custos.length && !par ? secao(...copart) : ""}
  ${e.carencias ? secao("Carências", `<div class="quadro">${texto(e.carencias)}</div>`) : ""}
  ${e.observacao ? secao("Observação", `<div class="quadro">${texto(e.observacao)}</div>`) : ""}
  <div class="fim" data-quebra="bloco"><div><h2>Vamos fazer a migração?</h2><p>Cuidamos de toda a documentação e da transição para você. ${esc(AVISO_DO_CANCELAMENTO)}</p></div>${consultor(corretor)}</div>
  <footer class="rodape" data-quebra>${esc(rodape(e))}</footer>`);
}

/* ---------- modelos 2 e 3: horizontal e impacto ---------- */
// Os assuntos dos dois, na ordem de leitura.
function assuntos(e, em) {
  const { igual, melhora: ganha } = e, semPerda = !e.perdas.length && ganha.length > 0, deitado = em === "horizontal";
  const caixa = (classe, titulo, itens, icone) => (itens.length ? `<div class="caixa ${classe}"><h3>${titulo}</h3>${lista(itens, icone)}</div>` : "");
  const pratica = naPratica(e), par = !deitado && cabemLadoALado(e), titulo = tituloDosBeneficios(e);
  const rede = ["Hospitais do plano novo", hospitais(e)], copart = [deitado || par ? "Quanto custa usar o plano" : "Transparência: quanto custa usar o plano", custos(e)];
  return [
    pratica.length && secao(e.manchete.tipo !== "economia" ? "O que muda na prática" : deitado ? "A economia na prática" : "O que essa economia significa na prática", quadros(e, !deitado)),
    secao(semPerda ? "O que você ganha com a troca" : "O que muda com a troca", `<div class="caixas">${caixa(igual.length ? "ganha" : "ganha larga", "O que você ganha", ganha, "check")}${caixa(ganha.length ? "" : "larga", "O que continua igual", igual, "igual")}${caixa("olho", "Para ficar de olho", e.perdas, "alerta")}</div>`),
    par ? ladoALado(rede, copart) : e.rede.hospitais.length && secao(...rede),
    e.diferenciais.length && secao(titulo === "Benefícios do plano novo" ? titulo : deitado ? "Benefícios sem custo adicional" : "Benefícios que vêm junto, sem pagar nada a mais", beneficios(e)),
    e.custos.length && !par && secao(...copart),
    e.carencias && secao("Carências", texto(e.carencias)),
    e.observacao && secao("Observação", texto(e.observacao)),
    secao(deitado ? "Trocar é simples" : "Trocar é simples. A gente cuida de tudo.", passos(e)),
  ].filter(Boolean);
}
const pilula = (e) => `<span class="pilula">${esc([e.cliente ? `Estudo exclusivo para ${e.cliente}` : "Estudo de troca de plano de saúde", vidas(e.vidas)].filter(Boolean).join(" · "))}</span>`;
const fim = (e, corretor) => `<div class="fim" data-quebra="bloco"><p class="chamada">${esc(chamada(e))}</p>${consultor(corretor)}</div>`;

function horizontal(e, corretor) {
  const partes = assuntos(e, "horizontal");
  return pagina(`${PECAS_DO_IMPACTO}
body,.page{background:#fff}
.capa{display:grid;grid-template-columns:minmax(0,1fr) fit-content(640px);align-items:center;gap:34px;padding:30px 36px 32px}
.pilula{padding:7px 15px;font-size:16px;letter-spacing:.04em}
.capa h1{margin-top:14px;font-size:42px}
.capa h1 em{display:block}
.capa .sub{margin-top:12px;font-size:21px;line-height:1.32}
.precos{grid-template-columns:auto auto;justify-content:space-between;gap:16px 26px;padding:20px 24px;border-radius:20px}
.precos .logo-plano{height:40px;max-width:160px}
.precos .rot{font-size:18px}
.precos .valor{font-size:40px}
.precos .novo .valor{font-size:52px}
.precos .det{font-size:17px;line-height:1.35}
.precos .saldo{padding:12px 20px 14px;border-radius:14px}
.saldo p{font-size:18px}
.saldo b{font-size:36px}
.saldo span{font-size:19px}
.corpo{columns:${Math.min(3, partes.length)};column-gap:30px;padding:26px 36px 0}
section{padding-bottom:22px;break-inside:avoid}
h2{margin-bottom:11px;font-size:27px;font-weight:700;letter-spacing:-.02em;line-height:1.15}
.quadros{gap:10px}
.quadros>div{padding:12px 12px 13px;border-radius:12px}
.quadros b{font-size:23px}
.quadros strong{margin-top:2px;font-size:17px;line-height:1.22}
.quadros.q3{grid-auto-flow:row;gap:8px}
.q3>div{display:flex;align-items:baseline;gap:10px;padding:8px 14px 9px}
.q3 b{flex:none}
.q3 strong{margin:0}
.caixas{display:flex;flex-direction:column;gap:10px}
.caixa{padding:13px 18px 14px;border-radius:14px}
.caixa h3{margin-bottom:7px;font-size:16px;font-weight:800;letter-spacing:.06em}
.itens{display:flex;flex-direction:column;gap:7px}
.itens li{gap:10px;font-size:19px;line-height:1.28}
.itens svg{width:21px;height:21px;margin-top:1px}
.itens.rede li{font-weight:600}
.beneficios{grid-auto-flow:dense;gap:9px}
.beneficios .longo{grid-column:1/-1}
.beneficios li{gap:11px;min-height:56px;padding:9px 12px;border-radius:12px;font-size:17.5px;line-height:1.2}
.beneficios svg{width:26px;height:26px}
.custos,.custos:is(.c3,.c5,.c6){grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.custos div{padding:7px 12px 8px;border-radius:10px}
.custos dt{font-size:16.5px;line-height:1.25}
.custos dd{font-size:18.5px;letter-spacing:-.01em;line-height:1.2}
.miudo{margin-top:9px;font-size:16px;line-height:1.32}
.texto{font-size:19px;line-height:1.36}
.passos{display:flex;flex-direction:column;gap:11px}
.passos li{display:flex;gap:13px}
.passos i{width:36px;height:36px;font-size:19px}
.passos b{font-size:19.5px;line-height:1.2}
.passos p{margin-top:1px;font-size:17px;line-height:1.28}
.fim{margin:auto 36px 0;padding:18px 28px;border-radius:18px}
.chamada{font-size:31px}
.consultor{font-size:19px;line-height:1.32}
.consultor b{font-size:23px}
.rodape{padding:12px 36px 20px;font-size:15px;line-height:1.38}`, `
  <header class="capa"><div>${pilula(e)}<h1>${tituloDoImpacto(e)}</h1><p class="sub">${esc(resumoDoImpacto(e))}</p></div>${precos(e)}</header>
  <div class="corpo">${partes.join("")}</div>
  ${fim(e, corretor)}
  <footer class="rodape">${esc(rodape(e))}</footer>`.replaceAll(/ data-quebra(="bloco")?/g, ""));
}

function impacto(e, corretor) {
  return pagina(`${PECAS_DO_IMPACTO}
body,.page{background:#fff}
.capa{padding:34px 44px 88px}
.pilula{padding:8px 18px;font-size:20px;letter-spacing:.04em}
.capa h1{margin-top:16px;font-size:62px}
.capa h1 em{display:block}
.capa .sub{margin-top:12px;font-size:25px;line-height:1.32}
.precos{gap:16px 40px;margin:-62px 40px 0;padding:22px 30px 24px;border-radius:24px}
.precos .logo-plano{height:48px;max-width:190px}
.precos .rot{font-size:23px}
.precos .valor{font-size:52px}
.precos .novo .valor{font-size:72px}
.precos .det{font-size:21px;line-height:1.35}
.precos .saldo{flex-direction:row;align-items:center;justify-content:space-between;gap:8px 28px;padding:14px 26px 16px;border-radius:16px}
.saldo p{flex:1 1 140px;max-width:270px;font-size:23px;line-height:1.2}
.saldo b{font-size:46px}
.saldo span{font-size:24px}
section{padding:26px 40px 0}
h2{margin-bottom:12px;font-size:32px;font-weight:700;letter-spacing:-.015em;line-height:1.2}
.par{gap:36px;padding:0 40px}
.par section{padding-inline:0}
.quadros{gap:14px}
.quadros>div{padding:15px 20px 16px;border-radius:16px}
.quadros b{font-size:38px;line-height:1.15}
.quadros strong{margin-top:2px;font-size:22px;line-height:1.22}
.quadros p{margin-top:5px;font-size:19px;line-height:1.3}
.caixas{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.caixa{padding:15px 24px 17px;border-radius:16px}
.caixa.olho,.caixa.larga{grid-column:1/-1}
.caixa h3{margin-bottom:8px;font-size:19px;font-weight:800;letter-spacing:.06em}
.itens{display:flex;flex-direction:column;gap:9px}
.itens li{gap:11px;font-size:22px;line-height:1.28}
.itens svg{width:24px;height:24px;margin-top:2px}
.itens.rede{display:grid;grid-template-columns:repeat(auto-fill,minmax(400px,1fr));gap:9px 24px}
.itens.rede li{font-weight:600}
.beneficios{gap:11px 12px}
.beneficios li{gap:15px;min-height:62px;padding:10px 20px;border-radius:15px;font-size:22px;line-height:1.23}
.beneficios svg{width:32px;height:32px}
.custos{gap:11px}
.custos div{padding:10px 16px 11px;border-radius:13px}
.custos dt{font-size:20px;line-height:1.25}
.custos dd{margin-top:1px;font-size:23px;line-height:1.22}
.miudo{margin-top:10px;font-size:18px;line-height:1.35}
.texto{font-size:22px;line-height:1.38}
.texto.curto{columns:2;column-gap:24px}
.passos{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:20px}
.passos li{display:flex;gap:13px}
.passos i{width:42px;height:42px;font-size:22px}
.passos b{font-size:22px;line-height:1.2}
.passos p{margin-top:3px;font-size:19px;line-height:1.28}
.fim{margin:28px 40px 0;padding:22px 32px;border-radius:20px}
.chamada{font-size:33px}
.consultor{font-size:21px;line-height:1.35}
.consultor b{font-size:26px}
.rodape{margin-top:auto;padding:16px 42px 24px;font-size:17px;line-height:1.38}`, `
  <header class="capa">${pilula(e)}<h1>${tituloDoImpacto(e)}</h1><p class="sub">${esc(resumoDoImpacto(e))}</p></header>
  ${precos(e)}
  ${assuntos(e, "impacto").join("")}
  ${fim(e, corretor)}
  <footer class="rodape" data-quebra>${esc(rodape(e))}</footer>`);
}

const MODELOS = { comparativo, horizontal, impacto };

export function renderizarEstudo(dados, { modelo = "comparativo", corretor = {}, hoje = new Date() } = {}) {
  return MODELOS[modelo](montarEstudo(dados, hoje), corretor);
}
