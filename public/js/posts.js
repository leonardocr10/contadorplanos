// Tela "Leads Instagram": o vendedor gera um link para cada post e publica por conta própria no Instagram. Quem pede
// cotação por esse link vira lead dele, e só ele vê (LGPD). Também tem um link fixo para a bio.
import { fmtFone } from "./calculo.js";
import { $, api, avisoCentral, esc, pode, toast } from "./estado.js";
import { abrirPedidoDoSite } from "./cotacao.js";
import { linkConversaDireta } from "./mensagem.js";
import { SITUACOES, cidade, contratacao, diaHora, dicaDaSituacao, pessoas, podeVender, situacao, vender, ver } from "./leads.js";
import { atualizarSozinha } from "./atualizacao.js";
import { normalizar } from "./filtro-select.js";
import { botaoIcone, cabecalho, confirmar, desenharCards, desenharPaginacao, desenharSeletorDeMes, doisNomes, guardarPorPagina, icone, lerPorPagina, mesLocal, ordenarPor, paginar, proximaOrdem } from "./grade.js";

// O que mostrar na lista de links.
const FILTROS = [
  { chave: "com-leads", rotulo: "Com leads", tem: (p) => p.leads > 0 },
  { chave: "sem-leads", rotulo: "Sem leads", tem: (p) => !p.leads },
  { chave: "com-vendas", rotulo: "Com vendas", tem: (p) => p.vendidos > 0 },
];
const COLUNAS = [
  { campo: "titulo", rotulo: "Post", valor: (p) => normalizar(p.titulo) },
  { campo: "criado", rotulo: "Criado em", valor: (p) => p.criadoEm, desc: true },
  { campo: "visitas", rotulo: "Visitas", valor: (p) => p.visitas, desc: true },
  { campo: "comecaram", rotulo: "Começaram", valor: (p) => p.comecaram, desc: true },
  { campo: "leads", rotulo: "Leads", valor: (p) => p.leads, desc: true },
  { campo: "vendas", rotulo: "Vendas", valor: (p) => p.vendidos, desc: true },
  { campo: "link", rotulo: "Link", valor: (p) => p.codigo },
];
const COLUNAS_LEADS = [
  { campo: "cliente", rotulo: "Cliente", valor: (l) => normalizar(l.cliente) },
  { campo: "recebido", rotulo: "Recebido", valor: (l) => l.criadoEm, desc: true },
  { campo: "origem", rotulo: "Veio de", valor: (l) => normalizar(origem(l)) },
  { campo: "cidade", rotulo: "Cidade", valor: (l) => normalizar(cidade(l)) },
  { campo: "contratacao", rotulo: "Contratação", valor: (l) => normalizar(contratacao(l)) },
  { campo: "pessoas", rotulo: "Idades", valor: (l) => l.nascimentos.length, desc: true },
  { campo: "situacao", rotulo: "Situação", valor: (l) => SITUACOES.indexOf(situacao(l)) },
];
const PP_LINKS = "cotador.posts.porPagina", PP_LEADS = "cotador.posts.leads.porPagina";
let dados = null, erro = null;
const links = { filtro: "todos", mes: "todos", ordem: { campo: "criado", dir: "desc" }, pagina: 1, porPagina: lerPorPagina(PP_LINKS) };
const doLead = { filtro: "todos", origem: "todos", mes: "todos", ordem: { campo: "recebido", dir: "desc" }, pagina: 1, porPagina: lerPorPagina(PP_LEADS) };
// De onde veio o lead, para o filtro: um link, a bio ou um link que já foi excluído.
const chaveDaOrigem = (l) => (l.postBio ? "bio" : l.postTitulo ? l.postId : "excluido");
function opcoesDo(sel, html, valor) {
  if (sel.dataset.opcoes !== html) { sel.innerHTML = html; sel.dataset.opcoes = html; }
  sel.value = valor;
}

const dia = (iso) => new Date(iso).toLocaleDateString("pt-BR");
const origem = (l) => (l.postBio ? "Link da bio" : l.postTitulo || "Link excluído");
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

async function copiar(texto, aviso) {
  try {
    await navigator.clipboard.writeText(texto);
    avisoCentral(aviso);
  } catch {
    toast("Não deu para copiar sozinho: selecione o texto e use Ctrl+C.", "erro");
  }
}

