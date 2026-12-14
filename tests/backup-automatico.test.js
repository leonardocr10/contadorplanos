// Backup automático: cópia diária, cópia antes de atualizar, limpeza das antigas e segunda pasta.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { criarApp } from "../server/app.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Banco, VERSAO_DO_BANCO } from "../server/db.js";
import { copiasVencidas, criarBackupAutomatico, listarCopias } from "../server/backup-automatico.js";

const seed = join(new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"), "dados", "planos.json");
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

function preparar(t, extra = {}) {
  const raiz = mkdtempSync(join(tmpdir(), "cotador-bkp-")), caminhoBanco = join(raiz, "cotador.db"), pastaImagens = join(raiz, "uploads"), pasta = join(raiz, "copias");
  mkdirSync(pastaImagens);
  writeFileSync(join(pastaImagens, "foto.png"), PNG);
  const banco = new Banco(caminhoBanco, seed), relogio = { agora: new Date(2026, 11, 14, 9, 0) };
  const backup = criarBackupAutomatico({ caminhoBanco, pastaImagens, pasta, relogio: () => relogio.agora, ...extra });
  const log = console.log, err = console.error;
  console.log = console.error = () => {};
  t.after(() => { console.log = log; console.error = err; try { banco.fechar(); } catch { /* já fechado */ } rmSync(raiz, { recursive: true, force: true }); });
  return { raiz, caminhoBanco, pastaImagens, pasta, banco, relogio, backup };
}

test("uma cópia por dia, depois das 3h, e ela restaura o banco e as imagens", async (t) => {
  const { pasta, banco, relogio, backup, pastaImagens } = preparar(t);
  banco.criarUsuario({ login: "ana", senhaHash: "x" });
  relogio.agora = new Date(2026, 11, 14, 2, 59);
  assert.equal(await backup.doDia(), null);
  relogio.agora = new Date(2026, 11, 14, 3, 5);
  const nome = await backup.doDia();
  assert.equal(nome, "cotador-diario-2026-12-14_030500.db");
  assert.equal(await backup.doDia(), null);
  relogio.agora = new Date(2026, 11, 15, 8, 0);
  assert.ok(await backup.doDia());
  assert.deepEqual([backup.situacao().quantas, backup.situacao().erro], [2, ""]);
  assert.ok(readdirSync(pasta).every((n) => n.endsWith(".db")));

  banco.criarUsuario({ login: "bia", senhaHash: "x" });
  rmSync(join(pastaImagens, "foto.png"));
  banco.restaurar(readFileSync(join(pasta, nome)), null, pastaImagens);
  assert.deepEqual(banco.listarUsuarios().map((u) => u.login), ["ana"]);
  assert.ok(readFileSync(join(pastaImagens, "foto.png")).equals(PNG));
});

test("limpeza: 7 diárias, uma por semana em 5 semanas e 3 de atualização; o resto da pasta não é tocado", async (t) => {
  const { pasta, relogio, backup } = preparar(t);
  mkdirSync(pasta);
  const p = (n) => String(n).padStart(2, "0");
  for (let i = 1; i <= 90; i++) {
    const d = new Date(2026, 11, 14 - i);
    writeFileSync(join(pasta, `cotador-diario-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_030000.db`), "x");
  }
  for (let i = 1; i <= 5; i++) writeFileSync(join(pasta, `cotador-antes-de-atualizar-2026-12-0${i}_100000.db`), "x");
  for (const meu of ["cotador-2026-01-01_1000.db", "cotador-antes-de-restaurar-2026-01-01_1000.db", "anotacoes.txt"]) writeFileSync(join(pasta, meu), "x");
  await backup.doDia();
  const copias = listarCopias(pasta), diarios = copias.filter((c) => c.tipo === "diario");
  assert.equal(diarios[0].dia, "2026-12-14");
  assert.ok(diarios.length >= 10 && diarios.length <= 12, String(diarios.length));
  assert.ok(diarios.at(-1).dia >= "2026-11-08" && diarios.at(-1).dia <= "2026-11-22", diarios.at(-1).dia);
  assert.equal(copias.filter((c) => c.tipo !== "diario").length, 3);
  assert.ok(existsSync(join(pasta, "cotador-2026-01-01_1000.db")) && existsSync(join(pasta, "cotador-antes-de-restaurar-2026-01-01_1000.db")) && existsSync(join(pasta, "anotacoes.txt")));
  // Dia após dia, as cópias semanais continuam existindo.
  for (let i = 1; i <= 40; i++) { relogio.agora = new Date(2026, 11, 14 + i, 9); await backup.doDia(); }
  const dias = listarCopias(pasta).filter((c) => c.tipo === "diario");
  assert.ok(dias.length >= 10);
  assert.ok((dias[0].quando - dias.at(-1).quando) / 86_400_000 >= 21);
  assert.equal(copiasVencidas(listarCopias(pasta)).length, 0);
});

test("ao abrir com uma versão que muda o banco, guarda antes uma cópia de como ele estava", async (t) => {
  const { caminhoBanco, pasta, banco, backup } = preparar(t);
  assert.equal(backup.antesDeMigrar(), null);
  banco.db.exec(`PRAGMA user_version = ${VERSAO_DO_BANCO - 1}`);
  banco.fechar();
  assert.match(backup.antesDeMigrar(), /^cotador-antes-de-atualizar-/);
  assert.equal(listarCopias(pasta).length, 1);
  assert.equal(criarBackupAutomatico({ caminhoBanco: caminhoBanco + "-nao-existe", pasta }).antesDeMigrar(), null);
});

test("falha aparece na situação, não deixa arquivo pela metade e é tentada de novo", async (t) => {
  const { raiz, caminhoBanco, pasta, backup, relogio } = preparar(t);
  const quebrado = join(raiz, "quebrado.db");
  writeFileSync(quebrado, "isto não é um banco de dados, só um texto qualquer para o teste");
  const ruim = criarBackupAutomatico({ caminhoBanco: quebrado, pasta, relogio: () => relogio.agora });
  assert.equal(await ruim.doDia(), null);
  assert.ok(ruim.situacao().erro);
  await assert.rejects(ruim.fazer("antes-de-atualizar"));
  assert.deepEqual(readdirSync(pasta), []);
  assert.ok(existsSync(caminhoBanco) && await backup.doDia());
});

test("a segunda pasta recebe a mesma cópia; se ela sumir, avisa e o backup local continua", async (t) => {
  const { raiz, pasta, caminhoBanco, relogio } = preparar(t);
  const pastaExtra = join(raiz, "hd-externo"), b = criarBackupAutomatico({ caminhoBanco, pasta, pastaExtra, relogio: () => relogio.agora });
  await b.doDia();
  await b.extraPronta();
  assert.match(b.situacao().erroExtra, /não foi encontrada/);
  assert.equal(b.situacao().quantas, 1);
  mkdirSync(pastaExtra);
  relogio.agora = new Date(2026, 11, 15, 9, 0);
  const nome = await b.doDia();
  await b.extraPronta();
  assert.equal(b.situacao().erroExtra, "");
  assert.ok(readFileSync(join(pastaExtra, nome)).equals(readFileSync(join(pasta, nome))));
});

test("cópias feitas à mão: só saem com prazo escolhido, pela idade, e só as do cotador", async (t) => {
  const { raiz, pasta, banco, caminhoBanco, relogio } = preparar(t);
  const pastaAMao = join(raiz, "backups");
  mkdirSync(join(pastaAMao, "uploads-2026-11-01_1000"), { recursive: true });
  writeFileSync(join(pastaAMao, "uploads-2026-11-01_1000", "a.png"), PNG);
  for (const n of ["cotador-2026-11-01_1000.db", "cotador-antes-de-restaurar-x.db", "outro.db", "anotacoes.txt"]) writeFileSync(join(pastaAMao, n), "x");
  // As datas de criação não dá para forjar: quem anda é o relógio.
  const dia = 86_400_000, depois = (n) => { relogio.agora = new Date(Date.now() + n * dia); };
  const backup = criarBackupAutomatico({ caminhoBanco, pasta, pastaAMao, lerPrazo: () => banco.lerPrazoDosBackups(), relogio: () => relogio.agora });
  const app = criarApp({ banco, backup, pastaPublica: raiz, pastaUploads: join(raiz, "uploads"), pastaBackups: pastaAMao, env: {} });
  const servidor = await new Promise((r) => { const s = app.listen(0, "127.0.0.1", () => r(s)); });
  t.after(() => new Promise((r) => { servidor.closeAllConnections(); servidor.close(r); }));
  const prazo = async (dias) => {
    const r = await fetch(`http://127.0.0.1:${servidor.address().port}/api/backup/prazo`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dias }) });
    return { status: r.status, corpo: await r.json() };
  };
  depois(400);
  assert.equal(backup.limparAMao(), 0);
  for (const ruim of [1, "30", -7, null]) assert.equal((await prazo(ruim)).status, 400);
  // Sem nenhuma cópia automática, nada é apagado.
  assert.equal((await prazo(30)).corpo.apagadas, 0);
  assert.equal(readdirSync(pastaAMao).length, 5);
  depois(10);
  await backup.fazer("diario");
  const { aMao } = backup.situacao();
  assert.deepEqual([aMao.quantas, aMao.prazo, aMao.porPrazo.find((p) => p.dias === 7).quantas, aMao.porPrazo.find((p) => p.dias === 30).quantas], [3, 30, 3, 0]);
  assert.equal((await prazo(30)).corpo.apagadas, 0);
  // A volta diária aplica o prazo.
  depois(31);
  relogio.agora.setHours(12);
  assert.ok(await backup.doDia());
  assert.deepEqual(readdirSync(pastaAMao).sort(), ["anotacoes.txt", "outro.db"]);
  assert.deepEqual(banco.lerConfig(), { nome: "", fone: "", empresa: "" });
});
