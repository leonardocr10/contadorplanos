// Tela "Leads Site" (antes Cotações do Site): os pedidos que os clientes fizeram na página do site. A fila é da equipe: quem tem a tela vê
// todos. O administrador vê também os leads do Instagram que ficaram sem vendedor. "Gerar cotação" abre a Nova Cotação já preenchida, e quem gerou fica com o pedido.
import { fmtFone } from "./calculo.js";
import { $, S, api, avisoCentral, eAdmin, esc, pode, toast } from "./estado.js";
import { abrirPedidoDoSite } from "./cotacao.js";
import { linkConversaDireta } from "./mensagem.js";
import { travarFone } from "./fone.js";
import { pedeAtencao, temDadosNovos } from "./lead-regras.js";
import { normalizar } from "./filtro-select.js";
import { atualizarSozinha } from "./atualizacao.js";
import { quadroDoAviso } from "./aviso-whatsapp.js";
import { carregarAvaliacoes, iniciarAvaliacoes } from "./site-avaliacoes.js";
import { SITUACOES, anotar, avisoDeSeparados, baixarLeads, cidade, confirmarSeparado, contratacao, diaHora, dicaDaSituacao, idadesCurtas, marcaDeMenor, marcaDeRepetido, marcaDoInstagram, marcarSelo, mensagemDoLead, origemSemVendedor, pessoas, podeVender, situacao, vender, ver } from "./leads.js";
import { botaoIcone, cabecalho, confirmar, desenharCards, desenharPaginacao, desenharSeletorDeMes, doisNomes, guardarPorPagina, icone, lerPorPagina, mesLocal, ordenarPor, paginar, proximaOrdem } from "./grade.js";

const COLUNAS = [
  { campo: "cliente", rotulo: "Cliente", valor: (p) => normalizar(p.cliente) },
  { campo: "recebido", rotulo: "Recebido", valor: (p) => p.recebidoEm, desc: true },
  { campo: "cidade", rotulo: "Cidade", valor: (p) => normalizar(cidade(p)) },
  { campo: "contratacao", rotulo: "Contratação", valor: (p) => normalizar(contratacao(p)) },
  { campo: "pessoas", rotulo: "Idades", valor: (p) => p.nascimentos.length, desc: true },
  { campo: "situacao", rotulo: "Situação", valor: (p) => SITUACOES.indexOf(situacao(p)) },
];
const CHAVE_POR_PAGINA = "cotador.site.porPagina";
// alvo: o que abrir quando a lista chegar (o lead de um aviso). destaque: a linha que fica marcada.
let vendoSeparados = false, alvo = "", destaque = "", naLista = [];
let dados = null, erro = null, filtro = "todos", mes = "todos", pagina = 1, ordem = { campo: "recebido", dir: "desc" }, porPagina = lerPorPagina(CHAVE_POR_PAGINA);

const avisoNoZap = quadroDoAviso({ caixa: "#site-zap", rota: "/api/site", titulo: "Aviso no WhatsApp da equipe",
  texto: "Quando chega um pedido, quem atende esta tela recebe uma mensagem no telefone do cadastro, só com o primeiro nome do cliente, das 8h às 20h. Se alguém atender antes, os próximos não recebem." });
export async function carregarSite({ automatico = false, podeMostrar = () => true } = {}) {
  if (!pode("site")) return;
  try {
    const novos = await api("/api/site", { automatico });
    if (!podeMostrar()) return;
    if (!automatico) destaque = "";
    dados = novos;
    erro = null;
    marcarSelo("#site-selo", dados.itens.filter(pedeAtencao).length);
    carregarAvaliacoes({ automatico });
    avisoNoZap.carregar(automatico);
  } catch (e) {
    erro = e.message;
  }
  desenhar();
  if (alvo && dados && !automatico) irAoAlvo();
}

