// Transforma o HTML da página da proposta em PNG, na tela de computador de 1440×900 do layout.
// A imagem só com as tabelas usa uma largura menor, para ficar legível no celular.
// Dentro de um SVG o navegador não busca arquivos externos: fontes e figuras entram no próprio documento.
const LARGURA = 1440, ALTURA_MINIMA = 900, ESCALA = 2;

const arquivos = new Map();
function comoDataUrl(url) {
  if (!arquivos.has(url)) {
    const dados = fetch(url).then(async (r) => {
      if (!r.ok) throw new Error(`Não consegui carregar ${url}.`);
      const blob = await r.blob();
      return new Promise((ok, erro) => {
        const leitor = new FileReader();
        leitor.onload = () => ok(leitor.result);
        leitor.onerror = () => erro(leitor.error);
        leitor.readAsDataURL(blob);
      });
    });
    dados.catch(() => arquivos.delete(url));
    arquivos.set(url, dados);
  }
  return arquivos.get(url);
}

async function embutirArquivos(doc) {
  await Promise.all([...doc.images].map(async (img) => { img.src = await comoDataUrl(img.getAttribute("src")); }));
  for (const estilo of doc.querySelectorAll("style")) {
    let css = estilo.textContent;
    for (const url of new Set([...css.matchAll(/url\((\/[^)]+)\)/g)].map((m) => m[1]))) {
      css = css.replaceAll(`url(${url})`, `url(${await comoDataUrl(url)})`);
    }
    estilo.textContent = css;
  }
}

// A altura só é conhecida depois de montar a página na largura da imagem. Com proporcaoMaxima (altura ÷ largura), a
// página que ficar mais comprida que isso é alargada aos poucos, até a larguraMaxima.
async function medir(doc, { largura, alturaMinima, proporcaoMaxima, larguraMaxima }) {
  const quadro = document.createElement("iframe");
  quadro.setAttribute("aria-hidden", "true");
  // Sem "allow-scripts": a página só é medida, nada dela roda dentro do cotador.
  quadro.setAttribute("sandbox", "allow-same-origin");
  quadro.tabIndex = -1;
  quadro.style.cssText = `position:fixed;left:-${larguraMaxima * 2}px;top:0;width:${largura}px;height:${alturaMinima}px;border:0;visibility:hidden`;
  quadro.srcdoc = `<!doctype html>${doc.documentElement.outerHTML}`;
  try {
    await new Promise((ok, erro) => {
      quadro.onload = ok;
      quadro.onerror = () => erro(new Error("Não consegui montar a página da proposta."));
      document.body.append(quadro);
    });
    const interno = quadro.contentDocument;
    // Sem barra de rolagem: ela estreitaria a página e as medidas sairiam diferentes da imagem.
    interno.documentElement.style.overflow = "hidden";
    await interno.fonts.ready;
    await Promise.all([...interno.images].map((img) => img.decode().catch(() => {})));
    const alturaAgora = () => Math.ceil(interno.documentElement.scrollHeight);
    let altura = alturaAgora();
    while (altura > largura * proporcaoMaxima && largura < larguraMaxima) {
      largura = Math.min(largura + 40, larguraMaxima);
      quadro.style.width = `${largura}px`;
      altura = alturaAgora();
    }
    // Onde a página pode ser dividida no PDF: o começo de cada bloco marcado com data-quebra.
    // data-quebra="bloco" é o começo de um assunto: o PDF prefere virar a página ali.
    const quebras = [...interno.querySelectorAll("[data-quebra]")].map((el) => ({
      y: Math.floor(el.getBoundingClientRect().top + interno.defaultView.scrollY), bloco: el.dataset.quebra === "bloco",
    }));
    return { largura, altura, quebras };
  } finally {
    quadro.remove();
  }
}

// Com comQuebras, devolve também a largura final e os pontos em que o PDF pode virar a página (em pixels da página).
export async function paginaParaPng(html, { largura: larguraInicial = LARGURA, alturaMinima = ALTURA_MINIMA, proporcaoMaxima = Infinity, larguraMaxima = larguraInicial, comQuebras = false } = {}) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  await embutirArquivos(doc);
  const { largura, altura, quebras } = await medir(doc, { largura: larguraInicial, alturaMinima, proporcaoMaxima, larguraMaxima });

  // A página usa 100vh; aqui a altura é fixa para o painel lateral ir até o fim da imagem.
  const ajuste = doc.createElement("style");
  ajuste.textContent = `.page{min-height:${altura}px}`;
  doc.head.append(ajuste);
  const xml = new XMLSerializer();
  const estilos = [...doc.querySelectorAll("style")].map((s) => xml.serializeToString(s)).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${largura}" height="${altura}"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml">${estilos}${xml.serializeToString(doc.body)}</div></foreignObject></svg>`;

  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode();

  const canvas = document.createElement("canvas");
  canvas.width = largura * ESCALA;
  canvas.height = altura * ESCALA;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((ok, erro) => canvas.toBlob((b) => (b ? ok(b) : erro(new Error("Não consegui gerar a imagem."))), "image/png"));
  return comQuebras ? { blob, quebras, largura } : blob;
}
