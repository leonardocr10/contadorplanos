// Página do site em que o cliente pede a cotação: datas de nascimento, conferência dos campos e envio do pedido.
// Serve todos os modelos: em "passos" aparece uma parte por vez; em "nota" o pedido se preenche ao lado.
import { fmtFone, normFone, problemaNoFone } from "./calculo.js";
import { travarFone } from "./fone.js";
import { lerNascimento, mascaraDeData, textoDaIdade } from "./nascimento.js";

const MAX_PESSOAS = 30;
const $ = (s) => document.querySelector(s);
const form = $("#pedido"), partes = [...form.querySelectorAll(".parte")];
const previa = document.body.dataset.previa === "1", emPassos = form.dataset.modo === "passos";
const enviar = $(".enviar[type=submit]");
// No modelo Essencial o botão final tem outro nome e o formulário fica num cartão.
const TEXTO_ENVIAR = form.dataset.enviar ?? "Enviar pedido", cartao = $(".quote-card");
const marcado = (nome) => form.querySelector(`[name=${nome}]:checked`)?.value ?? "";
const hoje = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
let passo = 0;

/* ---------- pessoas ---------- */
const camposDeData = () => [...document.querySelectorAll("#pessoas input")];
const lerCampo = (c) => (c.value.length === 10 ? lerNascimento(c.value, hoje()) : null);
function numerar() {
  const linhas = [...document.querySelectorAll(".pessoa")];
  linhas.forEach((l, i) => {
    l.querySelector(".quem").textContent = linhas.length === 1 ? "Data de nascimento" : `Nascimento da pessoa ${i + 1}`;
    l.querySelector(".tirar").hidden = linhas.length === 1;
    l.querySelector(".tirar").setAttribute("aria-label", `Tirar a pessoa ${i + 1}`);
  });
  $("#mais-pessoa").hidden = linhas.length >= MAX_PESSOAS;
}
let sequencia = 0;
function incluirPessoa(focar) {
  const id = `nasc-${++sequencia}`, linha = document.createElement("div");
  linha.className = "pessoa";
  linha.innerHTML = `<label class="rotulo" for="${id}"><span class="quem"></span><span class="idade" aria-live="polite"></span></label><input id="${id}" type="text" inputmode="numeric" placeholder="dd/mm/aaaa" autocomplete="off" aria-describedby="e-nascimentos"><button type="button" class="tirar"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button>`;
  const campo = linha.querySelector("input"), idade = linha.querySelector(".idade");
  campo.addEventListener("input", () => {
    // Digitando no fim, as barras entram sozinhas; corrigindo no meio, o texto e o cursor ficam como estão.
    if (campo.selectionStart === campo.value.length) campo.value = mascaraDeData(campo.value);
    const lido = lerCampo(campo);
    idade.textContent = lido ? lido.erro ?? textoDaIdade(lido.idade) : "";
    idade.classList.toggle("ruim", !!lido?.erro);
  });
  linha.querySelector(".tirar").onclick = () => { linha.remove(); numerar(); limparErro("nascimentos"); atualizar(); camposDeData().at(-1).focus(); };
  $("#pessoas").append(linha);
  numerar();
  if (focar) campo.focus();
}

/* ---------- conferência ---------- */
const caixaDoErro = (campo) => document.querySelector(`[data-erro="${campo}"]`);
function limparErro(campo) {
  const caixa = caixaDoErro(campo);
  if (caixa) caixa.hidden = true;
  (campo === "nascimentos" ? camposDeData() : [document.getElementById(campo)]).forEach((c) => c?.removeAttribute("aria-invalid"));
}
// Mostra o erro junto do campo (abrindo a parte dele, no modelo em passos) e leva a pessoa até lá.
function mostrarErro({ campo, erro, alvo }) {
  const caixa = caixaDoErro(campo) ?? caixaDoErro("");
  caixa.textContent = erro;
  caixa.hidden = false;
  const parte = caixa.closest(".parte");
  if (emPassos && parte && partes.indexOf(parte) !== passo) irPara(partes.indexOf(parte), false);
  const foco = alvo ?? (campo && (document.getElementById(campo) ?? form.querySelector(`[name="${campo}"]`)));
  if (!foco) { caixa.scrollIntoView({ block: "center" }); return; }
  if (foco.type !== "radio" && foco.type !== "checkbox") foco.setAttribute("aria-invalid", "true");
  foco.focus({ preventScroll: true });
  foco.scrollIntoView({ block: "center" });
}
// O primeiro problema de cada parte; as mesmas regras do servidor, que confere tudo de novo.
const CONFERIR = [
  () => (!marcado("tipo") ? { campo: "tipo", erro: "Escolha para quem é o plano." } : marcado("tipo") === "CNPJ" && !marcado("empresa") ? { campo: "empresa", erro: "Escolha o tipo da empresa." } : null),
  () => {
    const ruim = camposDeData().find((c) => !lerCampo(c) || lerCampo(c).erro);
    return ruim ? { campo: "nascimentos", alvo: ruim, erro: ruim.value ? "Confira esta data. Use dia, mês e ano, como 03/05/1990." : "Informe a data de nascimento." } : null;
  },
  () => ($("#cidade").value.trim().length < 2 ? { campo: "cidade", erro: "Informe a cidade de quem vai usar o plano." } : null),
  () => (marcado("acomodacao") ? null : { campo: "acomodacao", erro: "Escolha o tipo de quarto." }),
  () => {
    if ($("#nome").value.trim().length < 2) return { campo: "nome", erro: "Informe o seu nome." };
    const problema = problemaNoFone(normFone($("#fone").value));
    if (problema) return { campo: "fone", erro: problema };
    return $("#aceito").checked ? null : { campo: "aceito", erro: "Para receber a cotação, autorize o contato pelo WhatsApp." };
  },
];

