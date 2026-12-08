// Tela "Mensagens Prontas": a mensagem do WhatsApp dos planos vendidos. Os de CNPJ se agrupam por operadora (a mensagem
// é a mesma para todos os planos AMIL CNPJ, por exemplo); os de adesão não, porque cada um tem a sua administradora.
// O agrupamento é só desta tela.
// Cada login escreve as suas; as do administrador são a padrão de quem ainda não escreveu a sua. Em Contratos vendidos,
// o botão do WhatsApp abre a mensagem do grupo do plano do contrato; sem nenhuma, o aviso de plano ativo.
import { $, S, api, avisoCentral, eAdmin, esc, pode, toast } from "./estado.js";
import { MENSAGEM_PRONTA_MODELO, preencherMensagemPronta, waHtml } from "./mensagem.js";
import { normalizar } from "./filtro-select.js";

const TIPOS = { PF: "Adesão (PF)", CNPJ: "CNPJ" };
let grupos = [], aba = "PF", busca = "", aberto = "";
// Texto em edição do grupo aberto: trocar de aba ou redesenhar a lista não perde o que foi escrito.
let rascunho = null;

// Os grupos com os seus planos e a mensagem de cada um (vazia quando não tem).
export async function carregarMensagensProntas() {
  if (!pode("mensagens") && !pode("contratos")) return [];
  grupos = await api("/api/mensagens-prontas");
  if (!$("#v-mensagens").hidden) renderMensagensProntas();
  return grupos;
}

// Mensagens que valem para o plano vendido: a do login, senão a padrão. O contrato guarda só o nome do plano, e alguns
// nomes existem em adesão e em CNPJ; nesse caso volta uma opção para cada tipo que tiver mensagem.
export function mensagensProntasDoPlano(nome) {
  const alvo = normalizar(String(nome || "").trim());
  return grupos
    .filter((g) => g.planos.some((p) => normalizar(p.trim()) === alvo) && (g.texto || g.padrao))
    .map((g) => ({ id: g.id, rotulo: `${g.nome} · ${TIPOS[g.tipo] ?? g.tipo}`, texto: g.texto || g.padrao }));
}

const doTipo = () => grupos.filter((g) => g.tipo === aba);
// A busca acha o grupo pelo nome da operadora ou de qualquer plano dele.
const achados = () => {
  const termo = normalizar(busca);
  return termo ? doTipo().filter((g) => [g.nome, ...g.planos].some((n) => normalizar(n).includes(termo))) : doTipo();
};
const grupoAberto = () => grupos.find((g) => g.id === aberto) ?? null;
const qtdPlanos = (g) => `${g.planos.length} ${g.planos.length === 1 ? "plano" : "planos"}`;
// Só os grupos de CNPJ juntam vários planos; na adesão, cada linha é um plano.
const agrupa = (g) => g.tipo === "CNPJ";

export function renderMensagensProntas() {
  const g = grupoAberto();
  if (aberto && !g) { aberto = ""; rascunho = null; }
  renderAbas();
  renderLista();
  $("#msg-vazio").hidden = !!g;
  $("#msg-plano-tela").hidden = !g;
  if (g) renderGrupo(g);
}

