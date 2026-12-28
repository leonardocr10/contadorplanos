// Estado compartilhado entre as telas, chamadas à API e pequenos utilitários de interface.
import { VIEW_PARA_TELA, VIEWS_LIVRES } from "./telas.js";
export const $ = (s) => document.querySelector(s);
import { esc } from "./html.js";
export { esc };

export const S = {
  plans: [], loaded: false, dbErr: null,
  eu: null, tipo: "PF", uf: "MG", municipio: "Uberlândia", recomecarHistorico: false, selected: [], over: {}, vidas: Array(10).fill(0), nascimentos: [],
  hist: [], histLoaded: false, histErr: null,
  cor: { nome: "", fone: "", empresa: "" },
  leituraDisponivel: false,
  linkAtivo: false,
  linkLocal: true,
};

let renderizar = () => {};
export const definirRender = (fn) => { renderizar = fn; };
export const render = () => renderizar();

// Toda mensagem do sistema aparece numa caixa no canto de cima, com uma barra que mostra o tempo até ela sumir.
// Some sozinha, no × ou com um clique; com o mouse em cima, a barra para e a mensagem fica.
// O tipo muda o ícone e a cor: sucesso, aviso (o que fazer a seguir) ou erro.
const ICONE_SVG = (desenho) => `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">${desenho}</svg>`;
const ICONES_DO_AVISO = {
  sucesso: ICONE_SVG('<circle cx="12" cy="12" r="11" fill="currentColor"/><path d="m7 12.5 3.2 3.2L17 9" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>'),
  aviso: ICONE_SVG('<circle cx="12" cy="12" r="11" fill="currentColor"/><path d="M12 11v6" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/><circle cx="12" cy="7.3" r="1.5" fill="#fff"/>'),
  erro: ICONE_SVG('<circle cx="12" cy="12" r="11" fill="currentColor"/><path d="M12 6.5v7" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/><circle cx="12" cy="17" r="1.5" fill="#fff"/>'),
};
// Toda mensagem fica o mesmo tempo na tela.
const TEMPO_DO_AVISO = 2500;
let barraDoAviso = null;
// O aviso vai para dentro da janela aberta, para aparecer por cima dela. As janelas das grades são recriadas a cada
// atualização da tela: guardado aqui, o aviso não se perde junto com a janela e volta para o lugar certo no próximo uso.
let elementoDoAviso = null;
const aviso = () => (elementoDoAviso ??= $("#aviso-central"));
function esconderAviso() {
  const el = aviso();
  barraDoAviso?.cancel();
  barraDoAviso = null;
  el.classList.add("saindo");
  clearTimeout(avisoCentral.fim);
  avisoCentral.fim = setTimeout(() => (el.hidden = true), 250);
}
export function avisoCentral(texto, tipo = "sucesso") {
  const el = aviso();
  const destino = [...document.querySelectorAll("dialog[open]")].pop() ?? document.body;
  if (el.parentElement !== destino) destino.append(el);
  el.dataset.tipo = tipo;
  el.setAttribute("role", tipo === "erro" ? "alert" : "status");
  el.querySelector(".aviso-central-icone").innerHTML = ICONES_DO_AVISO[tipo];
  el.querySelector("b").textContent = texto;
  el.hidden = false;
  el.classList.remove("saindo");
  clearTimeout(avisoCentral.fim);
  el.onclick = esconderAviso;
  // A barra diminui até zero e, ao terminar, a mensagem some; o mouse em cima pausa as duas coisas.
  barraDoAviso?.cancel();
  barraDoAviso = el.querySelector(".aviso-central-tempo").animate([{ transform: "scaleX(1)" }, { transform: "scaleX(0)" }], { duration: TEMPO_DO_AVISO, fill: "forwards" });
  barraDoAviso.onfinish = esconderAviso;
  el.onmouseenter = () => barraDoAviso?.pause();
  el.onmouseleave = () => barraDoAviso?.play();
}

export const toast = (texto, tipo = "aviso") => avisoCentral(texto, tipo);

// Pergunta numa janela por cima de tudo; devolve true só quando a pessoa confirma.
export const confirmar = ({ titulo, texto, botao }) => new Promise((responder) => {
  const dlg = document.createElement("dialog");
  dlg.className = "men-modal cli-editar";
  dlg.setAttribute("aria-label", titulo);
  dlg.innerHTML = `<header class="men-modal-topo"><h2>${esc(titulo)}</h2><button class="gaveta-fechar" type="button" data-nao aria-label="Fechar">×</button></header>
    <div class="men-modal-corpo"><p style="margin:0">${esc(texto)}</p></div>
    <footer class="men-modal-rodape"><button class="btn" type="button" data-nao>Cancelar</button><button class="btn primary" type="button" data-sim>${esc(botao)}</button></footer>`;
  const fim = (sim) => { if (dlg.open) dlg.close(); dlg.remove(); responder(sim); };
  dlg.querySelectorAll("[data-nao]").forEach((b) => (b.onclick = () => fim(false)));
  dlg.querySelector("[data-sim]").onclick = () => fim(true);
  dlg.addEventListener("close", () => fim(false));
  document.body.append(dlg);
  dlg.showModal();
  dlg.querySelector("footer [data-nao]").focus();
});

