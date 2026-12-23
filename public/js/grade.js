// Peças comuns das grades (Aceites, Contratos Vendidos e Histórico): cards por situação, cabeçalho que ordena,
// páginas, quantidade por página guardada no navegador e botões de ícone.
import { esc } from "./estado.js";

export const POR_PAGINA = [10, 25, 50, 100];

/* ---------- confirmação numa janela do sistema (no lugar do confirm do navegador) ---------- */
// Devolve true se a pessoa confirmar; Cancelar, × ou Esc devolvem false.
export function confirmar({ titulo, texto, botao = "Confirmar", perigo = false }) {
  return new Promise((resolver) => {
    const dlg = document.createElement("dialog");
    dlg.className = "men-modal janela-confirmar";
    dlg.setAttribute("aria-label", titulo);
    dlg.innerHTML = `<header class="men-modal-topo"><h2>${esc(titulo)}</h2><button class="gaveta-fechar" type="button" data-nao aria-label="Fechar">×</button></header>
      <div class="men-modal-corpo"><p style="margin:0">${texto}</p></div>
      <footer class="men-modal-rodape"><button class="btn" type="button" data-nao>Cancelar</button><button class="btn ${perigo ? "danger" : "primary"}" type="button" data-sim>${esc(botao)}</button></footer>`;
    // Os botões respondem na hora; o evento close (Esc) é só o caminho que sobra.
    let respondeu = false;
    const responder = (sim) => {
      if (respondeu) return;
      respondeu = true;
      if (dlg.open) dlg.close();
      dlg.remove();
      resolver(sim);
    };
    dlg.querySelectorAll("[data-nao]").forEach((b) => (b.onclick = () => responder(false)));
    dlg.querySelector("[data-sim]").onclick = () => responder(true);
    dlg.addEventListener("close", () => responder(false));
    document.body.append(dlg);
    dlg.showModal();
    dlg.querySelector("[data-sim]").focus();
  });
}

/* ---------- janela dos painéis da linha ---------- */
// O que um ícone da linha abre (editar, documentos, mensagem, confirmar exclusão...) aparece numa janela dentro do
// sistema. A janela fica dentro da última célula da linha: o painel continua achando a linha dele (closest), como antes.
export function janelaDaGrade(chave, titulo, conteudo) {
  if (!conteudo) return "";
  const id = `gj-${String(chave).replace(/[^\w-]/g, "_")}`;
  return `<dialog class="men-modal grade-janela" data-janela="${esc(chave)}" aria-labelledby="${id}"><header class="men-modal-topo"><h2 id="${id}">${esc(titulo)}</h2><button class="gaveta-fechar" type="button" data-janela-fechar aria-label="Fechar">×</button></header><div class="men-modal-corpo grade-janela-corpo">${conteudo}</div></dialog>`;
}

// A tela redesenha a grade a cada mudança (o Aceites também sozinho, de tempos em tempos): a janela nova volta
// com o foco, o cursor e a rolagem da anterior. Fechar (×, Esc) chama aoFechar, que limpa o painel aberto da tela.
const estadoDasJanelas = new Map();
export function abrirJanelaDaGrade(caixa, aoFechar) {
  const dlg = caixa.querySelector("dialog.grade-janela");
  if (!dlg) { estadoDasJanelas.delete(caixa.id); return; }
  const corpo = dlg.querySelector(".grade-janela-corpo");
  const guardar = () => {
    const a = document.activeElement, dentro = dlg.contains(a) && a.id;
    let inicio = null, fim = null;
    try { if (dentro) { inicio = a.selectionStart; fim = a.selectionEnd; } } catch { /* campo sem cursor */ }
    estadoDasJanelas.set(caixa.id, { chave: dlg.dataset.janela, id: dentro ? a.id : "", inicio, fim, rolagem: corpo.scrollTop });
  };
  dlg.querySelector("[data-janela-fechar]").onclick = () => dlg.close();
  // Clicar fora da janela (no fundo escuro) fecha, como nas outras janelas do sistema.
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener("close", () => { if (dlg.isConnected) { estadoDasJanelas.delete(caixa.id); aoFechar(); } });
  for (const ev of ["focusin", "input", "keyup", "click"]) dlg.addEventListener(ev, guardar);
  corpo.addEventListener("scroll", guardar);
  // Cliques e teclas dentro da janela não chegam à linha da grade (que, em algumas telas, abre algo ao ser clicada).
  for (const ev of ["click", "keydown"]) dlg.addEventListener(ev, (e) => e.stopPropagation());
  const antes = estadoDasJanelas.get(caixa.id);
  dlg.showModal();
  if (antes?.chave !== dlg.dataset.janela) return guardar();
  corpo.scrollTop = antes.rolagem;
  const alvo = antes.id && document.getElementById(antes.id);
  if (alvo && dlg.contains(alvo)) {
    alvo.focus({ preventScroll: true });
    try { if (antes.inicio != null) alvo.setSelectionRange(antes.inicio, antes.fim); } catch { /* campo sem cursor */ }
  }
}

