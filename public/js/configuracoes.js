// Aba "Configurações": senha de cada login e, para o administrador, usuários, mensalidades e atualização do sistema.
import { $, api, avisoCentral, esc, pode, telaDaView, toast } from "./estado.js";
import { carregarMensalidades, iniciarMensalidades } from "./mensalidades.js";
import { carregarPainelAssistente, iniciarPainelAssistente } from "./assistente-painel.js";
import { desenharCards, desenharPaginacao, esconderSenha, guardarPorPagina, lerPorPagina, paginar } from "./grade.js";
import { normalizar } from "./filtro-select.js";
import { TELAS_DO_SISTEMA } from "./telas.js";

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const msg = (t) => ($("#cfg-msg").textContent = t);
const msgUsuarios = (t) => toast(t, "erro");
const PERFIS = { admin: "Administrador", usuario: "Usuário" };
// As telas e o acesso padrão vêm da lista única do sistema: menu novo aparece aqui sozinho.
const TELAS = Object.fromEntries(TELAS_DO_SISTEMA.map((t) => [t.tela, t.nome]));
const NIVEIS = { nenhum: "Sem acesso", ver: "Ver", editar: "Editar" };
const NOMES_NIVEIS = { nenhum: "sem acesso", ver: "visualização", editar: "edição" };
const PADRAO = Object.fromEntries(TELAS_DO_SISTEMA.map((t) => [t.tela, t.padrao]));

let eu = null, usuarios = [], editando = null, paginaUsr = 1;
// Lista de usuários: cartões e filtro por situação (online ou fora do sistema), busca e quantos por página.
const CHAVE_POR_PAGINA_USR = "cotador.usuarios.porPagina";
const SITUACOES_USR = [{ chave: "online", rotulo: "Online" }, { chave: "fora", rotulo: "Fora do sistema" }];
const situacaoDoUsuario = (u) => (u.online ? "online" : "fora");
let filtroUsr = "todos", porPaginaUsr = lerPorPagina(CHAVE_POR_PAGINA_USR);
// Clicar numa tela troca o acesso nesta ordem.
const PROXIMO_NIVEL = { editar: "ver", ver: "nenhum", nenhum: "editar" };

const camposDePermissao = (atuais) => Object.entries(TELAS).map(([tela, nome]) => `<div class="usr-tela"><span>${nome}</span><div class="usr-niveis" role="radiogroup" aria-label="Acesso a ${nome}">${Object.entries(NIVEIS).map(([n, rotulo]) => `<label><input type="radio" name="perm-${tela}" value="${n}" ${atuais[tela] === n ? "checked" : ""}><span>${rotulo}</span></label>`).join("")}</div></div>`).join("");
const lerPermissoes = () => Object.fromEntries([...$("#usr-permissoes").querySelectorAll("input:checked")].map((r) => [r.name.slice(5), r.value]));
const perfilEscolhido = () => document.querySelector('[name="usr-perfil"]:checked').value;
const nivelNaTela = (u, tela) => (u.perfil === "admin" ? "editar" : u.permissoes?.[tela] ?? "nenhum");
const chipsDeAcesso = (u) => Object.entries(TELAS).map(([tela, nome]) => {
  const nivel = nivelNaTela(u, tela);
  if (u.perfil === "admin") return `<span class="chip-tela ${nivel}" title="Administrador tem acesso a todas as telas">${nome}<span class="so-leitor">: ${NOMES_NIVEIS[nivel]}</span></span>`;
  return `<button type="button" class="chip-tela ${nivel}" data-tela="${tela}" title="${nome}: ${NOMES_NIVEIS[nivel]}. Clique para mudar para ${NOMES_NIVEIS[PROXIMO_NIVEL[nivel]]}">${nome}<span class="so-leitor">: ${NOMES_NIVEIS[nivel]}</span></button>`;
}).join("");

// Foto do usuário ou, sem foto, a inicial do nome.
export const avatarDoUsuario = (u) => (u.foto
  ? `<img src="${esc(u.foto)}" alt="">`
  : esc((u.nome || u.login || "?").trim().charAt(0).toUpperCase()));

export function mostrarUsuarioLogado(u) {
  const box = $("#usuario-logado");
  box.hidden = !u.id;
  if (!u.id) return;
  box.innerHTML = `<span class="usr-avatar">${avatarDoUsuario(u)}</span><span class="usuario-logado-texto"><b>${esc(u.nome || u.login)}</b><small>${PERFIS[u.perfil]}</small></span>`;
}

