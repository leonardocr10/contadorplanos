// Tela "Contratos vendidos": cadastro dos planos vendidos e o aviso de contato no dia da ativação.
import { brl, fmtFone, normFone, parseBRL, problemaNoFone } from "./calculo.js";
import { $, S, api, avisoCentral, confirmar, dadosMudaram, esc, pode, show, toast } from "./estado.js";
import { linkConversaDireta, mensagemAtivacao, preencherMensagemPronta } from "./mensagem.js";
import { ampliarImagemDaMensagem, baixarImagemDaMensagem, copiarImagemDaMensagem, imagemDaMensagem, mensagensProntasDoPlano } from "./mensagens-prontas.js";
import { ligarVisualizacao } from "./visor-documento.js";
import { carregarFinanceiro } from "./financeiro.js";
import { normalizar } from "./filtro-select.js";
import { aniversarioDoContrato, textoDosAnos } from "./aniversario.js";
import { travarFone } from "./fone.js";
import { abrirJanelaDaGrade, janelaDaGrade, botaoIcone, cabecalho, desenharCards, desenharPaginacao, desenharSeletorDeMes, lerPorPagina, mesDeHoje, ordenarPor, paginar, proximaOrdem } from "./grade.js";

let contratos = [], carregados = false, erro = null, filtro = "todos", mes = mesDeHoje();
// Mensagem do WhatsApp aberta para edição: { id do contrato, texto }.
let mensagem = null;
// Contrato com a lista de documentos aberta.
let docsAbertos = null;
// O aviso aparece uma vez por dia, e de novo só quando surge outro contrato para contatar.
let avisados = -1, diaDoAviso = "";

// Data de hoje no relógio do computador, no formato da data de ativação (aaaa-mm-dd).
const hoje = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const fmtDia = (iso) => (iso ? iso.split("-").reverse().join("/") : "");

// pendente: ativou hoje ou antes e o contato ainda não foi feito.
export function situacao(c, dia = hoje()) {
  if (c.contatoEm) return { chave: "feito", rotulo: "CONTATO FEITO", classe: "st-ok" };
  if (c.ativacao === dia) return { chave: "pendente", rotulo: "ENTRAR EM CONTATO HOJE", classe: "st-off" };
  if (c.ativacao < dia) return { chave: "pendente", rotulo: "CONTATO ATRASADO", classe: "st-off" };
  return { chave: "aguardando", rotulo: `ATIVA EM ${fmtDia(c.ativacao)}`, classe: "st-env" };
}
const FILTROS = { todos: "Todos os contratos", pendente: "Entrar em contato", aguardando: "Aguardando ativação", feito: "Contato feito" };
// Contratos que fazem aniversário nos próximos 30 dias: são de outros meses e anos, então valem em qualquer mês escolhido.
const comAniversario = (dia) => contratos.filter((c) => aniversarioDoContrato(c.ativacao, dia));
const passaNoFiltro = (c, dia) => (filtro === "aniversario" ? !!aniversarioDoContrato(c.ativacao, dia) : (filtro === "todos" || situacao(c, dia).chave === filtro) && (mes === "todos" || c.ativacao.startsWith(mes)));
const ORDEM = { pendente: 0, aguardando: 1, feito: 2 };
const ordenar = (lista, dia) => [...lista].sort((a, b) => {
  const sa = situacao(a, dia).chave, sb = situacao(b, dia).chave;
  if (sa !== sb) return ORDEM[sa] - ORDEM[sb];
  return sa === "feito" ? b.ativacao.localeCompare(a.ativacao) : a.ativacao.localeCompare(b.ativacao);
});
const pendentes = (dia = hoje()) => contratos.filter((c) => situacao(c, dia).chave === "pendente");

export async function carregarContratos() {
  if (!pode("contratos")) return;
  try {
    contratos = await api("/api/contratos");
    carregados = true;
    erro = null;
  } catch (e) {
    erro = e.message;
  }
  dadosMudaram();
  renderContratos();
}

// Selo da aba, faixa de alerta no topo e o aviso na tela no dia da ativação.
function avisar() {
  const dia = hoje(), lista = pendentes(dia), n = lista.length;
  const selo = $("#ctr-selo");
  selo.textContent = n;
  selo.hidden = !n;
  const alerta = $("#ctr-alerta");
  alerta.hidden = !n;
  if (n) {
    const nomes = lista.slice(0, 3).map((c) => c.nome.split(/\s+/)[0]).join(", ") + (n > 3 ? ` e mais ${n - 3}` : "");
    alerta.innerHTML = `<b>Plano ativado: entre em contato ${n === 1 ? "com o cliente" : `com ${n} clientes`}</b><span>${esc(nomes)} · Ver contratos</span>`;
  }
  if (!carregados) return;
  if (dia !== diaDoAviso) { diaDoAviso = dia; avisados = -1; }
  // No Início, o grupo "Plano ativado, falar com o cliente" já mostra os mesmos clientes (a faixa também some lá, no CSS).
  if (n > avisados && n > 0 && $("#v-inicio").hidden) {
    avisoCentral(n === 1 ? `Entre em contato com ${lista[0].nome}: o plano já foi ativado` : `Entre em contato com ${n} clientes: os planos já foram ativados`, "aviso");
  }
  avisados = n;
}

/* ---------- grade: situação (pelos cards), mês (no topo), ordenação e páginas ---------- */
const CHAVE_POR_PAGINA = "cotador.contratos.porPagina";
// Contrato recém-cadastrado: aparece no topo da primeira página, destacado, até a próxima troca de filtro ou ordem.
let destaque = null;
let pagina = 1, ordem = { campo: "situacao", dir: "asc" }, excluindo = null;
let porPagina = lerPorPagina(CHAVE_POR_PAGINA);