const ICONES = {
  whatsapp: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/><path d="M9 10h.01M12 10h.01M15 10h.01"/>',
  mais: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/>',
  documentos: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M16 13H8"/><path d="M16 17H8"/><path d="M10 9H8"/>',
  enviada: '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  excluir: '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><path d="M10 11v6M14 11v6"/>',
  editar: '<path d="M12 20h9"/><path d="M16.4 3.6a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4Z"/>',
  bloquear: '<circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/>',
  contato: '<path d="M20 6 9 17l-5-5"/>',
  desfazer: '<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-15-6.7L3 13"/>',
  ver: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  ocultar: '<path d="M9.9 4.2A10.4 10.4 0 0 1 12 4c6.5 0 10 8 10 8a17 17 0 0 1-2.2 3.2"/><path d="M6.6 6.6A17 17 0 0 0 2 12s3.5 8 10 8a10 10 0 0 0 5.4-1.6"/><path d="M14.1 14.1a3 3 0 1 1-4.2-4.2"/><path d="m2 2 20 20"/>',
  reabrir: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  calendario: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  contrato: '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>',
  anotar: '<path d="M13.4 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7.4"/><path d="M2 6h4M2 10h4M2 14h4M2 18h4"/><path d="M21.4 5.600a1.500 1.500 0 1 0-3-3l-5 5a2 2 0 0 0-.500.850l-.800 2.900a.500.500 0 0 0 .600.600l2.900-.800a2 2 0 0 0 .850-.500z"/>',
  pausar: '<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>',
  retomar: '<path d="M7 4.500v15l12-7.500z"/>',
  funil: '<path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="M8 17v-4M13 17V7M18 17v-7"/>',
  calculadora: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M8 6h8M8 10h.01M12 10h.01M16 10h.01M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h4"/>',
};

