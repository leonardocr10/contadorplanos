// Comissões > Importar relatório: lê o relatório de pagamentos da corretora (Excel ou PDF), mostra a conferência e marca como
// pagas as comissões escolhidas. O arquivo é lido no navegador; para o servidor vão só os pagamentos confirmados.
import { brl } from "./calculo.js";
import { $, api, avisoCentral, esc, toast } from "./estado.js";
import { desenharCards, desenharPaginacao, paginar } from "./grade.js";
import { carregarPdfJs, PDFJS } from "./contratos.js";
import { ErroPlanilha, linhasDaPlanilha } from "./ler-planilha.js";
import { cruzar, ErroRelatorio, lerPagamentos, linhasDoTextoDoPdf, pagamentosParaGravar, situacaoDoPagamento } from "./relatorio-comissao.js";

const POR_PAGINA = 25;
let fonte = null, relatorio = null, filtro = "todos", pagina = 1;

export const importandoRelatorio = () => !!relatorio;

// Cada situação entra num dos cards, nesta ordem na lista.
const CARD = { pronto: "prontos", conferir: "conferir", escolher: "conferir", "sem-parcela": "conferir", estorno: "conferir", "sem-regra": "regra", "nao-achado": "nao", "ja-pago": "pagos" };
const ORDEM = ["prontos", "conferir", "regra", "nao", "pagos"];
const COR = { prontos: "st-ok", conferir: "st-env", regra: "off", nao: "off", pagos: "st-env" };
const fmtDia = (iso) => (iso ? iso.split("-").reverse().join("/") : "—");
const rotuloDaChave = (k) => (k === "ang" ? "Angariação" : k ? `${Number(k.slice(1)) + 1}ª` : "—");

async function linhasDoPdf(arquivo) {
  const lib = await carregarPdfJs();
  const tarefa = lib.getDocument({ data: new Uint8Array(arquivo), isEvalSupported: false, cMapUrl: PDFJS + "cmaps/", cMapPacked: true, standardFontDataUrl: PDFJS + "standard_fonts/", wasmUrl: PDFJS + "wasm/" });
  try {
    const doc = await tarefa.promise, paginas = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const p = await doc.getPage(n), vp = p.getViewport({ scale: 1 });
      // Posição já girada, para o PDF deitado: y cresce para cima, como nas linhas.
      paginas.push((await p.getTextContent()).items.filter((i) => i.str).map((i) => {
        const [x, y] = vp.convertToViewportPoint(i.transform[4], i.transform[5]);
        return { str: i.str, x, y: -y, w: i.width, h: i.height || Math.hypot(i.transform[2], i.transform[3]) };
      }));
    }
    if (!paginas.some((p) => p.some((i) => i.str.trim()))) throw new ErroRelatorio("Este PDF é uma imagem (foto ou digitalização), sem texto para ler. Peça à corretora o relatório em Excel ou o PDF original.");
    return linhasDoTextoDoPdf(paginas);
  } catch (e) {
    if (e instanceof ErroRelatorio) throw e;
    throw new ErroRelatorio(e?.name === "PasswordException" ? "Este PDF tem senha. Salve uma cópia sem senha e importe de novo." : "Não consegui ler este PDF.");
  } finally { tarefa.destroy(); }
}

async function lerArquivo(f) {
  if (/\.(png|jpe?g|webp|heic|gif|bmp)$/i.test(f.name) || f.type.startsWith("image/")) throw new ErroRelatorio("Imagem não pode ser lida. Use o relatório em Excel ou PDF.");
  if (f.size > 20 * 1024 * 1024) throw new ErroRelatorio("O arquivo é grande demais: o limite é 20 MB.");
  const dados = await f.arrayBuffer();
  return lerPagamentos(/\.pdf$/i.test(f.name) || f.type === "application/pdf" ? await linhasDoPdf(dados) : await linhasDaPlanilha(dados, f.name));
}

// Pagamentos do relatório com o contrato e a situação de agora (muda quando um contrato é escolhido ou algo é pago).
function linhasAtuais() {
  const contratos = new Map(fonte.contratos().map((c) => [c.id, c])), regras = fonte.regras();
  return relatorio.pagamentos.map((g) => {
    const contrato = contratos.get(g.contratoId) ?? null, regra = contrato?.regraId ? regras.get(contrato.regraId) ?? null : null;
    const s = situacaoDoPagamento(g, contrato, regra), pode = s.tipo === "pronto" || s.tipo === "conferir";
    return { g, contrato, regra, s, pode, card: CARD[s.tipo], marcado: pode && (g.marcado ?? s.tipo === "pronto") };
  });
}

