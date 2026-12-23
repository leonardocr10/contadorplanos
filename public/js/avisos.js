// Sino no alto do menu: o cliente pediu uma cotação pelo site, abriu a proposta, respondeu, aceitou ou concluiu os
// documentos, alguém pediu para não receber mensagens e, para o administrador, backup com falha, disco enchendo e WhatsApp que caiu. Abrir a lista marca os avisos como vistos; "Limpar tudo" apaga a lista.
import { $, api, avisoCentral, esc, pode, show, toast } from "./estado.js";
import { confirmar } from "./grade.js";
import { abrirNosAceites, carregarAceites } from "./aceites.js";
import { abrirNaBase } from "./base-clientes.js";
import { abrirNoHistorico } from "./historico.js";
import { marcarSelo } from "./leads.js";
import { abrirNoLead } from "./posts.js";
import { abrirNoSite } from "./site.js";

const ICONES = {
  aceite: '<circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/>',
  documentos: '<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
  abriu: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.8"/>',
  respondeu: '<path d="M21 11.5a8.4 8.4 0 0 1-12.2 7.5L3 21l2-5.8A8.4 8.4 0 1 1 21 11.5Z"/><path d="M8.5 10h7M8.5 13.5h4.5"/>',
  post: '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><path d="M17.5 6.5h.01"/>',
  site: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.500 2.600 3.800 5.600 3.800 9s-1.300 6.400-3.800 9c-2.500-2.600-3.800-5.600-3.800-9S9.500 5.600 12 3z"/>',
  saiu: '<circle cx="12" cy="12" r="9"/><path d="m5.8 5.8 12.4 12.4"/>',
  alerta: '<path d="M12 4 2.8 20h18.4Z"/><path d="M12 10v4.5M12 17.3h.01"/>',
};
const DO_SERVIDOR = ["backup", "disco", "whatsapp"];
let ligado = false, itens = [], ultimo = null;
const TITULO = document.title;

const quando = (iso) => {
  const min = Math.round((Date.now() - new Date(iso)) / 60_000);
  return min < 1 ? "agora" : min < 60 ? `há ${min} min` : new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
};
// O que abre ao clicar; null quando o aviso é só informativo.
const destino = (a) => (["aceite", "documentos"].includes(a.tipo) && pode("aceites") ? "aceites"
  : a.alvo && ["abriu", "respondeu"].includes(a.tipo) && pode("historico") ? "historico" : a.alvo && a.tipo === "respondeu-base" && pode("clientes") ? "clientes" : a.tipo === "site" && pode("site") ? "site" : a.tipo === "post" && pode("posts") ? "posts" : a.tipo === "backup" ? "backup" : a.tipo === "whatsapp" && pode("resgate") ? "resgate" : null);
const linha = (a) => {
  const miolo = `<span class="onl-ico ${DO_SERVIDOR.includes(a.tipo) ? "avi-alerta" : a.tipo === "saiu" ? "" : "admin"}"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONES[a.tipo.replace("-base", "")] ?? ICONES.alerta}</svg></span>
    <span class="avi-texto"><span>${esc(a.texto)}</span><small>${esc(quando(a.em))}</small></span>${a.lido ? "" : '<i class="avi-novo" title="Novo"></i>'}`;
  return `<li>${destino(a) ? `<button type="button" class="onl-botao" data-id="${a.id}">${miolo}</button>` : miolo}</li>`;
};

function desenhar(novos) {
  const texto = novos ? `${novos} ${novos === 1 ? "aviso novo" : "avisos novos"}` : "Avisos";
  const botao = $("#menu-avisos");
  botao.title = texto;
  botao.querySelector(".sr").textContent = texto;
  $("#menu-avisos-n").textContent = novos > 99 ? "99+" : novos || "";
  // Na aba do navegador também: dá para ver que chegou algo com o sistema em outra aba.
  document.title = novos ? `(${novos > 99 ? "99+" : novos}) ${TITULO}` : TITULO;
  $("#avi-limpar").hidden = !itens.length;
  if ($("#painel-avisos").matches(":popover-open")) $("#avi-lista").innerHTML = itens.map(linha).join("") || '<li class="onl-vazio">Nenhum aviso por aqui.</li>';
}

