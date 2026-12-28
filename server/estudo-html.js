// Estudo de Troca de Plano: as páginas que viram imagem e PDF. São 3 modelos com os mesmos números (estudo-conta.js):
// "comparativo" (em pé, os dois planos lado a lado), "horizontal" (deitado, tudo em uma tela) e "impacto" (em pé, com a
// diferença de preço em destaque). Título e destaque mudam com o resultado: só prometem economia quando ela existe.
import { ACOMODACOES, AVISO_DO_CANCELAMENTO, MESES, juntar, montarEstudo, notaDaConta, reais, textoDoReajuste } from "../public/js/estudo-conta.js";
import { percentual } from "../public/js/calculo.js";
import { normalizar } from "../public/js/rede-nomes.js";
import { ICONES, esc as escHtml, logoDoPlano } from "./proposta-html.js";

// O "R$" não fica sozinho no fim da linha.
const esc = (t) => escHtml(t).replaceAll("R$ ", "R$\u00a0");

export const TAMANHO_DO_ESTUDO = {
  comparativo: { largura: 860, alturaMinima: 1100 },
  horizontal: { largura: 1440, alturaMinima: 900 },
  impacto: { largura: 720, alturaMinima: 1100 },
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
const mesmaProtecao = (e) => !e.perdas.length && ["igual", "melhor"].includes(e.situacao.acomodacao);

function tituloDoComparativo(e) {
  const c = e.conta, tipo = e.manchete.tipo;
  return chamar(e.cliente, tipo === "igual" ? "a mesma mensalidade, em outro plano." : tipo === "acrescimo" ? "veja o que muda com o plano novo."
    : c.dif <= 0 ? "o plano novo sai mais barato depois do reajuste." : mesmaProtecao(e) ? "mesma proteção, menos custo todo mês." : "o plano novo custa menos todo mês.");
}
function resumoDoComparativo(e) {
  const s = e.situacao, partes = [
    { igual: "acomodação equivalente", melhor: "acomodação melhor" }[s.acomodacao],
    s.copart === "melhor" && (e.novo.copart === "sem" ? "sem coparticipação" : "coparticipação menor"),
    s.abrangencia === "melhor" && "atendimento em mais lugares", e.hospitais.ganha.length > 0 && !e.hospitais.perde.length && "mais hospitais", e.diferenciais.length > 0 && "benefícios inclusos",
  ].filter(Boolean);
  return partes.length ? `Comparativo entre o seu plano atual e uma alternativa com ${juntar(partes)}.` : `Comparativo entre o seu plano atual, ${e.atual.nome}, e o ${e.novo.nome}.`;
}
// O título do impacto, em três partes: a do meio fica colorida.
function tituloDoImpacto(e) {
  const c = e.conta, m = e.manchete;
  const [antes, meio, depois] = m.tipo === "igual" ? ["troque de plano e continue pagando", reais(c.novo), "por mês."]
    : m.tipo === "acrescimo" ? ["o plano novo custa", `${reais(-c.dif)} a mais`, "por mês. Veja o que muda."]
      : c.dif12 <= 0 ? ["o plano novo custa", `${reais(m.valor)} a menos`, `${m.depois}.`]
        : c.mes ? ["ficar no plano atual custa", `${reais(c.dif12)} a mais`, "nos próximos 12 meses."] : ["você está pagando", `${reais(c.dif12)} a mais`, "por ano no plano de saúde."];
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
  const c = e.conta, sinal = c.dif > 0 ? "-" : "+", lado = (v) => (v > 0 ? "bom" : v < 0 ? "ruim" : "");
  return [
    [c.dif > 0 ? "Economia mensal" : c.dif < 0 ? "A mais por mês" : "Diferença por mês", reais(Math.abs(c.dif)), lado(c.dif)],
    [c.dif12 > 0 ? "Economia anual" : c.dif12 < 0 ? "A mais em um ano" : "Diferença em um ano", reais(Math.abs(c.dif12)), lado(c.dif12)],
    c.dif <= 0 && c.difReajustado > 0 ? ["Economia após o reajuste", reais(c.difReajustado), "bom"]
      : [c.dif >= 0 ? "Redução na mensalidade" : "Aumento na mensalidade", c.dif ? `${sinal}${percentual(c.pct)}` : "0%", lado(c.dif)],
  ];
}

// Os avisos logo abaixo dos dois planos: a economia em dobro e o reajuste que vem.
function recados(e) {
  const c = e.conta, lista = [];
  if (c.dif > 0 && e.situacao.copart === "melhor") {
    const copart = e.novo.copart === "sem" ? "você deixa de pagar coparticipação. Consultas e exames não geram cobrança extra."
      : e.atual.copartPct && e.novo.copartPct ? `a coparticipação cai de ${percentual(e.atual.copartPct)} para ${percentual(e.novo.copartPct)}. A sua parte em cada consulta, exame ou procedimento também diminui.`
        : "a coparticipação passa a ser parcial e vale para menos atendimentos.";
    lista.push(["Economia em dobro:", `além da mensalidade menor, ${copart}`]);
  }
  if (c.reajuste) {
    const dif = c.difReajustado;
    lista.push(["Reajuste do plano atual:", `com ${percentual(c.reajuste)} previstos${c.mes ? ` para ${MESES[c.mes - 1]}` : ""}, ele vai a ${reais(c.reajustado)}. ${dif ? `O plano novo fica ${reais(Math.abs(dif))} por mês mais ${dif > 0 ? "barato" : "caro"}.` : "Os dois planos ficam com o mesmo valor."}`]);
  }
  return lista;
}

// O que a economia quer dizer no dia a dia: até 3 quadros, só com o que dá para afirmar.
function naPratica(e) {
  const c = e.conta, quadros = [], gratis = Math.round(c.dif12 / c.novo);
  if (gratis >= 1) quadros.push([`~${gratis}`, gratis === 1 ? "mensalidade de graça" : "mensalidades de graça", `A economia de um ano cobre cerca de ${gratis} ${gratis === 1 ? "mensalidade" : "mensalidades"} do plano novo.`]);
  if (c.reajuste && c.difReajustado > 0) quadros.push([reais(c.difReajustado), "por mês, após o reajuste", `Com ${textoDoReajuste(c)}, o plano atual vai a ${reais(c.reajustado)}.`]);
  const [a, n] = [e.atual.copartPct, e.novo.copartPct];
  if (a && n && n < a) quadros.push([`-${Math.round((a - n) / a * 100)}%`, "no custo de cada uso", `Coparticipação de ${percentual(a)} para ${percentual(n)}: a cada R$ 100 em procedimentos, você paga ${reais(n).replace(",00", "")}, e não ${reais(a).replace(",00", "")}.`]);
  // A mesma conta de 12 meses do resto do estudo. Valor alto é arredondado para baixo, para caber sem prometer a mais: R$ 11.648,52 vira "R$ 11,6 mil".
  const exato = c.dif12 < 10000;
  if (c.dif > 0 && c.dif12 > 0) quadros.push([exato ? reais(c.dif12) : `R$ ${String(Math.floor(c.dif12 / 100) / 10).replace(".", ",")} mil`, "em 1 ano", `${exato ? "É a diferença" : `${reais(c.dif12)} de diferença`} em 12 meses, ${c.mes ? `já com o ${textoDoReajuste(c)}` : "sem contar reajustes"}.`]);
  return quadros.slice(0, 3);
}

function rodape(e) {
  return [
    `Valores${e.vidas ? ` para ${vidas(e.vidas)}` : ""}, sujeitos a confirmação pela operadora, análise documental e condições contratuais vigentes.`, notaDaConta(e.conta),
    "Aproveitamento de carências sujeito às regras da operadora e da ANS.", `Estudo feito em ${e.data}.`,
  ].join(" ");
}

/* ---------- blocos usados pelos modelos ---------- */
const lista = (itens, icone, classe = "") => `<ul class="itens ${classe}">${itens.map((t) => `<li>${desenho(icone)}<span>${esc(t)}</span></li>`).join("")}</ul>`;
const beneficios = (e) => `<ul class="beneficios">${e.diferenciais.map((t) => `<li>${desenho(iconeDoBeneficio(t), 28)}<span>${esc(t)}</span></li>`).join("")}</ul>`;
const custos = (e) => `<dl class="custos">${e.custos.map((c) => `<div><dt>${esc(c.nome)}</dt><dd>${esc(c.valor)}</dd></div>`).join("")}</dl>`;
const detalheDosCustos = (e) => (e.produto ? `<p class="miudo">${esc(e.produto)}</p>` : "");
const quadros = (e, explicar) => `<div class="quadros">${naPratica(e).map(([v, r, t]) => `<div><b>${esc(v)}</b><strong>${esc(r)}</strong>${explicar ? `<p>${esc(t)}</p>` : ""}</div>`).join("")}</div>`;
const consultor = (c) => `<p class="consultor"><b>${esc(c.nome || "Seu consultor")}</b>${[c.empresa, c.fone].filter(Boolean).map((t) => `<span>${esc(t)}</span>`).join("")}</p>`;
// Benefício com preço, prazo ou opcional não é "sem custo adicional".
const tituloDosBeneficios = (e) => (e.diferenciais.some((t) => /R\$|\d\s*mes|opcional|adicional|depois|até \d/i.test(t)) ? "Benefícios do plano novo" : "Benefícios inclusos sem custo adicional");
const passos = (e) => `<ol class="passos">${[
  ["Você aprova a proposta", "Uma conversa rápida para tirar todas as dúvidas."],
  ["Nós cuidamos da papelada", "Documentação, análise de carências e envio à operadora."],
  [e.conta.dif > 0 ? "Você começa a economizar" : "Você começa a usar o plano novo", "Sem ficar descoberto: o plano atual só é cancelado com o novo ativo."],
].map(([t, d], i) => `<li><i>${i + 1}</i><div><b>${t}</b><p>${d}</p></div></li>`).join("")}</ol>`;
const textoDasCarencias = (e) => (e.carencia.titulo === "Sem novas carências" ? e.carencia.detalhe || "Nenhum prazo novo para começar a usar o plano." : [e.carencia.frase, e.carencia.detalhe].filter(Boolean).join("\n"));
const chamada = (e) => (e.conta.dif > 0 ? `Cada mês que passa são ${reais(e.conta.dif)} que ficam com a operadora.` : "Vamos conversar sobre a troca?");

// O preço de hoje e o do plano novo. Só há preço riscado quando o novo é mais barato.
function precos(e) {
  const c = e.conta, m = e.manchete, economia = c.dif > 0;
  const detalhe = (p) => ["por mês", vidas(e.vidas), p.copart === "sem" ? "sem copart" : p.copartPct ? `copart ${percentual(p.copartPct)}` : p.copart === "parcial" ? "copart parcial" : p.copart ? "com copart" : ""].filter(Boolean).join(" · ");
  const saldo = c.dif > 0 ? ["Dinheiro que volta para o seu bolso", [[c.dif, "/mês"], c.dif12 > 0 && [c.dif12, c.mes ? " em 12 meses" : "/ano"]]]
    : m.tipo === "economia" ? ["Sua economia depois do reajuste", [[c.difReajustado, "/mês"], c.dif12 > 0 && [c.dif12, " em 12 meses"]]]
      : m.tipo === "acrescimo" ? ["Quanto você paga a mais", [[-c.dif, "/mês"], c.dif12 < 0 && [-c.dif12, c.mes ? " em 12 meses" : "/ano"]]] : null;
  return `<div class="precos">
    <div class="hoje">${logo(e.atual)}<p class="rot">Você paga hoje (${esc(e.atual.operadora)})</p><p class="valor${economia ? " riscado" : ""}">${reais(c.atual)}</p><p class="det">${esc(detalhe(e.atual))}</p>${c.reajuste ? `<p class="det">${reais(c.reajustado)} com ${esc(textoDoReajuste(c))}</p>` : ""}</div>
    <div class="novo">${logo(e.novo)}<p class="rot">${economia ? "Pode pagar" : "Plano novo"} (${esc(e.novo.operadora)})</p><p class="valor">${reais(c.novo)}</p><p class="det">${esc(detalhe(e.novo))}</p></div>
    ${saldo ? `<div class="saldo ${m.tipo}"><p>${saldo[0]}</p><div>${saldo[1].filter(Boolean).map(([v, s]) => `<span><b>${reais(v)}</b>${s}</span>`).join("")}</div></div>` : ""}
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
.custos{display:grid;grid-template-columns:repeat(4,minmax(0,1fr))}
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
.fim{background:var(--verde);color:#fff}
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
// A mensalidade dos dois planos nos próximos 12 meses. O espaço pintado entre as linhas é a diferença. O eixo começa
// no zero, para a diferença não parecer maior do que é.
function graficoDos12Meses(c) {
  const L = 700, A = 220, esq = 2, dir = 112, topo = 14, pe = 32, passo = (L - esq - dir) / 12, n1 = (v) => Math.round(v * 10) / 10;
  const teto = Math.max(...c.meses.flatMap((m) => [m.atual, m.novo])) * 1.06;
  const x = (i) => n1(esq + i * passo), y = (v) => n1(topo + (A - topo - pe) * (1 - v / teto));
  const degraus = (campo) => c.meses.map((m, i) => `${i ? "L" : "M"}${x(i)} ${y(m[campo])}L${x(i + 1)} ${y(m[campo])}`).join("");
  const espaco = c.meses.map((m, i) => (m.atual === m.novo ? "" : `<rect x="${x(i)}" y="${Math.min(y(m.atual), y(m.novo))}" width="${n1(passo)}" height="${n1(Math.abs(y(m.atual) - y(m.novo)))}" fill="${m.atual > m.novo ? "var(--verde)" : "var(--apoio)"}" fill-opacity=".13"/>`)).join("");
  const fim = c.meses.at(-1);
  // Os valores no fim de cada linha, com pelo menos 20 px entre eles.
  let ya = y(fim.atual) + 5, yn = y(fim.novo) + 5;
  if (Math.abs(ya - yn) < 20) { const meio = (ya + yn) / 2, sobe = fim.atual >= fim.novo ? -10 : 10; ya = meio + sobe; yn = meio - sobe; }
  const meses = c.meses.map((m, i) => `<text x="${n1(x(i) + passo / 2)}" y="${A - 8}" text-anchor="middle">${MESES[m.mes].slice(0, 3)}${i === 0 || m.mes === 0 ? `/${String(m.ano).slice(2)}` : ""}</text>`).join("");
  return `<svg class="grafico" width="${L}" height="${A}" viewBox="0 0 ${L} ${A}" role="img" aria-label="Mensalidade dos dois planos nos próximos 12 meses">
    ${espaco}<path d="M${esq} ${y(0)}H${x(12)}" stroke="var(--risco)" stroke-width="1"/>
    <path d="${degraus("atual")}" fill="none" stroke="#7c879b" stroke-width="2.5" stroke-linejoin="round"/>
    <path d="${degraus("novo")}" fill="none" stroke="var(--verde)" stroke-width="2.5" stroke-linejoin="round"/>
    <g class="eixo">${meses}</g>
    <g class="ponta"><text x="${x(12) + 10}" y="${ya}">${reais(fim.atual)}</text><text x="${x(12) + 10}" y="${yn}">${reais(fim.novo)}</text></g>
  </svg>`;
}

function comparativo(e, corretor) {
  const c = e.conta, h = e.hospitais;
  const parte = (titulo, corpo, quebra = "") => `<section${quebra}><h2>${esc(titulo)}</h2>${corpo}</section>`, secao = (titulo, corpo) => parte(titulo, corpo, ' data-quebra="bloco"');
  const carencias = parte(e.carencia.titulo, `<div class="quadro"><p class="texto">${esc(textoDasCarencias(e))}</p></div>`);
  // O que melhora sai em verde no plano novo e em vermelho no atual, e o contrário quando piora.
  const cartao = (lado, titulo) => {
    const cor = (s) => (s !== "melhor" && s !== "pior" ? "" : (s === "melhor") === (lado === "novo") ? "bom" : "ruim");
    return `<div class="cartao ${lado}">${lado === "novo" && e.manchete.tipo === "economia" ? '<span class="selo">Recomendado</span>' : ""}
      <div class="topo"><h3>${titulo}</h3>${marca(e[lado])}</div>
      <div class="preco"><p>Mensalidade</p><b class="num">${reais(c[lado])}</b></div>
      ${e.linhas.map((l) => `<div class="linha"><span>${esc(l.rotulo)}</span><b class="${cor(l.situacao)}">${esc(l[lado])}</b></div>`).join("")}</div>`;
  };
  const grupo = (titulo, nomes, icone) => (nomes.length ? `<div><h3>${desenho(icone, 19)}${titulo}</h3><ul>${nomes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul></div>` : "");
  const avisos = recados(e);
  return pagina(`body,.page{background:#f4f6fa}
.page{--marinho:#0f2747}
.capa{padding:54px 56px 96px}
.olho-da-capa{font-size:16px;font-weight:800;letter-spacing:.09em;text-transform:uppercase;color:#8fb4f0}
.capa h1{margin-top:14px;font-size:50px}
.capa .sub{max-width:690px;margin-top:16px;font-size:20px;line-height:1.4}
.numeros{display:grid;grid-template-columns:repeat(3,auto);justify-content:space-between;margin:-56px 56px 0;padding:26px 30px;border:1px solid var(--risco);border-radius:18px;background:#fff}
.numeros div+div{padding-left:24px;border-left:1px solid var(--risco)}
.numeros p{font-size:16.5px;font-weight:600;color:var(--apoio)}
.numeros b{display:block;margin-top:4px;font-size:34px;font-weight:700;letter-spacing:-.025em;line-height:1.15;white-space:nowrap}
section{padding:34px 56px 0}
.par{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:24px;padding:0 56px}
.par section{display:flex;flex-direction:column;padding-inline:0}
.par .quadro{flex:1}
h2{margin-bottom:14px;font-size:28px;font-weight:700;letter-spacing:-.015em}
.lado{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:repeat(${e.linhas.length + 2},auto);gap:0 24px}
.cartao{position:relative;display:grid;grid-row:1/-1;grid-template-rows:subgrid;padding:24px 28px 18px;border:2px solid var(--risco);border-radius:18px;background:#fff}
.cartao.novo{border-color:var(--verde)}
.selo{position:absolute;top:-17px;right:24px;padding:6px 14px;border-radius:99px;background:var(--verde);color:#fff;font-size:14px;font-weight:800;letter-spacing:.06em;text-transform:uppercase}
.topo{display:flex;align-items:center;justify-content:space-between;gap:16px;min-height:46px}
.topo h3{flex:none;font-size:15.5px;font-weight:800;letter-spacing:.09em;text-transform:uppercase;color:var(--apoio)}
.novo .topo h3{color:var(--verde)}
.topo .logo-plano{height:40px;max-width:132px}
.marca-nome{font-size:21px;font-weight:800;line-height:1.15;text-align:right}
.preco{padding:16px 0 18px}
.preco p{font-size:16.5px;color:var(--apoio)}
.preco b{font-size:42px;font-weight:700;letter-spacing:-.03em;line-height:1.15;white-space:nowrap}
.linha{display:flex;align-items:baseline;justify-content:space-between;gap:14px;padding:11px 0;border-top:1px solid #edf0f5;font-size:17.5px;line-height:1.35}
.linha span{flex:none;color:var(--apoio)}
.linha b{min-width:0;font-weight:700;text-align:right}
.recado{margin-top:20px;padding:18px 24px;border-radius:14px;background:#e5eefb;font-size:18px;line-height:1.42;color:#1c3557}
.recado p+p{margin-top:8px}
.quadro{padding:22px 26px;border:1px solid var(--risco);border-radius:14px;background:#fff}
.legenda{display:flex;flex-wrap:wrap;gap:6px 26px;font-size:16.5px}
.legenda span{display:flex;align-items:center;gap:8px}
.legenda i{flex:none;width:20px;height:4px;border-radius:2px}
.grafico{display:block;max-width:100%;height:auto;margin-top:8px}
.eixo text{font-size:13.5px;fill:var(--apoio)}
.ponta text{font-size:15.5px;font-weight:700;fill:var(--tinta)}
.rede{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:26px}
.rede h3{display:flex;align-items:center;gap:8px;margin-bottom:6px;font-size:17.5px;font-weight:800}
.rede .d-check{color:var(--verde)}.rede .d-igual{color:var(--apoio)}.rede .d-alerta{color:var(--alerta)}
.rede li{padding:7px 0;border-top:1px solid #edf0f5;font-size:17.5px;line-height:1.35}
.itens{display:flex;flex-direction:column;gap:11px}
.itens li{gap:11px;font-size:18px;font-weight:600;line-height:1.38}
.itens svg{margin-top:2px}
.olho{border-color:#e0a65a;background:var(--alerta-claro)}
.texto{font-size:18px;line-height:1.48}
.beneficios{gap:16px 18px}
.beneficios li{gap:16px;min-height:74px;padding:16px 24px;border:1px solid var(--risco);border-radius:14px;background:#fff;font-size:18px;line-height:1.32}
.beneficios svg{color:var(--verde)}
.custos{gap:12px}
.custos div{padding:14px 15px;border:1px solid var(--risco);border-radius:12px;background:#fff}
.custos dt{font-size:14.5px}
.custos dd{margin-top:2px;font-size:19px;line-height:1.25}
.miudo{margin-top:11px;font-size:15.5px;line-height:1.4}
.fim{display:flex;align-items:center;justify-content:space-between;gap:32px;margin:40px 56px 0;padding:28px 34px;border-radius:18px;background:var(--marinho);color:#fff}
.fim h2{margin:0 0 6px;font-size:25px}
.fim p{font-size:17px;line-height:1.42;color:#c6d0e2}
.fim .consultor{flex:none;max-width:260px;text-align:right}
.fim .consultor b{font-size:20px;color:#fff}
.rodape{margin-top:auto;padding:22px 56px 34px;font-size:14px;line-height:1.5}`, `
  <header class="capa"><p class="olho-da-capa">${["Estudo comparativo", "Plano de saúde", vidas(e.vidas)].filter(Boolean).join(" · ")}</p><h1>${esc(tituloDoComparativo(e))}</h1><p class="sub">${esc(resumoDoComparativo(e))}</p></header>
  <div class="numeros">${numeros(e).map(([r, v, cor]) => `<div><p>${r}</p><b class="num ${cor}">${v}</b></div>`).join("")}</div>
  <section data-quebra="bloco"><h2>Comparativo lado a lado</h2><div class="lado">${cartao("atual", "Plano atual")}${cartao("novo", "Proposta")}</div>
    ${avisos.length ? `<div class="recado">${avisos.map(([t, x]) => `<p><b>${esc(t)}</b> ${esc(x)}</p>`).join("")}</div>` : ""}</section>
  ${c.mes && c.reajustado !== c.atual ? secao("Quanto você paga nos próximos 12 meses", `<div class="quadro"><div class="legenda"><span><i style="background:#7c879b"></i>${esc(e.atual.nome)}</span><span><i style="background:var(--verde)"></i>${esc(e.novo.nome)}</span></div>${graficoDos12Meses(c)}</div>`) : ""}
  ${h.lista.length ? secao("Hospitais que você usa", `<div class="quadro rede">${grupo("Continuam", h.mantem, "igual")}${grupo("Você passa a ter", h.ganha, "check")}${grupo("Você deixa de ter", h.perde, "alerta")}</div>`) : ""}
  ${e.perdas.length ? `<div class="par" data-quebra="bloco">${parte("Para ficar de olho", `<div class="quadro olho">${lista(e.perdas, "alerta")}</div>`)}${carencias}</div>` : `<div data-quebra="bloco">${carencias}</div>`}
  ${e.diferenciais.length ? secao(tituloDosBeneficios(e), beneficios(e)) : ""}
  ${e.custos.length ? secao(`Valores de coparticipação ${e.novo.operadora}`, `${custos(e)}${detalheDosCustos(e)}`) : e.produto ? secao("Detalhes do plano novo", `<p class="texto">${esc(e.produto)}</p>`) : ""}
  ${e.observacao ? secao("Observação", `<div class="quadro"><p class="texto">${esc(e.observacao)}</p></div>`) : ""}
  <div class="fim" data-quebra="bloco"><div><h2>Vamos fazer a migração?</h2><p>Cuidamos de toda a documentação e da transição para você. ${esc(AVISO_DO_CANCELAMENTO)}</p></div>${consultor(corretor)}</div>
  <footer class="rodape" data-quebra>${esc(rodape(e))}</footer>`);
}

/* ---------- modelos 2 e 3: horizontal e impacto ---------- */
// Os assuntos dos dois, na ordem de leitura. peso: a altura aproximada, para dividir em colunas no horizontal.
function assuntos(e, em) {
  const { igual, melhora: ganha } = e, semPerda = !e.perdas.length && ganha.length > 0;
  const caixa = (classe, titulo, itens, icone) => (itens.length ? `<div class="caixa ${classe}"><h3>${titulo}</h3>${lista(itens, icone)}</div>` : "");
  const altura = (itens, linha, porLinha = 44) => itens.reduce((s, t) => s + linha * Math.ceil(t.length / porLinha), 0);
  const pratica = naPratica(e);
  return [
    pratica.length && [e.manchete.tipo !== "economia" ? "O que muda na prática" : em === "horizontal" ? "A economia na prática" : "O que essa economia significa na prática", quadros(e, em === "impacto"), 130],
    [semPerda ? "Você não perde nada. Só ganha." : "O que muda com a troca", `<div class="caixas">${caixa(igual.length ? "ganha" : "ganha larga", "O que você ganha", ganha, "check")}${caixa(ganha.length ? "" : "larga", "O que continua igual", igual, "igual")}${caixa("olho", "Para ficar de olho", e.perdas, "alerta")}</div>`,
      70 + altura([...ganha, ...igual, ...e.perdas], 27) + 55 * [ganha, igual, e.perdas].filter((x) => x.length).length],
    e.diferenciais.length && [tituloDosBeneficios(e) === "Benefícios do plano novo" ? tituloDosBeneficios(e) : em === "horizontal" ? "Benefícios sem custo adicional" : "Benefícios que vêm junto, sem pagar nada a mais", beneficios(e), 60 + 76 * Math.ceil(e.diferenciais.length / 2)],
    (e.custos.length || e.produto) && [e.custos.length ? (em === "horizontal" ? "Quanto custa usar o plano" : "Transparência: quanto custa usar o plano") : "Detalhes do plano novo", `${e.custos.length ? custos(e) : ""}${detalheDosCustos(e)}`, 70 + 62 * Math.ceil(e.custos.length / 4)],
    [e.carencia.titulo, `<p class="texto">${esc(textoDasCarencias(e))}</p>`, 60 + 24 * Math.ceil(textoDasCarencias(e).length / 52)],
    e.observacao && ["Observação", `<p class="texto">${esc(e.observacao)}</p>`, 60 + 24 * Math.ceil(e.observacao.length / 52)],
    [em === "horizontal" ? "Trocar é simples" : "Trocar é simples. A gente cuida de tudo.", passos(e), 215],
  ].filter(Boolean).map(([titulo, corpo, peso]) => ({ html: `<section data-quebra="bloco"><h2>${esc(titulo)}</h2>${corpo}</section>`, peso }));
}
const pilula = (e) => `<span class="pilula">${esc([e.cliente ? `Estudo exclusivo para ${e.cliente}` : "Estudo de troca de plano de saúde", vidas(e.vidas)].filter(Boolean).join(" · "))}</span>`;
const fim = (e, corretor) => `<div class="fim" data-quebra="bloco"><p class="chamada">${esc(chamada(e))}</p>${consultor(corretor)}</div>`;

// Divide os assuntos em 3 colunas, sem mudar a ordem, para a mais alta ficar o mais baixa possível.
function emColunas(blocos, pesoDoFim) {
  const soma = (l) => l.reduce((s, b) => s + b.peso, 0);
  let melhor = null;
  for (let i = 1; i < blocos.length; i++) {
    for (let j = i; j <= blocos.length; j++) {
      const colunas = [blocos.slice(0, i), blocos.slice(i, j), blocos.slice(j)], alto = Math.max(soma(colunas[0]), soma(colunas[1]), soma(colunas[2]) + pesoDoFim);
      if (colunas[1].length && (!melhor || alto < melhor.alto)) melhor = { alto, colunas };
    }
  }
  return melhor.colunas;
}

function horizontal(e, corretor) {
  const colunas = emColunas(assuntos(e, "horizontal"), 190);
  return pagina(`${PECAS_DO_IMPACTO}
body,.page{background:#fff}
.capa{display:grid;grid-template-columns:minmax(0,1fr) 645px;align-items:center;gap:48px;padding:44px 48px 46px}
.pilula{padding:8px 15px;font-size:13.5px}
.capa h1{margin-top:20px;font-size:45px}
.capa h1 em{display:block}
.capa .sub{margin-top:16px;font-size:18.5px;line-height:1.35}
.precos{gap:22px 28px;padding:26px 28px;border-radius:22px}
.precos .logo-plano{height:38px;max-width:150px}
.precos .rot{font-size:15px}
.precos .valor{font-size:38px}
.precos .novo .valor{font-size:48px}
.precos .det{font-size:13.5px;line-height:1.45}
.precos .saldo{padding:16px 20px 18px;border-radius:14px}
.saldo p{font-size:15px}
.saldo b{font-size:32px}
.saldo span{font-size:15px}
.corpo{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));flex:1;gap:40px;padding:36px 48px 22px}
.coluna{display:flex;flex-direction:column;gap:28px}
h2{margin-bottom:14px;font-size:25px;font-weight:700;letter-spacing:-.015em}
.quadros{gap:10px}
.quadros>div{padding:15px 12px;border-radius:12px}
.quadros b{font-size:19px}
.quadros strong{margin-top:3px;font-size:13px;line-height:1.3}
.caixas{display:flex;flex-direction:column;gap:12px}
.caixa{padding:16px 20px;border-radius:14px}
.caixa h3{margin-bottom:9px;font-size:12.5px;font-weight:800}
.itens{display:flex;flex-direction:column;gap:8px}
.itens li{gap:11px;font-size:15.5px;line-height:1.35}
.itens svg{width:18px;height:18px;margin-top:1px}
.beneficios{gap:10px}
.beneficios li{gap:13px;min-height:56px;padding:11px 15px;border-radius:12px;font-size:14.5px;line-height:1.28}
.beneficios svg{width:23px;height:23px}
.custos{gap:9px}
.custos div{padding:9px 8px;border-radius:9px}
.custos dt{font-size:12px;letter-spacing:-.01em;line-height:1.3}
.custos dd{margin-top:1px;font-size:15px;line-height:1.25}
.miudo{margin-top:9px;font-size:13px;line-height:1.4}
.texto{font-size:15.5px;line-height:1.48}
.passos{display:flex;flex-direction:column;gap:14px}
.passos li{display:flex;gap:14px}
.passos i{width:34px;height:34px;font-size:16px}
.passos b{font-size:16px}
.passos p{margin-top:1px;font-size:13.5px;line-height:1.35}
.fim{display:flex;flex:1;flex-direction:column;justify-content:center;gap:16px;padding:26px 30px;border-radius:18px}
.chamada{font-size:29px}
.consultor{font-size:14.5px;line-height:1.4}
.consultor b{font-size:17px}
.rodape{padding:0 48px 26px;font-size:12px;line-height:1.45}`, `
  <header class="capa"><div>${pilula(e)}<h1>${tituloDoImpacto(e)}</h1><p class="sub">${esc(resumoDoImpacto(e))}</p></div>${precos(e)}</header>
  <div class="corpo">${colunas.map((c, i) => `<div class="coluna">${c.map((b) => b.html).join("")}${i === 2 ? fim(e, corretor) : ""}</div>`).join("")}</div>
  <footer class="rodape">${esc(rodape(e))}</footer>`.replaceAll(/ data-quebra(="bloco")?/g, ""));
}

function impacto(e, corretor) {
  return pagina(`${PECAS_DO_IMPACTO}
body,.page{background:#fff}
.capa{padding:44px 40px 104px}
.pilula{padding:8px 15px;font-size:15px}
.capa h1{margin-top:20px;font-size:45px}
.capa h1 em{display:block}
.capa .sub{margin-top:14px;font-size:19.5px;line-height:1.38}
.precos{gap:22px 20px;margin:-74px 32px 0;padding:26px 26px 26px;border-radius:22px}
.precos .logo-plano{height:40px;max-width:150px}
.precos .rot{font-size:16.5px}
.precos .valor{font-size:36px}
.precos .novo .valor{font-size:46px}
.precos .det{font-size:15.5px;line-height:1.45}
.precos .saldo{padding:17px 22px 19px;border-radius:15px}
.saldo p{font-size:17px}
.saldo b{font-size:34px}
.saldo span{font-size:17px}
section{padding:36px 32px 0}
h2{margin-bottom:15px;font-size:27px;font-weight:700;letter-spacing:-.015em}
.quadros{gap:12px}
.quadros>div{padding:20px 17px;border-radius:14px}
.quadros b{font-size:29px}
.quadros strong{margin-top:4px;font-size:16px;line-height:1.3}
.quadros p{margin-top:6px;font-size:14.5px;line-height:1.4}
.caixas{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
.caixa{padding:20px 22px;border-radius:16px}
.caixa.olho,.caixa.larga{grid-column:1/-1}
.caixa h3{margin-bottom:12px;font-size:14.5px;font-weight:800}
.itens{display:flex;flex-direction:column;gap:11px}
.itens li{gap:11px;font-size:17px;line-height:1.36}
.itens svg{margin-top:1px}
.beneficios{gap:12px}
.beneficios li{gap:15px;min-height:68px;padding:13px 19px;border-radius:14px;font-size:16.5px;line-height:1.3}
.custos{gap:10px}
.custos div{padding:12px 13px;border-radius:11px}
.custos dt{font-size:14px;line-height:1.3}
.custos dd{margin-top:2px;font-size:17px;line-height:1.25}
.miudo{margin-top:11px;font-size:15px;line-height:1.4}
.texto{font-size:17.5px;line-height:1.48}
.passos{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:18px}
.passos i{width:40px;height:40px;margin-bottom:10px;font-size:18px}
.passos b{font-size:17px;line-height:1.25}
.passos p{margin-top:4px;font-size:15px;line-height:1.4}
.fim{margin:38px 32px 0;padding:30px 34px;border-radius:18px}
.chamada{font-size:30px}
.consultor{margin-top:16px;padding-top:15px;border-top:1px solid rgba(255,255,255,.3);font-size:17px;line-height:1.4}
.consultor b{font-size:20px}
.rodape{margin-top:auto;padding:22px 34px 32px;font-size:13px;line-height:1.5}`, `
  <header class="capa">${pilula(e)}<h1>${tituloDoImpacto(e)}</h1><p class="sub">${esc(resumoDoImpacto(e))}</p></header>
  ${precos(e)}
  ${assuntos(e, "impacto").map((b) => b.html).join("")}
  ${fim(e, corretor)}
  <footer class="rodape" data-quebra>${esc(rodape(e))}</footer>`);
}

const MODELOS = { comparativo, horizontal, impacto };

export function renderizarEstudo(dados, { modelo = "comparativo", corretor = {}, hoje = new Date() } = {}) {
  return MODELOS[modelo](montarEstudo(dados, hoje), corretor);
}
