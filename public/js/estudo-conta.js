// Estudo de Troca de Plano: as contas e os textos (funções puras). A tela usa para a mensagem do WhatsApp e o servidor,
// para as imagens: os números são sempre os mesmos nos dois.
import { brl, percentual, r2 } from "./calculo.js";
import { normalizar } from "./rede-nomes.js";

export const MODELOS_DO_ESTUDO = [
  { id: "comparativo", nome: "Comparativo", dica: "Em pé: os dois planos lado a lado, item por item" },
  { id: "horizontal", nome: "Horizontal", dica: "Deitado: tudo em uma tela, para computador e apresentação" },
  { id: "impacto", nome: "Impacto", dica: "Em pé: a diferença de preço em destaque, para o celular" },
];
export const MAX_HOSPITAIS = 10, MAX_BENEFICIOS = 8, MAX_CUSTOS = 8;

// Em ordem, do melhor para o cliente ao pior: a posição diz se a troca melhora ou piora.
export const ACOMODACOES = [["apartamento", "Apartamento"], ["enfermaria", "Enfermaria"]];
export const COPARTICIPACOES = [["sem", "Não tem"], ["parcial", "Parcial"], ["total", "Tem"]];
export const ABRANGENCIAS = [["nacional", "Nacional"], ["estadual", "Estadual"], ["regional", "Regional"], ["municipal", "Municipal"]];
export const CARENCIAS_DO_NOVO = [
  ["sem", "Sem novas carências"],
  ["portabilidade", "Portabilidade de carências"],
  ["reduzida", "Carências reduzidas"],
  ["contratual", "Carências do contrato"],
];
export const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

const nomeNa = (lista, valor) => lista.find(([v]) => v === valor)?.[1] ?? "";
export const reais = (v) => `R$ ${brl(v)}`;
export const juntar = (nomes) => (nomes.length > 1 ? `${nomes.slice(0, -1).join(", ")} e ${nomes.at(-1)}` : nomes[0] ?? "");
export const nomeCompleto = (p) => [p.operadora, p.plano].filter(Boolean).join(" ");

// Quem informa só a porcentagem tem coparticipação; quem não tem coparticipação não tem porcentagem.
function comCopart(p) {
  const copart = p.copart || (p.copartPct ? "total" : "");
  return { ...p, copart, copartPct: copart && copart !== "sem" ? p.copartPct || 0 : 0 };
}
export function textoDaCopart(p) {
  const nome = nomeNa(COPARTICIPACOES, p.copart);
  return !p.copartPct ? nome : p.copart === "parcial" ? `${nome}, ${percentual(p.copartPct)}` : percentual(p.copartPct);
}

// "melhor", "igual" ou "pior" para o cliente; vazio quando falta um dos lados.
function comparar(lista, atual, novo) {
  const [a, n] = [atual, novo].map((v) => lista.findIndex(([x]) => x === v));
  if (a < 0 || n < 0) return "";
  return n === a ? "igual" : n < a ? "melhor" : "pior";
}
// Com o mesmo tipo de coparticipação nos dois, quem decide é a porcentagem.
function compararCopart(atual, novo) {
  const tipo = comparar(COPARTICIPACOES, atual.copart, novo.copart);
  if (tipo !== "igual" || !atual.copartPct || !novo.copartPct || atual.copartPct === novo.copartPct) return tipo;
  return novo.copartPct < atual.copartPct ? "melhor" : "pior";
}

// Os 12 meses a partir do mês que vem, com o reajuste do plano atual entrando no mês informado. Sem o mês, o reajuste
// não entra nesta conta: somar um aumento sem saber quando ele chega deixaria a economia maior do que é.
function dozeMeses(atual, reajustado, novo, mesReajuste, hoje) {
  let subiu = false;
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(hoje.getFullYear(), hoje.getMonth() + 1 + i, 1);
    subiu ||= mesReajuste === d.getMonth() + 1;
    return { mes: d.getMonth(), ano: d.getFullYear(), atual: subiu ? reajustado : atual, novo };
  });
}

