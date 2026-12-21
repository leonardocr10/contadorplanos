// Tela "Leads Site" (antes Cotações do Site): os pedidos que os clientes fizeram na página do site. A fila é da equipe: quem tem a tela vê
// todos. "Gerar cotação" abre a Nova Cotação já preenchida, e quem gerou fica com o pedido.
import { fmtFone } from "./calculo.js";
import { $, api, avisoCentral, eAdmin, esc, pode, toast } from "./estado.js";
import { abrirPedidoDoSite } from "./cotacao.js";
import { abrirVenda } from "./historico.js";
import { linkConversaDireta } from "./mensagem.js";
import { travarFone } from "./fone.js";
import { normalizar } from "./filtro-select.js";
import { atualizarSozinha } from "./atualizacao.js";
import { hojeLocal } from "./mensalidade.js";
import { lerNascimento, textoDaIdade } from "./nascimento.js";
import { botaoIcone, cabecalho, confirmar, desenharCards, desenharPaginacao, desenharSeletorDeMes, doisNomes, guardarPorPagina, icone, lerPorPagina, mesLocal, ordenarPor, paginar, proximaOrdem } from "./grade.js";

const SITUACOES = [
  { chave: "novo", rotulo: "Novos", um: "Novo", classe: "st-neg", explicacao: "Ninguém da equipe gerou a cotação ainda." },
  { chave: "atendimento", rotulo: "Em atendimento", um: "Em atendimento", classe: "st-env", explicacao: "Alguém abriu o pedido para gerar a cotação, mas ela ainda não foi salva." },
  { chave: "cotado", rotulo: "Cotados", um: "Cotado", classe: "st-ok", explicacao: "Quem atendeu já salvou a cotação deste cliente." },
  { chave: "vendido", rotulo: "Vendidos", um: "Vendido", classe: "st-vend", explicacao: "Uma cotação deste WhatsApp, feita depois do pedido, ficou como Vendida." },
];
const MODELOS = [
  { n: 1, nome: "Passo a passo", texto: "Uma pergunta por tela" },
  { n: 2, nome: "Página completa", texto: "Apresentação, operadoras e dúvidas" },
  { n: 3, nome: "Pedido ao lado", texto: "O pedido se preenche enquanto o cliente responde" },
  { n: 4, nome: "Essencial", texto: "Uma pergunta por vez num cartão, com a apresentação ao lado" },
];
const situacao = (p) => SITUACOES.find((s) => s.chave === p.situacao);
const cidade = (p) => (p.uf ? `${p.municipio} - ${p.uf}` : p.municipio);
const contratacao = (p) => (p.tipo === "PF" ? "Pessoa física" : p.empresa === "MEI" ? "CNPJ (MEI)" : "CNPJ");
const pessoas = (p) => p.nascimentos.map((data) => ({ data, idade: lerNascimento(data, hojeLocal()).idade }));
const diaHora = (iso) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

const COLUNAS = [
  { campo: "cliente", rotulo: "Cliente", valor: (p) => normalizar(p.cliente) },
  { campo: "recebido", rotulo: "Recebido", valor: (p) => p.criadoEm, desc: true },
  { campo: "cidade", rotulo: "Cidade", valor: (p) => normalizar(cidade(p)) },
  { campo: "pessoas", rotulo: "Idades", valor: (p) => p.nascimentos.length, desc: true },
  { campo: "situacao", rotulo: "Situação", valor: (p) => SITUACOES.indexOf(situacao(p)) },
];
const CHAVE_POR_PAGINA = "cotador.site.porPagina";
let dados = null, erro = null, filtro = "todos", mes = "todos", pagina = 1, ordem = { campo: "recebido", dir: "desc" }, porPagina = lerPorPagina(CHAVE_POR_PAGINA);

// Número ao lado de Leads Site, no menu: pedidos que aguardam atendimento.
export function seloDoSite(n) {
  const selo = $("#site-selo");
  if (!selo || !Number.isInteger(n)) return;
  selo.textContent = n > 99 ? "99+" : n;
  selo.hidden = !n;
}