const COLUNAS = [
  { campo: "nome", rotulo: "Cliente", valor: (c) => normalizar(c.nome) },
  { campo: "fone", rotulo: "Telefone", valor: (c) => c.fone },
  { campo: "email", rotulo: "E-mail", valor: (c) => (c.email || "").toLowerCase() || "￿" },
  { campo: "plano", rotulo: "Plano", valor: (c) => normalizar(c.plano) },
  { campo: "valor", rotulo: "Valor", valor: (c) => c.valor, dir: true, desc: true },
  { campo: "ativacao", rotulo: "Ativação", valor: (c) => c.ativacao, desc: true },
];
// A situação não tem mais coluna (os cards e o filtro mostram), mas continua sendo a ordem padrão da grade.
const ORDENAVEIS = [...COLUNAS, { campo: "situacao", valor: (c) => ORDEM[situacao(c).chave] }];

function linhaDoContrato(c, dia, edita) {
  const st = situacao(c, dia), aniversario = aniversarioDoContrato(c.ativacao, dia);
  const contato = c.contatoEm ? `Contato feito em ${new Date(c.contatoEm).toLocaleDateString("pt-BR")}` : "";
  const acoes = [
    edita ? botaoIcone("whatsapp", "Mensagem no WhatsApp", { atributos: `data-mensagem aria-expanded="${mensagem?.id === c.id}"`, classe: st.chave === "pendente" ? "primario" : "" }) : "",
    edita && st.chave !== "aguardando" ? (c.contatoEm
      ? botaoIcone("desfazer", "Desfazer o contato feito", { atributos: `data-contato="0"`, classe: "feito" })
      : botaoIcone("contato", "Marcar contato feito", { atributos: `data-contato="1"` })) : "",
    botaoIcone("documentos", c.arquivos.length ? `Documentos do cliente (${c.arquivos.length})` : "Documentos do cliente", { atributos: `data-documentos aria-expanded="${docsAbertos === c.id}"`, numero: c.arquivos.length }),
    edita ? botaoIcone("editar", "Editar contrato", { atributos: `data-editar aria-expanded="${edicao?.id === c.id}"` }) : "",
    edita ? botaoIcone("excluir", "Excluir contrato", { atributos: `data-excluir aria-expanded="${excluindo === c.id}"`, classe: "perigo" }) : "",
  ].join("");
  const paineis = [
    edita && edicao?.id === c.id ? formularioDeEdicao(c) : "",
    docsAbertos === c.id ? painelDeDocumentos(c, edita) : "",
    edita && mensagem?.id === c.id ? `<div class="ctr-msg" data-painel-msg>
        ${escolhaDaMensagem(c)}<label class="label" for="ctr-msg-texto">Mensagem para ${esc(c.nome)}</label>
        <textarea id="ctr-msg-texto" rows="8" spellcheck="true">${esc(mensagem.texto)}</textarea>
        <div class="actions">
          <button class="btn primary" data-msg-abrir>Abrir no WhatsApp</button>
          <button class="btn" data-msg-copiar>Copiar mensagem</button>
          <button class="btn" data-msg-original>Voltar ao texto original</button>
          <button class="btn" data-msg-fechar>Fechar</button>
        </div>
        ${prontaDoContrato(c) ? blocoDaImagem : ""}
      </div>` : "",
    edita && excluindo === c.id ? `<div class="status" data-confirma>Excluir o contrato de <b>${esc(c.nome)}</b>${c.arquivos.length ? ` e ${c.arquivos.length === 1 ? "o documento salvo" : `os ${c.arquivos.length} documentos salvos`}` : ""}? Ele fica 30 dias na Lixeira, em Configurações. <span class="actions" style="margin-top:8px"><button class="btn danger" data-sim>Sim, excluir</button><button class="btn" data-nao>Manter</button></span></div>` : "",
  ].join("");
  return `<tr class="grade-linha${st.chave === "pendente" ? " grade-pendente" : ""}${c.id === destaque ? " grade-novo" : ""}" data-id="${esc(c.id)}">
      <td><div class="grade-nome" title="${esc(`${c.nome} · ${st.rotulo}${contato ? ` · ${contato}` : ""}`)}">${esc(c.nome)}</div></td>
      <td class="grade-fone">${esc(fmtFone(c.fone))}</td>
      <td><div class="grade-email">${c.email ? `<a href="mailto:${esc(c.email)}" title="${esc(c.email)}">${esc(c.email)}</a>` : `<span class="vazio" title="Sem e-mail: dá para incluir em Editar">—</span>`}</div></td>
      <td><div class="grade-plano" title="${esc(c.plano)}">${esc(c.plano)}</div></td>
      <td class="grade-valor dir">R$ ${brl(c.valor)}</td>
      <td class="grade-data"><span class="ctr-data" data-chave="${st.chave}" title="${esc(st.rotulo)}">${esc(fmtDia(c.ativacao))}</span>${aniversario ? `<small class="ctr-aniversario" title="O reajuste costuma chegar nessa época: fale com o cliente antes.">${textoDosAnos(aniversario.anos)} em ${esc(fmtDia(aniversario.dia).slice(0, 5))}</small>` : ""}</td>
      <td><div class="grade-acoes">${acoes}</div>${janelaDaGrade(`ctr-${c.id}`, `Contrato de ${c.nome}`, paineis)}</td>
    </tr>`;
}

