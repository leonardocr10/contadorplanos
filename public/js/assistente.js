// Assistente: botão flutuante e janela de conversa. A tela só mostra e envia; quem entende o pedido e consulta
// os dados é o servidor (server/assistente.js), sem IA externa. Ação proposta aparece com Confirmar e Cancelar:
// ao confirmar, é esta tela que faz a mudança, pela mesma rota dos botões do sistema.
import { api, avisoCentral, esc, pode, render, toast } from "./estado.js";
import { gerarXlsx } from "./xlsx.js";
import { markdown } from "./assistente-texto.js";
import { carregarHistorico } from "./historico.js";
import { carregarContratos } from "./contratos.js";

const ICONE = `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/></svg>`;
// Início da conversa: as mesmas opções do menu do assistente (rótulo do botão, pedido enviado).
const SUGESTOES = [
  ["Fazer uma cotação", "quero fazer uma cotação"],
  ["Ver planos", "ver planos"],
  ["Minhas cotações", "cotações deste mês"],
  ["Contratos", "contratos deste mês"],
  ["Aceites", "aceites deste mês"],
  ["Resumo do mês", "resumo das cotações deste mês"],
  ["Procurar erros", "auditoria geral"],
  ["Como funciona o sistema", "como funciona o sistema"],
];
const botaoOpcao = (rotulo, texto) => `<button type="button" class="assist-opcao" data-texto="${esc(texto)}">${esc(rotulo)}</button>`;

const A = { aberta: false, conversaId: null, itens: [], enviando: false, status: null, vendoConversas: false, comentando: null };
const POLEGAR = (baixo) => `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${baixo ? ' style="transform:scaleY(-1)"' : ""}><path d="M7 10v12"/><path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"/></svg>`;

// 👍 / 👎 em cada resposta; o 👎 abre um campo para dizer o que faltou (vai para o administrador melhorar).
function avaliacaoHtml(it) {
  if (it.indice == null) return "";
  const comentando = A.comentando === it.indice;
  const botoes = `<button type="button" class="assist-nota-btn" data-avaliar="1" data-indice="${it.indice}" aria-pressed="${it.nota === 1}" title="Resposta útil" aria-label="Resposta útil">${POLEGAR(false)}</button><button type="button" class="assist-nota-btn" data-avaliar="-1" data-indice="${it.indice}" aria-pressed="${it.nota === -1}" title="Não ajudou" aria-label="Não ajudou">${POLEGAR(true)}</button>`;
  const agradece = it.nota && !comentando ? `<span class="assist-nota-obrigado">${it.nota > 0 ? "Obrigado!" : "Obrigado, vou melhorar."}</span>` : "";
  const campo = comentando
    ? `<form class="assist-comentario" data-indice="${it.indice}"><textarea rows="2" maxlength="500" placeholder="O que faltou ou estava errado? (opcional)" aria-label="O que faltou na resposta"></textarea><div><button type="submit" class="btn primary compacto">Enviar</button><button type="button" class="btn compacto" data-pular="${it.indice}">Pular</button></div></form>`
    : "";
  return `<div class="assist-avaliar">${botoes}${agradece}</div>${campo}`;
}
let el = null;

// Tabela da resposta para planilha: valores em reais e datas viram número e data de verdade.
function baixarTabela(div) {
  const cab = [...div.querySelectorAll("thead th")].map((th) => th.textContent.trim());
  const linhas = [...div.querySelectorAll("tbody tr")].map((tr) => [...tr.children].map((td) => td.textContent.trim()));
  const moeda = /^-?R\$\s?[\d.]+(,\d{1,2})?$/, data = /^(\d{2})\/(\d{2})\/(\d{4})$/;
  const tipos = cab.map((_, j) => {
    const vals = linhas.map((r) => r[j]).filter(Boolean);
    if (vals.length && vals.every((v) => moeda.test(v))) return "moeda";
    if (vals.length && vals.every((v) => data.test(v))) return "data";
    return "texto";
  });
  const valor = (v, tipo) => {
    if (!v) return "";
    if (tipo === "moeda") return Number(v.replace(/[^\d,-]/g, "").replace(",", "."));
    if (tipo === "data") { const m = data.exec(v); return `${m[3]}-${m[2]}-${m[1]}`; }
    return v;
  };
  const bytes = gerarXlsx({
    aba: "Assistente",
    colunas: cab.map((titulo, j) => ({ titulo, tipo: tipos[j], largura: Math.min(40, Math.max(12, titulo.length + 4, ...linhas.map((r) => (r[j] ?? "").length + 2))) })),
    linhas: linhas.map((r) => cab.map((_, j) => valor(r[j], tipos[j]))),
  });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  link.download = `Assistente - ${new Date().toLocaleDateString("pt-BR").replace(/\//g, "-")}.xlsx`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  avisoCentral("Planilha gerada");
}

