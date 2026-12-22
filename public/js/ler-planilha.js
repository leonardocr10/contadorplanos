// Lê nomes e telefones de uma planilha do Excel (.xlsx) ou de um .csv, no próprio navegador e sem bibliotecas.
// Um .xlsx é um zip com arquivos XML; só a primeira aba é lida.
import { chaveDoFone, normFone, problemaNoFone } from "./calculo.js";

export class ErroPlanilha extends Error {}

const texto = (bytes) => new TextDecoder("utf-8").decode(bytes);
const decodificar = (s) => s
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
// Textos de um trecho do XML (um texto com formatação vem em vários pedaços); <rPh> é a pronúncia, em planilhas asiáticas.
const textosDe = (xml) => decodificar([...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "").matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(""));
const atributo = (tag, nome) => new RegExp(`\\s${nome}="([^"]*)"`).exec(tag)?.[1];

async function descomprimir(bytes) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
}

// Devolve uma função que abre um arquivo de dentro do zip pelo nome.
function abrirZip(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let fim = bytes.length - 22;
  while (fim >= 0 && v.getUint32(fim, true) !== 0x06054b50) fim--;
  if (fim < 0) throw new Error("zip");
  const partes = new Map();
  for (let i = 0, p = v.getUint32(fim + 16, true); i < v.getUint16(fim + 10, true); i++) {
    const tamanhoDoNome = v.getUint16(p + 28, true);
    partes.set(texto(bytes.subarray(p + 46, p + 46 + tamanhoDoNome)), { metodo: v.getUint16(p + 10, true), tamanho: v.getUint32(p + 20, true), inicio: v.getUint32(p + 42, true) });
    p += 46 + tamanhoDoNome + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return async (nome) => {
    const parte = partes.get(nome);
    if (!parte) return "";
    const i = parte.inicio + 30 + v.getUint16(parte.inicio + 26, true) + v.getUint16(parte.inicio + 28, true);
    const dados = bytes.subarray(i, i + parte.tamanho);
    return texto(parte.metodo ? await descomprimir(dados) : dados);
  };
}

const numeroDaColuna = (letras) => [...letras].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0) - 1;