function renderContratos() {
  if (!pode("contratos")) return;
  avisar();
  const dia = hoje();
  // Mês atual e os meses que têm contrato, com a quantidade de cada um.
  mes = desenharSeletorDeMes($("#ctr-mes"), contratos.map((c) => c.ativacao.slice(0, 7)), mes);
  $("#ctr-limpar-mes").disabled = mes === mesDeHoje();
  // Cards com a quantidade de cada situação, no mês escolhido no topo; clicar filtra a grade.
  const doMes = contratos.filter((c) => mes === "todos" || c.ativacao.startsWith(mes));
  const quantos = (k) => doMes.filter((c) => situacao(c, dia).chave === k).length, aniversarios = comAniversario(dia).length;
  if (filtro === "aniversario" && !aniversarios) filtro = "todos";
  desenharCards($("#ctr-cards"), [
    { chave: "todos", rotulo: "Todos", qtd: doMes.length },
    ...["pendente", "aguardando", "feito"].map((k) => ({ chave: k, rotulo: FILTROS[k], qtd: quantos(k) })),
    ...(aniversarios ? [{ chave: "aniversario", rotulo: "Aniversário em 30 dias", qtd: aniversarios }] : []),
  ], filtro, (chave) => { destaque = null; filtro = chave; pagina = 1; renderContratos(); });
  const box = $("#ctr-list"), nav = $("#ctr-paginacao");
  if (!carregados) { box.innerHTML = `<div class="status">${erro ? esc(erro) : "Carregando contratos…"}</div>`; nav.innerHTML = ""; return; }
  const pendentes = contratos.filter((c) => situacao(c, dia).chave === "pendente").length;
  $("#ctr-count").textContent = `${contratos.length} ${contratos.length === 1 ? "contrato" : "contratos"} · ${pendentes} para contatar`;
  if (!contratos.length) { box.innerHTML = `<div class="status">Nenhum contrato cadastrado ainda. Preencha os dados acima e clique em <b>Cadastrar contrato</b>.</div>`; nav.innerHTML = ""; return; }
  const filtrados = contratos.filter((c) => passaNoFiltro(c, dia));
  // Desempate: dentro da mesma situação, a ordem de antes (próximas ativações primeiro; contato feito, as mais recentes).
  // No filtro de aniversário, o mais próximo primeiro.
  const porAniversario = (c) => aniversarioDoContrato(c.ativacao, dia).dia;
  const ordemAntiga = filtro === "aniversario" ? [...filtrados].sort((a, b) => porAniversario(a).localeCompare(porAniversario(b))) : ordenar(filtrados, dia), posicao = new Map(ordemAntiga.map((c, i) => [c.id, i]));
  const ordenados = ordenarPor(filtrados, ORDENAVEIS, ordem, (x, y) => posicao.get(x.id) - posicao.get(y.id));
  const novo = destaque && ordenados.find((c) => c.id === destaque);
  const pag = paginar(novo ? [novo, ...ordenados.filter((c) => c !== novo)] : ordenados, pagina, porPagina);
  pagina = pag.pagina;
  const edita = pode("contratos", "editar");
  box.innerHTML = pag.quantos
    ? `<div class="grade-rolagem"><table class="grade-tabela">${cabecalho(COLUNAS, ordem)}<tbody>${pag.itens.map((c) => linhaDoContrato(c, dia, edita)).join("")}</tbody></table></div>`
    : `<div class="status">Nenhum contrato encontrado com esses filtros.</div>`;
  abrirJanelaDaGrade(box, () => { edicao = mensagem = docsAbertos = excluindo = null; renderContratos(); });
  desenharPaginacao(nav, pag, ["contrato", "contratos"], (p) => { destaque = null; pagina = p; renderContratos(); box.scrollIntoView({ block: "nearest" }); });
  box.querySelectorAll("[data-ordem]").forEach((b) => (b.onclick = () => { destaque = null; ordem = proximaOrdem(ordem, b.dataset.ordem, COLUNAS); pagina = 1; renderContratos(); }));

  const doItem = (el) => contratos.find((c) => c.id === el.closest("[data-id]").dataset.id);
  box.querySelectorAll("[data-contato]").forEach((b) => (b.onclick = () => marcarContato(doItem(b), b.dataset.contato === "1", b)));
  box.querySelectorAll("[data-mensagem]").forEach((b) => (b.onclick = () => abrirMensagem(doItem(b))));
  const painel = box.querySelector("[data-painel-msg]");
  if (painel) {
    const c = doItem(painel), campo = painel.querySelector("textarea");
    // O texto editado fica guardado: redesenhar a lista não perde o que foi escrito.
    // A imagem acompanha o texto do painel, refeita quando a digitação para.
    let espera;
    campo.oninput = () => {
      mensagem.texto = campo.value;
      clearTimeout(espera);
      espera = setTimeout(() => mostrarImagem(painel, c), 800);
    };
    painel.querySelector("[data-msg-abrir]").onclick = () => {
      if (!campo.value.trim()) return toast("Escreva a mensagem antes de abrir o WhatsApp.", "erro");
      window.open(linkConversaDireta(c.fone, campo.value, navigator.userAgent), "_blank", "noopener");
    };
    painel.querySelector("[data-msg-copiar]").onclick = async () => {
      try {
        await navigator.clipboard.writeText(campo.value);
        avisoCentral("Mensagem copiada com sucesso");
      } catch {
        // Em endereço http, como o da VPS, só a cópia antiga funciona.
        campo.select();
        if (document.execCommand("copy")) avisoCentral("Mensagem copiada com sucesso");
        else toast("Não deu para copiar sozinho: o texto ficou selecionado, use Ctrl+C.", "erro");
      }
    };
    painel.querySelector("[data-msg-original]").onclick = () => {
      mensagem.texto = textoOriginal(c);
      campo.value = mensagem.texto;
      campo.focus();
      mostrarImagem(painel, c);
    };
    painel.querySelector("[data-msg-fechar]").onclick = () => { mensagem = null; renderContratos(); };
    const escolha = painel.querySelector("[data-msg-grupo]");
    if (escolha) escolha.onchange = () => {
      mensagem.grupo = escolha.value;
      mensagem.texto = textoOriginal(c);
      campo.value = mensagem.texto;
      mostrarImagem(painel, c);
    };
    mostrarImagem(painel, c);
  }
  box.querySelectorAll("[data-documentos]").forEach((b) => (b.onclick = () => { docsAbertos = docsAbertos === doItem(b).id ? null : doItem(b).id; renderContratos(); }));
  const docs = box.querySelector("[data-painel-docs]");
  if (docs) ligarDocumentos(docs, doItem(docs));
  box.querySelectorAll("[data-editar]").forEach((b) => (b.onclick = () => (edicao?.id === doItem(b).id ? (edicao = null, renderContratos()) : editar(doItem(b)))));
  const formEdicao = box.querySelector("[data-edicao]");
  if (formEdicao) ligarEdicao(formEdicao, doItem(formEdicao));
  box.querySelectorAll("[data-excluir]").forEach((b) => (b.onclick = () => { const c = doItem(b); excluindo = excluindo === c.id ? null : c.id; renderContratos(); }));
  box.querySelectorAll("[data-nao]").forEach((b) => (b.onclick = () => { excluindo = null; renderContratos(); }));
  box.querySelectorAll("[data-sim]").forEach((b) => (b.onclick = () => excluir(doItem(b), b)));
}