const COLUNAS = [{ rotulo: "Cliente no relatório" }, { rotulo: "Contrato" }, { rotulo: "Parcela" }, { rotulo: "Pago em" }, { rotulo: "Valor pago", dir: true }, { rotulo: "Previsto", dir: true }, { rotulo: "Situação" }];

function opcoesDeContrato(g) {
  const todos = [...fonte.contratos()].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")), sugeridos = todos.filter((c) => g.candidatos.includes(c.id));
  const opcao = (c) => `<option value="${esc(c.id)}"${c.id === g.contratoId ? " selected" : ""}>${esc(`${c.nome} · ${c.plano} · ${fmtDia(c.ativacao)}`)}</option>`;
  const outros = todos.filter((c) => !g.candidatos.includes(c.id));
  return `<option value="">Escolher contrato</option>${sugeridos.length ? `<optgroup label="Nome igual ou parecido">${sugeridos.map(opcao).join("")}</optgroup>` : ""}${outros.length ? `<optgroup label="Outros contratos">${outros.map(opcao).join("")}</optgroup>` : ""}`;
}

function linha({ g, contrato, regra, s, pode, card, marcado }) {
  const nome = g.pessoas[0], mais = g.pessoas.length - 1;
  const escolhe = g.escolhido || ["conferir", "escolher", "nao-achado"].includes(s.tipo);
  const doContrato = contrato ? `<div class="grade-plano" title="${esc(contrato.nome)}">${esc(contrato.nome)}</div><div class="note fin-obs-linha">${esc(regra?.corretora ?? "Sem regra")} · ${esc(contrato.plano)}</div>` : "—";
  return `<tr class="grade-linha" data-pag="${esc(g.id)}">
    <td><label class="imp-cliente"><input type="checkbox" data-marcar${marcado ? " checked" : ""}${pode ? "" : " disabled"} aria-label="Marcar como pago: ${esc(nome)}"><span><b class="grade-nome" title="${esc(g.pessoas.join(", "))}">${esc(nome)}</b>${mais ? `<span class="note" title="${esc(g.pessoas.join(", "))}">+ ${mais} ${mais === 1 ? "pessoa" : "pessoas"} da família</span>` : ""}</span></label></td>
    <td class="imp-contrato">${escolhe ? `<select data-contrato-pag data-busca="Buscar contrato…" data-contagem="contrato|contratos" aria-label="Contrato de ${esc(nome)}">${opcoesDeContrato(g)}</select>` : doContrato}</td>
    <td>${rotuloDaChave(s.chave)}</td>
    <td class="grade-data">${esc(fmtDia(g.data))}</td>
    <td class="dir"><b>R$ ${brl(g.valor)}</b></td>
    <td class="dir">${s.previsto == null ? "—" : `R$ ${brl(s.previsto)}`}</td>
    <td><span class="pill ${s.difere ? "st-env" : COR[card]} imp-situacao">${esc(s.texto)}</span></td>
  </tr>`;
}

