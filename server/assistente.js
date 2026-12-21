// Assistente do cotador, sem IA externa: um interpretador local entende pedidos comuns em português (por palavras e
// padrões), consulta os dados reais, faz auditorias e relatórios, calcula preços, explica o sistema pelo manual e
// propõe ações. Nada sai do cotador. As consultas aplicam as mesmas regras das telas (permissão por tela e "cada
// login vê o que é seu"). Ação que muda dados só é proposta: a tela mostra Confirmar / Cancelar, e a mudança é feita
// pela própria tela, chamando a mesma rota dos botões do sistema (com a validação e a permissão de sempre).
import { readFileSync } from "node:fs";
import { FAIXAS, brl, comIof, faixaDe, lerArea, parseBRL, percentual, planPrices, redeDaCidade, totalVidas, vendidoEm } from "../public/js/calculo.js";
import { lerNascimento } from "../public/js/nascimento.js";
import { STATUS } from "./db.js";
import { TEMAS, conhecimentoDoPedido, temaDoPedido } from "./assistente-conhecimento.js";
import { COM_ACENTO, criarCorretor, distancia } from "./assistente-digitacao.js";

const MAX_TEXTO = 2000; // tamanho da pergunta
const LINHAS_POR_TABELA = 30;
const PERGUNTAS_POR_JANELA = 60, JANELA_MS = 10 * 60_000; // proteção contra uso em excesso, por login
const VALIDADE_ACAO_MS = 30 * 60_000; // ação proposta e não confirmada nesse tempo expira

export class ErroAssistente extends Error {
  constructor(status, mensagem) {
    super(mensagem);
    this.status = status;
  }
}

