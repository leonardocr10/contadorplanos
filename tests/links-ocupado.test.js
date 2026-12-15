// Mostrar links com várias propostas: o arquivo do banco ocupado por um instante não pode virar erro na tela.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Banco } from "../server/db.js";

const seed = fileURLToPath(new URL("../dados/planos.json", import.meta.url));
const proposta = (nome) => ({ cliente: "Maria", plano: { nome } });

function abrir(t) {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-links-"));
  const banco = new Banco(join(pasta, "cotador.db"), seed);
  t.after(() => { banco.fechar(); rmSync(pasta, { recursive: true, force: true }); });
  return { banco, caminho: join(pasta, "cotador.db") };
}

test("com o banco ocupado por outro programa, os links esperam e saem", async (t) => {
  const { banco, caminho } = abrir(t);
  const outro = spawn(process.execPath, ["-e", `const { DatabaseSync } = require("node:sqlite");
    const d = new DatabaseSync(process.argv[1]); d.exec("BEGIN EXCLUSIVE"); console.log("ok");
    setTimeout(() => { d.exec("COMMIT"); d.close(); }, 500);`, caminho]);
  const saiu = new Promise((ok) => outro.once("exit", ok));
  await new Promise((ok) => outro.stdout.once("data", ok));
  assert.equal(banco.salvarPropostas([proposta("AMIL OURO"), proposta("PLAM SAÚDE")], "34999990000").length, 2);
  await saiu;
});

test("os links saem todos ou nenhum, e repetir o pedido devolve os mesmos", (t) => {
  const { banco } = abrir(t);
  const quantos = () => banco.db.prepare("SELECT COUNT(*) AS n FROM propostas").get().n;
  const circular = proposta("UNIMED PLENO ON");
  circular.eu = circular; // não vira JSON: falha depois de o primeiro link já ter sido gravado
  assert.throws(() => banco.salvarPropostas([proposta("AMIL OURO"), circular], "34999990000"));
  assert.equal(quantos(), 0);
  const lista = [proposta("AMIL OURO"), proposta("PLAM SAÚDE")];
  const tokens = banco.salvarPropostas(lista, "34999990000", "cotacao-1");
  assert.deepEqual(banco.salvarPropostas(lista, "34999990000", "cotacao-1"), tokens);
  assert.equal(quantos(), 2);
  assert.equal(banco.db.prepare("SELECT COUNT(*) AS n FROM propostas_cotacoes WHERE cotacao_id = 'cotacao-1'").get().n, 2);
});

test("a tela repete uma vez a falha passageira, e só ela", async () => {
  globalThis.document ??= { querySelector: () => null, querySelectorAll: () => [], addEventListener() {} };
  const { comNovaTentativa } = await import("../public/js/estado.js");
  const falhar = (vezes, dados) => { let n = 0; const f = async () => { if (n++ < vezes) throw Object.assign(new Error("falhou"), dados); return "links"; }; f.vezes = () => n; return f; };
  const passageira = falhar(1, { status: 502 });
  assert.equal(await comNovaTentativa(passageira, 1), "links");
  assert.equal(passageira.vezes(), 2);
  const sempre = falhar(9, { status: 500 });
  await assert.rejects(comNovaTentativa(sempre, 1));
  assert.equal(sempre.vezes(), 2);
  for (const dados of [{ status: 400 }, { status: 503, codigo: "sem_link" }, {}]) {
    const f = falhar(9, dados);
    await assert.rejects(comNovaTentativa(f, 1));
    assert.equal(f.vezes(), 1);
  }
});
