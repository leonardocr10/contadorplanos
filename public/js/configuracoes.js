// Aba "Configurações": senha de cada login e, para o administrador, usuários, mensalidades e atualização do sistema.
import { $, api, avisoCentral, esc, pode, abreView, toast } from "./estado.js";
import { copiarTexto } from "./cotacao.js";
import { cotadorVoltou } from "./reinicio.js";
import { carregarMensalidades, iniciarMensalidades } from "./mensalidades.js";
import { carregarPainelAssistente, iniciarPainelAssistente } from "./assistente-painel.js";
import { botaoIcone, confirmar, desenharCards, desenharPaginacao, esconderSenha, guardarPorPagina, lerPorPagina, paginar } from "./grade.js";
import { normalizar } from "./filtro-select.js";
import { TELAS_DO_SISTEMA } from "./telas.js";
import { carregarLixeira, iniciarLixeira } from "./lixeira.js";
import { carregarIntegracao, iniciarIntegracao } from "./integracao.js";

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
// Na linha aparecem as primeiras telas, até 6, quantas couberem na largura; "+5" mostra as outras, e a linha
// continua aberta até a pessoa recolher.
const MAX_TELAS_NA_LINHA = 6;
const abertos = new Set();
const umChip = (u, [tela, nome]) => {
  const nivel = nivelNaTela(u, tela);
  if (u.perfil === "admin") return `<span class="chip-tela ${nivel}" title="Administrador tem acesso a todas as telas">${nome}<span class="so-leitor">: ${NOMES_NIVEIS[nivel]}</span></span>`;
  return `<button type="button" class="chip-tela ${nivel}" data-tela="${tela}" title="${nome}: ${NOMES_NIVEIS[nivel]}. Clique para mudar para ${NOMES_NIVEIS[PROXIMO_NIVEL[nivel]]}">${nome}<span class="so-leitor">: ${NOMES_NIVEIS[nivel]}</span></button>`;
};
const chipsDeAcesso = (u) => Object.entries(TELAS).map((t) => umChip(u, t)).join("") +
  `<button type="button" class="chip-tela chip-mais" data-mais-telas aria-expanded="${abertos.has(u.id)}"></button>`;
// Deixa à mostra as primeiras telas da linha e conta as outras no botão.
function limitarTelas(linha, quantas) {
  const u = usuarios.find((x) => x.id === linha.dataset.id), aberto = abertos.has(u.id);
  linha.querySelectorAll(".usr-chips > :not(.chip-mais)").forEach((chip, n) => (chip.hidden = !aberto && n >= quantas));
  const resto = Object.entries(TELAS).slice(quantas), botao = linha.querySelector(".chip-mais");
  const dica = aberto ? "Mostrar menos telas" : `Mostrar também: ${resto.map(([tela, nome]) => `${nome} (${NOMES_NIVEIS[nivelNaTela(u, tela)]})`).join(", ")}`;
  botao.textContent = aberto ? "Menos" : `+${resto.length}`;
  botao.title = dica;
  botao.setAttribute("aria-label", dica);
}
// A mesma quantidade em todas as linhas: diminui até nada passar da largura do quadro.
function ajustarTelas() {
  const quadro = $("#usr-lista").closest(".usr-quadro"), linhas = [...quadro.querySelectorAll("tr[data-id]")];
  const passa = (el) => el.scrollWidth > el.clientWidth;
  for (let n = MAX_TELAS_NA_LINHA; n >= 1; n--) {
    linhas.forEach((linha) => limitarTelas(linha, n));
    // Com a tela escondida não há o que medir.
    if (!quadro.clientWidth || !(passa(quadro) || linhas.some((l) => passa(l.querySelector(".usr-chips"))))) break;
  }
}
const ESCUDO = { admin: '<path d="M12 2 4 5v6c0 5.2 3.4 9.3 8 11 4.6-1.7 8-5.8 8-11V5Z" fill="currentColor"/><path d="m12 7.8 1.2 2.6 2.8.4-2 2 .5 2.8-2.5-1.4-2.5 1.4.5-2.8-2-2 2.8-.4Z" fill="var(--usr-selo-fundo)"/>',
  usuario: '<path d="M12 2 4 5v6c0 5.2 3.4 9.3 8 11 4.6-1.7 8-5.8 8-11V5Z" fill="currentColor"/><rect x="8.5" y="10.5" width="7" height="5.5" rx="1.2" fill="var(--usr-selo-fundo)"/><path d="M10 10.5V9a2 2 0 0 1 4 0v1.5" fill="none" stroke="var(--usr-selo-fundo)" stroke-width="1.5"/>' };