/* ---------- utilidades ---------- */
export const normalizar = (s) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const contem = (alvo, termo) => !termo || normalizar(alvo).includes(normalizar(termo));
const soDigitos = (s) => String(s ?? "").replace(/\D/g, "");
const dataBR = (iso) => (iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : "");
const dataISO = (iso) => (iso ? String(iso).slice(0, 10) : "");
const entre = (iso, de, ate) => (!de || dataISO(iso) >= de) && (!ate || dataISO(iso) <= ate);
const moeda = (v) => (v == null ? "—" : `R$ ${brl(v)}`);
const fone = (f) => { const d = soDigitos(f); return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : d.length === 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}` : f; };
const celula = (v) => String(v ?? "").replace(/\|/g, "/").replace(/\n/g, " ");
const tabela = (cab, linhas) => `| ${cab.join(" | ")} |\n|${cab.map(() => "---").join("|")}|\n${linhas.map((l) => `| ${l.map(celula).join(" | ")} |`).join("\n")}`;
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const operadoraDe = (nome) => {
  const n = normalizar(nome);
  if (/^sul\s?america/.test(n)) return "SulAmérica";
  const primeira = String(nome || "").trim().split(/\s+/)[0] || "";
  return primeira.charAt(0).toUpperCase() + primeira.slice(1).toLowerCase();
};
// Palavras que não ajudam a achar nada (nem no manual, nem nos nomes).
const VAZIAS = new Set("a o as os de da do das dos e em no na nos nas um uma uns umas para pra por com sem que qual quais quem como onde quando eu meu minha meus minhas me voce se sua seu ao aos isso esse essa este esta ja tem ter ser foi sao era mais muito pelo pela favor porfavor ola oi bom boa dia tarde noite preciso quero queria gostaria pode poderia consegue me mostra mostrar mostre lista listar liste ver veja".split(" "));
const palavras = (s) => normalizar(s).replace(/[^a-z0-9%@.\s-]/g, " ").split(/\s+/).filter((p) => p && !VAZIAS.has(p));

// O manual de uso (public/manual.html) vira texto, dividido em seções para a busca.
export function textoDoManual(caminho) {
  try {
    const html = readFileSync(caminho, "utf8");
    return html
      .replace(/<(script|style|head|svg)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<h([1-4])[^>]*>/gi, (_, n) => `\n\n${"#".repeat(Number(n))} `)
      .replace(/<li[^>]*>/gi, "\n- ")
      .replace(/<\/(p|div|section|tr|h[1-4]|ul|ol|table)>/gi, "\n")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
      .replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  } catch {
    return "";
  }
}

export function secoesDoManual(texto) {
  const secoes = [];
  let capitulo = "";
  for (const bloco of String(texto).split(/\n(?=#{2,3} )/)) {
    const [primeira, ...resto] = bloco.split("\n");
    const titulo = primeira.replace(/^#+\s*/, "").trim();
    if (/^## /.test(primeira)) capitulo = titulo.replace(/^\d+\.\s*/, "");
    const corpo = resto.join("\n").trim();
    if (corpo) secoes.push({ titulo: /^### /.test(primeira) && capitulo ? `${capitulo} › ${titulo}` : titulo.replace(/^\d+\.\s*/, ""), texto: corpo });
  }
  return secoes;
}

/* ---------- entendimento do pedido ---------- */
// Abreviações de quem digita rápido ("q", "vc", "hj", "m explica").
const ABREVIACOES = { q: "que", oq: "o que", vc: "voce", vcs: "voces", pq: "porque", tb: "tambem", tbm: "tambem", hj: "hoje", qto: "quanto", qnt: "quanto", qnto: "quanto", qts: "quantos", qnts: "quantos", qtas: "quantas", qtd: "quantidade", msg: "mensagem", msgs: "mensagens", cot: "cotacao", ctt: "contato", obg: "obrigado", vlw: "valeu", td: "tudo", tds: "todos", n: "nao", ñ: "nao" };
export const expandirAbreviacoes = (t) => t.replace(/(^|\s)m(?=\s)/, "$1me").replace(/(^|\s)([a-zñ]{1,5})(?=\s|$)/g, (x, antes, p) => (ABREVIACOES[p] ? antes + ABREVIACOES[p] : x));
const tem = (t, ...padroes) => padroes.some((p) => (p instanceof RegExp ? p.test(t) : t.includes(p)));
const MESES = ["janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

// Período do pedido: hoje, esta semana, este mês, mês passado, próximo mês, este ano, nome do mês ou datas.
export function periodoDoTexto(t, hojeIso) {
  const [a, m, d] = hojeIso.split("-").map(Number);
  const iso = (ano, mes, dia) => new Date(Date.UTC(ano, mes - 1, dia)).toISOString().slice(0, 10);
  const fimDoMes = (ano, mes) => iso(ano, mes + 1, 0);
  const datas = [...t.matchAll(/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/g)].map((x) => {
    const ano = x[3] ? (x[3].length === 2 ? 2000 + Number(x[3]) : Number(x[3])) : a;
    return iso(ano, Number(x[2]), Number(x[1]));
  });
  if (datas.length >= 2) return { de: datas[0], ate: datas[1], nome: `de ${dataBR(datas[0])} a ${dataBR(datas[1])}` };
  if (datas.length === 1) return { de: datas[0], ate: datas[0], nome: `em ${dataBR(datas[0])}` };
  if (tem(t, /\bhoje\b/)) return { de: hojeIso, ate: hojeIso, nome: "hoje" };
  if (tem(t, /\bontem\b/)) { const o = iso(a, m, d - 1); return { de: o, ate: o, nome: "ontem" }; }
  if (tem(t, /\bamanha\b/)) { const o = iso(a, m, d + 1); return { de: o, ate: o, nome: "amanhã" }; }
  // Semana de segunda a domingo; "semana que vem" e "semana passada" antes de "na semana".
  const segunda = d - ((new Date(Date.UTC(a, m - 1, d)).getUTCDay() + 6) % 7);
  if (tem(t, /semana que vem|proxima semana/)) return { de: iso(a, m, segunda + 7), ate: iso(a, m, segunda + 13), nome: "na próxima semana" };
  if (tem(t, /semana passada|ultima semana/)) return { de: iso(a, m, segunda - 7), ate: iso(a, m, segunda - 1), nome: "na semana passada" };
  const proximos = /\bproximos (\d{1,3}) dias\b/.exec(t)?.[1];
  if (proximos) return { de: hojeIso, ate: iso(a, m, d + Number(proximos)), nome: `nos próximos ${proximos} dias` };
  const ultimos = /\bultimos (\d{1,3}) dias\b/.exec(t)?.[1];
  if (ultimos) return { de: iso(a, m, d - Number(ultimos)), ate: hojeIso, nome: `nos últimos ${ultimos} dias` };
  if (tem(t, /(esta|essa|nesta|nessa|desta|dessa|da|na) semana|semana atual/)) {
    const dia = new Date(Date.UTC(a, m - 1, d)).getUTCDay();
    return { de: iso(a, m, d - ((dia + 6) % 7)), ate: iso(a, m, d - ((dia + 6) % 7) + 6), nome: "nesta semana" };
  }
  if (tem(t, /mes passado|ultimo mes|mes anterior/)) return { de: iso(a, m - 1, 1), ate: fimDoMes(a, m - 1), nome: "no mês passado" };
  if (tem(t, /proximo mes|mes que vem/)) return { de: iso(a, m + 1, 1), ate: fimDoMes(a, m + 1), nome: "no próximo mês" };
  if (tem(t, /(este|esse|neste|nesse|deste|desse) mes|\bno mes\b|mes atual/)) return { de: iso(a, m, 1), ate: fimDoMes(a, m), nome: "neste mês" };
  if (tem(t, /(este|esse|neste|nesse|deste|desse) ano|ano atual/)) return { de: iso(a, 1, 1), ate: iso(a, 12, 31), nome: `em ${a}` };
  if (tem(t, /ano passado/)) return { de: iso(a - 1, 1, 1), ate: iso(a - 1, 12, 31), nome: `em ${a - 1}` };
  const mes = MESES.findIndex((n) => new RegExp(`\\b${n}\\b`).test(t));
  const soAno = mes < 0 && /\b(?:em|de|no ano de|do ano de)\s+(20\d{2})\b/.exec(t)?.[1];
  if (soAno) return { de: iso(Number(soAno), 1, 1), ate: iso(Number(soAno), 12, 31), nome: `em ${soAno}` };
  if (mes >= 0) {
    const ano = Number(/\b(20\d{2})\b/.exec(t)?.[1]) || a;
    return { de: iso(ano, mes + 1, 1), ate: fimDoMes(ano, mes + 1), nome: `em ${MESES[mes].replace("marco", "março")} de ${ano}` };
  }
  return null;
}

const SITUACOES = [
  { valor: "Em Negociação", padrao: /negocia/ },
  { valor: "Negativa", padrao: /negativ|perdid|nao fech|desist/ },
  { valor: "Vendida", padrao: /vendid|fechad|ganh/ },
  { valor: "Enviada", padrao: /enviad/ },
];
const situacaoDoTexto = (t) => SITUACOES.find((s) => s.padrao.test(t))?.valor ?? null;
const ENTIDADES = [
  { tipo: "contratos", padrao: /contrat|vendid|ativac|ativam|ativa(r|ndo)?\b|pos.?venda|clientes? ativ|contato (pendente|feito|a fazer)|entrar em contato|sem contato/ },
  { tipo: "aceites", padrao: /aceit|documentos? (do|dos) client/ },
  { tipo: "planos", padrao: /\bplanos?\b|operadora|tabelas? de (preco|valores?)\b|carencia|coparticipa|rede (credenciada|hospital)/ },
  { tipo: "cotacoes", padrao: /cota[cç]|historico|propostas? enviad|negocia|negativ/ },
];
// Cidades da área de comercialização que o assistente reconhece ("planos vendidos em Uberaba").
const CIDADES = "uberlandia|uberaba|araguari|ituiutaba|patos de minas|araxa|belo horizonte|monte carmelo|patrocinio|frutal|tupaciguara|prata";
// "Planos vendidos", "planos para ativar", "planos com ativação em dezembro": são os contratos (o que foi vendido),
// não o cadastro de planos. "Planos vendidos em Uberaba" e "em quais cidades é vendido" continuam sendo do cadastro.
const PLANO_VENDIDO = /vendid|\bvendi\b|vendeu|vendemos|fechad|ativac|\bativar\b|ativam|ativou|ativando|ativa em/;
const planoQueFoiVendido = (t) => /\bplanos?\b/.test(t) && PLANO_VENDIDO.test(t) && !/cota[cç]|aceit/.test(t)
  && !new RegExp(`vendid\\w* (em|para) (${CIDADES})\\b|cidades|onde (e|sao) vendid|area de comercializ`).test(t);
// A palavra explícita (contrato, cotação, aceite, plano) vale mais que as parecidas ("vendidos", "ativam").
const EXPLICITAS = [["contratos", /contrat/], ["cotacoes", /cota[cç]/], ["aceites", /aceit/], ["planos", /\bplanos?\b/]];
// Relatório de vendas ("quanto vendi", "faturamento") é dos contratos; sem assunto, das cotações.
const entidadeDoRelatorio = (t) => (/\bvendas?\b|\bvendi\b|vendeu|vendemos|fechei|fatur/.test(t) && !/cota[cç]/.test(t) ? "contratos" : entidadeDoTexto(t) ?? "cotacoes");
const entidadeDoTexto = (t) => (planoQueFoiVendido(t) ? "contratos" : null)
  ?? EXPLICITAS.find(([, p]) => p.test(t))?.[0] ?? ENTIDADES.find((e) => e.padrao.test(t))?.tipo ?? null;

// Quem o pedido cita: um telefone ou um nome que bate com os registros.
function candidatosPorNome(t, registros, nomeDe, foneDe) {
  const digitos = soDigitos(t);
  if (digitos.length >= 8) {
    const porFone = registros.filter((r) => soDigitos(foneDe(r)).endsWith(digitos.slice(-8)));
    if (porFone.length) return porFone;
  }
  const ps = palavras(t).filter((p) => p.length >= 3);
  const pontuados = registros.map((r) => {
    const nome = palavras(nomeDe(r));
    const inteiro = normalizar(nomeDe(r));
    const acertos = nome.filter((n) => n.length >= 3 && ps.includes(n)).length;
    return { r, pontos: inteiro && normalizar(t).includes(inteiro) ? 100 + acertos : acertos };
  }).filter((x) => x.pontos > 0);
  const maior = Math.max(0, ...pontuados.map((x) => x.pontos));
  return pontuados.filter((x) => x.pontos === maior).map((x) => x.r);
}

// O plano citado: as palavras do nome que aparecem no pedido (operadora obrigatória), as mais completas primeiro.
function planosCitados(t, planos) {
  const ps = new Set(palavras(t.replace(/(\d+)\s*%/g, "$1%")));
  const pontuados = planos.map((p) => {
    const nome = palavras(p.nome.replace(/(\d+)\s*%/g, "$1%"));
    const operadora = normalizar(operadoraDe(p.nome)).split(/\s+/)[0];
    if (!ps.has(operadora) && !(operadora === "sulamerica" && (ps.has("sul") || ps.has("sulamerica")))) return null;
    const acertos = nome.filter((n) => ps.has(n)).length;
    // Além da operadora, o pedido precisa citar outra palavra do nome ("planos da Amil" não é um plano só),
    // a não ser que o nome seja só a operadora ("PLAMEDH").
    if (acertos < 2 && nome.length > 1) return null;
    const sobra = nome.length - acertos; // palavras do nome que o pedido não citou
    return { p, pontos: acertos * 10 - sobra };
  }).filter(Boolean);
  const maior = Math.max(-Infinity, ...pontuados.map((x) => x.pontos));
  return pontuados.filter((x) => x.pontos === maior).map((x) => x.p);
}

// Idades do pedido: os números depois de "para", "idades" ou "com", que não são %, meses, vidas nem dias.
// A quantidade de pessoas também não é idade: em "2 pessoas de 20 e 25" as idades são 20 e 25.
const NAO_E_IDADE = /(?!\s*(%|meses|mes\b|vidas?\b|dias|reais|,\d\d|pessoas?\b|beneficiarios?\b|dependentes?\b|titulares?\b|filh[oa]s?\b|criancas?\b))/.source;
// Data de nascimento (03/05/1990) vale como a idade em hojeIso: sem isso, o 03 e o 05 virariam idades.
function idadesDoTextoEm(texto, hojeIso) {
  const t = texto.replace(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g, (_, d, m, a) => {
    const lido = lerNascimento(`${d.padStart(2, "0")}/${m.padStart(2, "0")}/${a}`, hojeIso);
    return lido.erro ? " " : String(lido.idade);
  });
  const trecho = /(?:\bpara\b|\bpra\b|idades?|\bcom\b|pessoas? de|beneficiarios?)\s+(.*)$/.exec(t)?.[1] ?? "";
  return [...trecho.matchAll(new RegExp(`\\b(\\d{1,3})\\b${NAO_E_IDADE}`, "g"))].map((x) => Number(x[1])).filter((n) => n <= 120);
}

/* ---------- o assistente ---------- */
// fontes: funções do app que aplicam as regras de cada tela (ver server/app.js).
export function criarAssistente({ banco, fontes, manual = "", hoje }) {
  const { pode, cotacoes, contratos, aceites, validarContrato, vePlanos } = fontes;
  const idadesDoTexto = (t) => idadesDoTextoEm(t, hoje());
  const secoes = secoesDoManual(manual);
  const usoRecente = new Map(); // login -> horários das últimas perguntas
  // Palavras que existem de verdade no sistema não são "corrigidas": as do manual, das respostas prontas e
  // as comuns do dia a dia. Os nomes dos clientes e dos planos entram a cada pergunta.
  const COMUNS = "conecto conectei conectado importo importei importada envio envios enviei mando mandei mandar subo subir repito repete carteira vejo veja quero queria preciso tenho tinha fiz fez faz falta faltam ligar liguei falei falar junto todos todas nome dele dela deles delas ainda agora antes depois sempre nunca outro outra outros outras mesmo mesma cada qual quais onde quando porque pois entao tambem somente apenas primeiro primeira segundo segunda terceiro ultimo ultima foram estao estava sera seria aquele aquela algum alguma nenhum nenhuma tudo nada isso isto aqui saber sabe sobre entre ate desde durante pelos pelas meus minhas seus suas nosso nossa fazer feita feitas feitos novo nova novos novas cadastrado cadastrada quero mostrar".split(" ");
  // Os planos lidos uma vez por pergunta: o mesmo pedido consulta a lista várias vezes. A resposta é
  // montada sem esperas (síncrona), então a cópia vale só até o fim dela e some logo depois.
  let planosDaPergunta = null;
  const planosDoBanco = () => {
    if (!planosDaPergunta) {
      planosDaPergunta = banco.listarPlanos();
      queueMicrotask(() => { planosDaPergunta = null; });
    }
    return planosDaPergunta;
  };
  const corretor = criarCorretor([...palavras(manual), ...TEMAS.flatMap((x) => palavras(x.resposta)), ...VAZIAS, ...COMUNS]);
  function corrigirPedido(req, texto) {
    const t = normalizar(texto);
    const nomes = [];
    try {
      if (pode(req, "historico", "ver")) nomes.push(...cotacoes(req, {}).flatMap((c) => palavras(c.cliente)));
      if (pode(req, "contratos", "ver")) nomes.push(...contratos(req).flatMap((k) => palavras(k.nome)));
    } catch { /* sem nomes, só não protege os nomes */ }
    const planos = planosDoBanco();
    const operadoras = [...new Set(planos.map((p) => normalizar(operadoraDe(p.nome)).split(" ")[0]))];
    return corretor(t, { conhecidas: [...nomes, ...planos.flatMap((p) => palavras(p.nome))], chavesExtras: operadoras });
  }

  const semAcesso = (tela) => `O seu login não tem acesso à tela **${tela}**.`;

  /* ----- consultas (as mesmas regras das telas) ----- */
  const consultas = {
    cotacoes(req, { fone: f = "", situacao = "", texto = "", periodo = null } = {}) {
      if (!pode(req, "historico", "ver")) return { erro: semAcesso("Histórico") };
      return { itens: cotacoes(req, { fone: f, status: situacao }).filter((c) => contem(`${c.cliente} ${c.planos.map((p) => p.nome).join(" ")}`, texto) && entre(c.criadoEm, periodo?.de, periodo?.ate)) };
    },
    contratos(req, { periodo = null, contato = "" } = {}) {
      if (!pode(req, "contratos", "ver")) return { erro: semAcesso("Contratos Vendidos") };
      // Como na tela: pendente é o que já ativou e ainda não teve contato; o que ainda vai ativar está aguardando.
      const situacao = (k) => (k.contatoEm ? "feito" : k.ativacao <= hoje() ? "pendente" : "aguardando");
      return { itens: contratos(req).filter((k) => entre(k.ativacao, periodo?.de, periodo?.ate) && (!contato || situacao(k) === contato)) };
    },
    aceites(req) {
      if (!pode(req, "aceites", "ver")) return { erro: semAcesso("Aceites") };
      return { itens: aceites(req) };
    },
    planos(req) {
      if (!vePlanos(req)) return { erro: semAcesso("Tabelas de Valores") };
      return { itens: planosDoBanco().filter((p) => p.ativo !== false) };
    },
  };

  /* ----- respostas ----- */
  const resposta = (texto, extras = {}) => ({ texto, consultas: [], ...extras });

  // Um único plano citado no pedido serve de filtro das listas.
  function planoDoFiltro(req, t) {
    if (!vePlanos(req)) return null;
    const citados = planosCitados(t, planosDoBanco());
    return citados.length === 1 ? citados[0] : null;
  }

  // Nome do cliente citado no fim do pedido ("cotações da Maria", "contrato do João Silva").
  const NAO_E_NOME = /^(cotac|situac|negocia|semana|hoje|ontem|mes|ano|contrat|aceit|plano|ativac|contato|janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|sistema|cliente|email|e-mail|documento)/;
  function filtrarPorNome(t, itens, nomeDe, foneDe) {
    const semPeriodo = t.replace(/\b(este|esse|deste|desse|neste|nesse|ultimo|proximo|no|do)\s+(mes|ano|semana)\b.*$/, "").replace(/\s+(em|de)\s+20\d{2}$/, "").trim();
    const nomes = /\b(?:da|do|de|dos|das|cliente)\s+([a-z][a-z ]{2,})$/.exec(semPeriodo);
    if (!nomes || NAO_E_NOME.test(nomes[1])) return { itens, nome: null };
    const doNome = candidatosPorNome(nomes[1], itens, nomeDe, foneDe);
    return doNome.length ? { itens: doNome, nome: nomes[1] } : { itens, nome: null, nomeSemResultado: nomes[1] };
  }
  const idsDe = (itens) => itens.slice(0, LINHAS_POR_TABELA).map((x) => x.id);

  function listarCotacoes(req, t, periodo) {
    const situacao = situacaoDoTexto(t) ?? "";
    const digitos = soDigitos(t.replace(/\d{1,2}\/\d{1,2}(\/\d{2,4})?/g, "").replace(/\b20\d{2}\b/g, ""));
    const r = consultas.cotacoes(req, { situacao, fone: digitos.length >= 10 ? digitos : "", periodo });
    if (r.erro) return resposta(r.erro);
    const porNome = filtrarPorNome(t, r.itens, (c) => c.cliente, (c) => c.fone);
    let itens = porNome.itens;
    // Plano citado ("cotações do Plam Saúde").
    const plano = planoDoFiltro(req, t);
    if (plano) itens = itens.filter((c) => c.planos.some((p) => p.id === plano.id || normalizar(p.nome) === normalizar(plano.nome)));
    const contexto = { tipo: "cotacoes", situacao, periodo, nome: porNome.nome, planoId: plano?.id ?? null, ids: idsDe(itens) };
    const filtro = [porNome.nome && `de ${porNome.nome.replace(/\b\w/g, (l) => l.toUpperCase())}`, situacao && `na situação ${situacao}`, periodo?.nome, plano && `com o plano ${plano.nome}`].filter(Boolean).join(" ");
    if (!itens.length) return resposta(`Não encontrei cotações${filtro ? ` ${filtro}` : ""}.${porNome.nomeSemResultado ? ` Nenhum cliente com o nome "${porNome.nomeSemResultado}".` : ""}`, { consultas: ["Histórico de cotações"], contexto });
    const linhas = itens.slice(0, LINHAS_POR_TABELA).map((c) => [dataBR(c.criadoEm), c.cliente, fone(c.fone), c.tipo === "CNPJ" ? "CNPJ" : "PF", totalVidas(c.vidas), c.planos.map((p) => p.nome).join(", "), c.status]);
    const corte = itens.length > LINHAS_POR_TABELA ? `\n\nMostrando as ${LINHAS_POR_TABELA} mais recentes de ${itens.length}. Para ver menos, continue com um filtro: "só as vendidas", "e deste mês?" ou "da Maria".` : "";
    return resposta(`Encontrei **${plural(itens.length, "cotação", "cotações")}**${filtro ? ` ${filtro}` : ""}:\n\n${tabela(["Data", "Cliente", "Telefone", "Tipo", "Vidas", "Planos", "Situação"], linhas)}${corte}`, { consultas: ["Histórico de cotações"], contexto });
  }

  function listarContratos(req, t, periodo) {
    const contato = tem(t, /contato.{0,20}(pendente|nao feito|sem contato|falta|a fazer)|sem contato|entrar em contato|ainda nao (liguei|falei)/) ? "pendente"
      : tem(t, /contato.{0,10}feito/) ? "feito"
      // "aguarda", "aguardam", "aguardando", "esperando", "ainda não foram ativados", "pendentes de ativação"...
      : tem(t, /para ativar|a ativar|vao ativar|irao ativar|ainda vao ativ|aguard\w*( a| pela| o| de)? ativ|esperando( a| pela)? ativ|falta(m)? ativar|(ainda )?nao (foi |foram |esta |estao )?ativ|pendentes? de ativ|ativacao pendente/) ? "aguardando" : "";
    const r = consultas.contratos(req, { periodo, contato });
    if (r.erro) return resposta(r.erro);
    const porNome = filtrarPorNome(t, r.itens.sort((a, b) => a.ativacao.localeCompare(b.ativacao)), (k) => k.nome, (k) => k.fone);
    let itens = porNome.itens;
    const semEmail = tem(t, /sem (o )?e-?mail/);
    if (semEmail) itens = itens.filter((k) => !k.email);
    // Plano citado ("contratos do Amil Ouro").
    const plano = planoDoFiltro(req, t);
    if (plano) itens = itens.filter((k) => normalizar(k.plano) === normalizar(plano.nome));
    const contexto = { tipo: "contratos", periodo, contato, semEmail, nome: porNome.nome, planoId: plano?.id ?? null, ids: idsDe(itens) };
    const filtro = [porNome.nome && `de ${porNome.nome.replace(/\b\w/g, (l) => l.toUpperCase())}`, periodo && `com ativação ${periodo.nome}`, contato && (contato === "aguardando" ? "aguardando ativação" : `com contato ${contato}`), semEmail && "sem e-mail", plano && `do plano ${plano.nome}`].filter(Boolean).join(", ");
    if (!itens.length) return resposta(`Não encontrei contratos${filtro ? ` ${filtro}` : ""}.${porNome.nomeSemResultado ? ` Nenhum cliente com o nome "${porNome.nomeSemResultado}".` : ""}`, { consultas: ["Contratos Vendidos"], contexto });
    const total = itens.reduce((s, k) => s + k.valor, 0);
    const linhas = itens.slice(0, LINHAS_POR_TABELA).map((k) => [k.nome, fone(k.fone), k.plano, moeda(k.valor), dataBR(k.ativacao), k.contatoEm ? "Contato feito" : k.ativacao <= hoje() ? "Entrar em contato" : "Aguardando ativação"]);
    const corte = itens.length > LINHAS_POR_TABELA ? `\n\nMostrando ${LINHAS_POR_TABELA} de ${itens.length}.` : "";
    return resposta(`Encontrei **${plural(itens.length, "contrato", "contratos")}**${filtro ? ` ${filtro}` : ""}, somando **${moeda(Math.round(total * 100) / 100)}** por mês:\n\n${tabela(["Cliente", "Telefone", "Plano", "Valor", "Ativação", "Situação"], linhas)}${corte}`, { consultas: ["Contratos Vendidos"], contexto });
  }

  function listarAceites(req, t, periodo) {
    const r = consultas.aceites(req);
    if (r.erro) return resposta(r.erro);
    const porNome = filtrarPorNome(t, r.itens.filter((a) => entre(a.aceitoEm || a.criadoEm, periodo?.de, periodo?.ate)), (a) => a.dados?.cliente || "", (a) => a.fone);
    let itens = porNome.itens;
    const semDocs = tem(t, /sem documento|documentos? pendente|falta(m)? documento/);
    const naoEnviada = tem(t, /nao envi|falta enviar|proposta pendente/);
    if (semDocs) itens = itens.filter((a) => !a.docsConcluidoEm);
    if (naoEnviada) itens = itens.filter((a) => a.docsConcluidoEm && !a.propostaEnviadaEm);
    const contexto = { tipo: "aceites", periodo, nome: porNome.nome, semDocs, naoEnviada, ids: idsDe(itens) };
    if (!itens.length) return resposta("Não encontrei aceites com esse filtro.", { consultas: ["Aceites"], contexto });
    const etapa = (a) => (a.contratoId && banco.obterContrato(a.contratoId) ? "Em Contratos Vendidos" : a.propostaEnviadaEm ? "Proposta enviada" : a.docsConcluidoEm ? "Documentos recebidos" : "Aguardando documentos");
    const linhas = itens.slice(0, LINHAS_POR_TABELA).map((a) => [dataBR(a.aceitoEm), a.dados?.cliente || "", fone(a.fone), a.dados?.plano?.nome || "", a.acomodacao || "", moeda(a.valor), etapa(a)]);
    return resposta(`Encontrei **${plural(itens.length, "aceite", "aceites")}**${periodo ? ` ${periodo.nome}` : ""}:\n\n${tabela(["Aceito em", "Cliente", "Telefone", "Plano", "Acomodação", "Valor", "Etapa"], linhas)}`, { consultas: ["Aceites"], contexto });
  }

  // A operadora citada no pedido ("amil", "sul america"...), entre as que têm planos cadastrados.
  function operadoraCitada(t) {
    const operadoras = [...new Set(planosDoBanco().map((p) => normalizar(operadoraDe(p.nome))))];
    return operadoras.find((o) => new RegExp(`\\b${o.split(" ")[0]}\\b`).test(t) || (o === "sulamerica" && /\bsul\b/.test(t))) ?? null;
  }

  function listarPlanos(req, t) {
    const r = consultas.planos(req);
    if (r.erro) return resposta(r.erro);
    let itens = r.itens;
    const filtros = [];
    if (tem(t, /\bcnpj\b|empresa|pme|\bmei\b/)) { itens = itens.filter((p) => p.categoria === "CNPJ"); filtros.push("cnpj"); }
    else if (tem(t, /\bpf\b|pessoa fisica|individual|familiar|adesao/)) { itens = itens.filter((p) => p.categoria === "PF"); filtros.push("pessoa fisica"); }
    const citada = operadoraCitada(t);
    if (citada) { itens = itens.filter((p) => normalizar(operadoraDe(p.nome)) === citada); filtros.push(citada); }
    const cidade = new RegExp(`\\b(?:em|de|vendidos? em|para)\\s+(${CIDADES})\\b`).exec(t)?.[1];
    if (cidade) { itens = itens.filter((p) => vendidoEm(p, "MG", cidade)); filtros.push(`em ${cidade}`); }
    if (tem(t, /\biof\b/)) { itens = itens.filter((p) => p.iof); filtros.push("iof"); }
    if (tem(t, /fidelidade/) && !tem(t, /sem fidelidade/)) { itens = itens.filter((p) => p.fidelidade); filtros.push("com fidelidade"); }
    if (tem(t, /sem fidelidade/)) { itens = itens.filter((p) => !p.fidelidade); filtros.push("sem fidelidade"); }
    if (tem(t, /taxa associativa/)) { itens = itens.filter((p) => p.taxa); filtros.push("taxa associativa"); }
    const contexto = { tipo: "planos", filtros };
    if (!itens.length) return resposta("Não encontrei planos com esse filtro.", { consultas: ["Tabelas de Valores"], contexto });
    const qtd = `**${plural(itens.length, "plano ativo", "planos ativos")}**${citada ? ` da ${operadoraDe(citada)}` : ""}`;
    if (itens.length <= 20) {
      const linhas = itens.map((p) => [p.nome, p.categoria === "CNPJ" ? "CNPJ" : "PF", p.vidasMinimas ? `a partir de ${p.vidasMinimas}` : "", p.fidelidade ? `${p.fidelidadeMeses || 12} meses` : "—", p.iof ? percentual(p.iof) : "—"]);
      return resposta(`${qtd}:\n\n${tabela(["Plano", "Tipo", "Vidas", "Fidelidade", "IOF"], linhas)}`, { consultas: ["Tabelas de Valores"], contexto, ...(citada ? { estado: { aguardando: "plano", modo: "detalhe", detalhe: "", operadora: citada, ids: idsDe(itens) } } : {}) });
    }
    if (!citada) {
      const porOperadora = Object.values(itens.reduce((m, p) => { const o = operadoraDe(p.nome); (m[o] ??= { o, pf: 0, cnpj: 0 })[p.categoria === "CNPJ" ? "cnpj" : "pf"]++; return m; }, {}))
        .sort((a, b) => b.pf + b.cnpj - (a.pf + a.cnpj));
      return resposta(`${qtd}, de ${plural(porOperadora.length, "operadora", "operadoras")}:\n\n${tabela(["Operadora", "PF", "CNPJ"], porOperadora.map((x) => [x.o, x.pf || "—", x.cnpj || "—"]))}\n\nPara ver os planos, cite a operadora: "planos da Amil" ou "planos CNPJ da Unimed".`, { consultas: ["Tabelas de Valores"], contexto });
    }
    const nomes = (cat) => itens.filter((p) => (p.categoria === "CNPJ") === (cat === "CNPJ")).map((p) => p.nome);
    const blocos = [["PF", "Pessoa física"], ["CNPJ", "CNPJ"]].map(([cat, rotulo]) => [rotulo, nomes(cat)]).filter(([, n]) => n.length)
      .map(([rotulo, n]) => `**${rotulo} (${n.length})**: ${n.join(" · ")}`);
    return resposta(`${qtd}:\n\n${blocos.join("\n\n")}\n\nPara detalhes, cite o plano: "carências do ${itens[0].nome.toLowerCase()}".`, { consultas: ["Tabelas de Valores"], contexto });
  }

  function verPlano(req, t, plano) {
    if (!vePlanos(req)) return resposta(semAcesso("Tabelas de Valores"));
    const p = plano;
    const cidade = /\b(?:em|de)\s+(uberlandia|uberaba|araguari|ituiutaba|patos de minas|araxa|belo horizonte|monte carmelo|patrocinio|frutal)\b/.exec(t)?.[1];
    const partes = [`**${p.nome}** (${p.categoria === "CNPJ" ? "CNPJ" : "pessoa física"})${p.subtitulo ? ` — ${p.subtitulo}` : ""}`];
    if (tem(t, /carencia/)) partes.push(`**Carências**\n\n${tabelaDoCadastro(p.carenciaTabela) || "Não cadastradas."}${p.carenciaNota ? `\n\n${p.carenciaNota}` : ""}`);
    if (tem(t, /coparticipa|copart/)) partes.push(`**Coparticipação**\n\n${tabelaDoCadastro(p.copartTabela) || p.copartTexto || "Sem coparticipação cadastrada."}${p.copartNota ? `\n\n${p.copartNota}` : ""}`);
    if (tem(t, /rede|hospita/)) {
      const rede = redeDaCidade(p, cidade || p.cidade || "");
      partes.push(`**Rede credenciada${cidade ? "" : ` em ${p.cidade || "Uberlândia"}`}**\n\n${rede.length ? rede.slice(0, 40).map((h) => `- ${h}`).join("\n") : "Nenhum prestador cadastrado nessa cidade."}`);
    }
    if (tem(t, /area|cidades|vendid|comercializ/)) {
      const area = lerArea(p.areaComercializacao).estados;
      partes.push(`**Área de comercialização**: ${area.length ? area.map((s) => `${s.uf}: ${s.cidades.length} cidades (${s.cidades.slice(0, 12).join(", ")}${s.cidades.length > 12 ? "…" : ""})`).join("; ") : "não cadastrada (aparece em todas as cidades)."}`);
    }
    if (tem(t, /beneficio|extra|inclui/)) partes.push(`**Benefícios**\n\n${String(p.extras || "Nenhum cadastrado.").split("\n").map((l) => `- ${l}`).join("\n")}`);
    if (partes.length === 1) {
      const faixas = FAIXAS.map((f, i) => [`${f} anos`, moeda(p.faixasEnf?.[i]), moeda(p.faixasApto?.[i])]).filter((l) => l[1] !== "—" || l[2] !== "—");
      partes.push(faixas.length ? `**Preço por pessoa${p.tabelasPorVidas?.length ? ` (grupo de ${p.vidasMinimas || 1} a ${p.tabelasPorVidas[0].aPartirDe - 1} vidas)` : ""}**\n\n${tabela(["Faixa", "Enfermaria", "Apartamento"], faixas)}` : "Sem preço por faixa cadastrado.");
      partes.push(`Fidelidade: ${p.fidelidade ? `${p.fidelidadeMeses || 12} meses` : "sem fidelidade"}${p.iof ? ` · IOF de ${percentual(p.iof)}` : ""}${p.taxa ? ` · taxa associativa de ${moeda(p.taxa)}` : ""}.\n\nPergunte também pelas carências, coparticipação, rede ou área deste plano, ou peça o preço para as idades do cliente.`);
    }
    return resposta(partes.join("\n\n"), { consultas: ["Detalhes do plano"], contexto: { tipo: "plano", planoId: p.id } });
  }

  function tabelaDoCadastro(texto) {
    const linhas = String(texto || "").split("\n").map((l) => l.split("|").map((c) => c.trim())).filter((l) => l.some(Boolean));
    return linhas.length >= 2 ? tabela(linhas[0], linhas.slice(1)) : "";
  }

  // memoria.idades: as idades já ditas na conversa valem para o próximo plano (não pergunta de novo).
  function calcularPreco(req, t, plano, memoria = {}) {
    if (!vePlanos(req)) return resposta(semAcesso("Tabelas de Valores"));
    const ditas = idadesDoTexto(t);
    const idades = ditas.length ? ditas : memoria.idades ?? [];
    const contexto = { tipo: "plano", planoId: plano.id, preco: true };
    if (!idades.length) return resposta(`Para calcular o **${plano.nome}**, diga as idades das pessoas, por exemplo: "35, 32 e 7 anos".`, { estado: { aguardando: "idades", planoId: plano.id }, contexto });
    const lembrete = ditas.length ? "" : `Usei as idades que você já passou (${idades.join(", ")} anos). Para outras, é só dizer as novas idades.\n\n`;
    const vidas = Array(10).fill(0);
    for (const i of idades) vidas[faixaDe(i)]++;
    const v = planPrices(plano, vidas, {});
    const memoriaNova = { idades };
    if (v.minimo) return resposta(`O **${plano.nome}** é para grupos a partir de ${v.minimo} vidas (você passou ${plural(idades.length, "pessoa", "pessoas")}).`, { consultas: ["Cálculo de preço"], contexto, memoria: memoriaNova });
    if (v.maximo) return resposta(`O **${plano.nome}** é para grupos de até ${v.maximo} vidas (você passou ${plural(idades.length, "pessoa", "pessoas")}).`, { consultas: ["Cálculo de preço"], contexto, memoria: memoriaNova });
    if (v.semAdulto) return resposta(`O **${plano.nome}** não cota só menores de 18 anos: inclua alguém de 19 anos ou mais (você passou ${idades.join(", ")} anos).`, { consultas: ["Cálculo de preço"], contexto, memoria: memoriaNova });
    if (v.soFaixas) return resposta(`O **${plano.nome}** é só para ${v.soFaixas} (você passou ${idades.join(", ")} anos).`, { consultas: ["Cálculo de preço"], contexto, memoria: memoriaNova });
    const linhas = (v.linhas || []).map((l) => [`${l.faixa} anos`, l.n, l.enf != null ? moeda(Math.round(l.enf * l.n * 100) / 100) : "—", l.apto != null ? moeda(Math.round(l.apto * l.n * 100) / 100) : "—"]);
    linhas.push(["**Total**", idades.length, v.enf != null ? `**${moeda(v.enf)}**` : "—", v.apto != null ? `**${moeda(v.apto)}**` : "—"]);
    const iofE = comIof(plano.iof, v.enf), iofA = comIof(plano.iof, v.apto);
    if (iofE || iofA) {
      linhas.push([`IOF (${percentual(plano.iof)})`, "", iofE ? moeda(iofE.valor) : "—", iofA ? moeda(iofA.valor) : "—"]);
      linhas.push(["**Total com IOF**", "", iofE ? `**${moeda(iofE.total)}**` : "—", iofA ? `**${moeda(iofA.total)}**` : "—"]);
    }
    const extras = [v.tabelaVidas && `Preço da tabela de ${v.tabelaVidas}.`, plano.taxa && `Mais ${moeda(plano.taxa)} de taxa associativa por mês.`].filter(Boolean).join(" ");
    return resposta(`${lembrete}**${plano.nome}** para ${plural(idades.length, "pessoa", "pessoas")} (${idades.join(", ")} anos):\n\n${tabela(["Faixa", "Pessoas", "Enfermaria", "Apartamento"], linhas)}${extras ? `\n\n${extras}` : ""}\n\nPara comparar, pergunte por outro plano ("e no Amil Prata 30%?"): eu uso as mesmas idades.`, { consultas: ["Cálculo de preço"], contexto, memoria: memoriaNova });
  }

  // Planos com o mesmo nome (tabelas de entidades diferentes): a entidade ou o subtítulo, curto, separa um do outro.
  const curto = (x, n = 45) => (x.length > n ? `${x.slice(0, n - 1).trim()}…` : x);
  const distintivo = (p) => curto(String(p.entidades || "").split("\n")[0].trim() || String(p.subtitulo || "").trim());
  const nomeDistinto = (p, todos) => (todos.filter((x) => x.nome === p.nome).length > 1 && distintivo(p) ? `${p.nome} (${distintivo(p)})` : p.nome);

  // "uberlandia", "o parcial", "uebrlandia": as palavras da resposta que batem com o nome de um dos planos oferecidos.
  const PALAVRAS_VAZIAS = /^(do|da|de|dos|das|o|a|os|as|e|no|na|um|uma|plano|planos|esse|este|essa|esta|quero|ver|qual|o de|pf|cnpj)$/;
  function planosDaResposta(t, ids) {
    const palavras = t.split(" ").filter((w) => w.length >= 3 && !PALAVRAS_VAZIAS.test(w));
    if (!palavras.length || t.split(" ").length > 5) return [];
    const ps = ids.map((id) => banco.obterPlano(id)).filter(Boolean);
    const bate = (w, x) => x === w || (w.length >= 5 && x.length >= 5 && distancia(w, x) <= 2) || (w.length >= 4 && x.startsWith(w));
    const pontos = ps.map((p) => ({ p, n: palavras.filter((w) => normalizar(p.nome).split(/\s+/).some((x) => bate(w, x))).length }));
    const maior = Math.max(0, ...pontos.map((x) => x.n));
    return maior ? pontos.filter((x) => x.n === maior).map((x) => x.p) : [];
  }
  const listaNumerada = (ps, comTipo) => ps.map((p, i) => `${i + 1}. ${nomeDistinto(p, ps)}${comTipo ? ` (${p.categoria === "CNPJ" ? "CNPJ" : "PF"})` : ""}`).join("\n");

  /* ----- conversa guiada: as opções (botões) de cada resposta ----- */
  const op = (rotulo, texto = rotulo) => ({ rotulo, texto });
  const MENU = op("Menu", "menu");
  const operadorasAtivas = () => [...new Set(planosDoBanco().filter((p) => p.ativo !== false).map((p) => operadoraDe(p.nome)))];
  // O menu principal, pelo que o login pode usar.
  function menuPrincipal(req) {
    const o = [];
    const planos = vePlanos(req);
    if (planos) o.push(op("Fazer uma cotação", "quero fazer uma cotação"), op("Ver planos", "ver planos"));
    if (pode(req, "historico", "ver")) o.push(op("Minhas cotações", "cotações deste mês"));
    if (pode(req, "contratos", "ver")) o.push(op("Contratos", "contratos deste mês"));
    if (pode(req, "aceites", "ver")) o.push(op("Aceites", "aceites deste mês"));
    if (pode(req, "historico", "ver")) o.push(op("Resumo do mês", "resumo das cotações deste mês"));
    o.push(op("Procurar erros", "auditoria geral"), op("Como funciona o sistema", "como funciona o sistema"));
    return o;
  }
  const SEGUE = {
    contratos: [op("Contato pendente", "contratos com contato pendente"), op("Aguardando ativação", "contratos aguardando ativação"), op("Ativam este mês", "contratos que ativam este mês"), op("Resumo do mês", "resumo dos contratos deste mês")],
    cotacoes: [op("Em negociação", "cotações em negociação"), op("Vendidas", "cotações vendidas"), op("Deste mês", "cotações deste mês"), op("Resumo do mês", "resumo das cotações deste mês")],
    aceites: [op("Sem documentos", "aceites sem documentos"), op("Proposta não enviada", "aceites com proposta pendente"), op("Deste mês", "aceites deste mês")],
  };
  // O que dá para fazer depois desta resposta: escolher da lista, responder a pergunta ou seguir o assunto.
  function opcoesDaResposta(req, r, assunto, pergunta) {
    if (r.acaoId) return [];
    const e = r.estado ?? {};
    let o = [];
    if (e.aguardando === "categoria") o = [op("Adesão", "adesão"), op("CNPJ", "cnpj")];
    else if (e.aguardando === "escolha") return [];
    else if (e.aguardando === "plano" && e.ids?.length && e.ids.length <= 12) {
      const ps = e.ids.map((id) => banco.obterPlano(id)).filter(Boolean);
      o = ps.map((p, i) => op(curto(nomeDistinto(p, ps), 70), String(i + 1)));
    } else if (e.aguardando === "plano" && e.ids?.length) {
      if (/Para CNPJ, diga/.test(r.texto)) o.push(op("Ver CNPJ", "cnpj"));
      if (/Para adesão, diga/.test(r.texto)) o.push(op("Ver adesão", "adesão"));
      o.push(op("Outra operadora", "outra operadora"));
    } else if (e.aguardando === "plano") o = operadorasAtivas().map((x) => op(x));
    else if (r.contexto?.tipo === "plano" && r.contexto.planoId) {
      const p = banco.obterPlano(r.contexto.planoId);
      const n = p ? normalizar(p.nome) : "";
      if (p) o = [op("Carências", `carencias do ${n}`), op("Coparticipação", `coparticipacao do ${n}`), op("Rede", `rede do ${n}`), op(r.contexto.preco ? "Outras idades" : "Calcular preço", r.contexto.preco ? `preco do ${n}` : `preco do ${n}`), op("Outra operadora", "outra operadora")];
      if (r.contexto.preco) o = o.filter((x) => x.rotulo !== "Outras idades");
    } else if (assunto === "planos" && !r.estado?.aguardando) o = operadorasAtivas().slice(0, 8).map((x) => op(`Planos da ${x}`, `planos da ${normalizar(x)}`));
    else if (SEGUE[assunto]) o = [...SEGUE[assunto]];
    if (r.consultas?.includes("Conhecimento do sistema")) {
      const AGORA = [[/Nova Cotação|cotaç/i, op("Fazer uma cotação agora", "quero fazer uma cotação"), "planos"], [/Contratos Vendidos/, op("Ver contratos", "contratos deste mês"), "contratos"], [/Aceites/, op("Ver aceites", "aceites deste mês"), "aceites"], [/Histórico/, op("Ver cotações", "cotações deste mês"), "historico"]];
      for (const [re, botao, tela] of AGORA) if (re.test(r.texto) && (tela === "planos" ? vePlanos(req) : pode(req, tela, "ver"))) o.push(botao);
    }
    if (e.aguardando === "idades") return [MENU];
    if (r.comCaminho) o.push(op("Como vejo na tela?", "como vejo?"));
    if (r.semResposta || r.menu) o = menuPrincipal(req);
    else o.push(MENU);
    const dito = normalizar(pergunta);
    return o.filter((x) => normalizar(x.texto) !== dito).slice(0, 12);
  }

  // Tipo pedido: "adesão/PF" ou "CNPJ". Sem ele: se algum plano CNPJ da operadora aceita as vidas (vidas mínimas de cada plano), pergunta; senão, adesão.
  const categoriaDoTexto = (t) => (/\bcnpj\b|empresa|\bpme\b|\bmei\b/.test(t) ? "CNPJ" : /adesao|\bpf\b|pessoa fisica|individual|familiar/.test(t) ? "PF" : "");

  // "Preço da SulAmérica para 18 e 45": o total de cada plano da operadora, do mais barato ao mais caro.
  function cotarOperadora(req, t, operadora, memoria = {}, categoriaPedida = "") {
    if (!vePlanos(req)) return resposta(semAcesso("Tabelas de Valores"));
    const ditas = idadesDoTexto(t);
    const idades = ditas.length ? ditas : memoria.idades ?? [];
    const nomeOp = operadoraDe(operadora);
    if (!idades.length) return resposta(`Para cotar na **${nomeOp}**, diga as idades das pessoas, por exemplo: "35, 32 e 7 anos".`, { estado: { aguardando: "idades", operadora, categoria: categoriaPedida || categoriaDoTexto(t) } });
    const memoriaNova = { idades };
    let categoria = categoriaPedida || categoriaDoTexto(t);
    const daOperadora = planosDoBanco().filter((p) => p.ativo !== false && normalizar(operadoraDe(p.nome)) === operadora);
    const cnpjs = daOperadora.filter((p) => p.categoria === "CNPJ");
    const minimoDoCnpj = (p) => p.vidasMinimas || 3; // CNPJ é a partir de 3 vidas, ou do mínimo cadastrado no plano
    const cnpjAceita = cnpjs.some((p) => minimoDoCnpj(p) <= idades.length);
    const temAdesao = daOperadora.some((p) => p.categoria !== "CNPJ");
    if (!categoria && !(cnpjAceita && temAdesao)) categoria = cnpjAceita ? "CNPJ" : "PF";
    if (!categoria) {
      return resposta(`São ${plural(idades.length, "vida", "vidas")} (${idades.join(", ")} anos). A cotação é **adesão** (pessoa física) ou **CNPJ**?`, { estado: { aguardando: "categoria", operadora }, memoria: memoriaNova });
    }
    const minimoCnpj = Math.min(...cnpjs.map(minimoDoCnpj));
    if (categoria === "CNPJ" && cnpjs.length && !cnpjAceita) return resposta(`Os planos CNPJ da ${nomeOp} são a partir de ${plural(minimoCnpj, "vida", "vidas")}, e você passou ${plural(idades.length, "pessoa", "pessoas")}. Para ${idades.length === 1 ? "ela" : "elas"}, a cotação é por **adesão**: peça "preço da ${nomeOp} por adesão".`, { memoria: memoriaNova });
    const vidas = Array(10).fill(0);
    for (const i of idades) vidas[faixaDe(i)]++;
    const planos = daOperadora.filter((p) => (categoria === "CNPJ" ? p.categoria === "CNPJ" && minimoDoCnpj(p) <= idades.length : p.categoria !== "CNPJ"));
    const comIofOuNao = (p, v) => (v == null ? null : comIof(p.iof, v)?.total ?? v);
    const linhas = planos.map((p) => ({ p, v: planPrices(p, vidas, {}) }))
      .filter(({ v }) => !v.minimo && !v.maximo && (v.enf != null || v.apto != null))
      .map(({ p, v }) => ({ p, enf: comIofOuNao(p, v.enf), apto: comIofOuNao(p, v.apto) }))
      .sort((a, b) => (a.enf ?? a.apto) - (b.enf ?? b.apto));
    const rotuloTipo = categoria === "CNPJ" ? "CNPJ" : "adesão";
    const estado = { aguardando: "plano", operadora, categoria, ids: linhas.slice(0, LINHAS_POR_TABELA).map((x) => x.p.id) };
    if (!linhas.length) return resposta(`Não encontrei planos ${rotuloTipo} da ${nomeOp} com preço para ${plural(idades.length, "pessoa", "pessoas")} (${idades.join(", ")} anos).`, { consultas: ["Cálculo de preço"], memoria: memoriaNova });
    const temIof = linhas.some((x) => x.p.iof), temTaxa = linhas.some((x) => x.p.taxa);
    const tabelaPrecos = tabela(["#", "Plano", "Enfermaria", "Apartamento"], linhas.slice(0, LINHAS_POR_TABELA).map((x, i) => [i + 1, nomeDistinto(x.p, linhas.map((y) => y.p)), x.enf != null ? moeda(x.enf) : "—", x.apto != null ? moeda(x.apto) : "—"]));
    const notas = [temIof && "Valores já com IOF.", temTaxa && "Alguns planos cobram taxa associativa à parte.", linhas.length > LINHAS_POR_TABELA && `Mostrei os ${LINHAS_POR_TABELA} mais baratos de ${linhas.length}.`].filter(Boolean).join(" ");
    const outro = categoria === "PF" && cnpjAceita ? ' Para CNPJ, diga "cnpj".' : categoria === "CNPJ" && temAdesao ? ' Para adesão, diga "adesão".' : "";
    return resposta(`**${nomeOp} · ${rotuloTipo}** para ${plural(idades.length, "pessoa", "pessoas")} (${idades.join(", ")} anos), total por mês, do mais barato ao mais caro:\n\n${tabelaPrecos}${notas ? `\n\n${notas}` : ""}\n\nPara ver um plano faixa a faixa, responda com o número ou o nome dele.${outro}`, { consultas: ["Cálculo de preço"], estado, memoria: memoriaNova });
  }

  /* ----- relatórios ----- */
  function relatorio(req, t, periodo) {
    const entidade = entidadeDoRelatorio(t);
    const titulo = periodo ? ` ${periodo.nome}` : "";
    const contagem = (itens, chave) => Object.entries(itens.reduce((m, x) => ((m[chave(x)] = (m[chave(x)] || 0) + 1), m), {})).sort((a, b) => b[1] - a[1]);
    if (entidade === "contratos") {
      const r = consultas.contratos(req, { periodo });
      if (r.erro) return resposta(r.erro);
      const ks = r.itens, total = Math.round(ks.reduce((s, k) => s + k.valor, 0) * 100) / 100;
      if (!ks.length) return resposta(`Nenhum contrato${titulo}.`, { consultas: ["Contratos Vendidos"] });
      const porPlano = Object.values(ks.reduce((m, k) => { (m[k.plano] ??= { plano: k.plano, n: 0, v: 0 }).n++; m[k.plano].v += k.valor; return m; }, {})).sort((a, b) => b.v - a.v);
      const pendentes = ks.filter((k) => !k.contatoEm && k.ativacao <= hoje()).length;
      return resposta(`**Resumo dos contratos${titulo}**\n\n- Contratos: **${ks.length}**\n- Valor mensal: **${moeda(total)}**\n- Ticket médio: **${moeda(Math.round((total / ks.length) * 100) / 100)}**\n- Já ativos sem contato registrado: **${pendentes}**\n\n${tabela(["Plano", "Contratos", "Valor mensal"], porPlano.map((p) => [p.plano, p.n, moeda(Math.round(p.v * 100) / 100)]))}`, { consultas: ["Contratos Vendidos"] });
    }
    if (entidade === "aceites") {
      const r = consultas.aceites(req);
      if (r.erro) return resposta(r.erro);
      const as = r.itens.filter((a) => entre(a.aceitoEm || a.criadoEm, periodo?.de, periodo?.ate));
      if (!as.length) return resposta(`Nenhum aceite${titulo}.`, { consultas: ["Aceites"] });
      const emContratos = as.filter((a) => a.contratoId && banco.obterContrato(a.contratoId)).length;
      return resposta(`**Resumo dos aceites${titulo}**\n\n- Aceites: **${as.length}**\n- Com documentos concluídos: **${as.filter((a) => a.docsConcluidoEm).length}**\n- Com proposta enviada à operadora: **${as.filter((a) => a.propostaEnviadaEm).length}**\n- Já em Contratos Vendidos: **${emContratos}**\n\n${tabela(["Plano", "Aceites"], contagem(as, (a) => a.dados?.plano?.nome || "—").slice(0, 15))}`, { consultas: ["Aceites"] });
    }
    const r = consultas.cotacoes(req, { periodo });
    if (r.erro) return resposta(r.erro);
    const cs = r.itens;
    if (!cs.length) return resposta(`Nenhuma cotação${titulo}.`, { consultas: ["Histórico de cotações"] });
    const vendidas = cs.filter((c) => c.status === "Vendida").length;
    const porSituacao = contagem(cs, (c) => c.status);
    const planosMais = contagem(cs.flatMap((c) => c.planos), (p) => p.nome).slice(0, 10);
    return resposta(`**Resumo das cotações${titulo}**\n\n- Cotações: **${cs.length}** (${cs.filter((c) => c.tipo === "CNPJ").length} CNPJ e ${cs.filter((c) => c.tipo !== "CNPJ").length} pessoa física)\n- Vendidas: **${vendidas}** (conversão de **${brl((vendidas / cs.length) * 100)}%**)\n\n${tabela(["Situação", "Cotações"], porSituacao)}\n\n**Planos mais cotados**\n\n${tabela(["Plano", "Vezes"], planosMais)}`, { consultas: ["Histórico de cotações"] });
  }

  /* ----- auditoria ----- */
  function auditarArea(req, area) {
    const problemas = [];
    const achado = (tipo, como, registros, colunas) => { if (registros.length) problemas.push({ tipo, como, registros, colunas }); };
    const hojeIso = hoje();
    const diasAtras = (n) => { const d = new Date(`${hojeIso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
    const todosPlanos = planosDoBanco();
    const nomesDePlanos = new Set(todosPlanos.map((p) => normalizar(p.nome)));
    const idsDePlanos = new Set(todosPlanos.map((p) => p.id));
    if (area === "cotacoes") {
      if (!pode(req, "historico", "ver")) return { erro: semAcesso("Histórico") };
      const cs = cotacoes(req, {});
      const col = ["Cliente", "Telefone", "Data", "Situação"], r = (c) => [c.cliente, fone(c.fone), dataBR(c.criadoEm), c.status];
      achado("Telefone incompleto (menos de 10 dígitos)", "Reabra a cotação pelo Histórico e corrija o WhatsApp.", cs.filter((c) => soDigitos(c.fone).length < 10).map(r), col);
      achado("Cotação sem nome do cliente", "Reabra a cotação pelo Histórico e informe o nome.", cs.filter((c) => !String(c.cliente || "").trim()).map(r), col);
      const porFone = Object.values(cs.reduce((m, c) => ((m[c.fone] ??= []).push(c), m), {})).filter((g) => g.length > 1);
      achado("Mesmo cliente com várias cotações (mesmo telefone)", "Confira se são repetidas; as que não servem podem ser excluídas no Histórico.", porFone.map((g) => [g[0].cliente, fone(g[0].fone), `${g.length} cotações`, ""]), ["Cliente", "Telefone", "Cotações", ""]);
      achado("Vendida sem contrato em Contratos Vendidos", "Use Vender no Histórico para cadastrar o contrato, ou ajuste a situação.", cs.filter((c) => c.status === "Vendida" && !c.emContratos).map(r), col);
      achado("Em Negociação parada há mais de 30 dias", "Retome o contato com o cliente ou mude a situação para Negativa.", cs.filter((c) => c.status === "Em Negociação" && dataISO(c.criadoEm) < diasAtras(30)).map(r), col);
      achado("Plano da cotação não existe mais no cadastro", "Refaça a cotação com um plano atual, se o cliente ainda tiver interesse.", cs.filter((c) => c.planos.some((p) => p.id && !idsDePlanos.has(p.id))).map(r), col);
      achado("Cotação sem nenhum valor", "Reabra a cotação e confira os beneficiários e os planos.", cs.filter((c) => c.planos.length && c.planos.every((p) => p.enf == null && p.apto == null)).map(r), col);
      return { titulo: "Cotações", analisados: cs.length, problemas };
    }
    if (area === "contratos") {
      if (!pode(req, "contratos", "ver")) return { erro: semAcesso("Contratos Vendidos") };
      const ks = contratos(req);
      const col = ["Cliente", "Telefone", "Plano", "Valor", "Ativação"], r = (k) => [k.nome, fone(k.fone), k.plano, moeda(k.valor), dataBR(k.ativacao)];
      achado("Telefone incompleto (menos de 10 dígitos)", "Edite o contrato em Contratos Vendidos.", ks.filter((k) => soDigitos(k.fone).length < 10).map(r), col);
      achado("Sem e-mail do cliente", "Peça o e-mail ao cliente e edite o contrato (é opcional, mas ajuda no pós-venda).", ks.filter((k) => !k.email).map(r), col);
      achado("Valor fora do padrão (até R$ 50,00 ou acima de R$ 50.000,00)", "Confira o valor mensal do contrato.", ks.filter((k) => k.valor <= 50 || k.valor > 50_000).map(r), col);
      achado("Plano que não está no cadastro de planos", "Confira o nome do plano no contrato (pode ser um plano antigo ou digitado à mão).", ks.filter((k) => !nomesDePlanos.has(normalizar(k.plano))).map(r), col);
      const porFone = Object.values(ks.reduce((m, k) => ((m[k.fone] ??= []).push(k), m), {})).filter((g) => g.length > 1);
      achado("Mesmo telefone em mais de um contrato", "Confira se o contrato foi cadastrado duas vezes.", porFone.map((g) => [g.map((k) => k.nome).join(", "), fone(g[0].fone), `${g.length} contratos`, "", ""]), ["Clientes", "Telefone", "Contratos", "", ""]);
      achado("Plano já ativo e contato com o cliente não registrado", "Entre em contato com o cliente e marque o contato em Contratos Vendidos.", ks.filter((k) => !k.contatoEm && k.ativacao <= hojeIso).map(r), col);
      achado("Ativação mais de 1 ano no futuro", "Confira a data de ativação.", ks.filter((k) => k.ativacao > diasAtras(-365)).map(r), col);
      return { titulo: "Contratos", analisados: ks.length, problemas };
    }
    if (area === "aceites") {
      if (!pode(req, "aceites", "ver")) return { erro: semAcesso("Aceites") };
      const as = aceites(req);
      const col = ["Cliente", "Telefone", "Plano", "Aceito em"], r = (a) => [a.dados?.cliente || "", fone(a.fone), a.dados?.plano?.nome || "", dataBR(a.aceitoEm)];
      achado("Aceito há mais de 7 dias sem os documentos concluídos", "Cobre os documentos do cliente (o link de envio está na tela Aceites).", as.filter((a) => a.aceitoEm && !a.docsConcluidoEm && dataISO(a.aceitoEm) < diasAtras(7)).map(r), col);
      achado("Documentos concluídos e proposta ainda não enviada à operadora", "Envie a proposta e marque como enviada em Aceites.", as.filter((a) => a.docsConcluidoEm && !a.propostaEnviadaEm).map(r), col);
      achado("Proposta enviada e cliente fora de Contratos Vendidos", "Cadastre o contrato pela tela Aceites.", as.filter((a) => a.propostaEnviadaEm && !(a.contratoId && banco.obterContrato(a.contratoId))).map(r), col);
      return { titulo: "Aceites", analisados: as.length, problemas };
    }
    if (area === "planos") {
      if (!pode(req, "planos", "ver")) return { erro: semAcesso("Tabelas de Valores") };
      const ps = todosPlanos.filter((p) => p.ativo !== false);
      const col = ["Plano", "Tipo"], r = (p) => [p.nome, p.categoria];
      const temFaixas = (p) => [p.faixasEnf, p.faixasApto].some((f) => Array.isArray(f) && f.some((x) => x != null));
      const buraco = (f) => Array.isArray(f) && f.some((x) => x != null) && f.some((x) => x == null);
      achado("Sem área de comercialização", "Preencha a área em Tabelas de Valores (sem ela o plano aparece em todas as cidades).", ps.filter((p) => !lerArea(p.areaComercializacao).estados.length).map(r), col);
      achado("Sem preço (nenhuma faixa e nenhum valor fixo)", "Preencha os preços em Tabelas de Valores.", ps.filter((p) => !temFaixas(p) && p.enfermaria == null && p.apartamento == null).map(r), col);
      achado("Faixa etária sem valor no meio da tabela", "Complete as faixas vazias (ou confirme que a acomodação não é oferecida).", ps.filter((p) => buraco(p.faixasEnf) || buraco(p.faixasApto)).map(r), col);
      achado("Sem rede credenciada", "Preencha a rede em Tabelas de Valores.", ps.filter((p) => !String(p.rede || "").trim()).map(r), col);
      achado("Sem tabela de carências", "Preencha as carências em Tabelas de Valores.", ps.filter((p) => !String(p.carenciaTabela || "").trim() && !p.imgCarencia).map(r), col);
      achado("CNPJ com administradora ou entidades", "Plano CNPJ não tem administradora: apague os campos em Tabelas de Valores.", ps.filter((p) => p.categoria === "CNPJ" && (p.administradora || p.entidades)).map(r), col);
      return { titulo: "Planos", analisados: ps.length, problemas };
    }
    return null;
  }

  function auditoria(req, t) {
    const pedidas = ["cotacoes", "contratos", "aceites", "planos"].filter((a) => ({ cotacoes: /cota[cç]|historico/, contratos: /contrat/, aceites: /aceit/, planos: /plano/ })[a].test(t));
    const areas = pedidas.length ? pedidas : ["cotacoes", "contratos", "aceites", "planos"];
    const partes = [];
    const consultasFeitas = [];
    for (const area of areas) {
      const r = auditarArea(req, area);
      if (r.erro) { if (pedidas.length) partes.push(r.erro); continue; }
      consultasFeitas.push(`Auditoria de ${r.titulo.toLowerCase()}`);
      if (!r.problemas.length) { partes.push(`**${r.titulo}**: analisei ${r.analisados} e não encontrei problemas.`); continue; }
      partes.push(`**${r.titulo}**: analisei ${r.analisados} e encontrei ${plural(r.problemas.length, "tipo de problema", "tipos de problema")}.`);
      for (const p of r.problemas) {
        partes.push(`**${p.tipo}** (${p.registros.length})\n\n${p.como}\n\n${tabela(p.colunas.filter(Boolean), p.registros.slice(0, 15).map((l) => l.slice(0, p.colunas.filter(Boolean).length)))}${p.registros.length > 15 ? `\n\nE mais ${p.registros.length - 15}.` : ""}`);
      }
    }
    return resposta(partes.join("\n\n") || "Não há o que auditar com o seu acesso.", { consultas: consultasFeitas });
  }

  /* ----- onde ver na tela ----- */
  // O caminho no sistema para o que o usuário pediu (ou para a lista que o assistente acabou de mostrar).
  // Vai no fim de toda resposta com dados e responde "como vejo isso?".
  function listaDePassos(tipo, t, periodo) {
    const situacao = situacaoDoTexto(t);
    const p = [];
    if (tipo === "cotacoes") {
      p.push("Abra **Histórico** no menu.");
      if (situacao) p.push(`Clique no card **${situacao}**, no topo: a lista mostra só os clientes nessa situação.`);
      if (periodo) p.push("Em **Mês** (e **Dia**, se quiser), escolha o período.");
      if (/\d{8,}/.test(soDigitos(t))) p.push("Em **Buscar**, digite o telefone.");
      if (!situacao && !periodo) p.push("Use os **cards** do topo (Enviada, Em Negociação, Vendida, Negativa), o **Mês** e o **Buscar** para filtrar.");
      p.push("O **olho** da linha abre todas as cotações do cliente.");
      if (situacao === "Vendida") p.push("As vendas também ficam em **Contratos Vendidos**, com a data de ativação.");
    } else if (tipo === "contratos") {
      const card = /contato (pendente|a fazer)|entrar em contato|sem contato/.test(t) ? "Entrar em contato" : /aguard|ainda nao ativ|vao ativar|para ativar|a ativar|falta(m)? ativar/.test(t) ? "Aguardando ativação" : /contato feito/.test(t) ? "Contato feito" : null;
      p.push("Abra **Contratos Vendidos** no menu.");
      if (/ativac|ativa\b|ativou/.test(t) && !card) {
        p.push("Em **Mês de ativação**, no topo, escolha **Todos os meses** (ou o mês, se souber).");
        p.push("Ache o cliente na lista: a data fica na coluna **Ativação**. Clicar no título da coluna ordena por data.");
      } else if (card) {
        p.push(`Clique no card **${card}**.`);
        p.push("Em **Mês de ativação**, no topo, escolha o mês (ou **Todos os meses**).");
      } else {
        p.push("Em **Mês de ativação**, no topo, escolha o mês.");
        p.push("Os cards (Entrar em contato, Aguardando ativação, Contato feito) filtram a lista.");
      }
    } else if (tipo === "aceites") {
      p.push("Abra **Aceites** no menu.");
      p.push("Os cards do topo são as etapas (Pedir documentos, Lista no WhatsApp, Recebendo, Recebidos, Proposta enviada): clique para filtrar.");
      p.push("**Mês** e **Buscar** acham pelo mês do aceite, nome, telefone ou plano.");
      p.push("O ícone de documentos da linha mostra os arquivos que o cliente enviou.");
    } else if (tipo === "preco") {
      p.push("Abra **Nova Cotação**.");
      p.push("Preencha nome e WhatsApp do cliente, escolha o tipo e a cidade.");
      p.push("Informe as pessoas em cada faixa etária e marque o plano: o total aparece na hora.");
    } else if (tipo === "planos") {
      p.push("Abra **Tabelas de Valores** no menu.");
      p.push("Escolha **Pessoa física** ou **CNPJ** e clique no plano: aparecem os preços, as carências, a coparticipação, a rede e a área de comercialização.");
    } else return null;
    return p;
  }
  function passosNaTela(tipo, t, periodo) {
    const p = listaDePassos(tipo, t, periodo);
    return p ? p.map((x, i) => `${i + 1}. ${x}`).join("\n") : null;
  }
  // O caminho em uma linha, no fim das respostas com dados: os dois primeiros passos ("abra X → clique em Y").
  function caminhoCurto(tipo, t, periodo) {
    const p = listaDePassos(tipo, t, periodo);
    if (!p) return null;
    return p.slice(0, 2).map((x) => x.split(/:\s/)[0].replace(/\.$/, "").replace(/^./, (l) => l.toLowerCase())).join(" → ");
  }
  function ondeVer(tipo, t, periodo) {
    const passos = passosNaTela(tipo, t, periodo);
    const DICAS = {
      contratos: 'Ou pergunte aqui mesmo, com o nome do cliente: "contrato da Maria" mostra o plano, o valor e a data de ativação.',
      cotacoes: 'Ou pergunte aqui mesmo: "cotações da Maria" ou "cotações vendidas deste mês".',
      aceites: 'Ou pergunte aqui mesmo: "aceites da Maria" ou "aceites sem documentos".',
      preco: 'Ou pergunte aqui mesmo: "preço do Plamedh para 35, 32 e 7 anos".',
      planos: 'Ou pergunte aqui mesmo: "carências do Plamedh" ou "rede do Plam Saúde em Uberaba".',
    };
    return passos ? resposta(`Para ver no sistema:\n\n${passos}${DICAS[tipo] ? `\n\n${DICAS[tipo]}` : ""}`, { consultas: ["Conhecimento do sistema"] }) : resposta('Ver o quê? Diga junto, por exemplo: "onde vejo as cotações vendidas?".');
  }
  // O assunto de uma resposta (para "como vejo isso?" logo depois), pelo que ela consultou.
  const ASSUNTO_DA_CONSULTA = { "Histórico de cotações": "cotacoes", "Contratos Vendidos": "contratos", Aceites: "aceites", "Cálculo de preço": "preco", "Detalhes do plano": "planos", "Tabelas de Valores": "planos", "Planos e Valores": "planos" };

  /* ----- dúvidas de uso ----- */
  // Primeiro, as respostas prontas (curtas, em passos). Sem uma pronta, o manual: só as frases que tratam
  // do pedido, nunca a seção inteira, e onde ler o resto.
  function ajuda(t) {
    const tema = temaDoPedido(t);
    if (tema) return resposta(tema.resposta, { consultas: ["Conhecimento do sistema"] });
    // Raiz: "filtro" e "filtra" se encontram; "mensalidade" e "mensagem" não se confundem.
    const raiz = (p) => p.slice(0, p.length > 6 ? 6 : 5);
    const GENERICAS = /^(funcion|fazer|faco|faz|usar|uso|serve|aconte|sistem|cotador|tela|telas|fica|ficam|consig|posso)/;
    const ps = [...new Set([...palavras(t), ...(/\bdia\b/.test(t) && !/bom dia/.test(t) ? ["dia"] : [])].filter((p) => p.length >= 3 && !GENERICAS.test(p)).map(raiz))];
    if (!ps.length || !secoes.length) return null;
    const pontuadas = secoes.map((s) => {
      const tit = palavras(s.titulo).map(raiz), txt = palavras(s.texto).map(raiz);
      return { s, pontos: ps.reduce((n, p) => n + (tit.includes(p) ? 4 : 0) + Math.min(3, txt.filter((x) => x === p).length), 0) };
    }).sort((a, b) => b.pontos - a.pontos);
    if (!pontuadas[0] || pontuadas[0].pontos < 2) return null;
    const secao = pontuadas[0].s;
    const limpar = (f) => f.replace(/^-\s*/, "").replace(/\s+([:;,.!?)])/g, "$1").replace(/\(\s+/g, "(").trim();
    const frases = secao.texto.split("\n").map(limpar).filter((f) => f.length > 25 && !/^exemplo/i.test(f));
    const escolhidas = frases
      .map((f, i) => ({ f, i, pontos: ps.filter((p) => palavras(f).map(raiz).includes(p)).length }))
      .filter((x) => x.pontos > 0)
      .sort((a, b) => b.pontos - a.pontos || a.i - b.i)
      .slice(0, 3)
      .sort((a, b) => a.i - b.i)
      .map((x) => (x.f.length > 320 ? `${x.f.slice(0, 320).replace(/\s+\S*$/, "")}…` : x.f));
    if (!escolhidas.length) return null;
    const onde = secao.titulo.replace(/ › /g, " > ");
    return resposta(`Sobre isso (${onde}):\n\n${escolhidas.map((f) => `- ${f}`).join("\n")}`, { consultas: ["Conhecimento do sistema"], fraca: true });
  }

  /* ----- ações (só propostas; o usuário confirma) ----- */
  function proporAcao(req, conversa, p) {
    const usuarioId = req.usuario?.id ?? "";
    const acao = banco.criarAcaoAssistente({ usuarioId, conversaId: conversa.id, ...p });
    banco.registrarAssistente({ usuarioId, conversaId: conversa.id, tipo: "acao_proposta", detalhe: { acao: acao.id, tipo: p.tipo, resumo: p.resumo } });
    return acao;
  }
  const naoPodeAgir = "O seu login não tem permissão para o assistente fazer alterações.";

  // Um só registro citado segue; vários viram uma lista numerada para o usuário escolher na próxima mensagem.
  function escolherUm(candidatos, rotulo, pedido, oQue, qual = "deles") {
    if (candidatos.length === 1) return { escolhido: candidatos[0] };
    if (!candidatos.length) return { resposta: resposta(`Não encontrei ${oQue} com esse nome ou telefone. Diga o nome do cliente como está no cadastro, ou o telefone.`) };
    const lista = candidatos.slice(0, 9);
    return {
      resposta: resposta(`Encontrei ${candidatos.length} ${oQue === "cotação" ? "cotações" : `${oQue}s`}. Qual ${qual}?\n\n${lista.map((c, i) => `${i + 1}. ${rotulo(c)}`).join("\n")}\n\nResponda com o número.`,
        { estado: { aguardando: "escolha", pedido, ids: lista.map((c) => c.id) } }),
    };
  }

  function acaoSituacao(req, conversa, t, idEscolhido) {
    if (!pode(req, "assistente", "editar")) return resposta(naoPodeAgir);
    if (!pode(req, "historico", "editar")) return resposta(semAcesso("Histórico (alterar)"));
    const situacao = situacaoDoTexto(t.replace(/cota[cç](ao|oes)\s+(enviada|vendida)s?/, "cotação"));
    if (!situacao) return resposta("Para qual situação? Pode ser **Enviada**, **Em Negociação** ou **Negativa**.");
    if (situacao === "Vendida") return resposta("Para marcar uma cotação como **Vendida**, use o botão **Vender** no Histórico: a venda pede o plano, o valor e a data de ativação para criar o contrato.");
    const todas = cotacoes(req, {});
    let alvo = idEscolhido ? todas.filter((c) => c.id === idEscolhido) : candidatosPorNome(t.replace(/negocia\w*|negativ\w*|enviad\w*/g, ""), todas, (c) => c.cliente, (c) => c.fone);
    const doContexto = !idEscolhido && !alvo.length && idsDoContexto(conversa, "cotacoes", t);
    if (doContexto) alvo = todas.filter((c) => doContexto.includes(c.id));
    const e = escolherUm(alvo, (c) => `${c.cliente} — ${dataBR(c.criadoEm)} — ${c.planos.map((p) => p.nome).join(", ")} (${c.status})`, { tipo: "situacao", texto: t }, "cotação", "delas");
    if (!e.escolhido) return e.resposta;
    const c = e.escolhido;
    if (c.status === situacao) return resposta(`A cotação de ${c.cliente} já está como **${situacao}**.`);
    if (c.contratoDaVenda && !pode(req, "contratos", "editar")) return resposta("Tirar de Vendida apaga o contrato desta venda em Contratos Vendidos, e o seu login não altera contratos.");
    const aviso = c.status === "Vendida" && c.contratoDaVenda ? " O contrato desta venda sai de Contratos Vendidos." : "";
    const acao = proporAcao(req, conversa, {
      tipo: "mudar_situacao_cotacao",
      resumo: `Mudar a situação da cotação de ${c.cliente} (${dataBR(c.criadoEm)}) de ${c.status} para ${situacao}.${aviso}`,
      requisicao: { metodo: "PATCH", url: `/api/cotacoes/${encodeURIComponent(c.id)}`, corpo: { status: situacao } },
    });
    return resposta("Deixei a mudança pronta. Confira e clique em **Confirmar** para aplicar.", { acaoId: acao.id, consultas: ["Histórico de cotações"] });
  }

  function contratoAlvo(req, conversa, t, idEscolhido, pedido) {
    const todos = contratos(req);
    let alvo = idEscolhido ? todos.filter((k) => k.id === idEscolhido) : candidatosPorNome(t, todos, (k) => k.nome, (k) => k.fone);
    const doContexto = !idEscolhido && !alvo.length && idsDoContexto(conversa, "contratos", pedido.texto);
    if (doContexto) alvo = todos.filter((k) => doContexto.includes(k.id));
    return escolherUm(alvo, (k) => `${k.nome} — ${k.plano} — ativação ${dataBR(k.ativacao)}`, pedido, "contrato");
  }

  function acaoContato(req, conversa, t, idEscolhido) {
    if (!pode(req, "assistente", "editar")) return resposta(naoPodeAgir);
    if (!pode(req, "contratos", "editar")) return resposta(semAcesso("Contratos Vendidos (alterar)"));
    const feito = !tem(t, /desmarc|nao (foi )?feito|tirar o contato|ainda nao/);
    const e = contratoAlvo(req, conversa, t.replace(/contato|contrato|marc\w*|feito|registr\w*/g, ""), idEscolhido, { tipo: "contato", texto: t });
    if (!e.escolhido) return e.resposta;
    const k = e.escolhido;
    if (!!k.contatoEm === feito) return resposta(feito ? `O contato com ${k.nome} já está marcado como feito.` : `O contato com ${k.nome} já está desmarcado.`);
    const acao = proporAcao(req, conversa, {
      tipo: "marcar_contato_contrato",
      resumo: `${feito ? "Marcar" : "Desmarcar"} o contato com ${k.nome} (${k.plano}, ativação ${dataBR(k.ativacao)}) como feito.`,
      requisicao: { metodo: "PATCH", url: `/api/contratos/${encodeURIComponent(k.id)}/contato`, corpo: { feito } },
    });
    return resposta("Deixei pronto. Clique em **Confirmar** para aplicar.", { acaoId: acao.id, consultas: ["Contratos Vendidos"] });
  }

  // "troca o e-mail do contrato do João para joao@x.com", "corrige o valor da Maria para 412,50".
  const CAMPOS = [
    { campo: "email", padrao: /e-?mail/, rotulo: "e-mail" },
    { campo: "fone", padrao: /telefone|\bfone\b|whats|celular|numero/, rotulo: "telefone" },
    { campo: "valor", padrao: /valor|mensalidade|preco/, rotulo: "valor" },
    { campo: "ativacao", padrao: /ativac|data/, rotulo: "ativação" },
    { campo: "plano", padrao: /\bplano\b/, rotulo: "plano" },
    { campo: "nome", padrao: /\bnome\b/, rotulo: "nome" },
  ];
  function acaoAtualizarContrato(req, conversa, t, original, idEscolhido, campoPedido, valorPedido) {
    if (!pode(req, "assistente", "editar")) return resposta(naoPodeAgir);
    if (!pode(req, "contratos", "editar")) return resposta(semAcesso("Contratos Vendidos (alterar)"));
    const campo = campoPedido ?? CAMPOS.find((c) => c.padrao.test(t))?.campo;
    const valorTexto = valorPedido ?? /\bpara\s+(.+)$/i.exec(original)?.[1]?.trim().replace(/[.!]+$/, "");
    if (!campo || !valorTexto) return resposta('Diga o que corrigir e o novo valor, por exemplo: "troca o e-mail do contrato do João para joao@exemplo.com".');
    const antesDoPara = t.split(/\bpara\b/)[0].replace(/troc\w*|corrig\w*|corrij\w*|alter\w*|atualiz\w*|mud\w*|contrato|e-?mail|telefone|valor|ativac\w*|data|plano|nome/g, "");
    const e = contratoAlvo(req, conversa, antesDoPara, idEscolhido, { tipo: "contrato", texto: t, original, campo, valor: valorTexto });
    if (!e.escolhido) return e.resposta;
    const k = e.escolhido;
    const atual = { nome: k.nome, fone: k.fone, email: k.email || "", plano: k.plano, valor: k.valor, ativacao: k.ativacao };
    const novo = { ...atual };
    if (campo === "valor") novo.valor = parseBRL(valorTexto.replace(/r\$\s*/i, ""));
    else if (campo === "ativacao") {
      const d = /(\d{1,2})\/(\d{1,2})\/(\d{2,4})/.exec(valorTexto);
      novo.ativacao = d ? `${d[3].length === 2 ? `20${d[3]}` : d[3]}-${d[2].padStart(2, "0")}-${d[1].padStart(2, "0")}` : valorTexto;
    } else if (campo === "email") novo.email = /[^\s]+@[^\s]+/.exec(valorTexto)?.[0] ?? valorTexto;
    else novo[campo] = valorTexto;
    let corpo;
    try {
      corpo = validarContrato(novo); // a mesma validação da rota, antes de propor
    } catch (erro) {
      return resposta(`Não dá para fazer essa correção: ${erro.message}`);
    }
    const rotulo = CAMPOS.find((c) => c.campo === campo).rotulo;
    const mostrar = (v) => (campo === "valor" ? moeda(v) : campo === "ativacao" ? dataBR(v) : v || "(vazio)");
    if (String(corpo[campo] ?? "") === String(atual[campo] ?? "")) return resposta(`O ${rotulo} do contrato de ${k.nome} já é ${mostrar(atual[campo])}.`);
    const acao = proporAcao(req, conversa, {
      tipo: "atualizar_contrato",
      resumo: `Corrigir o contrato de ${k.nome}: ${rotulo} de ${mostrar(atual[campo])} para ${mostrar(corpo[campo])}.`,
      requisicao: { metodo: "PUT", url: `/api/contratos/${encodeURIComponent(k.id)}`, corpo },
    });
    return resposta("Deixei a correção pronta. Confira e clique em **Confirmar** para aplicar.", { acaoId: acao.id, consultas: ["Contratos Vendidos"] });
  }

  /* ----- o roteiro: do pedido para a resposta ----- */
  const AJUDA_GERAL = `Eu entendo pedidos como estes:

- **Consultas**: "minhas cotações deste mês", "cotações em negociação", "contratos que ativam este mês", "contratos com contato pendente", "aceites sem documentos", "planos da Amil", "planos CNPJ".
- **Planos e preços**: "preço do Amil Prata 30% para 35, 32 e 7 anos", "carências do Plam Saúde", "rede do Plamedh em Uberaba".
- **Relatórios**: "resumo das cotações do mês passado", "relatório dos contratos deste ano".
- **Auditoria**: "audite meus contratos", "procure erros nas cotações", "auditoria geral".
- **Ações** (você confirma antes): "coloca a cotação da Maria em negociação", "marca o contato do João como feito", "troca o e-mail do contrato do João para joao@exemplo.com".
- **Dúvidas do sistema**: "como cadastro um contrato?", "como funciona o resgate?".`;

  /* ----- continuação: "e as de outubro?", "só as vendidas", "e no Amil?" ----- */
  // Pedido curto que depende da resposta anterior vira um pedido completo, juntando o que mudou com os filtros
  // que continuam valendo (o usuário não precisa repetir o que já disse).
  const PALAVRA_DA_ENTIDADE = { cotacoes: "cotacoes", contratos: "contratos", aceites: "aceites", planos: "planos" };
  const COMECO_DE_CONTINUACAO = /^(e|e os|e as|e o|e a|agora|so|somente|apenas|tambem|mas|e quanto|e quantos|e quantas|e para|e pra|e no|e na|e do|e da|e de|e em|e com|e sem|e se)\b/;
  function continuacao(req, t, estado, periodo) {
    const ctx = estado.contexto;
    const base = t.replace(/^e\s+/, "");
    if (!ctx || /^(como|onde|o que|qual a diferenca|por que|porque|no sistema|na tela)\b/.test(base)) return null;
    if (/\b(muda|mude|coloca|coloque|passa|passe|marca|marque|deixa|deixe|altera|altere|troca|troque|corrige|corrija|atualiza|atualize|registra|registre|desmarca|desmarque)\b/.test(t)) return null;
    const idades = idadesDoTexto(t);
    const planos = vePlanos(req) ? planosCitados(t, planosDoBanco().filter((p) => p.ativo !== false)) : [];
    const nomeCitado = /\b(?:da|do|de|dos|das)\s+([a-z][a-z ]{2,})$/.exec(t)?.[1];
    const novaEntidade = entidadeDoTexto(t);
    const temFiltro = periodo || situacaoDoTexto(t) || idades.length || planos.length || (nomeCitado && !NAO_E_NOME.test(nomeCitado))
      || /contato|sem e-?mail|\bcnpj\b|pessoa fisica|\bpf\b|carencia|copart|rede|hospita|area|beneficio|documento|resumo|relatorio|quant[oa]s|\btod[oa]s\b/.test(t);
    const marcada = COMECO_DE_CONTINUACAO.test(t);
    // Sem "e ...", só continua um pedido que é só filtro ("de outubro", "só as vendidas"): pedido com intenção
    // própria ("preço do Plamedh para 35 anos", "resumo...") é um pedido novo.
    const intencaoPropria = /preco|quanto|custa|valor|calcul|cotar|resumo|relatorio|audit|carencia|copart|rede|hospita|beneficio/.test(t);
    // Logo depois de um plano, "carências" ou "e a rede?" é desse plano.
    if (ctx.tipo === "plano" && ctx.planoId && !planos.length && !operadoraCitada(t) && palavras(t).length <= 4 && /carencia|copart|\brede\b|hospita|beneficio|area|cidades/.test(t)) {
      const plano = banco.obterPlano(ctx.planoId);
      if (plano) return `${t.replace(COMECO_DE_CONTINUACAO, "").trim()} do ${normalizar(plano.nome)}`;
    }
    if (!marcada && !(temFiltro && !novaEntidade && !intencaoPropria && palavras(t).length <= 6)) return null;
    const sem = t.replace(COMECO_DE_CONTINUACAO, "").trim();
    const limpar = /\btod[oa]s\b|sem filtro/.test(t); // "e todas?" tira os filtros
    const plano = ctx.planoId ? banco.obterPlano(ctx.planoId) : null;

    // Plano (preço ou detalhes): outro plano com as mesmas idades, outras idades no mesmo plano, outro detalhe.
    if (ctx.tipo === "plano" && plano) {
      if (planos.length === 1 && !idades.length) return `${ctx.preco ? "preco do " : ""}${sem}`;
      if (idades.length && !planos.length) return `preco do ${normalizar(plano.nome)} para ${idades.join(", ")} anos`;
      if (!planos.length && /carencia|copart|rede|hospita|area|cidades|beneficio|preco|valor|quanto/.test(t)) return `${sem} do ${normalizar(plano.nome)}`;
      return null;
    }
    if (ctx.tipo === "planos") {
      if (novaEntidade && novaEntidade !== "planos") return null;
      return limpar ? "planos" : `planos ${sem} ${ctx.filtros.filter((f) => !t.includes(f)).join(" ")}`.trim();
    }
    if (!PALAVRA_DA_ENTIDADE[ctx.tipo]) return null;
    // Outra entidade ("e os contratos?"): vale só o período.
    if (novaEntidade && novaEntidade !== ctx.tipo) {
      return `${ctx.relatorio && !/resumo|relatorio/.test(t) ? "resumo dos " : ""}${sem}${!periodo && ctx.periodo ? ` ${normalizar(ctx.periodo.nome)}` : ""}`;
    }
    // O que o usuário acabou de dizer vai no fim (o nome do cliente é lido do fim do pedido).
    const partes = [];
    if (ctx.relatorio && !/resumo|relatorio/.test(t)) partes.push("resumo das");
    if (!novaEntidade) partes.push(PALAVRA_DA_ENTIDADE[ctx.tipo]);
    if (!limpar) {
      if (ctx.tipo === "cotacoes" && ctx.situacao && !situacaoDoTexto(t)) partes.push(normalizar(ctx.situacao));
      if (ctx.tipo === "contratos" && ctx.contato && !/contato|ativ/.test(t)) partes.push(ctx.contato === "aguardando" ? "aguardando ativacao" : `contato ${ctx.contato}`);
      if (ctx.semEmail && !/e-?mail/.test(t)) partes.push("sem email");
      if (ctx.semDocs && !/documento/.test(t)) partes.push("sem documentos");
      if (ctx.planoId && !planos.length) { const p = banco.obterPlano(ctx.planoId); if (p) partes.push(`do ${normalizar(p.nome)}`); }
      if (!periodo && ctx.periodo) partes.push(normalizar(ctx.periodo.nome));
      if (ctx.nome && !nomeCitado) partes.push(`da ${ctx.nome}`);
    }
    partes.push(sem.replace(/^(so|somente|apenas)\s+/, ""));
    return partes.join(" ").replace(/\s+/g, " ").trim();
  }

  // "coloca ela em negociação", "marca o contato dele": o cliente é o da resposta anterior.
  const PRONOME = /\b(ela|ele|dela|dele|nela|nele|essa|esse|esta|este|isso|o cliente|a cliente|mesm[oa])\b/;
  function idsDoContexto(conversa, tipo, t) {
    const ctx = conversa.estado?.contexto;
    return ctx?.tipo === tipo && ctx.ids?.length && PRONOME.test(t) ? ctx.ids : null;
  }

  function responder(req, conversa, original, profundidade = 0) {
    const t = expandirAbreviacoes(normalizar(original).replace(/[?!.;]+$/, "").trim());
    const periodo = periodoDoTexto(t, hoje());
    const estado = conversa.estado ?? {};
    const memoria = estado.memoria ?? {};

    // "idade 02/09/1983", "quantos anos tem quem nasceu em 02/09/1983": a idade de hoje e a faixa etária.
    // Com plano, operadora ou preço no pedido, a data vira idade da cotação (ver idadesDoTextoEm).
    const datas = [...t.matchAll(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g)];
    if (datas.length && /\b(idades?|quantos anos|anos tem|nasceu|nascid[oa]s?|nascimentos?|aniversarios?)\b/.test(t)
      && !/\b(preco|precos|valor|valores|custa|cotar|cotacao|plano|planos)\b/.test(t) && !operadoraCitada(t)) {
      const linhas = datas.map(([, d, m, a]) => {
        const data = `${d.padStart(2, "0")}/${m.padStart(2, "0")}/${a}`, lido = lerNascimento(data, hoje());
        if (lido.erro) return `- **${data}**: ${lido.erro === "Data no futuro" ? "é uma data no futuro" : lido.erro === "Confira o ano" ? "passa de 120 anos; confira o ano" : "essa data não existe"}.`;
        const proximo = `${data.slice(0, 6)}${Number(hoje().slice(0, 4)) + (hoje().slice(5) >= lido.iso.slice(5) ? 1 : 0)}`;
        return `- Nascido em **${data}**: **${lido.idade} ${lido.idade === 1 ? "ano" : "anos"}** hoje, faixa etária **${FAIXAS[lido.faixa]}**. Faz ${lido.idade + 1} em ${proximo}.`;
      });
      return resposta(datas.length === 1 ? linhas[0].slice(2) : `Idades de hoje:\n\n${linhas.join("\n")}`);
    }

    // Plano pedido para as idades já ditas ("preço para 35 e 30 anos" → "qual plano?" → "Amil Prata 30%").
    if (estado.aguardando === "plano" && vePlanos(req) && !/^(como|onde|o que)\b/.test(t)) {
      const comOperadora = estado.operadora && !operadoraCitada(t) ? `${estado.operadora} ${t}` : t;
      const escolher = (plano) => (estado.modo === "detalhe" ? verPlano(req, estado.detalhe || t, plano) : calcularPreco(req, "", plano, memoria));
      if (/^\d{1,2}$/.test(t) && estado.ids?.length) {
        const plano = banco.obterPlano(estado.ids[Number(t) - 1]);
        if (!plano) return resposta(`Escolha um número de 1 a ${estado.ids.length}.`, { estado });
        return escolher(plano);
      }
      const trocaTipo = estado.operadora && estado.modo !== "detalhe" && categoriaDoTexto(t) && t.split(" ").length <= 3;
      if (trocaTipo) return cotarOperadora(req, t, estado.operadora, memoria, categoriaDoTexto(t));
      if (estado.ids?.length) {
        const achados = planosDaResposta(t, estado.ids);
        if (achados.length === 1) return escolher(achados[0]);
        if (achados.length > 1) return resposta(`${achados.length} planos batem com "${t}". Qual deles? Responda com o número:\n\n${listaNumerada(achados, false)}`, { estado: { ...estado, ids: achados.map((p) => p.id) } });
      }
      const ps = planosCitados(comOperadora, planosDoBanco().filter((p) => p.ativo !== false && (!estado.categoria || (p.categoria === "CNPJ" ? "CNPJ" : "PF") === estado.categoria)));
      if (ps.length === 1) return calcularPreco(req, t, ps[0], memoria);
      if (ps.length > 1 && ps.length <= 8) return resposta(`Encontrei ${ps.length} planos com esse nome. Responda com o número:\n\n${ps.map((p, i) => `${i + 1}. ${nomeDistinto(p, ps)} (${p.categoria === "CNPJ" ? "CNPJ" : "adesão"})`).join("\n")}`, { estado: { ...estado, ids: ps.map((p) => p.id) } });
      if (operadoraCitada(t) && !entidadeDoTexto(t.replace(/\bplanos?\b/, ""))) {
        if (memoria.idades?.length || idadesDoTexto(t).length || estado.modo === "preco") return cotarOperadora(req, t, operadoraCitada(t), memoria, categoriaDoTexto(t) || estado.categoria || "");
        const lista = listarPlanos(req, t);
        return resposta(`Qual destes? Responda com o nome do plano.\n\n${lista.texto}`, { consultas: lista.consultas, estado });
      }
    }

    if (/^(outra operadora|outras operadoras|trocar (a )?operadora|mudar (a )?operadora)$/.test(t) && vePlanos(req)) {
      return resposta(`De qual operadora?${memoria.idades?.length ? ` Uso as mesmas idades (${memoria.idades.join(", ")} anos).` : ""}`, { estado: { aguardando: "plano", modo: "preco" } });
    }
    // "E na Amil?" depois de um preço: cota a operadora com as mesmas idades.
    const soOperadora = /^(e )?(na |no |da |do |pela |pelo )?[a-z ]{2,25}$/.test(t) && t.split(" ").length <= 4 && !/\bplanos?\b|cota[cç]oes|contrat|aceit/.test(t) && !planosCitados(t, planosDoBanco().filter((p) => p.ativo !== false)).length ? operadoraCitada(t) : null;
    if (soOperadora && memoria.idades?.length && vePlanos(req)) return cotarOperadora(req, "", soOperadora, memoria, estado.categoria || "");

    // Resposta a uma escolha pendente ("2") ou às idades pedidas.
    if (estado.aguardando === "escolha" && /^\d{1,2}$/.test(t)) {
      const id = estado.ids[Number(t) - 1];
      if (!id) return resposta(`Escolha um número de 1 a ${estado.ids.length}.`, { estado });
      const p = estado.pedido;
      if (p.tipo === "situacao") return acaoSituacao(req, conversa, p.texto, id);
      if (p.tipo === "contato") return acaoContato(req, conversa, p.texto, id);
      if (p.tipo === "contrato") return acaoAtualizarContrato(req, conversa, p.texto, p.original, id, p.campo, p.valor);
    }
    if (estado.aguardando === "categoria" && categoriaDoTexto(t)) return cotarOperadora(req, "", estado.operadora, memoria, categoriaDoTexto(t));
    if (estado.aguardando === "idades" && estado.operadora && idadesDoTexto(`para ${t}`).length) return cotarOperadora(req, `para ${t}`, estado.operadora, {}, estado.categoria || categoriaDoTexto(t));
    if (estado.aguardando === "idades" && idadesDoTexto(`para ${t}`).length && !entidadeDoTexto(t)) {
      const plano = banco.obterPlano(estado.planoId);
      if (plano) return calcularPreco(req, `para ${t}`, plano);
    }

    // Continuação da resposta anterior: vira um pedido completo e segue o roteiro normal (uma vez só).
    if (profundidade === 0) {
      const junto = continuacao(req, t, estado, periodo);
      if (junto && junto !== t) {
        const r = responder(req, conversa, junto, 1);
        return { ...r, entendido: junto };
      }
    }

    if (/^(menu|inicio|voltar|voltar ao menu|opcoes|ver opcoes|comecar|recomecar)$/.test(t)) return resposta("O que você quer fazer?", { menu: true });
    if (tem(t, /^(oi|ola|bom dia|boa tarde|boa noite|e ai|opa|hey)\b/) && t.length < 25) return resposta(saudacao(req, estado), { menu: true });
    if (tem(t, /^(obrigad|valeu|ok\b|beleza|show|perfeito|otimo|blz|certo|entendi)/) && t.length < 30) return resposta("Por nada! Se precisar, é só perguntar.");
    if (tem(t, /o que voce (faz|sabe)|como (te|voce) (uso|usar|funciona)|^ajuda$|^help$|exemplos/)) return resposta("Eu conheço o sistema todo: consulto as suas cotações, contratos, aceites e planos, calculo preços, faço resumos e procuro erros. Escolha uma opção ou escreva o que precisa.", { menu: true });
    if (tem(t, /^(quem (e|sou) eu|qual (e )?(o )?meu (nome|login|acesso|perfil)|o que eu (posso|tenho acesso))/)) return resposta(quemSou(req));

    // Base de conhecimento aprovada pelo administrador: vale antes das respostas prontas.
    const aprovados = banco.listarConhecimentoAssistente({ situacao: "aprovado" });
    const aprendido = aprovados.length ? conhecimentoDoPedido(t, aprovados, palavras) : null;
    if (aprendido) return resposta(aprendido.resposta, { consultas: ["Base de conhecimento"], conhecimentoId: aprendido.id });

    // O que o assistente não faz: diz com clareza e mostra o caminho.
    if (/^(envia|envie|enviar|manda|mande|mandar|dispara|dispare)\b/.test(t) && /whats|mensagem|proposta|cotac|link|e-?mail|lembrete/.test(t)) {
      return resposta("Eu não envio mensagens nem propostas: quem envia é você, pelo seu WhatsApp. O caminho:\n\n- **Proposta**: em Nova Cotação, **Abrir no WhatsApp** (ou reabra a cotação pelo Histórico).\n- **Lista de documentos**: em Aceites, o ícone do WhatsApp da linha.\n- **Contato pós-venda**: em Contratos Vendidos, o balão da linha.\n\nPosso achar o cliente para você: \"cotações da Maria\".");
    }
    if (/^(cria|crie|criar|monta|monte|montar|gera|gere|faz|faca|cadastra|cadastre|lanca|lance|inclui|inclua|adiciona|adicione)\b/.test(t) && entidadeDoTexto(t)) {
      const tema = temaDoPedido(t.replace(/^\w+/, "como cadastro"));
      return resposta(`Eu não crio registros: o cadastro é feito na tela, com as validações dela.${tema ? ` É rápido:\n\n${tema.resposta}` : ""}`, { consultas: tema ? ["Conhecimento do sistema"] : [] });
    }

    // "Como vejo isso?", "onde vejo as cotações vendidas?": o caminho na tela. Sem assunto no pedido,
    // vale o da resposta anterior.
    const querVer = /^(e )?(como|onde) (e que )?(eu )?((posso|consigo|devo|faco para|faco pra|da pra|da para) )?(vejo|ver|acho|achar|encontro|encontrar|consulto|consultar|olho|olhar|filtro|filtrar|acesso|acessar|sei|saber|descubro|descobrir|verifico|verificar|confiro|conferir|visualizo|visualizar|acompanho|acompanhar)\b|^onde (fica|ficam|esta|estao|aparece|aparecem)\b|^(e )?no sistema\b|^(e )?na tela\b/;
    if (querVer.test(t)) {
      // "data de ativação de um plano que foi vendido" é de contrato, não do cadastro de planos.
      const proprio = /ativac|vendid|\bvenda/.test(t) && !/cota[cç]|aceit/.test(t) ? "contratos" : entidadeDoTexto(t);
      if (proprio) return ondeVer(proprio, t, periodo);
      const curto = palavras(t).filter((p) => !/^(vejo|ver|acho|achar|encontro|encontrar|consulto|consultar|olho|filtro|filtrar|acesso|fica|ficam|esta|estao|sistema|tela|isso|isto|aqui|la|eles|elas|esses|essas)$/.test(p)).length === 0;
      if (curto) {
        if (estado.assunto) return ondeVer(estado.assunto.tipo, estado.assunto.texto, periodoDoTexto(estado.assunto.texto, hoje()));
        return resposta('Ver o quê? Diga junto, por exemplo: "onde vejo as cotações vendidas?" ou "como vejo os contratos que ativam este mês?".');
      }
    }

    // Problemas ("não consigo...", "não aparece...") são dúvidas de uso, mesmo com verbo de ação no meio.
    if (tem(t, /\bnao (consigo|aparece|apareceu|funciona|libera|chegou|chega|entra|vejo|esta (aparecendo|funcionando))|travad|apagad|sumiu/)) {
      const tema = temaDoPedido(t);
      if (tema) return resposta(tema.resposta, { consultas: ["Conhecimento do sistema"] });
    }

    // O aviso que o cliente vê no link antigo cita plano, preço e proposta, mas não é consulta nem alteração.
    const avisoDoLink = temaDoPedido(t);
    if (avisoDoLink?.id === "proposta-desatualizada") return resposta(avisoDoLink.resposta, { consultas: ["Conhecimento do sistema"] });

    // Ações.
    const verboDeMudar = /\b(muda|mudar|mude|coloca|colocar|coloque|passa|passar|passe|marca|marcar|marque|deixa|deixar|deixe|altera|alterar|altere|troca|trocar|troque|corrige|corrigir|corrija|atualiza|atualizar|atualize|registra|registrar|registre|desmarca|desmarcar|desmarque)\b/;
    if (verboDeMudar.test(t) && !/^como\b/.test(t)) {
      if (/contato/.test(t)) return acaoContato(req, conversa, t);
      if (/cota[cç]/.test(t) || (situacaoDoTexto(t) && !/contrat/.test(t))) return acaoSituacao(req, conversa, t);
      if (/contrat/.test(t) || CAMPOS.some((c) => c.padrao.test(t))) return acaoAtualizarContrato(req, conversa, t, original);
    }
    if (tem(t, /\b(exclu|apag|delet|remov)\w*/) && entidadeDoTexto(t) && !/^(como|o que|onde|quando|por que|porque|posso|da pra|tem como)\b/.test(t)) {
      return resposta("Eu não excluo registros. Para excluir, use a lixeira na tela do registro (Histórico, Contratos Vendidos ou Aceites).");
    }

    // Auditoria e relatórios.
    if (tem(t, /audit|inconsist|duplicad|incomplet|problema|\berros?\b|irregular|conferir os|verifica(r)? (os|as|meus|minhas)|precisa\w* de atencao|\batencao\b/) && !/^como\b/.test(t)) return auditoria(req, t);
    if (tem(t, /relatorio|resumo|indicador|estatistic|quantos|quantas|conversao|total de|desempenho|balanco|quanto (eu |nos |a gente )?(vendi|vendeu|vendemos|faturei|faturou|faturamos)|valor total|total vendido/)) {
      // "quantas mensagens o resgate manda por dia" é dúvida de uso, não relatório.
      const tema = /resgate|whats|mensage|vidas|faixas?\b|base (de|dos) (meus )?clientes/.test(t) && !periodo ? temaDoPedido(t) : null;
      if (tema) return resposta(tema.resposta, { consultas: ["Conhecimento do sistema"] });
      const tipo = entidadeDoRelatorio(t);
      return { ...relatorio(req, t, periodo), contexto: { tipo, periodo, relatorio: true } };
    }

    // Planos: preço, detalhes ou lista. Pedido de contratos, cotações ou aceites usa o plano só como filtro da lista.
    const pedeCotacao = /\bcotacao\b|\bcotar\b|\bcota\b|orcamento|simula/.test(t) && !/\bcotacoes\b|historico|enviad|vendid|negocia|perdid|deste mes|esse mes|este mes|mes passado/.test(t)
      && (idadesDoTexto(t).length > 0 || !!operadoraCitada(t) || (/^(quero|preciso|vamos|bora|fazer|faz|faca|nova|gerar|iniciar|comecar|uma)\b/.test(t) && !/\bcomo\b/.test(t)));
    const listaDeRegistros = /contrat|cota[cç]|aceit/.test(t) && !pedeCotacao;
    const citados = vePlanos(req) && !listaDeRegistros ? planosCitados(t, planosDoBanco().filter((p) => p.ativo !== false)) : [];
    if (citados.length && !/^como\b/.test(t)) {
      if (citados.length > 1 && citados.length <= 8 && tem(t, /preco|quanto|custa|valor|calcul|cotar|cota\b/)) {
        return resposta(`Encontrei ${citados.length} planos com esse nome. Qual deles?\n\n${citados.map((p) => `- ${p.nome}`).join("\n")}\n\nRepita o pedido com o nome completo.`);
      }
      if (citados.length === 1) {
        if (tem(t, /preco|quanto|custa|valor|calcul|cotar|\bpara\b.*\d/)) return calcularPreco(req, t, citados[0], memoria);
        return verPlano(req, t, citados[0]);
      }
    }
    // "Qual a carência do plano Hapvida PF?": pergunta qual plano (número ou parte do nome) e guarda o que foi perguntado.
    if (citados.length !== 1 && vePlanos(req) && !listaDeRegistros && !/^como\b/.test(t) && /carencia|copart|\brede\b|hospita|beneficio|area de comercializ|cidades/.test(t)) {
      const citada = operadoraCitada(t);
      if (citada) {
        const cat = categoriaDoTexto(t);
        const ps = planosDoBanco().filter((p) => p.ativo !== false && normalizar(operadoraDe(p.nome)) === citada && (!cat || (p.categoria === "CNPJ" ? "CNPJ" : "PF") === cat)).slice(0, LINHAS_POR_TABELA);
        if (ps.length === 1) return verPlano(req, t, ps[0]);
        if (ps.length) {
          return resposta(`Qual plano da ${operadoraDe(citada)}${cat === "CNPJ" ? " CNPJ" : cat ? " pessoa física" : ""}? Responda com o número ou parte do nome.\n\n${listaNumerada(ps, !cat)}`,
            { consultas: ["Tabelas de Valores"], estado: { aguardando: "plano", modo: "detalhe", detalhe: t, operadora: citada, ids: ps.map((p) => p.id) } });
        }
      }
    }
    // Preço sem o plano: "preço do Amil" (mostra os planos dela) ou "preço para 35 e 30 anos" (pergunta qual).
    // As idades ditas ficam guardadas para a resposta.
    const pedePreco = pedeCotacao || tem(t, /preco|quanto custa|quanto fica|quanto sai|valor do|valor de|calcul|cotar/);
    if (!citados.length && pedePreco && !/^como\b/.test(t) && !listaDeRegistros) {
      const idades = idadesDoTexto(t);
      const novaMemoria = idades.length ? { idades } : {};
      const citada = operadoraCitada(t);
      if (citada) {
        if (idades.length || memoria.idades?.length || pedeCotacao) return cotarOperadora(req, t, citada, memoria);
        const lista = listarPlanos(req, t);
        return resposta(`Qual plano da ${operadoraDe(citada)}? Responda só com o nome (ex.: "Prata 30%").${idades.length || memoria.idades ? ` Uso as idades ${(idades.length ? idades : memoria.idades).join(", ")} anos.` : ""}\n\n${lista.texto}`, { consultas: lista.consultas, estado: { aguardando: "plano", operadora: citada }, memoria: novaMemoria });
      }
      if (idades.length && vePlanos(req)) {
        return resposta(`Para ${plural(idades.length, "pessoa", "pessoas")} (${idades.join(", ")} anos), qual operadora ou plano? Responda com o nome, por exemplo "Amil", "SulAmérica" ou "Amil Prata 30%".`, { estado: { aguardando: "plano", modo: "preco" }, memoria: novaMemoria });
      }
      if (pedeCotacao && vePlanos(req)) return resposta("Vamos cotar. De qual operadora?", { estado: { aguardando: "plano", modo: "preco" } });
    }

    // Dúvidas de uso: perguntas com "como", "onde", "o que é", "para que serve".
    if (tem(t, /^(como|onde|o que e|o que sao|o que significa|o que quer dizer|o que acontece|o que faz|o que fazer|para que serve|pra que serve|quando|por que|porque|explica|me explica|qual a diferenca)\b/)) {
      return ajuda(t) ?? resposta("Ainda não sei responder isso, e já registrei a pergunta para melhorar as minhas respostas. Escolha uma opção ou pergunte de outro jeito.", { semResposta: true });
    }
    // "quero cadastrar um contrato", "preciso conectar o WhatsApp": pedido de como fazer, não de lista.
    const comoFazer = /\b(cadastrar|cadastro|criar|crio|configurar|conectar|conecto|fazer|faco|incluir|incluo|adicionar|enviar|envio|mandar|mando|pedir|peco|gerar|gero|recuperar|esqueci|registrar|lancar)\b/;
    if ((comoFazer.test(t) || /^(posso|consigo|da pra|tem como|e possivel)\b/.test(t)) && !periodo) {
      const tema = temaDoPedido(t);
      if (tema) return resposta(tema.resposta, { consultas: ["Conhecimento do sistema"] });
    }

    // "Histórico dos planos": vendidos ou cotados? Pergunta em vez de chutar.
    if (/historico/.test(t) && /\bplanos?\b/.test(t) && !/cota[cç]|contrat|aceit|vendid|ativ/.test(t)) {
      return resposta('Você quer ver os **planos vendidos** (Contratos Vendidos) ou as **cotações enviadas** (Histórico)? Responda "planos vendidos" ou "cotações".');
    }

    // Listas.
    const entidade = entidadeDoTexto(t);
    if (entidade === "contratos") return listarContratos(req, t, periodo);
    if (entidade === "aceites") return listarAceites(req, t, periodo);
    if (entidade === "planos") return listarPlanos(req, t);
    if (entidade === "cotacoes") return listarCotacoes(req, t, periodo);
    if (periodo || /\b\d{10,11}\b/.test(soDigitos(t)) || situacaoDoTexto(t)) return listarCotacoes(req, t, periodo);

    // Pedido vago ("quero ver", "mostra"): pergunta o quê, em vez de chutar.
    if (/^(quero ver|quero saber|mostra|mostre|me mostra|me mostre|lista|listar|ver|consulta|consultar|dados|informacoes|buscar|busca|procura|procurar)$/.test(t)) {
      return resposta("O que você quer ver? Por exemplo: **cotações** (\"cotações deste mês\"), **contratos** (\"contratos com contato pendente\"), **aceites** (\"aceites sem documentos\") ou **planos** (\"planos da Amil\").");
    }

    // Por último, o que eu sei do sistema; sem nada, as opções para seguir a conversa.
    const tema = temaDoPedido(t);
    if (tema) return resposta(tema.resposta, { consultas: ["Conhecimento do sistema"] });
    return naoEntendi(estado);
  }

  function naoEntendi(estado) {
    const vezes = estado.semEntender ?? 0;
    const texto = vezes === 0
      ? "Não entendi esse pedido. Escolha uma das opções abaixo, ou escreva de outro jeito."
      : vezes === 1
        ? 'Ainda não entendi. Diga **o que** você quer e **de quem ou de quando** (por exemplo: "contratos da Maria", "cotações vendidas em outubro"), ou escolha uma opção.'
        : "Não consegui entender esse pedido, e já registrei a pergunta para melhorar as minhas respostas. Escolha uma opção para continuar.";
    return resposta(texto, { semResposta: true });
  }

  const primeiroNome = (req) => String(req.usuario?.nome || req.usuario?.login || "").trim().split(/\s+/)[0] || "";
  // O que o login pode consultar comigo, pelas permissões dele.
  function acessos(req) {
    return [["historico", "cotações"], ["contratos", "contratos"], ["aceites", "aceites"]].filter(([tela]) => pode(req, tela, "ver")).map(([, n]) => n)
      .concat(vePlanos(req) ? ["planos e preços"] : []);
  }
  function saudacao(req, estado) {
    const nome = primeiroNome(req);
    const lista = acessos(req);
    const contexto = estado.contexto ? " Podemos continuar de onde paramos, ou começar outro assunto." : "";
    return `Olá${nome ? `, ${nome}` : ""}!${contexto} Com o seu acesso, eu consulto ${lista.length ? lista.join(", ").replace(/, ([^,]*)$/, " e $1") : "as dúvidas de uso do sistema"}, faço relatórios e auditorias e explico como usar cada tela.\n\nExemplos: "cotações deste mês", "preço do Plamedh para 35 e 7 anos", "como cadastro um contrato?".`;
  }
  function quemSou(req) {
    const u = req.usuario ?? {};
    const lista = acessos(req);
    return `Você está como **${u.nome || u.login || "usuário"}**. Comigo, você consulta ${lista.length ? lista.join(", ").replace(/, ([^,]*)$/, " e $1") : "só as dúvidas de uso"}${podeAgir(req) ? ", e eu deixo alterações prontas para você confirmar" : ""}. Eu vejo só o que o seu login vê.`;
  }
  const podeAgir = (req) => pode(req, "assistente", "editar");

  /* ----- conversa ----- */
  // Conversas guardam os itens que a tela mostra; "notas" guarda o estado (ex.: uma escolha esperando o número).
  function conversaDoLogin(req, id) {
    const c = id ? banco.obterConversaAssistente(String(id)) : null;
    if (!c || c.usuarioId !== (req.usuario?.id ?? "")) return null;
    return { ...c, itens: Array.isArray(c.mensagens) ? c.mensagens.filter((i) => i && typeof i.tipo === "string") : [], estado: Array.isArray(c.notas) ? {} : c.notas ?? {} };
  }
  const gravar = (c) => banco.gravarConversaAssistente(c.id, { titulo: c.titulo, mensagens: c.itens, notas: c.estado ?? {} });

  function controlarUso(req) {
    const quem = req.usuario?.id ?? "";
    const agora = Date.now();
    const recentes = (usoRecente.get(quem) ?? []).filter((x) => agora - x < JANELA_MS);
    if (recentes.length >= PERGUNTAS_POR_JANELA) throw new ErroAssistente(429, "Muitas perguntas seguidas. Aguarde alguns minutos e tente de novo.");
    recentes.push(agora);
    usoRecente.set(quem, recentes);
  }

  const SIM_OU_NAO = /^(eu )?(ja )?(tenho|tem|temos|teve|tive|existe|existem|ha|algum|alguma|possuo|consta)\b/;
  function perguntar(req, { conversaId, texto, exibir }) {
    const pergunta = String(texto ?? "").trim();
    // Botão clicado: a conversa mostra o rótulo do botão ("HAPVIDA PF UBERLÂNDIA"), e o pedido é o texto dele ("1").
    const mostrado = String(exibir ?? "").trim().slice(0, 120) || pergunta;
    if (!pergunta) throw new ErroAssistente(400, "Escreva a sua pergunta.");
    if (pergunta.length > MAX_TEXTO) throw new ErroAssistente(400, `A pergunta pode ter até ${MAX_TEXTO} caracteres.`);
    let conversa = conversaId ? conversaDoLogin(req, conversaId) : null;
    if (conversaId && !conversa) throw new ErroAssistente(404, "Conversa não encontrada.");
    controlarUso(req);
    const usuarioId = req.usuario?.id ?? "";
    if (!conversa) {
      const nova = banco.criarConversaAssistente(usuarioId, pergunta.slice(0, 80));
      conversa = { ...nova, itens: [], estado: {} };
    }
    banco.registrarAssistente({ usuarioId, conversaId: conversa.id, tipo: "pergunta", detalhe: pergunta.slice(0, 500) });
    let r;
    let trocas = [];
    try {
      // Erros de digitação: o pedido corrigido segue; a resposta conta o que foi corrigido.
      const corrigido = corrigirPedido(req, pergunta);
      trocas = corrigido.trocas;
      r = responder(req, conversa, trocas.length ? corrigido.texto : pergunta);
    } catch (erro) {
      banco.registrarAssistente({ usuarioId, conversaId: conversa.id, tipo: "erro", detalhe: erro.message });
      r = resposta("Não consegui responder agora por um erro no sistema. Tente de novo ou com outras palavras.");
    }
    for (const c of r.consultas) banco.registrarAssistente({ usuarioId, conversaId: conversa.id, tipo: "consulta", detalhe: c });
    const t = normalizar(pergunta);
    // O que não soube responder vira lacuna para o administrador (e entra nos indicadores).
    if (r.semResposta || r.fraca) {
      const tipo = r.semResposta ? "sem_resposta" : "resposta_fraca";
      banco.registrarAssistente({ usuarioId, conversaId: conversa.id, tipo, detalhe: pergunta.slice(0, 500) });
      banco.registrarLacunaAssistente({ chave: palavras(t).join(" ").slice(0, 300) || t.slice(0, 300), pergunta: pergunta.slice(0, 500), tipo, usuarioId });
    }
    if (r.conhecimentoId) banco.usarConhecimentoAssistente(r.conhecimentoId);
    // Resposta com dados termina com o caminho para ver o mesmo na tela (menos em ações e perguntas de volta).
    const tipoDoAssunto = r.consultas.map((c) => ASSUNTO_DA_CONSULTA[c]).find(Boolean);
    const pedidoEntendido = r.entendido ?? t;
    if (tipoDoAssunto && !r.acaoId && !r.estado?.aguardando && !/^(nao encontrei|nenhum|nenhuma|qual |voce quer|o seu login|para \d)/i.test(normalizar(r.texto))) {
      const caminho = caminhoCurto(tipoDoAssunto, pedidoEntendido, periodoDoTexto(pedidoEntendido, hoje()));
      if (caminho) r = { ...r, texto: `${r.texto}\n\n**Na tela:** ${caminho}.`, comCaminho: true };
    }
    if (SIM_OU_NAO.test(t) && Array.isArray(r.contexto?.ids) && !r.acaoId) r = { ...r, texto: `**${r.contexto.ids.length ? "Sim" : "Não"}.** ${r.texto}` };
    if (trocas.length) r = { ...r, texto: `Corrigi a digitação: ${trocas.map(([de, para]) => `${de} → **${COM_ACENTO[para] ?? para}**`).join(", ")}.\n\n${r.texto}` };
    conversa.itens.push({ tipo: "usuario", texto: mostrado });
    for (const c of [...new Set(r.consultas)]) conversa.itens.push({ tipo: "consulta", texto: c });
    const opcoes = r.opcoes ?? opcoesDaResposta(req, r, tipoDoAssunto, pergunta);
    conversa.itens.push({ tipo: "assistente", texto: r.texto, pergunta: pergunta.slice(0, 500), ...(opcoes.length ? { opcoes } : {}) });
    if (r.acaoId) conversa.itens.push({ tipo: "acao", acaoId: r.acaoId });
    // A memória da conversa: o assunto e os filtros da última resposta com dados, as idades já ditas e
    // quantas vezes seguidas não entendeu (para não repetir a mesma ajuda).
    const anterior = conversa.estado ?? {};
    const assunto = tipoDoAssunto ? { tipo: tipoDoAssunto, texto: pedidoEntendido } : anterior.assunto;
    conversa.estado = {
      ...(r.estado ?? {}),
      ...(assunto ? { assunto } : {}),
      contexto: r.contexto ?? anterior.contexto ?? null,
      memoria: { ...(anterior.memoria ?? {}), ...(r.memoria ?? {}) },
      semEntender: r.semResposta ? (anterior.semEntender ?? 0) + 1 : 0,
    };
    gravar(conversa);
    return { conversaId: conversa.id, itens: itensDaConversa(conversa) };
  }

  /* ----- avaliação das respostas e painel do administrador ----- */
  // 👍 / 👎 numa resposta da conversa; o 👎 pode dizer o que faltou (vai para o painel do administrador).
  function avaliar(req, { conversaId, indice, nota, comentario }) {
    const c = conversaDoLogin(req, conversaId);
    if (!c) throw new ErroAssistente(404, "Conversa não encontrada.");
    const i = Number(indice);
    const item = Number.isInteger(i) ? c.itens[i] : null;
    if (!item || item.tipo !== "assistente") throw new ErroAssistente(400, "Resposta não encontrada.");
    if (![1, -1].includes(Number(nota))) throw new ErroAssistente(400, "Avalie com útil ou não útil.");
    const texto = String(comentario ?? "").trim().slice(0, 500);
    item.nota = Number(nota);
    if (texto) item.comentario = texto;
    const pergunta = item.pergunta ?? [...c.itens.slice(0, i)].reverse().find((x) => x.tipo === "usuario")?.texto ?? "";
    banco.avaliarRespostaAssistente({ usuarioId: c.usuarioId, conversaId: c.id, indice: i, pergunta, resposta: item.texto.slice(0, 4000), nota: item.nota, comentario: texto });
    banco.registrarAssistente({ usuarioId: c.usuarioId, conversaId: c.id, tipo: item.nota > 0 ? "avaliacao_util" : "avaliacao_nao_util", detalhe: { indice: i, comentario: texto } });
    gravar(c);
    return { itens: itensDaConversa(c) };
  }

  function painel(desde) {
    const nomes = new Map(banco.listarUsuarios().map((u) => [u.id, u.nome || u.login]));
    const quem = (id) => nomes.get(id) ?? (id ? "—" : "Administrador");
    return {
      desde,
      indicadores: banco.indicadoresAssistente(desde),
      respostasProntas: TEMAS.length,
      lacunas: banco.listarLacunasAssistente().map((l) => ({ ...l, usuario: quem(l.usuarioId) })),
      avaliacoes: banco.listarAvaliacoesAssistente({ nota: -1 }).map((a) => ({ ...a, usuario: quem(a.usuarioId) })),
      conhecimento: banco.listarConhecimentoAssistente().map((k) => ({ ...k, criadoPorNome: quem(k.criadoPor), aprovadoPorNome: k.aprovadoPor ? quem(k.aprovadoPor) : "" })),
    };
  }

  // Testa uma pergunta contra a base (aprovada ou não), para o administrador conferir antes de aprovar.
  // Ao aprovar uma resposta, saem da lista as perguntas sem resposta que ela agora cobre.
  function resolverLacunasCobertas(id) {
    const k = banco.obterConhecimentoAssistente(id);
    if (!k || k.situacao !== "aprovado") return 0;
    let n = 0;
    for (const l of banco.listarLacunasAssistente({ limite: 1000 })) {
      if (conhecimentoDoPedido(normalizar(l.pergunta), [k], palavras)) n += banco.mudarLacunaAssistente(l.id, "resolvida") ? 1 : 0;
    }
    return n;
  }

  // exemplos: as perguntas que estão sendo escritas (antes de salvar).
  function testarConhecimento(texto, { id, exemplos } = {}) {
    const t = normalizar(texto);
    const entradas = Array.isArray(exemplos) ? [{ id: "teste", perguntas: exemplos.map(String).join(String.fromCharCode(10)) }]
      : id ? [banco.obterConhecimentoAssistente(id)].filter(Boolean) : banco.listarConhecimentoAssistente({ situacao: "aprovado" });
    return conhecimentoDoPedido(t, entradas, palavras);
  }

  // O que a tela mostra: as ações vêm com a situação atual (pendente, concluída, cancelada...).
  function itensDaConversa(conversa) {
    return conversa.itens.map((i, indice) => {
      if (i.tipo === "assistente") return { tipo: i.tipo, texto: i.texto, indice, nota: i.nota ?? 0, ...(i.opcoes ? { opcoes: i.opcoes } : {}) };
      if (i.tipo !== "acao") return i;
      const a = banco.obterAcaoAssistente(i.acaoId);
      return a ? { tipo: "acao", acao: { id: a.id, resumo: a.resumo, situacao: situacaoDaAcao(a), resultado: a.resultado } } : null;
    }).filter(Boolean);
  }

  const expirou = (acao) => Date.now() - new Date(acao.criadaEm).getTime() > VALIDADE_ACAO_MS;
  const situacaoDaAcao = (acao) => (acao.situacao === "pendente" && expirou(acao) ? "expirada" : acao.situacao);

  function acaoDoLogin(req, id) {
    const a = banco.obterAcaoAssistente(String(id));
    return a && a.usuarioId === (req.usuario?.id ?? "") ? a : null;
  }

  // O resultado da ação aparece na conversa como uma nota.
  function anotar(req, conversaId, nota) {
    const c = conversaDoLogin(req, conversaId);
    if (!c) return;
    c.itens.push({ tipo: "nota", texto: nota });
    gravar(c);
  }

  // Confirmar: libera a requisição para a tela executar (a rota de sempre, com a validação e a permissão dela).
  function confirmarAcao(req, id) {
    const a = acaoDoLogin(req, id);
    if (!a) throw new ErroAssistente(404, "Ação não encontrada.");
    if (!pode(req, "assistente", "editar")) throw new ErroAssistente(403, "O seu usuário não tem permissão para o assistente fazer ações.");
    if (situacaoDaAcao(a) === "expirada") {
      banco.mudarAcaoAssistente(a.id, "pendente", "expirada", "Não foi confirmada a tempo.");
      throw new ErroAssistente(410, "Esta proposta expirou. Peça de novo ao assistente.");
    }
    if (!banco.mudarAcaoAssistente(a.id, "pendente", "confirmando")) throw new ErroAssistente(409, "Esta ação já foi confirmada ou cancelada.");
    banco.registrarAssistente({ usuarioId: a.usuarioId, conversaId: a.conversaId, tipo: "acao_confirmada", detalhe: { acao: a.id, tipo: a.tipo } });
    return { id: a.id, requisicao: a.requisicao };
  }

  // A tela informa como terminou a requisição que ela executou.
  function concluirAcao(req, id, { ok, mensagem }) {
    const a = acaoDoLogin(req, id);
    if (!a) throw new ErroAssistente(404, "Ação não encontrada.");
    const texto = String(mensagem ?? "").slice(0, 300);
    const deuCerto = ok === true;
    if (!banco.mudarAcaoAssistente(a.id, "confirmando", deuCerto ? "concluida" : "falhou", deuCerto ? "Feito." : texto || "O sistema recusou a alteração.")) {
      throw new ErroAssistente(409, "Esta ação não está esperando resultado.");
    }
    banco.registrarAssistente({ usuarioId: a.usuarioId, conversaId: a.conversaId, tipo: deuCerto ? "acao_concluida" : "acao_falhou", detalhe: { acao: a.id, tipo: a.tipo, mensagem: texto } });
    anotar(req, a.conversaId, deuCerto ? `Feito: ${a.resumo}` : `Não foi feito: ${a.resumo} Motivo: ${texto || "não informado"}.`);
    return banco.obterAcaoAssistente(a.id);
  }

  function cancelarAcao(req, id) {
    const a = acaoDoLogin(req, id);
    if (!a) throw new ErroAssistente(404, "Ação não encontrada.");
    if (!banco.mudarAcaoAssistente(a.id, "pendente", "cancelada", "Cancelada pelo usuário.")) throw new ErroAssistente(409, "Esta ação já foi confirmada ou cancelada.");
    banco.registrarAssistente({ usuarioId: a.usuarioId, conversaId: a.conversaId, tipo: "acao_cancelada", detalhe: { acao: a.id, tipo: a.tipo } });
    anotar(req, a.conversaId, `Cancelado: ${a.resumo}`);
    return banco.obterAcaoAssistente(a.id);
  }

  return {
    perguntar, itensDaConversa, conversaDoLogin, confirmarAcao, concluirAcao, cancelarAcao, avaliar, painel, testarConhecimento, resolverLacunasCobertas,
    listarConversas: (req) => banco.listarConversasAssistente(req.usuario?.id ?? ""),
    excluirConversa(req, id) {
      const c = conversaDoLogin(req, id);
      if (!c) throw new ErroAssistente(404, "Conversa não encontrada.");
      banco.excluirConversaAssistente(c.id);
      banco.registrarAssistente({ usuarioId: c.usuarioId, conversaId: c.id, tipo: "conversa_apagada" });
    },
  };
}