// Do aviso no sino direto para o pedido, com a linha marcada. id: o do pedido, "conferir" (os separados) ou outro, que só abre a lista.
export function abrirNoSite(id) {
  alvo = id;
  if (location.hash === "#site") carregarSite();
  else location.hash = "#site";
}
function irAoAlvo() {
  const id = alvo, p = dados.itens.find((x) => x.id === id);
  alvo = "";
  if (id === "conferir" || p) {
    vendoSeparados = p ? p.suspeito : dados.itens.some((x) => x.suspeito);
    filtro = mes = "todos";
    $("#site-busca").value = "";
    destaque = p?.id ?? "";
    desenhar();
    if (p) { pagina = Math.floor(naLista.findIndex((x) => x.id === id) / porPagina) + 1; desenhar(); }
  } else if (id.startsWith("s")) toast("Este pedido não está mais na lista.");
  ($("#site-list .grade-novo") ?? $("#site-list")).scrollIntoView({ block: p ? "center" : "start" });
}

/* ---------- ações ---------- */
const conferir = (p) => ver(p, { nome: "Pedido do site", origem: origemSemVendedor(p), gerar: podeGerar() && !p.suspeito ? (x) => gerar(x) : null, rota: pode("site", "editar") ? "/api/site" : "", recarregar: carregarSite });
// Chamar já é atender: o pedido novo passa para Em atendimento, com quem chamou. Se outra pessoa já está com ele, o sistema avisa
// antes de abrir a conversa, para o cliente não ser chamado por dois. A lista pode estar atrasada: quem confirma é o servidor.
const registrarChamada = (p, mesmoAssim = false) => api(`/api/site/${encodeURIComponent(p.id)}/chamou`, { metodo: "POST", json: { mesmoAssim } });
async function chamar(p, e) {
  const edita = pode("site", "editar"), comOutro = !!p.atendidoPor && p.atendidoPor !== (S.eu?.id ?? "");
  // Já é de quem clicou, ou quem clicou só vê a tela e ninguém está com o pedido: a conversa abre pelo próprio link.
  if (!comOutro && (!edita || p.atendidoEm)) {
    if (!edita) return;
    try { await registrarChamada(p); } catch { return; /* a conversa abriu; a lista só não mudou */ }
    if (pedeAtencao(p)) await carregarSite();
    return;
  }
  e.preventDefault();
  const link = e.currentTarget.href, abrir = () => { const aba = window.open(link, "_blank"); if (aba) aba.opener = null; return !!aba; };
  let quem = comOutro ? `${p.atendente || "Outra pessoa"} já está com este pedido` : "";
  if (!comOutro) {
    try {
      await registrarChamada(p);
    } catch (falha) {
      if (falha.status === 404) { toast(falha.message, "erro"); carregarSite(); return; }
      if (falha.codigo === "em_atendimento") quem = falha.message.replace(/\.$/, "");
      // Outro erro é falta de resposta do sistema: a conversa abre do mesmo jeito.
    }
  }
  if (quem) {
    const texto = `${esc(quem)}${p.atendidoEm ? ` desde ${esc(diaHora(p.atendidoEm))}` : ""}. Combine antes, para o cliente não receber duas conversas. O pedido continua com quem já atende${podeGerar() ? "; para ficar com ele, use <b>Gerar cotação</b>" : ""}.`;
    if (await confirmar({ titulo: "Abrir a conversa mesmo assim?", texto, botao: "Abrir conversa" })) {
      abrir();
      if (edita) await registrarChamada(p, true).catch(() => { /* a conversa abriu */ });
    }
  } else if (!abrir() && await confirmar({ titulo: "Abrir a conversa?", texto: `O pedido de <b>${esc(p.cliente)}</b> está com você.`, botao: "Abrir conversa" })) abrir(); // o navegador barra a janela quando a resposta demora
  await carregarSite();
}
async function gerar(p, assumir = false) {
  try {
    const atual = await api(`/api/site/${encodeURIComponent(p.id)}/atender`, { metodo: "POST", json: { assumir } });
    await abrirPedidoDoSite(atual, "/api/site");
  } catch (e) {
    if (e.codigo !== "em_atendimento") { toast(e.message, "erro"); carregarSite(); return; }
    if (await confirmar({ titulo: "Assumir este pedido?", texto: `${esc(e.message)} Se continuar, o pedido passa para você.`, botao: "Assumir pedido" })) await gerar(p, true);
  }
}

async function excluir(p) {
  if (!(await confirmar({ titulo: "Excluir o pedido?", texto: `O pedido de <b>${esc(p.cliente)}</b> sai da lista${p.postId ? "" : " de toda a equipe"} e fica 30 dias em Configurações > Lixeira, de onde dá para restaurar. Uma cotação já feita continua no Histórico.`, botao: "Excluir", perigo: true }))) return;
  try {
    await api(`/api/site/${encodeURIComponent(p.id)}`, { metodo: "DELETE" });
    avisoCentral("Pedido excluído");
  } catch (e) {
    toast(e.message, "erro");
  }
  await carregarSite();
}

