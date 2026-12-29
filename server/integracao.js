// API só de leitura para um assistente de fora do sistema (o Muse, da Meta): o que entrou de novo e o resumo do dia.
// Ele roda na nuvem de outra empresa, e a página de privacidade diz que o pedido do cliente vai só para a equipe: nada que
// identifique o cliente entra na resposta, nem o nome (LGPD). O que ele digita livremente também não: o assistente lê as
// respostas, e um texto desses poderia tentar dar ordens a ele.
import express from "express";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { validarDia } from "../public/js/mensalidade.js";
import { limitarPedidos } from "./protecao.js";

export const CAMINHO = "/integracao/v1";
const UM_DIA = 24 * 60 * 60_000, UM_MINUTO = 60_000;
const POR_VEZ = 100, LINHAS_NO_TEXTO = 20;

/* ---------- chave ---------- */
// O banco guarda só o hash: a chave aparece uma vez, quando é gerada. Gerar outra troca a de antes.
const hashDa = (chave) => createHash("sha256").update(chave).digest();
export function gerarChave(banco, agora = new Date()) {
  const chave = `hub_${randomBytes(32).toString("base64url")}`;
  banco.gravarValor("integracao", { hash: hashDa(chave).toString("hex"), final: chave.slice(-4), criadaEm: agora.toISOString() });
  banco.gravarValor("integracaoUso", null);
  return chave;
}
export const desligar = (banco) => banco.gravarValor("integracao", null);
export function estadoDaIntegracao(banco) {
  const c = banco.lerValor("integracao");
  return c ? { ligada: true, final: c.final, criadaEm: c.criadaEm, ultimoAcesso: banco.lerValor("integracaoUso") } : { ligada: false };
}
function chaveCerta(banco, req) {
  const guardada = banco.lerValor("integracao")?.hash;
  const enviada = /^Bearer +(\S+)$/i.exec(req.get("authorization") ?? "")?.[1] ?? req.get("x-api-key") ?? "";
  return !!guardada && !!enviada && timingSafeEqual(hashDa(enviada), Buffer.from(guardada, "hex"));
}

/* ---------- textos ---------- */
// O dia é sempre o de Brasília, sem horário de verão.
const FUSO = "America/Sao_Paulo";
const diaDe = (data) => new Date(data.getTime() - 3 * 60 * UM_MINUTO).toISOString().slice(0, 10);
const inicioDo = (dia) => new Date(`${dia}T00:00:00-03:00`);
const horaDe = (iso) => new Date(iso).toLocaleTimeString("pt-BR", { timeZone: FUSO, hour: "2-digit", minute: "2-digit" });
const diaBR = (dia) => dia.split("-").reverse().join("/");
const contar = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const paraQuem = (tipo) => (tipo === "PF" ? "pessoa física" : "empresa (CNPJ)");

function paraOAssistente(n) {
  const comum = { id: n.id, em: n.em, para: paraQuem(n.tipo), pessoas: n.pessoas, cidade: n.uf && n.municipio ? `${n.municipio} - ${n.uf}` : "" };
  if (n.oQue === "cotacao") return { oQue: "cotacao", ...comum, vendedor: n.vendedor, planos: n.planos };
  return { oQue: "pedido", ...comum, origem: n.doSite ? "página do site" : "link do Instagram", vendedor: n.naFila ? "" : n.vendedor, pediuDeNovo: n.deNovo };
}
function linha(n, hoje) {
  const dia = diaDe(new Date(n.em)), quando = dia === hoje ? horaDe(n.em) : `${diaBR(dia).slice(0, 5)} às ${horaDe(n.em)}`;
  const dados = [n.para, contar(n.pessoas, "pessoa", "pessoas"), n.cidade || "cidade fora da lista"].join(", ");
  if (n.oQue === "cotacao") return `${quando} · Cotação${n.vendedor ? ` de ${n.vendedor}` : ""}: ${dados}${n.planos.length ? ` (${n.planos.slice(0, 3).join(", ")}${n.planos.length > 3 ? ` e mais ${n.planos.length - 3}` : ""})` : ""}`;
  return `${quando} · ${n.pediuDeNovo ? "Cliente pediu de novo" : "Pedido de cliente"} pel${n.origem === "página do site" ? "a página do site" : "o link do Instagram"}${n.vendedor ? ` de ${n.vendedor}` : ""}: ${dados}`;
}