/* ---------- janela ---------- */
const SITUACOES = { pendente: "Aguardando a sua confirmação", confirmando: "Executando…", concluida: "Feito", falhou: "Não foi feito", cancelada: "Cancelada", expirada: "Expirou" };

function itemHtml(it, ultimo) {
  if (it.tipo === "usuario") return `<div class="assist-msg assist-eu">${esc(it.texto).replace(/\n/g, "<br>")}</div>`;
  if (it.tipo === "assistente") {
    // As opções valem só na última resposta: são o próximo passo da conversa.
    const opcoes = ultimo && it.opcoes?.length ? `<div class="assist-opcoes">${it.opcoes.map((o) => botaoOpcao(o.rotulo, o.texto)).join("")}</div>` : "";
    return `<div class="assist-resposta"><div class="assist-msg assist-ia">${markdown(it.texto)}</div>${opcoes}${avaliacaoHtml(it)}</div>`;
  }
  if (it.tipo === "consulta") return `<div class="assist-consulta">Consultou: ${esc(it.texto)}</div>`;
  if (it.tipo === "nota") return `<div class="assist-nota">${esc(it.texto)}</div>`;
  if (it.tipo === "acao") {
    const a = it.acao;
    const botoes = a.situacao === "pendente" && A.status?.podeAgir
      ? `<div class="assist-acao-botoes"><button type="button" class="btn primary compacto" data-confirmar="${esc(a.id)}">Confirmar</button><button type="button" class="btn compacto" data-cancelar="${esc(a.id)}">Cancelar</button></div>` : "";
    const resultado = a.situacao === "falhou" && a.resultado ? `<div class="assist-acao-motivo">${esc(a.resultado)}</div>` : "";
    return `<div class="assist-acao" data-situacao="${esc(a.situacao)}"><div class="assist-acao-rotulo">Ação proposta · ${esc(SITUACOES[a.situacao] ?? a.situacao)}</div><div>${esc(a.resumo)}</div>${resultado}${botoes}</div>`;
  }
  return "";
}

function pintar() {
  if (!el) return;
  el.janela.hidden = !A.aberta;
  el.botao.setAttribute("aria-expanded", String(A.aberta));
  el.conversas.hidden = !A.vendoConversas;
  el.mensagens.hidden = A.vendoConversas;
  el.texto.disabled = A.enviando;
  el.enviar.disabled = A.enviando;
  if (A.vendoConversas) return;
  // Consultas seguidas iguais aparecem uma vez só.
  const itens = A.itens.filter((it, i, l) => !(it.tipo === "consulta" && l[i - 1]?.tipo === "consulta" && l[i - 1].texto === it.texto));
  const vazio = !itens.length && !A.enviando;
  el.mensagens.innerHTML = vazio
    ? `<div class="assist-vazio"><p>Olá! Eu consulto as suas cotações, contratos, aceites e planos, calculo preços, faço auditorias e relatórios e explico como usar o sistema.</p><p>O que você quer fazer?</p><div class="assist-opcoes">${SUGESTOES.map(([r, t]) => botaoOpcao(r, t)).join("")}</div><p class="note">O assistente funciona aqui no cotador: nenhum dado sai do sistema. Alterações só acontecem quando você confirma.</p></div>`
    : itens.map((it, i) => itemHtml(it, i === itens.length - 1 && !A.enviando)).join("") + (A.enviando ? `<div class="assist-pensando" role="status"><span></span><span></span><span></span> Consultando o sistema…</div>` : "");
  el.mensagens.scrollTop = el.mensagens.scrollHeight;
}

async function carregarStatus() {
  try {
    A.status = await api("/api/assistente/status");
  } catch (e) {
    A.status = { disponivel: false, podeAgir: false };
    toast(e.message, "erro");
  }
}

async function abrir() {
  A.aberta = true;
  if (!A.status) await carregarStatus();
  pintar();
  el.texto.focus();
}

function fechar() {
  A.aberta = false;
  A.vendoConversas = false;
  pintar();
  el.botao.focus();
}

