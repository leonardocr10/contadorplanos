// Documentos dos clientes em arquivos, fora do banco: passagem dos antigos, exclusão, backup, restauração e falhas.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Banco } from "../server/db.js";
import { criarBackupAutomatico } from "../server/backup-automatico.js";

const raizProjeto = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const seed = join(raizProjeto, "dados", "planos.json");
const PDF = Buffer.from("%PDF-1.4\nRG-DO-CLIENTE"), OUTRO = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(300_000, 9)]);

function preparar(t) {
  const raiz = mkdtempSync(join(tmpdir(), "cotador-doc-")), caminho = join(raiz, "cotador.db"), pasta = join(raiz, "documentos");
  const e = { raiz, caminho, pasta, banco: new Banco(caminho, seed), avisos: [] };
  const log = console.log, err = console.error;
  console.log = () => {};
  console.error = (...a) => e.avisos.push(a.join(" "));
  t.after(() => { console.log = log; console.error = err; try { e.banco.fechar(); } catch { /* já fechado */ } rmSync(raiz, { recursive: true, force: true }); });
  e.contrato = () => e.banco.criarContrato({ nome: "Maria", fone: "34999990000", plano: "AMIL OURO", valor: 300, ativacao: "2026-12-01" }).id;
  e.naPasta = () => (existsSync(pasta) ? readdirSync(pasta) : []);
  e.reabrir = () => { e.banco = new Banco(caminho, seed); return e.banco; };
  return e;
}
const pdf = (nome, dados) => ({ nome, tipo: "application/pdf", dados });

// Deixa o banco como era na versão anterior: conteúdo na coluna "dados" e sem a coluna nova.
function voltarVersao(caminho, pasta) {
  const db = new DatabaseSync(caminho);
  for (const t of ["contratos_arquivos", "propostas_arquivos"]) {
    for (const l of db.prepare(`SELECT id, arquivo FROM ${t} WHERE arquivo <> ''`).all()) db.prepare(`UPDATE ${t} SET dados = ? WHERE id = ?`).run(readFileSync(join(pasta, l.arquivo)), l.id);
    db.exec(`ALTER TABLE ${t} DROP COLUMN arquivo`);
  }
  db.exec("DROP TABLE documentos_a_apagar; PRAGMA user_version = 88");
  db.close();
  rmSync(pasta, { recursive: true });
}

test("banco antigo: os documentos passam para a pasta sem mudar nada, e o banco encolhe", (t) => {
  const e = preparar(t), c = e.contrato();
  const a = e.banco.guardarArquivoDoContrato(c, pdf("rg.pdf", PDF)), b = e.banco.guardarArquivoDoContrato(c, pdf("grande.pdf", OUTRO));
  const lista = e.banco.arquivosDosContratos([c]).get(c);
  e.banco.fechar();
  voltarVersao(e.caminho, e.pasta);
  const antes = readFileSync(e.caminho).length;
  // Antes de mudar, a cópia de segurança leva os documentos que ainda estão no banco.
  const copias = join(e.raiz, "copias"), copia = criarBackupAutomatico({ caminhoBanco: e.caminho, pastaDocumentos: e.pasta, pasta: copias }).antesDeMigrar();
  assert.ok(readFileSync(join(copias, copia)).includes("RG-DO-CLIENTE"));
  const banco = e.reabrir();
  assert.equal(e.naPasta().length, 2);
  assert.deepEqual(banco.arquivosDosContratos([c]).get(c), lista);
  assert.ok(banco.lerArquivoDoContrato(c, a.id).dados.equals(PDF) && banco.lerArquivoDoContrato(c, b.id).dados.equals(OUTRO));
  assert.equal(banco.lerArquivoDoContrato("outro", a.id), null);
  banco.fechar();
  const depois = readFileSync(e.caminho);
  assert.ok(antes - depois.length >= OUTRO.length - 8192);
  assert.ok(!depois.includes("RG-DO-CLIENTE"));
  e.reabrir();
});

test("sem conseguir gravar na pasta, os documentos continuam no banco e abrem; depois passam", (t) => {
  const e = preparar(t), c = e.contrato(), a = e.banco.guardarArquivoDoContrato(c, pdf("rg.pdf", PDF));
  e.banco.fechar();
  voltarVersao(e.caminho, e.pasta);
  writeFileSync(e.pasta, "um arquivo no lugar da pasta");
  assert.ok(e.reabrir().lerArquivoDoContrato(c, a.id).dados.equals(PDF));
  assert.match(e.avisos.join(), /continuam no banco/);
  // Documento novo não entra pela metade: dá erro, e a lista fica como estava.
  assert.throws(() => e.banco.guardarArquivoDoContrato(c, pdf("novo.pdf", PDF)));
  assert.equal(e.banco.arquivosDosContratos([c]).get(c).length, 1);
  e.banco.fechar();
  rmSync(e.pasta);
  assert.ok(e.reabrir().lerArquivoDoContrato(c, a.id).dados.equals(PDF));
  assert.equal(e.naPasta().length, 1);
});