/* ---------- aviso no computador, com o sistema em outra aba ---------- */
// Só no computador: no celular, o navegador não mostra este tipo de aviso. A escolha vale para este navegador.
const NO_COMPUTADOR = "cotador.avisarLead", celular = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
const querAvisar = () => { try { return localStorage.getItem(NO_COMPUTADOR) === "1"; } catch { return false; } };
function guardarEscolha(sim) { try { if (sim) localStorage.setItem(NO_COMPUTADOR, "1"); else localStorage.removeItem(NO_COMPUTADOR); } catch { /* vale só até fechar */ } }
function desenharEscolha() {
  const caixa = $("#avi-navegador"), barrado = "Notification" in window && Notification.permission === "denied";
  caixa.hidden = celular || !("Notification" in window) || !window.isSecureContext || (!pode("posts") && !pode("site"));
  if (caixa.hidden) return;
  $("#avi-ligar").checked = querAvisar() && Notification.permission === "granted";
  $("#avi-ligar").disabled = barrado;
  $("#avi-navegador-texto").textContent = barrado ? "O navegador está bloqueando os avisos deste site. Libere as notificações no cadeado ao lado do endereço." : "Avisar no computador quando chegar lead e o sistema estiver em outra aba";
}
async function escolherAviso() {
  const sim = $("#avi-ligar").checked;
  if (sim && Notification.permission === "default") await Notification.requestPermission();
  guardarEscolha(sim && Notification.permission === "granted");
  desenharEscolha();
}
function avisarNoComputador(a) {
  if (celular || !querAvisar() || !("Notification" in window) || Notification.permission !== "granted") return;
  try {
    // tag: com o sistema aberto em duas abas, o mesmo aviso aparece uma vez só.
    const n = new Notification("HubSaúde", { body: a.texto, tag: `cotador-${a.id}`, icon: "/img/icone-app-192.png" });
    n.onclick = () => { window.focus(); n.close(); abrir(a); };
  } catch { /* o navegador não deixou: o aviso continua no sino */ }
}

/* ---------- aviso de lead no WhatsApp do vendedor ---------- */
// Só aparece para quem recebe: o administrador liga em Leads Instagram e em Leads Site, e cada um pode desligar o seu (vale para os dois).
let noWhatsApp = null;
const RECADO_DO_ZAP = { "sem-telefone": "Para receber os avisos de lead no WhatsApp, cadastre o seu telefone em Configurações > Meus dados.", "sem-whatsapp": "O telefone do seu cadastro não tem WhatsApp. Acerte em Configurações > Meus dados para receber os avisos de lead." };
function desenharEscolhaDoZap() {
  $("#avi-whatsapp").hidden = !noWhatsApp;
  if (!noWhatsApp) return;
  const recado = RECADO_DO_ZAP[noWhatsApp.motivo];
  $("#avi-zap").checked = noWhatsApp.recebe && !recado;
  $("#avi-zap").disabled = !!recado;
  $("#avi-zap-texto").textContent = recado ?? "Avisar no meu WhatsApp quando chegar lead, das 8h às 20h";
}
async function escolherZap() {
  const recebe = $("#avi-zap").checked;
  try {
    await api("/api/avisos/whatsapp", { metodo: "PUT", json: { recebe } });
    noWhatsApp = { recebe, motivo: recebe ? "" : "desligou" };
  } catch (e) {
    toast(e.message, "erro");
  }
  desenharEscolhaDoZap();
}

