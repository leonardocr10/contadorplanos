// Documentos dos clientes (contratos e aceites) em arquivos, fora do banco: o banco fica pequeno, e o backup do dia
// não para o sistema. A pasta (dados\documentos) não é servida por nenhum endereço: o conteúdo só sai pelas rotas com login.
// No banco, cada linha guarda o nome do arquivo em "arquivo". Com ele vazio, o conteúdo está na coluna "dados": é assim
// nos backups, que são um arquivo só e levam os documentos dentro.
import { createHash } from "node:crypto";
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeSync } from "node:fs";
import { join } from "node:path";

// A lixeira também guarda documentos: enquanto estão nela, o arquivo continua no disco e vai nos backups. Os
// posts do Instagram antigos podem ter uma arte guardada, que sai junto com o post.
export const TABELAS_DE_DOCUMENTOS = ["contratos_arquivos", "propostas_arquivos", "lixeira_arquivos", "posts_instagram"];
const NOME = /^[0-9a-f]{40}$/;

// O nome sai da tabela e do código do documento: refazer uma gravação interrompida cai no mesmo arquivo.
export const nomeNoDisco = (tabela, id) => createHash("sha256").update(`${tabela}/${id}`).digest("hex").slice(0, 40);

function escreverTudo(caminho, dados, modo) {
  const f = openSync(caminho, modo);
  try {
    for (let i = 0; i < dados.length;) i += writeSync(f, dados, i, dados.length - i, i);
    fsyncSync(f);
  } finally {
    closeSync(f);
  }
}

// O nome definitivo só aparece com o conteúdo inteiro já no disco.
export function gravarNoDisco(pasta, nome, dados) {
  mkdirSync(pasta, { recursive: true });
  const parcial = join(pasta, `${nome}.parcial`);
  try {
    escreverTudo(parcial, dados, "w");
    renameSync(parcial, join(pasta, nome));
  } catch (e) {
    rmSync(parcial, { force: true });
    throw e;
  }
}

export function lerDoDisco(pasta, nome) {
  if (!NOME.test(nome)) return null;
  try {
    return readFileSync(join(pasta, nome));
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
}

// Como no banco (secure_delete), o conteúdo é sobrescrito com zeros antes de sair.
export function apagarDoDisco(pasta, nome) {
  if (!NOME.test(nome)) return;
  const caminho = join(pasta, nome);
  if (!existsSync(caminho)) return;
  const zeros = Buffer.alloc(1024 * 1024), f = openSync(caminho, "r+");
  try {
    for (let i = 0, t = statSync(caminho).size; i < t;) i += writeSync(f, zeros, 0, Math.min(zeros.length, t - i), i);
    fsyncSync(f);
  } finally {
    closeSync(f);
  }
  rmSync(caminho);
}

export const documentosNoDisco = (pasta) => (existsSync(pasta) ? readdirSync(pasta).filter((n) => NOME.test(n)) : []);

export const tamanhoDaPasta = (pasta) => (pasta && existsSync(pasta)
  ? readdirSync(pasta, { withFileTypes: true }).reduce((n, d) => n + (d.isFile() ? statSync(join(pasta, d.name)).size : 0), 0) : 0);

// Põe os documentos dentro da cópia do banco. Devolve quantos não foram achados na pasta.
export function guardarDocumentosNaCopia(copia, pasta) {
  let faltando = 0;
  for (const tabela of TABELAS_DE_DOCUMENTOS) {
    // A cópia de antes de atualizar pode ser de uma versão em que os documentos ainda ficavam no banco.
    if (!copia.prepare(`PRAGMA table_info(${tabela})`).all().some((c) => c.name === "arquivo")) continue;
    const gravar = copia.prepare(`UPDATE ${tabela} SET dados = ?, arquivo = '' WHERE id = ?`);
    for (const l of copia.prepare(`SELECT id, arquivo FROM ${tabela} WHERE arquivo <> ''`).all()) {
      const dados = lerDoDisco(pasta, l.arquivo);
      if (dados) gravar.run(dados, l.id);
      else faltando++;
    }
  }
  if (copia.prepare("SELECT 1 FROM sqlite_master WHERE name = 'documentos_a_apagar'").get()) copia.exec("DELETE FROM documentos_a_apagar");
  return faltando;
}