function fazerConta({ atual, novo }, hoje) {
  const reajuste = atual.reajuste || 0, mes = reajuste ? atual.mesReajuste || 0 : 0;
  const reajustado = r2(atual.valor * (1 + reajuste / 100));
  const meses = dozeMeses(atual.valor, reajustado, novo.valor, mes, hoje);
  const total = { atual: r2(meses.reduce((s, m) => s + m.atual, 0)), novo: r2(meses.reduce((s, m) => s + m.novo, 0) + (novo.taxa || 0)) };
  return {
    atual: atual.valor, novo: novo.valor, taxa: novo.taxa || 0,
    dif: r2(atual.valor - novo.valor), pct: Math.round(Math.abs(atual.valor - novo.valor) / atual.valor * 1000) / 10,
    reajuste, mes, reajustado, difReajustado: r2(reajustado - novo.valor),
    meses, total, dif12: r2(total.atual - total.novo),
  };
}

export const textoDoReajuste = (c) => `reajuste previsto de ${percentual(c.reajuste)}${c.mes ? ` em ${MESES[c.mes - 1]}` : ""}`;

// A frase principal. Só fala em economia quando ela existe: plano mais caro aparece como mais caro.
function fazerManchete(c) {
  const de = `A mensalidade ${c.dif > 0 ? "cai" : "sobe"} de ${reais(c.atual)} para ${reais(c.novo)}`;
  if (c.dif > 0) return { tipo: "economia", antes: "Você economiza", valor: c.dif, depois: "por mês", frase: `${de}.` };
  if (c.difReajustado > 0) {
    const hoje = c.dif ? `Hoje o plano novo custa ${reais(-c.dif)} a mais` : "Hoje os dois planos custam o mesmo";
    return { tipo: "economia", antes: "Você passa a economizar", valor: c.difReajustado, depois: "por mês, depois do reajuste", frase: `${hoje}. Com o ${textoDoReajuste(c)}, o atual vai a ${reais(c.reajustado)}.` };
  }
  if (!c.dif) return { tipo: "igual", antes: "A mensalidade continua em", valor: c.novo, depois: "por mês", frase: "O valor não muda com a troca." };
  return { tipo: "acrescimo", antes: "O plano novo custa", valor: -c.dif, depois: "a mais por mês", frase: `${de}.` };
}

export function fraseDos12Meses(c) {
  const base = !c.dif12 ? "O gasto em 12 meses é o mesmo" : `${reais(Math.abs(c.dif12))} ${c.dif12 > 0 ? "a menos" : "a mais"} em 12 meses`;
  return c.mes ? `${base}, já com o ${textoDoReajuste(c)}` : base;
}

// Como a conta de 12 meses foi feita, para o cliente poder conferir.
export function notaDaConta(c) {
  const partes = [
    c.reajuste && c.mes ? `plano atual com ${textoDoReajuste(c)}` : c.reajuste ? "plano atual sem o reajuste, porque o mês dele não foi informado" : "plano atual sem reajuste",
    "plano novo sem reajuste no período",
    c.taxa ? `com a taxa de adesão de ${reais(c.taxa)}` : "",
  ].filter(Boolean);
  return `Conta de 12 meses: ${partes.join("; ")}.`;
}

// Os dois planos, item por item. Item sem nenhum dos lados não aparece; faltando um, isso fica dito.
function fazerLinhas({ atual, novo, vidas }, c, situacao) {
  const linhas = [{ rotulo: "Operadora", atual: atual.operadora, novo: novo.operadora, situacao: "" }];
  const incluir = (rotulo, a, n, s = "") => { if (a || n) linhas.push({ rotulo, atual: a || "Não informado", novo: n || "A confirmar", situacao: s }); };
  incluir("Plano", atual.plano, novo.plano);
  incluir("Acomodação", nomeNa(ACOMODACOES, atual.acomodacao), nomeNa(ACOMODACOES, novo.acomodacao), situacao.acomodacao);
  incluir("Coparticipação", textoDaCopart(atual), textoDaCopart(novo), situacao.copart);
  incluir("Abrangência", nomeNa(ABRANGENCIAS, atual.abrangencia), nomeNa(ABRANGENCIAS, novo.abrangencia), situacao.abrangencia);
  if (vidas) incluir("Vidas", String(vidas), String(vidas));
  const lado = (dif) => (dif > 0 ? "melhor" : dif < 0 ? "pior" : "igual");
  if (c.reajuste) incluir(`Com reajuste de ${percentual(c.reajuste)}`, reais(c.reajustado), reais(c.novo), lado(c.difReajustado));
  incluir("Total em 12 meses", reais(c.total.atual), reais(c.total.novo), lado(c.dif12));
  return linhas;
}

