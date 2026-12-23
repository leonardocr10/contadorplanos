// Página do site em que o cliente pede a cotação: datas de nascimento, conferência dos campos e envio do pedido.
// Uma parte do pedido por vez, num cartão.
import { fmtFone, normFone, problemaNoFone } from "./calculo.js";
import { cnpjValido, fmtCnpj } from "./cnpj.js";
import { travarFone } from "./fone.js";
import { lerNascimento, mascaraDeData, textoDaIdade } from "./nascimento.js";
import { AVISO_FONE_INVENTADO, foneInventado, problemaNaCidade, problemaNoNome } from "./pedido.js";

const MAX_PESSOAS = 30;
const $ = (s) => document.querySelector(s);
const form = $("#pedido"), partes = [...form.querySelectorAll(".parte")];
const previa = document.body.dataset.previa === "1", emPassos = form.dataset.modo === "passos";
const enviar = $(".enviar[type=submit]");
// O botão da última parte tem o próprio nome.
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
// Mostra o erro junto do campo (abrindo a parte dele) e leva a pessoa até lá.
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
const erroNoFone = () => { const fone = normFone($("#fone").value); return problemaNoFone(fone) || (foneInventado(fone) ? AVISO_FONE_INVENTADO : ""); };
// O primeiro problema de cada parte; as mesmas regras do servidor, que confere tudo de novo.
const CONFERIR = [
  () => (!marcado("tipo") ? { campo: "tipo", erro: "Escolha para quem é o plano." } : marcado("tipo") === "CNPJ" && !marcado("empresa") ? { campo: "empresa", erro: "Escolha o tipo da empresa." }
    : marcado("tipo") === "CNPJ" && $("#cnpj").value.trim() && !cnpjValido($("#cnpj").value) ? { campo: "cnpj", erro: "Confira o CNPJ ou deixe em branco." } : null),
  () => {
    const ruim = camposDeData().find((c) => !lerCampo(c) || lerCampo(c).erro);
    return ruim ? { campo: "nascimentos", alvo: ruim, erro: ruim.value ? "Confira esta data. Use dia, mês e ano, como 03/05/1990." : "Informe a data de nascimento." } : null;
  },
  () => { const erro = problemaNaCidade($("#cidade").value); return erro ? { campo: "cidade", erro } : null; },
  () => null,
  () => {
    const nomeRuim = problemaNoNome($("#nome").value), problema = erroNoFone();
    if (nomeRuim) return { campo: "nome", erro: nomeRuim };
    if (problema) return { campo: "fone", erro: problema };
    return $("#aceito").checked ? null : { campo: "aceito", erro: "Para receber a cotação, autorize o contato pelo WhatsApp." };
  },
];

const conferirParte = (n) => CONFERIR[Number(partes[n].dataset.parte)]();

/* ---------- progresso: as barras do cartão ou o anel do link do Instagram; cada parte enche a sua ---------- */
const barras = [...document.querySelectorAll(".progress span, [data-arco]")];
const escrito = (id) => $(id).value.trim().length >= 2;
// Quanto de cada parte já foi respondido, de 0 a 1. A das preferências é opcional: enche ao escrever ou ao passar dela.
const RESPONDIDO = [
  () => (marcado("tipo") === "CNPJ" ? (marcado("empresa") ? 1 : form.querySelector("[name=tipo][hidden]") ? 0 : 0.5) : marcado("tipo") ? 1 : 0),
  () => { const c = camposDeData(); return c.filter((x) => lerCampo(x) && !lerCampo(x).erro).length / c.length; },
  () => (problemaNaCidade($("#cidade").value) ? 0 : 1),
  () => (escrito("#profissao") || escrito("#preferencia") ? 1 : 0),
  () => [!problemaNoNome($("#nome").value), !erroNoFone(), $("#aceito").checked].filter(Boolean).length / 3,
];
let alcancado = 0;
function pintarBarras(tudo = false) {
  alcancado = Math.max(alcancado, passo);
  barras.forEach((b, i) => {
    const parte = Number(partes[i].dataset.parte), opcionalPassada = parte === 3 && i < alcancado;
    const cheio = tudo || opcionalPassada ? 100 : Math.round(RESPONDIDO[parte]() * 100);
    b.style.setProperty("--cheio", `${cheio}%`);
    // Arco vazio some: a ponta arredondada deixaria um ponto.
    if (b.dataset.arco) { b.style.strokeDasharray = `${cheio} 200`; b.style.opacity = cheio ? 1 : 0; }
  });
}