// Número ao lado do menu: leads dos posts que ninguém atendeu ainda.
function selo() {
  const s = $("#posts-selo");
  if (!s || !dados) return;
  const n = dados.leads.filter((l) => l.situacao === "novo").length;
  s.textContent = n > 99 ? "99+" : n;
  s.hidden = !n;
}

export async function carregarPosts({ automatico = false, podeMostrar = () => true } = {}) {
  if (!pode("posts")) return;
  try {
    const novos = await api("/api/posts", { automatico });
    if (!podeMostrar()) return;
    dados = novos;
    erro = null;
  } catch (e) {
    erro = e.message;
  }
  selo();
  desenhar();
}

/* ---------- janela do link: novo ou editar (nome e para quem é) ---------- */
function janelaDoPost(post = null) {
  const novo = !post, nome = novo ? "Gerar link" : "Editar link";
  // Um link novo começa sem escolha, para a pessoa decidir. Os de antes perguntam ao cliente: valem para os dois.
  const chave = (tipo, titulo, texto) => `<label class="ed-chave"><input type="checkbox" data-formulario="${tipo}" ${!novo && (!post.formulario || post.formulario === tipo) ? "checked" : ""}><span class="rg-trilho"></span><span class="ed-chave-texto"><b>${titulo}</b><small>${texto}</small></span></label>`;
  const dlg = document.createElement("dialog");
  dlg.className = "men-modal pst-janela";
  dlg.setAttribute("aria-label", nome);
  dlg.innerHTML = `<header class="men-modal-topo"><h2>${nome}</h2><button class="gaveta-fechar" type="button" data-fechar aria-label="Fechar">×</button></header>
    <form class="men-modal-corpo pst-form" id="pst-form" novalidate>
      <div class="field"><label for="pst-titulo">Nome do post (só para você)</label><input id="pst-titulo" type="text" maxlength="120" autocomplete="off" placeholder="Ex.: Promoção MEI de janeiro" value="${esc(post?.titulo ?? "")}"></div>
      <div class="field" role="group" aria-labelledby="pst-para"><label id="pst-para">Para quem é o formulário</label>
        <div class="pst-chaves">${chave("PF", "Pessoa física", "Contratação no CPF")}${chave("CNPJ", "CNPJ", "Empresa ou MEI")}</div>
        <p class="note" id="pst-para-nota" aria-live="polite"></p></div>
      <p class="note" style="margin:0">Use o link no adesivo de link dos stories. Na legenda do feed o Instagram não deixa o link abrir: ali, use o link da bio.</p>
    </form>
    <footer class="men-modal-rodape"><button class="btn" type="button" data-fechar>Cancelar</button><button class="btn primary" type="submit" form="pst-form" data-salvar>${novo ? "Gerar link" : "Salvar"}</button></footer>`;
  const fechar = () => { if (dlg.open) dlg.close(); dlg.remove(); };
  dlg.querySelectorAll("[data-fechar]").forEach((b) => (b.onclick = fechar));
  dlg.addEventListener("close", fechar);
  const salvar = dlg.querySelector("[data-salvar]"), campo = dlg.querySelector("#pst-titulo");
  const chaves = [...dlg.querySelectorAll("[data-formulario]")], escolhidos = () => chaves.filter((c) => c.checked).map((c) => c.dataset.formulario);
  const explicar = () => {
    const e = escolhidos();
    dlg.querySelector("#pst-para-nota").textContent = !e.length ? "Escolha uma das opções, ou as duas." : e.length === 2 ? "O formulário pergunta ao cliente se é para ele ou para a empresa." : e[0] === "PF" ? "O formulário já abre para pessoa física, sem perguntar." : "O formulário já abre para empresa, perguntando se é MEI ou outra.";
  };
  chaves.forEach((c) => (c.onchange = explicar));
  explicar();
  dlg.querySelector("form").onsubmit = async (e) => {
    e.preventDefault();
    const titulo = campo.value.trim();
    if (!titulo) { toast("Dê um nome para o link, para saber de onde veio cada lead.", "erro"); campo.focus(); return; }
    const para = escolhidos();
    if (!para.length) { toast("Escolha se o link é para pessoa física ou CNPJ.", "erro"); chaves[0].focus(); return; }
    salvar.disabled = true;
    try {
      await api(novo ? "/api/posts" : `/api/posts/${encodeURIComponent(post.id)}`, { metodo: novo ? "POST" : "PUT", json: { titulo, formulario: para.length === 2 ? "" : para[0] } });
      fechar();
      if (novo) limparLinks(); // o link novo aparece mesmo que houvesse filtro
      avisoCentral(novo ? "Link gerado: é só copiar" : "Link salvo");
      await carregarPosts();
    } catch (erroDoEnvio) {
      toast(erroDoEnvio.message, "erro");
      salvar.disabled = false;
    }
  };
  document.body.append(dlg);
  dlg.showModal();
  campo.focus();
}

