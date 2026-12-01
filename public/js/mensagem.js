// Mensagem do WhatsApp no Modelo A e demais textos (funções puras).
import { brl, comIof, lines, percentual, planPrices, redeDaCidade, totalVidas } from "./calculo.js";

function assinatura(c) {
  const contato = [c.empresa, c.fone].filter(Boolean).join(" · ");
  return [c.nome && `*${c.nome}*`, contato].filter(Boolean);
}

const SEPARADOR = "━━━━━━━━━━━━━━";
const listaDeNomes = (nomes) => (nomes.length > 1 ? nomes.slice(0, -1).join(", ") + " e " + nomes.at(-1) : nomes[0]);

// IOF sobre a mensalidade: o valor do IOF e o total que o cliente paga.
function blocoIof(L, iof, v) {
  const enf = comIof(iof, v.enf), apto = comIof(iof, v.apto);
  if (!enf && !apto) return;
  L.push(`🧾 IOF de ${percentual(iof)}: ${[enf && `Enf. R$ ${brl(enf.valor)}`, apto && `Apto R$ ${brl(apto.valor)}`].filter(Boolean).join(" · ")}`);
  if (enf) L.push(`✅ *Total Enfermaria com IOF: R$ ${brl(enf.total)}*`);
  if (apto) L.push(`✅ *Total Apartamento com IOF: R$ ${brl(apto.total)}*`);
}

function blocoValores(L, v, vidas) {
  const tv = totalVidas(vidas);
  L.push("", `💰 *Valor da mensalidade* (${tv} ${tv === 1 ? "vida" : "vidas"}${v.tabelaVidas ? ` · preço para empresas de ${v.tabelaVidas}` : ""})`);
  if (v.porFaixa) {
    for (const l of v.linhas) {
      const valores = [l.enf != null && `Enf. R$ ${brl(l.enf * l.n)}`, l.apto != null && `Apto R$ ${brl(l.apto * l.n)}`].filter(Boolean).join(" · ");
      L.push(`▫️ ${l.n > 1 ? l.n + "× " : ""}${l.faixa} anos: ${valores}`);
    }
    L.push("");
    if (v.enf != null) L.push(`✅ *Total Enfermaria: R$ ${brl(v.enf)}*`);
    if (v.apto != null) L.push(`✅ *Total Apartamento: R$ ${brl(v.apto)}*`);
    return;
  }
  if (v.enf == null && v.apto == null) L.push("• Valores sob consulta");
  if (v.enf != null) L.push(`✅ *Enfermaria: R$ ${brl(v.enf)}*`);
  if (v.apto != null) L.push(`✅ *Apartamento: R$ ${brl(v.apto)}*`);
}

export function buildMsg({ items, vidas, over, nome, corretor, opts, cidade = "" }) {
  if (!items.length) return "";
  const nomes = items.map((p) => `*${p.nome}*`);
  const L = [
    nome ? `Olá, *${nome}*! Tudo bem? 😊` : "Olá! Tudo bem? 😊",
    `Preparamos esta proposta para que você conheça as condições do${items.length > 1 ? "s planos" : " plano"} ${listaDeNomes(nomes)}.`,
  ];
  for (const p of items) {
    L.push("", SEPARADOR, `🏥 *${p.nome}*`);
    if (p.subtitulo) L.push(`_${p.subtitulo}_`);
    const v = planPrices(p, vidas, over);
    blocoValores(L, v, vidas);
    blocoIof(L, p.iof, v);
    if (p.taxa) L.push(`➕ R$ ${brl(p.taxa)} de taxa associativa`);
    if (p.odonto) L.push("🦷 12 meses de plano odontológico incluso");
    if (p.mostrarExtras && lines(p.extras).length) L.push("", "🎁 *Benefícios do plano*", ...lines(p.extras));
    const rede = redeDaCidade(p, cidade);
    if (opts.rede && rede.length) L.push("", `🏨 *Rede Credenciada${cidade ? ` em ${cidade}` : ""}*`, ...rede.map((h) => `• ${h}`));
    if (p.mostrarObservacao && p.descricao) L.push("", "📝 *Observação*", p.descricao);
    if (p.fidelidade) L.push("", `⚠️ *Prazo de fidelidade de ${p.fidelidadeMeses || 12} meses para contratação via CNPJ*`);
  }
  L.push(SEPARADOR);
  // O texto traz os valores da tabela: com textos diferentes, cada plano mostra o seu.
  const copart = opts.copart ? items.map((p) => ({ nome: p.nome, texto: (p.copartTexto || "").trim() })).filter((c) => c.texto) : [];
  if (copart.length) {
    L.push("", "❓ *Como funciona a coparticipação?*");
    if (new Set(copart.map((c) => c.texto)).size === 1) L.push(copart[0].texto);
    else copart.forEach((c, i) => L.push(...(i ? [""] : []), `*${c.nome}*`, c.texto));
  }
  if (opts.acom) L.push("", "_*Enfermaria: acomodação compartilhada._", "_*Apartamento: acomodação individual._");
  L.push("", `📎 As tabelas de coparticipação e carência seguem na${items.length > 1 ? "s imagens" : " imagem"}.`);
  const sig = assinatura(corretor);
  if (sig.length) L.push("", ...sig);
  return L.join("\n");
}

