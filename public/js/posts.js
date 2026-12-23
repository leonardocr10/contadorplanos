// Tela "Leads Instagram": o vendedor gera um link para cada post e publica por conta própria no Instagram. Quem pede
// cotação por esse link vira lead dele, e só ele vê (LGPD). Também tem um link fixo para a bio.
import { fmtFone } from "./calculo.js";
import { $, api, avisoCentral, eAdmin, esc, pode, toast } from "./estado.js";
import { abrirPedidoDoSite } from "./cotacao.js";
import { linkConversaDireta } from "./mensagem.js";
import { SITUACOES, anotar, avisoDeSeparados, baixarLeads, cidade, confirmarSeparado, contratacao, diaHora, dicaDaSituacao, idadesCurtas, marcaDeMenor, marcaDeRepetido, marcarSelo, mensagemDoLead, pessoas, podeVender, situacao, vender, ver } from "./leads.js";
import { HORARIO_DOS_LEADS, pedeAtencao, temDadosNovos } from "./lead-regras.js";
import { atualizarSozinha } from "./atualizacao.js";
import { normalizar } from "./filtro-select.js";
import { botaoIcone, cabecalho, confirmar, desenharCards, desenharPaginacao, desenharSeletorDeMes, doisNomes, guardarPorPagina, icone, lerPorPagina, mesLocal, nomeDoMes, ordenarPor, paginar, proximaOrdem } from "./grade.js";

// O que mostrar na lista de links.
const FILTROS = [
  { chave: "com-leads", rotulo: "Com leads", tem: (p) => p.leads > 0 },
  { chave: "sem-leads", rotulo: "Sem leads", tem: (p) => !p.leads },
  { chave: "com-vendas", rotulo: "Com vendas", tem: (p) => p.vendidos > 0 },
  { chave: "pausados", rotulo: "Pausados", tem: (p) => p.pausado },
];
// Os excluídos ficam só neste filtro: de lá dá para pausar ou restaurar.
const EXCLUIDOS = "excluidos";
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
  { campo: "recebido", rotulo: "Recebido", valor: (l) => l.recebidoEm, desc: true },
  { campo: "origem", rotulo: "Veio de", valor: (l) => normalizar(origem(l)) },
  { campo: "cidade", rotulo: "Cidade", valor: (l) => normalizar(cidade(l)) },
  { campo: "contratacao", rotulo: "Contratação", valor: (l) => normalizar(contratacao(l)) },
  { campo: "pessoas", rotulo: "Idades", valor: (l) => l.nascimentos.length, desc: true },
  { campo: "situacao", rotulo: "Situação", valor: (l) => SITUACOES.indexOf(situacao(l)) },
];
const PP_LINKS = "cotador.posts.porPagina", PP_LEADS = "cotador.posts.leads.porPagina";
// alvo: o que abrir quando a lista chegar (o lead de um aviso). destaque: a linha que fica marcada.
let dados = null, erro = null, vendoSeparados = false, naLista = [], alvo = "", destaque = "";
// mes: os números de cada link naquele mês; "todos", os do período inteiro.
const links = { filtro: "todos", mes: "todos", ordem: { campo: "criado", dir: "desc" }, pagina: 1, porPagina: lerPorPagina(PP_LINKS) };
const doLead = { filtro: "todos", origem: "todos", mes: "todos", ordem: { campo: "recebido", dir: "desc" }, pagina: 1, porPagina: lerPorPagina(PP_LEADS) };
// De onde veio o lead, para o filtro: um link, a bio, um lead repassado ou um link excluído de antes (sem o nome).
const chaveDaOrigem = (l) => (l.postBio ? "bio" : l.repassado ? "repassado" : l.postTitulo ? l.postId : "excluido");
function opcoesDo(sel, html, valor) {
  if (sel.dataset.opcoes !== html) { sel.innerHTML = html; sel.dataset.opcoes = html; }
  sel.value = valor;
}

const dia = (iso) => new Date(iso).toLocaleDateString("pt-BR");
const origem = (l) => (l.postBio ? "Link da bio" : l.repassado ? "Repassado pelo administrador" : l.postTitulo ? `${l.postTitulo}${l.postExcluido ? " (excluído)" : ""}` : "Link excluído");
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

async function copiar(texto, aviso) {
  try {
    await navigator.clipboard.writeText(texto);
    avisoCentral(aviso);
  } catch {
    toast("Não deu para copiar sozinho: selecione o texto e use Ctrl+C.", "erro");
  }
}

export async function carregarPosts({ automatico = false, podeMostrar = () => true } = {}) {
  if (!pode("posts")) return;
  try {
    const novos = await api("/api/posts", { automatico });
    if (!podeMostrar()) return;
    if (!automatico) destaque = "";
    dados = novos;
    erro = null;
    marcarSelo("#posts-selo", dados.leads.filter(pedeAtencao).length);
  } catch (e) {
    erro = e.message;
  }
  desenhar();
  carregarResumo(automatico);
  carregarAvisoNoZap(automatico);
  if (alvo && dados && !automatico) irAoAlvo();
}