/* ---------- modelo em passos ---------- */
function irPara(n, focar = true) {
  passo = n;
  partes.forEach((p, i) => (p.hidden = i !== n));
  $("#voltar").hidden = n === 0;
  enviar.textContent = n === partes.length - 1 ? TEXTO_ENVIAR : "Continuar";
  $("#passo").innerHTML = `<b>${n + 1}</b> de ${partes.length}`;
  document.querySelectorAll("[data-arco]").forEach((a) => a.classList.toggle("feito", Number(a.dataset.arco) <= n));
  if (focar) {
    if (!cartao) scrollTo(0, 0);
    else if (innerWidth <= 760 || cartao.getBoundingClientRect().top < 0) cartao.scrollIntoView({ block: "start" });
    partes[n].querySelector(".pergunta").focus({ preventScroll: true });
  }
}

/* ---------- o que depende das respostas: campos de empresa ou de pessoa e, no modelo 3, o pedido ao lado ---------- */
const TEXTO_QUARTO = { enfermaria: "Enfermaria", apartamento: "Apartamento", tanto: "Tanto faz" };
function atualizar() {
  const tipo = marcado("tipo");
  form.querySelectorAll("[data-so]").forEach((b) => (b.hidden = b.dataset.so === "CNPJ" ? tipo !== "CNPJ" : tipo === "CNPJ"));
  if (form.dataset.modo !== "nota") return;
  const idades = camposDeData().map(lerCampo).filter((l) => l && !l.erro).map((l) => textoDaIdade(l.idade));
  const textos = {
    tipo: tipo === "PF" ? "Pessoal ou família" : tipo === "CNPJ" ? (marcado("empresa") === "mei" ? "Empresa, MEI" : "Empresa") : "",
    pessoas: idades.length ? `${idades.length} (${idades.join(", ")})` : "",
    cidade: $("#cidade").value.trim(), quarto: TEXTO_QUARTO[marcado("acomodacao")] ?? "", nome: $("#nome").value.trim(), fone: $("#fone").value,
  };
  for (const [id, texto] of Object.entries(textos)) document.querySelector(`[data-nota=${id}]`).textContent = texto;
}

/* ---------- envio ---------- */
const dados = () => ({
  tipo: marcado("tipo"), empresa: marcado("empresa"), nascimentos: camposDeData().map((c) => c.value), cidade: $("#cidade").value, acomodacao: marcado("acomodacao"),
  profissao: $("#profissao").value, preferencia: $("#preferencia").value, nome: $("#nome").value, fone: $("#fone").value, aceito: $("#aceito").checked, site: form.elements.site.value,
});
const FALHOU = "Não deu para enviar agora. Confira a internet e tente de novo.";
async function mandar(pedido) {
  if (previa) return null;
  let r;
  try {
    r = await fetch("/cotacao/pedir", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pedido) });
  } catch {
    return { campo: "", erro: FALHOU };
  }
  if (r.ok) return null;
  const corpo = await r.json().catch(() => null);
  return { campo: corpo?.campo ?? "", erro: corpo?.erro ?? (r.status === 429 ? "Já recebemos vários pedidos deste endereço. Tente de novo em uma hora." : FALHOU) };
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (enviar.disabled) return;
  document.querySelectorAll("[data-erro]").forEach((c) => limparErro(c.dataset.erro));
  for (const conferir of emPassos ? [CONFERIR[passo]] : CONFERIR) {
    const problema = conferir();
    if (problema) return mostrarErro(problema);
  }
  if (emPassos && passo < partes.length - 1) return irPara(passo + 1);
  enviar.disabled = true;
  enviar.textContent = "Enviando…";
  const pedido = dados(), problema = await mandar(pedido);
  enviar.disabled = false;
  enviar.textContent = TEXTO_ENVIAR;
  if (problema) return mostrarErro(problema);
  $("#pronto-nome").textContent = `, ${pedido.nome.trim().split(/\s+/)[0]}`;
  $("#pronto-fone").textContent = fmtFone(normFone(pedido.fone));
  form.hidden = true;
  enviar.hidden = true;
  if ($("#passo")) $("#passo").textContent = "Pronto";
  $("#pronto").hidden = false;
  $("#pronto").focus({ preventScroll: true });
  $("#pronto").scrollIntoView({ block: "center" });
});

$("#novo-pedido").onclick = () => location.reload();
$("#mais-pessoa").onclick = () => incluirPessoa(true);
for (const evento of ["input", "change"]) {
  form.addEventListener(evento, (e) => { limparErro(e.target.closest("#pessoas") ? "nascimentos" : e.target.name || e.target.id); atualizar(); });
}
form.reset();
incluirPessoa(false);
travarFone($("#fone"));
if (emPassos) {
  $("#voltar").onclick = () => irPara(passo - 1);
  irPara(0, false);
}
atualizar();