const FRASES_DA_CARENCIA = {
  sem: "Sem novas carências no plano novo.",
  portabilidade: "Portabilidade de carências, sujeita à análise da nova operadora.",
  reduzida: "O plano novo entra com carências reduzidas.",
  contratual: "O plano novo tem as carências do contrato: alguns atendimentos só valem depois do prazo.",
  "": "Confirme as carências do plano novo com o seu consultor antes de trocar.",
};

// O que melhora, o que continua igual e o que pede atenção. O que piora sempre aparece.
// perdas: o que piora, sem as carências, que têm o quadro delas nas imagens.
function fazerPontos({ atual, novo }, c, hospitais, situacao) {
  const melhora = [], igual = [], perdas = [];
  if (c.dif > 0) melhora.push(`Mensalidade ${reais(c.dif)} menor`);
  else if (c.dif < 0) perdas.push(`Mensalidade ${reais(-c.dif)} maior que a de hoje`);
  else igual.push("Mesma mensalidade");

  const { acomodacao, copart, abrangencia: area } = situacao;
  if (acomodacao === "melhor") melhora.push("Internação em apartamento (quarto individual), no lugar de enfermaria");
  if (acomodacao === "pior") perdas.push("Internação em enfermaria (quarto compartilhado), no lugar de apartamento");
  if (acomodacao === "igual") igual.push(`Mesma acomodação: ${nomeNa(ACOMODACOES, novo.acomodacao).toLowerCase()}`);

  const nova = `coparticipação${novo.copart === "parcial" ? " parcial" : ""}${novo.copartPct ? ` de ${percentual(novo.copartPct)}` : ""}`;
  const era = `Coparticipação de ${percentual(novo.copartPct)} (era ${percentual(atual.copartPct)})`;
  if (copart === "melhor") melhora.push(novo.copart === "sem" ? "Deixa de pagar coparticipação" : novo.copart === atual.copart ? era : "Coparticipação menor: passa a ser parcial");
  if (copart === "pior") perdas.push(atual.copart === "sem" ? `Passa a ter ${nova}: além da mensalidade, paga uma parte quando usar` : novo.copart === atual.copart ? era : "A coparticipação deixa de ser parcial e vale para mais atendimentos");
  if (copart === "igual") igual.push(novo.copart === "sem" ? "Continua sem coparticipação" : atual.copartPct === novo.copartPct ? `Continua com ${nova}` : "Continua com coparticipação");
  // Só um lado informado: o que pesa no bolso do cliente não fica de fora.
  if (!copart && novo.copart && novo.copart !== "sem") perdas.push(`O plano novo tem ${nova}: além da mensalidade, paga uma parte quando usar`);

  const nomeDaArea = (v) => nomeNa(ABRANGENCIAS, v).toLowerCase();
  if (area === "melhor") melhora.push(`Atendimento ${nomeDaArea(novo.abrangencia)}, no lugar de ${nomeDaArea(atual.abrangencia)}`);
  if (area === "pior") perdas.push(`Atendimento ${nomeDaArea(novo.abrangencia)}, no lugar de ${nomeDaArea(atual.abrangencia)}`);
  if (area === "igual") igual.push(`Mesma abrangência: ${nomeDaArea(novo.abrangencia)}`);

  if (hospitais.ganha.length) melhora.push(`Passa a ter ${juntar(hospitais.ganha)}`);
  if (hospitais.mantem.length) igual.push(`Continua com ${juntar(hospitais.mantem)}`);
  if (hospitais.perde.length) perdas.push(`Deixa de ter ${juntar(hospitais.perde)}`);

  const carencia = FRASES_DA_CARENCIA[novo.carencia || ""].replace(/\.$/, "");
  if (novo.carencia === "sem") melhora.push(carencia);
  return { melhora, igual, perdas, atencao: novo.carencia === "sem" ? perdas : [...perdas, carencia] };
}

