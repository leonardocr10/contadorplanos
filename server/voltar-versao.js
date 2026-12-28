// Volta o cotador para a versão de antes da última atualização. Usado pela tela (sistema.js) e pelo voltar-versao.bat, para
// quando a versão nova nem abre: por isso depende só do Node, e não dos outros arquivos do cotador.
import { copyFileSync, existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const COMMIT = /^[0-9a-f]{40}$/, COPIA = /^cotador-antes-de-atualizar-[\d_-]+\.db$/;
const arquivo = (pastaDados) => join(pastaDados, "atualizacao.json");

// { de, para: commits; quando: data; copia: nome do backup de antes; banco: versão do banco de antes } ou null.
export function lerAtualizacao(pastaDados) {
  try {
    const r = JSON.parse(readFileSync(arquivo(pastaDados), "utf8"));
    return COMMIT.test(r.de) && COMMIT.test(r.para) && Number.isInteger(r.banco) ? { ...r, copia: COPIA.test(r.copia) ? r.copia : "" } : null;
  } catch {
    return null;
  }
}
export const gravarAtualizacao = (pastaDados, r) => (r ? writeFileSync(arquivo(pastaDados), JSON.stringify(r, null, 2)) : rmSync(arquivo(pastaDados), { force: true }));

export function versaoDoArquivo(caminhoBanco) {
  const db = new DatabaseSync(caminhoBanco, { readOnly: true, timeout: 5000 });
  try {
    return db.prepare("PRAGMA user_version").get().user_version;
  } finally {
    db.close();
  }
}

// A versão de antes consegue usar o banco de agora? Sim, se ele não mudou ou se só ganhou coisas novas (ver migrar, em db.js).
export function bancoServe(caminhoBanco, versao) {
  const db = new DatabaseSync(caminhoBanco, { readOnly: true, timeout: 5000 });
  try {
    if (db.prepare("PRAGMA user_version").get().user_version <= versao) return true;
    const desde = JSON.parse(db.prepare("SELECT valor FROM config WHERE chave = 'bancoServeDesde'").get()?.valor ?? "null");
    return Number.isInteger(desde) && desde <= versao;
  } finally {
    db.close();
  }
}

// Deixa a cópia de antes da atualização pronta para entrar no lugar do banco: sem as imagens, que continuam na pasta delas.
export function prepararCopia(copia, destino) {
  if (!existsSync(copia)) throw new Error("a cópia dos dados de antes da atualização não está mais na pasta de backups");
  copyFileSync(copia, destino);
  const db = new DatabaseSync(destino);
  try {
    if (db.prepare("PRAGMA quick_check").get().quick_check !== "ok") throw new Error("a cópia dos dados de antes da atualização está com defeito");
    // O sinal de vida da cópia é antigo, e faria o sistema avisar uma parada que não houve (ver paradas.js).
    db.exec("DROP TABLE IF EXISTS backup_imagens; DELETE FROM config WHERE chave = 'cotadorSinal'; VACUUM");
  } finally {
    db.close();
  }
}

// Só com o banco fechado. O antivírus ou a cópia de segurança pode segurar o arquivo por um instante: tenta por 10 segundos.
export function trocarBanco(preparado, caminhoBanco) {
  const espera = new Int32Array(new SharedArrayBuffer(4));
  for (let vez = 1; ; vez++) {
    try {
      renameSync(preparado, caminhoBanco);
      for (const resto of ["-wal", "-shm", "-journal"]) rmSync(caminhoBanco + resto, { force: true });
      return;
    } catch (e) {
      if (vez >= 20) throw e;
      Atomics.wait(espera, 0, 0, 500);
    }
  }
}