export async function carregarSite({ automatico = false, podeMostrar = () => true } = {}) {
  if (!pode("site")) return;
  try {
    const novos = await api("/api/site", { automatico });
    if (!podeMostrar()) return;
    dados = novos;
    erro = null;
    seloDoSite(dados.itens.filter((p) => p.situacao === "novo").length);
  } catch (e) {
    erro = e.message;
  }
  desenhar();
}

/* ---------- ações ---------- */
async function gerar(p, assumir = false) {
  try {
    const atual = await api(`/api/site/${encodeURIComponent(p.id)}/atender`, { metodo: "POST", json: { assumir } });
    await abrirPedidoDoSite(atual);
  } catch (e) {
    if (e.codigo !== "em_atendimento") { toast(e.message, "erro"); carregarSite(); return; }
    if (await confirmar({ titulo: "Assumir este pedido?", texto: `${esc(e.message)} Se continuar, o pedido passa para você.`, botao: "Assumir pedido" })) await gerar(p, true);
  }
}

async function excluir(p) {
  if (!(await confirmar({ titulo: "Excluir o pedido?", texto: `O pedido de <b>${esc(p.cliente)}</b> sai da lista de toda a equipe e não volta. Uma cotação já feita continua no Histórico.`, botao: "Excluir", perigo: true }))) return;
  try {
    await api(`/api/site/${encodeURIComponent(p.id)}`, { metodo: "DELETE" });
    avisoCentral("Pedido excluído");
  } catch (e) {
    toast(e.message, "erro");
  }
  await carregarSite();
}

// Marcar como vendido: abre a mesma venda do Histórico com a última cotação do próprio login para este WhatsApp.
// A cotação fica Vendida e o cliente entra em Contratos Vendidos; o pedido passa a Vendido por causa dela.
const podeVender = () => pode("historico", "editar") && pode("contratos", "editar");
async function vender(p) {
  if (!p.minhaCotacao) {
    toast("Gere a cotação deste cliente primeiro: a venda sai de uma cotação sua para este WhatsApp.", "erro");
    return;
  }
  try {
    const h = await api(`/api/cotacoes/${encodeURIComponent(p.minhaCotacao)}`);
    if (h.emContratos) { toast("Este cliente já está em Contratos Vendidos. Marque a cotação como Vendida no Histórico.", "erro"); return; }
    abrirVenda(h, () => {}, () => carregarSite());
  } catch (e) {
    toast(e.message, "erro");
  }
}