async function enviar(texto, exibir = "") {
  const pergunta = String(texto ?? "").trim();
  if (!pergunta || A.enviando) return;
  A.enviando = true;
  A.comentando = null;
  A.itens = [...A.itens, { tipo: "usuario", texto: exibir || pergunta }];
  el.texto.value = "";
  pintar();
  try {
    const r = await api("/api/assistente/mensagens", { metodo: "POST", json: { conversaId: A.conversaId, texto: pergunta, ...(exibir ? { exibir } : {}) } });
    A.conversaId = r.conversaId;
    A.itens = r.itens;
  } catch (e) {
    A.itens = [...A.itens, { tipo: "nota", texto: e.message }];
    // A pergunta não respondida volta para o campo, para tentar de novo.
    if (!el.texto.value) el.texto.value = pergunta;
  } finally {
    A.enviando = false;
    pintar();
    el.texto.focus();
  }
}

async function abrirConversa(id) {
  try {
    const c = await api(`/api/assistente/conversas/${encodeURIComponent(id)}`);
    A.conversaId = c.id;
    A.itens = c.itens;
    A.vendoConversas = false;
    pintar();
  } catch (e) {
    toast(e.message, "erro");
  }
}

async function recarregarConversa() {
  if (A.conversaId) await abrirConversa(A.conversaId);
}

async function mostrarConversas() {
  A.vendoConversas = !A.vendoConversas;
  pintar();
  if (!A.vendoConversas) return;
  el.conversas.innerHTML = `<div class="status">Carregando…</div>`;
  try {
    const lista = await api("/api/assistente/conversas");
    el.conversas.innerHTML = lista.length
      ? `<ul>${lista.map((c) => `<li><button type="button" class="assist-conversa" data-abrir="${esc(c.id)}"><b>${esc(c.titulo || "Conversa")}</b><small>${esc(new Date(c.atualizadaEm).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }))}</small></button><button type="button" class="iconbtn" title="Apagar esta conversa" aria-label="Apagar a conversa ${esc(c.titulo)}" data-apagar="${esc(c.id)}">×</button></li>`).join("")}</ul>`
      : `<div class="status">Nenhuma conversa ainda.</div>`;
  } catch (e) {
    el.conversas.innerHTML = `<div class="status">${esc(e.message)}</div>`;
  }
}

function novaConversa() {
  A.conversaId = null;
  A.itens = [];
  A.vendoConversas = false;
  pintar();
  el.texto.focus();
}

async function apagarConversa(id) {
  try {
    await api(`/api/assistente/conversas/${encodeURIComponent(id)}`, { metodo: "DELETE" });
    if (A.conversaId === id) { A.conversaId = null; A.itens = []; }
    A.vendoConversas = false;
    await mostrarConversas();
  } catch (e) {
    toast(e.message, "erro");
  }
}

// Confirmar: o servidor libera a requisição e esta tela executa pela rota de sempre (validação e permissão da tela).
const ROTAS_PERMITIDAS = /^\/api\/(cotacoes|contratos)\//;
async function confirmarAcao(id, botao) {
  botao.disabled = true;
  try {
    const { requisicao } = await api(`/api/assistente/acoes/${encodeURIComponent(id)}/confirmar`, { metodo: "POST", json: {} });
    let ok = true, mensagem = "";
    if (!ROTAS_PERMITIDAS.test(requisicao.url) || !["PATCH", "PUT"].includes(requisicao.metodo)) {
      ok = false;
      mensagem = "Ação não permitida pela tela.";
    } else {
      try {
        await api(requisicao.url, { metodo: requisicao.metodo, json: requisicao.corpo });
      } catch (e) {
        ok = false;
        mensagem = e.message;
      }
    }
    await api(`/api/assistente/acoes/${encodeURIComponent(id)}/resultado`, { metodo: "POST", json: { ok, mensagem } });
    avisoCentral(ok ? "Ação concluída" : `A ação não foi feita: ${mensagem}`, ok ? "sucesso" : "erro");
    // As telas abertas mostram o dado novo.
    await Promise.allSettled([pode("historico") ? carregarHistorico() : null, pode("contratos") ? carregarContratos() : null]);
    render();
  } catch (e) {
    toast(e.message, "erro");
  }
  await recarregarConversa();
}

