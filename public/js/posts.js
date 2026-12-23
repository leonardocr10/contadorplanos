// Tela "Leads Instagram": o vendedor gera um link para cada post e publica por conta própria no Instagram. Quem pede
// cotação por esse link vira lead dele, e só ele vê (LGPD). Também tem um link fixo para a bio.
import { fmtFone } from "./calculo.js";
import { fmtCnpj } from "./cnpj.js";
import { $, api, avisoCentral, eAdmin, esc, pode, toast } from "./estado.js";
import { abrirPedidoDoSite } from "./cotacao.js";
import { linkConversaDireta } from "./mensagem.js";
import { SITUACOES_DO_LEAD, avisoDeSeparados, cidade, confirmarSeparado, contratacao, diaHora, dicaDaSituacao, idadesCurtas, marcaDeMenor, marcaDeRepetido, mensagemDoLead, pessoas, podeVender, situacao, temDadosNovos, vender, ver } from "./leads.js";
import { MOTIVOS_DA_PERDA } from "./lead-regras.js";
import { baixarXlsx, gerarXlsx } from "./xlsx.js";
import { atualizarSozinha } from "./atualizacao.js";
import { normalizar } from "./filtro-select.js";
import { botaoIcone, cabecalho, confirmar, desenharCards, desenharPaginacao, desenharSeletorDeMes, diaLocal, doisNomes, guardarPorPagina, icone, lerPorPagina, mesLocal, nomeDoMes, ordenarPor, paginar, proximaOrdem } from "./grade.js";

// O que mostrar na lista de links.
const FILTROS = [
  { chave: "com-leads", rotulo: "Com leads", tem: (p) => p.leads > 0 },
  { chave: "sem-leads", rotulo: "Sem leads", tem: (p) => !p.leads },
  { chave: "com-vendas", rotulo: "Com vendas", tem: (p) => p.vendidos > 0 },
  { chave: "pausados", rotulo: "Pausados", tem: (p) => p.pausado },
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
  { campo: "recebido", rotulo: "Recebido", valor: (l) => l.recebidoEm, desc: true },
  { campo: "origem", rotulo: "Veio de", valor: (l) => normalizar(origem(l)) },
  { campo: "cidade", rotulo: "Cidade", valor: (l) => normalizar(cidade(l)) },
  { campo: "contratacao", rotulo: "Contratação", valor: (l) => normalizar(contratacao(l)) },
  { campo: "pessoas", rotulo: "Idades", valor: (l) => l.nascimentos.length, desc: true },
  { campo: "situacao", rotulo: "Situação", valor: (l) => SITUACOES_DO_LEAD.indexOf(situacao(l)) },
];
const PP_LINKS = "cotador.posts.porPagina", PP_LEADS = "cotador.posts.leads.porPagina";
let dados = null, erro = null, vendoSeparados = false, naLista = [];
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

// Número ao lado do menu: leads dos posts que ninguém atendeu ainda.
function selo() {
  const s = $("#posts-selo");
  if (!s || !dados) return;
  const n = dados.leads.filter((l) => l.situacao === "novo" && !l.suspeito).length;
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
  carregarResumo(automatico);
}

