// Avaliações dos clientes, na tela Leads Site (só o administrador). O cliente recebe o link pelo WhatsApp de quem
// vendeu no dia em que o plano ativa; aqui o administrador decide o que aparece na página do site.
import { $, api, avisoCentral, eAdmin, esc, toast } from "./estado.js";
import { confirmar } from "./grade.js";

const ESTRELA = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="m12 2.8 2.8 5.8 6.3.9-4.6 4.4 1.1 6.3L12 17.2l-5.6 3 1.1-6.3-4.6-4.4 6.3-.9z"/></svg>';
const estrelas = (n) => `<span class="aval-estrelas" role="img" aria-label="Nota ${n} de 5">${[1, 2, 3, 4, 5].map((i) => `<i${i <= n ? ' class="cheia"' : ""}>${ESTRELA}</i>`).join("")}</span>`;
const SITUACAO = { nova: ["Aguardando você", "st-neg"], publicada: ["No site", "st-ok"], oculta: ["Oculta", "st-env"] };
const dia = (iso) => new Date(iso).toLocaleDateString("pt-BR");
let dados = null;

export async function carregarAvaliacoes({ automatico = false } = {}) {
  const caixa = $("#site-avaliacoes");
  caixa.hidden = !eAdmin();
  if (caixa.hidden) return;
  try {
    dados = await api("/api/site/avaliacoes", { automatico });
  } catch (e) {
    if (!automatico) toast(e.message, "erro");
    return;
  }
  desenhar();
}

function desenhar() {
  const { lista, ligado, enviadas } = dados;
  const novas = lista.filter((a) => a.situacao === "nova").length;
  const media = lista.length ? (lista.reduce((s, a) => s + a.nota, 0) / lista.length).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) : "";
  $("#aval-resumo").textContent = [novas ? `${novas} ${novas === 1 ? "nova" : "novas"}` : "", lista.length ? `média ${media}` : "", ligado ? "" : "envio desligado"].filter(Boolean).join(" · ");
  $("#aval-envio-texto").innerHTML = ligado
    ? `O cliente recebe o link para avaliar no dia em que o plano ativa, pelo WhatsApp de quem vendeu. ${enviadas ? `<b>${enviadas}</b> ${enviadas === 1 ? "link enviado" : "links enviados"} até agora.` : ""}`
    : "Envio desligado: os clientes não recebem o link de avaliação.";
  $("#aval-desligar").hidden = !ligado;
  $("#aval-ligar").hidden = ligado;
  const box = $("#aval-lista");
  if (!lista.length) {
    box.innerHTML = `<div class="status">Nenhuma avaliação respondida ainda. Elas aparecem aqui assim que o cliente responder.</div>`;
    return;
  }
  box.innerHTML = `<ul class="aval-itens">${lista.map((a) => {
    const [rotulo, classe] = SITUACAO[a.situacao] ?? SITUACAO.nova;
    const botoes = !a.autoriza ? `<span class="note">O cliente não autorizou mostrar no site.</span>`
      : a.situacao === "publicada" ? `<button type="button" class="btn" data-ocultar>Tirar do site</button>`
      : `${a.situacao === "nova" ? `<button type="button" class="btn" data-ocultar>Não publicar</button>` : ""}<button type="button" class="btn primary" data-publicar>Publicar no site</button>`;
    return `<li data-id="${esc(a.id)}"><div class="aval-cabeca">${estrelas(a.nota)}<span class="pill ${classe}">${rotulo}</span></div>
      ${a.texto ? `<p class="aval-texto">${esc(a.texto)}</p>` : `<p class="note">Sem comentário, só a nota.</p>`}
      <p class="note">${esc(a.quem)} · ${esc(a.plano || "Plano")} · vendido por ${esc(a.vendedor || "—")} · ${esc(dia(a.respondidoEm))}</p>
      <div class="aval-acoes">${botoes}</div></li>`;
  }).join("")}</ul>`;
  box.querySelectorAll("[data-publicar]").forEach((b) => (b.onclick = () => mudar(b, "publicada")));
  box.querySelectorAll("[data-ocultar]").forEach((b) => (b.onclick = () => mudar(b, "oculta")));
}

async function mudar(botao, situacao) {
  const id = botao.closest("[data-id]").dataset.id;
  botao.disabled = true;
  try {
    await api(`/api/site/avaliacoes/${encodeURIComponent(id)}`, { metodo: "PUT", json: { situacao } });
    dados.lista.find((a) => a.id === id).situacao = situacao;
    desenhar();
    avisoCentral(situacao === "publicada" ? "Avaliação publicada no site" : "Avaliação fora do site");
  } catch (e) {
    toast(e.message, "erro");
    botao.disabled = false;
  }
}

async function ligarEnvio(ligado) {
  if (!ligado && !(await confirmar({ titulo: "Desligar o envio?", texto: "Os clientes param de receber o link de avaliação. As avaliações já recebidas continuam aqui e no site.", botao: "Desligar" }))) return;
  try {
    await api("/api/site/avaliacoes/config", { metodo: "PUT", json: { ligado } });
    dados.ligado = ligado;
    desenhar();
    avisoCentral(ligado ? "Envio ligado" : "Envio desligado");
  } catch (e) {
    toast(e.message, "erro");
  }
}

export function iniciarAvaliacoes() {
  $("#aval-ligar").onclick = () => ligarEnvio(true);
  $("#aval-desligar").onclick = () => ligarEnvio(false);
}