function ver(p) {
  const dlg = document.createElement("dialog");
  dlg.className = "men-modal cli-editar";
  dlg.setAttribute("aria-label", "Pedido do site");
  const linhas = [
    ["Recebido", diaHora(p.criadoEm)], ["WhatsApp", fmtFone(p.fone)], ["Cidade", `${cidade(p)}${p.uf ? "" : " (fora da lista de cidades com plano)"}`],
    ["Contratação", p.tipo === "PF" ? "Pessoa física" : `CNPJ: ${p.empresa}`],
    ["Pessoas", pessoas(p).map((x) => `${x.data} (${textoDaIdade(x.idade)})`).join("\n")],
    ["Quarto", p.acomodacao], ["Profissão", p.profissao], ["Hospital ou operadora", p.preferencia],
    ["Situação", `${situacao(p).um}${p.atendente ? `, com ${p.atendente} desde ${diaHora(p.atendidoEm)}` : ""}`],
  ].filter(([, v]) => v);
  dlg.innerHTML = `<header class="men-modal-topo"><h2>${esc(p.cliente)}</h2><button class="gaveta-fechar" type="button" data-nao aria-label="Fechar">×</button></header>
    <div class="men-modal-corpo"><dl class="site-dados">${linhas.map(([n, v]) => `<div><dt>${n}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl></div>
    <footer class="men-modal-rodape"><button class="btn" type="button" data-nao>Fechar</button>${podeGerar() ? '<button class="btn primary" type="button" data-sim>Gerar cotação</button>' : ""}</footer>`;
  const fechar = () => { if (dlg.open) dlg.close(); dlg.remove(); };
  dlg.querySelectorAll("[data-nao]").forEach((b) => (b.onclick = fechar));
  dlg.addEventListener("close", fechar);
  if (podeGerar()) dlg.querySelector("[data-sim]").onclick = () => { fechar(); gerar(p); };
  document.body.append(dlg);
  dlg.showModal();
}

/* ---------- página do site (só o administrador escolhe o modelo) ---------- */
async function trocarModelo(modelo) {
  if (!modelo && !(await confirmar({ titulo: "Tirar a página do ar?", texto: "Os clientes param de conseguir pedir cotação pelo site. Os pedidos já recebidos continuam aqui.", botao: "Tirar do ar" }))) return;
  try {
    await api("/api/site/config", { metodo: "PUT", json: { modelo } });
    dados.modelo = modelo;
    desenhar();
    avisoCentral(modelo ? `Modelo ${modelo} no ar` : "Página fora do ar");
  } catch (e) {
    toast(e.message, "erro");
  }
}

function desenharPagina() {
  const { modelo, link } = dados, caixa = $("#site-pagina");
  caixa.hidden = !eAdmin();
  if (caixa.hidden) return;
  $("#site-resumo").textContent = modelo ? `No ar: modelo ${modelo}, ${MODELOS.find((m) => m.n === modelo).nome}` : "Fora do ar: escolha um modelo para começar a receber pedidos";
  $("#site-modelos").innerHTML = MODELOS.map((m) => `<div class="site-modelo"${m.n === modelo ? " data-ativo" : ""}><div><b>${m.n}. ${m.nome}</b><span class="note">${m.texto}</span></div>
    <div class="actions">${link ? `<a class="btn" href="${esc(`${link}/modelo/${m.n}`)}" target="_blank" rel="noopener">Ver</a>` : ""}${m.n === modelo ? '<span class="pill st-ok">No ar</span>' : `<button type="button" class="btn primary" data-modelo="${m.n}">Usar este</button>`}</div></div>`).join("");
  $("#site-modelos").querySelectorAll("[data-modelo]").forEach((b) => (b.onclick = () => trocarModelo(Number(b.dataset.modelo))));
  $("#site-no-ar").hidden = !modelo;
  $("#site-link").value = link;
  preencherEmpresa();
}

// Campos com o que está salvo; o que a pessoa digitou e ainda não salvou fica como está.
const CAMPOS = ["sobre", "fone", "email", "instagram", "horario", "endereco", "registro"];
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
  const s = situacao(p), ps = pessoas(p), idades = ps.map((x) => x.idade).join(", ");
  const acoes = [
    podeGerar() ? `<button type="button" class="btn primary site-gerar" data-gerar>${p.situacao === "novo" ? "Gerar cotação" : "Gerar de novo"}</button>` : "",
    podeVender() ? botaoIcone("contrato", p.situacao === "vendido" ? "Já vendido" : p.minhaCotacao ? "Vendeu? Marcar como vendido (cadastra em Contratos Vendidos)" : "Marcar como vendido: gere a cotação primeiro",
      { atributos: `data-vender${p.situacao === "vendido" ? " disabled" : ""}`, classe: p.situacao === "vendido" ? "feito" : "" }) : "",
    botaoIcone("ver", "Ver o pedido completo", { atributos: "data-ver" }),
    botaoIcone("whatsapp", "Abrir conversa no WhatsApp", { href: linkConversaDireta(p.fone, "", navigator.userAgent) }),
    pode("site", "editar") ? botaoIcone("excluir", "Excluir o pedido", { atributos: "data-excluir" }) : "",
  ].join("");
  return `<tr class="grade-linha" data-id="${esc(p.id)}">
    <td><div class="site-cliente"><span class="grade-nome" title="${esc(p.cliente)}">${esc(doisNomes(p.cliente))}</span><small class="site-fone">${esc(fmtFone(p.fone))}</small></div></td>
    <td class="grade-data">${esc(diaHora(p.criadoEm))}</td>
    <td>${esc(cidade(p))}</td>
    <td title="${esc([contratacao(p), ...ps.map((x) => x.data)].join("\n"))}">${esc(idades)}</td>
    <td><span><span class="pill ${s.classe}" title="${esc(p.atendente ? `Com ${p.atendente} desde ${diaHora(p.atendidoEm)}` : s.explicacao)}">${s.um}</span></span></td>
    <td><div class="grade-acoes">${acoes}</div></td>
  </tr>`;
}

function desenhar() {
  const box = $("#site-list");
  if (!dados) { box.innerHTML = `<div class="status">${erro ? esc(erro) : "Carregando os pedidos…"}</div>`; return; }
  desenharPagina();
  // O mês (de quando o pedido chegou) vale para os cards e a lista.
  mes = desenharSeletorDeMes($("#site-mes"), dados.itens.map((p) => mesLocal(p.criadoEm)), mes, "todos");
  $("#site-limpar-mes").disabled = mes === "todos";
  const itens = dados.itens.filter((p) => mes === "todos" || mesLocal(p.criadoEm) === mes), quantos = (chave) => itens.filter((p) => p.situacao === chave).length;
  const total = dados.itens.length;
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
    box.innerHTML = `<div class="status">${dados.modelo ? "Nenhum pedido ainda. Divulgue o link da página para começar a receber." : "Nenhum pedido ainda. A página do site está fora do ar."}</div>`;
    return;
  }
  const filtrados = itens.filter((p) => (filtro === "todos" || p.situacao === filtro) && (!q || (qd.length >= 3 && p.fone.includes(qd)) || normalizar(`${p.cliente} ${cidade(p)}`).includes(qn)));
  const pag = paginar(ordenarPor(filtrados, COLUNAS, ordem, (a, b) => b.criadoEm.localeCompare(a.criadoEm)), pagina, porPagina);
  pagina = pag.pagina;
  box.innerHTML = pag.quantos ? `<div class="grade-rolagem"><table class="grade-tabela grade-site">${cabecalho(COLUNAS, ordem)}<tbody>${pag.itens.map(linha).join("")}</tbody></table></div>` : `<div class="status">Nenhum pedido encontrado com esses filtros.</div>`;
  desenharPaginacao(nav, pag, ["pedido", "pedidos"], (n) => { pagina = n; desenhar(); box.scrollIntoView({ block: "nearest" }); });
  box.querySelectorAll("[data-ordem]").forEach((b) => (b.onclick = () => { ordem = proximaOrdem(ordem, b.dataset.ordem, COLUNAS); pagina = 1; desenhar(); }));
  const cada = (seletor, fazer) => box.querySelectorAll(seletor).forEach((b) => (b.onclick = () => fazer(itens.find((p) => p.id === b.closest("[data-id]").dataset.id))));
  cada("[data-gerar]", (p) => gerar(p));
  cada("[data-ver]", ver);
  cada("[data-vender]", vender);
  cada("[data-excluir]", excluir);
}

export function iniciarSite() {
  $("#site-busca").addEventListener("input", () => { pagina = 1; desenhar(); });
  $("#site-mes").onchange = () => { mes = $("#site-mes").value; pagina = 1; desenhar(); };
  $("#site-filtro").onchange = () => { filtro = $("#site-filtro").value; pagina = 1; desenhar(); };
  $("#site-por-pagina").onchange = () => { porPagina = Number($("#site-por-pagina").value) || 10; guardarPorPagina(CHAVE_POR_PAGINA, porPagina); pagina = 1; desenhar(); };
  $("#site-limpar").onclick = () => { $("#site-busca").value = ""; filtro = "todos"; pagina = 1; desenhar(); };
  travarFone($("#site-e-fone"));
  $("#site-empresa").addEventListener("input", () => { $("#site-empresa").dataset.alterado = "1"; });
  $("#site-empresa").onsubmit = salvarEmpresa;
  $("#site-desligar").onclick = () => trocarModelo(0);
  $("#site-copiar").innerHTML = `${icone("link")}<span>Copiar link</span>`;
  $("#site-copiar").onclick = async () => {
    try { await navigator.clipboard.writeText($("#site-link").value); avisoCentral("Link copiado"); } catch { $("#site-link").select(); toast("Não deu para copiar sozinho: use Ctrl+C."); }
  };
  addEventListener("hashchange", () => { if (location.hash === "#site") carregarSite(); });
  atualizarSozinha({ tela: "site", carregar: (podeMostrar) => carregarSite({ automatico: true, podeMostrar }) });
}