async function mostrarVersao() {
  try {
    const { commit, data } = await api("/api/sistema/versao");
    $("#cfg-versao").textContent = `Versão instalada: ${commit}, de ${new Date(data).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}`;
  } catch (e) {
    $("#cfg-versao").textContent = e.message;
  }
}

// Durante o reinício a conexão falha. Qualquer resposta indica que o cotador voltou.
async function esperarVoltar() {
  await espera(3000);
  for (let i = 0; i < 100; i++) {
    try {
      await fetch("/api/status", { cache: "no-store" });
      location.reload();
      return true;
    } catch {
      await espera(3000);
    }
  }
  return false;
}

/* ---------- usuários ---------- */
export async function carregarUsuarios() {
  try {
    usuarios = await api("/api/usuarios");
    renderUsuarios();
  } catch (e) {
    msgUsuarios(e.message);
  }
}

// "Online" para quem usou o sistema há pouco (a conta é do servidor); para os outros, quando foi a última vez.
const doisDigitos = (n) => String(n).padStart(2, "0");
function quandoFoi(iso) {
  const d = new Date(iso), hoje = new Date();
  const hora = `${doisDigitos(d.getHours())}:${doisDigitos(d.getMinutes())}`;
  const dias = Math.round((new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86_400_000);
  if (dias <= 0) return `hoje às ${hora}`;
  if (dias === 1) return `ontem às ${hora}`;
  const data = `${doisDigitos(d.getDate())}/${doisDigitos(d.getMonth() + 1)}${d.getFullYear() === hoje.getFullYear() ? "" : `/${d.getFullYear()}`}`;
  return `em ${data} às ${hora}`;
}
function presenca(u) {
  if (u.online) return '<small class="usr-presenca online"><span class="usr-ponto" aria-hidden="true"></span>Online</small>';
  if (!u.vistoEm) return '<small class="usr-presenca">Ainda não entrou no sistema</small>';
  return `<small class="usr-presenca">Visto por último ${quandoFoi(u.vistoEm)}</small>`;
}

// Com a lista de usuários aberta, a situação de cada um é atualizada sem redesenhar a tabela.
export async function atualizarPresenca() {
  const box = $("#usr-lista");
  if (!box || box.closest("[hidden]")) return;
  try {
    const nova = await api("/api/usuarios", { automatico: true });
    usuarios = usuarios.map((u) => {
      const n = nova.find((x) => x.id === u.id);
      return n ? { ...u, online: n.online, vistoEm: n.vistoEm } : u;
    });
  } catch {
    return;
  }
  // Com alguém mexendo na lista (um clique salvando, por exemplo), espera a próxima volta.
  if (box.contains(document.activeElement) || box.querySelector("button:disabled")) return;
  renderUsuarios();
}

function renderUsuarios() {
  $("#usr-total").textContent = `· ${usuarios.length}`;
  const box = $("#usr-lista");
  const quantos = (chave) => usuarios.filter((u) => situacaoDoUsuario(u) === chave).length;
  // Sem cartão de "todos": clicar de novo no cartão escolhido volta a mostrar todos.
  desenharCards($("#usr-cards"), SITUACOES_USR.map((x) => ({ ...x, qtd: quantos(x.chave) })), filtroUsr, (chave) => { filtroUsr = chave; paginaUsr = 1; renderUsuarios(); });
  const sel = $("#usr-filtro");
  const opcoes = `<option value="todos" data-icone="todos">Todas as situações</option><optgroup label="Situações">${SITUACOES_USR.map((x) => `<option value="${x.chave}" data-selo="${quantos(x.chave)}">${x.rotulo}</option>`).join("")}</optgroup>`;
  if (sel.dataset.opcoes !== opcoes) { sel.innerHTML = opcoes; sel.dataset.opcoes = opcoes; }
  sel.value = filtroUsr;
  $("#usr-por-pagina").value = String(porPaginaUsr);
  const q = normalizar($("#usr-busca").value);
  $("#usr-limpar").disabled = filtroUsr === "todos" && !q;
  const filtrados = usuarios.filter((u) => (filtroUsr === "todos" || situacaoDoUsuario(u) === filtroUsr) &&
    (!q || [u.nome, u.login, u.email].some((t) => normalizar(t).includes(q))));
  const pag = paginar(filtrados, paginaUsr, porPaginaUsr);
  paginaUsr = pag.pagina;
  if (!filtrados.length) {
    box.innerHTML = `<tr><td colspan="4"><div class="status">${usuarios.length ? "Nenhum usuário com esses filtros." : "Nenhum usuário cadastrado."}</div></td></tr>`;
    desenharPaginacao($("#usr-paginacao"), pag, ["usuário", "usuários"], () => {});
    return;
  }
  box.innerHTML = pag.itens.map((u) => {
    const proprio = u.id === eu?.id;
    // Na lista, só o nome; o login e o e-mail aparecem ao passar o mouse.
    const dica = [`Login: ${u.login}`, u.email || "Sem e-mail"].join(" · ");
    return `<tr data-id="${esc(u.id)}" class="${u.ativo ? "" : "usr-inativo"}">
      <td><div class="usr-quem" title="${esc(dica)}"><span class="usr-avatar" aria-hidden="true">${avatarDoUsuario(u)}</span><div><b>${esc(u.nome || u.login)}</b>${proprio ? " <span class=\"usr-voce\">(você)</span>" : ""}${u.nome ? "" : '<small class="usr-sem-nome">Sem nome completo: clique em Editar</small>'}${presenca(u)}</div></div></td>
      <td><span class="usr-selo ${u.perfil}">${PERFIS[u.perfil]}</span>${u.ativo ? "" : '<span class="usr-selo desativado">Desativado</span>'}</td>
      <td><div class="usr-chips">${chipsDeAcesso(u)}</div></td>
      <td><div class="usr-acoes">
        <button class="btn" type="button" data-editar>Editar</button>
        ${proprio ? "" : `<button class="btn" type="button" data-ativo title="${u.ativo ? "Bloqueia o login; cotações, contratos e documentos do usuário ficam guardados" : "Libera o login de novo"}">${u.ativo ? "Desativar" : "Ativar"}</button>`}
      </div></td>
    </tr>`;
  }).join("");
  desenharPaginacao($("#usr-paginacao"), pag, ["usuário", "usuários"], (p) => { paginaUsr = p; renderUsuarios(); });
  box.querySelectorAll("tr[data-id]").forEach((linha) => {
    const u = usuarios.find((x) => x.id === linha.dataset.id);
    linha.querySelector("[data-editar]").onclick = () => abrirGaveta(u);
    // Acesso às telas direto na linha: cada clique passa para o próximo nível e salva.
    linha.querySelectorAll("[data-tela]").forEach((chip) => (chip.onclick = async () => {
      const tela = chip.dataset.tela, nivel = PROXIMO_NIVEL[nivelNaTela(u, tela)];
      const permissoes = { ...Object.fromEntries(Object.keys(TELAS).map((t) => [t, nivelNaTela(u, t)])), [tela]: nivel };
      linha.querySelectorAll("[data-tela]").forEach((b) => (b.disabled = true));
      try {
        const salvo = await api(`/api/usuarios/${encodeURIComponent(u.id)}`, { metodo: "PUT", json: { permissoes } });
        usuarios = usuarios.map((x) => (x.id === salvo.id ? salvo : x));
        renderUsuarios();
        avisoCentral(`${u.nome || u.login}: ${TELAS[tela]} com ${NOMES_NIVEIS[nivel]}`);
      } catch (e) {
        msgUsuarios(e.message);
        renderUsuarios();
      }
    }));
    if (!linha.querySelector("[data-ativo]")) return;
    linha.querySelector("[data-ativo]").onclick = async () => {
      try {
        await api(`/api/usuarios/${encodeURIComponent(u.id)}`, { metodo: "PUT", json: { ativo: !u.ativo } });
        avisoCentral(u.ativo ? "Usuário desativado com sucesso" : "Usuário ativado com sucesso");
        await carregarUsuarios();
      } catch (e) {
        msgUsuarios(e.message);
      }
    };
  });
}

/* ---------- janela lateral de novo usuário e de edição ---------- */
function abrirGaveta(u = null) {
  editando = u;
  const proprio = u?.id === eu?.id;
  $("#usr-form").reset();
  $("#usr-titulo").textContent = u ? "Editar usuário" : "Novo usuário";
  $("#usr-salvar").textContent = u ? "Salvar alterações" : "Criar usuário";
  $("#usr-nome").value = u?.nome ?? "";
  $("#usr-login").value = u?.login ?? "";
  $("#usr-login").disabled = !!u;
  $("#usr-email").value = u?.email ?? "";
  // Quem foi criado antes do e-mail existir continua editável sem ele.
  $("#usr-email").required = !u;
  $("#usr-senha").required = !u;
  esconderSenha($("#usr-senha"));
  $("#usr-senha-rotulo").textContent = u ? "Nova senha" : "Senha inicial";
  $("#usr-senha-dica").textContent = u ? "deixe em branco para manter a atual" : "mínimo de 8 caracteres";
  document.querySelectorAll('[name="usr-perfil"]').forEach((r) => {
    r.checked = r.value === (u?.perfil ?? "usuario");
    r.disabled = proprio;
  });
  $("#usr-perfil-proprio").hidden = !proprio;
  $("#usr-permissoes").innerHTML = camposDePermissao(u && u.perfil !== "admin" ? u.permissoes : PADRAO);
  mostrarAcesso();
  $("#usr-gaveta").showModal();
}

// O administrador tem acesso a tudo, então não há o que escolher.
const mostrarAcesso = () => ($("#usr-acesso").hidden = perfilEscolhido() === "admin");

async function salvarGaveta(e) {
  e.preventDefault();
  const perfil = perfilEscolhido(), email = $("#usr-email").value.trim(), senha = $("#usr-senha").value;
  const nome = $("#usr-nome").value.trim().replace(/\s+/g, " ");
  // Nome e sobrenome: é por ele que se sabe quem é cada login.
  if (nome.split(" ").filter(Boolean).length < 2) {
    toast("Informe o nome completo do usuário (nome e sobrenome).", "erro");
    $("#usr-nome").focus();
    return;
  }
  const permissoes = perfil === "admin" ? {} : { permissoes: lerPermissoes() };
  // Resposta imediata na tela enquanto o servidor grava.
  const botao = $("#usr-salvar"), rotulo = botao.textContent;
  botao.disabled = true;
  botao.textContent = "Salvando…";
  try {
    let salvo;
    if (editando) {
      salvo = await api(`/api/usuarios/${encodeURIComponent(editando.id)}`, { metodo: "PUT", json: {
        ...permissoes,
        ...(perfil !== editando.perfil ? { perfil } : {}),
        ...(email !== editando.email ? { email } : {}),
        ...(nome !== (editando.nome ?? "") ? { nome } : {}),
        ...(senha ? { senha } : {}),
      } });
      if (editando.id === eu?.id) { eu.email = email.toLowerCase(); $("#c-email").value = eu.email; eu.nome = salvo.nome; $("#c-nome").value = eu.nome; }
    } else {
      salvo = await api("/api/usuarios", { metodo: "POST", json: { nome, login: $("#usr-login").value, email, senha, perfil, ...permissoes } });
    }
    // O servidor já devolve o usuário salvo: a lista é atualizada sem pedir tudo de novo.
    usuarios = [...usuarios.filter((u) => u.id !== salvo.id), salvo]
      .sort((a, b) => a.login.localeCompare(b.login, "pt-BR", { sensitivity: "base" }));
    renderUsuarios();
    $("#usr-gaveta").close();
    avisoCentral(editando ? "Alterações salvas com sucesso" : "Usuário criado com sucesso");
  } catch (erro) {
    toast(erro.message, "erro");
  } finally {
    botao.disabled = false;
    botao.textContent = rotulo;
  }
}

// O que é só do administrador continua protegido no servidor; aqui apenas some da tela.
export function aplicarPerfil(usuario) {
  eu = usuario;
  const admin = usuario.perfil === "admin";
  document.querySelectorAll("[data-admin]").forEach((p) => (p.hidden = !admin));
  document.querySelectorAll("[data-edita]").forEach((p) => (p.hidden = !pode(p.dataset.edita, "editar")));
  document.querySelectorAll("[data-so-ve]").forEach((p) => (p.hidden = pode(p.dataset.soVe, "editar")));
  document.querySelectorAll(".tabs button[data-view]").forEach((b) => (b.hidden = b.dataset.view !== "configuracoes" && !pode(telaDaView(b.dataset.view))));
  document.querySelectorAll(".tabs-grupo[data-tela]").forEach((g) => (g.hidden = !pode(g.dataset.tela)));
  $("#cfg-entrou").innerHTML = usuario.login ? `Você entrou como <b>${esc(usuario.login)}</b> (${PERFIS[usuario.perfil]})` : "";
  $("#cfg-item-senha").hidden = !usuario.id;
  $("#foto-campo").hidden = !usuario.id;
  mostrarUsuarioLogado(usuario);
  if (!admin) return;
  mostrarVersao();
  carregarUsuarios();
  // O selo de atrasados no menu aparece logo ao entrar.
  carregarMensalidades();
}

// As abas abrem um item por vez; as do administrador nem aparecem para os demais.
export function abrirItem(item) {
  document.querySelectorAll("#cfg-menu [data-abre]").forEach((b) => b.setAttribute("aria-current", b.dataset.abre === item));
  document.querySelectorAll("[data-cfg]").forEach((p) => (p.hidden = p.dataset.cfg !== item));
  if (item === "mensalidades") carregarMensalidades();
  if (item === "assistente") carregarPainelAssistente();
}

export function iniciarConfiguracoes() {
  document.querySelectorAll("#cfg-menu [data-abre]").forEach((b) => (b.onclick = () => abrirItem(b.dataset.abre)));
  abrirItem("dados");
  iniciarMensalidades();
  iniciarPainelAssistente();
  $("#usr-novo").onclick = () => abrirGaveta();
  $("#usr-busca").addEventListener("input", () => { paginaUsr = 1; renderUsuarios(); });
  $("#usr-filtro").onchange = () => { filtroUsr = $("#usr-filtro").value; paginaUsr = 1; renderUsuarios(); };
  $("#usr-por-pagina").onchange = () => {
    porPaginaUsr = Number($("#usr-por-pagina").value) || 10;
    guardarPorPagina(CHAVE_POR_PAGINA_USR, porPaginaUsr);
    paginaUsr = 1;
    renderUsuarios();
  };
  $("#usr-limpar").onclick = () => { $("#usr-busca").value = ""; filtroUsr = "todos"; paginaUsr = 1; renderUsuarios(); };
  document.querySelectorAll('[name="usr-perfil"]').forEach((r) => (r.onchange = mostrarAcesso));
  document.querySelectorAll("#usr-gaveta [data-fechar]").forEach((b) => (b.onclick = () => $("#usr-gaveta").close()));
  $("#usr-form").onsubmit = salvarGaveta;
  $("#senha-form").onsubmit = async (e) => {
    e.preventDefault();
    const nova = $("#senha-nova").value;
    if (nova !== $("#senha-repete").value) { toast("A nova senha e a repetição estão diferentes.", "erro"); return; }
    try {
      await api("/api/eu/senha", { metodo: "PUT", json: { atual: $("#senha-atual").value, nova } });
      e.target.reset();
      e.target.querySelectorAll(".campo-senha").forEach(esconderSenha);
      avisoCentral("Senha alterada com sucesso");
    } catch (erro) {
      toast(erro.message, "erro");
    }
  };

  $("#cfg-atualizar").onclick = async () => {
    const botao = $("#cfg-atualizar");
    botao.disabled = true;
    msg("Procurando atualização…");
    try {
      const r = await api("/api/sistema/atualizar", { metodo: "POST", json: {} });
      if (r.ocupado) { msg(""); toast("Já existe uma atualização em andamento."); }
      else if (!r.atualizado) { msg(""); toast("O sistema já está na versão mais recente.", "sucesso"); }
      else if (!r.reiniciando) { msg("Versão nova baixada. Feche a janela do cotador e abra o iniciar.bat de novo para concluir."); toast("Versão nova baixada. Feche a janela do cotador e abra o iniciar.bat de novo para concluir."); }
      else {
        msg("Versão nova baixada. Reiniciando, o que pode levar alguns minutos…");
        if (!(await esperarVoltar())) { msg("O cotador não voltou. Verifique a janela do iniciar.bat no servidor."); toast("O cotador não voltou. Verifique a janela do iniciar.bat no servidor.", "erro"); }
        return;
      }
    } catch (e) {
      msg("");
      toast(`Não deu para atualizar: ${e.message}`, "erro");
    }
    botao.disabled = false;
  };
}