function renderAbas() {
  $("#msg-abas").innerHTML = Object.entries(TIPOS).map(([tipo, nome]) => {
    const lista = grupos.filter((g) => g.tipo === tipo);
    const prontas = lista.filter((g) => g.texto).length;
    return `<button type="button" class="cfg-item" data-tipo="${tipo}" aria-current="${tipo === aba}" title="${prontas} de ${lista.length} ${tipo === "CNPJ" ? "operadoras" : "planos"} com mensagem sua">${nome} <span class="cat-qtd">${prontas}/${lista.length}</span></button>`;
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
    box.innerHTML = `<div class="status">${doTipo().length ? `Nenhum${aba === "CNPJ" ? "a operadora encontrada" : " plano encontrado"} com essa busca.` : `Nenhum plano de ${TIPOS[aba]} cadastrado.`}</div>`;
    return;
  }
  box.innerHTML = lista.map((g) => `<div class="catrow${g.id === aberto ? " visto" : ""}" data-id="${esc(g.id)}">
      <button type="button" class="cat-nome" aria-current="${g.id === aberto}">${esc(g.nome)}${agrupa(g) ? ` <span class="msg-qtd">${qtdPlanos(g)}</span>` : ""}</button>
      ${g.texto ? `<span class="pill st-ok msg-selo" title="Você escreveu a mensagem destes planos">Pronta</span>`
    : g.padrao ? `<span class="pill msg-selo" title="Usa a mensagem padrão do administrador">Padrão</span>` : ""}
    </div>`).join("");
  box.querySelectorAll(".catrow[data-id]").forEach((row) => (row.querySelector("button").onclick = () => abrirGrupo(row.dataset.id)));
}

function abrirGrupo(id) {
  aberto = id;
  rascunho = null;
  renderMensagensProntas();
  if (matchMedia("(max-width:900px)").matches) $(".msg-detalhe").scrollIntoView({ block: "start" });
  else if (pode("mensagens", "editar")) $("#msg-texto").focus({ preventScroll: true });
}

// Exemplo de como chega ao cliente: uma cliente fictícia, o primeiro plano do grupo e os dados de quem usa o sistema.
const exemplo = (texto, g) => preencherMensagemPronta(texto, { cliente: "Maria", plano: g.planos[0], corretor: S.cor || {} });

function renderGrupo(g) {
  const edita = pode("mensagens", "editar");
  const texto = rascunho ?? g.texto;
  $("#msg-titulo").textContent = `${g.nome} · ${TIPOS[g.tipo] ?? g.tipo}`;
  $("#msg-situacao").textContent = g.texto
    ? `Sua mensagem${g.atualizadoEm ? `, atualizada em ${new Date(g.atualizadoEm).toLocaleDateString("pt-BR")}` : ""}.${eAdmin() ? " Ela é a padrão de quem ainda não escreveu a sua." : ""}`
    : g.padrao ? `Você ainda não escreveu a sua: os seus contratos ${agrupa(g) ? "destes planos" : "deste plano"} usam a mensagem padrão do administrador, mostrada abaixo.`
    : "Sem mensagem pronta: Contratos vendidos usa o aviso de plano ativo.";
  $("#msg-planos-grupo").hidden = !agrupa(g);
  $("#msg-planos-grupo").innerHTML = `<summary>Vale para ${g.planos.length === 1 ? "o plano" : `os ${qtdPlanos(g)}`} ${esc(g.nome)} de ${esc(TIPOS[g.tipo] ?? g.tipo)}</summary><p>${g.planos.map(esc).join(" · ")}</p>`;
  const campo = $("#msg-texto");
  if (edita && document.activeElement !== campo) campo.value = texto;
  $("#msg-excluir").hidden = !g.texto;
  renderPrevia(g, texto);
}

// Sem texto próprio, a prévia mostra a padrão do administrador, que é a que vai para o cliente.
function renderPrevia(g, texto) {
  const vale = texto.trim() || g.padrao;
  $("#msg-previa").innerHTML = vale
    ? waHtml(exemplo(vale, g))
    : `<span class="note">Escreva a mensagem para ver como ela chega ao cliente.</span>`;
  // Faixa de cima: de onde sai a mensagem e qual texto vale; embaixo, com que dados o exemplo foi montado.
  const naoSalvo = pode("mensagens", "editar") && texto.trim() !== (g.texto || "").trim();
  const quem = agrupa(g) ? "um destes planos" : "este plano";
  $("#msg-previa-aviso").innerHTML = naoSalvo && texto.trim()
    ? `<b>Texto ainda não salvo.</b> Clique em Salvar para ele valer em <b>Contratos vendidos</b>.`
    : texto.trim()
    ? `Sai pelo botão do WhatsApp em <b>Contratos vendidos</b>, para quem comprou ${quem}.`
    : g.padrao
    ? `<b>Mensagem padrão do administrador.</b> Vale para os seus contratos até você escrever a sua.`
    : `<b>Sem mensagem pronta.</b> Em Contratos vendidos, vai o aviso de plano ativo.`;
  $("#msg-previa-exemplo").textContent = vale ? `Exemplo com a cliente Maria, o plano ${g.planos[0]} e os seus dados de corretor.` : "";
}

async function salvar(texto) {
  const g = grupoAberto();
  if (!g) return;
  const botao = $("#msg-salvar");
  botao.disabled = true;
  try {
    const salvo = await api(`/api/mensagens-prontas/${encodeURIComponent(g.id)}`, { metodo: "PUT", json: { texto } });
    grupos = grupos.map((x) => (x.id === salvo.id ? salvo : x));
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
    const g = grupoAberto();
    if (g) renderPrevia(g, rascunho);
  };
  $("#msg-salvar").onclick = () => {
    const texto = $("#msg-texto").value.trim();
    if (!texto) return toast("Escreva a mensagem antes de salvar. Para tirar a mensagem, use Excluir mensagem.", "erro");
    salvar(texto);
  };
  $("#msg-modelo").onclick = () => {
    const campo = $("#msg-texto");
    if (campo.value.trim() && !confirm("Trocar o texto escrito pelo texto padrão?")) return;
    const g = grupoAberto();
    campo.value = rascunho = g?.padrao || MENSAGEM_PRONTA_MODELO;
    if (g) renderPrevia(g, rascunho);
    campo.focus();
  };
  $("#msg-excluir").onclick = () => {
    const g = grupoAberto();
    if (!confirm(`Excluir a sua mensagem de ${g?.nome ?? "destes planos"}? Os seus contratos voltam a usar ${g?.padrao ? "a mensagem padrão do administrador" : "o aviso de plano ativo"}.`)) return;
    salvar("");
  };
}