async function excluirPost(p) {
  const texto = `O link <b>${esc(p.titulo || "sem nome")}</b> sai do sistema e para de mandar leads para você. Os leads que ele já trouxe continuam na sua lista.`;
  if (!(await confirmar({ titulo: "Excluir o link?", texto, botao: "Excluir", perigo: true }))) return;
  try {
    await api(`/api/posts/${encodeURIComponent(p.id)}`, { metodo: "DELETE" });
    avisoCentral("Link excluído");
  } catch (e) {
    toast(e.message, "erro");
  }
  await carregarPosts();
}

/* ---------- leads ---------- */
async function gerar(l) {
  try {
    const atual = await api(`/api/posts/leads/${encodeURIComponent(l.id)}/atender`, { metodo: "POST", json: {} });
    await abrirPedidoDoSite(atual);
  } catch (e) {
    toast(e.message, "erro");
    carregarPosts();
  }
}

async function excluirLead(l) {
  if (!(await confirmar({ titulo: "Excluir o lead?", texto: `O pedido de <b>${esc(l.cliente)}</b> sai da sua lista e não volta. Uma cotação já feita continua no Histórico.`, botao: "Excluir", perigo: true }))) return;
  try {
    await api(`/api/posts/leads/${encodeURIComponent(l.id)}`, { metodo: "DELETE" });
    avisoCentral("Lead excluído");
  } catch (e) {
    toast(e.message, "erro");
  }
  await carregarPosts();
}

/* ---------- desenho ---------- */
const dicaDasVisitas = (p) => `Aparelhos em que o formulário abriu. Cada um conta uma vez; robôs não contam, nem quem está com o sistema aberto no navegador, a não ser que envie o pedido.${p.visitasAntigas ? `\nContagem antiga, com repetições e robôs: ${p.visitasAntigas}` : ""}`;
const DICA_COMECARAM = "Quantos começaram a preencher o formulário";
const numeros = (p) => `<span class="pst-numeros"><span title="${dicaDasVisitas(p)}">${plural(p.visitas, "visita", "visitas")}</span><span title="${DICA_COMECARAM}">${plural(p.comecaram, "começou", "começaram")}</span><span class="pst-n-leads">${plural(p.leads, "lead", "leads")}</span><span>${plural(p.vendidos, "venda", "vendas")}</span></span>`;
const campoDoLink = (p) => (p.link
  ? `<div class="pst-link"><input type="text" readonly value="${esc(p.link)}" aria-label="Link do post"><button type="button" class="btn" data-copiar-link>${icone("link")}<span>Copiar link</span></button></div>`
  : "");

const PARA_QUEM = {
  PF: { nome: "PF", dica: "O formulário abre para pessoa física" },
  CNPJ: { nome: "CNPJ", dica: "O formulário abre para empresa" },
  "": { nome: "PF e CNPJ", dica: "O formulário pergunta se é para a pessoa ou para a empresa" },
};
function linhaDoLink(p) {
  const edita = pode("posts", "editar");
  return `<tr class="grade-linha" data-id="${esc(p.id)}">
    <td><div class="pst-nome"><span class="grade-nome" title="${esc(p.titulo)}">${esc(p.titulo || "Post sem nome")}</span><span class="pst-para" title="${PARA_QUEM[p.formulario].dica}">${PARA_QUEM[p.formulario].nome}</span></div></td>
    <td class="grade-data">${dia(p.criadoEm)}</td>
    <td title="${dicaDasVisitas(p)}">${p.visitas}</td>
    <td title="${DICA_COMECARAM}">${p.comecaram}</td>
    <td>${p.leads}</td>
    <td>${p.vendidos}</td>
    <td><span class="pst-url" title="${esc(p.link)}">${esc(p.link || "Link da internet desligado")}</span></td>
    <td><div class="grade-acoes">
      ${p.link ? `<button type="button" class="btn pst-copiar" data-copiar-link title="Copiar link" aria-label="Copiar link">${icone("link")}<span>Copiar link</span></button>` : ""}
      ${edita ? botaoIcone("editar", "Editar link", { atributos: "data-editar" }) + botaoIcone("excluir", "Excluir o link", { atributos: "data-excluir" }) : ""}
    </div></td>
  </tr>`;
}