/* ---------- documentos enviados pelo cliente ---------- */
const ACEITOS = ".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp";
const MAX_ARQUIVO = 20 * 1024 * 1024;
export const fmtTamanho = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const urlDoArquivo = (c, a, baixar) => `/api/contratos/${encodeURIComponent(c.id)}/arquivos/${encodeURIComponent(a.id)}${baixar ? "?baixar=1" : ""}`;

// Arquivos que ainda estão subindo, por contrato: aparecem na lista na hora, como "Salvando…".
const emEnvio = new Map();

// Cada arquivo é baixado uma vez só e fica na memória da página: miniatura e visualização usam a mesma cópia.
export const PDFJS = "/vendor/pdfjs/";
let pdfjsP = null;
export const carregarPdfJs = () => (pdfjsP ||= import(PDFJS + "pdf.min.mjs")
  .then((lib) => { lib.GlobalWorkerOptions.workerSrc = PDFJS + "pdf.worker.min.mjs"; return lib; })
  .catch((e) => { pdfjsP = null; throw e; }));
const copias = new Map(), miniaturas = new Map();
export function copiaLocal(url, a) {
  if (!copias.has(a.id)) {
    copias.set(a.id, fetch(url)
      .then((r) => { if (!r.ok) throw new Error("Documento não encontrado."); return r.blob(); })
      .then((b) => URL.createObjectURL(b))
      .catch((e) => { copias.delete(a.id); throw e; }));
  }
  return copias.get(a.id);
}
// Imagem: a própria foto. PDF: a primeira página desenhada pelo leitor de PDF do sistema.
async function gerarMiniatura(endereco, a) {
  const url = await copiaLocal(endereco, a);
  if (a.tipo !== "application/pdf") return url;
  const lib = await carregarPdfJs();
  const tarefa = lib.getDocument({ url, isEvalSupported: false, cMapUrl: PDFJS + "cmaps/", cMapPacked: true, standardFontDataUrl: PDFJS + "standard_fonts/", wasmUrl: PDFJS + "wasm/" });
  try {
    const doc = await tarefa.promise;
    const pagina = await doc.getPage(1);
    const base = pagina.getViewport({ scale: 1 });
    const vp = pagina.getViewport({ scale: 240 / base.width });
    const tela = document.createElement("canvas");
    tela.width = Math.round(vp.width);
    tela.height = Math.round(vp.height);
    await pagina.render({ canvasContext: tela.getContext("2d"), viewport: vp }).promise;
    return tela.toDataURL("image/jpeg", 0.8);
  } finally {
    tarefa.destroy();
  }
}
const miniatura = (url, a) => {
  if (!miniaturas.has(a.id)) miniaturas.set(a.id, gerarMiniatura(url, a).then((src) => { miniaturas.set(a.id, src); return src; }, (e) => { miniaturas.delete(a.id); throw e; }));
  return miniaturas.get(a.id);
};
export const miniaturaPronta = (id) => (typeof miniaturas.get(id) === "string" ? miniaturas.get(id) : null);
export function esquecerArquivo(id) {
  copias.get(id)?.then((url) => URL.revokeObjectURL(url), () => {});
  copias.delete(id);
  miniaturas.delete(id);
}

export const ehPdf = (a) => a.tipo === "application/pdf";

function painelDeDocumentos(c, edita) {
  const subindo = emEnvio.get(c.id) ?? [];
  const mini = (a) => {
    const src = miniaturaPronta(a.id);
    return `<a class="ctr-doc-mini" data-mini="${esc(a.id)}" data-ver="${esc(a.id)}" href="${esc(urlDoArquivo(c, a))}" target="_blank" rel="noopener" title="Abrir ${esc(a.nome)}">${src ? `<img src="${esc(src)}" alt="">` : `<span>${ehPdf(a) ? "PDF" : "IMG"}</span>`}</a>`;
  };
  const linhas = c.arquivos.map((a) => `<li class="ctr-doc-linha" data-arquivo="${esc(a.id)}">
      ${mini(a)}
      <span class="ctr-doc-texto"><a data-ver="${esc(a.id)}" href="${esc(urlDoArquivo(c, a))}" target="_blank" rel="noopener" title="${esc(a.nome)}">${esc(a.nome)}</a><span class="note">${ehPdf(a) ? "PDF" : "Imagem"} · ${fmtTamanho(a.tamanho)} · ${esc(new Date(a.criadoEm).toLocaleDateString("pt-BR"))}</span></span>
      <span class="ctr-doc-acoes">
        <a class="limpar-filtros" data-ver="${esc(a.id)}" href="${esc(urlDoArquivo(c, a))}" target="_blank" rel="noopener">Abrir</a>
        <a class="limpar-filtros" href="${esc(urlDoArquivo(c, a, true))}">Baixar</a>
        ${edita ? `<button type="button" class="limpar-filtros" data-tirar>Excluir</button>` : ""}
      </span>
      <span class="doc-confirma ctr-doc-confirma" hidden>Excluir este documento? <button type="button" class="limpar-filtros" data-tirar-sim>Sim</button><button type="button" class="limpar-filtros" data-tirar-nao>Não</button></span>
    </li>`).join("") + subindo.map((a) => `<li class="ctr-doc-linha ctr-doc-subindo">
      <span class="ctr-doc-mini"><span class="ctr-girando" aria-hidden="true"></span></span>
      <span class="ctr-doc-texto"><b title="${esc(a.nome)}">${esc(a.nome)}</b><span class="note">${a.reduzindo ? "Preparando…" : "Salvando…"}</span></span>
    </li>`).join("");
  return `<div class="ctr-docs" data-painel-docs>
    <div class="ctr-docs-topo"><span class="label">Documentos do cliente${c.arquivos.length ? ` · ${c.arquivos.length}` : ""}</span>${edita ? `<span class="note">PDF, JPG, PNG ou WebP, até 20 MB cada. Pode arrastar os arquivos para cá.</span>` : ""}</div>
    ${linhas ? `<ul class="ctr-docs-lista">${linhas}</ul>` : `<p class="note" style="margin:0">Nenhum documento salvo ainda.</p>`}
    ${edita ? `<div class="actions"><label class="btn primary" tabindex="0" data-escolher>Adicionar documentos<input type="file" multiple accept="${ACEITOS}" hidden data-arquivos></label></div>` : ""}
  </div>`;
}