// Do aviso no sino, ou do Início, direto para o lead, com a linha marcada. id: o do lead, "conferir" (os separados), "resumo" (o
// resultado por vendedor) ou outro, que só abre a lista.
export function abrirNoLead(id) {
  alvo = id;
  if (location.hash === "#posts") carregarPosts();
  else location.hash = "#posts";
}
function irAoAlvo() {
  const id = alvo, l = dados.leads.find((x) => x.id === id);
  alvo = "";
  if (id === "resumo") {
    $("#pst-resumo").open = true;
    $("#pst-resumo").scrollIntoView({ block: "start" });
    return;
  }
  if (id === "conferir" || l) {
    vendoSeparados = l ? l.suspeito : dados.leads.some((x) => x.suspeito);
    limparLeads();
    doLead.mes = "todos";
    destaque = l?.id ?? "";
    desenharLeads();
    if (l) { doLead.pagina = Math.floor(naLista.findIndex((x) => x.id === id) / doLead.porPagina) + 1; desenharLeads(); }
  } else if (id.startsWith("s")) toast("Este lead não está mais na lista.");
  const linha = $("#pst-leads .grade-novo");
  (linha ?? document.querySelector('.tela-titulo[data-tela="posts-leads"]').closest(".panel")).scrollIntoView({ block: linha ? "center" : "start" });
}

/* ---------- resultado por vendedor (só o administrador, só números) ---------- */
let resumo = null, mesDoResumo = "todos";
// Do pedido até o primeiro atendimento, na média: "12 min", "3 h 20 min", "2 dias".
function tempoMedio({ segundos, respondidos }) {
  if (!respondidos) return "—";
  const min = Math.round(segundos / respondidos / 60), h = Math.floor(min / 60);
  return min < 1 ? "menos de 1 min" : min < 60 ? `${min} min` : h < 48 ? `${h} h${min % 60 ? ` ${min % 60} min` : ""}` : `${Math.round(h / 24)} dias`;
}
async function carregarResumo(automatico = false) {
  const caixa = $("#pst-resumo");
  caixa.hidden = !eAdmin();
  if (caixa.hidden || !caixa.open) return;
  try {
    resumo = await api(`/api/posts/resumo${mesDoResumo === "todos" ? "" : `?mes=${mesDoResumo}`}`, { automatico });
  } catch (e) {
    if (!resumo) $("#pst-resumo-lista").innerHTML = `<div class="status">${esc(e.message)}</div>`;
    return;
  }
  const { vendedores, visitasDesde } = resumo, hoje = mesLocal(new Date().toISOString()), desde = visitasDesde ? mesLocal(visitasDesde) : hoje;
  opcoesDo($("#pst-r-mes"), `<option value="todos" data-icone="todos">Todo o período</option><optgroup label="Meses">${[...new Set([hoje, ...resumo.meses])].sort().reverse().map((m) => `<option value="${m}">${nomeDoMes(m)}${m === hoje ? " (atual)" : ""}</option>`).join("")}</optgroup>`, mesDoResumo);
  // As visitas só são contadas por mês desde a atualização: antes dela, só existe o total.
  const semVisitas = mesDoResumo !== "todos" && mesDoResumo < desde;
  $("#pst-r-nota").textContent = mesDoResumo === "todos" || mesDoResumo > desde ? "" : `As visitas por mês são contadas desde ${dia(visitasDesde)}.`;
  const soma = (campo) => vendedores.reduce((s, v) => s + v[campo], 0), total = Object.fromEntries(["links", "visitas", "comecaram", "leads", "esperando", "vendidos", "respondidos", "segundos"].map((c) => [c, soma(c)]));
  const visitas = (v) => (semVisitas ? '<td data-rotulo="Visitas">—</td><td data-rotulo="Começaram">—</td>' : `<td data-rotulo="Visitas">${v.visitas}</td><td data-rotulo="Começaram">${v.comecaram}${pctComecaram(v)}</td>`);
  const celulas = (v) => `<td data-rotulo="Links">${v.links}</td>${visitas(v)}<td data-rotulo="Leads">${v.leads}${semVisitas ? "" : pctLeads(v)}</td><td data-rotulo="Sem atendimento">${v.esperando}</td><td data-rotulo="1º atendimento" title="${v.respondidos ? `Média de ${plural(v.respondidos, "lead atendido", "leads atendidos")}, só das ${HORARIO_DOS_LEADS.inicio}h às ${HORARIO_DOS_LEADS.fim}h` : "Nenhum lead atendido, ou atendido antes de o sistema contar o tempo"}">${tempoMedio(v)}</td><td data-rotulo="Vendas">${v.vendidos}${pctVendas(v)}</td>`;
  $("#pst-resumo-lista").innerHTML = vendedores.length ? `<table class="vcr-tabela pst-resumo-tabela"><thead><tr>${["Vendedor", "Links", "Visitas", "Começaram", "Leads", "Sem atendimento", "1º atendimento", "Vendas"].map((c) => `<th scope="col">${c}</th>`).join("")}</tr></thead>
    <tbody>${vendedores.map((v) => `<tr><td><b>${esc(v.nome)}</b>${v.atende ? "" : ' <span class="lead-marca" title="Login desativado, sem o menu ou só com visualização: os leads sem atendimento estão com o administrador, em Leads Site">não atende</span>'}</td>${celulas(v)}</tr>`).join("")}</tbody>
    ${vendedores.length > 1 ? `<tfoot><tr><td><b>Todos</b></td>${celulas(total)}</tr></tfoot>` : ""}</table>` : `<div class="status">${mesDoResumo === "todos" ? "Nenhum vendedor usou os links ainda." : "Nada neste mês."}</div>`;
}