export const icone = (nome) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONES[nome]}</svg>`;

// Botão de ícone com dica; "numero" aparece num selo no canto (ex.: quantidade de documentos).
export function botaoIcone(nome, dica, { atributos = "", classe = "", numero = 0, href = "" } = {}) {
  const selo = numero ? `<span class="grade-num">${numero}</span>` : "";
  if (href) return `<a class="grade-ico ${classe}" href="${esc(href)}" target="_blank" rel="noopener" title="${esc(dica)}" aria-label="${esc(dica)}" ${atributos}>${icone(nome)}${selo}</a>`;
  return `<button type="button" class="grade-ico ${classe}" title="${esc(dica)}" aria-label="${esc(dica)}" ${atributos}>${icone(nome)}${selo}</button>`;
}

// Cards com a quantidade de cada situação; o ativo fica marcado. Com explicacao, ela aparece ao passar o mouse. Clicar no ativo volta para "todos".
export function desenharCards(caixa, itens, ativo, aoEscolher) {
  caixa.innerHTML = itens.map((s) =>
    `<button type="button" class="grade-card" data-chave="${esc(s.chave)}" aria-pressed="${ativo === s.chave}"${s.explicacao ? ` title="${esc(s.explicacao)}"` : ""}><b>${s.qtd}</b><span>${esc(s.rotulo)}</span></button>`).join("");
  caixa.querySelectorAll("[data-chave]").forEach((b) => (b.onclick = () => aoEscolher(ativo === b.dataset.chave && b.dataset.chave !== "todos" ? "todos" : b.dataset.chave)));
}

// Primeiro e segundo nome, para as listas estreitas ("Maria da Silva" conta o "da"). O completo fica na dica e na busca.
export function doisNomes(nome) {
  const partes = nome.trim().split(/\s+/);
  let fim = 1;
  while (fim < partes.length - 1 && /^(d[aeo]s?|e)$/i.test(partes[fim])) fim++;
  return partes.slice(0, fim + 1).join(" ");
}

/* ---------- borracha dos filtros ---------- */
// Cada botão com data-limpa="id" limpa o campo indicado: a busca fica vazia e o seletor volta ao padrão
// (data-padrao, ou "todos"). O campo avisa a tela pelo evento de sempre, então a tela se redesenha sozinha.
// Nas buscas, o botão só acende com algo digitado; nos seletores, quem desenha a tela liga e desliga.
export function iniciarBorrachas(raiz = document) {
  for (const botao of raiz.querySelectorAll("[data-limpa]")) {
    const campo = document.getElementById(botao.dataset.limpa);
    if (!campo) continue;
    if (campo.tagName === "INPUT") {
      const atualizar = () => (botao.disabled = !campo.value);
      campo.addEventListener("input", atualizar);
      atualizar();
      botao.addEventListener("click", () => {
        campo.value = "";
        campo.dispatchEvent(new Event("input", { bubbles: true }));
        campo.focus();
      });
    } else {
      botao.addEventListener("click", () => {
        campo.value = botao.dataset.padrao ?? "todos";
        campo.dispatchEvent(new Event("change", { bubbles: true }));
      });
    }
  }
}

/* ---------- olho nos campos de senha: mostra ou esconde o que foi digitado ---------- */
function desenharOlho(campo, botao) {
  const visivel = campo.type === "text";
  botao.innerHTML = icone(visivel ? "ocultar" : "ver");
  botao.setAttribute("aria-label", visivel ? "Esconder a senha" : "Mostrar a senha");
  botao.title = visivel ? "Esconder a senha" : "Mostrar a senha";
  botao.setAttribute("aria-pressed", String(visivel));
}

export function iniciarOlhosDeSenha(raiz = document) {
  for (const campo of raiz.querySelectorAll("input.campo-senha")) {
    if (campo.parentElement.classList.contains("senha-caixa")) continue;
    const caixa = document.createElement("span");
    caixa.className = "senha-caixa";
    campo.replaceWith(caixa);
    const botao = document.createElement("button");
    botao.type = "button";
    botao.className = "senha-olho";
    caixa.append(campo, botao);
    desenharOlho(campo, botao);
    botao.addEventListener("click", () => {
      campo.type = campo.type === "password" ? "text" : "password";
      desenharOlho(campo, botao);
      campo.focus();
    });
  }
}

// Volta a esconder a senha (ao abrir de novo a janela ou depois de salvar).
export function esconderSenha(campo) {
  const botao = campo?.parentElement?.querySelector(".senha-olho");
  campo.type = "password";
  if (botao) desenharOlho(campo, botao);
}

/* ---------- mês no card do topo (Histórico e Aceites) ---------- */
const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
export const nomeDoMes = (aaaamm) => `${MESES[Number(aaaamm.slice(5, 7)) - 1]} de ${aaaamm.slice(0, 4)}`;
// "aaaa-mm" de uma data e hora, no fuso de quem usa (o dia do aceite ou da cotação como a pessoa vê).
export function mesLocal(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
// "aaaa-mm-dd" de uma data e hora, no fuso de quem usa.
export function diaLocal(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : `${mesLocal(iso)}-${String(d.getDate()).padStart(2, "0")}`;
}
const SEMANA = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const nomeDoDia = (aaaammdd) => {
  const [a, m, d] = aaaammdd.split("-").map(Number);
  return `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")} · ${SEMANA[new Date(a, m - 1, d).getDay()]}`;
};
// Seletor de dia: só os dias do mês escolhido que têm itens, do mais recente para o mais antigo, com a quantidade.
// Sem mês escolhido, fica desligado em "Todos os dias". Devolve o dia que continua valendo.
export function desenharSeletorDeDia(sel, diasDosItens, mes, atual) {
  const contagem = new Map();
  if (mes !== "todos") for (const d of diasDosItens) if (d.startsWith(mes)) contagem.set(d, (contagem.get(d) ?? 0) + 1);
  const dias = [...contagem.keys()].sort().reverse();
  const valido = contagem.has(atual) ? atual : "todos";
  const html = `<option value="todos" data-icone="todos">Todos os dias</option>${dias.length ? `<optgroup label="Dias">${dias.map((d) => `<option value="${d}" data-selo="${contagem.get(d)}">${nomeDoDia(d)}</option>`).join("")}</optgroup>` : ""}`;
  if (sel.dataset.opcoes !== html) { sel.innerHTML = html; sel.dataset.opcoes = html; }
  sel.value = valido;
  sel.disabled = mes === "todos";
  sel.title = mes === "todos" ? "Escolha um mês para filtrar por dia" : "";
  return valido;
}
// "aaaa-mm" de hoje, no relógio de quem usa. Todo filtro de mês começa nele.
export function mesDeHoje() {
  const h = new Date();
  return `${h.getFullYear()}-${String(h.getMonth() + 1).padStart(2, "0")}`;
}
// Preenche o seletor de mês com o mês atual (mesmo sem itens) e os meses que têm itens, do mais recente para o mais
// antigo, com a quantidade de cada um. Devolve o mês que continua valendo (o atual quando o escolhido sumiu da lista).
// A borracha do seletor (data-limpa) volta ao mês atual, e não a todos os meses, a não ser que a tela peça outro padrão.
// outros: meses que também dão para escolher, mesmo sem nenhum item na lista.
export function desenharSeletorDeMes(sel, mesesDosItens, atual, padrao = mesDeHoje(), outros = []) {
  const hoje = mesDeHoje();
  const contagem = new Map([hoje, ...outros].map((m) => [m, 0]));
  for (const m of mesesDosItens) if (m) contagem.set(m, (contagem.get(m) ?? 0) + 1);
  const meses = [...contagem.keys()].sort().reverse();
  const valido = atual === "todos" || contagem.has(atual) ? atual : hoje;
  const html = `<option value="todos" data-icone="todos">Todos os meses</option><optgroup label="Meses">${meses.map((m) => `<option value="${m}" data-selo="${contagem.get(m)}">${nomeDoMes(m)}${m === hoje ? " (atual)" : ""}</option>`).join("")}</optgroup>`;
  if (sel.dataset.opcoes !== html) { sel.innerHTML = html; sel.dataset.opcoes = html; }
  sel.value = valido;
  const borracha = document.querySelector(`[data-limpa="${sel.id}"]`);
  if (borracha) borracha.dataset.padrao = padrao;
  return valido;
}