// "Consulta: R$ 33,37" vira o nome e o valor. Sem os dois-pontos, o valor começa no R$ ou na porcentagem.
export function separarCusto(linha) {
  const m = linha.match(/^(.+?)\s*:\s*(.+)$/) ?? linha.match(/^(.+?)\s+((?:at[eé]\s+)?(?:R\$|\d+(?:,\d+)?\s*%).*|isento)$/i);
  return m ? { nome: m[1], valor: m[2] } : { nome: linha, valor: "" };
}

// Os assuntos da tabela de coparticipação da operadora, na ordem em que entram no estudo.
const FORA = "fora da rede";
const ASSUNTOS_DA_COPART = [
  ["Consulta", /consulta/, /pronto|\bps\b|hospita|urgen|familia/],
  ["Pronto-socorro", /pronto|\bps\b|consultas?.*(urgencia|hospita)/],
  ["Exames simples", /exames?.*(simples|basicos|reduzidos|complementares a\b|grupo i\b)/],
  ["Exames especiais", /exames?.*(especiais|especial\b|complexos|diferenciados|complementares b\b|grupo ii\b)/],
  ["Exames", /exames?\b/, /simples|basicos|reduzidos|complementares|especia|complexos|diferenciados|grupo i+\b/],
  ["Terapias", /^(demais )?terapias?\b|fisioterapia/, /dialise|quimio/],
  ["Proc. ambulatoriais", /(procedimentos?|atendimento).*ambulatoria/],
  ["Internação", /interna/],
];
// Uma linha por assunto, pronta para o corretor conferir e mudar: "Consulta: 30%, até R$ 52,32".
export function custosDaTabela(tabela, acomodacao = "") {
  const outra = { enfermaria: /apart/, apartamento: /enferm/ }[acomodacao];
  const linhas = String(tabela || "").split("\n").slice(1).map((l) => l.split("|").map((x) => x.trim())).filter((l) => l[0] && l.length > 1)
    .map(([nome, ...v]) => ({ nome: normalizar(nome), ...lerCusto(v) })).filter((l) => l.texto && !l.nome.includes(FORA));
  return ASSUNTOS_DA_COPART.flatMap(([titulo, tem, exceto]) => {
    const achadas = linhas.filter((l) => tem.test(l.nome) && !exceto?.test(l.nome) && !(titulo === "Internação" && outra?.test(l.nome)));
    if (!achadas.length) return [];
    const textos = [...new Set(achadas.map((l) => l.texto))], valores = achadas.map((l) => l.valor);
    const menor = Math.min(...valores), maior = Math.max(...valores), pct = achadas[0].pct;
    // Vários valores no mesmo assunto: a faixa toda, para o maior não ficar escondido.
    const valor = textos.length === 1 ? textos[0]
      : achadas.every((l) => l.pct === "" && l.valor) ? `${reais(menor)} a ${reais(maior)}`
        : pct && maior && achadas.every((l) => l.pct === pct) ? `${pct}, até ${reais(maior)}` : textos.join(" ou ");
    const letra = titulo.startsWith("Exames ") && achadas[0].nome.match(/complementares ([ab])\b/)?.[1];
    return [`${letra ? `Exames ${letra.toUpperCase()}` : titulo}: ${valor}`];
  }).slice(0, MAX_CUSTOS);
}
function lerCusto(colunas) {
  const texto = colunas.join(" "), pct = texto.match(/(\d+(?:,\d+)?)\s*%/)?.[1] ?? "", preco = texto.replace(/\d+(?:,\d+)?\s*%/, "").match(/[\d.]+,\d{2}/)?.[0];
  const valor = preco ? Number(preco.replaceAll(".", "").replace(",", ".")) : 0;
  if (/isento/i.test(texto)) return { texto: "Isento", pct: "", valor: 0 };
  if (pct) return { texto: valor ? `${pct}%, até ${reais(valor)}` : `${pct}%`, pct: `${pct}%`, valor };
  return { texto: valor ? reais(valor) : "", pct: "", valor };
}

