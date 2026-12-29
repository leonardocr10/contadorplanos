// API só de leitura para um assistente de fora do sistema (o Muse, da Meta): os leads novos do site e do Instagram e o resumo do dia.
// Cada login tem a sua chave, inclusive o administrador, e ela lê só os leads que ele vê em Leads Instagram e em Leads Site.
// Ele roda na nuvem de outra empresa, e a página de privacidade diz que o pedido do cliente vai só para a equipe: nada que
// identifique o cliente entra na resposta, nem o nome (LGPD). O que ele digita livremente também não: o assistente lê as
// respostas, e um texto desses poderia tentar dar ordens a ele.
import express from "express";
import { createHash, randomBytes } from "node:crypto";
import { validarDia } from "../public/js/mensalidade.js";
import { atende } from "./permissoes.js";
import { limitarPedidos } from "./protecao.js";

export const CAMINHO = "/integracao/v1";
const UM_DIA = 24 * 60 * 60_000, UM_MINUTO = 60_000;
const POR_VEZ = 100, LINHAS_NO_TEXTO = 20;

/* ---------- chave ---------- */
// O banco guarda só o hash: a chave aparece uma vez, quando é gerada. Gerar outra troca a de antes.
const hashDa = (chave) => createHash("sha256").update(chave).digest("hex");
export function gerarChave(banco, usuarioId, agora = new Date()) {
  const chave = `hub_${randomBytes(32).toString("base64url")}`;
  banco.gravarChaveDaIntegracao(usuarioId, { hash: hashDa(chave), final: chave.slice(-4), criadaEm: agora.toISOString() });
  return chave;
}
export function estadoDaIntegracao(banco, usuarioId) {
  const c = banco.chaveDaIntegracao(usuarioId);
  return c ? { ligada: true, ...c } : { ligada: false };
}
// De quem é a chave enviada e o que ele lê. Só vale com o login ativo e com a tela Muse IA liberada, e segue o acesso de agora
// a Leads Site e Leads Instagram: tirar uma tela do login tira os leads dela da resposta.
function leitorDoPedido(banco, req) {
  const enviada = /^Bearer +(\S+)$/i.exec(req.get("authorization") ?? "")?.[1] ?? req.get("x-api-key") ?? "";
  const dono = enviada && banco.donoDaChave(hashDa(enviada)), u = dono && banco.obterUsuario(dono.usuarioId);
  if (!u?.ativo || !atende(u.permissoes.muse, "ver")) return null;
  return { id: u.id, admin: u.perfil === "admin", site: atende(u.permissoes.site, "ver"), instagram: atende(u.permissoes.posts, "ver"), ultimoAcesso: dono.ultimoAcesso };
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

const paraOAssistente = (l) => ({
  id: l.id, em: l.em, origem: l.doSite ? "site" : "Instagram", pediuDeNovo: l.deNovo, repassado: l.repassado, semVendedor: l.semVendedor,
  para: paraQuem(l.tipo), pessoas: l.pessoas, cidade: l.uf && l.municipio ? `${l.municipio} - ${l.uf}` : "",
});
function linha(l, hoje) {
  const dia = diaDe(new Date(l.em)), quando = dia === hoje ? horaDe(l.em) : `${diaBR(dia).slice(0, 5)} às ${horaDe(l.em)}`;
  const dados = [l.para, contar(l.pessoas, "pessoa", "pessoas"), l.cidade || "cidade fora da lista"].join(", ");
  return `${quando} · Lead do ${l.origem}${l.pediuDeNovo ? " (o cliente pediu de novo)" : l.repassado ? " (repassado para você)" : l.semVendedor ? " (sem vendedor, na fila de Leads Site)" : ""}: ${dados}`;
}

function resumoDoDia(banco, leitor, dia, agora) {
  const inicio = inicioDo(dia), fim = new Date(inicio.getTime() + UM_DIA), antes = new Date(inicio.getTime() - UM_DIA);
  const { doSite, doInstagram } = banco.leadsNoPeriodo(leitor, inicio.toISOString(), fim.toISOString()), vespera = banco.leadsNoPeriodo(leitor, antes.toISOString(), inicio.toISOString());
  const { esperando, paraConferir } = banco.leadsParadosAgora(leitor), total = doSite + doInstagram, noDiaAnterior = vespera.doSite + vespera.doInstagram, parcial = agora < fim;
  const semana = inicio.toLocaleDateString("pt-BR", { timeZone: FUSO, weekday: "long" });
  const texto = [
    `Resumo de ${diaBR(dia)}, ${semana}${parcial ? ` (até ${horaDe(agora)})` : ""}`,
    `Leads novos: ${total} (no dia anterior: ${noDiaAnterior})`,
    // Só as telas que o login tem.
    ...(leitor.site ? [`- Site: ${doSite}`] : []),
    ...(leitor.instagram ? [`- Instagram: ${doInstagram}`] : []),
    `Esperando atendimento agora: ${esperando}`,
    ...(paraConferir ? [`Separados para conferir: ${paraConferir}`] : []),
  ].join("\n");
  return { dia, parcial, texto, total, doSite, doInstagram, noDiaAnterior, esperandoAtendimentoAgora: esperando, separadosParaConferir: paraConferir };
}

/* ---------- rotas ---------- */
export function criarIntegracao({ banco, relogio = () => new Date() }) {
  const rotas = express.Router();
  rotas.use((req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    req.leitor = leitorDoPedido(banco, req);
    next();
  });
  // Um assistente consulta poucas vezes por hora: o limite segura quem tenta adivinhar uma chave ou um conector em repetição.
  // Com a chave certa, ele conta por login: as consultas do Muse de vários vendedores podem sair do mesmo endereço.
  rotas.use(limitarPedidos({ max: 60, so: (req) => !req.leitor }));
  rotas.use(limitarPedidos({ max: 60, so: (req) => !!req.leitor, de: (req) => req.leitor?.id }));
  rotas.use((req, res, next) => {
    if (!req.leitor) {
      res.setHeader("WWW-Authenticate", "Bearer");
      return res.status(401).json({ erro: "Chave ausente, errada ou sem acesso. Envie o cabeçalho Authorization: Bearer com a chave gerada em Configurações > Muse IA." });
    }
    // A tela mostra o último acesso; uma gravação por minuto basta.
    const agora = relogio(), { id, ultimoAcesso } = req.leitor;
    if (!ultimoAcesso || Math.abs(agora - new Date(ultimoAcesso)) >= UM_MINUTO) banco.marcarUsoDaChave(id, agora.toISOString());
    next();
  });

  // depois: o valor de "proxima" da resposta anterior. Cada busca vai dele até agora, sem incluir o instante de agora: nada se
  // repete nem se perde entre duas buscas. Sem ele, as últimas 24 horas.
  rotas.get("/novas", (req, res) => {
    const agora = relogio(), pedido = req.query.depois;
    // Na URL, o "+" do fuso chega como espaço.
    const depois = pedido === undefined || pedido === "" ? new Date(agora.getTime() - UM_DIA) : /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[ +-]\d\d:\d\d)$/.test(pedido) ? new Date(pedido.replace(" ", "+")) : null;
    if (!depois || Number.isNaN(depois.getTime())) return res.status(400).json({ erro: "O valor de depois é inválido. Use o valor de proxima da última resposta, como 2026-12-29T13:00:00.000Z." });
    const achadas = depois < agora ? banco.leadsEntre(req.leitor, depois.toISOString(), agora.toISOString(), POR_VEZ + 1) : [];
    // Passou do limite: esta resposta para antes da primeira que ficou de fora, e a próxima busca começa nela.
    const corte = achadas[POR_VEZ]?.em, leads = (corte ? achadas.filter((l) => l.em < corte) : achadas).map(paraOAssistente), hoje = diaDe(agora);
    const doSite = leads.filter((l) => l.origem === "site").length, doInstagram = leads.length - doSite;
    const partes = [doSite ? `${doSite} do site` : "", doInstagram ? `${doInstagram} do Instagram` : ""].filter(Boolean).join(" e ");
    const linhas = leads.slice(0, LINHAS_NO_TEXTO).map((l) => linha(l, hoje));
    if (leads.length > LINHAS_NO_TEXTO) linhas.push(`E mais ${leads.length - LINHAS_NO_TEXTO}.`);
    res.json({ total: leads.length, texto: leads.length ? [`${contar(leads.length, "lead novo", "leads novos")} (${partes}):`, ...linhas].join("\n") : "Nenhum lead novo.", leads, temMais: !!corte, proxima: corte ?? agora.toISOString() });
  });

  // dia: hoje (o padrão), ontem ou uma data, como 2026-12-29.
  rotas.get("/resumo", (req, res) => {
    const agora = relogio(), hoje = diaDe(agora), pedido = req.query.dia || "hoje";
    const dia = pedido === "hoje" ? hoje : pedido === "ontem" ? diaDe(new Date(agora.getTime() - UM_DIA)) : pedido;
    if (typeof dia !== "string" || !validarDia(dia) || dia > hoje) return res.status(400).json({ erro: "O dia é inválido. Use hoje, ontem ou uma data que já passou, como 2026-12-29." });
    res.json(resumoDoDia(banco, req.leitor, dia, agora));
  });

  rotas.use((_req, res) => res.status(404).json({ erro: `Endereço não encontrado. Use GET ${CAMINHO}/novas ou GET ${CAMINHO}/resumo.` }));
  // eslint-disable-next-line no-unused-vars
  rotas.use((err, _req, res, _next) => {
    console.error("Muse IA:", err);
    res.status(500).json({ erro: "Não deu para responder agora. Tente de novo em alguns minutos." });
  });
  return rotas;
}