export function renderImportacao() {
  $("#com-tela-importar").hidden = !relatorio;
  if (!relatorio) return;
  const linhas = linhasAtuais(), soma = (l) => l.reduce((a, x) => a + x.g.valor, 0), doCard = (k) => linhas.filter((x) => x.card === k);
  $("#imp-titulo").textContent = relatorio.nome;
  $("#imp-resumo").textContent = `${linhas.length} ${linhas.length === 1 ? "pagamento" : "pagamentos"} no relatório · total R$ ${brl(soma(linhas))}`;
  desenharCards($("#imp-cards"), [
    { chave: "prontos", rotulo: "Encontrados", qtd: doCard("prontos").length, explicacao: "Contrato e parcela encontrados: já vêm marcados" },
    { chave: "conferir", rotulo: "Para conferir", qtd: doCard("conferir").length, explicacao: "Nome parecido, parcela fora da regra ou estorno: você decide" },
    { chave: "regra", rotulo: "Contratos sem regra", qtd: doCard("regra").length },
    { chave: "nao", rotulo: "Não encontrados", qtd: doCard("nao").length, explicacao: "Nenhum contrato com o nome: escolha o contrato na linha" },
    { chave: "pagos", rotulo: "Já estavam pagos", qtd: doCard("pagos").length },
  ], filtro, (k) => { filtro = k; pagina = 1; renderImportacao(); });
  const lista = linhas.filter((x) => filtro === "todos" || x.card === filtro).sort((a, b) => ORDEM.indexOf(a.card) - ORDEM.indexOf(b.card) || a.g.pessoas[0].localeCompare(b.g.pessoas[0], "pt-BR"));
  const pag = paginar(lista, pagina, POR_PAGINA), box = $("#imp-lista");
  pagina = pag.pagina;
  box.innerHTML = pag.quantos
    ? `<div class="grade-rolagem"><table class="grade-tabela imp-tabela"><thead><tr>${COLUNAS.map((c) => `<th${c.dir ? ' class="dir"' : ""}>${c.rotulo}</th>`).join("")}</tr></thead><tbody>${pag.itens.map(linha).join("")}</tbody></table></div>`
    : `<div class="status">Nenhum pagamento nesta situação.</div>`;
  desenharPaginacao($("#imp-paginacao"), pag, ["pagamento", "pagamentos"], (p) => { pagina = p; renderImportacao(); box.scrollIntoView({ block: "nearest" }); });
  const marcados = linhas.filter((x) => x.marcado), botao = $("#imp-gravar");
  botao.disabled = !marcados.length;
  botao.textContent = marcados.length ? `Marcar ${marcados.length} como ${marcados.length === 1 ? "pago" : "pagos"} · R$ ${brl(soma(marcados))}` : "Marcar como pagos";
  const doElemento = (el) => relatorio.pagamentos.find((g) => g.id === el.closest("[data-pag]").dataset.pag);
  box.querySelectorAll("[data-marcar]").forEach((el) => (el.onchange = () => { doElemento(el).marcado = el.checked; renderImportacao(); }));
  box.querySelectorAll("[data-contrato-pag]").forEach((el) => (el.onchange = () => {
    // A mesma família pode ter outra parcela no relatório: o contrato escolhido vale para as linhas com as mesmas pessoas.
    const g = doElemento(el), pessoas = g.pessoas.join("|");
    for (const x of relatorio.pagamentos) if (x === g || (!x.certeza && x.pessoas.join("|") === pessoas)) Object.assign(x, { contratoId: el.value, escolhido: !!el.value, marcado: undefined });
    renderImportacao();
  }));
}

const fechar = () => { relatorio = null; fonte.aoMudar(); };

async function gravar() {
  const marcados = linhasAtuais().filter((x) => x.marcado), botao = $("#imp-gravar");
  if (!marcados.length) return;
  const hoje = new Date().toLocaleDateString("sv-SE");
  const pagamentos = pagamentosParaGravar(marcados.map(({ g, contrato, s }) => ({ contrato, chave: s.chave, valor: g.valor, base: g.base || contrato.valor, data: g.data || hoje })));
  botao.disabled = true;
  try {
    const { marcados: n } = await api("/api/financeiro/pagamentos", { metodo: "POST", json: pagamentos });
    await fonte.recarregar();
    avisoCentral(n === 1 ? "1 comissão marcada como paga" : `${n} comissões marcadas como pagas`);
  } catch (e) { toast(`Não deu para marcar: ${e.message}`, "erro"); }
  renderImportacao();
}

// fonte: { contratos(), regras(), recarregar(), aoMudar() }, da tela Comissões.
export function iniciarImportacao(f) {
  fonte = f;
  const arquivo = $("#imp-arquivo"), botao = $("#com-importar");
  botao.onclick = () => arquivo.click();
  arquivo.onchange = async () => {
    const escolhido = arquivo.files[0];
    arquivo.value = "";
    if (!escolhido) return;
    const rotulo = botao.textContent;
    botao.disabled = true;
    botao.textContent = "Lendo…";
    // Uma pausa para o "Lendo…" aparecer antes da leitura, que numa planilha grande leva alguns segundos.
    await new Promise((r) => setTimeout(r, 50));
    try {
      const pagamentos = cruzar(await lerArquivo(escolhido), fonte.contratos());
      relatorio = { nome: escolhido.name, pagamentos };
      filtro = "todos";
      pagina = 1;
      fonte.aoMudar();
      $("#v-comissoes").scrollIntoView({ block: "start" });
    } catch (e) {
      if (!(e instanceof ErroRelatorio) && !(e instanceof ErroPlanilha)) console.error(e);
      toast(e instanceof ErroRelatorio || e instanceof ErroPlanilha ? e.message : "Não consegui ler este relatório.", "erro");
    } finally { botao.disabled = false; botao.textContent = rotulo; }
  };
  $("#imp-voltar").onclick = fechar;
  $("#imp-gravar").onclick = gravar;
}
