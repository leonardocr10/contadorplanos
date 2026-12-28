// Página do site em que o cliente pede a cotação: datas de nascimento, conferência dos campos e envio do pedido.
// Uma parte do pedido por vez, num cartão.
import { fmtFone, normFone, problemaNoFone } from "./calculo.js";
import { cnpjValido, fmtCnpj } from "./cnpj.js";
import { travarFone } from "./fone.js";
import { completarData, lerNascimento, mascaraDeData, textoDaIdade } from "./nascimento.js";
import { AVISO_FONE_INVENTADO, codigoDoLink, foneInventado, problemaNaCidade, problemaNoNome, simplificarCidade } from "./pedido.js";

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
const MODELO_DE_PESSOA = $("#pessoas .pessoa").cloneNode(true);
let sequencia = 1;
function mostrarIdade(campo) {
  const lido = lerCampo(campo), idade = campo.closest(".pessoa").querySelector(".idade");
  idade.textContent = lido ? lido.erro ?? textoDaIdade(lido.idade) : "";
  idade.classList.toggle("ruim", !!lido?.erro);
}
// "03/05/90" vira 03/05/1990 ao sair do campo, com a idade ao lado para a pessoa conferir.
function completar(campo) {
  const inteira = completarData(campo.value, hoje());
  if (inteira === campo.value) return;
  campo.value = inteira;
  mostrarIdade(campo);
}
// A primeira pessoa já está na página, talvez com a data digitada antes de o script chegar.
function ligarPessoa(linha) {
  const campo = linha.querySelector("input");
  campo.addEventListener("input", () => {
    // Digitando no fim, as barras entram sozinhas; corrigindo no meio, o texto e o cursor ficam como estão.
    if (campo.selectionStart === campo.value.length) campo.value = mascaraDeData(campo.value);
    mostrarIdade(campo);
  });
  campo.addEventListener("change", () => completar(campo));
  linha.querySelector(".tirar").onclick = () => { linha.remove(); numerar(); limparErro("nascimentos"); atualizar(); guardar(); camposDeData().at(-1).focus(); };
  numerar();
}
function incluirPessoa(focar) {
  const linha = MODELO_DE_PESSOA.cloneNode(true), campo = linha.querySelector("input");
  campo.value = "";
  campo.id = linha.querySelector("label").htmlFor = `nasc-${++sequencia}`;
  $("#pessoas").append(linha);
  ligarPessoa(linha);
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
    camposDeData().forEach(completar);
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
let alcancado = 0, pronta = false;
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
  fecharCidades();
  $("#retomada").hidden = true;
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
  guardar();
  vigiarVoltar();
}

/* ---------- o voltar do celular e do navegador leva à pergunta anterior ---------- */
// Na página do site, cada pergunta é um passo no histórico. No link do Instagram não dá para usar o histórico: com ele, o
// navegador não deixa a página se fechar sozinha no fim (só fecha quem tem uma entrada só). Lá, o voltar é atendido pelo
// CloseWatcher, onde ele existe (Chrome do Android); dentro do Instagram, sair não perde nada, porque as respostas ficam guardadas.
const noHistorico = emPassos && !($("#fechar") && history.length === 1);
let fundo = noHistorico && Number.isInteger(history.state?.fundo) ? history.state.fundo : 0, vigia = null;
function avancar() {
  if (noHistorico) history.pushState({ fundo: ++fundo }, "");
  irPara(passo + 1);
}
function vigiarVoltar() {
  if (passo === 0) { vigia?.destroy(); vigia = null; }
  if (noHistorico || !emPassos || vigia || passo === 0 || !("CloseWatcher" in window) || !/Android/i.test(navigator.userAgent)) return;
  vigia = new CloseWatcher();
  vigia.onclose = () => { vigia = null; if (passo > 0 && !form.hidden) irPara(passo - 1); };
}
addEventListener("popstate", ({ state }) => {
  if (!noHistorico || !Number.isInteger(state?.fundo)) return;
  const andou = state.fundo - fundo;
  fundo = state.fundo;
  if (!form.hidden) irPara(Math.max(0, Math.min(passo + andou, alcancado)));
});