/* ---------- aviso no WhatsApp dos vendedores (só o administrador liga) ---------- */
let avisoNoZap = null;
const POR_QUE_NAO = { "sem-telefone": "sem telefone no cadastro", "sem-whatsapp": "o telefone do cadastro não tem WhatsApp", desligou: "desligou o aviso no sino" };
async function carregarAvisoNoZap(automatico = false) {
  const caixa = $("#pst-zap");
  caixa.hidden = !eAdmin();
  if (caixa.hidden || (automatico && !caixa.open)) return;
  try { avisoNoZap = await api("/api/posts/aviso-whatsapp", { automatico }); } catch { if (!avisoNoZap) caixa.hidden = true; return; }
  desenharAvisoNoZap();
}
function desenharAvisoNoZap() {
  const { configurado, ligado, remetente, fora } = avisoNoZap;
  $("#pst-zap-resumo").textContent = !configurado ? "Falta configurar a Evolution API no servidor" : !ligado ? "Desligado" : remetente ? `Ligado, sai do WhatsApp de ${remetente}` : "Parado: quem ligou não é mais administrador. Ligue de novo com o seu WhatsApp.";
  $("#pst-zap-ligar").hidden = !configurado || (ligado && !!remetente);
  $("#pst-zap-desligar").hidden = !ligado;
  $("#pst-zap-fora").hidden = !fora.length;
  $("#pst-zap-fora").innerHTML = `<b>${ligado ? "Não recebem" : "Não vão receber"}:</b> ${fora.map((u) => `${esc(u.nome)} (${POR_QUE_NAO[u.motivo]})`).join(", ")}.`;
}
async function ligarAvisoNoZap(ligado) {
  const botao = $(ligado ? "#pst-zap-ligar" : "#pst-zap-desligar");
  botao.disabled = true;
  try {
    avisoNoZap = await api("/api/posts/aviso-whatsapp", { metodo: "PUT", json: { ligado } });
    desenharAvisoNoZap();
    avisoCentral(ligado ? "Aviso no WhatsApp ligado" : "Aviso no WhatsApp desligado");
  } catch (e) {
    toast(e.message, "erro");
  } finally {
    botao.disabled = false;
  }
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
  const texto = `O link <b>${esc(p.titulo || "sem nome")}</b> sai da lista e fica no filtro <b>Excluídos</b>, de onde dá para restaurar. ${p.pausado ? "Ele está pausado e continua sem receber pedidos." : "Quem abrir o endereço que você já publicou ainda consegue pedir, e o lead continua vindo para você. Para parar de receber, use <b>Pausar</b>, antes ou depois de excluir."} Os leads que ele já trouxe continuam aqui.`;
  if (!(await confirmar({ titulo: "Excluir o link?", texto, botao: "Excluir", perigo: true }))) return;
  try {
    await api(`/api/posts/${encodeURIComponent(p.id)}`, { metodo: "DELETE" });
    avisoCentral("Link excluído");
  } catch (e) {
    toast(e.message, "erro");
  }
  await carregarPosts();
}

async function restaurar(p) {
  try {
    await api(`/api/posts/${encodeURIComponent(p.id)}/restaurar`, { metodo: "POST", json: {} });
    avisoCentral("Link de volta na lista");
  } catch (e) {
    toast(e.message, "erro");
  }
  await carregarPosts();
}

async function pausar(p) {
  const texto = `Quem abrir o link <b>${esc(p.titulo || "sem nome")}</b> vê um aviso de que ele está pausado, e não consegue pedir cotação. Quem já está preenchendo tem 1 hora para enviar. Você pode retomar quando quiser: o endereço continua o mesmo.`;
  if (!p.pausado && !(await confirmar({ titulo: "Pausar o link?", texto, botao: "Pausar" }))) return;
  try {
    await api(`/api/posts/${encodeURIComponent(p.id)}/pausa`, { metodo: "PUT", json: { pausado: !p.pausado } });
    avisoCentral(p.pausado ? "Link recebendo pedidos de novo" : "Link pausado");
  } catch (e) {
    toast(e.message, "erro");
  }
  await carregarPosts();
}

