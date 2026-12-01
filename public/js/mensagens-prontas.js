// Tela "Mensagens Prontas": a mensagem do WhatsApp de cada plano vendido. Em Contratos vendidos, o botão do
// WhatsApp abre a mensagem do plano do contrato; plano sem mensagem pronta usa o aviso de plano ativo.
import { $, S, api, avisoCentral, esc, pode, toast } from "./estado.js";
import { MENSAGEM_PRONTA_MODELO, preencherMensagemPronta, waHtml } from "./mensagem.js";
import { normalizar } from "./filtro-select.js";

const TIPOS = { PF: "Pessoa física", CNPJ: "CNPJ" };
let planos = [], aba = "PF", busca = "", aberto = "";
// Texto em edição do plano aberto: trocar de aba ou redesenhar a lista não perde o que foi escrito.
let rascunho = null;

// Lista de todos os planos com a mensagem de cada um (vazia quando não tem).
export async function carregarMensagensProntas() {
  if (!pode("mensagens") && !pode("contratos")) return [];
  planos = await api("/api/mensagens-prontas");
  if (!$("#v-mensagens").hidden) renderMensagensProntas();
  return planos;
}

// Mensagem pronta do plano vendido (o contrato guarda o nome do plano), ou "" se não tiver.
export function mensagemProntaDoPlano(nome) {
  const alvo = normalizar(String(nome || "").trim());
  return planos.find((p) => normalizar(p.nome.trim()) === alvo)?.texto ?? "";
}

const doTipo = () => planos.filter((p) => p.tipo === aba);
const achados = () => {
  const termo = normalizar(busca);
  return termo ? doTipo().filter((p) => normalizar(p.nome).includes(termo)) : doTipo();
};
const planoAberto = () => planos.find((p) => p.id === aberto) ?? null;

export function renderMensagensProntas() {
  const p = planoAberto();
  if (aberto && !p) { aberto = ""; rascunho = null; }
  renderAbas();
  renderLista();
  $("#msg-vazio").hidden = !!p;
  $("#msg-plano-tela").hidden = !p;
  if (p) renderPlano(p);
}

function renderAbas() {
  $("#msg-abas").innerHTML = Object.entries(TIPOS).map(([tipo, nome]) => {
    const lista = planos.filter((p) => p.tipo === tipo);
    const prontas = lista.filter((p) => p.texto).length;
    return `<button type="button" class="cfg-item" data-tipo="${tipo}" aria-current="${tipo === aba}" title="${prontas} de ${lista.length} planos com mensagem pronta">${nome} <span class="cat-qtd">${prontas}/${lista.length}</span></button>`;
  }).join("");
  $("#msg-abas").querySelectorAll("[data-tipo]").forEach((b) => (b.onclick = () => {
    if (aba === b.dataset.tipo) return;
    aba = b.dataset.tipo;
    aberto = "";
    rascunho = null;
    renderMensagensProntas();
  }));
}

function renderLista() {
  const lista = achados(), box = $("#msg-planos");
  if (!lista.length) {
    box.innerHTML = `<div class="status">${doTipo().length ? "Nenhum plano encontrado com essa busca." : `Nenhum plano de ${TIPOS[aba].toLowerCase()} cadastrado.`}</div>`;
    return;
  }
  box.innerHTML = lista.map((p) => `<div class="catrow${p.id === aberto ? " visto" : ""}" data-id="${esc(p.id)}">
      <button type="button" class="cat-nome" aria-current="${p.id === aberto}">${esc(p.nome)}</button>
      ${p.texto ? `<span class="pill st-ok msg-selo" title="Este plano tem mensagem pronta">Pronta</span>` : ""}
    </div>`).join("");
  box.querySelectorAll(".catrow[data-id]").forEach((row) => (row.querySelector("button").onclick = () => abrirPlano(row.dataset.id)));
}

function abrirPlano(id) {
  aberto = id;
  rascunho = null;
  renderMensagensProntas();
  if (matchMedia("(max-width:900px)").matches) $(".msg-detalhe").scrollIntoView({ block: "start" });
  else if (pode("mensagens", "editar")) $("#msg-texto").focus({ preventScroll: true });
}

// Exemplo de como chega ao cliente: uma cliente fictícia e os dados de quem está usando o sistema.
const exemplo = (texto, p) => preencherMensagemPronta(texto, { cliente: "Maria", plano: p.nome, corretor: S.cor || {} });

function renderPlano(p) {
  const edita = pode("mensagens", "editar");
  const texto = rascunho ?? p.texto;
  $("#msg-titulo").textContent = `${p.nome} · ${TIPOS[p.tipo] ?? p.tipo}`;
  $("#msg-situacao").textContent = p.texto
    ? `Mensagem pronta cadastrada${p.atualizadoEm ? ` · atualizada em ${new Date(p.atualizadoEm).toLocaleDateString("pt-BR")}` : ""}.`
    : "Sem mensagem pronta: Contratos vendidos usa o aviso de plano ativo.";
  const campo = $("#msg-texto");
  if (edita && document.activeElement !== campo) campo.value = texto;
  $("#msg-excluir").hidden = !p.texto;
  renderPrevia(p, texto);
}

function renderPrevia(p, texto) {
  $("#msg-previa").innerHTML = texto.trim()
    ? waHtml(exemplo(texto, p))
    : `<span class="note">Escreva a mensagem para ver como ela chega ao cliente.</span>`;
}

async function salvar(texto) {
  const p = planoAberto();
  if (!p) return;
  const botao = $("#msg-salvar");
  botao.disabled = true;
  try {
    const salvo = await api(`/api/mensagens-prontas/${encodeURIComponent(p.id)}`, { metodo: "PUT", json: { texto } });
    planos = planos.map((x) => (x.id === salvo.id ? salvo : x));
    rascunho = null;
    $("#msg-texto").value = salvo.texto;
    renderMensagensProntas();
    avisoCentral(salvo.texto ? "Mensagem salva com sucesso" : "Mensagem excluída");
  } catch (e) {
    toast(`Não deu para salvar: ${e.message}`, "erro");
  }
  botao.disabled = false;
}

export function iniciarMensagensProntas() {
  $("#msg-busca").oninput = (e) => { busca = e.target.value; renderLista(); };
  $("#msg-texto").oninput = (e) => {
    rascunho = e.target.value;
    const p = planoAberto();
    if (p) renderPrevia(p, rascunho);
  };
  $("#msg-salvar").onclick = () => {
    const texto = $("#msg-texto").value.trim();
    if (!texto) return toast("Escreva a mensagem antes de salvar. Para tirar a mensagem do plano, use Excluir mensagem.", "erro");
    salvar(texto);
  };
  $("#msg-modelo").onclick = () => {
    const campo = $("#msg-texto");
    if (campo.value.trim() && !confirm("Trocar o texto escrito pelo texto padrão?")) return;
    campo.value = rascunho = MENSAGEM_PRONTA_MODELO;
    const p = planoAberto();
    if (p) renderPrevia(p, rascunho);
    campo.focus();
  };
  $("#msg-excluir").onclick = () => {
    if (!confirm("Excluir a mensagem pronta deste plano? Os contratos dele voltam a usar o aviso de plano ativo.")) return;
    salvar("");
  };
}
