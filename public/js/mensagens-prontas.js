// Tela "Mensagens Prontas": a mensagem do WhatsApp dos planos vendidos. Os de CNPJ se agrupam por operadora (a mensagem
// é a mesma para todos os planos AMIL CNPJ, por exemplo); os de adesão não, porque cada um tem a sua administradora.
// O agrupamento é só desta tela.
// Cada login escreve as suas; as do administrador são a padrão de quem ainda não escreveu a sua. Em Contratos vendidos,
// o botão do WhatsApp abre a mensagem do grupo do plano do contrato; sem nenhuma, o aviso de plano ativo.
import { $, S, api, avisoCentral, eAdmin, esc, pode, toast } from "./estado.js";
import { MENSAGEM_PRONTA_MODELO, preencherMensagemPronta, waHtml } from "./mensagem.js";
import { normalizar } from "./filtro-select.js";
import { paginaParaPng } from "./imagem-proposta.js";

const TIPOS = { PF: "Adesão (PF)", CNPJ: "CNPJ" };
let grupos = [], aba = "PF", busca = "", aberto = "";
// Texto em edição do grupo aberto: trocar de aba ou redesenhar a lista não perde o que foi escrito.
let rascunho = null;
// Imagem do texto salvo do grupo aberto: { grupo, texto, blob, url } ou, se falhou, { grupo, texto, erro }. Ela é feita
// sozinha ao abrir o grupo e ao salvar; o texto em edição não muda a imagem até ser salvo.
let imagem = null, gerando = "";
// Mesma largura da imagem das tabelas de coparticipação e carências, legível no celular.
const LAYOUT_IMAGEM = { largura: 1080, alturaMinima: 200 };

// Os grupos com os seus planos e a mensagem de cada um (vazia quando não tem).
export async function carregarMensagensProntas() {
  if (!pode("mensagens") && !pode("contratos")) return [];
  grupos = await api("/api/mensagens-prontas");
  if (!$("#v-mensagens").hidden) renderMensagensProntas();
  return grupos;
}

// Mensagens que valem para o plano vendido: a do login, senão a padrão. O contrato guarda só o nome do plano, e alguns
// nomes existem em adesão e em CNPJ; nesse caso volta uma opção para cada tipo que tiver mensagem.
export function mensagensProntasDoPlano(nome) {
  const alvo = normalizar(String(nome || "").trim());
  return grupos
    .filter((g) => g.planos.some((p) => normalizar(p.trim()) === alvo) && (g.texto || g.padrao))
    .map((g) => ({ id: g.id, rotulo: `${g.nome} · ${TIPOS[g.tipo] ?? g.tipo}`, texto: g.texto || g.padrao }));
}

const doTipo = () => grupos.filter((g) => g.tipo === aba);
// A busca acha o grupo pelo nome da operadora ou de qualquer plano dele.
const achados = () => {
  const termo = normalizar(busca);
  return termo ? doTipo().filter((g) => [g.nome, ...g.planos].some((n) => normalizar(n).includes(termo))) : doTipo();
};
const grupoAberto = () => grupos.find((g) => g.id === aberto) ?? null;
const qtdPlanos = (g) => `${g.planos.length} ${g.planos.length === 1 ? "plano" : "planos"}`;
// Só os grupos de CNPJ juntam vários planos; na adesão, cada linha é um plano.
const agrupa = (g) => g.tipo === "CNPJ";

export function renderMensagensProntas() {
  const g = grupoAberto();
  if (aberto && !g) { aberto = ""; rascunho = null; }
  renderAbas();
  renderLista();
  $("#msg-vazio").hidden = !!g;
  $("#msg-plano-tela").hidden = !g;
  if (g) renderGrupo(g);
}

function renderAbas() {
  $("#msg-abas").innerHTML = Object.entries(TIPOS).map(([tipo, nome]) => {
    const lista = grupos.filter((g) => g.tipo === tipo);
    const prontas = lista.filter((g) => g.texto).length;
    return `<button type="button" class="cfg-item" data-tipo="${tipo}" aria-current="${tipo === aba}" title="${prontas} de ${lista.length} ${tipo === "CNPJ" ? "operadoras" : "planos"} com mensagem sua">${nome} <span class="cat-qtd">${prontas}/${lista.length}</span></button>`;
  }).join("");
  $("#msg-abas").querySelectorAll("[data-tipo]").forEach((b) => (b.onclick = () => {
    if (aba === b.dataset.tipo) return;
    aba = b.dataset.tipo;
    aberto = "";
    rascunho = null;
    renderMensagensProntas();
  }));
}