// Preenche as miniaturas que ainda não estavam prontas; urlDe dá o endereço de cada arquivo.
export function mostrarMiniaturas(painel, arquivos, urlDe) {
  for (const el of painel.querySelectorAll("[data-mini]")) {
    if (el.querySelector("img")) continue;
    const a = arquivos.find((x) => x.id === el.dataset.mini);
    if (a) miniatura(urlDe(a), a).then((src) => { if (el.isConnected) el.innerHTML = `<img src="${esc(src)}" alt="">`; }, () => {});
  }
}

function ligarDocumentos(painel, c) {
  mostrarMiniaturas(painel, c.arquivos, (a) => urlDoArquivo(c, a));
  ligarVisualizacao(painel, c.arquivos.map((a) => ({ ...a, url: urlDoArquivo(c, a), urlBaixar: urlDoArquivo(c, a, true), detalhe: `${c.nome} · ${fmtTamanho(a.tamanho)}` })));
  painel.querySelectorAll("[data-tirar]").forEach((b) => (b.onclick = () => (b.closest("li").querySelector(".ctr-doc-confirma").hidden = false)));
  painel.querySelectorAll("[data-tirar-nao]").forEach((b) => (b.onclick = () => (b.closest(".ctr-doc-confirma").hidden = true)));
  painel.querySelectorAll("[data-tirar-sim]").forEach((b) => (b.onclick = () => tirarDocumento(c, b.closest("li").dataset.arquivo, b)));
  const entrada = painel.querySelector("[data-arquivos]");
  if (!entrada) return;
  const escolher = painel.querySelector("[data-escolher]");
  escolher.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); entrada.click(); } };
  entrada.onchange = () => { const arquivos = [...entrada.files]; entrada.value = ""; enviarDocumentos(c, arquivos, painel); };
  painel.ondragover = (e) => { e.preventDefault(); painel.classList.add("arrastando"); };
  painel.ondragleave = (e) => { if (!painel.contains(e.relatedTarget)) painel.classList.remove("arrastando"); };
  painel.ondrop = (e) => { e.preventDefault(); painel.classList.remove("arrastando"); enviarDocumentos(c, [...e.dataTransfer.files], painel); };
}

