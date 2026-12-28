// Estudo de Troca de Plano: as contas e os textos (funções puras). A tela usa as listas e o que vem do cadastro do
// plano; o servidor, as contas e os textos das imagens.
import { brl, percentual, r2, redeDaCidade } from "./calculo.js";
import { chaveDaRede, ehHospital, normalizar, semCidade } from "./rede-nomes.js";

export const MODELOS_DO_ESTUDO = [
  { id: "comparativo", nome: "Comparativo", dica: "Em pé: os dois planos lado a lado, item por item" },
  { id: "horizontal", nome: "Horizontal", dica: "Deitado: tudo em uma tela, para computador e apresentação" },
  { id: "impacto", nome: "Impacto", dica: "Em pé: a diferença de preço em destaque, para o celular" },
];
export const MAX_HOSPITAIS = 30, MAX_BENEFICIOS = 8, MAX_CUSTOS = 8;

// Em ordem, do melhor para o cliente ao pior: a posição diz se a troca melhora ou piora.
export const ACOMODACOES = [["apartamento", "Apartamento"], ["enfermaria", "Enfermaria"]];
export const COPARTICIPACOES = [["sem", "Não tem"], ["parcial", "Parcial"], ["total", "Tem"]];
export const ABRANGENCIAS = [["nacional", "Nacional"], ["estadual", "Estadual"], ["regional", "Regional"], ["municipal", "Municipal"]];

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

function fazerConta({ atual, novo }) {
  const dif = r2(atual.valor - novo.valor);
  return {
    atual: atual.valor, novo: novo.valor, dif, pct: Math.round(Math.abs(dif) / atual.valor * 1000) / 10,
    total: { atual: r2(atual.valor * 12), novo: r2(novo.valor * 12) }, dif12: r2(dif * 12),
  };
}

// A frase principal. Só fala em economia quando ela existe: plano mais caro aparece como mais caro.
function fazerManchete(c) {
  if (!c.dif) return { tipo: "igual", frase: "O valor não muda com a troca." };
  return { tipo: c.dif > 0 ? "economia" : "acrescimo", frase: `A mensalidade ${c.dif > 0 ? "cai" : "sobe"} de ${reais(c.atual)} para ${reais(c.novo)}.` };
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
  incluir("Total em 12 meses", reais(c.total.atual), reais(c.total.novo), c.dif > 0 ? "melhor" : c.dif < 0 ? "pior" : "igual");
  return linhas;
}

// O que melhora, o que continua igual e o que piora (perdas), que sempre aparece.
function fazerPontos({ atual, novo }, c, situacao) {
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

  return { melhora, igual, perdas };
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

export function copartDoPlano(p) {
  const texto = `${p.nome} ${p.subtitulo}`;
  if (/sem coparticipa/i.test(texto)) return "sem";
  if (/parcial/i.test(texto)) return "parcial";
  return /coparticipa|copart|\d+%/i.test(texto) || p.copartTexto ? "total" : "";
}
// A porcentagem só vem do cadastro quando é uma só: está no nome do plano ou se repete na tabela toda, menos na
// internação, que costuma ter valor fixo.
export function copartPctDoPlano(p) {
  const noNome = `${p.nome} ${p.subtitulo}`.match(/(\d+)\s*%/)?.[1];
  const naTabela = new Set(custosDaTabela(p.copartTabela).filter((c) => !c.startsWith("Internação")).map((c) => c.match(/: (\d+(?:,\d+)?)%/)?.[1] ?? ""));
  return noNome ?? (naTabela.size === 1 ? [...naTabela][0] : "");
}
// Com as idades, o valor é o da tabela do plano: a coparticipação que vai com ele também tem de ser.
export const copartTravada = (plano, vidas) => Boolean(plano && vidas && copartDoPlano(plano));

// Os hospitais do plano cadastrado, sem repetir. A cidade é a do cadastro; quando a rede junta várias, cada hospital já
// vem com a sua.
export function redeDoEstudo(plano) {
  const achados = new Map();
  for (const h of redeDaCidade(plano, "").filter(ehHospital)) {
    const chave = chaveDaRede(h) + h.slice(semCidade(h).length);
    if (!achados.has(chave)) achados.set(chave, h);
  }
  const hospitais = [...achados.values()].slice(0, MAX_HOSPITAIS).map((h) => h.slice(0, 160));
  return { cidade: !hospitais.length || hospitais.some((h) => semCidade(h) !== h) ? "" : plano.cidade || "", hospitais };
}

// d: os dados já conferidos da tela. Só estes quatro são indispensáveis: a operadora e a mensalidade dos dois planos.
export function montarEstudo(dados, hoje = new Date()) {
  const d = { ...dados, atual: comCopart(dados.atual), novo: comCopart(dados.novo) };
  const conta = fazerConta(d);
  const situacao = { acomodacao: comparar(ACOMODACOES, d.atual.acomodacao, d.novo.acomodacao), copart: compararCopart(d.atual, d.novo), abrangencia: comparar(ABRANGENCIAS, d.atual.abrangencia, d.novo.abrangencia) };
  return {
    cliente: d.cliente || "", vidas: d.vidas || 0, data: hoje.toLocaleDateString("pt-BR"),
    atual: { ...d.atual, nome: nomeCompleto(d.atual) }, novo: { ...d.novo, nome: nomeCompleto(d.novo) },
    conta, manchete: fazerManchete(conta), situacao, linhas: fazerLinhas(d, conta, situacao),
    rede: { cidade: d.rede?.cidade || "", hospitais: d.rede?.hospitais ?? [] },
    ...fazerPontos(d, conta, situacao),
    diferenciais: d.diferenciais ?? [], custos: (d.custos ?? []).map(separarCusto), carencias: d.carencias || "", observacao: d.observacao || "",
  };
}

export const AVISO_DO_CANCELAMENTO = "Só cancele o plano atual depois que o novo estiver ativo.";