/* ---------- em qual pergunta as pessoas param ---------- */
const PERGUNTAS = ["Para quem é o plano", "Datas de nascimento", "Cidade", "Preferências (opcional)", "Nome e WhatsApp"];
// Cada passo com quantas pessoas chegaram ao fim dele. Quem passou de uma pergunta passou das de antes: se a conta de uma delas
// se perdeu no caminho, vale a da seguinte.
function passosDoLink(p) {
  // Link só de pessoa física não faz a primeira pergunta. Ela só aparece se alguém parou nela quando o link ainda perguntava.
  const naPrimeira = p.comecaram - p.semParte > Math.max(...p.partes);
  const perguntas = PERGUNTAS.map((nome, i) => ({ nome: i === 0 && p.formulario === "CNPJ" ? "Tipo da empresa" : nome, n: p.partes[i], i })).filter((x) => x.i > 0 || p.formulario !== "PF" || naPrimeira);
  let piso = 0;
  return [{ nome: "Abriram o link", n: p.visitas }, { nome: "Começaram a preencher", n: p.comecaram }, ...perguntas.map((x) => ({ ...x, nome: x.i === 4 ? `${x.nome}: enviaram` : x.nome, pergunta: x.nome }))]
    .reverse().map((x) => ({ ...x, n: (piso = Math.max(piso, x.n)) })).reverse();
}
function verFunil(p) {
  const passos = passosDoLink(p), sabidos = Math.max(passos[2].n, passos[1].n - p.semParte);
  // Quem parou em cada pergunta: chegou nela e não passou. Quem parou antes desta contagem existir fica à parte.
  const paradas = passos.slice(2).map((x, i) => ({ pergunta: x.pergunta, chegaram: i ? passos[i + 1].n : sabidos, pararam: Math.max(0, (i ? passos[i + 1].n : sabidos) - x.n) }));
  const pior = paradas.reduce((a, b) => (b.pararam > a.pararam ? b : a)), semComecar = passos[0].n - passos[1].n;
  const frases = [
    pior.pararam ? `Onde mais param: <b>${pior.pergunta}</b>. ${pior.pararam} de ${pior.chegaram} ${pior.chegaram === 1 ? "pessoa que chegou nela não passou" : "pessoas que chegaram nela não passaram"}.` : passos[1].n ? "Até agora, ninguém parou no meio das perguntas." : "",
    semComecar ? `${plural(semComecar, "pessoa abriu", "pessoas abriram")} o link e não ${semComecar === 1 ? "começou" : "começaram"} a preencher.` : "",
    p.semParte ? `${plural(p.semParte, "pessoa parou", "pessoas pararam")} antes desta contagem existir: não dá para saber em qual pergunta.` : "",
  ].filter(Boolean);
  const dlg = document.createElement("dialog");
  dlg.className = "men-modal pst-janela";
  dlg.setAttribute("aria-label", "Onde as pessoas param");
  dlg.innerHTML = `<header class="men-modal-topo"><h2>Onde as pessoas param</h2><button class="gaveta-fechar" type="button" data-fechar aria-label="Fechar">×</button></header>
    <div class="men-modal-corpo pst-funil"><p class="note">${esc(p.bio ? "Link da bio" : p.titulo || "Post sem nome")}${links.mes === "todos" ? "" : " · todo o período"}</p>
      ${passos[0].n ? `<table><thead class="sr"><tr><th scope="col">Passo</th><th scope="col">Pessoas</th></tr></thead><tbody>${passos.map((x) => {
        const parte = Math.round((x.n / passos[0].n) * 100);
        return `<tr title="${x.nome}: ${x.n} de ${passos[0].n} que abriram o link"><th scope="row">${x.nome}</th><td class="pst-barra" aria-hidden="true"><i style="width:${parte}%"></i></td><td><b>${x.n}</b> <span>${parte}%</span></td></tr>`;
      }).join("")}</tbody></table>${frases.map((f) => `<p>${f}</p>`).join("")}` : "<p>Ninguém abriu este link ainda.</p>"}</div>
    <footer class="men-modal-rodape"><button class="btn" type="button" data-fechar>Fechar</button></footer>`;
  const fechar = () => { if (dlg.open) dlg.close(); dlg.remove(); };
  dlg.querySelectorAll("[data-fechar]").forEach((b) => (b.onclick = fechar));
  dlg.addEventListener("close", fechar);
  document.body.append(dlg);
  dlg.showModal();
}