const seloDoPerfil = (u) => `<span class="usr-selo ${u.perfil}"><svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true">${ESCUDO[u.perfil]}</svg>${PERFIS[u.perfil]}</span>`;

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

const diaEHora = (iso) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
let anterior = null;
async function mostrarVersao() {
  try {
    const { commit, data, anterior: a, saude } = await api("/api/sistema/versao");
    $("#cfg-saude").textContent = saude ?? "Preencha PUBLIC_URL no arquivo .env com o endereço do site.";
    $("#cfg-saude-copiar").hidden = !saude;
    $("#cfg-versao").textContent = `Versão instalada: ${commit}, de ${diaEHora(data)}`;
    anterior = a;
    $("#cfg-anterior").hidden = !a;
    if (a) $("#cfg-anterior-texto").textContent = `Se a atualização de ${diaEHora(a.atualizadoEm)} deu problema, o sistema volta para a versão ${a.commit}, de ${diaEHora(a.data)}. ${a.dadosVoltam ? "Os dados também voltam para como estavam antes dela." : "Os dados não mudam."} Se a tela nem abrir, feche a janela do cotador no servidor e abra o arquivo voltar-versao.bat.`;
  } catch (e) {
    $("#cfg-versao").textContent = e.message;
  }
}

// Só recarrega quando o próprio cotador responde: antes disso apareceria a página de erro do servidor.
async function esperarVoltar() {
  if (!(await cotadorVoltou({ esperar: espera }))) return false;
  location.reload();
  return true;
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

// A coluna Situação diz quem está online (a conta é do servidor); embaixo do nome dos outros, quando foi o último acesso.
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
function ultimoAcesso(u) {
  if (u.online) return "";
  if (!u.vistoEm) return "<small>Ainda não entrou</small>";
  const dias = Math.floor((Date.now() - new Date(u.vistoEm)) / 86_400_000);
  return `<small title="Visto por último ${quandoFoi(u.vistoEm)}">Acesso ${dias < 2 ? quandoFoi(u.vistoEm) : `há ${dias} dias`}</small>`;
}
function presenca(u) {
  const ponto = '<span class="usr-ponto" aria-hidden="true"></span>';
  if (u.online) return `<div class="usr-presenca online">${ponto}<span>Online</span></div>`;
  return `<div class="usr-presenca ${u.ativo ? "" : "desativado"}">${ponto}<span>${u.ativo ? "Fora do sistema" : "Desativado"}</span></div>`;
}

// Com a lista de usuários aberta, a situação de cada um é atualizada sem redesenhar a tabela.
export async function atualizarPresenca() {
  const box = $("#usr-lista");
  if (!box || box.closest("[hidden]")) return;
  try {
    const nova = await api("/api/usuarios", { automatico: true });
    usuarios = usuarios.map((u) => {
      const n = nova.find((x) => x.id === u.id);
      return n ? { ...u, online: n.online, vistoEm: n.vistoEm, leads: n.leads } : u;
    });
  } catch {
    return;
  }
  // Com alguém mexendo na lista (um clique salvando ou o menu aberto, por exemplo), espera a próxima volta.
  if ($("#usr-menu").matches(":popover-open") || box.contains(document.activeElement) || box.querySelector("button:disabled")) return;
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
    box.innerHTML = `<tr><td colspan="5"><div class="status">${usuarios.length ? "Nenhum usuário com esses filtros." : "Nenhum usuário cadastrado."}</div></td></tr>`;
    desenharPaginacao($("#usr-paginacao"), pag, ["usuário", "usuários"], () => {});
    return;
  }
  box.innerHTML = pag.itens.map((u) => {
    const proprio = u.id === eu?.id;
    // Na lista, só o nome; o login e o e-mail aparecem ao passar o mouse.
    const dica = [`Login: ${u.login}`, u.email || "Sem e-mail"].join(" · ");
    return `<tr data-id="${esc(u.id)}" class="${u.ativo ? "" : "usr-inativo"}">
      <td><div class="usr-quem" title="${esc(dica)}"><span class="usr-avatar" aria-hidden="true">${avatarDoUsuario(u)}</span><div><b>${esc(u.nome || u.login)}</b>${proprio ? " <span class=\"usr-voce\">(você)</span>" : ""}${u.nome ? "" : '<small class="usr-sem-nome">Sem nome completo: clique no lápis</small>'}${ultimoAcesso(u)}</div></div></td>
      <td>${seloDoPerfil(u)}</td>
      <td><div class="usr-chips">${chipsDeAcesso(u)}</div></td>
      <td>${presenca(u)}</td>
      <td><div class="usr-acoes">
        ${botaoIcone("editar", "Editar usuário", { atributos: "data-editar" })}
        ${botaoIcone("mais", "Mais ações", { atributos: 'data-menu aria-haspopup="true"' })}
      </div></td>
    </tr>`;
  }).join("");
  desenharPaginacao($("#usr-paginacao"), pag, ["usuário", "usuários"], (p) => { paginaUsr = p; renderUsuarios(); }, { compacta: true });
  box.querySelectorAll("tr[data-id]").forEach((linha) => {
    const u = usuarios.find((x) => x.id === linha.dataset.id);
    linha.querySelector("[data-editar]").onclick = () => abrirGaveta(u);
    linha.querySelector("[data-menu]").onclick = (e) => abrirMenuDoUsuario(u, e.currentTarget);
    linha.querySelector("[data-mais-telas]")?.addEventListener("click", () => mostrarTelas(u, true));
    // Acesso às telas direto na linha: cada clique passa para o próximo nível e salva, sem abrir nada.
    linha.querySelectorAll("[data-tela]").forEach((chip) => (chip.onclick = async () => {
      const tela = chip.dataset.tela, nivel = PROXIMO_NIVEL[nivelNaTela(u, tela)];
      const permissoes = { ...Object.fromEntries(Object.keys(TELAS).map((t) => [t, nivelNaTela(u, t)])), [tela]: nivel };
      const peloTeclado = chip.matches(":focus-visible");
      if (tela === "posts" && !(await podeTirarOMenu(u, nivel))) return;
      linha.querySelectorAll("[data-tela]").forEach((b) => (b.disabled = true));
      try {
        const salvo = await api(`/api/usuarios/${encodeURIComponent(u.id)}`, { metodo: "PUT", json: { permissoes } });
        usuarios = usuarios.map((x) => (x.id === salvo.id ? juntarSalvo(salvo) : x));
        renderUsuarios();
        // Sem aviso: ele cobria as etiquetas e segurava o clique seguinte. Pelo teclado, o foco fica na mesma etiqueta.
        if (peloTeclado) document.querySelector(`#usr-lista tr[data-id="${CSS.escape(u.id)}"] [data-tela="${tela}"]`)?.focus();
      } catch (e) {
        msgUsuarios(e.message);
        renderUsuarios();
      }
    }));
  });
  ajustarTelas();
}