/* ---------- página do site (só o administrador põe no ar ou tira) ---------- */
async function porNoAr(noAr) {
  if (!noAr && !(await confirmar({ titulo: "Tirar a página do ar?", texto: "Os clientes param de conseguir pedir cotação pelo site. Os pedidos já recebidos continuam aqui.", botao: "Tirar do ar" }))) return;
  try {
    await api("/api/site/config", { metodo: "PUT", json: { noAr } });
    dados.noAr = noAr;
    desenhar();
    avisoCentral(noAr ? "Página no ar" : "Página fora do ar");
  } catch (e) {
    toast(e.message, "erro");
  }
}

function desenharPagina() {
  const { noAr, link } = dados, caixa = $("#site-pagina");
  caixa.hidden = !eAdmin();
  if (caixa.hidden) return;
  $("#site-resumo").textContent = noAr ? "No ar" : "Fora do ar";
  $("#site-resumo").dataset.noAr = noAr ? "1" : "";
  $("#site-fora").hidden = noAr;
  // Sem o link da internet ligado (PUBLIC_URL), não há endereço para mostrar nem para abrir a prévia.
  $("#site-link-campo").hidden = $("#site-copiar").hidden = !noAr || !link;
  $("#site-ver").hidden = !link;
  if (link) $("#site-ver").href = new URL("cotacao/previa", link).href;
  $("#site-desligar").hidden = !noAr;
  $("#site-ligar").hidden = noAr;
  $("#site-link").value = link;
  preencherEmpresa();
}

// Campos com o que está salvo; o que a pessoa digitou e ainda não salvou fica como está.
const CAMPOS = ["sobre", "fone", "email", "instagram", "horario", "endereco", "registro", "prazo"];
function preencherEmpresa() {
  if ($("#site-empresa").dataset.alterado) return;
  for (const c of CAMPOS) $(`#site-e-${c}`).value = c === "fone" ? fmtFone(dados.empresa.fone ?? "") : dados.empresa[c] ?? "";
}
async function salvarEmpresa(e) {
  e.preventDefault();
  const botao = $("#site-e-salvar");
  botao.disabled = true;
  try {
    dados.empresa = await api("/api/site/empresa", { metodo: "PUT", json: Object.fromEntries(CAMPOS.map((c) => [c, $(`#site-e-${c}`).value])) });
    delete $("#site-empresa").dataset.alterado;
    preencherEmpresa();
    avisoCentral("Dados da empresa salvos");
  } catch (falha) {
    toast(falha.message, "erro");
  } finally {
    botao.disabled = false;
  }
}