// Foto de celular tem vários MB: reduzida para até 2000 px em JPEG, sobe muito mais rápido e continua legível.
// PDF e imagem já pequena vão como estão.
const LADO_MAXIMO = 2000, REDUZIR_ACIMA_DE = 500 * 1024;
async function reduzirImagem(arquivo) {
  if (!/^image\/(jpeg|png|webp)$/.test(arquivo.type) || arquivo.size <= REDUZIR_ACIMA_DE) return arquivo;
  try {
    const imagem = await createImageBitmap(arquivo, { imageOrientation: "from-image" });
    const escala = Math.min(1, LADO_MAXIMO / Math.max(imagem.width, imagem.height));
    const tela = document.createElement("canvas");
    tela.width = Math.round(imagem.width * escala);
    tela.height = Math.round(imagem.height * escala);
    const ctx = tela.getContext("2d");
    // PNG com transparência fica com fundo branco no JPEG.
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, tela.width, tela.height);
    ctx.drawImage(imagem, 0, 0, tela.width, tela.height);
    imagem.close();
    const blob = await new Promise((ok) => tela.toBlob(ok, "image/jpeg", 0.85));
    if (!blob || blob.size >= arquivo.size) return arquivo;
    return new File([blob], arquivo.name.replace(/\.(png|webp|jpe?g)$/i, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return arquivo;
  }
}

// Até 3 arquivos sobem ao mesmo tempo; cada um entra na lista assim que termina, e um erro não perde os outros.
const ENVIOS_SIMULTANEOS = 3;
async function enviarDocumentos(c, arquivos) {
  if (!arquivos.length) return;
  const fila = arquivos.map((arquivo) => ({ arquivo, nome: arquivo.name, pdf: arquivo.type === "application/pdf" || /\.pdf$/i.test(arquivo.name), reduzindo: true }));
  emEnvio.set(c.id, [...(emEnvio.get(c.id) ?? []), ...fila]);
  docsAbertos = c.id;
  renderContratos();
  const erros = [];
  let salvos = 0, proximo = 0;
  const sair = (item) => {
    const lista = (emEnvio.get(c.id) ?? []).filter((x) => x !== item);
    if (lista.length) emEnvio.set(c.id, lista); else emEnvio.delete(c.id);
  };
  const trabalhar = async () => {
    while (proximo < fila.length) {
      const item = fila[proximo++];
      try {
        const arquivo = await reduzirImagem(item.arquivo);
        if (arquivo.size > MAX_ARQUIVO) throw new Error("maior que 20 MB");
        item.nome = arquivo.name;
        item.reduzindo = false;
        renderContratos();
        const novo = await api(`/api/contratos/${encodeURIComponent(c.id)}/arquivos`, { metodo: "POST", corpo: arquivo, tipo: arquivo.type || "application/octet-stream", cabecalhos: { "X-Nome-Arquivo": encodeURIComponent(arquivo.name) } });
        c.arquivos.push(novo);
        salvos++;
      } catch (e) {
        erros.push(`${item.arquivo.name}: ${e.message}`);
      }
      sair(item);
      renderContratos();
    }
  };
  await Promise.all(Array.from({ length: Math.min(ENVIOS_SIMULTANEOS, fila.length) }, trabalhar));
  // A ordem da lista é a do servidor (a de chegada).
  c.arquivos.sort((a, b) => a.criadoEm.localeCompare(b.criadoEm));
  renderContratos();
  if (erros.length) toast(`${salvos ? `${salvos} salvo${salvos === 1 ? "" : "s"}. ` : ""}Não deu para salvar ${erros.join("; ")}`, "erro");
  else avisoCentral(salvos === 1 ? "Documento salvo com sucesso" : `${salvos} documentos salvos com sucesso`);
}

async function tirarDocumento(c, id, botao) {
  botao.disabled = true;
  try {
    await api(`/api/contratos/${encodeURIComponent(c.id)}/arquivos/${encodeURIComponent(id)}`, { metodo: "DELETE" });
    c.arquivos = c.arquivos.filter((a) => a.id !== id);
    esquecerArquivo(id);
    renderContratos();
    avisoCentral("Documento excluído com sucesso");
  } catch (e) {
    botao.disabled = false;
    toast(`Não deu para excluir: ${e.message}`, "erro");
  }
}

// A mensagem pronta do grupo do plano (tela Mensagens Prontas), ou o aviso de plano ativo quando não há uma. O nome
// que existe em adesão e em CNPJ pode ter duas: vale a escolhida no painel (a primeira, se nenhuma foi escolhida).
const prontaDoContrato = (c, grupo = mensagem?.grupo) => {
  const prontas = mensagensProntasDoPlano(c.plano);
  return prontas.find((m) => m.id === grupo) ?? prontas[0] ?? null;
};
const textoOriginal = (c, grupo = mensagem?.grupo) => {
  const pronta = prontaDoContrato(c, grupo);
  return pronta
    ? preencherMensagemPronta(pronta.texto, { cliente: c.nome, plano: c.plano, corretor: S.cor })
    : mensagemAtivacao({ cliente: c.nome, plano: c.plano, corretor: S.cor });
};

// Imagem da mensagem do painel, para copiar, baixar ou ampliar. Sem mensagem pronta para o plano, não tem imagem
// (as cores e o logotipo vêm do plano da mensagem pronta): vai só o aviso de plano ativo.
const blocoDaImagem = `<div class="msg-imagem ctr-msg-imagem" data-msg-imagem>
    <span class="label">Imagem para o cliente</span>
    <p class="msg-imagem-aviso" data-img-aviso>Gerando a imagem…</p>
    <div class="msg-imagem-caixa" data-img-caixa hidden>
      <button type="button" class="msg-imagem-abrir" data-img-abrir title="Clique para ampliar" aria-label="Ampliar a imagem da mensagem"><img alt="Imagem da mensagem para o cliente"></button>
      <div class="actions"><button type="button" class="btn primary" data-img-copiar>Copiar imagem</button><button type="button" class="btn" data-img-baixar>Baixar imagem</button></div>
    </div>
  </div>`;

// A imagem é a da mensagem do painel, como vai para o cliente (com o nome dele e o que foi editado), nas cores do plano
// da mensagem pronta escolhida.
async function mostrarImagem(painel, c) {
  const bloco = painel.querySelector("[data-msg-imagem]"), pronta = prontaDoContrato(c);
  if (!bloco || !pronta) return;
  const caixa = bloco.querySelector("[data-img-caixa]"), aviso = bloco.querySelector("[data-img-aviso]");
  const texto = painel.querySelector("textarea").value.trim();
  const pedido = (bloco.dataset.pedido = `${pronta.id}\n${texto}`);
  if (!texto) {
    caixa.hidden = true;
    aviso.textContent = "Escreva a mensagem para ter a imagem.";
    return;
  }
  aviso.textContent = "Gerando a imagem…";
  try {
    const img = await imagemDaMensagem(pronta.id, texto, `contrato:${c.id}`);
    // O painel pode ter sido redesenhado, ou o texto mudado, enquanto a imagem era feita.
    if (!bloco.isConnected || bloco.dataset.pedido !== pedido) return;
    bloco.querySelector("img").src = img.url;
    bloco.querySelector("[data-img-abrir]").onclick = () => ampliarImagemDaMensagem(img, c.nome);
    bloco.querySelector("[data-img-copiar]").onclick = () => copiarImagemDaMensagem(img, c.nome);
    bloco.querySelector("[data-img-baixar]").onclick = () => baixarImagemDaMensagem(img, c.nome);
    caixa.hidden = false;
    aviso.textContent = "Feita com a mensagem acima: muda junto quando você edita o texto.";
  } catch (e) {
    if (bloco.isConnected && bloco.dataset.pedido === pedido) aviso.textContent = `Não consegui gerar a imagem: ${e.message}`;
  }
}

// Escolha entre as mensagens de adesão e de CNPJ, só quando o nome do plano tem as duas.
function escolhaDaMensagem(c) {
  const prontas = mensagensProntasDoPlano(c.plano);
  if (prontas.length < 2) return "";
  return `<div class="field ctr-msg-escolha"><label for="ctr-msg-grupo">Este plano existe em adesão e em CNPJ. Mensagem de</label>
    <select id="ctr-msg-grupo" data-msg-grupo>${prontas.map((m) => `<option value="${esc(m.id)}"${m.id === mensagem.grupo ? " selected" : ""}>${esc(m.rotulo)}</option>`).join("")}</select></div>`;
}

// Abre (ou fecha) a mensagem do contrato para editar antes de mandar.
function abrirMensagem(c) {
  const grupo = mensagensProntasDoPlano(c.plano)[0]?.id ?? "";
  mensagem = mensagem?.id === c.id ? null : { id: c.id, grupo, texto: textoOriginal(c, grupo) };
  renderContratos();
  const campo = $("#ctr-msg-texto");
  if (campo) { campo.focus(); campo.setSelectionRange(0, 0); campo.scrollTop = 0; }
}

// Opções do campo plano, separadas em pessoa física e CNPJ. O plano de um contrato que não existe mais
// na lista entra como opção, para a edição não perdê-lo.
function opcoesDePlanos(planoDoContrato = "") {
  const ordem = (a, b) => a.localeCompare(b, "pt-BR");
  const grupo = (cat) => [...new Set(S.plans.filter((p) => p.categoria === cat).map((p) => p.nome))].sort(ordem);
  const todos = new Set(S.plans.map((p) => p.nome));
  const opcao = (n) => `<option value="${esc(n)}">${esc(n)}</option>`;
  return `<option value="">Selecionar plano</option>`
    + (planoDoContrato && !todos.has(planoDoContrato) ? `<optgroup label="Plano do contrato">${opcao(planoDoContrato)}</optgroup>` : "")
    + [["PF", "Pessoa física"], ["CNPJ", "CNPJ"]].map(([cat, rotulo]) => {
      const nomes = grupo(cat);
      return nomes.length ? `<optgroup label="${rotulo}">${nomes.map(opcao).join("")}</optgroup>` : "";
    }).join("");
}

export function atualizarPlanosDoContrato() {
  const html = opcoesDePlanos();
  const sel = $("#ctr-plano");
  if (sel.dataset.html === html) return;
  const valor = sel.value;
  sel.innerHTML = html;
  sel.dataset.html = html;
  sel.value = valor;
}

// Cadastra o contrato. Se já existe um igual (mesmo cliente, plano e ativação), pergunta antes de repetir; null = desistiu.
export async function cadastrarContrato(url, json) {
  try {
    return await api(url, { metodo: "POST", json });
  } catch (e) {
    if (e.codigo !== "contrato_repetido") throw e;
    if (!(await confirmar({ titulo: "Contrato já cadastrado", texto: `${e.message} Quer cadastrar outro igual mesmo assim?`, botao: "Cadastrar mesmo assim" }))) return null;
    return api(url, { metodo: "POST", json: { ...json, confirmarRepetido: true } });
  }
}

// Confere os dados antes de mandar ao servidor; devolve a mensagem do primeiro problema. O telefone que o contrato já tinha
// não é conferido de novo.
function problemaNoContrato(d, foneAtual = "") {
  if (!d.nome) return "Informe o nome do cliente.";
  if (d.fone.length < 10) return "Informe o telefone do cliente com DDD.";
  if (d.fone !== foneAtual && problemaNoFone(d.fone)) return problemaNoFone(d.fone);
  if (!d.plano) return "Selecione o plano contratado.";
  if (!(d.valor > 0)) return "Informe o valor do contrato.";
  if (!d.ativacao) return "Informe a data de ativação do plano.";
  if (d.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) return "Informe um e-mail válido, como nome@exemplo.com, ou deixe em branco.";
  return "";
}

function limparFormulario() {
  for (const id of ["nome", "fone", "email", "plano", "valor", "ativacao"]) $("#ctr-" + id).value = "";
}

// Cadastro de contrato novo, no formulário do topo.
async function salvar(e) {
  e.preventDefault();
  const d = {
    nome: $("#ctr-nome").value.trim(),
    fone: normFone($("#ctr-fone").value),
    email: $("#ctr-email").value.trim().toLowerCase(),
    plano: $("#ctr-plano").value.trim(),
    valor: parseBRL($("#ctr-valor").value),
    ativacao: $("#ctr-ativacao").value,
  };
  const problema = problemaNoContrato(d);
  if (problema) return toast(problema, "erro");
  const botao = $("#ctr-salvar");
  botao.disabled = true;
  try {
    const novo = await cadastrarContrato("/api/contratos", d);
    if (!novo) { botao.disabled = false; return; }
    contratos = [novo, ...contratos];
    destaque = novo.id;
    filtro = "todos";
    // Contrato de outro mês: a grade vai para o mês da ativação dele, para ele aparecer destacado.
    if (mes !== "todos" && !novo.ativacao.startsWith(mes)) mes = novo.ativacao.slice(0, 7);
    pagina = 1;
    avisoCentral(d.ativacao <= hoje() ? "Contrato cadastrado. O plano já está ativo: entre em contato com o cliente" : `Contrato cadastrado. No dia ${fmtDia(d.ativacao)} o sistema avisa para entrar em contato`);
    limparFormulario();
    // O aviso do cadastro já basta: não repete a caixa por causa deste contrato.
    avisados = Math.max(avisados, pendentes().length);
    renderContratos();
    await carregarContratos();
    carregarFinanceiro();
  } catch (erro) {
    toast(`Não deu para salvar: ${erro.message}`, "erro");
  }
  botao.disabled = false;
}

/* ---------- edição dentro do card ---------- */
// O que está sendo digitado fica guardado: redesenhar a lista não perde a edição.
let edicao = null;

function editar(c) {
  edicao = { id: c.id, nome: c.nome, fone: fmtFone(c.fone), email: c.email || "", plano: c.plano, valor: brl(c.valor), ativacao: c.ativacao, planoOriginal: c.plano };
  mensagem = mensagem?.id === c.id ? null : mensagem;
  renderContratos();
  const form = document.querySelector(`[data-edicao="${CSS.escape(c.id)}"]`);
  form?.querySelector('[data-campo="nome"]').focus();
}

function formularioDeEdicao(c) {
  const campo = (nome, rotulo, extra) => `<div class="field"><label for="ctr-ed-${nome}">${rotulo}</label><input id="ctr-ed-${nome}" data-campo="${nome}" value="${esc(edicao[nome])}" autocomplete="off" ${extra}></div>`;
  return `<form class="ctr-form ctr-edicao" data-edicao="${esc(c.id)}" novalidate>
    ${campo("nome", "Nome do cliente", 'type="text"')}
    ${campo("fone", "Telefone", 'type="tel"')}
    ${campo("email", "E-mail (opcional)", 'type="email" inputmode="email" autocapitalize="none" spellcheck="false"')}
    <div class="field"><label for="ctr-ed-plano">Plano contratado</label><select id="ctr-ed-plano" data-campo="plano" data-busca="Buscar plano…" data-contagem="plano|planos" data-grupos-destaque>${opcoesDePlanos(edicao.planoOriginal)}</select></div>
    ${campo("valor", "Valor (R$)", 'type="text" inputmode="decimal"')}
    ${campo("ativacao", "Data de ativação", 'type="date"')}
    <div class="actions ctr-botoes"><button class="btn primary" type="submit" data-ed-salvar>Salvar</button><button class="btn" type="button" data-ed-cancelar>Cancelar</button></div>
  </form>`;
}

function ligarEdicao(form, c) {
  const sel = form.querySelector('[data-campo="plano"]');
  sel.value = edicao.plano;
  for (const el of form.querySelectorAll("[data-campo]")) {
    el.addEventListener(el.tagName === "SELECT" ? "change" : "input", () => (edicao[el.dataset.campo] = el.value));
  }
  const fone = form.querySelector('[data-campo="fone"]'), valor = form.querySelector('[data-campo="valor"]');
  travarFone(fone);
  fone.addEventListener("blur", () => { const f = normFone(fone.value); if (f.length >= 10) edicao.fone = fone.value = fmtFone(f); });
  valor.addEventListener("blur", () => { const v = parseBRL(valor.value); if (v != null) edicao.valor = valor.value = brl(v); });
  const cancelar = () => { edicao = null; renderContratos(); };
  form.querySelector("[data-ed-cancelar]").onclick = cancelar;
  form.onkeydown = (e) => { if (e.key === "Escape") cancelar(); };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const d = { nome: edicao.nome.trim(), fone: normFone(edicao.fone), email: edicao.email.trim().toLowerCase(), plano: edicao.plano.trim(), valor: parseBRL(edicao.valor), ativacao: edicao.ativacao };
    const problema = problemaNoContrato(d, c.fone);
    if (problema) return toast(problema, "erro");
    const botao = form.querySelector("[data-ed-salvar]");
    botao.disabled = true;
    try {
      const novo = await api(`/api/contratos/${encodeURIComponent(c.id)}`, { metodo: "PUT", json: d });
      contratos = contratos.map((x) => (x.id === novo.id ? novo : x));
      edicao = null;
      avisados = Math.min(avisados, pendentes().length);
      renderContratos();
      avisoCentral("Contrato salvo com sucesso");
    } catch (erro) {
      botao.disabled = false;
      toast(`Não deu para salvar: ${erro.message}`, "erro");
    }
  };
}