export async function atualizarAvisos() {
  if (!ligado) return;
  let r;
  try {
    r = await api("/api/avisos", { automatico: true });
  } catch {
    return; // a próxima volta tenta de novo
  }
  itens = r.itens;
  noWhatsApp = r.noWhatsApp;
  desenharEscolhaDoZap();
  marcarSelo("#site-selo", r.siteNovos);
  marcarSelo("#posts-selo", r.postsNovos);
  // Chegou com a tela aberta: aparece também no canto, sem precisar abrir a lista.
  const chegaram = ultimo === null ? [] : itens.filter((a) => a.id > ultimo && !a.lido), chegou = chegaram[0];
  ultimo = Math.max(ultimo ?? 0, itens[0]?.id ?? 0);
  desenhar(r.novos);
  if (chegou && !document.hidden) toast(chegou.texto);
  if (document.hidden) chegaram.filter((a) => ["post", "site"].includes(a.tipo) && destino(a)).slice(0, 3).forEach(avisarNoComputador);
}

function posicionar() {
  const painel = $("#painel-avisos"), b = $("#menu-avisos").getBoundingClientRect(), topo = b.bottom + 8;
  painel.style.top = `${topo}px`;
  painel.style.left = `${Math.max(8, Math.min(b.left, document.documentElement.clientWidth - painel.offsetWidth - 8))}px`;
  painel.style.maxHeight = `${Math.min(560, innerHeight - topo - 12)}px`;
}

// O que chegar enquanto a pergunta está na tela continua na lista: só sai até o mais novo que a pessoa viu.
async function limpar() {
  const ate = itens[0]?.id;
  if (!ate) return;
  $("#painel-avisos").hidePopover();
  if (!(await confirmar({ titulo: "Limpar os avisos?", texto: "Todos os avisos da sua lista são apagados e não voltam. Os leads, aceites e cotações continuam nas telas deles.", botao: "Limpar tudo", perigo: true }))) return;
  try {
    await api("/api/avisos/limpar", { metodo: "POST", json: { ate } });
    avisoCentral("Avisos limpos");
  } catch (e) {
    toast(e.message, "erro");
  }
  await atualizarAvisos();
}

async function abrir(a) {
  $("#painel-avisos").hidePopover();
  const onde = destino(a);
  if (onde === "backup") { show("configuracoes"); document.querySelector('#cfg-menu [data-abre="backup"]').click(); return; }
  if (onde === "site") { abrirNoSite(a.alvo); return; }
  if (onde === "posts") { abrirNoLead(a.alvo); return; }
  if (onde === "resgate") { show("resgate"); return; }
  if (onde === "historico") { abrirNoHistorico(a.alvo); return; }
  if (onde === "clientes") { abrirNaBase(a.alvo); return; }
  await carregarAceites().catch(() => {});
  if (!abrirNosAceites(a.alvo, a.tipo === "documentos" ? "recebidos" : "")) toast("Este aceite não está mais na lista.");
}

// Na visão de outra pessoa o sino some: os avisos são de cada um.
export function iniciarAvisos(eu) {
  ligado = !!eu?.id && !eu.verComo;
  const botao = $("#menu-avisos"), painel = $("#painel-avisos");
  botao.hidden = !ligado;
  if (!ligado) return;
  if (!botao.dataset.pronto) {
    botao.dataset.pronto = "1";
    painel.addEventListener("toggle", async (e) => {
      const aberto = e.newState === "open";
      botao.setAttribute("aria-expanded", String(aberto));
      if (!aberto) return;
      desenharEscolha();
      await atualizarAvisos();
      posicionar();
      if (!itens.some((a) => !a.lido)) return;
      // A lista aberta continua mostrando quais eram novos; o número do sino zera.
      try { await api("/api/avisos/lidos", { metodo: "POST", json: { ate: itens[0].id }, automatico: true }); desenhar(0); } catch { /* fica como novo */ }
    });
    $("#avi-limpar").onclick = limpar;
    $("#avi-ligar").onchange = escolherAviso;
    $("#avi-zap").onchange = escolherZap;
    $("#avi-lista").onclick = (e) => {
      const a = itens.find((x) => String(x.id) === e.target.closest("button")?.dataset.id);
      if (a) abrir(a);
    };
    addEventListener("resize", () => { if (painel.matches(":popover-open")) posicionar(); });
  }
  atualizarAvisos();
}