// Só para decidir o que aparece na tela: a permissão de verdade é conferida no servidor.
export const eAdmin = () => S.eu?.perfil === "admin";
const ORDEM_NIVEIS = ["nenhum", "ver", "editar"];
export const pode = (tela, minimo = "ver") => ORDEM_NIVEIS.indexOf(S.eu?.permissoes?.[tela] ?? "nenhum") >= ORDEM_NIVEIS.indexOf(minimo);
export const VIEWS = ["inicio", "cotacao", "estudo", "site", "posts", "historico", "aceites", "planos", "documentos", "contratos", "regras", "comissoes", "resgate", "clientes", "mensagens", "kanban", "configuracoes", "manual"];
// Telas que são parte de outra na permissão (os submenus do Financeiro).
export const telaDaView = (v) => VIEW_PARA_TELA[v] ?? v;
// O login abre esta tela? Configurações e o manual são de todos.
export const abreView = (v) => VIEWS_LIVRES.includes(v) || pode(telaDaView(v));
// Os dados de uma tela mudaram: o Início e o Kanban, que juntam várias telas, se redesenham (painel.js).
export const dadosMudaram = () => dispatchEvent(new Event("cotador:dados"));
// Grupo do menu (Financeiro): os submenus só aparecem com o grupo aberto.
export function abrirGrupoDoMenu(aberto) {
  const grupo = document.querySelector(".tabs-grupo");
  if (!grupo) return;
  grupo.setAttribute("aria-expanded", String(aberto));
  grupo.closest(".tabs").classList.toggle("grupo-aberto", aberto);
}
export function show(telaPedida) {
  // Tela sem permissão abre a primeira permitida; Configurações é de todos.
  const permitida = (t) => !S.eu || abreView(t);
  const v = permitida(telaPedida) ? telaPedida : VIEWS.find(permitida);
  for (const b of document.querySelectorAll(".tabs button[data-view]")) b.setAttribute("aria-selected", b.dataset.view === v);
  // Abrir uma tela do Financeiro abre o grupo no menu, para o item escolhido aparecer.
  if (telaDaView(v) === "financeiro") abrirGrupoDoMenu(true);
  // No celular o grupo aberto esconde o resto do menu: ao ir para outra tela (por um link, por exemplo), ele fecha.
  else if (matchMedia("(max-width:900px)").matches) abrirGrupoDoMenu(false);
  for (const id of VIEWS) $("#v-" + id).hidden = id !== v;
  // Cada tela aberta entra no histórico do navegador: o Voltar mostra a tela anterior, em vez de sair do sistema. A primeira
  // tela, e a que abriu no lugar de uma sem permissão, só corrigem o endereço.
  const antes = location.hash.slice(1);
  if (antes !== v) history[VIEWS.includes(antes) && antes !== telaPedida ? "pushState" : "replaceState"](null, "", "#" + v);
  dadosMudaram();
}

// automatico: pedido que a tela faz sozinha (conferência periódica). O servidor não o conta como uso do sistema,
// para a sessão poder cair por inatividade com a tela aberta.
export async function api(url, { metodo = "GET", json, corpo, tipo, cabecalhos, automatico = false } = {}) {
  const opcoes = { method: metodo };
  if (automatico) cabecalhos = { ...cabecalhos, "X-Cotador-Automatico": "1" };
  if (json !== undefined) {
    opcoes.headers = { "Content-Type": "application/json" };
    opcoes.body = JSON.stringify(json);
  } else if (corpo !== undefined) {
    opcoes.headers = { "Content-Type": tipo };
    opcoes.body = corpo;
  }
  // De quem é a visão desta página: se outra aba trocou ("Ver como outro usuário"), o servidor recusa e ela recarrega.
  if (S.eu?.id) cabecalhos = { ...cabecalhos, "X-Cotador-Visao": S.eu.verComo ? S.eu.id : "-" };
  if (cabecalhos) opcoes.headers = { ...opcoes.headers, ...cabecalhos };
  let r;
  try {
    r = await fetch(url, opcoes);
  } catch {
    throw new Error("Não consegui falar com o cotador. Verifique se a janela dele está aberta.");
  }
  if (r.status === 401) {
    // A tela de login mostra o motivo do fim da sessão (inatividade, sistema fechado...).
    const { motivo } = (await r.json().catch(() => null)) ?? {};
    location.href = /^\w+$/.test(motivo ?? "") ? `/login?motivo=${motivo}` : "/login";
    throw new Error("Entre com o seu login para continuar.");
  }
  if (r.status === 204) return null;
  const dados = await r.json().catch(() => null);
  if (!r.ok) {
    const e = new Error(dados?.erro || "Erro inesperado no cotador.");
    e.codigo = dados?.codigo;
    if (e.codigo === "visao_mudou") location.replace("/painel");
    e.status = r.status;
    throw e;
  }
  return dados;
}

// Repete uma vez o pedido que falhou por um problema passageiro do servidor (500, 502...). Só para pedidos que
// podem ser repetidos sem duplicar nada. Erro com código próprio (como "sem_link") já traz a explicação e não repete.
export async function comNovaTentativa(pedir, espera = 800) {
  try {
    return await pedir();
  } catch (e) {
    if (!(e.status >= 500) || e.codigo) throw e;
    await new Promise((ok) => setTimeout(ok, espera));
    return pedir();
  }
}

export async function carregarPlanos() {
  S.plans = await api("/api/planos");
  S.loaded = true;
  S.dbErr = null;
  S.selected = S.selected.filter((id) => S.plans.some((p) => p.id === id));
}