function renderLista() {
  const lista = achados(), box = $("#msg-planos");
  if (!lista.length) {
    box.innerHTML = `<div class="status">${doTipo().length ? `Nenhum${aba === "CNPJ" ? "a operadora encontrada" : " plano encontrado"} com essa busca.` : `Nenhum plano de ${TIPOS[aba]} cadastrado.`}</div>`;
    return;
  }
  box.innerHTML = lista.map((g) => `<div class="catrow${g.id === aberto ? " visto" : ""}" data-id="${esc(g.id)}">
      <button type="button" class="cat-nome" aria-current="${g.id === aberto}">${esc(g.nome)}${agrupa(g) ? ` <span class="msg-qtd">${qtdPlanos(g)}</span>` : ""}</button>
      ${g.texto ? `<span class="pill st-ok msg-selo" title="Você escreveu a mensagem destes planos">Pronta</span>`
    : g.padrao ? `<span class="pill msg-selo" title="Usa a mensagem padrão do administrador">Padrão</span>` : ""}
    </div>`).join("");
  box.querySelectorAll(".catrow[data-id]").forEach((row) => (row.querySelector("button").onclick = () => abrirGrupo(row.dataset.id)));
}

function abrirGrupo(id) {
  aberto = id;
  rascunho = null;
  renderMensagensProntas();
  if (matchMedia("(max-width:900px)").matches) $(".msg-detalhe").scrollIntoView({ block: "start" });
  else if (pode("mensagens", "editar")) $("#msg-texto").focus({ preventScroll: true });
}

// Exemplo de como chega ao cliente: uma cliente fictícia, o primeiro plano do grupo e os dados de quem usa o sistema.
const exemplo = (texto, g) => preencherMensagemPronta(texto, { cliente: "Maria", plano: g.planos[0], corretor: S.cor || {} });

function renderGrupo(g) {
  const edita = pode("mensagens", "editar");
  const texto = rascunho ?? g.texto;
  $("#msg-titulo").textContent = `${g.nome} · ${TIPOS[g.tipo] ?? g.tipo}`;
  $("#msg-situacao").textContent = g.texto
    ? `Sua mensagem${g.atualizadoEm ? `, atualizada em ${new Date(g.atualizadoEm).toLocaleDateString("pt-BR")}` : ""}.${eAdmin() ? " Ela é a padrão de quem ainda não escreveu a sua." : ""}`
    : g.padrao ? `Você ainda não escreveu a sua: os seus contratos ${agrupa(g) ? "destes planos" : "deste plano"} usam a mensagem padrão do administrador, mostrada abaixo.`
    : "Sem mensagem pronta: Contratos vendidos usa o aviso de plano ativo.";
  $("#msg-planos-grupo").hidden = !agrupa(g);
  $("#msg-planos-grupo").innerHTML = `<summary>Vale para ${g.planos.length === 1 ? "o plano" : `os ${qtdPlanos(g)}`} ${esc(g.nome)} de ${esc(TIPOS[g.tipo] ?? g.tipo)}</summary><p>${g.planos.map(esc).join(" · ")}</p>`;
  const campo = $("#msg-texto");
  if (edita && document.activeElement !== campo) campo.value = texto;
  $("#msg-excluir").hidden = !g.texto;
  renderPrevia(g, texto);
}

// Sem texto próprio, a prévia mostra a padrão do administrador, que é a que vai para o cliente.
function renderPrevia(g, texto) {
  const vale = texto.trim() || g.padrao;
  renderImagem(g, texto);
  $("#msg-previa").innerHTML = vale
    ? waHtml(exemplo(vale, g))
    : `<span class="note">Escreva a mensagem para ver como ela chega ao cliente.</span>`;
  // Faixa de cima: de onde sai a mensagem e qual texto vale; embaixo, com que dados o exemplo foi montado.
  const naoSalvo = pode("mensagens", "editar") && texto.trim() !== (g.texto || "").trim();
  const quem = agrupa(g) ? "um destes planos" : "este plano";
  $("#msg-previa-aviso").innerHTML = naoSalvo && texto.trim()
    ? `<b>Texto ainda não salvo.</b> Clique em Salvar para ele valer em <b>Contratos vendidos</b>.`
    : texto.trim()
    ? `Sai pelo botão do WhatsApp em <b>Contratos vendidos</b>, para quem comprou ${quem}.`
    : g.padrao
    ? `<b>Mensagem padrão do administrador.</b> Vale para os seus contratos até você escrever a sua.`
    : `<b>Sem mensagem pronta.</b> Em Contratos vendidos, vai o aviso de plano ativo.`;
  $("#msg-previa-exemplo").textContent = vale ? `Exemplo com a cliente Maria, o plano ${g.planos[0]} e os seus dados de corretor.` : "";
}

