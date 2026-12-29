// Cópias do banco esquecidas na pasta temporária, quando o cotador é derrubado no meio de um backup ou de uma restauração.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { apagarCopiasEsquecidas } from "../server/temporarios.js";

const servidor = join(import.meta.dirname, "..", "server");

function preparar(t) {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-tmp-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const agora = new Date(2026, 11, 29, 15, 0);
  const criar = (nome, horas) => { const c = join(pasta, nome), d = new Date(agora.getTime() - horas * 3_600_000); writeFileSync(c, "x"); utimesSync(c, d, d); return nome; };
  return { pasta, criar, limpar: () => apagarCopiasEsquecidas({ pasta, relogio: () => agora }) };
}

test("apaga só as cópias paradas há mais de 6 horas que o próprio sistema fez", (t) => {
  const { pasta, criar, limpar } = preparar(t);
  const antigas = [`cotador-backup-${randomUUID()}.db`, `cotador-restaurar-${randomUUID()}.db`, `cotador-restaurar-${randomUUID()}.db-journal`];
  for (const n of antigas) criar(n, 7);
  const ficam = [
    criar(`cotador-backup-${randomUUID()}.db`, 1), // em uso
    criar("cotador-backup-de-ontem.db", 48), criar(`cotador-${randomUUID()}.db`, 48), criar(`outro-cotador-backup-${randomUUID()}.db`, 48),
    criar(`cotador-backup-${randomUUID()}.db.txt`, 48), criar("planilha.xlsx", 48),
  ];
  mkdirSync(join(pasta, "cotador-teste-abc"));
  assert.equal(limpar(), 3);
  assert.deepEqual(readdirSync(pasta).sort(), [...ficam, "cotador-teste-abc"].sort());
  assert.equal(limpar(), 0);
});

test("todo arquivo que o servidor cria na pasta temporária é reconhecido pela limpeza", (t) => {
  const { criar, limpar } = preparar(t);
  const nomes = readdirSync(servidor).filter((n) => n.endsWith(".js"))
    .flatMap((n) => [...readFileSync(join(servidor, n), "utf8").matchAll(/join\(tmpdir\(\), `([^`]+)`\)/g)].map((m) => m[1]));
  assert.ok(nomes.length >= 4);
  for (const n of nomes) criar(n.replace("${randomUUID()}", randomUUID()), 7);
  assert.equal(limpar(), nomes.length);
});