// Um plano: só o endereço. Vários: o nome de cada plano acima do seu link.
export function textoDosLinks(links) {
  if (links.length === 1) return links[0].url;
  return links.map((l) => `*${l.nome}*\n${l.url}`).join("\n\n");
}

// Não usa wa.me: o redirecionamento dele troca os emojis do texto por "�".
export function linkWhatsApp(fone, texto) {
  const telefone = fone ? `phone=55${fone}&` : "";
  return `https://api.whatsapp.com/send/?${telefone}text=${encodeURIComponent(texto)}`;
}

// Abre a conversa direto: no computador vai ao WhatsApp Web, sem a página intermediária.
// No celular, o link normal já abre o aplicativo.
export function linkConversaDireta(fone, texto = "", agente = "") {
  if (/Android|iPhone|iPad|iPod/i.test(agente)) return linkWhatsApp(fone, texto);
  const params = [fone && `phone=55${fone}`, texto && `text=${encodeURIComponent(texto)}`].filter(Boolean).join("&");
  return `https://web.whatsapp.com/send${params ? "?" + params : ""}`;
}

// Com o link, o cliente envia pelo próprio sistema, entrando com o telefone, e pode continuar depois.
export function mensagemDocumentos({ cliente, plano, acomodacao, valor, documentos, link = "", corretor }) {
  const L = [
    cliente ? `Olá, *${cliente}*! Tudo bem? 😊` : "Olá! Tudo bem? 😊",
    "",
    `Recebemos o seu aceite da proposta do plano *${plano}* (${acomodacao})${valor != null ? `, no valor de *R$ ${brl(valor)}* por mês` : ""}.`,
    "",
    "Para dar andamento, precisamos que você nos envie os seguintes documentos:",
    "",
    ...documentos.map((d) => `• ${d}`),
  ];
  if (link) L.push("", "Você pode enviar tudo por este link, informando o seu telefone. Dá para enviar aos poucos e continuar depois:", link);
  const sig = assinatura(corretor);
  if (sig.length) L.push("", ...sig);
  return L.join("\n");
}

// Aviso ao cliente de que a proposta para assinar foi enviada ao e-mail, com a orientação da declaração de saúde.
export function mensagemPropostaEnviada() {
  return [
    "Foi enviado para seu e-mail a proposta para você assinar o contrato favor conferir plano contratado e valor.",
    "",
    "No e-mail também está para você preencher a declaração de saúde que são perguntas direcionadas de sim ou não sobre patologias clinicas que o beneficiário possa ter. Tudo que a pessoa declara que possui diagnóstico entra como doença pré-existente.",
    "Por isso a orientação é só colocar sim para o que realmente existir comprovação.",
    "*Suspeitas, investigações de diagnóstico, eventos esporádicos, Cirurgias antigas o ideal é colocar como NÃO*",
    "",
    "Se tiver dúvidas na hora de responder na proposta você pode me chamar que te auxilio.",
  ].join("\n");
}

// Mensagem da tela Documentos: a lista de um plano, para copiar e colar na conversa com qualquer cliente.
export function mensagemDocumentosDoPlano({ plano, tipo, documentos, corretor }) {
  const L = [
    "Olá! Tudo bem? 😊",
    "",
    `Para a contratação do plano *${plano}*${tipo === "CNPJ" ? " (empresarial)" : ""}, precisamos que você nos envie os seguintes documentos:`,
    "",
    ...documentos.map((d) => `• ${d}`),
    "",
    "Pode mandar as fotos ou os arquivos por aqui mesmo.",
  ];
  const sig = assinatura(corretor);
  if (sig.length) L.push("", ...sig);
  return L.join("\n");
}

// Contato do corretor no dia da ativação do plano vendido.
export function mensagemAtivacao({ cliente, plano, corretor }) {
  const primeiro = String(cliente || "").trim().split(/\s+/)[0];
  const L = [
    primeiro ? `Olá, *${primeiro}*! Tudo bem? 😊` : "Olá! Tudo bem? 😊",
    "",
    `Passando para avisar que o seu plano *${plano}* já está ativo.`,
    "",
    "Se tiver qualquer dúvida sobre carteirinha, rede credenciada ou como usar o plano, é só me chamar por aqui.",
  ];
  const sig = assinatura(corretor);
  if (sig.length) L.push("", ...sig);
  return L.join("\n");
}