/* ---------- lista ---------- */
const podeGerar = () => pode("site", "editar") && pode("cotacao", "editar");
function linha(p) {
  const s = situacao(p), ps = pessoas(p);
  const acoes = p.suspeito ? [
    pode("site", "editar") ? `<button type="button" class="btn site-gerar" data-liberar title="O cliente é de verdade: colocar o pedido na lista">É de verdade</button>` : "",
    botaoIcone("ver", "Ver o pedido completo", { atributos: "data-ver" }),
    pode("site", "editar") ? botaoIcone("excluir", "Excluir o pedido", { atributos: "data-excluir" }) : "",
  ].join("") : [
    podeGerar() ? `<button type="button" class="btn primary site-gerar" data-gerar title="Abrir a Nova Cotação com os dados deste pedido"><span>Gerar <i>${p.situacao === "novo" ? "cotação" : "de novo"}</i></span></button>` : "",
    podeVender() ? botaoIcone("contrato", p.situacao === "vendido" ? "Já vendido" : p.minhaCotacao ? "Vendeu? Marcar como vendido (cadastra em Contratos Vendidos)" : "Marcar como vendido: gere a cotação primeiro",
      { atributos: `data-vender${p.situacao === "vendido" ? " disabled" : ""}`, classe: p.situacao === "vendido" ? "feito" : "" }) : "",
    botaoIcone("ver", "Ver o pedido completo", { atributos: "data-ver" }),
    botaoIcone("whatsapp", "Abrir conversa no WhatsApp", { href: linkConversaDireta(p.fone, mensagemDoLead(p), navigator.userAgent), atributos: "data-chamar" }),
    pode("site", "editar") ? botaoIcone("anotar", p.nota ? `Anotação: ${p.nota}` : "Anotar ou marcar como perdido", { atributos: "data-anotar", classe: p.nota ? "feito" : "" }) : "",
    pode("site", "editar") ? botaoIcone("excluir", "Excluir o pedido", { atributos: "data-excluir" }) : "",
  ].join("");
  return `<tr class="grade-linha${p.rever ? " lead-rever" : ""}${p.id === destaque ? " grade-novo" : ""}" data-id="${esc(p.id)}">
    <td><div class="site-cliente"><span class="grade-nome" title="${esc(p.cliente)}">${esc(doisNomes(p.cliente))}</span><small class="site-fone">${esc(fmtFone(p.fone))}</small>${marcaDeRepetido(p)}${marcaDoInstagram(p)}</div></td>
    <td class="grade-data">${esc(diaHora(p.recebidoEm))}</td>
    <td><span class="pst-cidade" title="${esc(cidade(p))}">${esc(cidade(p))}</span></td>
    <td class="pst-contratacao">${contratacao(p)}</td>
    <td class="pst-idades" title="${esc(ps.map((x) => x.data).join("\n"))}">${esc(idadesCurtas(ps))}${marcaDeMenor(ps)}</td>
    <td><span><span class="pill ${s.classe}" title="${esc(dicaDaSituacao(p))}">${s.um}</span></span></td>
    <td><div class="grade-acoes">${acoes}</div></td>
  </tr>`;
}

function desenhar() {
  const box = $("#site-list");
  naLista = [];
  if (!dados) { box.innerHTML = `<div class="status">${erro ? esc(erro) : "Carregando os pedidos…"}</div>`; return; }
  desenharPagina();
  // Os separados para conferir ficam fora da lista e das contas até alguém confirmar.
  const separados = dados.itens.filter((p) => p.suspeito);
  if (!separados.length) vendoSeparados = false;
  avisoDeSeparados($("#site-separados"), { quantos: separados.length, vendo: vendoSeparados, edita: pode("site", "editar"), rota: "/api/site", recarregar: carregarSite,
    alternar: () => { vendoSeparados = !vendoSeparados; filtro = mes = "todos"; $("#site-busca").value = ""; pagina = 1; desenhar(); } });
  const base = vendoSeparados ? separados : dados.itens.filter((p) => !p.suspeito);
  $("#site-excel").hidden = !base.length || vendoSeparados;
  // O mês (da última vez que o cliente pediu) vale para os cards e a lista.
  mes = desenharSeletorDeMes($("#site-mes"), base.map((p) => mesLocal(p.recebidoEm)), mes, "todos");
  $("#site-limpar-mes").disabled = mes === "todos";
  const itens = base.filter((p) => mes === "todos" || mesLocal(p.recebidoEm) === mes), quantos = (chave) => itens.filter((p) => p.situacao === chave).length;
  const total = base.length;
  $("#site-count").textContent = `${mes === "todos" ? "" : `${itens.length} de `}${total} ${total === 1 ? "pedido" : "pedidos"}`;
  desenharCards($("#site-cards"), SITUACOES.map((s) => ({ ...s, qtd: quantos(s.chave) })), filtro, (chave) => { filtro = chave; pagina = 1; desenhar(); });
  const sel = $("#site-filtro");
  const opcoes = `<option value="todos" data-icone="todos">Todas as situações</option><optgroup label="Situações">${SITUACOES.map((s) => `<option value="${s.chave}" data-selo="${quantos(s.chave)}">${s.rotulo}</option>`).join("")}</optgroup>`;
  if (sel.dataset.opcoes !== opcoes) { sel.innerHTML = opcoes; sel.dataset.opcoes = opcoes; }
  sel.value = filtro;
  $("#site-por-pagina").value = String(porPagina);
  const q = $("#site-busca").value.trim(), qn = normalizar(q), qd = q.replace(/\D/g, "");
  $("#site-limpar").disabled = filtro === "todos" && !q;
  const nav = $("#site-paginas");
  if (!total) {
    nav.innerHTML = "";
    box.innerHTML = `<div class="status">${dados.noAr ? "Nenhum pedido ainda. Divulgue o link da página para começar a receber." : "Nenhum pedido ainda. A página do site está fora do ar."}</div>`;
    return;
  }
  const filtrados = itens.filter((p) => (filtro === "todos" || p.situacao === filtro) && (!q || (qd.length >= 3 && p.fone.includes(qd)) || normalizar(`${p.cliente} ${cidade(p)} ${p.nota}`).includes(qn)));
  naLista = ordenarPor(filtrados, COLUNAS, ordem, (a, b) => b.recebidoEm.localeCompare(a.recebidoEm));
  const pag = paginar(naLista, pagina, porPagina);
  pagina = pag.pagina;
  box.innerHTML = pag.quantos ? `<div class="grade-rolagem"><table class="grade-tabela grade-site site-tabela">${cabecalho(COLUNAS, ordem)}<tbody>${pag.itens.map(linha).join("")}</tbody></table></div>` : `<div class="status">Nenhum pedido encontrado com esses filtros.</div>`;
  desenharPaginacao(nav, pag, ["pedido", "pedidos"], (n) => { pagina = n; desenhar(); box.scrollIntoView({ block: "nearest" }); });
  box.querySelectorAll("[data-ordem]").forEach((b) => (b.onclick = () => { ordem = proximaOrdem(ordem, b.dataset.ordem, COLUNAS); pagina = 1; desenhar(); }));
  const cada = (seletor, fazer) => box.querySelectorAll(seletor).forEach((b) => (b.onclick = (e) => fazer(itens.find((p) => p.id === b.closest("[data-id]").dataset.id), e)));
  // Com dados novos para conferir, a janela abre antes, e a cotação sai de lá.
  cada("[data-gerar]", (p) => (temDadosNovos(p) ? conferir(p) : gerar(p)));
  cada("[data-ver]", conferir);
  cada("[data-chamar]", chamar);
  cada("[data-anotar]", (p) => anotar(p, { rota: "/api/site", quemVe: "a equipe vê", recarregar: carregarSite }));
  cada("[data-liberar]", (p) => confirmarSeparado(p, "/api/site", carregarSite));
  cada("[data-vender]", (p) => vender(p, () => carregarSite()));
  cada("[data-excluir]", excluir);
}