function resumoDoDia(banco, dia, agora) {
  const inicio = inicioDo(dia), fim = new Date(inicio.getTime() + UM_DIA), antes = new Date(inicio.getTime() - UM_DIA);
  const n = banco.numerosEntre(inicio.toISOString(), fim.toISOString()), parcial = agora < fim;
  const { cotacoes: diaAnterior } = banco.numerosEntre(antes.toISOString(), inicio.toISOString());
  const { esperando, paraConferir } = banco.pedidosParados();
  const semana = inicio.toLocaleDateString("pt-BR", { timeZone: FUSO, weekday: "long" });
  const texto = [
    `Resumo de ${diaBR(dia)}, ${semana}${parcial ? ` (até ${horaDe(agora)})` : ""}`,
    `Cotações feitas: ${n.cotacoes} (no dia anterior: ${diaAnterior})`,
    ...n.porVendedor.map((v) => `- ${v.vendedor || "Sem vendedor"}: ${v.cotacoes}`),
    `Pedidos de clientes: ${n.pedidosDoSite + n.pedidosDoInstagram}${n.pedidosDoSite + n.pedidosDoInstagram ? ` (${n.pedidosDoSite} pela página do site e ${n.pedidosDoInstagram} pelo Instagram)` : ""}`,
    `Propostas aceitas: ${n.aceites}`,
    `Contratos cadastrados: ${n.contratos}`,
    `Pedidos esperando atendimento agora: ${esperando}`,
    ...(paraConferir ? [`Pedidos separados para conferir: ${paraConferir}`] : []),
  ].join("\n");
  return { dia, parcial, texto, ...n, cotacoesNoDiaAnterior: diaAnterior, esperandoAtendimentoAgora: esperando, separadosParaConferir: paraConferir };
}

/* ---------- rotas ---------- */
export function criarIntegracao({ banco, relogio = () => new Date() }) {
  const rotas = express.Router();
  let usoGravado = 0;
  // Um assistente consulta poucas vezes por hora: o limite segura quem tenta adivinhar a chave ou um conector em repetição.
  rotas.use(limitarPedidos({ max: 60 }));
  rotas.use((req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    if (!chaveCerta(banco, req)) {
      res.setHeader("WWW-Authenticate", "Bearer");
      return res.status(401).json({ erro: "Chave ausente ou errada. Envie o cabeçalho Authorization: Bearer com a chave gerada em Configurações > Muse IA." });
    }
    // A tela mostra o último acesso; uma gravação por minuto basta.
    const agora = relogio();
    if (Math.abs(agora - usoGravado) >= UM_MINUTO || !banco.lerValor("integracaoUso")) {
      usoGravado = agora.getTime();
      banco.gravarValor("integracaoUso", agora.toISOString());
    }
    next();
  });

  // depois: o valor de "proxima" da resposta anterior. Cada busca vai dele até agora, sem incluir o instante de agora: nada se
  // repete nem se perde entre duas buscas. Sem ele, as últimas 24 horas.
  rotas.get("/novas", (req, res) => {
    const agora = relogio(), pedido = req.query.depois;
    // Na URL, o "+" do fuso chega como espaço.
    const depois = pedido === undefined || pedido === "" ? new Date(agora.getTime() - UM_DIA) : /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[ +-]\d\d:\d\d)$/.test(pedido) ? new Date(pedido.replace(" ", "+")) : null;
    if (!depois || Number.isNaN(depois.getTime())) return res.status(400).json({ erro: "O valor de depois é inválido. Use o valor de proxima da última resposta, como 2026-12-29T13:00:00.000Z." });
    const achadas = depois < agora ? banco.novidadesEntre(depois.toISOString(), agora.toISOString(), POR_VEZ + 1) : [];
    // Passou do limite: esta resposta para antes da primeira que ficou de fora, e a próxima busca começa nela.
    const corte = achadas[POR_VEZ]?.em, novas = (corte ? achadas.filter((n) => n.em < corte) : achadas).map(paraOAssistente);
    const cotacoes = novas.filter((n) => n.oQue === "cotacao").length, pedidos = novas.length - cotacoes, hoje = diaDe(agora);
    const partes = [cotacoes ? contar(cotacoes, "cotação nova", "cotações novas") : "", pedidos ? contar(pedidos, "pedido de cliente", "pedidos de clientes") : ""].filter(Boolean);
    const linhas = novas.slice(0, LINHAS_NO_TEXTO).map((n) => linha(n, hoje));
    if (novas.length > LINHAS_NO_TEXTO) linhas.push(`E mais ${novas.length - LINHAS_NO_TEXTO}.`);
    res.json({ total: novas.length, texto: novas.length ? [`${partes.join(" e ")}:`, ...linhas].join("\n") : "Nenhuma novidade.", novas, temMais: !!corte, proxima: corte ?? agora.toISOString() });
  });

  // dia: hoje (o padrão), ontem ou uma data, como 2026-12-29.
  rotas.get("/resumo", (req, res) => {
    const agora = relogio(), hoje = diaDe(agora), pedido = req.query.dia || "hoje";
    const dia = pedido === "hoje" ? hoje : pedido === "ontem" ? diaDe(new Date(agora.getTime() - UM_DIA)) : pedido;
    if (typeof dia !== "string" || !validarDia(dia) || dia > hoje) return res.status(400).json({ erro: "O dia é inválido. Use hoje, ontem ou uma data que já passou, como 2026-12-29." });
    res.json(resumoDoDia(banco, dia, agora));
  });

  rotas.use((_req, res) => res.status(404).json({ erro: `Endereço não encontrado. Use GET ${CAMINHO}/novas ou GET ${CAMINHO}/resumo.` }));
  // eslint-disable-next-line no-unused-vars
  rotas.use((err, _req, res, _next) => {
    console.error("Muse IA:", err);
    res.status(500).json({ erro: "Não deu para responder agora. Tente de novo em alguns minutos." });
  });
  return rotas;
}
