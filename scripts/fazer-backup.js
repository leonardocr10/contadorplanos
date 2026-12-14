// Usado pelo backup.bat: uma cópia só, com o banco, os documentos e as imagens. Funciona com o cotador aberto.
import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { completarCopia } from "../server/db.js";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
const pastaDados = process.env.COTADOR_PASTA_DADOS || join(raiz, "dados");
const pasta = process.env.COTADOR_PASTA_DADOS ? join(pastaDados, "backups") : join(raiz, "backups");
const banco = join(pastaDados, "cotador.db");
if (!existsSync(banco)) {
  console.error("Ainda não existe banco para copiar. Abra o cotador uma vez antes.");
  process.exit(1);
}
const d = new Date(), p = (n) => String(n).padStart(2, "0");
const final = join(pasta, `cotador-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.db`), parcial = `${final}.parcial`;
try {
  mkdirSync(pasta, { recursive: true });
  const origem = new DatabaseSync(banco);
  try {
    origem.prepare("VACUUM INTO ?").run(parcial);
  } finally {
    origem.close();
  }
  const { faltando } = completarCopia(parcial, { pastaImagens: join(pastaDados, "uploads"), pastaDocumentos: join(pastaDados, "documentos") });
  renameSync(parcial, final);
  if (faltando) console.error(`ATENÇÃO: ${faltando} documento(s) não foram encontrados na pasta dados\\documentos e ficaram de fora.`);
  console.log(`Backup salvo em ${final}`);
} catch (e) {
  rmSync(parcial, { force: true });
  console.error(`Não consegui fazer o backup: ${e.message}`);
  process.exit(1);
}