export function iniciarSite() {
  $("#site-busca").addEventListener("input", () => { pagina = 1; desenhar(); });
  $("#site-mes").onchange = () => { mes = $("#site-mes").value; pagina = 1; desenhar(); };
  $("#site-filtro").onchange = () => { filtro = $("#site-filtro").value; pagina = 1; desenhar(); };
  $("#site-por-pagina").onchange = () => { porPagina = Number($("#site-por-pagina").value) || 10; guardarPorPagina(CHAVE_POR_PAGINA, porPagina); pagina = 1; desenhar(); };
  $("#site-excel").onclick = () => baixarLeads({ leads: naLista, rota: "/api/site", nome: "Leads do site", mes, origem: (p) => origemSemVendedor(p) || "Página do site", equipe: true });
  $("#site-limpar").onclick = () => { $("#site-busca").value = ""; filtro = "todos"; pagina = 1; desenhar(); };
  travarFone($("#site-e-fone"));
  $("#site-empresa").addEventListener("input", () => { $("#site-empresa").dataset.alterado = "1"; });
  $("#site-empresa").onsubmit = salvarEmpresa;
  $("#site-desligar").onclick = () => porNoAr(false);
  $("#site-ligar").onclick = () => porNoAr(true);
  iniciarAvaliacoes();
  avisoNoZap.iniciar();
  $("#site-copiar").innerHTML = `${icone("link")}<span>Copiar link</span>`;
  $("#site-copiar").onclick = async () => {
    try { await navigator.clipboard.writeText($("#site-link").value); avisoCentral("Link copiado"); } catch { $("#site-link").select(); toast("Não deu para copiar sozinho: use Ctrl+C."); }
  };
  addEventListener("hashchange", () => { if (location.hash === "#site") carregarSite(); });
  atualizarSozinha({ tela: "site", carregar: (podeMostrar) => carregarSite({ automatico: true, podeMostrar }) });
}
