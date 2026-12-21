// Documentos de clientes (contratos vendidos e envio pelo link da proposta): PDF ou imagem,
// conferidos pelo conteúdo e não pela extensão.
import { basename } from "node:path";
import { tipoImagem } from "./db.js";

export const MAX_ARQUIVO = 20 * 1024 * 1024;
const EXTENSOES = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "video/mp4": "mp4", "video/quicktime": "mov" };

export function tipoDoDocumento(b) {
  if (!Buffer.isBuffer(b)) return null;
  if (b.length > 5 && b.toString("latin1", 0, 5) === "%PDF-") return "application/pdf";
  const imagem = tipoImagem(b);
  return imagem ? { jpg: "image/jpeg", png: "image/png", webp: "image/webp" }[imagem] ?? null : null;
}

// Arte de post do Instagram: imagem (JPG, PNG ou WebP) ou vídeo (MP4 ou MOV), conferidos pelo conteúdo.
// O vídeo pode ser maior, mas não muito: os posts vão junto nos backups.
export const MAX_IMAGEM_DO_POST = 10 * 1024 * 1024, MAX_VIDEO_DO_POST = 60 * 1024 * 1024;
export function tipoDoPost(b) {
  if (!Buffer.isBuffer(b)) return null;
  const imagem = tipoImagem(b);
  if (imagem) return { jpg: "image/jpeg", png: "image/png", webp: "image/webp" }[imagem];
  // MP4 e MOV começam com uma caixa "ftyp" (a marca "qt  " é do MOV); MOV antigo pode começar direto por outra caixa.
  if (b.length < 12) return null;
  const caixa = b.toString("latin1", 4, 8);
  if (caixa === "ftyp") return b.toString("latin1", 8, 12) === "qt  " ? "video/quicktime" : "video/mp4";
  return ["moov", "mdat", "wide", "free"].includes(caixa) ? "video/quicktime" : null;
}

// O nome vem no cabeçalho X-Nome-Arquivo: sem caminho nem caracteres de controle.
export function nomeDoArquivo(req, tipo) {
  let nome = "";
  try { nome = decodeURIComponent(String(req.get("X-Nome-Arquivo") || "")); } catch { /* nome inválido: usa o padrão */ }
  return basename(nome.replaceAll("\\", "/")).replace(/[\u0000-\u001f]/g, "").trim().slice(0, 150) || `documento.${EXTENSOES[tipo]}`;
}