async function marcarContato(c, feito, botao) {
  botao.disabled = true;
  try {
    const novo = await api(`/api/contratos/${encodeURIComponent(c.id)}/contato`, { metodo: "PATCH", json: { feito } });
    contratos = contratos.map((x) => (x.id === novo.id ? novo : x));
    avisados = Math.min(avisados, pendentes().length);
    renderContratos();
    avisoCentral(feito ? "Contato registrado com sucesso" : "Contato desfeito: o contrato volta para a lista de contato");
  } catch (e) {
    botao.disabled = false;
    toast(`Não deu para salvar: ${e.message}`, "erro");
  }
}

async function excluir(c, botao) {
  botao.disabled = true;
  try {
    await api(`/api/contratos/${encodeURIComponent(c.id)}`, { metodo: "DELETE" });
    contratos = contratos.filter((x) => x.id !== c.id);
    if (edicao?.id === c.id) edicao = null;
    if (excluindo === c.id) excluindo = null;
    if (mensagem?.id === c.id) mensagem = null;
    if (docsAbertos === c.id) docsAbertos = null;
    for (const a of c.arquivos) esquecerArquivo(a.id);
    emEnvio.delete(c.id);
    avisados = Math.min(avisados, pendentes().length);
    renderContratos();
    avisoCentral("Contrato excluído. Ele fica 30 dias na Lixeira");
  } catch (e) {
    botao.disabled = false;
    toast(`Não deu para excluir: ${e.message}`, "erro");
  }
}