/* ---------- mensagens prontas ---------- */
// Base para escrever a mensagem pronta de um plano: o mesmo aviso de plano ativo, com os campos.
export const MENSAGEM_PRONTA_MODELO = [
  "Olá, *{nome}*! Tudo bem? 😊",
  "",
  "Passando para avisar que o seu plano *{plano}* já está ativo.",
  "",
  "Se tiver qualquer dúvida sobre carteirinha, rede credenciada ou como usar o plano, é só me chamar por aqui.",
  "",
  "*{corretor}*",
  "{empresa} · {telefone}",
].join("\n");

// A operadora é a primeira palavra do nome do plano (ex.: "AMIL OURO 30%" é da AMIL).
export const operadoraDoPlano = (nome) => String(nome || "").trim().split(/\s+/)[0].toLocaleUpperCase("pt-BR");
const nomeDoPlano = (nome) => String(nome || "").trim().replace(/\s+/g, " ").toLocaleUpperCase("pt-BR");

// Só na tela Mensagens Prontas: os planos CNPJ se agrupam por operadora (a mensagem é a mesma para todos os planos
// AMIL CNPJ, por exemplo). Os de adesão não, porque cada um tem a sua administradora: cada plano tem a sua mensagem.
// O contrato guarda só o nome do plano, então os de adesão com o mesmo nome (de entidades diferentes) são um só.
export function grupoDaMensagem({ nome, categoria }) {
  const chave = categoria === "CNPJ" ? operadoraDoPlano(nome) : nomeDoPlano(nome);
  return { id: `${categoria}|${chave}`, nome: chave, tipo: categoria };
}

// Troca os campos pelos dados do contrato. Campo sem dado some, sem deixar "·" ou "**" sobrando na linha
// (ex.: "Olá, *{nome}*!" sem nome vira "Olá!").
export function preencherMensagemPronta(texto, { cliente, plano, corretor = {} }) {
  const campos = {
    nome: String(cliente || "").trim().split(/\s+/)[0] || "",
    plano: String(plano || "").trim(),
    corretor: String(corretor.nome || "").trim(),
    empresa: String(corretor.empresa || "").trim(),
    telefone: String(corretor.fone || "").trim(),
  };
  return String(texto || "")
    .replace(/\{(nome|plano|corretor|empresa|telefone)\}/gi, (_, c) => campos[c.toLowerCase()])
    .split("\n")
    .map((l) => l.replace(/\*\*|__/g, "").replace(/^\s*·\s*|\s*·\s*$/g, "").replace(/,\s*!/g, "!").trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const escHtml = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

export function waHtml(t) {
  return escHtml(t).replace(/\*([^*\n]+)\*/g, "<b>$1</b>").replace(/(^|[\s(])_([^_\n]+)_/g, "$1<i>$2</i>");
}

/* ---------- resgate ---------- */
// Texto que vai sozinho, pelo WhatsApp, para quem cotou há mais de 90 dias e não fechou.
export const MENSAGEM_RESGATE_PADRAO = [
  "Olá, {nome}! Tudo bem? 😊",
  "",
  "Aqui é {corretor}, especialista em planos de saúde.",
  "",
  "Há algum tempo fizemos uma cotação para você. Gostaria de saber se ainda tem interesse em contratar um plano.",
  "",
  "Posso atualizar sua cotação com os valores e condições atuais, buscando a melhor opção para você, sem compromisso!",
].join("\n");

const primeiroNomeBonito = (nome) => {
  const p = String(nome || "").trim().split(/\s+/)[0] || "";
  return p ? p[0].toLocaleUpperCase("pt-BR") + p.slice(1).toLocaleLowerCase("pt-BR") : "";
};

// Troca {nome} (primeiro nome do cliente), {plano}, {corretor} e {empresa}. Sem o nome, "Olá, {nome}!" vira "Olá!".
export function mensagemResgate(modelo, { cliente = "", plano = "", corretor = "", empresa = "" } = {}) {
  const nome = primeiroNomeBonito(cliente);
  let texto = String(modelo || "").trim() || MENSAGEM_RESGATE_PADRAO;
  if (!nome) texto = texto.replace(/,?[ \t]*\{nome\}/g, "");
  const valores = { nome, plano: plano || "de saúde", corretor: corretor || "o seu corretor", empresa };
  return texto.replace(/\{(nome|plano|corretor|empresa)\}/g, (_, v) => valores[v]).replace(/[ \t]{2,}/g, " ").trim();
}
