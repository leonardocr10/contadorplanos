// Monta o PDF da imagem, sem depender de biblioteca. Sem pontos de quebra, é uma página só com a
// proporção da imagem, para nada ser cortado; com eles, folhas A4 em pé que só viram entre uma linha e outra.
const LARGURA_PAGINA = 842; // em pontos: o lado maior de uma folha A4

const A4 = { largura: 595, altura: 842 }, MARGEM_CONTINUACAO = 24;
// Até esta proporção da folha, a página inteira é reduzida para caber numa folha só; acima, a letra
// ficaria pequena demais para ler e o PDF passa a ter mais de uma folha.
export const REDUCAO_MAXIMA = 1.7;

export function montarPdf(jpeg, larguraImagem, alturaImagem) {
  const altura = Math.round((LARGURA_PAGINA * alturaImagem / larguraImagem) * 100) / 100;
  return montarPdfPaginas([{ jpeg, larguraImagem, alturaImagem, largura: LARGURA_PAGINA, altura, topo: 0, fundo: null }]);
}

const n2 = (v) => Math.round(v * 100) / 100;

// Cada página: a imagem na largura da folha, encostada no alto (com "topo" de margem) e o fundo pintado.
export function montarPdfPaginas(paginas) {
  const objetos = ["<< /Type /Catalog /Pages 2 0 R >>", null];
  const kids = [];
  for (const p of paginas) {
    const id = objetos.length + 1;
    kids.push(`${id} 0 R`);
    // larguraDesenho e x: a imagem reduzida e centralizada para caber numa folha só.
    const larguraDesenho = p.larguraDesenho ?? p.largura, x = p.x ?? 0;
    const alturaDesenho = n2(larguraDesenho * p.alturaImagem / p.larguraImagem);
    const cor = (c) => c.map((v) => n2(v / 255)).join(" ");
    const fundo = (p.fundo ? `${cor(p.fundo)} rg 0 0 ${p.largura} ${p.altura} re f ` : "")
      // Faixa do alto da imagem (o topo escuro do comparativo) estendida até as bordas da folha.
      + (p.faixa ? `${cor(p.faixa.cor)} rg 0 ${n2(p.altura - p.topo - p.faixa.altura)} ${p.largura} ${n2(p.faixa.altura)} re f ` : "");
    const desenho = `${fundo}q ${larguraDesenho} 0 0 ${alturaDesenho} ${n2(x)} ${n2(p.altura - p.topo - alturaDesenho)} cm /Img Do Q`;
    objetos.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${p.largura} ${p.altura}] /Resources << /XObject << /Img ${id + 1} 0 R >> >> /Contents ${id + 2} 0 R >>`,
      [`<< /Type /XObject /Subtype /Image /Width ${p.larguraImagem} /Height ${p.alturaImagem} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`, p.jpeg, "\nendstream"],
      `<< /Length ${desenho.length} >>\nstream\n${desenho}\nendstream`,
    );
  }
  objetos[1] = `<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${kids.length} >>`;

  const texto = new TextEncoder();
  const partes = [];
  let posicao = 0;
  const escrever = (dado) => {
    const bytes = typeof dado === "string" ? texto.encode(dado) : dado;
    partes.push(bytes);
    posicao += bytes.length;
  };

  escrever("%PDF-1.4\n");
  const inicios = objetos.map((objeto, i) => {
    const inicio = posicao;
    escrever(`${i + 1} 0 obj\n`);
    [objeto].flat().forEach(escrever);
    escrever("\nendobj\n");
    return inicio;
  });
  const inicioTabela = posicao;
  escrever(`xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n`);
  inicios.forEach((inicio) => escrever(`${String(inicio).padStart(10, "0")} 00000 n \n`));
  escrever(`trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${inicioTabela}\n%%EOF\n`);

  const pdf = new Uint8Array(posicao);
  let destino = 0;
  for (const parte of partes) {
    pdf.set(parte, destino);
    destino += parte.length;
  }
  return pdf;
}

// Onde cortar: o último ponto de quebra que cabe na folha; sem nenhum, corta no limite.
// Um assunto que começa no último terço da folha vai inteiro para a próxima, em vez de ser dividido.
export function cortesDasPaginas(alturaTotal, alturaPrimeira, alturaSeguintes, quebras) {
  const pontos = quebras.map((q) => (typeof q === "number" ? { y: q, bloco: false } : q));
  const cortes = [];
  let inicio = 0;
  while (inicio < alturaTotal) {
    const altura = cortes.length ? alturaSeguintes : alturaPrimeira, limite = inicio + altura;
    if (limite >= alturaTotal) { cortes.push([inicio, alturaTotal]); break; }
    const cabem = pontos.filter((q) => q.y > inicio + 1 && q.y <= limite);
    const bloco = cabem.filter((q) => q.bloco && q.y >= inicio + altura * 2 / 3).at(-1);
    const ponto = (bloco ?? cabem.at(-1))?.y ?? limite;
    cortes.push([inicio, ponto]);
    inicio = ponto;
  }
  return cortes;
}

const paraJpeg = (canvas) => new Promise((ok, erro) => canvas.toBlob((b) => (b ? ok(b) : erro(new Error("Não consegui gerar o PDF."))), "image/jpeg", 0.92))
  .then(async (b) => new Uint8Array(await b.arrayBuffer()));

// A imagem vira JPEG porque o PDF guarda esse formato como está, sem precisar recodificar.
// paginas: { quebras, largura } da página que virou imagem, para dividir em folhas A4.
export async function imagemParaPdf(blob, paginas = null) {
  const figura = await createImageBitmap(blob);
  const fatia = (y, altura) => {
    const canvas = document.createElement("canvas");
    canvas.width = figura.width;
    canvas.height = altura;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(figura, 0, y, figura.width, altura, 0, 0, figura.width, altura);
    return { canvas, ctx };
  };
  try {
    if (!paginas?.quebras?.length) {
      const { canvas } = fatia(0, figura.height);
      return new Blob([montarPdf(await paraJpeg(canvas), canvas.width, canvas.height)], { type: "application/pdf" });
    }
    const escala = figura.width / paginas.largura, pxPorPonto = figura.width / A4.largura;
    const alturaFolha = A4.altura * pxPorPonto;
    if (figura.height <= alturaFolha * REDUCAO_MAXIMA) {
      // Folha única: a imagem inteira, reduzida se preciso, centralizada e com o fundo da própria imagem.
      const { canvas, ctx } = fatia(0, figura.height);
      const fundo = [...ctx.getImageData(2, canvas.height - 2, 1, 1).data.slice(0, 3)];
      const larguraDesenho = Math.min(A4.largura, A4.largura * alturaFolha / figura.height);
      // Altura da faixa do alto: até onde a primeira coluna de pixels mantém a cor do canto.
      const coluna = ctx.getImageData(2, 0, 1, canvas.height).data, topo = [...coluna.slice(0, 3)];
      let fimFaixa = 0;
      while (fimFaixa < canvas.height && Math.abs(coluna[fimFaixa * 4] - topo[0]) + Math.abs(coluna[fimFaixa * 4 + 1] - topo[1]) + Math.abs(coluna[fimFaixa * 4 + 2] - topo[2]) < 24) fimFaixa++;
      const faixa = fimFaixa > 0 && fimFaixa < canvas.height ? { cor: topo, altura: fimFaixa * larguraDesenho / canvas.width } : null;
      const pagina = { jpeg: await paraJpeg(canvas), larguraImagem: canvas.width, alturaImagem: canvas.height, largura: A4.largura, altura: A4.altura, topo: 0, fundo, faixa, larguraDesenho, x: (A4.largura - larguraDesenho) / 2 };
      return new Blob([montarPdfPaginas([pagina])], { type: "application/pdf" });
    }
    const quebras = paginas.quebras.map((q) => ({ y: Math.round(q.y * escala), bloco: q.bloco }));
    const cortes = cortesDasPaginas(figura.height, Math.floor(A4.altura * pxPorPonto), Math.floor((A4.altura - MARGEM_CONTINUACAO) * pxPorPonto), quebras);
    const lista = [];
    for (const [i, [de, ate]] of cortes.entries()) {
      const { canvas, ctx } = fatia(de, ate - de);
      // A folha recebe a cor do fundo da própria imagem, para a continuação não ficar com faixa branca.
      const fundo = [...ctx.getImageData(2, Math.max(0, canvas.height - 2), 1, 1).data.slice(0, 3)];
      lista.push({ jpeg: await paraJpeg(canvas), larguraImagem: canvas.width, alturaImagem: canvas.height, largura: A4.largura, altura: A4.altura, topo: i ? MARGEM_CONTINUACAO : 0, fundo });
    }
    return new Blob([montarPdfPaginas(lista)], { type: "application/pdf" });
  } finally {
    figura.close();
  }
}