// Com o cotador aberto de um dia para o outro, a virada do dia refaz a lista e o aviso.
let diaDaTela = hoje();
export function conferirDiaDosContratos() {
  if (hoje() === diaDaTela) return;
  diaDaTela = hoje();
  renderContratos();
}

export const contratosAtuais = () => contratos;
// Aviso com vários contratos: abre a lista só com os que fazem aniversário em 30 dias.
export function abrirAniversarios() {
  destaque = null; filtro = "aniversario"; pagina = 1;
  edicao = mensagem = docsAbertos = excluindo = null;
  show("contratos");
  renderContratos();
  scrollTo({ top: 0 });
}
// Outra tela abre Contratos Vendidos já no contrato (no topo, destacado), com a mensagem ao cliente pronta se pedir.
export function abrirNosContratos(id, { comMensagem = false } = {}) {
  const c = contratos.find((x) => x.id === id);
  if (!c) return false;
  destaque = id; filtro = "todos"; mes = "todos"; pagina = 1;
  edicao = mensagem = docsAbertos = excluindo = null;
  show("contratos");
  renderContratos();
  scrollTo({ top: 0 });
  if (comMensagem && pode("contratos", "editar")) abrirMensagem(c);
  return true;
}

export function iniciarContratos() {
  travarFone($("#ctr-fone"));
  $("#ctr-form").onsubmit = salvar;
  $("#ctr-mes").onchange = () => { destaque = null; mes = $("#ctr-mes").value; pagina = 1; renderContratos(); };
  $("#ctr-fone").addEventListener("blur", () => {
    const f = normFone($("#ctr-fone").value);
    if (f.length >= 10) $("#ctr-fone").value = fmtFone(f);
  });
  $("#ctr-valor").addEventListener("blur", () => {
    const v = parseBRL($("#ctr-valor").value);
    if (v != null) $("#ctr-valor").value = brl(v);
  });
  $("#ctr-alerta").onclick = () => { filtro = "pendente"; mes = "todos"; pagina = 1; show("contratos"); renderContratos(); scrollTo({ top: 0 }); };
}