/* ---------- leads ---------- */
// O ano sai da lista nas telas menores; ele continua na dica.
const dataNaLista = (iso) => esc(diaHora(iso)).replace(/(\/\d{4})/, '<span class="pst-ano">$1</span>');
// Chamar já é atender: o lead novo passa para Em atendimento, e o aviso de lead esperando não sai.
async function chamou(l) {
  if (!pode("posts", "editar")) return;
  try { await api(`/api/posts/leads/${encodeURIComponent(l.id)}/chamou`, { metodo: "POST", json: {} }); } catch { return; /* a conversa abriu; a lista só não mudou */ }
  if (pedeAtencao(l)) await carregarPosts();
}

const conferir = (l) => ver(l, { nome: "Lead do Instagram", gerar: pode("posts", "editar") && pode("cotacao", "editar") && !l.suspeito ? gerar : null, origem: origem(l), rota: pode("posts", "editar") ? "/api/posts/leads" : "", recarregar: carregarPosts });
// O cliente pediu de novo com outros dados: antes de gerar, quem atende escolhe quais valem.
const gerarOuConferir = (l) => (temDadosNovos(l) ? conferir(l) : gerar(l));
async function gerar(l) {
  try {
    const atual = await api(`/api/posts/leads/${encodeURIComponent(l.id)}/atender`, { metodo: "POST", json: {} });
    await abrirPedidoDoSite(atual, "/api/posts/leads");
  } catch (e) {
    toast(e.message, "erro");
    carregarPosts();
  }
}

async function excluirLead(l) {
  if (!(await confirmar({ titulo: "Excluir o lead?", texto: `O pedido de <b>${esc(l.cliente)}</b> sai da sua lista e fica 30 dias em Configurações > Lixeira, de onde dá para restaurar. Uma cotação já feita continua no Histórico.`, botao: "Excluir", perigo: true }))) return;
  try {
    await api(`/api/posts/leads/${encodeURIComponent(l.id)}`, { metodo: "DELETE" });
    avisoCentral("Lead excluído");
  } catch (e) {
    toast(e.message, "erro");
  }
  await carregarPosts();
}

/* ---------- o que cada link trouxe em um mês ---------- */
const NADA = { visitas: 0, comecaram: 0, leads: 0, vendidos: 0 };
// O link com os números do mês escolhido. As visitas só têm mês desde uma atualização do sistema: antes dela, não se sabe.
const semVisitas = () => links.mes !== "todos" && links.mes < mesLocal(dados.visitasDesde || new Date().toISOString());
const noMes = (p) => (links.mes === "todos" ? p : { ...p, ...(p.meses[links.mes] ?? NADA), visitasAntigas: 0, semVisitas: semVisitas() });
// Os meses em que o link tem o que mostrar: os que tiveram movimento e o de quando ele foi criado.
const mesesComMovimento = (p) => Object.keys(p.meses).filter((m) => Object.values(p.meses[m]).some(Boolean));
const mesesDo = (p) => [...new Set([mesLocal(p.criadoEm), ...mesesComMovimento(p)])];
function desenharTotalDoMes() {
  const caixa = $("#pst-total"), todos = [dados.bio, ...dados.posts, ...dados.excluidos].map(noMes);
  caixa.hidden = links.mes === "todos";
  if (caixa.hidden) return;
  const total = Object.fromEntries(Object.keys(NADA).map((c) => [c, todos.reduce((s, p) => s + p[c], 0)])), desde = dados.visitasDesde;
  const nota = semVisitas() ? `As visitas por mês são contadas desde ${dia(desde)}.` : desde && mesLocal(desde) === links.mes ? `Visitas contadas desde ${dia(desde)}.` : "";
  caixa.innerHTML = `<b title="Todos os seus links, com o da bio e os excluídos">${nomeDoMes(links.mes)}, em todos os links</b>${numeros({ ...total, semVisitas: semVisitas() })}${nota ? `<span class="note">${nota}</span>` : ""}`;
}