// Mostra ou recolhe as telas que não cabem na linha; pelo teclado, o foco fica no mesmo botão.
function mostrarTelas(u, focar) {
  if (!abertos.delete(u.id)) abertos.add(u.id);
  renderUsuarios();
  if (focar) document.querySelector(`#usr-lista tr[data-id="${CSS.escape(u.id)}"] [data-mais-telas]`)?.focus();
}

// O que acontece com os leads do Instagram de quem vai ser desativado, perder o menu ou ficar só com a visualização: quem muda
// fica sabendo antes. Quem já não editava a tela não atende, e não há o que avisar. volta: o que devolve os leads a ele.
const avisoDosLeads = (u, volta) => (nivelNaTela(u, "posts") !== "editar" ? "" : textoDosLeads(u.leads ?? {}, volta));
const textoDosLeads = ({ novos = 0, atendidos = 0, abertos = 0 }, volta) => [
  novos ? `<b>${novos} ${novos === 1 ? "lead" : "leads"}</b> do Instagram ainda sem atendimento ${novos === 1 ? "passa" : "passam"} para a fila do administrador, em Leads Site.` : "",
  atendidos && !volta ? `${atendidos === 1 ? "O lead já atendido continua" : `Os ${atendidos} leads já atendidos continuam`} na tela dele, só para consulta.` : "",
  atendidos && volta ? `${atendidos === 1 ? "O lead já atendido fica guardado" : `Os ${atendidos} leads já atendidos ficam guardados`} e só ${atendidos === 1 ? "aparece" : "aparecem"} se ${volta}.` : "",
  novos || atendidos ? "Os próximos pedidos feitos pelos links deste vendedor também vão para o administrador." : "",
  abertos ? "Depois, em <b>Mais ações</b>, dá para repassar a outro vendedor os leads que ainda podem virar venda." : "",
].filter(Boolean).join(" ");
// Pergunta antes de tirar o menu Leads Instagram de quem tem leads, ou de deixar só a visualização. Sem leads, ou sem mudança nesse menu, segue direto.
async function podeTirarOMenu(u, nivelNovo) {
  const tira = nivelNovo === "nenhum", texto = tira || nivelNovo === "ver" ? avisoDosLeads(u, tira ? "o acesso for liberado de novo" : "") : "";
  return !texto || confirmar({ titulo: `${tira ? "Tirar o acesso de" : "Deixar só a visualização para"} ${u.nome || u.login}?`, texto, botao: tira ? "Tirar o acesso" : "Só visualização", perigo: true });
}
// A resposta do servidor não traz o que só a lista tem (leads e quem está online).
const juntarSalvo = (salvo) => ({ ...usuarios.find((x) => x.id === salvo.id), ...salvo });
async function trocarAtivo(u) {
  const texto = u.ativo ? avisoDosLeads(u, "o login for ativado de novo") : "";
  if (texto && !(await confirmar({ titulo: `Desativar ${u.nome || u.login}?`, texto, botao: "Desativar", perigo: true }))) return;
  try {
    await api(`/api/usuarios/${encodeURIComponent(u.id)}`, { metodo: "PUT", json: { ativo: !u.ativo } });
    avisoCentral(u.ativo ? "Usuário desativado com sucesso" : "Usuário ativado com sucesso");
    await carregarUsuarios();
  } catch (e) {
    msgUsuarios(e.message);
  }
}

