// Tela "Posts Instagram": o vendedor envia a arte do post (imagem ou vídeo; o sistema não gera nenhuma) e recebe o link
// daquele post. Quem pede cotação por esse link vira lead dele, e só ele vê (LGPD). Também tem um link fixo para a bio.
import { fmtFone } from "./calculo.js";
import { $, api, avisoCentral, esc, pode, toast } from "./estado.js";
import { abrirPedidoDoSite } from "./cotacao.js";
import { linkConversaDireta } from "./mensagem.js";
import { lerNascimento } from "./nascimento.js";
import { hojeLocal } from "./mensalidade.js";
import { botaoIcone, confirmar, desenharCards, doisNomes, icone } from "./grade.js";

const MB = 1024 * 1024, MAX_IMAGEM = 10 * MB, MAX_VIDEO = 60 * MB;
const ACEITOS = ["image/jpeg", "image/png", "image/webp", "video/mp4", "video/quicktime"];

// Legendas prontas: só um ponto de partida, o vendedor muda o que quiser. No feed o link da legenda não abre,
// por isso elas mandam para o link da bio.
const LEGENDAS = [
  { nome: "Cotação grátis", texto: "Plano de saúde com o preço que cabe no seu bolso! 💙\n\nCompare as melhores operadoras e receba a sua cotação pelo WhatsApp, sem compromisso.\n\n👉 Peça a sua pelo link da bio.\n\n#planodesaude #saude #cotacao" },
  { nome: "MEI e CNPJ", texto: "Tem MEI ou CNPJ? Você pode pagar bem menos no plano de saúde! 💼\n\nPlanos empresariais a partir de 2 vidas, para você, sócios e família.\n\n👉 Faça a cotação pelo link da bio.\n\n#planodesaude #mei #empreendedor #cnpj" },
  { nome: "Família", texto: "Cuidar de quem você ama começa por um bom plano de saúde. 👨‍👩‍👧\n\nCotamos para você nas principais operadoras, com atendimento pelo WhatsApp.\n\n👉 Peça a cotação da sua família pelo link da bio.\n\n#planodesaude #familia #saude" },
  { nome: "Stories (com adesivo de link)", texto: "Toque no link e receba a cotação do seu plano de saúde pelo WhatsApp! 📲" },
];

const SITUACOES = [
  { chave: "novo", rotulo: "Novos", um: "Novo", classe: "st-neg" },
  { chave: "atendimento", rotulo: "Em atendimento", um: "Em atendimento", classe: "st-env" },
  { chave: "cotado", rotulo: "Cotados", um: "Cotado", classe: "st-ok" },
  { chave: "vendido", rotulo: "Vendidos", um: "Vendido", classe: "st-vend" },
];
let dados = null, erro = null, filtro = "todos";

const diaHora = (iso) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
const dia = (iso) => new Date(iso).toLocaleDateString("pt-BR");
const cidade = (p) => (p.uf ? `${p.municipio} - ${p.uf}` : p.municipio);
const ehVideo = (tipo) => String(tipo).startsWith("video/");
const arquivoDo = (p, baixar = false) => `/api/posts/${encodeURIComponent(p.id)}/arquivo${baixar ? "?baixar=1" : ""}`;
const origem = (l) => (l.postBio ? "Link da bio" : l.postTitulo || (l.postId ? "Post excluído" : "Link da bio"));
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

export async function carregarPosts() {
  if (!pode("posts")) return;
  try {
    dados = await api("/api/posts");
    erro = null;
  } catch (e) {
    erro = e.message;
  }
  selo();
  desenhar();
}