async function avaliar(indice, nota, comentario = "") {
  try {
    const r = await api("/api/assistente/avaliacoes", { metodo: "POST", json: { conversaId: A.conversaId, indice, nota, comentario } });
    A.itens = r.itens;
  } catch (e) {
    toast(e.message, "erro");
  }
  // 👎 sem comentário ainda: abre o campo do que faltou.
  A.comentando = nota < 0 && !comentario ? indice : null;
  const rolagem = el.mensagens.scrollTop;
  pintar();
  el.mensagens.scrollTop = rolagem;
  if (A.comentando != null) el.mensagens.querySelector(".assist-comentario textarea")?.focus();
}

async function cancelarAcao(id) {
  try {
    await api(`/api/assistente/acoes/${encodeURIComponent(id)}/cancelar`, { metodo: "POST", json: {} });
  } catch (e) {
    toast(e.message, "erro");
  }
  await recarregarConversa();
}

function montar() {
  const botao = document.createElement("button");
  botao.type = "button";
  botao.className = "assist-botao";
  botao.title = "Assistente";
  botao.setAttribute("aria-label", "Abrir o assistente");
  botao.setAttribute("aria-controls", "assistente");
  botao.innerHTML = ICONE;
  const janela = document.createElement("section");
  janela.className = "assist-janela";
  janela.id = "assistente";
  janela.setAttribute("role", "dialog");
  janela.setAttribute("aria-label", "Assistente");
  janela.hidden = true;
  janela.innerHTML = `
    <header class="assist-topo">
      <div class="assist-titulo">${ICONE}<div><b>Assistente</b><small>Consulta, audita e explica o sistema</small></div></div>
      <button type="button" class="iconbtn" data-a="conversas" title="Conversas anteriores" aria-label="Conversas anteriores"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/></svg></button>
      <button type="button" class="iconbtn" data-a="nova" title="Nova conversa" aria-label="Nova conversa"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button>
      <button type="button" class="iconbtn" data-a="fechar" title="Fechar" aria-label="Fechar o assistente">×</button>
    </header>
    <div class="assist-conversas" hidden></div>
    <div class="assist-mensagens" aria-live="polite"></div>
    <form class="assist-form">
      <textarea rows="2" maxlength="4000" placeholder="Pergunte ou peça algo… (Enter envia, Shift+Enter quebra linha)" aria-label="Pergunta para o assistente"></textarea>
      <button type="submit" class="btn primary">Enviar</button>
    </form>`;
  document.body.append(botao, janela);
  el = { botao, janela, conversas: janela.querySelector(".assist-conversas"), mensagens: janela.querySelector(".assist-mensagens"), texto: janela.querySelector("textarea"), enviar: janela.querySelector(".assist-form button") };

  botao.onclick = () => (A.aberta ? fechar() : abrir());
  janela.querySelector('[data-a="fechar"]').onclick = fechar;
  janela.querySelector('[data-a="nova"]').onclick = novaConversa;
  janela.querySelector('[data-a="conversas"]').onclick = mostrarConversas;
  janela.querySelector(".assist-form").onsubmit = (e) => { e.preventDefault(); enviar(el.texto.value); };
  el.texto.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); enviar(el.texto.value); }
  });
  janela.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); fechar(); } });
  el.mensagens.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.classList.contains("assist-opcao")) enviar(b.dataset.texto, b.textContent);
    else if (b.dataset.confirmar) confirmarAcao(b.dataset.confirmar, b);
    else if (b.dataset.cancelar) cancelarAcao(b.dataset.cancelar);
    else if (b.hasAttribute("data-baixar")) baixarTabela(b.closest(".assist-tabela"));
    else if (b.dataset.avaliar) avaliar(Number(b.dataset.indice), Number(b.dataset.avaliar));
    else if (b.dataset.pular) { A.comentando = null; const r = el.mensagens.scrollTop; pintar(); el.mensagens.scrollTop = r; }
  });
  el.mensagens.addEventListener("submit", (e) => {
    const form = e.target.closest(".assist-comentario");
    if (!form) return;
    e.preventDefault();
    const texto = form.querySelector("textarea").value.trim();
    if (!texto) { A.comentando = null; pintar(); return; }
    avaliar(Number(form.dataset.indice), -1, texto);
  });
  el.conversas.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (b?.dataset.abrir) abrirConversa(b.dataset.abrir);
    else if (b?.dataset.apagar) apagarConversa(b.dataset.apagar);
  });
}

// Chamado depois do login: o botão só aparece para quem tem acesso ao assistente.
export function prepararAssistente() {
  if (!pode("assistente")) {
    if (el) { el.botao.hidden = true; el.janela.hidden = true; }
    return;
  }
  if (!el) montar();
  el.botao.hidden = false;
  A.status = null;
  pintar();
}