function desenharLeads() {
  const box = $("#pst-leads"), total = dados.leads.length;
  // O mês (de quando o lead chegou) vale para os cards, os filtros e a lista.
  doLead.mes = desenharSeletorDeMes($("#pst-l-mes"), dados.leads.map((l) => mesLocal(l.criadoEm)), doLead.mes, "todos");
  $("#pst-l-limpar-mes").disabled = doLead.mes === "todos";
  const leads = dados.leads.filter((l) => doLead.mes === "todos" || mesLocal(l.criadoEm) === doLead.mes);
  const nav = $("#pst-l-paginas"), quantos = (chave) => leads.filter((l) => l.situacao === chave).length;
  $("#pst-leads-conta").textContent = `${doLead.mes === "todos" ? "" : `${leads.length} de `}${plural(total, "lead", "leads")}`;
  desenharCards($("#pst-cards"), SITUACOES.map((s) => ({ ...s, qtd: quantos(s.chave) })), doLead.filtro, (chave) => { doLead.filtro = chave; doLead.pagina = 1; desenharLeads(); });
  $("#pst-l-filtros").hidden = !total;
  if (!total) { nav.innerHTML = ""; box.innerHTML = `<div class="status">Nenhum lead ainda. Quando alguém pedir cotação pelo link de um post seu, o pedido aparece aqui.</div>`; return; }
  const origens = new Map();
  for (const l of leads) {
    const o = origens.get(chaveDaOrigem(l)) ?? { nome: origem(l), n: 0 };
    o.n++;
    origens.set(chaveDaOrigem(l), o);
  }
  if (!origens.has(doLead.origem)) doLead.origem = "todos";
  opcoesDo($("#pst-l-origem"), `<option value="todos" data-icone="todos">Todos os links</option><optgroup label="Links">${[...origens].map(([chave, o]) => `<option value="${esc(chave)}" data-selo="${o.n}">${esc(o.nome)}</option>`).join("")}</optgroup>`, doLead.origem);
  opcoesDo($("#pst-l-filtro"), `<option value="todos" data-icone="todos">Todas as situações</option><optgroup label="Situações">${SITUACOES.map((s) => `<option value="${s.chave}" data-selo="${quantos(s.chave)}">${s.rotulo}</option>`).join("")}</optgroup>`, doLead.filtro);
  $("#pst-l-por-pagina").value = String(doLead.porPagina);
  const q = $("#pst-l-busca").value.trim(), qn = normalizar(q), qd = q.replace(/\D/g, "");
  $("#pst-l-limpar").disabled = doLead.filtro === "todos" && doLead.origem === "todos" && !q;
  const filtrados = leads.filter((l) => (doLead.filtro === "todos" || l.situacao === doLead.filtro) && (doLead.origem === "todos" || chaveDaOrigem(l) === doLead.origem)
    && (!q || (qd.length >= 3 && l.fone.includes(qd)) || normalizar(`${l.cliente} ${cidade(l)}`).includes(qn)));
  const pag = paginar(ordenarPor(filtrados, COLUNAS_LEADS, doLead.ordem, (a, b) => b.criadoEm.localeCompare(a.criadoEm)), doLead.pagina, doLead.porPagina), lista = pag.itens;
  doLead.pagina = pag.pagina;
  desenharPaginacao(nav, pag, ["lead", "leads"], (n) => { doLead.pagina = n; desenharLeads(); box.scrollIntoView({ block: "nearest" }); });
  if (!lista.length) { box.innerHTML = `<div class="status">Nenhum lead encontrado com esses filtros.</div>`; return; }
  const podeGerar = pode("posts", "editar") && pode("cotacao", "editar");
  box.innerHTML = `<div class="grade-rolagem"><table class="grade-tabela grade-site pst-tabela">${cabecalho(COLUNAS_LEADS, doLead.ordem)}<tbody>${lista.map((l) => {
    const s = situacao(l), ps = pessoas(l), vendido = l.situacao === "vendido";
    return `<tr class="grade-linha" data-id="${esc(l.id)}">
      <td><div class="site-cliente"><span class="grade-nome" title="${esc(l.cliente)}">${esc(doisNomes(l.cliente))}</span><small class="site-fone">${esc(fmtFone(l.fone))}</small></div></td>
      <td class="grade-data">${esc(diaHora(l.criadoEm))}</td>
      <td><span class="pst-origem" title="${esc(origem(l))}">${esc(origem(l))}</span></td>
      <td class="pst-cidade">${esc(cidade(l))}</td>
      <td class="pst-contratacao">${contratacao(l)}</td>
      <td title="${esc(ps.map((x) => x.data).join("\n"))}">${esc(ps.map((x) => x.idade).join(", "))}</td>
      <td><span><span class="pill ${s.classe}" title="${esc(dicaDaSituacao(l))}">${s.um}</span></span></td>
      <td><div class="grade-acoes">
        ${podeGerar ? `<button type="button" class="btn primary site-gerar" data-gerar>${l.situacao === "novo" ? "Gerar cotação" : "Gerar de novo"}</button>` : ""}
        ${botaoIcone("ver", "Ver o pedido completo", { atributos: "data-ver" })}
        ${podeVender() ? botaoIcone("contrato", vendido ? "Já vendido" : l.minhaCotacao ? "Vendeu? Marcar como vendido (cadastra em Contratos Vendidos)" : "Marcar como vendido: gere a cotação primeiro", { atributos: `data-vender${vendido ? " disabled" : ""}`, classe: vendido ? "feito" : "" }) : ""}
        ${botaoIcone("whatsapp", "Abrir conversa no WhatsApp", { href: linkConversaDireta(l.fone, "", navigator.userAgent) })}
        ${pode("posts", "editar") ? botaoIcone("excluir", "Excluir o lead", { atributos: "data-excluir-lead" }) : ""}
      </div></td>
    </tr>`;
  }).join("")}</tbody></table></div>`;
  const cada = (seletor, fazer) => box.querySelectorAll(seletor).forEach((b) => (b.onclick = () => fazer(leads.find((l) => l.id === b.closest("[data-id]").dataset.id))));
  cada("[data-gerar]", gerar);
  cada("[data-ver]", (l) => ver(l, { nome: "Lead do Instagram", gerar: podeGerar ? gerar : null, origem: origem(l) }));
  cada("[data-vender]", (l) => vender(l, () => carregarPosts()));
  cada("[data-excluir-lead]", excluirLead);
  box.querySelectorAll("[data-ordem]").forEach((b) => (b.onclick = () => { doLead.ordem = proximaOrdem(doLead.ordem, b.dataset.ordem, COLUNAS_LEADS); doLead.pagina = 1; desenharLeads(); }));
}