/* ---------- janela do post: novo (com a arte) ou editar (título e legenda) ---------- */
function janelaDoPost(post = null) {
  const novo = !post;
  const dlg = document.createElement("dialog");
  dlg.className = "men-modal pst-janela";
  dlg.setAttribute("aria-label", novo ? "Novo post" : "Editar post");
  dlg.innerHTML = `<header class="men-modal-topo"><h2>${novo ? "Novo post" : "Editar post"}</h2><button class="gaveta-fechar" type="button" data-fechar aria-label="Fechar">×</button></header>
    <form class="men-modal-corpo pst-form" novalidate>
      ${novo ? `<div class="field"><label for="pst-arquivo">Arte do post</label>
        <label class="pst-escolher" for="pst-arquivo"><span class="pst-previa" data-previa><span class="pst-dica">${icone("documentos")}<b>Arraste a imagem ou o vídeo para cá</b><span class="note">ou clique para escolher · JPG, PNG ou WebP até 10 MB · MP4 ou MOV até 60 MB</span></span></span></label>
        <input id="pst-arquivo" type="file" accept="${ACEITOS.join(",")}" class="sr"></div>` : ""}
      <div class="field"><label for="pst-titulo">Nome do post (só para você)</label><input id="pst-titulo" type="text" maxlength="120" autocomplete="off" placeholder="Ex.: Promoção MEI de janeiro" value="${esc(post?.titulo ?? "")}"></div>
      <div class="field"><label for="pst-pronta">Legenda pronta</label><select id="pst-pronta"><option value="">Escolha para preencher a legenda</option>${LEGENDAS.map((l, i) => `<option value="${i}">${esc(l.nome)}</option>`).join("")}</select></div>
      <div class="field"><label for="pst-legenda">Legenda</label><textarea id="pst-legenda" rows="7" maxlength="2200">${esc(post?.legenda ?? "")}</textarea></div>
      <p class="note" style="margin:0">No Instagram, link na legenda do feed não abre. Use o link do post no adesivo de link dos stories, ou o link da bio.</p>
    </form>
    <footer class="men-modal-rodape"><button class="btn" type="button" data-fechar>Cancelar</button><button class="btn primary" type="button" data-salvar>${novo ? "Enviar post" : "Salvar"}</button></footer>`;
  const fechar = () => { if (dlg.open) dlg.close(); dlg.remove(); };
  dlg.querySelectorAll("[data-fechar]").forEach((b) => (b.onclick = fechar));
  dlg.addEventListener("close", fechar);
  const legenda = dlg.querySelector("#pst-legenda");
  dlg.querySelector("#pst-pronta").onchange = (e) => {
    const l = LEGENDAS[e.target.value];
    if (l) legenda.value = l.texto;
  };
  let arquivo = null, urlDaPrevia = "";
  if (novo) {
    const escolher = (f) => {
      if (!f) return;
      if (!ACEITOS.includes(f.type) && !/\.(jpe?g|png|webp|mp4|mov)$/i.test(f.name)) { toast("Escolha uma imagem (JPG, PNG ou WebP) ou um vídeo (MP4 ou MOV).", "erro"); return; }
      const video = ehVideo(f.type) || /\.(mp4|mov)$/i.test(f.name);
      if (f.size > (video ? MAX_VIDEO : MAX_IMAGEM)) { toast(video ? "O vídeo passa de 60 MB. Diminua o arquivo e envie de novo." : "A imagem passa de 10 MB. Diminua o arquivo e envie de novo.", "erro"); return; }
      arquivo = f;
      if (urlDaPrevia) URL.revokeObjectURL(urlDaPrevia);
      urlDaPrevia = URL.createObjectURL(f);
      dlg.querySelector("[data-previa]").innerHTML = video ? `<video src="${urlDaPrevia}" muted controls playsinline></video>` : `<img src="${urlDaPrevia}" alt="Prévia da arte">`;
      if (!dlg.querySelector("#pst-titulo").value) dlg.querySelector("#pst-titulo").value = f.name.replace(/\.[^.]+$/, "").slice(0, 120);
    };
    dlg.querySelector("#pst-arquivo").onchange = (e) => escolher(e.target.files[0]);
    // Arrastar a arte para a caixa também escolhe. Solto fora da caixa, o arquivo não abre no navegador (a janela sumiria).
    const caixa = dlg.querySelector(".pst-escolher");
    const temArquivo = (e) => [...(e.dataTransfer?.types ?? [])].includes("Files");
    dlg.addEventListener("dragover", (e) => {
      if (!temArquivo(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = caixa.contains(e.target) ? "copy" : "none";
      caixa.classList.toggle("arrastando", caixa.contains(e.target));
    });
    dlg.addEventListener("dragleave", (e) => { if (!dlg.contains(e.relatedTarget)) caixa.classList.remove("arrastando"); });
    dlg.addEventListener("drop", (e) => {
      if (!temArquivo(e)) return;
      e.preventDefault();
      caixa.classList.remove("arrastando");
      if (!caixa.contains(e.target)) return;
      if (e.dataTransfer.files.length > 1) toast("Arraste um arquivo por vez: usei o primeiro.");
      escolher(e.dataTransfer.files[0]);
    });
    dlg.addEventListener("close", () => { if (urlDaPrevia) URL.revokeObjectURL(urlDaPrevia); });
  }
  const salvar = dlg.querySelector("[data-salvar]");
  salvar.onclick = async () => {
    const titulo = dlg.querySelector("#pst-titulo").value.trim();
    if (novo && !arquivo) { toast("Escolha a imagem ou o vídeo do post.", "erro"); return; }
    salvar.disabled = true;
    salvar.textContent = novo ? "Enviando…" : "Salvando…";
    try {
      let id = post?.id;
      if (novo) {
        const criado = await api("/api/posts", { metodo: "POST", corpo: arquivo, tipo: arquivo.type || "application/octet-stream",
          cabecalhos: { "X-Nome-Arquivo": encodeURIComponent(arquivo.name), "X-Titulo": encodeURIComponent(titulo) } });
        id = criado.id;
      }
      await api(`/api/posts/${encodeURIComponent(id)}`, { metodo: "PUT", json: { titulo, legenda: legenda.value } });
      fechar();
      avisoCentral(novo ? "Post criado: copie o link dele" : "Post salvo");
      await carregarPosts();
    } catch (e) {
      toast(e.message, "erro");
      salvar.disabled = false;
      salvar.textContent = novo ? "Enviar post" : "Salvar";
    }
  };
  document.body.append(dlg);
  dlg.showModal();
}

async function excluirPost(p) {
  const texto = `O post <b>${esc(p.titulo || "sem nome")}</b> e a arte dele saem do sistema, e o link para de mandar leads para você. Os leads que ele já trouxe continuam na sua lista.`;
  if (!(await confirmar({ titulo: "Excluir o post?", texto, botao: "Excluir", perigo: true }))) return;
  try {
    await api(`/api/posts/${encodeURIComponent(p.id)}`, { metodo: "DELETE" });
    avisoCentral("Post excluído");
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
const numeros = (p) => `<span class="pst-numeros"><span title="Vezes que o link foi aberto">${plural(p.visitas, "visita", "visitas")}</span><span>${plural(p.leads, "lead", "leads")}</span><span>${plural(p.vendidos, "venda", "vendas")}</span></span>`;
const campoDoLink = (p) => (p.link
  ? `<div class="pst-link"><input type="text" readonly value="${esc(p.link)}" aria-label="Link do post"><button type="button" class="btn" data-copiar-link>${icone("link")}<span>Copiar link</span></button></div>`
  : "");

function cartao(p) {
  const midia = ehVideo(p.tipo) ? `<video src="${arquivoDo(p)}" muted controls playsinline preload="none"></video>` : `<img src="${arquivoDo(p)}" alt="" loading="lazy">`;
  const edita = pode("posts", "editar");
  return `<article class="pst-cartao" data-id="${esc(p.id)}">
    <div class="pst-midia">${midia}${ehVideo(p.tipo) ? '<span class="pill pst-tipo">Vídeo</span>' : ""}</div>
    <div class="pst-info">
      <b class="pst-nome" title="${esc(p.titulo)}">${esc(p.titulo || "Post sem nome")}</b>
      <small class="note">Criado em ${dia(p.criadoEm)}</small>
      ${numeros(p)}
      ${p.link ? `<input class="pst-url" type="text" readonly value="${esc(p.link)}" aria-label="Link do post">` : ""}
      <div class="pst-acoes">
        ${p.link ? `<button type="button" class="btn" data-copiar-link>${icone("link")}<span>Copiar link</span></button>` : ""}
        <button type="button" class="btn" data-copiar-legenda ${p.legenda ? "" : "disabled title=\"Este post está sem legenda\""}>Copiar legenda</button>
        <a class="btn" href="${arquivoDo(p, true)}" download>Baixar ${ehVideo(p.tipo) ? "vídeo" : "imagem"}</a>
        <span class="pst-icones">${edita ? botaoIcone("editar", "Editar nome e legenda", { atributos: "data-editar" }) + botaoIcone("excluir", "Excluir o post", { atributos: "data-excluir" }) : ""}</span>
      </div>
    </div>
  </article>`;
}

function desenharLeads() {
  const box = $("#pst-leads"), leads = dados.leads;
  const quantos = (chave) => leads.filter((l) => l.situacao === chave).length;
  $("#pst-leads-conta").textContent = plural(leads.length, "lead", "leads");
  desenharCards($("#pst-cards"), SITUACOES.map((s) => ({ ...s, qtd: quantos(s.chave) })), filtro, (chave) => { filtro = chave; desenharLeads(); });
  if (!leads.length) { box.innerHTML = `<div class="status">Nenhum lead ainda. Quando alguém pedir cotação pelo link de um post seu, o pedido aparece aqui.</div>`; return; }
  const lista = leads.filter((l) => filtro === "todos" || l.situacao === filtro);
  if (!lista.length) { box.innerHTML = `<div class="status">Nenhum lead nesta situação.</div>`; return; }
  const podeGerar = pode("posts", "editar") && pode("cotacao", "editar");
  box.innerHTML = `<div class="grade-rolagem"><table class="grade-tabela pst-tabela"><thead><tr><th>Cliente</th><th>Recebido</th><th>Veio de</th><th>Cidade</th><th>Idades</th><th>Situação</th><th></th></tr></thead><tbody>${lista.map((l) => {
    const s = SITUACOES.find((x) => x.chave === l.situacao);
    const idades = l.nascimentos.map((d) => lerNascimento(d, hojeLocal()).idade).join(", ");
    return `<tr class="grade-linha" data-id="${esc(l.id)}">
      <td><div class="site-cliente"><span class="grade-nome" title="${esc(l.cliente)}">${esc(doisNomes(l.cliente))}</span><small class="site-fone">${esc(fmtFone(l.fone))}</small></div></td>
      <td class="grade-data">${esc(diaHora(l.criadoEm))}</td>
      <td>${esc(origem(l))}</td>
      <td>${esc(cidade(l))}</td>
      <td title="${esc(l.nascimentos.join("\n"))}">${esc(idades)}</td>
      <td><span class="pill ${s.classe}">${s.um}</span></td>
      <td><div class="grade-acoes">
        ${podeGerar ? `<button type="button" class="btn primary site-gerar" data-gerar>${l.situacao === "novo" ? "Gerar cotação" : "Gerar de novo"}</button>` : ""}
        ${botaoIcone("whatsapp", "Abrir conversa no WhatsApp", { href: linkConversaDireta(l.fone, "", navigator.userAgent) })}
        ${pode("posts", "editar") ? botaoIcone("excluir", "Excluir o lead", { atributos: "data-excluir-lead" }) : ""}
      </div></td>
    </tr>`;
  }).join("")}</tbody></table></div>`;
  const cada = (seletor, fazer) => box.querySelectorAll(seletor).forEach((b) => (b.onclick = () => fazer(leads.find((l) => l.id === b.closest("[data-id]").dataset.id))));
  cada("[data-gerar]", gerar);
  cada("[data-excluir-lead]", excluirLead);
}

function desenhar() {
  const lista = $("#pst-lista");
  if (!dados) { lista.innerHTML = `<div class="status">${erro ? esc(erro) : "Carregando os posts…"}</div>`; return; }
  const aviso = $("#pst-aviso");
  aviso.textContent = !dados.temLink ? "O link da internet do sistema não está ligado: os links dos posts só aparecem quando ele estiver. Fale com o administrador."
    : !dados.noAr ? "A página do site está fora do ar: quem abrir o link cai no login da equipe. Peça ao administrador para colocar a página no ar em Leads Site." : "";
  aviso.hidden = !aviso.textContent;
  const bio = dados.bio;
  $("#pst-bio").innerHTML = `<div><b>Seu link para a bio do Instagram</b><p class="note">Fixo, vale para sempre. Os leads dele também são seus.</p>${numeros(bio)}</div>${campoDoLink(bio)}`;
  $("#pst-bio").hidden = !bio.link;
  lista.innerHTML = dados.posts.length ? `<div class="pst-grade">${dados.posts.map(cartao).join("")}</div>`
    : `<div class="status">Nenhum post ainda. Clique em <b>Novo post</b> e envie a imagem ou o vídeo que você vai publicar.</div>`;
  $("#pst-bio").querySelector("[data-copiar-link]")?.addEventListener("click", () => copiar(bio.link, "Link da bio copiado"));
  lista.querySelectorAll("[data-id]").forEach((c) => {
    const p = dados.posts.find((x) => x.id === c.dataset.id);
    c.querySelector("[data-copiar-link]")?.addEventListener("click", () => copiar(p.link, "Link do post copiado"));
    c.querySelector("[data-copiar-legenda]").onclick = () => copiar(p.legenda, "Legenda copiada");
    c.querySelector("[data-editar]")?.addEventListener("click", () => janelaDoPost(p));
    c.querySelector("[data-excluir]")?.addEventListener("click", () => excluirPost(p));
  });
  desenharLeads();
}

export function iniciarPosts() {
  $("#pst-novo").onclick = () => janelaDoPost();
  addEventListener("hashchange", () => { if (location.hash === "#posts") carregarPosts(); });
}
