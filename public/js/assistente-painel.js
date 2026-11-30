// Configurações > Assistente (só o administrador): como o assistente está indo e o que ele precisa aprender.
// Mostra os indicadores, as perguntas que ele não soube responder, as respostas marcadas como não úteis e a
// base de conhecimento. Resposta nova ou editada fica pendente até o administrador aprovar: só o que está
// aprovado entra nas respostas do assistente.
import { $, api, avisoCentral, esc, toast } from "./estado.js";
import { botaoIcone } from "./grade.js";
import { markdown } from "./assistente-texto.js";

const P = { dias: 30, dados: null, editando: null, lacunaId: null, avaliacaoId: null };
const SITUACAO = { pendente: "Aguardando aprovação", aprovado: "Aprovada", arquivado: "Arquivada" };
const TIPO_LACUNA = { sem_resposta: "Não soube responder", resposta_fraca: "Respondeu só com trecho do manual" };
const dataHora = (iso) => (iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "");
const resumo = (s, n = 140) => { const t = String(s ?? "").replace(/\*\*/g, "").replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n)}…` : t; };
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : "—");

export async function carregarPainelAssistente() {
  const caixa = $("#ia-conteudo");
  if (!caixa) return;
  try {
    P.dados = await api(`/api/assistente/painel?dias=${P.dias}`);
    desenhar();
  } catch (e) {
    caixa.innerHTML = `<p class="status">${esc(e.message)}</p>`;
  }
}

function desenhar() {
  const d = P.dados;
  const i = d.indicadores;
  const avaliadas = i.uteis + i.naoUteis;
  const acoes = i.acoes ?? {};
  const cards = [
    [i.perguntas, "Perguntas", `${i.usuarios} ${i.usuarios === 1 ? "usuário" : "usuários"}`],
    [pct(i.perguntas - i.semResposta, i.perguntas), "Respondidas", `${i.semResposta} sem boa resposta`],
    [pct(i.uteis, avaliadas), "Avaliadas como úteis", `${i.uteis} úteis · ${i.naoUteis} não úteis`],
    [acoes.concluida ?? 0, "Ações feitas", `${acoes.falhou ?? 0} recusadas · ${(acoes.cancelada ?? 0) + (acoes.expirada ?? 0)} canceladas`],
    [d.conhecimento.filter((k) => k.situacao === "aprovado").length, "Respostas aprovadas", `${d.conhecimento.filter((k) => k.situacao === "pendente").length} aguardando · ${d.respostasProntas} prontas do sistema`],
    [i.erros, "Erros", i.erros ? "veja o registro do servidor" : "nenhum no período"],
  ];
  $("#ia-indicadores").innerHTML = cards.map(([n, rotulo, detalhe]) => `<div class="grade-card ia-card"><b>${esc(n)}</b><span>${esc(rotulo)}</span><small>${esc(detalhe)}</small></div>`).join("");

  $("#ia-lacunas").innerHTML = d.lacunas.length
    ? d.lacunas.map((l) => `<tr><td><b>${esc(l.pergunta)}</b><small class="ia-sub">${esc(TIPO_LACUNA[l.tipo] ?? l.tipo)} · ${esc(l.usuario)}</small></td><td class="ia-num">${l.vezes}</td><td>${esc(dataHora(l.ultimaEm))}</td>
        <td class="ia-acoes"><button type="button" class="btn compacto primary" data-responder-lacuna="${esc(l.id)}">Responder</button>${botaoIcone("excluir", "Ignorar esta pergunta", { atributos: `data-ignorar="${esc(l.id)}"` })}</td></tr>`).join("")
    : `<tr><td colspan="4" class="status">Nenhuma pergunta sem resposta. 🎉</td></tr>`;

  $("#ia-avaliacoes").innerHTML = d.avaliacoes.length
    ? d.avaliacoes.map((a) => `<tr><td><b>${esc(a.pergunta || "—")}</b><small class="ia-sub">${esc(a.usuario)} · ${esc(dataHora(a.em))}</small></td><td>${esc(resumo(a.resposta))}</td><td>${a.comentario ? esc(a.comentario) : '<span class="note">—</span>'}</td>
        <td class="ia-acoes"><button type="button" class="btn compacto primary" data-responder-avaliacao="${esc(a.id)}">Responder</button>${botaoIcone("contato", "Marcar como resolvida", { atributos: `data-resolver="${esc(a.id)}"` })}</td></tr>`).join("")
    : `<tr><td colspan="4" class="status">Nenhuma resposta marcada como não útil.</td></tr>`;

  $("#ia-conhecimento").innerHTML = d.conhecimento.length
    ? d.conhecimento.map((k) => {
      const exemplos = k.perguntas.split("\n");
      const aprovar = k.situacao === "pendente" ? `<button type="button" class="btn compacto primary" data-aprovar="${esc(k.id)}">Aprovar</button>` : "";
      const arquivar = k.situacao === "arquivado"
        ? botaoIcone("desfazer", "Reabrir para revisão", { atributos: `data-reabrir="${esc(k.id)}"` })
        : botaoIcone("ver", "Arquivar (deixa de ser usada)", { atributos: `data-arquivar="${esc(k.id)}"` });
      return `<tr data-situacao="${esc(k.situacao)}"><td><b>${esc(exemplos[0])}</b>${exemplos.length > 1 ? `<small class="ia-sub">e mais ${exemplos.length - 1} ${exemplos.length === 2 ? "forma" : "formas"} de perguntar</small>` : ""}</td>
        <td>${esc(resumo(k.resposta))}</td>
        <td><span class="ia-chip ${esc(k.situacao)}">${esc(SITUACAO[k.situacao] ?? k.situacao)}</span>${k.aprovadoPorNome ? `<small class="ia-sub">por ${esc(k.aprovadoPorNome)}</small>` : ""}</td>
        <td class="ia-num">${k.usos}</td>
        <td class="ia-acoes">${aprovar}${botaoIcone("editar", "Editar", { atributos: `data-editar="${esc(k.id)}"` })}${arquivar}${botaoIcone("excluir", "Excluir", { atributos: `data-excluir="${esc(k.id)}"` })}</td></tr>`;
    }).join("")
    : `<tr><td colspan="5" class="status">Nenhuma resposta escrita ainda. Comece pelas perguntas sem resposta acima.</td></tr>`;
}

/* ---------- gaveta: escrever ou editar uma resposta ---------- */
function abrirGaveta({ editar = null, pergunta = "", lacunaId = null, avaliacaoId = null } = {}) {
  P.editando = editar;
  P.lacunaId = lacunaId;
  P.avaliacaoId = avaliacaoId;
  $("#ia-titulo").textContent = editar ? "Editar resposta" : "Nova resposta";
  $("#ia-perguntas").value = editar ? editar.perguntas : pergunta;
  $("#ia-resposta").value = editar ? editar.resposta : "";
  $("#ia-teste").value = "";
  $("#ia-teste-resultado").textContent = "";
  $("#ia-aviso-edicao").hidden = !(editar && editar.situacao === "aprovado");
  previa();
  $("#ia-gaveta").showModal();
  (pergunta ? $("#ia-resposta") : $("#ia-perguntas")).focus();
}

function previa() {
  const texto = $("#ia-resposta").value.trim();
  $("#ia-previa").innerHTML = texto ? markdown(texto) : '<p class="note">A prévia aparece aqui, como o usuário vai ver.</p>';
}

async function salvar(aprovar) {
  const corpo = { perguntas: $("#ia-perguntas").value, resposta: $("#ia-resposta").value, aprovar };
  try {
    if (P.editando) await api(`/api/assistente/conhecimento/${encodeURIComponent(P.editando.id)}`, { metodo: "PUT", json: corpo });
    else await api("/api/assistente/conhecimento", { metodo: "POST", json: { ...corpo, origem: P.lacunaId ? "pergunta sem resposta" : P.avaliacaoId ? "avaliação" : "administrador", lacunaId: P.lacunaId, avaliacaoId: P.avaliacaoId } });
    $("#ia-gaveta").close();
    avisoCentral(aprovar ? "Resposta aprovada: o assistente já usa" : "Resposta salva, aguardando aprovação");
    await carregarPainelAssistente();
  } catch (e) {
    toast(e.message, "erro");
  }
}

async function testar() {
  const texto = $("#ia-teste").value.trim();
  if (!texto) return;
  // Testa com o texto que está na gaveta (sem salvar): salva-se depois. Aqui o teste usa as perguntas digitadas.
  const exemplos = $("#ia-perguntas").value.split("\n").map((l) => l.trim()).filter(Boolean);
  if (!exemplos.length) { $("#ia-teste-resultado").textContent = "Escreva antes as perguntas de exemplo."; return; }
  try {
    const r = await api("/api/assistente/conhecimento-teste", { metodo: "POST", json: { texto, exemplos } });
    $("#ia-teste-resultado").textContent = r.achou ? "✓ Esta pergunta usaria esta resposta." : "✗ Esta pergunta não usaria esta resposta. Acrescente uma forma de perguntar parecida com ela.";
  } catch (e) {
    toast(e.message, "erro");
  }
}

async function acao(url, metodo, aviso) {
  try {
    await api(url, { metodo, json: metodo === "DELETE" ? undefined : {} });
    if (aviso) avisoCentral(aviso);
    await carregarPainelAssistente();
  } catch (e) {
    toast(e.message, "erro");
  }
}

export function iniciarPainelAssistente() {
  const painel = $('[data-cfg="assistente"]');
  if (!painel) return;
  $("#ia-dias").onchange = (e) => { P.dias = Number(e.target.value) || 30; carregarPainelAssistente(); };
  $("#ia-nova").onclick = () => abrirGaveta();
  $("#ia-resposta").oninput = previa;
  $("#ia-testar").onclick = testar;
  $("#ia-teste").onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); testar(); } };
  $("#ia-salvar").onclick = () => salvar(false);
  $("#ia-aprovar").onclick = () => salvar(true);
  document.querySelectorAll("#ia-gaveta [data-fechar]").forEach((b) => (b.onclick = () => $("#ia-gaveta").close()));
  $("#ia-form").onsubmit = (e) => e.preventDefault();
  painel.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b || !P.dados) return;
    const d = b.dataset;
    const k = (id) => P.dados.conhecimento.find((x) => x.id === id);
    if (d.responderLacuna) { const l = P.dados.lacunas.find((x) => x.id === d.responderLacuna); abrirGaveta({ pergunta: l?.pergunta ?? "", lacunaId: d.responderLacuna }); }
    else if (d.responderAvaliacao) { const a = P.dados.avaliacoes.find((x) => x.id === d.responderAvaliacao); abrirGaveta({ pergunta: a?.pergunta ?? "", avaliacaoId: d.responderAvaliacao }); }
    else if (d.ignorar) acao(`/api/assistente/lacunas/${encodeURIComponent(d.ignorar)}/ignorar`, "POST", "Pergunta ignorada");
    else if (d.resolver) acao(`/api/assistente/avaliacoes/${encodeURIComponent(d.resolver)}/resolver`, "POST", "Marcada como resolvida");
    else if (d.aprovar) acao(`/api/assistente/conhecimento/${encodeURIComponent(d.aprovar)}/aprovar`, "POST", "Resposta aprovada: o assistente já usa");
    else if (d.arquivar) acao(`/api/assistente/conhecimento/${encodeURIComponent(d.arquivar)}/arquivar`, "POST", "Resposta arquivada");
    else if (d.reabrir) acao(`/api/assistente/conhecimento/${encodeURIComponent(d.reabrir)}/reabrir`, "POST", "Resposta voltou para revisão");
    else if (d.editar) abrirGaveta({ editar: k(d.editar) });
    else if (d.excluir && confirm("Excluir esta resposta? O assistente deixa de usá-la.")) acao(`/api/assistente/conhecimento/${encodeURIComponent(d.excluir)}`, "DELETE", "Resposta excluída");
  });
}