// Leads em aberto de quem não atende mais: o administrador escolhe quem fica com eles. Só as quantidades aparecem aqui.
const atendeLeads = (u) => u.ativo && nivelNaTela(u, "posts") === "editar";
const podeRepassar = (u) => !atendeLeads(u) && u.leads?.abertos > 0;
function repassarLeads(u) {
  const quantos = u.leads.abertos, um = quantos === 1, outros = usuarios.filter((x) => x.id !== u.id && atendeLeads(x));
  if (!outros.length) { msgUsuarios("Nenhum outro vendedor ativo tem o menu Leads Instagram para receber os leads."); return; }
  const dlg = document.createElement("dialog"), nome = (x) => esc(x.nome || x.login);
  dlg.className = "men-modal pst-janela";
  dlg.setAttribute("aria-label", "Repassar leads");
  dlg.innerHTML = `<header class="men-modal-topo"><h2>Repassar leads</h2><button class="gaveta-fechar" type="button" data-fechar aria-label="Fechar">×</button></header>
    <form class="men-modal-corpo pst-form" id="usr-repassar">
      <p style="margin:0"><b>${quantos} ${um ? "lead" : "leads"}</b> do Instagram de <b>${nome(u)}</b> ainda ${um ? "pode" : "podem"} virar venda. Escolha quem vai atender: ${um ? "ele chega" : "eles chegam"} como <b>Novo</b> na lista do vendedor, que é avisado na hora.</p>
      <div class="field"><label for="usr-repassar-para">Quem recebe</label><select id="usr-repassar-para">${outros.map((x) => `<option value="${esc(x.id)}">${nome(x)}</option>`).join("")}</select></div>
      <p class="note" style="margin:0">As anotações e as cotações de ${nome(u)} não vão junto. Os leads vendidos e perdidos ficam como estão.</p>
    </form>
    <footer class="men-modal-rodape"><button class="btn" type="button" data-fechar>Cancelar</button><button class="btn primary" type="submit" form="usr-repassar" data-salvar>Repassar ${um ? "o lead" : `os ${quantos} leads`}</button></footer>`;
  const fechar = () => { if (dlg.open) dlg.close(); dlg.remove(); }, salvar = dlg.querySelector("[data-salvar]");
  dlg.querySelectorAll("[data-fechar]").forEach((b) => (b.onclick = fechar));
  dlg.addEventListener("close", fechar);
  dlg.querySelector("form").onsubmit = async (e) => {
    e.preventDefault();
    salvar.disabled = true;
    try {
      const r = await api(`/api/usuarios/${encodeURIComponent(u.id)}/repassar-leads`, { metodo: "POST", json: { para: dlg.querySelector("#usr-repassar-para").value } });
      fechar();
      avisoCentral(r.quantos === 1 ? "Lead repassado" : `${r.quantos} leads repassados`);
      await carregarUsuarios();
    } catch (erro) {
      toast(erro.message, "erro");
      salvar.disabled = false;
    }
  };
  document.body.append(dlg);
  dlg.showModal();
}