function descartarImagem() {
  imagem = null;
}

/* ---------- imagem da mensagem (também usada em Contratos vendidos) ---------- */
// Uma imagem por dono e texto, feita uma vez só. O dono é o grupo (tela Mensagens Prontas, do texto salvo) ou o contrato
// (Contratos vendidos, da mensagem do painel, já com o nome do cliente). Quando o texto do dono muda, a imagem antiga
// sai da memória.
const imagens = new Map();
export function imagemDaMensagem(grupo, texto, dono = grupo) {
  const k = `${dono}\n${texto}`;
  if (!imagens.has(k)) {
    for (const [outra, antiga] of imagens) {
      if (outra.startsWith(`${dono}\n`)) { imagens.delete(outra); antiga.then((i) => URL.revokeObjectURL(i.url), () => {}); }
    }
    const nova = api(`/api/mensagens-prontas/${encodeURIComponent(grupo)}/imagem`, { metodo: "POST", json: { texto } })
      .then(({ html }) => paginaParaPng(html, LAYOUT_IMAGEM))
      .then((blob) => ({ blob, url: URL.createObjectURL(blob) }));
    // Se falhar, a próxima vez tenta de novo.
    nova.catch(() => imagens.delete(k));
    imagens.set(k, nova);
  }
  return imagens.get(k);
}