/* ---------- cidade: sugestões enquanto a pessoa digita ---------- */
const cidade = $("#cidade"), listaDeCidades = $("#cidades");
let cidades = null, marcada = -1;
async function carregarCidades() {
  if (cidades) return;
  cidades = [];
  try {
    const r = await fetch("/cotacao/cidades");
    if (r.ok) cidades = (await r.json()).map((nome) => ({ nome, busca: simplificarCidade(nome) }));
  } catch { /* sem a lista, a pessoa digita a cidade como sempre */ }
  if (!cidades.length) cidades = null;
  else if (document.activeElement === cidade) sugerirCidades();
}
function sugerirCidades() {
  const alvo = simplificarCidade(cidade.value), comeca = [], contem = [];
  for (const c of alvo.length < 2 ? [] : cidades ?? []) {
    if (c.busca.startsWith(alvo)) comeca.push(c);
    else if (c.busca.slice(0, c.busca.lastIndexOf(" ")).includes(` ${alvo}`)) contem.push(c);
  }
  const achadas = [...comeca, ...contem].slice(0, 5);
  marcada = -1;
  // Só sobrou a que já está escrita: não há o que sugerir.
  listaDeCidades.replaceChildren(...(achadas.length === 1 && achadas[0].busca === alvo ? [] : achadas).map((c, i) => {
    const li = document.createElement("li");
    li.id = `cidade-${i}`;
    li.role = "option";
    li.ariaSelected = "false";
    li.textContent = c.nome;
    li.onclick = () => escolherCidade(c.nome);
    return li;
  }));
  mostrarCidades(listaDeCidades.childElementCount > 0);
}
function mostrarCidades(sim) {
  listaDeCidades.hidden = !sim;
  cidade.setAttribute("aria-expanded", String(sim));
  if (!sim) cidade.removeAttribute("aria-activedescendant");
}
function fecharCidades() { marcada = -1; mostrarCidades(false); }
function escolherCidade(nome) {
  cidade.value = nome;
  cidade.focus();
  cidade.dispatchEvent(new Event("input", { bubbles: true }));
  fecharCidades();
}
cidade.addEventListener("focus", carregarCidades);
cidade.addEventListener("input", () => { carregarCidades(); sugerirCidades(); });
cidade.addEventListener("keydown", (e) => {
  const itens = [...listaDeCidades.children];
  if (listaDeCidades.hidden || !itens.length) return;
  if (e.key === "Escape") { e.preventDefault(); return fecharCidades(); }
  if (e.key === "Enter" && marcada >= 0) { e.preventDefault(); return escolherCidade(itens[marcada].textContent); }
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
  e.preventDefault();
  marcada = e.key === "ArrowDown" ? (marcada + 1) % itens.length : marcada <= 0 ? itens.length - 1 : marcada - 1;
  itens.forEach((li, i) => (li.ariaSelected = String(i === marcada)));
  cidade.setAttribute("aria-activedescendant", itens[marcada].id);
});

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
  const busca = new URLSearchParams(location.search), codigo = codigoDoLink(busca.get("p") ?? busca.get("P"));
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
  profissao: $("#profissao").value, preferencia: $("#preferencia").value, nome: $("#nome").value, fone: $("#fone").value, aceito: $("#aceito").checked, site: form.elements["nao-preencha"].value,
});