test("aceite e contrato dividem o arquivo: ele só sai do disco quando os dois são excluídos", (t) => {
  const e = preparar(t), { banco } = e;
  const token = banco.salvarProposta({ cliente: "Maria", plano: { nome: "AMIL OURO" } }, "34999990000");
  banco.aceitarProposta(token, "Enfermaria", 300);
  const id = banco.guardarArquivoDaProposta(token, { documento: "RG", ...pdf("rg.pdf", PDF) });
  const c = banco.contratoDoAceite(token, { nome: "Maria", fone: "34999990000", plano: "AMIL OURO", valor: 300, ativacao: "2026-12-01" }).id;
  const [doc] = banco.arquivosDosContratos([c]).get(c);
  assert.equal(e.naPasta().length, 1);
  assert.equal(banco.excluirArquivoDaProposta(token, id), true);
  assert.ok(banco.lerArquivoDoContrato(c, doc.id).dados.equals(PDF));
  banco.excluirContrato(c);
  // O contrato fica na lixeira com o documento; apagar de lá tira do disco.
  assert.equal(e.naPasta().length, 1);
  banco.apagarDaLixeira(banco.listarLixeira()[0].id);
  assert.deepEqual(e.naPasta(), []);
  assert.equal(banco.db.prepare("SELECT COUNT(*) AS n FROM documentos_a_apagar").get().n, 0);
});

test("exclusão interrompida termina ao abrir, e arquivo estranho na pasta não é tocado", (t) => {
  const e = preparar(t), c = e.contrato(), a = e.banco.guardarArquivoDoContrato(c, pdf("rg.pdf", PDF));
  writeFileSync(join(e.pasta, "anotacoes.txt"), "x");
  // O cotador caiu entre excluir a linha e apagar o arquivo.
  e.banco.excluirDocumentos("contratos_arquivos", "id = ?", a.id);
  e.banco.fechar();
  assert.equal(e.naPasta().length, 2);
  e.reabrir();
  assert.deepEqual(e.naPasta(), ["anotacoes.txt"]);
});

test("backup leva os documentos dentro, e restaurar devolve e tira os que não são dele", async (t) => {
  const e = preparar(t), { banco } = e, c = e.contrato(), a = banco.guardarArquivoDoContrato(c, pdf("rg.pdf", PDF));
  const copias = join(e.raiz, "copias"), backup = criarBackupAutomatico({ caminhoBanco: e.caminho, pastaDocumentos: e.pasta, pasta: copias });
  // Duas ao mesmo tempo saem uma depois da outra.
  const [nome] = await Promise.all([backup.fazer("diario"), backup.fazer("antes-de-atualizar")]);
  assert.equal(backup.situacao().quantas, 2);
  // A cópia é igual à das versões antigas: conteúdo na linha, sem depender da pasta.
  const db = new DatabaseSync(join(copias, nome), { readOnly: true });
  const l = db.prepare("SELECT dados, arquivo FROM contratos_arquivos").get();
  db.close();
  assert.ok(Buffer.from(l.dados).equals(PDF) && l.arquivo === "");

  banco.excluirContrato(c);
  const c2 = e.contrato(), b = banco.guardarArquivoDoContrato(c2, pdf("novo.pdf", OUTRO));
  const seguranca = join(e.raiz, "antes.db");
  banco.restaurar(readFileSync(join(copias, nome)), seguranca);
  assert.ok(banco.lerArquivoDoContrato(c, a.id).dados.equals(PDF));
  assert.equal(e.naPasta().length, 1);
  // Voltar atrás com a cópia de segurança: nada se perdeu.
  banco.restaurar(readFileSync(seguranca), seguranca);
  assert.ok(existsSync(join(e.raiz, "antes-2.db")));
  assert.ok(banco.lerArquivoDoContrato(c2, b.id).dados.equals(OUTRO));
});

test("arquivo sumido da pasta: o backup sai e avisa, e a tela diz que não encontrou", async (t) => {
  const e = preparar(t), c = e.contrato(), a = e.banco.guardarArquivoDoContrato(c, pdf("rg.pdf", PDF));
  rmSync(join(e.pasta, e.naPasta()[0]));
  assert.equal(e.banco.lerArquivoDoContrato(c, a.id), null);
  const backup = criarBackupAutomatico({ caminhoBanco: e.caminho, pastaDocumentos: e.pasta, pasta: join(e.raiz, "copias") });
  assert.ok(await backup.fazer("diario"));
  assert.deepEqual([backup.situacao().faltando, backup.situacao().erro], [1, ""]);
});

test("backup.bat: uma cópia só, com os documentos", (t) => {
  const e = preparar(t), c = e.contrato();
  e.banco.guardarArquivoDoContrato(c, pdf("rg.pdf", PDF));
  execFileSync(process.execPath, ["--disable-warning=ExperimentalWarning", join(raizProjeto, "scripts", "fazer-backup.js")], { env: { ...process.env, COTADOR_PASTA_DADOS: e.raiz } });
  const [nome, ...resto] = readdirSync(join(e.raiz, "backups"));
  assert.match(nome, /^cotador-\d{4}-\d{2}-\d{2}_\d{6}\.db$/);
  assert.deepEqual(resto, []);
  assert.ok(readFileSync(join(e.raiz, "backups", nome)).includes("RG-DO-CLIENTE"));
});