// Ordena pela coluna escolhida; o desempate mantém uma ordem estável e previsível.
export function ordenarPor(lista, colunas, ordem, desempate = () => 0) {
  const col = colunas.find((c) => c.campo === ordem.campo) ?? colunas[0];
  const sinal = ordem.dir === "asc" ? 1 : -1;
  return [...lista].sort((x, y) => {
    const a = col.valor(x), b = col.valor(y);
    const r = typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b), "pt-BR");
    return r * sinal || desempate(x, y);
  });
}

// Texto começa de A a Z; número e data começam do maior.
export const proximaOrdem = (ordem, campo, colunas) => {
  if (ordem.campo === campo) return { campo, dir: ordem.dir === "asc" ? "desc" : "asc" };
  return { campo, dir: colunas.find((c) => c.campo === campo)?.desc ? "desc" : "asc" };
};

export function cabecalho(colunas, ordem, comAcoes = true) {
  return `<thead><tr>${colunas.map((c) => {
    const ativa = ordem.campo === c.campo;
    const seta = ativa ? (ordem.dir === "asc" ? "▲" : "▼") : "▲▼";
    return `<th class="${c.centro ? "centro" : c.dir ? "dir" : ""}" aria-sort="${ativa ? (ordem.dir === "asc" ? "ascending" : "descending") : "none"}"><button type="button" class="grade-ordem" data-ordem="${c.campo}"${ativa ? " data-ativa" : ""} title="Ordenar por ${esc(c.rotulo.toLowerCase())}">${esc(c.rotulo)} <i aria-hidden="true">${seta}</i></button></th>`;
  }).join("")}${comAcoes ? `<th class="dir">Ações</th>` : ""}</tr></thead>`;
}