// d: os dados já conferidos da tela. Só estes quatro são indispensáveis: a operadora e a mensalidade dos dois planos.
export function montarEstudo(dados, hoje = new Date()) {
  const d = { ...dados, atual: comCopart(dados.atual), novo: comCopart(dados.novo) };
  const marcados = (d.hospitais ?? []).filter((h) => h.nome && (h.atual || h.novo));
  const nomes = (filtro) => marcados.filter(filtro).map((h) => h.nome);
  const hospitais = { lista: marcados, mantem: nomes((h) => h.atual && h.novo), ganha: nomes((h) => !h.atual && h.novo), perde: nomes((h) => h.atual && !h.novo) };
  const conta = fazerConta(d, hoje);
  const situacao = { acomodacao: comparar(ACOMODACOES, d.atual.acomodacao, d.novo.acomodacao), copart: compararCopart(d.atual, d.novo), abrangencia: comparar(ABRANGENCIAS, d.atual.abrangencia, d.novo.abrangencia) };
  return {
    cliente: d.cliente || "", vidas: d.vidas || 0, data: hoje.toLocaleDateString("pt-BR"),
    atual: { ...d.atual, nome: nomeCompleto(d.atual) }, novo: { ...d.novo, nome: nomeCompleto(d.novo) },
    conta, manchete: fazerManchete(conta), situacao, linhas: fazerLinhas(d, conta, situacao), hospitais,
    carencia: { titulo: nomeNa(CARENCIAS_DO_NOVO, d.novo.carencia) || "Carências a confirmar", frase: FRASES_DA_CARENCIA[d.novo.carencia || ""], detalhe: d.novo.carenciaTexto || "" },
    ...fazerPontos(d, conta, hospitais, situacao),
    diferenciais: d.diferenciais ?? [], custos: (d.custos ?? []).map(separarCusto), produto: d.produto || "", observacao: d.observacao || "",
  };
}

export const AVISO_DO_CANCELAMENTO = "Só cancele o plano atual depois que o novo estiver ativo.";

// O texto que acompanha a imagem no WhatsApp.
export function mensagemDoEstudo(d, corretor = {}, hoje = new Date()) {
  const e = montarEstudo(d, hoje), c = e.conta, m = e.manchete;
  const L = [
    e.cliente ? `Olá, *${e.cliente}*! Tudo bem? 😊` : "Olá! Tudo bem? 😊",
    "Preparei o estudo de troca do seu plano de saúde.",
    "", "💰 *Mensalidade*",
    `Hoje, ${e.atual.nome}: ${reais(c.atual)}`,
    `Novo, ${e.novo.nome}: *${reais(c.novo)}*`,
    "", `${m.tipo === "economia" ? "✅" : "➡️"} *${m.antes} ${reais(m.valor)} ${m.depois}*`,
  ];
  if (m.tipo !== "igual" || c.dif12) L.push(`${fraseDos12Meses(c)}.`);
  const lista = (titulo, itens) => { if (itens.length) L.push("", titulo, ...itens.map((x) => `• ${x}`)); };
  lista("👍 *O que melhora*", e.melhora);
  lista("🤝 *O que continua igual*", e.igual);
  lista("⚠️ *Para ficar de olho*", e.atencao);
  if (e.carencia.detalhe) L.push("", "⏳ *Carências*", e.carencia.detalhe);
  lista("🎁 *O plano novo também tem*", e.diferenciais);
  if (e.observacao) L.push("", "📝 *Observação*", e.observacao);
  L.push("", `_${AVISO_DO_CANCELAMENTO}_`, "", "📎 O estudo segue junto desta mensagem.");
  const contato = [corretor.empresa, corretor.fone].filter(Boolean).join(" · ");
  const assinatura = [corretor.nome && `*${corretor.nome}*`, contato].filter(Boolean);
  if (assinatura.length) L.push("", ...assinatura);
  return L.join("\n");
}
