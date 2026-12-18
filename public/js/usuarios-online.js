// Usuários online (só para o administrador): o ícone no alto do menu traz quantos estão usando o sistema agora, e
// clicar nele abre a lista de quem usou nos últimos 30 minutos, com busca e filtro por perfil. Abaixo vêm os
// outros usuários. Clicar numa pessoa pergunta se é para ver o sistema como ela (ver-como.js).
import { $, api, esc, toast } from "./estado.js";
import { normalizar } from "./filtro-select.js";
import { escolher } from "./ver-como.js";

const PERFIS = { admin: "Administrador", usuario: "Usuário" };
const ICONES = {
  admin: '<path d="M12 3 5 5.6v5.2c0 4.6 2.9 8.2 7 9.9 4.1-1.7 7-5.3 7-9.9V5.6Z"/><path d="m9 11.8 2.2 2.2 3.9-4.2"/>',
  usuario: '<circle cx="12" cy="8" r="3.6"/><path d="M5 20c.6-3.8 3.4-6 7-6s6.4 2.2 7 6"/>',
};
const MAXIMO = 50;
let eu = null, lista = [], pessoas = [], perfil = "todos", erro = "";

// Quem entra na lista, conforme o perfil escolhido e a busca.
export function filtrarOnline(todos, escolhido, busca) {
  const q = normalizar(busca);
  return todos.filter((u) => (escolhido === "todos" || u.perfil === escolhido) && (!q || normalizar(`${u.nome} ${u.login} ${u.email ?? ""}`).includes(q)));
}
// Quem não usou o sistema nos últimos 30 minutos, em ordem de nome.
export function foraDoSistema(todos, recentes) {
  const vistos = new Set(recentes.map((u) => u.id));
  return todos.filter((u) => !vistos.has(u.id)).sort((a, b) => (a.nome || a.login).localeCompare(b.nome || b.login, "pt-BR"));
}

const podeVerComo = (u) => u.id !== eu?.id && !eu?.verComo;
const quando = (u) => (u.online ? "agora" : u.minutos ? `há ${u.minutos} min` : u.ativo === false ? "desativado" : u.vistoEm ? new Date(u.vistoEm).toLocaleDateString("pt-BR") : "nunca entrou");
const linha = (u) => `<li>${podeVerComo(u) ? `<button type="button" class="onl-botao" data-id="${esc(u.id)}" title="Ver o sistema como ${esc(u.nome || u.login)}">` : ""}<span class="onl-ico ${u.perfil}"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONES[u.perfil]}</svg></span>
  <div class="onl-quem"><b title="${esc(u.nome || u.login)}">${esc(u.nome || u.login)}</b><small>${PERFIS[u.perfil]} · ${esc(u.login)}${u.id === eu?.id ? " (você)" : ""}</small></div>
  <span class="onl-quando ${u.online ? "agora" : ""}"><i aria-hidden="true"></i>${quando(u)}</span>${podeVerComo(u) ? "</button>" : ""}</li>`;

function desenhar() {
  const agora = lista.filter((u) => u.online).length;
  const texto = `${agora} ${agora === 1 ? "usuário online" : "usuários online"}`;
  const botao = $("#menu-online");
  botao.title = eu?.verComo ? texto : `${texto} · Ver como outro usuário`;
  botao.querySelector(".sr").textContent = texto;
  $("#menu-online-n").textContent = agora > 99 ? "99+" : agora;
  if (!$("#painel-online").matches(":popover-open")) return;
  $("#onl-resumo").textContent = `${agora} agora · ${lista.length} em 30 min`;
  // O e-mail vem da lista completa: serve só para a busca.
  const emails = new Map(pessoas.map((u) => [u.id, u.email]));
  const recentes = lista.map((u) => ({ ...u, email: emails.get(u.id) })), outros = foraDoSistema(pessoas, lista), todos = [...recentes, ...outros];
  const chips = [["todos", "Todos", todos.length], ...Object.entries(PERFIS).map(([p, nome]) => [p, nome, todos.filter((u) => u.perfil === p).length])];
  // Os botões ficam os mesmos a cada atualização, para não perder o foco de quem usa o teclado.
  $("#onl-perfis").querySelectorAll("button").forEach((b, i) => {
    b.innerHTML = `${chips[i][1]} <span>${chips[i][2]}</span>`;
    b.setAttribute("aria-pressed", String(b.dataset.perfil === perfil));
  });
  const busca = $("#onl-busca").value;
  const agoraHa = filtrarOnline(recentes, perfil, busca), resto = filtrarOnline(outros, perfil, busca);
  $("#onl-lista").innerHTML = agoraHa.map(linha).join("")
    + (resto.length ? `<li class="onl-divisa">Outros usuários</li>${resto.slice(0, MAXIMO).map(linha).join("")}` : "")
    + (resto.length > MAXIMO ? `<li class="onl-vazio">Mostrando ${MAXIMO} de ${resto.length}. Use a busca.</li>` : "")
    || `<li class="onl-vazio">${esc(erro || "Nenhum usuário com esse filtro.")}</li>`;
}

export async function atualizarOnline() {
  if (eu?.perfil !== "admin" || !eu.id) return;
  try {
    lista = await api("/api/usuarios-online", { automatico: true });
    erro = "";
  } catch (e) {
    // Sem resposta, fica a última contagem; a próxima volta tenta de novo.
    erro = e.message;
  }
  desenhar();
}

// A lista completa só é buscada ao abrir a janela. Na visão de outra pessoa não há quem escolher.
async function carregarPessoas() {
  if (eu?.verComo) return;
  try {
    pessoas = await api("/api/usuarios");
    desenhar();
  } catch (e) {
    toast(e.message, "erro");
  }
}

// A janela fica junto do ícone e sempre inteira dentro da tela.
function posicionar() {
  const painel = $("#painel-online"), b = $("#menu-online").getBoundingClientRect();
  const topo = b.bottom + 8;
  painel.style.top = `${topo}px`;
  painel.style.left = `${Math.max(8, Math.min(b.left, document.documentElement.clientWidth - painel.offsetWidth - 8))}px`;
  painel.style.maxHeight = `${Math.min(620, innerHeight - topo - 12)}px`;
}

export function iniciarOnline(usuario) {
  eu = usuario;
  const botao = $("#menu-online"), painel = $("#painel-online");
  botao.hidden = eu?.perfil !== "admin" || !eu.id;
  if (botao.hidden) return;
  $("#onl-pe").hidden = !!eu.verComo;
  if (!botao.dataset.pronto) {
    botao.dataset.pronto = "1";
    painel.addEventListener("toggle", (e) => {
      const aberto = e.newState === "open";
      botao.setAttribute("aria-expanded", String(aberto));
      if (!aberto) return;
      $("#onl-busca").value = "";
      perfil = "todos";
      desenhar();
      posicionar();
      // No celular, o teclado não sobe sozinho.
      if (matchMedia("(hover:hover)").matches) $("#onl-busca").focus();
      atualizarOnline();
      carregarPessoas();
    });
    $("#onl-busca").oninput = desenhar;
    $("#onl-perfis").onclick = (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      perfil = b.dataset.perfil;
      desenhar();
    };
    $("#onl-lista").onclick = (e) => {
      const u = [...lista, ...pessoas].find((x) => x.id === e.target.closest("button")?.dataset.id);
      if (!u) return;
      painel.hidePopover();
      escolher(u);
    };
    addEventListener("resize", () => { if (painel.matches(":popover-open")) posicionar(); });
  }
  atualizarOnline();
}