/* ---------- uma parte por vez ---------- */
function irPara(n, focar = true) {
  passo = n;
  pintarBarras();
  partes.forEach((p, i) => (p.hidden = i !== n));
  $("#voltar").hidden = n === 0;
  enviar.textContent = n === partes.length - 1 ? TEXTO_ENVIAR : "Continuar";
  $("#passo").innerHTML = `<b>${n + 1}</b> de ${partes.length}`;
  if (focar) {
    if (!cartao) scrollTo(0, 0);
    else if (innerWidth <= 760 || cartao.getBoundingClientRect().top < 0) cartao.scrollIntoView({ block: "start" });
    partes[n].querySelector(".pergunta").focus({ preventScroll: true });
  }
}

/* ---------- o que depende das respostas: campos de empresa ou de pessoa ---------- */
function atualizar() {
  const tipo = marcado("tipo");
  form.querySelectorAll("[data-so]").forEach((b) => (b.hidden = b.dataset.so === "CNPJ" ? tipo !== "CNPJ" : tipo === "CNPJ"));
  // O campo do CNPJ fica dentro da caixa marcada; trocando de caixa, vai junto com o que já foi digitado.
  const caixa = form.querySelector("[name=empresa]:checked")?.closest(".op"), campoCnpj = $("#campo-cnpj");
  if (caixa && campoCnpj.parentElement !== caixa) caixa.append(campoCnpj);
  campoCnpj.hidden = !caixa;
  pintarBarras();
}
// Digitando no fim, a pontuação entra sozinha; corrigindo no meio, o texto e o cursor ficam como estão.
$("#cnpj").addEventListener("input", ({ target: c }) => { if (c.selectionStart === c.value.length) c.value = fmtCnpj(c.value); });