/* ---------- as respostas ficam neste aparelho até o envio ---------- */
// Quem recarrega a página ou sai sem querer continua de onde parou. Vale por 24 horas, só neste navegador, e sai quando o
// pedido é enviado. A autorização de contato não fica guardada: a pessoa marca na hora de enviar.
const RASCUNHO = "cotador.rascunho:", CHAVE_DO_RASCUNHO = RASCUNHO + (postDoLink || "site"), UM_DIA = 24 * 60 * 60_000;
const TEXTOS = ["cnpj", "cidade", "profissao", "preferencia", "nome", "fone"], ESCOLHAS = ["tipo", "empresa"];
const escolha = (nome) => form.querySelector(`[name=${nome}]:checked:not([hidden])`)?.value ?? "";
function apagarRascunho() {
  try { localStorage.removeItem(CHAVE_DO_RASCUNHO); } catch { /* sem lugar para guardar: nada a apagar */ }
}
function guardar() {
  if (previa || !pronta || form.hidden) return;
  const r = { em: Date.now(), parte: partes[passo].dataset.parte, nascimentos: camposDeData().map((c) => c.value) };
  for (const c of TEXTOS) r[c] = document.getElementById(c).value;
  for (const c of ESCOLHAS) r[c] = escolha(c);
  if (![...TEXTOS, ...ESCOLHAS].some((c) => r[c]) && !r.nascimentos.some(Boolean)) return apagarRascunho();
  try { localStorage.setItem(CHAVE_DO_RASCUNHO, JSON.stringify(r)); } catch { /* sem lugar para guardar: o formulário segue igual */ }
}
function lerRascunho() {
  try {
    for (const chave of Object.keys(localStorage).filter((c) => c.startsWith(RASCUNHO))) {
      let em = 0;
      try { em = JSON.parse(localStorage.getItem(chave)).em; } catch { /* ilegível: sai */ }
      if (!(em > Date.now() - UM_DIA)) localStorage.removeItem(chave);
    }
    return JSON.parse(localStorage.getItem(CHAVE_DO_RASCUNHO));
  } catch {
    return null;
  }
}
// Devolve em qual parte continuar: a que estava aberta ou, antes dela, a primeira que não está certa.
function retomar() {
  const r = previa ? null : lerRascunho();
  if (!r) return 0;
  for (const c of ESCOLHAS) for (const op of form.querySelectorAll(`[name=${c}]:not([hidden])`)) if (op.value === r[c]) op.checked = true;
  for (const c of TEXTOS) if (typeof r[c] === "string") document.getElementById(c).value = r[c];
  (Array.isArray(r.nascimentos) ? r.nascimentos : []).slice(0, MAX_PESSOAS).forEach((d, i) => {
    if (i) incluirPessoa(false);
    const campo = camposDeData()[i];
    campo.value = String(d).slice(0, 10);
    mostrarIdade(campo);
  });
  const parou = Math.max(0, partes.findIndex((p) => p.dataset.parte === r.parte)), falta = partes.findIndex((_, i) => i < parou && conferirParte(i));
  $("#retomada").hidden = false;
  return falta >= 0 ? falta : parou;
}
$("#recomecar").onclick = () => {
  apagarRascunho();
  form.reset();
  $("#pessoas").replaceChildren();
  incluirPessoa(false);
  alcancado = 0;
  document.querySelectorAll("[data-erro]").forEach((c) => limparErro(c.dataset.erro));
  atualizar();
  if (!emPassos) $("#retomada").hidden = true;
  else if (fundo) history.go(-fundo);
  else irPara(0);
};
const FALHOU = "Não deu para enviar agora. Confira a internet e tente de novo.";
// Internet travada: depois de 15 segundos sem resposta, a pessoa pode tentar de novo. Se o pedido já tinha chegado, o
// servidor reconhece o repetido e não grava outro.
const SEGUNDOS_DE_ESPERA = 15, DEMOROU = `A internet está lenta, e não tivemos a confirmação. Toque em “${TEXTO_ENVIAR}” de novo: o pedido não vai em dobro.`;
async function mandar(pedido) {
  if (previa) return null;
  const parar = new AbortController(), relogio = setTimeout(() => parar.abort(), SEGUNDOS_DE_ESPERA * 1000);
  let r, corpo;
  try {
    r = await fetch("/cotacao/pedir", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pedido), signal: parar.signal });
    corpo = await r.json().catch(() => null);
    if (r.ok) return corpo?.conferir ? { conferir: corpo } : null;
  } catch {
    return { campo: "", erro: parar.signal.aborted ? DEMOROU : FALHOU };
  } finally {
    clearTimeout(relogio);
  }
  return { campo: corpo?.campo ?? "", erro: corpo?.erro ?? (r.status === 429 ? "Já recebemos vários pedidos deste endereço. Tente de novo em uma hora." : FALHOU) };
}