function desenharLinks() {
  const lista = $("#pst-lista"), nav = $("#pst-paginas"), posts = dados.posts;
  $("#pst-filtros").hidden = !posts.length;
  if (!posts.length) {
    nav.innerHTML = "";
    lista.innerHTML = `<div class="status">Nenhum link ainda. Clique em <b>Gerar link</b> para criar o link do post que você vai publicar.</div>`;
    return;
  }
  // O mês (de quando o link foi criado) vale para a lista e para os números do filtro ao lado.
  links.mes = desenharSeletorDeMes($("#pst-mes"), posts.map((p) => mesLocal(p.criadoEm)), links.mes, "todos");
  const doMes = posts.filter((p) => links.mes === "todos" || mesLocal(p.criadoEm) === links.mes);
  opcoesDo($("#pst-filtro"), `<option value="todos" data-icone="todos">Todos os links</option><optgroup label="Resultado">${FILTROS.map((f) => `<option value="${f.chave}" data-selo="${doMes.filter(f.tem).length}">${f.rotulo}</option>`).join("")}</optgroup>`, links.filtro);
  $("#pst-por-pagina").value = String(links.porPagina);
  const q = normalizar($("#pst-busca").value.trim()), f = FILTROS.find((x) => x.chave === links.filtro);
  $("#pst-limpar").disabled = !q && !f && links.mes === "todos";
  const filtrados = doMes.filter((p) => (!f || f.tem(p)) && (!q || normalizar(`${p.titulo} ${p.codigo}`).includes(q)));
  const pag = paginar(ordenarPor(filtrados, COLUNAS, links.ordem, (a, b) => b.criadoEm.localeCompare(a.criadoEm)), links.pagina, links.porPagina);
  links.pagina = pag.pagina;
  lista.innerHTML = pag.quantos ? `<div class="grade-rolagem"><table class="grade-tabela pst-tabela-links">${cabecalho(COLUNAS, links.ordem)}<tbody>${pag.itens.map(linhaDoLink).join("")}</tbody></table></div>` : `<div class="status">Nenhum link encontrado com esses filtros.</div>`;
  desenharPaginacao(nav, pag, ["link", "links"], (n) => { links.pagina = n; desenharLinks(); lista.scrollIntoView({ block: "nearest" }); });
  lista.querySelectorAll("[data-ordem]").forEach((b) => (b.onclick = () => { links.ordem = proximaOrdem(links.ordem, b.dataset.ordem, COLUNAS); links.pagina = 1; desenharLinks(); }));
  lista.querySelectorAll("tr[data-id]").forEach((c) => {
    const p = posts.find((x) => x.id === c.dataset.id);
    c.querySelector("[data-copiar-link]")?.addEventListener("click", () => copiar(p.link, "Link copiado"));
    c.querySelector("[data-editar]")?.addEventListener("click", () => janelaDoPost(p));
    c.querySelector("[data-excluir]")?.addEventListener("click", () => excluirPost(p));
  });
}

