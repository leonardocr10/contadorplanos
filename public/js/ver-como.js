// "Ver como outro usuário" (só para o administrador): escolhe a pessoa, confirma e o sistema abre com os menus, as
// telas e os dados dela. Uma barra no topo avisa o tempo todo de quem é a visão. Quem decide e guarda a visão é o
// servidor; aqui ficam só a janela e a barra.
import { $, api, esc, toast } from "./estado.js";
import { normalizar } from "./filtro-select.js";

const PERFIS = { admin: "Administrador", usuario: "Usuário" };
const MAXIMO = 50;
const OLHO = '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>';
const CADEADO = { fechado: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>', aberto: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/>' };
const svg = (d, t) => `<svg viewBox="0 0 24 24" width="${t}" height="${t}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
let eu = null, pessoas = [], aoConfirmar = null;

export const iniciais = (u) => {
  const p = String(u.nome || u.login || "?").trim().split(/\s+/);
  return (p[0].charAt(0) + (p.length > 1 ? p.at(-1).charAt(0) : "")).toUpperCase();
};

// Todos, menos o próprio, em ordem de nome; a busca vale para nome, login e e-mail.
export function filtrarPessoas(todos, { eu: proprio, perfil = "todos", busca = "" }) {
  const q = normalizar(busca);
  return todos.filter((u) => u.id !== proprio && (perfil === "todos" || u.perfil === perfil) && (!q || normalizar(`${u.nome} ${u.login} ${u.email ?? ""}`).includes(q)))
    .sort((a, b) => (a.nome || a.login).localeCompare(b.nome || b.login, "pt-BR"));
}

function desenharLista() {
  const achados = filtrarPessoas(pessoas, { eu: eu.id, perfil: $("#vc-perfil").value, busca: $("#vc-busca").value });
  $("#vc-lista").innerHTML = achados.slice(0, MAXIMO).map((u) => `<li><button type="button" data-id="${esc(u.id)}">
    <span class="vc-avatar" aria-hidden="true">${esc(iniciais(u))}</span>
    <span class="vc-quem"><b>${esc(u.nome || u.login)}</b><small>${esc([u.login, u.email].filter(Boolean).join(" · "))}</small></span>
    <span class="vc-selos">${u.ativo ? "" : '<span class="vc-selo fora">Desativado</span>'}<span class="vc-selo ${u.perfil}">${PERFIS[u.perfil]}</span></span></button></li>`).join("")
    || '<li class="vc-vazio">Nenhum usuário encontrado.</li>';
  $("#vc-conta").textContent = achados.length > MAXIMO ? `Mostrando os ${MAXIMO} primeiros. Refine a busca.` : `${achados.length} ${achados.length === 1 ? "usuário" : "usuários"}`;
}

async function abrirEscolha() {
  try {
    pessoas = await api("/api/usuarios");
  } catch (e) {
    return toast(e.message, "erro");
  }
  $("#vc-busca").value = "";
  $("#vc-perfil").value = "todos";
  desenharLista();
  $("#vc-escolha").showModal();
  $("#vc-lista").scrollTop = 0;
  // No celular, o teclado não sobe sozinho.
  if (matchMedia("(hover:hover)").matches) $("#vc-busca").focus();
}

function perguntar({ titulo, pergunta, texto, botao }, acao) {
  $("#vc-conf-titulo").textContent = titulo;
  $("#vc-conf-pergunta").innerHTML = pergunta;
  $("#vc-conf-texto").textContent = texto;
  $("#vc-conf-ok").textContent = botao;
  aoConfirmar = acao;
  $("#vc-confirma").showModal();
}

// Trocar de visão recarrega a página inteira: nada da visão anterior continua na tela.
const trocarVisao = async (pedido) => { await pedido; location.replace("/"); };

export function escolher(u) {
  perguntar({
    titulo: "Ver como outro usuário", pergunta: `Ver o sistema como <b>${esc(u.nome || u.login)}</b>?`, botao: "Ver como",
    texto: "Menus, telas e dados aparecem como para essa pessoa, em modo somente leitura. Para sair, use “Voltar para minha conta” na barra do topo.",
  }, () => trocarVisao(api("/api/ver-como", { metodo: "POST", json: { usuarioId: u.id } })));
}

async function mudarAlteracoes(liberado) {
  eu.verComo = await api("/api/ver-como/alteracoes", { metodo: "POST", json: { liberado } });
  desenharBarra();
}

function desenharBarra() {
  const barra = $("#vc-barra"), v = eu?.verComo;
  barra.hidden = !v;
  if (!v) return;
  barra.classList.toggle("liberado", v.liberado);
  barra.innerHTML = `<span class="vc-barra-quem">${svg(OLHO, 18)}<span>Vendo como <b>${esc(eu.nome || eu.login)}</b> · ${PERFIS[eu.perfil]}</span></span>
    <span class="vc-barra-modo">${svg(v.liberado ? CADEADO.aberto : CADEADO.fechado, 14)}${v.liberado ? "Alterações liberadas" : "Somente leitura"}</span>
    <span class="vc-barra-botoes"><button type="button" data-liberar>${v.liberado ? "Bloquear alterações" : "Liberar alterações"}</button><button type="button" class="vc-voltar" data-voltar>← Voltar para minha conta</button></span>`;
  const erro = (e) => toast(e.message, "erro");
  barra.querySelector("[data-voltar]").onclick = () => trocarVisao(api("/api/ver-como", { metodo: "DELETE" })).catch(erro);
  barra.querySelector("[data-liberar]").onclick = () => {
    if (v.liberado) return mudarAlteracoes(false).catch(erro);
    perguntar({
      titulo: "Liberar alterações", pergunta: `Alterar os dados de <b>${esc(eu.nome || eu.login)}</b>?`, botao: "Liberar alterações",
      texto: "O que você salvar, enviar ou excluir vale de verdade, na conta dessa pessoa. A liberação fica registrada com o seu nome.",
    }, () => mudarAlteracoes(true));
  };
}

export function iniciarVerComo(usuario) {
  eu = usuario;
  $("#menu-ver-como").hidden = eu?.perfil !== "admin" || !eu.id || !!eu.verComo;
  desenharBarra();
  const escolha = $("#vc-escolha"), confirma = $("#vc-confirma");
  $("#menu-ver-como").onclick = abrirEscolha;
  $("#vc-busca").oninput = desenharLista;
  $("#vc-perfil").onchange = desenharLista;
  $("#vc-lista").onclick = (e) => {
    const u = pessoas.find((x) => x.id === e.target.closest("button")?.dataset.id);
    if (u) escolher(u);
  };
  for (const d of [escolha, confirma]) d.querySelectorAll("[data-fechar]").forEach((b) => (b.onclick = () => d.close()));
  $("#vc-conf-ok").onclick = async () => {
    const ok = $("#vc-conf-ok");
    ok.disabled = true;
    try {
      await aoConfirmar();
      confirma.close();
    } catch (e) {
      toast(e.message, "erro");
    } finally {
      ok.disabled = false;
    }
  };
}