// Menu "…" da linha. Ninguém desativa o próprio login. Fecha ao clicar fora, com Esc ou ao rolar a página.
function abrirMenuDoUsuario(u, botao) {
  const menu = $("#usr-menu");
  const itens = [
    ["Editar usuário", "", () => abrirGaveta(u)],
    [abertos.has(u.id) ? "Mostrar menos telas" : "Mostrar todas as telas", "", () => mostrarTelas(u, false)],
    ...(podeRepassar(u) ? [["Repassar leads", `${u.leads.abertos} do Instagram em aberto: passa para outro vendedor atender`, () => repassarLeads(u)]] : []),
    ...(u.id === eu?.id ? [] : [[u.ativo ? "Desativar usuário" : "Ativar usuário", u.ativo ? "Bloqueia o login; cotações, contratos e documentos ficam guardados" : "Libera o login de novo", () => trocarAtivo(u), u.ativo]]),
  ];
  menu.innerHTML = itens.map(([nome, dica, , perigo]) => `<button type="button"${perigo ? ' class="perigo"' : ""}>${nome}${dica ? `<small>${dica}</small>` : ""}</button>`).join("");
  menu.querySelectorAll("button").forEach((b, n) => (b.onclick = () => { menu.hidePopover(); itens[n][2](); }));
  menu.showPopover();
  const r = botao.getBoundingClientRect(), m = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(r.right - m.width, innerWidth - m.width - 8))}px`;
  menu.style.top = `${r.bottom + 6 + m.height > innerHeight ? Math.max(8, r.top - m.height - 6) : r.bottom + 6}px`;
  menu.querySelector("button").focus({ preventScroll: true });
  addEventListener("scroll", () => menu.matches(":popover-open") && menu.hidePopover(), { once: true, capture: true });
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
  $("#usr-senha-dica").textContent = u ? "deixe em branco para manter a atual" : "8 caracteres ou mais, difícil de adivinhar";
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
  if (editando && !(await podeTirarOMenu(editando, permissoes.permissoes?.posts))) return;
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
    usuarios = [...usuarios.filter((u) => u.id !== salvo.id), juntarSalvo(salvo)]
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
  document.querySelectorAll(".tabs button[data-view]").forEach((b) => (b.hidden = !abreView(b.dataset.view)));
  document.querySelectorAll(".tabs-grupo[data-tela]").forEach((g) => (g.hidden = !pode(g.dataset.tela)));
  document.querySelectorAll("#cfg-menu [data-ve]").forEach((b) => (b.hidden = !usuario.id || !pode(b.dataset.ve)));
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
  if (item === "ver-como") carregarRegistro();
  if (item === "lixeira") carregarLixeira();
  if (item === "registro") carregarAlteracoes();
  if (item === "muse") carregarIntegracao();
}

/* ---------- registro de quem excluiu ou alterou ---------- */
let alteracoes = [], paginaAlt = 1;
async function carregarAlteracoes() {
  try {
    alteracoes = await api("/api/registro");
    paginaAlt = 1;
    renderAlteracoes();
  } catch (e) {
    toast(e.message, "erro");
  }
}
function renderAlteracoes() {
  const q = normalizar($("#alt-busca").value), acao = $("#alt-acao").value;
  const achados = alteracoes.filter((l) => (acao === "todas" || l.acao === acao) && (!q || normalizar(`${l.autor} ${l.conta} ${l.item} ${l.detalhe}`).includes(q)));
  const pag = paginar(achados, paginaAlt, 15);
  paginaAlt = pag.pagina;
  $("#alt-lista").innerHTML = pag.itens.map((l) => `<tr><td>${esc(new Date(l.em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }))}</td><td data-rotulo="Quem">${esc(l.autor)}${l.conta ? `<br><span class="note">na conta de ${esc(l.conta)}</span>` : ""}</td><td${/^(Excluiu|Apagou)/.test(l.acao) ? ' class="vcr-liberou"' : ""}>${esc(l.acao)}</td><td>${esc(l.item)}${l.detalhe ? `<br><span class="note">${esc(l.detalhe)}</span>` : ""}</td></tr>`).join("")
    || `<tr><td colspan="4"><div class="status">${alteracoes.length ? "Nada encontrado com esses filtros." : "Nenhuma alteração registrada ainda."}</div></td></tr>`;
  desenharPaginacao($("#alt-paginacao"), pag, ["registro", "registros"], (p) => { paginaAlt = p; renderAlteracoes(); }, { compacta: true });
}

/* ---------- registro do Ver como ---------- */
const O_QUE_FEZ = { entrou: "Entrou na visão", liberou: "Liberou alterações", bloqueou: "Voltou para somente leitura", voltou: "Voltou para a própria conta" };
let registro = [], paginaReg = 1;
async function carregarRegistro() {
  try {
    registro = await api("/api/ver-como/registro");
    paginaReg = 1;
    renderRegistro();
  } catch (e) {
    toast(e.message, "erro");
  }
}
function renderRegistro() {
  const pag = paginar(registro, paginaReg, 10);
  paginaReg = pag.pagina;
  $("#vcr-lista").innerHTML = pag.itens.map((l) => `<tr><td>${esc(new Date(l.em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }))}</td><td data-rotulo="Administrador">${esc(l.admin)}</td><td data-rotulo="Viu como">${esc(l.usuario)}</td><td${l.acao === "liberou" ? ' class="vcr-liberou"' : ""}>${esc(O_QUE_FEZ[l.acao] ?? l.acao)}</td></tr>`).join("")
    || '<tr><td colspan="4"><div class="status">Ninguém usou o Ver como ainda.</div></td></tr>';
  desenharPaginacao($("#vcr-paginacao"), pag, ["registro", "registros"], (p) => { paginaReg = p; renderRegistro(); }, { compacta: true });
}

export function iniciarConfiguracoes() {
  document.querySelectorAll("#cfg-menu [data-abre]").forEach((b) => (b.onclick = () => abrirItem(b.dataset.abre)));
  abrirItem("dados");
  iniciarMensalidades();
  iniciarPainelAssistente();
  iniciarLixeira();
  $("#alt-busca").oninput = () => { paginaAlt = 1; renderAlteracoes(); };
  $("#alt-acao").onchange = () => { paginaAlt = 1; renderAlteracoes(); };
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
  // Ao abrir a tela ou mudar a largura (a altura muda sozinha e não interessa), mostra só as telas que cabem.
  let larguraUsr = 0;
  new ResizeObserver(([{ contentRect }]) => {
    if (Math.round(contentRect.width) === larguraUsr) return;
    larguraUsr = Math.round(contentRect.width);
    requestAnimationFrame(ajustarTelas);
  }).observe($("#usr-lista").closest(".usr-quadro"));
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

  iniciarIntegracao();
  $("#cfg-saude-copiar").onclick = async () => {
    if (await copiarTexto($("#cfg-saude").textContent)) avisoCentral("Endereço copiado");
    else toast("O navegador não deixou copiar. Selecione o endereço e copie.", "erro");
  };
  $("#cfg-voltar").onclick = async () => {
    if (!anterior) return;
    const quando = diaEHora(anterior.atualizadoEm);
    const texto = anterior.dadosVoltam
      ? `A versão anterior não abre os dados de agora. Eles também voltam para como estavam em ${quando}: <b>tudo o que foi cadastrado depois sai do sistema</b>. Uma cópia dos dados de agora fica na pasta backups.`
      : `O cotador reinicia na versão de ${diaEHora(anterior.data)}. Os dados não mudam, e uma cópia deles fica guardada antes. As novidades da atualização de ${quando} saem até você clicar em Atualizar agora.`;
    if (!(await confirmar({ titulo: "Voltar para a versão anterior?", texto, botao: "Voltar versão", perigo: anterior.dadosVoltam }))) return;
    const botoes = [$("#cfg-voltar"), $("#cfg-atualizar")];
    botoes.forEach((b) => (b.disabled = true));
    msg("Voltando a versão…");
    try {
      const r = await api("/api/sistema/voltar", { metodo: "POST", json: {} });
      if (r.ocupado) { msg(""); toast("Já existe uma atualização em andamento."); }
      else if (!r.reiniciando) msg("Versão anterior no lugar. Feche a janela do cotador e abra o iniciar.bat de novo para concluir.");
      else {
        msg("Versão anterior no lugar. Reiniciando, o que pode levar alguns minutos…");
        if (!(await esperarVoltar())) msg("O cotador não voltou. Verifique a janela do iniciar.bat no servidor.");
        return;
      }
    } catch (e) {
      msg("");
      toast(`Não deu para voltar: ${e.message}`, "erro");
    }
    botoes.forEach((b) => (b.disabled = false));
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