async function linhasDoXlsx(bytes) {
  const abrir = abrirZip(bytes);
  const primeiraAba = /<sheet\s[^>]*>/.exec(await abrir("xl/workbook.xml"))?.[0] ?? "";
  const ligacao = [...(await abrir("xl/_rels/workbook.xml.rels")).matchAll(/<Relationship\s[^>]*>/g)].map((m) => m[0]).find((r) => atributo(r, "Id") === atributo(primeiraAba, "r:id"));
  const alvo = (ligacao && atributo(ligacao, "Target")) || "worksheets/sheet1.xml";
  const aba = await abrir(alvo.startsWith("/") ? alvo.slice(1) : `xl/${alvo}`);
  if (!aba) throw new Error("aba");
  const comuns = [...(await abrir("xl/sharedStrings.xml")).matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map((m) => textosDe(m[1]));
  const linhas = [];
  for (const r of aba.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
    const celulas = [];
    for (const c of r[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const tipo = atributo(c[1], "t"), valor = /<v>([\s\S]*?)<\/v>/.exec(c[2] ?? "")?.[1];
      const coluna = /^[A-Z]+/.exec(atributo(c[1], "r") ?? "")?.[0];
      let v = tipo === "s" ? comuns[Number(valor)] ?? "" : tipo === "inlineStr" ? textosDe(c[2] ?? "") : decodificar(valor ?? "");
      // Telefone guardado como número pode vir como 3.4999990001E10.
      if (!tipo && /e/i.test(v) && Number.isFinite(Number(v))) v = String(Number(v));
      celulas[coluna ? numeroDaColuna(coluna) : celulas.length] = v;
    }
    linhas.push({ numero: Number(atributo(r[1], "r")) || linhas.length + 1, celulas: Array.from(celulas, (x) => x ?? "") });
  }
  return linhas;
}

function linhasDoCsv(bytes) {
  // O Excel em português costuma salvar o .csv em Windows-1252 e com ponto e vírgula.
  let t;
  try { t = new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { t = new TextDecoder("windows-1252").decode(bytes); }
  const primeira = t.slice(0, (t.indexOf("\n") + 1 || t.length + 1) - 1);
  const separador = [";", "\t", ","].map((s) => [s, primeira.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const linhas = [];
  let celulas = [], celula = "", aspas = false;
  const fechar = () => { celulas.push(celula); linhas.push({ numero: linhas.length + 1, celulas }); celulas = []; celula = ""; };
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (aspas) {
      if (c !== '"') celula += c;
      else if (t[i + 1] === '"') { celula += '"'; i++; } else aspas = false;
    } else if (c === '"' && !celula) aspas = true;
    else if (c === separador) { celulas.push(celula); celula = ""; }
    else if (c === "\n") fechar();
    else if (c !== "\r") celula += c;
  }
  if (celula || celulas.length) fechar();
  return linhas;
}

const simples = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
// Do título mais certo para o menos certo.
const TITULOS_DE_FONE = [/whats/, /celular/, /telefone|^tel\b|fone/];
const TITULOS_DE_NOME = [/nome.*(cliente|titular)/, /^nome\b/, /cliente|titular/];
const PARECE_FONE = /^[1-9][1-9](9\d{8}|[2-5]\d{7})$/;

// As colunas vêm do título ("Nome", "Telefone"...) nas primeiras linhas; sem título, do conteúdo.
function acharColunas(linhas) {
  const procurar = (celulas, titulos, fora = -1) => {
    for (const t of titulos) { const i = celulas.findIndex((c, n) => n !== fora && t.test(simples(c))); if (i >= 0) return i; }
    return -1;
  };
  for (const [i, { celulas }] of linhas.slice(0, 10).entries()) {
    if (celulas.some((c) => PARECE_FONE.test(normFone(c)))) break;
    const fone = procurar(celulas, TITULOS_DE_FONE), nome = procurar(celulas, TITULOS_DE_NOME, fone);
    if (fone >= 0 && nome >= 0) return { nome, fone, primeira: i + 1 };
  }
  const total = Math.max(0, ...linhas.map((l) => l.celulas.length));
  const maisCheia = (serve, fora = -1) => {
    let melhor = -1, mais = 0;
    for (let c = 0; c < total; c++) {
      const n = c === fora ? 0 : linhas.filter((l) => serve(l.celulas[c] ?? "")).length;
      if (n > mais) { mais = n; melhor = c; }
    }
    return melhor;
  };
  const fone = maisCheia((v) => PARECE_FONE.test(normFone(v))), nome = maisCheia((v) => /\p{L}{2}/u.test(v), fone);
  if (fone < 0 || nome < 0) throw new ErroPlanilha("Não encontrei as colunas de nome e telefone. Na primeira linha, use os títulos Nome e Telefone.");
  return { nome, fone, primeira: 0 };
}

// Uma linha por cliente da planilha.
const umPorCliente = (clientes) => {
  const m = new Map();
  // O nome é o da última linha, e o telefone, o mais completo.
  for (const c of clientes) { const k = chaveDoFone(c.fone), antes = m.get(k)?.fone ?? ""; m.set(k, { ...c, fone: antes.length > c.fone.length ? antes : c.fone }); }
  return m;
};
// O que a planilha muda na base, sem repetir ninguém. A tela mostra este plano antes, e o servidor aplica o mesmo.
// O cliente é reconhecido pelo telefone (o nome é atualizado) ou, com telefone novo, pelo nome completo igual (o telefone é
// atualizado). Pelo nome, só quando não há dúvida: nome e sobrenome, um único cliente com ele na base e na planilha, e o
// telefone antigo fora da planilha.
export function planejarImportacao(itens, clientes) {
  const daPlanilha = umPorCliente(clientes);
  const chave = (nome) => simples(nome).replace(/\s+/g, " ");
  const porNome = (lista) => { const m = new Map(); for (const c of lista) { const k = chave(c.cliente); m.set(k, [...(m.get(k) ?? []), c]); } return m; };
  const porFone = new Map(itens.map((c) => [c.fone, c])), porChave = new Map(itens.map((c) => [chaveDoFone(c.fone), c])), nomesDaBase = porNome(itens), nomesDaPlanilha = porNome(daPlanilha.values());
  const plano = { novos: [], nomes: [], fones: [], iguais: 0 };
  for (const c of daPlanilha.values()) {
    // O mesmo número com ou sem o nono dígito é o mesmo cliente: fica o telefone mais completo.
    const atual = porFone.get(c.fone) ?? porChave.get(chaveDoFone(c.fone));
    if (atual) {
      const fone = c.fone.length > atual.fone.length ? c.fone : atual.fone;
      if (atual.cliente !== c.cliente) plano.nomes.push({ id: atual.id, ...c, fone, antes: atual.cliente });
      else if (fone !== atual.fone) plano.fones.push({ id: atual.id, ...c, fone, antes: atual.fone });
      else plano.iguais++;
      continue;
    }
    const k = chave(c.cliente), mesmoNome = nomesDaBase.get(k) ?? [];
    if (k.includes(" ") && mesmoNome.length === 1 && nomesDaPlanilha.get(k).length === 1 && !daPlanilha.has(chaveDoFone(mesmoNome[0].fone))) {
      plano.fones.push({ id: mesmoNome[0].id, ...c, antes: mesmoNome[0].fone });
    } else plano.novos.push(c);
  }
  return plano;
}

// Linhas preenchidas de um .xlsx (primeira aba) ou .csv: [{ numero, celulas }].
export async function linhasDaPlanilha(arquivo, nomeDoArquivo = "") {
  const bytes = new Uint8Array(arquivo);
  const zip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (!zip && (/\.xls$/i.test(nomeDoArquivo) || bytes[0] === 0xd0)) throw new ErroPlanilha("Este é o formato antigo do Excel (.xls). Abra no Excel, salve como .xlsx e importe de novo.");
  if (!zip && !/\.(csv|txt)$/i.test(nomeDoArquivo)) throw new ErroPlanilha("Escolha uma planilha .xlsx ou .csv.");
  let linhas;
  try {
    linhas = zip ? await linhasDoXlsx(bytes) : linhasDoCsv(bytes);
  } catch {
    throw new ErroPlanilha("Não consegui ler esta planilha. Abra no Excel, salve como .xlsx e importe de novo.");
  }
  linhas = linhas.filter((l) => l.celulas.some((c) => String(c).trim()));
  if (!linhas.length) throw new ErroPlanilha("A planilha está vazia.");
  return linhas;
}

// Devolve os clientes (um por telefone), as linhas sem nome ou telefone válido e quantas repetiam um telefone.
// No telefone repetido vale o nome da última linha.
export async function lerClientesDaPlanilha(arquivo, nomeDoArquivo = "") {
  const linhas = await linhasDaPlanilha(arquivo, nomeDoArquivo);
  const colunas = acharColunas(linhas);
  const clientes = [], lidos = new Set(), invalidas = [];
  let repetidas = 0;
  for (const { numero, celulas } of linhas.slice(colunas.primeira)) {
    const cliente = String(celulas[colunas.nome] ?? "").replace(/\s+/g, " ").trim().slice(0, 200), fone = normFone(celulas[colunas.fone]);
    // Linha sem nada nas duas colunas (total, observação) não é cliente.
    if (!cliente && !fone) continue;
    if (!cliente || problemaNoFone(fone)) { invalidas.push(numero); continue; }
    if (lidos.has(chaveDoFone(fone))) repetidas++;
    lidos.add(chaveDoFone(fone));
    clientes.push({ cliente, fone });
  }
  return { clientes: [...umPorCliente(clientes).values()], invalidas, repetidas };
}
