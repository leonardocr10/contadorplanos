// Configurações > Lixeira: as cotações, os aceites, os contratos e os leads que o login excluiu, e os de Leads Site, que são da
// equipe. Cada um volta com um clique por 30 dias; depois sai de vez, com os documentos. O administrador também apaga aqui os
// leads de um cliente que pediu para sair (LGPD).
import { $, api, avisoCentral, eAdmin, esc, toast } from "./estado.js";
import { travarFone } from "./fone.js";
import { botaoIcone, confirmar, desenharPaginacao, paginar } from "./grade.js";
import { DIAS_DA_LIXEIRA } from "./lixeira-dias.js";
import { normalizar } from "./filtro-select.js";
import { carregarHistorico } from "./historico.js";
import { carregarContratos } from "./contratos.js";
import { carregarAceites } from "./aceites.js";
import { carregarFinanceiro } from "./financeiro.js";
import { carregarPosts } from "./posts.js";
import { carregarSite } from "./site.js";

const TIPOS = { cotacao: ["Cotação", "st-neg"], aceite: ["Aceite", "st-ok"], contrato: ["Contrato", "st-env"], lead: ["Lead", "st-neg"], pedido: ["Lead do site", "st-neg"] };
const ONDE = { cotacao: "no Histórico", aceite: "em Aceites", contrato: "em Contratos Vendidos", lead: "em Leads Instagram", pedido: "em Leads Site" };
let itens = null, pagina = 1;

export async function carregarLixeira() {
  $("#lix-lgpd").hidden = !eAdmin();
  try {
    itens = await api("/api/lixeira");
  } catch (e) {
    return toast(e.message, "erro");
  }
  render();
}

const faltam = (iso) => {
  const dias = Math.max(0, Math.ceil((new Date(iso) - Date.now()) / 86_400_000));
  return dias <= 1 ? "sai hoje ou amanhã" : `sai em ${dias} dias`;
};
const linha = (l) => `<tr data-id="${esc(l.id)}">
    <td><span class="pill ${TIPOS[l.tipo][1]}">${TIPOS[l.tipo][0]}</span></td>
    <td><b>${esc(l.titulo)}</b><br><span class="note">${esc(l.detalhe)}${l.arquivos ? ` · ${l.arquivos} ${l.arquivos === 1 ? "documento" : "documentos"}` : ""}</span></td>
    <td data-rotulo="Excluído em">${esc(new Date(l.em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }))}<br><span class="note">${l.autor ? `por ${esc(l.autor)} · ` : ""}${faltam(l.apagaEm)}</span></td>
    <td><div class="lix-acoes">${l.podeMexer ? `<button type="button" class="btn" data-restaurar>Restaurar</button>${botaoIcone("excluir", "Apagar de vez", { atributos: "data-apagar" })}` : ""}</div></td></tr>`;

function render() {
  if (!itens) return;
  const tipo = $("#lix-tipo").value, q = normalizar($("#lix-busca").value);
  const visiveis = itens.filter((l) => (tipo === "todos" || l.tipo === tipo) && (!q || normalizar(`${l.titulo} ${l.detalhe}`).includes(q)));
  const pag = paginar(visiveis, pagina, 10);
  pagina = pag.pagina;
  $("#lix-lista").innerHTML = pag.itens.map(linha).join("")
    || `<tr><td colspan="4"><div class="status">${itens.length ? "Nada encontrado com esses filtros." : "A Lixeira está vazia."}</div></td></tr>`;
  desenharPaginacao($("#lix-paginacao"), pag, ["item", "itens"], (p) => { pagina = p; render(); }, { compacta: true });
  const cada = (seletor, fazer) => $("#lix-lista").querySelectorAll(seletor).forEach((b) => (b.onclick = () => fazer(itens.find((l) => l.id === b.closest("tr").dataset.id), b)));
  cada("[data-restaurar]", restaurar);
  cada("[data-apagar]", apagar);
}

async function restaurar(l, botao) {
  botao.disabled = true;
  try {
    const { juntou } = await api(`/api/lixeira/${encodeURIComponent(l.id)}/restaurar`, { metodo: "POST" });
    // O cliente já tinha pedido de novo: o que voltou entrou no lead que está na lista.
    avisoCentral(juntou ? "Lead de volta, junto com o pedido mais novo deste WhatsApp" : `${TIPOS[l.tipo][0]} de volta ${ONDE[l.tipo]}`);
    await Promise.all([carregarLixeira(), carregarHistorico(), carregarContratos(), carregarAceites().catch(() => {}), carregarFinanceiro(), carregarPosts(), carregarSite()]);
  } catch (e) {
    botao.disabled = false;
    toast(e.message, "erro");
  }
}

async function apagar(l) {
  if (!(await confirmar({
    titulo: "Apagar de vez?", botao: "Apagar de vez", perigo: true,
    texto: `${TIPOS[l.tipo][0]} de <b>${esc(l.titulo)}</b>${l.arquivos ? ` e ${l.arquivos === 1 ? "o documento salvo" : `os ${l.arquivos} documentos salvos`}` : ""}. Não dá para desfazer.`,
  }))) return;
  try {
    await api(`/api/lixeira/${encodeURIComponent(l.id)}`, { metodo: "DELETE" });
    await carregarLixeira();
    avisoCentral("Apagado de vez");
  } catch (e) {
    toast(e.message, "erro");
  }
}

/* ---------- o cliente pediu para apagar os dados (só o administrador) ---------- */
const leads = (n) => `${n} ${n === 1 ? "lead" : "leads"}`;
async function procurarDoCliente(e) {
  e.preventDefault();
  const campo = $("#lix-fone"), caixa = $("#lix-achou"), fone = campo.value;
  caixa.innerHTML = "";
  try {
    const r = await api("/api/leads/do-telefone", { metodo: "POST", json: { fone } }), total = r.leads + r.naLixeira;
    if (!total) { caixa.innerHTML = '<p class="note">Nenhum lead com este WhatsApp.</p>'; return; }
    caixa.innerHTML = `<p>Com este WhatsApp: <b>${leads(r.leads)}</b> nas listas e <b>${r.naLixeira}</b> na Lixeira.</p><button type="button" class="btn danger">Apagar de vez</button>`;
    caixa.querySelector("button").onclick = async () => {
      if (!(await confirmar({ titulo: "Apagar os dados deste cliente?", texto: `${total === 1 ? "O lead sai" : `Os ${total} leads saem`} do sistema sem passar pela Lixeira, e não ${total === 1 ? "volta" : "voltam"}. Os números dos links continuam iguais.`, botao: "Apagar de vez", perigo: true }))) return;
      try {
        await api("/api/leads/apagar-do-telefone", { metodo: "POST", json: { fone } });
        campo.value = "";
        caixa.innerHTML = "";
        avisoCentral("Dados do cliente apagados dos leads");
        await Promise.all([carregarLixeira(), carregarPosts(), carregarSite()]);
      } catch (falha) {
        toast(falha.message, "erro");
      }
    };
  } catch (falha) {
    toast(falha.message, "erro");
  }
}

export function iniciarLixeira() {
  travarFone($("#lix-fone"));
  $("#lix-lgpd").onsubmit = procurarDoCliente;
  $("#lix-dias").textContent = DIAS_DA_LIXEIRA;
  $("#lix-busca").oninput = () => { pagina = 1; render(); };
  $("#lix-tipo").onchange = () => { pagina = 1; render(); };
}