/* ---------- desenho ---------- */
const dicaDasVisitas = (p) => `Aparelhos em que o formulário abriu. Cada um conta uma vez, inclusive o seu; robôs não contam.${p.visitasAntigas ? `\nContagem antiga, com repetições e robôs: ${p.visitasAntigas}` : ""}`;
const DICA_COMECARAM = "Quantos começaram a preencher o formulário", SEM_VISITAS = "Neste mês as visitas ainda não eram contadas";
// Quanto por cento uma fase é da outra, ao lado do número. Sem base, ou com mais gente que a base (leads de antes da contagem), não aparece.
const porCento = (n, base, de) => (n && base && n <= base ? ` <small class="pst-pct" title="${Math.round((n / base) * 100)}% ${de}">${Math.round((n / base) * 100)}%</small>` : "");
const pctComecaram = (p) => porCento(p.comecaram, p.visitas, "das visitas"), pctLeads = (p) => porCento(p.leads, p.visitas, "das visitas"), pctVendas = (p) => porCento(p.vendidos, p.leads, "dos leads");
const numeros = (p) => `<span class="pst-numeros">${p.semVisitas ? "" : `<span title="${dicaDasVisitas(p)}">${plural(p.visitas, "visita", "visitas")}</span><span title="${DICA_COMECARAM}">${plural(p.comecaram, "começou", "começaram")}${pctComecaram(p)}</span>`}<span class="pst-n-leads">${plural(p.leads, "lead", "leads")}${p.semVisitas ? "" : pctLeads(p)}</span><span>${plural(p.vendidos, "venda", "vendas")}${pctVendas(p)}</span></span>`;
const botaoDoFunil = () => botaoIcone("funil", "Onde as pessoas param no formulário", { atributos: "data-funil" });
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
    <td><div class="pst-nome"><span class="grade-nome" title="${esc(p.titulo)}">${esc(p.titulo || "Post sem nome")}</span><span class="pst-para" title="${PARA_QUEM[p.formulario].dica}">${PARA_QUEM[p.formulario].nome}</span>${p.pausado ? '<span class="lead-marca" title="Quem abre este link vê um aviso de que ele está pausado">Pausado</span>' : ""}</div></td>
    <td class="grade-data">${dia(p.criadoEm)}</td>
    ${p.semVisitas ? `<td title="${SEM_VISITAS}">—</td><td title="${SEM_VISITAS}">—</td>` : `<td title="${dicaDasVisitas(p)}">${p.visitas}</td>
    <td title="${DICA_COMECARAM}">${p.comecaram}${pctComecaram(p)}</td>`}
    <td>${p.leads}${p.semVisitas ? "" : pctLeads(p)}</td>
    <td>${p.vendidos}${pctVendas(p)}</td>
    <td><span class="pst-url" title="${esc(p.link)}">${esc(p.link || "Link da internet desligado")}</span></td>
    <td><div class="grade-acoes">
      ${p.link ? `<button type="button" class="btn pst-copiar" data-copiar-link title="Copiar link" aria-label="Copiar link">${icone("link")}<span>Copiar link</span></button>` : ""}
      ${botaoDoFunil()}
      ${edita ? (p.excluido ? "" : botaoIcone("editar", "Editar link", { atributos: "data-editar" })) + botaoIcone(p.pausado ? "retomar" : "pausar", p.pausado ? "Voltar a receber pedidos por este link" : "Pausar o link", { atributos: "data-pausar" })
        + (p.excluido ? botaoIcone("desfazer", "Restaurar o link para a lista", { atributos: "data-restaurar-link" }) : botaoIcone("excluir", "Excluir o link", { atributos: "data-excluir" })) : ""}
    </div></td>
  </tr>`;
}

function desenharLeads() {
  const box = $("#pst-leads"), edita = pode("posts", "editar");
  // Os separados para conferir ficam fora da lista e das contas até o vendedor confirmar.
  const separados = dados.leads.filter((l) => l.suspeito);
  if (!separados.length) vendoSeparados = false;
  avisoDeSeparados($("#pst-separados"), { quantos: separados.length, vendo: vendoSeparados, edita, rota: "/api/posts", recarregar: carregarPosts,
    alternar: () => { vendoSeparados = !vendoSeparados; limparLeads(); doLead.mes = "todos"; desenharLeads(); } });
  const base = vendoSeparados ? separados : dados.leads.filter((l) => !l.suspeito), total = base.length;
  naLista = [];
  $("#pst-l-excel").hidden = !total || vendoSeparados;
  // O mês (da última vez que o cliente pediu) vale para os cards, os filtros e a lista.
  doLead.mes = desenharSeletorDeMes($("#pst-l-mes"), base.map((l) => mesLocal(l.recebidoEm)), doLead.mes, "todos");
  $("#pst-l-limpar-mes").disabled = doLead.mes === "todos";
  const leads = base.filter((l) => doLead.mes === "todos" || mesLocal(l.recebidoEm) === doLead.mes);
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
    && (!q || (qd.length >= 3 && l.fone.includes(qd)) || normalizar(`${l.cliente} ${cidade(l)} ${l.nota}`).includes(qn)));
  naLista = ordenarPor(filtrados, COLUNAS_LEADS, doLead.ordem, (a, b) => b.recebidoEm.localeCompare(a.recebidoEm));
  const pag = paginar(naLista, doLead.pagina, doLead.porPagina), lista = pag.itens;
  doLead.pagina = pag.pagina;
  desenharPaginacao(nav, pag, ["lead", "leads"], (n) => { doLead.pagina = n; desenharLeads(); box.scrollIntoView({ block: "nearest" }); });
  if (!lista.length) { box.innerHTML = `<div class="status">Nenhum lead encontrado com esses filtros.</div>`; return; }
  const podeGerar = pode("posts", "editar") && pode("cotacao", "editar");
  box.innerHTML = `<div class="grade-rolagem"><table class="grade-tabela grade-site pst-tabela">${cabecalho(COLUNAS_LEADS, doLead.ordem)}<tbody>${lista.map((l) => {
    const s = situacao(l), ps = pessoas(l), vendido = l.situacao === "vendido";
    return `<tr class="grade-linha${l.rever ? " lead-rever" : ""}${l.id === destaque ? " grade-novo" : ""}" data-id="${esc(l.id)}">
      <td><div class="site-cliente"><span class="grade-nome" title="${esc(l.cliente)}">${esc(doisNomes(l.cliente))}</span><small class="site-fone">${esc(fmtFone(l.fone))}</small>${marcaDeRepetido(l)}${l.jaCliente.length ? `<span class="lead-marca" title="${l.jaCliente.includes("contrato") ? "Já está nos seus Contratos Vendidos" : "Já está na sua Base de Clientes"}">Cliente</span>` : ""}</div></td>
      <td class="grade-data" title="${esc(diaHora(l.recebidoEm))}">${dataNaLista(l.recebidoEm)}</td>
      <td><span class="pst-origem" title="${esc(origem(l))}">${esc(origem(l))}</span></td>
      <td><span class="pst-cidade" title="${esc(cidade(l))}">${esc(cidade(l))}</span></td>
      <td class="pst-contratacao">${contratacao(l)}</td>
      <td class="pst-idades" title="${esc(ps.map((x) => x.data).join("\n"))}">${esc(idadesCurtas(ps))}${marcaDeMenor(ps)}</td>
      <td><span><span class="pill ${s.classe}" title="${esc(dicaDaSituacao(l))}">${s.um}</span></span></td>
      <td><div class="grade-acoes">${l.suspeito ? `
        ${edita ? '<button type="button" class="btn site-gerar" data-liberar title="O cliente é de verdade: colocar o lead na lista">É de verdade</button>' : ""}
        ${botaoIcone("ver", "Ver o pedido completo", { atributos: "data-ver" })}` : `
        ${podeGerar ? `<button type="button" class="btn primary site-gerar" data-gerar title="Abrir a Nova Cotação com os dados deste lead"><span>Gerar <i>${l.minhaCotacao ? "de novo" : "cotação"}</i></span></button>` : ""}
        ${botaoIcone("ver", "Ver o pedido completo", { atributos: "data-ver" })}
        ${podeVender() ? botaoIcone("contrato", vendido ? "Já vendido" : l.minhaCotacao ? "Vendeu? Marcar como vendido (cadastra em Contratos Vendidos)" : "Marcar como vendido: gere a cotação primeiro", { atributos: `data-vender${vendido ? " disabled" : ""}`, classe: vendido ? "feito" : "" }) : ""}
        ${botaoIcone("whatsapp", "Abrir conversa no WhatsApp", { href: linkConversaDireta(l.fone, mensagemDoLead(l), navigator.userAgent), atributos: "data-chamar" })}
        ${edita ? botaoIcone("anotar", l.nota ? `Anotação: ${l.nota}` : "Anotar ou marcar como perdido", { atributos: "data-anotar", classe: l.nota ? "feito" : "" }) : ""}`}
        ${edita ? botaoIcone("excluir", "Excluir o lead", { atributos: "data-excluir-lead" }) : ""}
      </div></td>
    </tr>`;
  }).join("")}</tbody></table></div>`;
  const cada = (seletor, fazer) => box.querySelectorAll(seletor).forEach((b) => (b.onclick = () => fazer(leads.find((l) => l.id === b.closest("[data-id]").dataset.id))));
  cada("[data-gerar]", gerarOuConferir);
  cada("[data-ver]", conferir);
  cada("[data-liberar]", (l) => confirmarSeparado(l, "/api/posts/leads", carregarPosts));
  cada("[data-chamar]", chamou);
  cada("[data-anotar]", (l) => anotar(l, { rota: "/api/posts/leads", quemVe: "só você vê", recarregar: carregarPosts }));
  cada("[data-vender]", (l) => vender(l, () => carregarPosts()));
  cada("[data-excluir-lead]", excluirLead);
  box.querySelectorAll("[data-ordem]").forEach((b) => (b.onclick = () => { doLead.ordem = proximaOrdem(doLead.ordem, b.dataset.ordem, COLUNAS_LEADS); doLead.pagina = 1; desenharLeads(); }));
}

function desenharLinks() {
  const lista = $("#pst-lista"), nav = $("#pst-paginas");
  if (links.filtro === EXCLUIDOS && !dados.excluidos.length) links.filtro = "todos";
  const vendoExcluidos = links.filtro === EXCLUIDOS, posts = vendoExcluidos ? dados.excluidos : dados.posts;
  // O mês mostra o que cada link trouxe nele, e a lista fica com os links que tiveram movimento ou foram criados nele. O link da
  // bio também entra: quem só usa ele escolhe o mês do mesmo jeito.
  const semLinks = !posts.length && !dados.excluidos.length, daBio = mesesComMovimento(dados.bio);
  $("#pst-filtros").hidden = semLinks && !daBio.length;
  links.mes = desenharSeletorDeMes($("#pst-mes"), posts.flatMap(mesesDo), links.mes, "todos", daBio);
  desenharBio();
  desenharTotalDoMes();
  if (semLinks) {
    links.filtro = "todos";
    opcoesDo($("#pst-filtro"), '<option value="todos" data-icone="todos">Todos os links</option>', "todos");
    $("#pst-limpar").disabled = !$("#pst-busca").value.trim() && links.mes === "todos";
    nav.innerHTML = "";
    lista.innerHTML = `<div class="status">Nenhum link ainda. Clique em <b>Gerar link</b> para criar o link do post que você vai publicar.</div>`;
    return;
  }
  const deste = (lista) => lista.filter((p) => links.mes === "todos" || mesesDo(p).includes(links.mes)).map(noMes), doMes = deste(posts), dosAtivos = deste(dados.posts);
  const excluidos = dados.excluidos.length ? `<optgroup label="Fora da lista"><option value="${EXCLUIDOS}" data-selo="${deste(dados.excluidos).length}">Excluídos</option></optgroup>` : "";
  opcoesDo($("#pst-filtro"), `<option value="todos" data-icone="todos">Todos os links</option><optgroup label="Resultado">${FILTROS.map((f) => `<option value="${f.chave}" data-selo="${dosAtivos.filter(f.tem).length}">${f.rotulo}</option>`).join("")}</optgroup>${excluidos}`, links.filtro);
  $("#pst-por-pagina").value = String(links.porPagina);
  const q = normalizar($("#pst-busca").value.trim()), f = FILTROS.find((x) => x.chave === links.filtro);
  $("#pst-limpar").disabled = !q && links.filtro === "todos" && links.mes === "todos";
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
    c.querySelector("[data-funil]").addEventListener("click", () => verFunil(p));
    c.querySelector("[data-pausar]")?.addEventListener("click", () => pausar(p));
    c.querySelector("[data-restaurar-link]")?.addEventListener("click", () => restaurar(p));
  });
}

function desenhar() {
  const lista = $("#pst-lista");
  if (!dados) { lista.innerHTML = `<div class="status">${erro ? esc(erro) : "Carregando os links…"}</div>`; return; }
  const aviso = $("#pst-aviso");
  aviso.textContent = !dados.temLink ? "O link da internet do sistema não está ligado: os links dos posts só aparecem quando ele estiver. Fale com o administrador."
    : !dados.noAr ? "A página do site está fora do ar: quem abre o link vê um aviso de que voltamos em breve. Peça ao administrador para colocar a página no ar em Leads Site."
      : !pode("posts", "editar") ? "O seu acesso a esta tela é só de visualização: os pedidos novos vão para o administrador atender." : "";
  aviso.hidden = !aviso.textContent;
  desenharLinks();
  desenharLeads();
}

function desenharBio() {
  const bio = dados.bio;
  $("#pst-bio").innerHTML = `<b>Seu link para a bio do Instagram</b><span class="note" title="Os leads dele também são seus.">${links.mes === "todos" ? "Fixo, vale para sempre" : `Em ${nomeDoMes(links.mes).toLowerCase()}`}</span>${numeros(noMes(bio))}<div class="pst-bio-fim">${botaoDoFunil()}${campoDoLink(bio)}</div>`;
  $("#pst-bio").querySelector("[data-funil]").onclick = () => verFunil(bio);
  $("#pst-bio").hidden = !bio.link;
  $("#pst-bio").querySelector("[data-copiar-link]")?.addEventListener("click", () => copiar(bio.link, "Link da bio copiado"));
}

const limparLeads = () => { $("#pst-l-busca").value = ""; doLead.filtro = doLead.origem = "todos"; doLead.pagina = 1; };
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
  $("#pst-l-limpar").onclick = () => { limparLeads(); desenharLeads(); };
  $("#pst-l-excel").onclick = () => baixarLeads({ leads: naLista, rota: "/api/posts", nome: "Leads do Instagram", mes: doLead.mes, origem });
  $("#pst-novo").onclick = () => janelaDoPost();
  $("#pst-zap-ligar").onclick = () => ligarAvisoNoZap(true);
  $("#pst-zap-desligar").onclick = () => ligarAvisoNoZap(false);
  $("#pst-resumo").addEventListener("toggle", () => carregarResumo());
  $("#pst-r-mes").onchange = (e) => { mesDoResumo = e.target.value; carregarResumo(); };
  addEventListener("hashchange", () => { if (location.hash === "#posts") carregarPosts(); });
  atualizarSozinha({ tela: "posts", carregar: (podeMostrar) => carregarPosts({ automatico: true, podeMostrar }) });
}
