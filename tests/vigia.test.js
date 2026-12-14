// Vigia (religa depois de uma queda) e registro das mensagens em arquivo.
import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ESPERAS, TEMPO_ESTAVEL, vigiar } from "../server/vigia.js";
import { criarRegistro } from "../server/registro.js";

function cenario(t) {
  const erro = console.error;
  console.error = () => {};
  t.after(() => { console.error = erro; });
  const c = { ligados: [], esperas: [], saiu: null, hora: 0 };
  c.vigia = vigiar({
    ligar: (vez) => { const f = new EventEmitter(); f.vez = vez; c.ligados.push(f); return f; },
    sair: (codigo) => { c.saiu ??= codigo; },
    esperar: (f, ms) => { c.esperas.push(ms); c.proximo = f; },
    agora: () => c.hora,
  });
  c.cai = (codigo, sinal = null) => c.ligados.at(-1).emit("exit", codigo, sinal);
  return c;
}

test("religa depois de cada queda, esperando mais nas seguidas, e recomeça a conta depois de ficar no ar", (t) => {
  const c = cenario(t);
  for (let i = 0; i < 7; i++) { c.cai(1); c.proximo(); }
  assert.deepEqual(c.esperas, [...ESPERAS, ESPERAS.at(-1), ESPERAS.at(-1)]);
  assert.deepEqual([c.ligados.length, c.ligados.at(-1).vez, c.saiu], [8, 8, null]);
  c.hora += TEMPO_ESTAVEL;
  c.cai(null, "SIGKILL");
  assert.equal(c.esperas.at(-1), ESPERAS[0]);
});

test("fim normal e atualização não religam: quem trata é o iniciar.bat", (t) => {
  for (const codigo of [0, 75]) {
    const c = cenario(t);
    c.cai(codigo);
    assert.deepEqual([c.saiu, c.esperas.length, c.ligados.length], [codigo, 0, 1]);
  }
});

test("ao fechar a janela, não religa, nem durante a espera", (t) => {
  const c = cenario(t);
  c.vigia.encerrar();
  c.cai(1);
  assert.deepEqual([c.saiu, c.ligados.length], [0, 1]);
  const d = cenario(t);
  d.cai(1);
  d.vigia.encerrar();
  d.proximo();
  assert.deepEqual([d.saiu, d.ligados.length], [0, 1]);
});

test("registro: um arquivo por dia com hora e erro completo, limite de tamanho e limpeza depois de 30 dias", (t) => {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-log-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  for (const n of ["cotador-2026-11-13.log", "cotador-2026-11-14.log", "outro.txt"]) writeFileSync(join(pasta, n), "x");
  let agora = new Date(2026, 11, 14, 9, 5, 7);
  const registrar = criarRegistro(pasta, { relogio: () => agora, tamanhoMaximo: 2000 });
  registrar("INFO ", "Olá %s", "você");
  registrar("ERRO ", "Falhou:", new Error("motivo"));
  const texto = readFileSync(join(pasta, "cotador-2026-12-14.log"), "utf8");
  assert.ok(texto.startsWith("09:05:07 INFO  Olá você\n09:05:07 ERRO  Falhou: Error: motivo\n    at "));
  assert.deepEqual(readdirSync(pasta).sort(), ["cotador-2026-11-14.log", "cotador-2026-12-14.log", "outro.txt"]);
  for (let i = 0; i < 100; i++) registrar("ERRO ", "x".repeat(100));
  assert.ok(readFileSync(join(pasta, "cotador-2026-12-14.log")).length < 2300);
  agora = new Date(2026, 11, 15);
  registrar("INFO ", "outro dia");
  assert.ok(existsSync(join(pasta, "cotador-2026-12-15.log")));
  // Sem conseguir gravar, não derruba o sistema.
  criarRegistro(join(pasta, "outro.txt"))("INFO ", "nada");
});