/* ---------- envio ---------- */
// Quem chegou pelo link de um post do Instagram (/?p=código): o pedido vai para o vendedor do post. O código fica
// guardado nesta aba, para valer mesmo que a pessoa recarregue a página sem ele.
const postDoLink = (() => {
  const codigo = (new URLSearchParams(location.search).get("p") ?? "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 50);
  try {
    if (codigo) sessionStorage.setItem("cotador.post", codigo);
    return codigo || sessionStorage.getItem("cotador.post") || "";
  } catch {
    return codigo;
  }
})();
// Conta quem abriu o link, quem começou a preencher e quem passou de cada pergunta, uma vez cada um por aparelho. O que já foi contado fica anotado só
// neste navegador; o servidor recebe apenas o código do link e a etapa.
const CONTADOS = "cotador.contagem", avisadas = new Set(), contadas = new Set();
const lerContados = () => { try { return JSON.parse(localStorage.getItem(CONTADOS)) ?? []; } catch { return []; } };
const jaContou = (etapa) => contadas.has(etapa) || lerContados().includes(`${postDoLink}:${etapa}`);
function anotarContada(etapa) {
  if (jaContou(etapa)) return;
  contadas.add(etapa);
  try { localStorage.setItem(CONTADOS, JSON.stringify([...lerContados(), `${postDoLink}:${etapa}`].slice(-300))); } catch { /* sem lugar para anotar: vale só nesta página */ }
}
async function contar(etapa) {
  if (previa || !postDoLink || avisadas.has(etapa) || jaContou(etapa)) return;
  avisadas.add(etapa);
  try {
    const r = await fetch("/cotacao/visita", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ post: postDoLink, etapa }) });
    if (r.ok && (await r.json()).contou) anotarContada(etapa);
  } catch { /* sem internet: o formulário segue igual, e a conta é feita no envio */ }
}
// Só com a página à vista: a aba carregada por trás espera.
function contarAbertura() {
  if (document.visibilityState !== "visible") return;
  document.removeEventListener("visibilitychange", contarAbertura);
  contar("abriu");
}
// O pedido leva as etapas que ainda não foram contadas neste aparelho: todo lead tem a visita e as respostas dele. A última
// parte (o contato) só conta aqui, com o envio.
const etapaDaParte = (parte) => `parte${parte.dataset.parte}`;
const dados = () => ({ post: postDoLink, contar: postDoLink ? ["abriu", "comecou", ...partes.map(etapaDaParte)].filter((e) => !jaContou(e)) : [],
  tipo: marcado("tipo"), empresa: marcado("empresa"), cnpj: marcado("tipo") === "CNPJ" ? $("#cnpj").value : "", nascimentos: camposDeData().map((c) => c.value), cidade: $("#cidade").value,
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

// Link do Instagram: com o pedido recebido, a página se fecha depois de dar tempo de ler a confirmação. O navegador
// pode não deixar (o de dentro do Instagram inclusive): aí a página fica aberta e diz como sair.
const SEGUNDOS_PARA_FECHAR = 5;
function fecharPagina() {
  const aviso = $("#fechar");
  if (!aviso) return;
  aviso.textContent = `Esta página vai se fechar em ${SEGUNDOS_PARA_FECHAR} segundos.`;
  aviso.hidden = false;
  setTimeout(() => {
    window.close();
    setTimeout(() => {
      aviso.textContent = /Instagram/i.test(navigator.userAgent) ? "Tudo certo. Toque no X, no alto da tela, para voltar ao Instagram." : "Tudo certo. Você já pode fechar esta página.";
    }, 600);
  }, SEGUNDOS_PARA_FECHAR * 1000);
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (enviar.disabled) return;
  document.querySelectorAll("[data-erro]").forEach((c) => limparErro(c.dataset.erro));
  for (const n of emPassos ? [passo] : partes.keys()) {
    const problema = conferirParte(n);
    if (problema) return mostrarErro(problema);
  }
  if (emPassos && passo < partes.length - 1) {
    contar(etapaDaParte(partes[passo]));
    return irPara(passo + 1);
  }
  enviar.disabled = true;
  enviar.textContent = "Enviando…";
  const pedido = dados(), problema = await mandar(pedido);
  enviar.disabled = false;
  enviar.textContent = TEXTO_ENVIAR;
  if (problema) return mostrarErro(problema);
  if (!previa) pedido.contar.forEach(anotarContada);
  $("#pronto-nome").textContent = `, ${pedido.nome.trim().split(/\s+/)[0]}`;
  $("#pronto-fone").textContent = fmtFone(normFone(pedido.fone));
  pintarBarras(true);
  form.hidden = true;
  enviar.hidden = true;
  if ($("#passo")) $("#passo").textContent = "Pronto";
  $("#pronto").hidden = false;
  $("#pronto").focus({ preventScroll: true });
  $("#pronto").scrollIntoView({ block: "center" });
  fecharPagina();
});

$("#novo-pedido").onclick = () => location.reload();
$("#mais-pessoa").onclick = () => { incluirPessoa(true); pintarBarras(); };
for (const evento of ["input", "change"]) {
  form.addEventListener(evento, (e) => { limparErro(e.target.closest("#pessoas") ? "nascimentos" : e.target.name || e.target.id); atualizar(); });
}
form.addEventListener("input", () => contar("comecou"));
document.addEventListener("visibilitychange", contarAbertura);
contarAbertura();
form.reset();
incluirPessoa(false);
travarFone($("#fone"));
if (emPassos) {
  $("#voltar").onclick = () => irPara(passo - 1);
  irPara(0, false);
}
atualizar();

/* ---------- celular: com o pedido fora da tela, uma barra embaixo leva de volta a ele ---------- */
const barra = $("#barra-pedir");
if (barra && "IntersectionObserver" in window) {
  new IntersectionObserver(([e]) => {
    const mostrar = !e.isIntersecting && e.boundingClientRect.top < 0 && $("#pronto").hidden;
    barra.hidden = !mostrar;
    document.body.classList.toggle("com-barra", mostrar);
  }).observe($("#formulario"));
}