function desenhar() {
  const lista = $("#pst-lista");
  if (!dados) { lista.innerHTML = `<div class="status">${erro ? esc(erro) : "Carregando os links…"}</div>`; return; }
  const aviso = $("#pst-aviso");
  aviso.textContent = !dados.temLink ? "O link da internet do sistema não está ligado: os links dos posts só aparecem quando ele estiver. Fale com o administrador."
    : !dados.noAr ? "A página do site está fora do ar: quem abrir o link cai no login da equipe. Peça ao administrador para colocar a página no ar em Leads Site." : "";
  aviso.hidden = !aviso.textContent;
  const bio = dados.bio;
  $("#pst-bio").innerHTML = `<b>Seu link para a bio do Instagram</b><span class="note" title="Os leads dele também são seus.">Fixo, vale para sempre</span>${numeros(bio)}${campoDoLink(bio)}`;
  $("#pst-bio").hidden = !bio.link;
  $("#pst-bio").querySelector("[data-copiar-link]")?.addEventListener("click", () => copiar(bio.link, "Link da bio copiado"));
  desenharLinks();
  desenharLeads();
}

const limparLinks = () => { $("#pst-busca").value = ""; links.filtro = links.mes = "todos"; links.pagina = 1; };

export function iniciarPosts() {
  $("#pst-busca").addEventListener("input", () => { links.pagina = 1; desenharLinks(); });
  $("#pst-mes").onchange = (e) => { links.mes = e.target.value; links.pagina = 1; desenharLinks(); };
  $("#pst-filtro").onchange = (e) => { links.filtro = e.target.value; links.pagina = 1; desenharLinks(); };
  $("#pst-por-pagina").onchange = (e) => { links.porPagina = Number(e.target.value) || 10; guardarPorPagina(PP_LINKS, links.porPagina); links.pagina = 1; desenharLinks(); };
  $("#pst-limpar").onclick = () => { limparLinks(); desenharLinks(); };
  $("#pst-l-busca").addEventListener("input", () => { doLead.pagina = 1; desenharLeads(); });
  $("#pst-l-mes").onchange = (e) => { doLead.mes = e.target.value; doLead.pagina = 1; desenharLeads(); };
  $("#pst-l-origem").onchange = (e) => { doLead.origem = e.target.value; doLead.pagina = 1; desenharLeads(); };
  $("#pst-l-filtro").onchange = (e) => { doLead.filtro = e.target.value; doLead.pagina = 1; desenharLeads(); };
  $("#pst-l-por-pagina").onchange = (e) => { doLead.porPagina = Number(e.target.value) || 10; guardarPorPagina(PP_LEADS, doLead.porPagina); doLead.pagina = 1; desenharLeads(); };
  $("#pst-l-limpar").onclick = () => { $("#pst-l-busca").value = ""; doLead.filtro = doLead.origem = "todos"; doLead.pagina = 1; desenharLeads(); };
  $("#pst-novo").onclick = () => janelaDoPost();
  addEventListener("hashchange", () => { if (location.hash === "#posts") carregarPosts(); });
  atualizarSozinha({ tela: "posts", carregar: (podeMostrar) => carregarPosts({ automatico: true, podeMostrar }) });
}
