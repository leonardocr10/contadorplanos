// Configurações > Lixeira: as cotações, os aceites, os contratos e os leads do Instagram que o login excluiu. Cada um volta com um clique por
// 30 dias; depois sai de vez, com os documentos.
import { $, api, avisoCentral, esc, toast } from "./estado.js";
import { botaoIcone, confirmar, desenharPaginacao, paginar } from "./grade.js";
import { DIAS_DA_LIXEIRA } from "./lixeira-dias.js";
import { normalizar } from "./filtro-select.js";
import { carregarHistorico } from "./historico.js";
import { carregarContratos } from "./contratos.js";
import { carregarAceites } from "./aceites.js";
import { carregarFinanceiro } from "./financeiro.js";
import { carregarPosts } from "./posts.js";

const TIPOS = { cotacao: ["Cotação", "st-neg"], aceite: ["Aceite", "st-ok"], contrato: ["Contrato", "st-env"], lead: ["Lead", "st-neg"] };
const ONDE = { cotacao: "no Histórico", aceite: "em Aceites", contrato: "em Contratos Vendidos", lead: "em Leads Instagram" };
let itens = null, pagina = 1;

export async function carregarLixeira() {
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
    await Promise.all([carregarLixeira(), carregarHistorico(), carregarContratos(), carregarAceites().catch(() => {}), carregarFinanceiro(), carregarPosts()]);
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

export function iniciarLixeira() {
  $("#lix-dias").textContent = DIAS_DA_LIXEIRA;
  $("#lix-busca").oninput = () => { pagina = 1; render(); };
  $("#lix-tipo").onchange = () => { pagina = 1; render(); };
}