/* ---------- resultado por vendedor (só o administrador, só números) ---------- */
let resumo = null;
async function carregarResumo(automatico = false) {
  const caixa = $("#pst-resumo");
  caixa.hidden = !eAdmin();
  if (caixa.hidden || !caixa.open) return;
  try {
    resumo = await api("/api/posts/resumo", { automatico });
  } catch (e) {
    if (!resumo) $("#pst-resumo-lista").innerHTML = `<div class="status">${esc(e.message)}</div>`;
    return;
  }
  const soma = (campo) => resumo.reduce((s, v) => s + v[campo], 0), total = Object.fromEntries(["links", "visitas", "comecaram", "leads", "esperando", "vendidos"].map((c) => [c, soma(c)]));
  const celulas = (v) => `<td data-rotulo="Links">${v.links}</td><td data-rotulo="Visitas">${v.visitas}</td><td data-rotulo="Começaram">${v.comecaram}${pctComecaram(v)}</td><td data-rotulo="Leads">${v.leads}${pctLeads(v)}</td><td data-rotulo="Sem atendimento">${v.esperando}</td><td data-rotulo="Vendas">${v.vendidos}${pctVendas(v)}</td>`;
  $("#pst-resumo-lista").innerHTML = resumo.length ? `<table class="vcr-tabela pst-resumo-tabela"><thead><tr>${["Vendedor", "Links", "Visitas", "Começaram", "Leads", "Sem atendimento", "Vendas"].map((c) => `<th scope="col">${c}</th>`).join("")}</tr></thead>
    <tbody>${resumo.map((v) => `<tr><td><b>${esc(v.nome)}</b>${v.atende ? "" : ' <span class="lead-marca" title="Login desativado, sem o menu ou só com visualização: os leads sem atendimento estão com o administrador, em Leads Site">não atende</span>'}</td>${celulas(v)}</tr>`).join("")}</tbody>
    ${resumo.length > 1 ? `<tfoot><tr><td><b>Todos</b></td>${celulas(total)}</tr></tfoot>` : ""}</table>` : '<div class="status">Nenhum vendedor usou os links ainda.</div>';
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
  const texto = `O link <b>${esc(p.titulo || "sem nome")}</b> sai da sua lista e não volta. ${p.pausado ? "Ele está pausado e continua sem receber pedidos." : "Quem abrir o endereço que você já publicou ainda consegue pedir, e o lead continua vindo para você. Para parar de receber, feche esta janela e use <b>Pausar</b>."} Os leads que ele já trouxe continuam aqui.`;
  if (!(await confirmar({ titulo: "Excluir o link?", texto, botao: "Excluir", perigo: true }))) return;
  try {
    await api(`/api/posts/${encodeURIComponent(p.id)}`, { metodo: "DELETE" });
    avisoCentral("Link excluído");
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
// Cada passo com quantas pessoas chegaram ao fim dele. Um passo nunca mostra mais gente que o anterior.
function passosDoLink(p) {
  const perguntas = PERGUNTAS.map((nome, i) => ({ nome: i === 0 && p.formulario === "CNPJ" ? "Tipo da empresa" : nome, n: p.partes[i], i })).filter((x) => x.i > 0 || p.formulario !== "PF");
  let teto = p.visitas;
  return [{ nome: "Abriram o link", n: p.visitas }, { nome: "Começaram a preencher", n: p.comecaram }, ...perguntas.map((x) => ({ ...x, nome: x.i === 4 ? `${x.nome}: enviaram` : x.nome, pergunta: x.nome }))]
    .map((x) => ({ ...x, n: (teto = Math.min(teto, x.n)) }));
}
function verFunil(p) {
  const passos = passosDoLink(p), sabidos = Math.max(0, passos[1].n - p.semParte);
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
    <div class="men-modal-corpo pst-funil"><p class="note">${esc(p.bio ? "Link da bio" : p.titulo || "Post sem nome")}</p>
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
  if (l.situacao !== "novo" || !pode("posts", "editar")) return;
  try { await api(`/api/posts/leads/${encodeURIComponent(l.id)}/chamou`, { metodo: "POST", json: {} }); } catch { return; /* a conversa abriu; a lista só não mudou */ }
  await carregarPosts();
}

function anotar(l) {
  const dlg = document.createElement("dialog"), vendido = l.situacao === "vendido";
  dlg.className = "men-modal pst-janela";
  dlg.setAttribute("aria-label", "Anotar");
  dlg.innerHTML = `<header class="men-modal-topo"><h2>${esc(doisNomes(l.cliente))}</h2><button class="gaveta-fechar" type="button" data-fechar aria-label="Fechar">×</button></header>
    <form class="men-modal-corpo pst-form" id="pst-anotar" novalidate>
      <div class="field"><label for="pst-nota">Anotação (só você vê)</label><textarea id="pst-nota" rows="4" maxlength="1000" placeholder="Ex.: pediu para ligar depois das 18h">${esc(l.nota)}</textarea></div>
      ${vendido ? "" : `<div class="field"><label for="pst-motivo">Este lead foi perdido?</label><select id="pst-motivo"><option value="">Não, ainda pode virar venda</option>${MOTIVOS_DA_PERDA.map((m) => `<option value="${esc(m)}"${l.motivoPerda === m ? " selected" : ""}>Sim: ${esc(m)}</option>`).join("")}</select></div>`}
    </form>
    <footer class="men-modal-rodape"><button class="btn" type="button" data-fechar>Cancelar</button><button class="btn primary" type="submit" form="pst-anotar" data-salvar>Salvar</button></footer>`;
  const fechar = () => { if (dlg.open) dlg.close(); dlg.remove(); }, salvar = dlg.querySelector("[data-salvar]");
  dlg.querySelectorAll("[data-fechar]").forEach((b) => (b.onclick = fechar));
  dlg.addEventListener("close", fechar);
  dlg.querySelector("form").onsubmit = async (e) => {
    e.preventDefault();
    salvar.disabled = true;
    try {
      await api(`/api/posts/leads/${encodeURIComponent(l.id)}/anotacao`, { metodo: "PUT", json: { nota: dlg.querySelector("#pst-nota").value, motivo: dlg.querySelector("#pst-motivo")?.value ?? "" } });
      fechar();
      avisoCentral("Anotação salva");
      await carregarPosts();
    } catch (erroDoEnvio) {
      toast(erroDoEnvio.message, "erro");
      salvar.disabled = false;
    }
  };
  document.body.append(dlg);
  dlg.showModal();
  dlg.querySelector("#pst-nota").focus();
}

// A planilha leva os leads da lista, com os filtros escolhidos, em todas as páginas.
// Tem dados de clientes: só baixa depois de ficar no registro de alterações quem baixou.
async function gerarExcel() {
  if (!naLista.length) return;
  try {
    await api("/api/posts/excel", { metodo: "POST", json: { quantos: naLista.length } });
  } catch (e) {
    toast(e.message, "erro");
    return;
  }
  const mes = doLead.mes === "todos" ? "todos os meses" : nomeDoMes(doLead.mes);
  baixarXlsx(`Leads do Instagram - ${mes}.xlsx`, gerarXlsx({
    aba: "Leads do Instagram",
    colunas: [["Recebido", "data", 12], ["Cliente", "texto", 30], ["WhatsApp", "texto", 17], ["Cidade", "texto", 24], ["Contratação", "texto", 16], ["CNPJ", "texto", 20], ["Idades", "texto", 16], ["Profissão", "texto", 20],
      ["Hospital ou operadora", "texto", 26], ["Veio de", "texto", 24], ["Situação", "texto", 16], ["Motivo da perda", "texto", 24], ["Anotação", "texto", 40], ["Pedidos", "numero", 9]].map(([titulo, tipo, largura]) => ({ titulo, tipo, largura })),
    linhas: naLista.map((l) => [diaLocal(l.recebidoEm), l.cliente, fmtFone(l.fone), cidade(l), contratacao(l), fmtCnpj(l.cnpj), pessoas(l).map((x) => x.idade).join(", "), l.profissao, l.preferencia, origem(l), situacao(l).um, l.motivoPerda, l.nota, l.repeticoes + 1]),
  }));
  avisoCentral("Excel gerado com sucesso");
}

const conferir = (l) => ver(l, { nome: "Lead do Instagram", gerar: pode("posts", "editar") && pode("cotacao", "editar") && !l.suspeito ? gerar : null, origem: origem(l), rota: pode("posts", "editar") ? "/api/posts/leads" : "", recarregar: carregarPosts });
// O cliente pediu de novo com outros dados: antes de gerar, quem atende escolhe quais valem.
const gerarOuConferir = (l) => (temDadosNovos(l) ? conferir(l) : gerar(l));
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
  if (!(await confirmar({ titulo: "Excluir o lead?", texto: `O pedido de <b>${esc(l.cliente)}</b> sai da sua lista e fica 30 dias em Configurações > Lixeira, de onde dá para restaurar. Uma cotação já feita continua no Histórico.`, botao: "Excluir", perigo: true }))) return;
  try {
    await api(`/api/posts/leads/${encodeURIComponent(l.id)}`, { metodo: "DELETE" });
    avisoCentral("Lead excluído");
  } catch (e) {
    toast(e.message, "erro");
  }
  await carregarPosts();
}

/* ---------- desenho ---------- */
const dicaDasVisitas = (p) => `Aparelhos em que o formulário abriu. Cada um conta uma vez, inclusive o seu; robôs não contam.${p.visitasAntigas ? `\nContagem antiga, com repetições e robôs: ${p.visitasAntigas}` : ""}`;
const DICA_COMECARAM = "Quantos começaram a preencher o formulário";
// Quanto por cento uma fase é da outra, ao lado do número. Sem base, ou com mais gente que a base (leads de antes da contagem), não aparece.
const porCento = (n, base, de) => (n && base && n <= base ? ` <small class="pst-pct" title="${Math.round((n / base) * 100)}% ${de}">${Math.round((n / base) * 100)}%</small>` : "");
const pctComecaram = (p) => porCento(p.comecaram, p.visitas, "das visitas"), pctLeads = (p) => porCento(p.leads, p.visitas, "das visitas"), pctVendas = (p) => porCento(p.vendidos, p.leads, "dos leads");
const numeros = (p) => `<span class="pst-numeros"><span title="${dicaDasVisitas(p)}">${plural(p.visitas, "visita", "visitas")}</span><span title="${DICA_COMECARAM}">${plural(p.comecaram, "começou", "começaram")}${pctComecaram(p)}</span><span class="pst-n-leads">${plural(p.leads, "lead", "leads")}${pctLeads(p)}</span><span>${plural(p.vendidos, "venda", "vendas")}${pctVendas(p)}</span></span>`;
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
    <td title="${dicaDasVisitas(p)}">${p.visitas}</td>
    <td title="${DICA_COMECARAM}">${p.comecaram}${pctComecaram(p)}</td>
    <td>${p.leads}${pctLeads(p)}</td>
    <td>${p.vendidos}${pctVendas(p)}</td>
    <td><span class="pst-url" title="${esc(p.link)}">${esc(p.link || "Link da internet desligado")}</span></td>
    <td><div class="grade-acoes">
      ${p.link ? `<button type="button" class="btn pst-copiar" data-copiar-link title="Copiar link" aria-label="Copiar link">${icone("link")}<span>Copiar link</span></button>` : ""}
      ${botaoDoFunil()}
      ${edita ? botaoIcone("editar", "Editar link", { atributos: "data-editar" }) + botaoIcone(p.pausado ? "retomar" : "pausar", p.pausado ? "Voltar a receber pedidos por este link" : "Pausar o link", { atributos: "data-pausar" }) + botaoIcone("excluir", "Excluir o link", { atributos: "data-excluir" }) : ""}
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
  desenharCards($("#pst-cards"), SITUACOES_DO_LEAD.map((s) => ({ ...s, qtd: quantos(s.chave) })), doLead.filtro, (chave) => { doLead.filtro = chave; doLead.pagina = 1; desenharLeads(); });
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
  opcoesDo($("#pst-l-filtro"), `<option value="todos" data-icone="todos">Todas as situações</option><optgroup label="Situações">${SITUACOES_DO_LEAD.map((s) => `<option value="${s.chave}" data-selo="${quantos(s.chave)}">${s.rotulo}</option>`).join("")}</optgroup>`, doLead.filtro);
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
    return `<tr class="grade-linha${l.rever ? " lead-rever" : ""}" data-id="${esc(l.id)}">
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
  cada("[data-anotar]", anotar);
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
    c.querySelector("[data-funil]").addEventListener("click", () => verFunil(p));
    c.querySelector("[data-pausar]")?.addEventListener("click", () => pausar(p));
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
  const bio = dados.bio;
  $("#pst-bio").innerHTML = `<b>Seu link para a bio do Instagram</b><span class="note" title="Os leads dele também são seus.">Fixo, vale para sempre</span>${numeros(bio)}<div class="pst-bio-fim">${botaoDoFunil()}${campoDoLink(bio)}</div>`;
  $("#pst-bio").querySelector("[data-funil]").onclick = () => verFunil(bio);
  $("#pst-bio").hidden = !bio.link;
  $("#pst-bio").querySelector("[data-copiar-link]")?.addEventListener("click", () => copiar(bio.link, "Link da bio copiado"));
  desenharLinks();
  desenharLeads();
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
  $("#pst-l-excel").onclick = gerarExcel;
  $("#pst-novo").onclick = () => janelaDoPost();
  $("#pst-resumo").addEventListener("toggle", () => carregarResumo());
  addEventListener("hashchange", () => { if (location.hash === "#posts") carregarPosts(); });
  atualizarSozinha({ tela: "posts", carregar: (podeMostrar) => carregarPosts({ automatico: true, podeMostrar }) });
}