// Recorta a página atual; a página volta para dentro do limite quando a lista encolhe.
export function paginar(lista, pagina, porPagina) {
  const total = Math.max(1, Math.ceil(lista.length / porPagina));
  const atual = Math.min(Math.max(1, pagina), total);
  const inicio = (atual - 1) * porPagina;
  return { pagina: atual, total, inicio, itens: lista.slice(inicio, inicio + porPagina), quantos: lista.length };
}

// Números das páginas: a primeira, a última e as vizinhas da atual, com "…" no meio.
function numeros(pagina, total) {
  const lista = [...new Set([1, total, pagina - 1, pagina, pagina + 1])].filter((p) => p >= 1 && p <= total).sort((a, b) => a - b);
  const saida = [];
  lista.forEach((p, i) => { if (i && p - lista[i - 1] > 1) saida.push(null); saida.push(p); });
  return saida;
}

// compacta: só as setas e os números, sempre à mostra (tela Usuários).
export function desenharPaginacao(nav, pag, [um, varios], aoMudar, { compacta = false } = {}) {
  if (!pag.quantos) { nav.innerHTML = ""; return; }
  nav.innerHTML = `<span class="note">${pag.inicio + 1}–${pag.inicio + pag.itens.length} de ${pag.quantos} ${pag.quantos === 1 ? um : varios}</span>
    ${pag.total > 1 || compacta ? `<div class="grade-paginas">
      <button type="button" class="btn" data-pagina="${pag.pagina - 1}" ${pag.pagina === 1 ? "disabled" : ""} aria-label="Página anterior">‹${compacta ? "" : " Anterior"}</button>
      ${numeros(pag.pagina, pag.total).map((p) => p === null ? `<span class="reticencias">…</span>` : `<button type="button" class="btn" data-pagina="${p}"${p === pag.pagina ? ` aria-current="page"` : ""} aria-label="Página ${p}">${p}</button>`).join("")}
      <button type="button" class="btn" data-pagina="${pag.pagina + 1}" ${pag.pagina === pag.total ? "disabled" : ""} aria-label="Próxima página">${compacta ? "" : "Próxima "}›</button>
    </div>` : ""}`;
  nav.querySelectorAll("[data-pagina]").forEach((b) => (b.onclick = () => aoMudar(Number(b.dataset.pagina))));
}

export function lerPorPagina(chave) {
  try {
    const v = Number(localStorage.getItem(chave));
    return POR_PAGINA.includes(v) ? v : 10;
  } catch {
    return 10;
  }
}

export function guardarPorPagina(chave, n) {
  try { localStorage.setItem(chave, String(n)); } catch {}
}