// Muitos pedidos ao mesmo tempo: o pedido já está guardado, e o cliente responde uma conta simples para ele entrar na frente.
// Termina com a resposta certa ou quando o servidor não pergunta mais.
function confirmarPedido(pergunta) {
  const caixa = $("#conferir"), campo = $("#conta"), botao = caixa.querySelector("button");
  const mostrar = (p) => { pergunta = p; $("#conta-pergunta").textContent = p.pergunta; campo.value = ""; };
  mostrar(pergunta);
  form.hidden = true;
  caixa.hidden = false;
  botao.disabled = false;
  campo.focus({ preventScroll: true });
  caixa.scrollIntoView({ block: "center" });
  return new Promise((pronto) => {
    caixa.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (botao.disabled) return;
      limparErro("conta");
      if (!campo.value.trim()) return mostrarErro({ campo: "conta", erro: "Escreva o resultado da conta." });
      botao.disabled = true;
      try {
        const r = await fetch("/cotacao/conferir", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ conferir: pergunta.conferir, resposta: campo.value }), signal: AbortSignal.timeout(SEGUNDOS_DE_ESPERA * 1000) });
        const corpo = await r.json().catch(() => null);
        if (r.ok) { caixa.hidden = true; return pronto(); }
        if (corpo?.conferir) mostrar(corpo);
        mostrarErro({ campo: "conta", erro: corpo?.erro ?? FALHOU });
      } catch {
        mostrarErro({ campo: "conta", erro: FALHOU });
      } finally {
        botao.disabled = false;
      }
    });
  });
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
  // No envio, confere todas: quem voltou pode ter mudado uma resposta de antes.
  for (const n of emPassos && passo < partes.length - 1 ? [passo] : partes.keys()) {
    const problema = conferirParte(n);
    if (problema) return mostrarErro(problema);
  }
  if (emPassos && passo < partes.length - 1) {
    contar(etapaDaParte(partes[passo]));
    return avancar();
  }
  enviar.disabled = true;
  enviar.textContent = "Enviando…";
  const pedido = dados(), problema = await mandar(pedido);
  enviar.disabled = false;
  enviar.textContent = TEXTO_ENVIAR;
  if (problema && !problema.conferir) return mostrarErro(problema);
  if (!previa) pedido.contar.forEach(anotarContada);
  apagarRascunho();
  vigia?.destroy();
  if (problema) await confirmarPedido(problema.conferir);
  $("#pronto-nome").textContent = `, ${pedido.nome.trim().split(/\s+/)[0]}`;
  $("#pronto-fone").textContent = fmtFone(normFone(pedido.fone));
  pintarBarras(true);
  form.hidden = true;
  enviar.hidden = true;
  if ($("#passo")) $("#passo").textContent = "Pronto";
  $("#pronto").hidden = false;
  mostrarPronto();
  // O pedido já foi: volta ao começo do histórico, para um toque em voltar sair da página, e não passar pelas perguntas.
  // O navegador põe a rolagem de volta onde ela estava no começo: a confirmação volta para o meio da tela.
  if (fundo) {
    addEventListener("popstate", () => requestAnimationFrame(mostrarPronto), { once: true });
    history.go(-fundo);
  }
  fecharPagina();
});
function mostrarPronto() {
  $("#pronto").focus({ preventScroll: true });
  $("#pronto").scrollIntoView({ block: "center" });
}

// Volta ao começo do histórico antes de recarregar, para o voltar do novo pedido não passar pelas perguntas deste.
$("#novo-pedido").onclick = () => {
  if (!fundo) return location.reload();
  addEventListener("popstate", () => location.reload(), { once: true });
  history.go(-fundo);
};
$("#mais-pessoa").onclick = () => { incluirPessoa(true); pintarBarras(); guardar(); };
for (const evento of ["input", "change"]) {
  form.addEventListener(evento, (e) => { limparErro(e.target.closest("#pessoas") ? "nascimentos" : e.target.name || e.target.id); atualizar(); guardar(); });
}
form.addEventListener("input", () => contar("comecou"));
document.addEventListener("visibilitychange", contarAbertura);
contarAbertura();
// Recarregada, a página começa limpa: o que vale são as respostas guardadas. Aberta agora, fica o que a pessoa respondeu
// enquanto o script não chegava.
if (performance.getEntriesByType("navigation")[0]?.type !== "navigate") form.reset();
ligarPessoa($("#pessoas .pessoa"));
camposDeData()[0].value = mascaraDeData(camposDeData()[0].value);
mostrarIdade(camposDeData()[0]);
travarFone($("#fone"));
const continuarEm = retomar(), retomou = !$("#retomada").hidden;
atualizar();
if (emPassos) {
  $("#voltar").onclick = () => (fundo ? history.back() : irPara(passo - 1));
  if (noHistorico && !Number.isInteger(history.state?.fundo)) {
    history.replaceState({ fundo: 0 }, "");
    while (fundo < continuarEm) history.pushState({ fundo: ++fundo }, "");
  }
  irPara(continuarEm, false);
  $("#retomada").hidden = !retomou;
}
pronta = true;
// Daqui em diante o formulário funciona: o botão passa a valer, e o aviso de demora sai.
enviar.disabled = false;
$("#demora").remove();

/* ---------- celular: com o pedido fora da tela, uma barra embaixo leva de volta a ele ---------- */
const barra = $("#barra-pedir");
if (barra && "IntersectionObserver" in window) {
  new IntersectionObserver(([e]) => {
    const mostrar = !e.isIntersecting && e.boundingClientRect.top < 0 && !form.hidden;
    barra.hidden = !mostrar;
    document.body.classList.toggle("com-barra", mostrar);
  }).observe($("#formulario"));
}