export function baixarImagemDaMensagem({ url }, nome) {
  const a = document.createElement("a");
  a.href = url;
  a.download = `Mensagem ${nome}`.replace(/[\\/:*?"<>|]/g, "").trim() + ".png";
  document.body.append(a);
  a.click();
  a.remove();
}

// Em endereço sem HTTPS o navegador recusa copiar imagem: aí ela é baixada.
export async function copiarImagemDaMensagem(img, nome) {
  try {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": img.blob })]);
    toast("Imagem copiada: cole na conversa do WhatsApp", "sucesso");
  } catch (e) {
    console.error("Falha ao copiar a imagem:", e);
    baixarImagemDaMensagem(img, nome);
    toast("O navegador só copia imagem em endereço com HTTPS: ela foi baixada. Arraste o arquivo para a conversa", "erro");
  }
}

// Clique na imagem: abre ampliada, na mesma janela da imagem da proposta (ajustada à tela; clicar nela amplia),
// com copiar e baixar embaixo. A janela é criada uma vez e serve às duas telas.
let janela = null;
export function ampliarImagemDaMensagem(img, nome) {
  if (!janela) {
    janela = document.createElement("dialog");
    janela.className = "visor";
    janela.setAttribute("aria-labelledby", "visor-msg-titulo");
    janela.innerHTML = `<header class="visor-topo">
        <div class="visor-nome"><h2 id="visor-msg-titulo"></h2></div>
        <div class="visor-botoes">
          <button class="btn" type="button" data-zoom aria-pressed="false">Ampliar</button>
          <button class="gaveta-fechar" type="button" data-fechar aria-label="Fechar">×</button>
        </div>
      </header>
      <div class="visor-corpo" data-corpo><img alt="Imagem da mensagem para o cliente"></div>
      <footer class="visor-rodape">
        <button class="btn" type="button" data-baixar>Baixar imagem</button>
        <button class="btn primary" type="button" data-copiar>Copiar imagem</button>
      </footer>`;
    document.body.append(janela);
    const corpo = janela.querySelector("[data-corpo]"), zoom = janela.querySelector("[data-zoom]");
    const definirZoom = (ligado) => {
      corpo.classList.toggle("zoom", ligado);
      corpo.scrollTo(0, 0);
      zoom.textContent = ligado ? "Ajustar à tela" : "Ampliar";
      zoom.setAttribute("aria-pressed", ligado);
    };
    const alternar = () => definirZoom(!corpo.classList.contains("zoom"));
    zoom.onclick = alternar;
    corpo.querySelector("img").onclick = alternar;
    janela.querySelector("[data-fechar]").onclick = () => janela.close();
    // Clique fora da imagem, no fundo escuro, fecha.
    janela.onclick = (e) => { if (e.target === janela) janela.close(); };
    janela.onclose = () => definirZoom(false);
  }
  janela.querySelector("h2").textContent = `Imagem da mensagem · ${nome}`;
  janela.querySelector("[data-corpo] img").src = img.url;
  janela.querySelector("[data-baixar]").onclick = () => baixarImagemDaMensagem(img, nome);
  janela.querySelector("[data-copiar]").onclick = () => copiarImagemDaMensagem(img, nome);
  janela.showModal();
}

// O texto que vale para o cliente depois de salvo: o do login, senão a padrão do administrador.
const textoSalvo = (g) => (g.texto || g.padrao || "").trim();
const chave = (g, texto) => `${g.id}\n${texto}`;

function renderImagem(g, emEdicao) {
  const texto = textoSalvo(g);
  if (imagem && imagem.grupo !== g.id) descartarImagem();
  const pronta = imagem && !imagem.erro && imagem.texto === texto;
  const falhou = imagem?.erro && imagem.texto === texto;
  if (texto && !pronta && !falhou && gerando !== chave(g, texto)) gerarImagem(g, texto);
  const naoSalvo = pode("mensagens", "editar") && !!emEdicao.trim() && emEdicao.trim() !== (g.texto || "").trim();
  $("#msg-imagem-caixa").hidden = !pronta;
  if (pronta && $("#msg-imagem-img").getAttribute("src") !== imagem.url) $("#msg-imagem-img").src = imagem.url;
  $("#msg-imagem-aviso").textContent = !texto ? "Salve a mensagem para ter a imagem."
    : falhou ? `Não consegui gerar a imagem: ${imagem.erro}`
    : !pronta ? "Gerando a imagem…"
    : naoSalvo ? "A imagem é do texto salvo: clique em Salvar para ela mudar."
    : "Sem o nome do cliente: a mesma imagem serve para todos que compraram este plano.";
}

async function gerarImagem(g, texto) {
  gerando = chave(g, texto);
  let nova;
  try {
    const { blob, url } = await imagemDaMensagem(g.id, texto);
    nova = { grupo: g.id, texto, blob, url };
  } catch (e) {
    console.error("Falha ao gerar a imagem da mensagem:", e);
    nova = { grupo: g.id, texto, erro: e.message };
  }
  if (gerando !== chave(g, texto)) return;
  gerando = "";
  imagem = nova;
  const aberto = grupoAberto();
  if (aberto) renderPrevia(aberto, rascunho ?? aberto.texto);
}

const baixarImagem = () => imagem?.url && baixarImagemDaMensagem(imagem, grupoAberto()?.nome ?? "");
const copiarImagem = () => imagem?.url && copiarImagemDaMensagem(imagem, grupoAberto()?.nome ?? "");

async function salvar(texto) {
  const g = grupoAberto();
  if (!g) return;
  const botao = $("#msg-salvar");
  botao.disabled = true;
  try {
    const salvo = await api(`/api/mensagens-prontas/${encodeURIComponent(g.id)}`, { metodo: "PUT", json: { texto } });
    grupos = grupos.map((x) => (x.id === salvo.id ? salvo : x));
    rascunho = null;
    $("#msg-texto").value = salvo.texto;
    renderMensagensProntas();
    avisoCentral(salvo.texto ? "Mensagem salva com sucesso" : "Mensagem excluída");
  } catch (e) {
    toast(`Não deu para salvar: ${e.message}`, "erro");
  }
  botao.disabled = false;
}

export function iniciarMensagensProntas() {
  $("#msg-imagem-copiar").onclick = copiarImagem;
  $("#msg-imagem-baixar").onclick = baixarImagem;
  $("#msg-imagem-abrir").onclick = () => imagem?.url && ampliarImagemDaMensagem(imagem, grupoAberto()?.nome ?? "");
  $("#msg-busca").oninput = (e) => { busca = e.target.value; renderLista(); };
  $("#msg-texto").oninput = (e) => {
    rascunho = e.target.value;
    const g = grupoAberto();
    if (g) renderPrevia(g, rascunho);
  };
  $("#msg-salvar").onclick = () => {
    const texto = $("#msg-texto").value.trim();
    if (!texto) return toast("Escreva a mensagem antes de salvar. Para tirar a mensagem, use Excluir mensagem.", "erro");
    salvar(texto);
  };
  $("#msg-modelo").onclick = () => {
    const campo = $("#msg-texto");
    if (campo.value.trim() && !confirm("Trocar o texto escrito pelo texto padrão?")) return;
    const g = grupoAberto();
    campo.value = rascunho = g?.padrao || MENSAGEM_PRONTA_MODELO;
    if (g) renderPrevia(g, rascunho);
    campo.focus();
  };
  $("#msg-excluir").onclick = () => {
    const g = grupoAberto();
    if (!confirm(`Excluir a sua mensagem de ${g?.nome ?? "destes planos"}? Os seus contratos voltam a usar ${g?.padrao ? "a mensagem padrão do administrador" : "o aviso de plano ativo"}.`)) return;
    salvar("");
  };
}
