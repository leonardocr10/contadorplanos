import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Banco, VERSAO_DO_BANCO } from "../server/db.js";
import { bancoServe, lerAtualizacao } from "../server/voltar-versao.js";
import { criarSistema } from "../server/sistema.js";

const falso = (commits, extra = {}) => {
  const chamadas = [];
  let i = 0, reinicios = 0;
  const s = criarSistema({
    raiz: "x", podeReiniciar: () => true, reiniciar: () => reinicios++,
    rodarGit: async (...a) => { chamadas.push(a.join(" ")); if (a[0] === "pull" && extra.falha) throw new Error("falhou"); if (a[0] === "pull") i = 1; if (a[0] === "rev-list") return commits[0] === commits[1] && !extra.falha ? "0" : "1"; return commits[i]; },
    ...extra,
  });
  return { s, chamadas, reinicios: () => reinicios };
};

test("sem versão nova não reinicia", async () => {
  const f = falso(["a", "a"]);
  assert.deepEqual(await f.s.atualizar(), { atualizado: false });
  await new Promise((r) => setTimeout(r, 600));
  assert.equal(f.reinicios(), 0);
  assert.ok(f.chamadas.includes("fetch --quiet") && !f.chamadas.includes("pull --ff-only"));
});

test("com versão nova reinicia", async () => {
  const f = falso(["a", "b"]);
  assert.deepEqual(await f.s.atualizar(), { atualizado: true, reiniciando: true });
  await new Promise((r) => setTimeout(r, 600));
  assert.equal(f.reinicios(), 1);
});

test("fora do iniciar.bat só baixa e avisa", async () => {
  const f = falso(["a", "b"], { podeReiniciar: () => false });
  assert.deepEqual(await f.s.atualizar(), { atualizado: true, reiniciando: false });
});

test("falha no git não trava novas tentativas", async () => {
  const f = falso(["a", "a"], { falha: true });
  await assert.rejects(f.s.atualizar());
  await assert.rejects(f.s.atualizar());
});

test("guarda um backup antes de baixar a versão nova; sem ele, não atualiza", async () => {
  let copias = 0;
  const sem = falso(["a", "a"], { fazerBackup: () => copias++ });
  await sem.s.atualizar();
  assert.equal(copias, 0);
  const com = falso(["a", "b"], { fazerBackup: () => { assert.ok(!com.chamadas.includes("pull --ff-only")); copias++; } });
  assert.equal((await com.s.atualizar()).atualizado, true);
  assert.equal(copias, 1);
  const ruim = falso(["a", "b"], { fazerBackup: () => { throw new Error("disco cheio"); } });
  await assert.rejects(ruim.s.atualizar(), /backup de segurança falhou \(disco cheio\)/);
  assert.ok(!ruim.chamadas.includes("pull --ff-only"));
});

/* ---------- voltar a versão ---------- */
const ANTES = "a".repeat(40), DEPOIS = "b".repeat(40), COPIA = "cotador-antes-de-atualizar-2026-12-28_100000.db";
// Um cotador com banco de verdade e git de mentira, que acabou de se atualizar de ANTES para DEPOIS.
async function atualizado(t, { naAtualizacao = () => {}, extra = {} } = {}) {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-volta-")), caminho = join(pasta, "cotador.db"), copias = join(pasta, "copias");
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  mkdirSync(copias);
  const comBanco = (faz) => { const b = new Banco(caminho); try { return faz(b); } finally { b.fechar(); } };
  comBanco((b) => b.gravarValor("teste", "antes"));
  const git = { head: ANTES, chamadas: [] }, backups = [], trocas = [];
  const s = criarSistema({
    raiz: "x", pastaDados: pasta, pastaCopias: copias, podeReiniciar: () => true, reiniciar: (antesDeSair) => { trocas.push(!!antesDeSair); antesDeSair?.(); },
    fazerBackup: async (tipo) => {
      backups.push(tipo);
      const nome = tipo === "antes-de-atualizar" ? COPIA : "outra.db", db = new DatabaseSync(caminho);
      db.prepare("VACUUM INTO ?").run(join(copias, nome));
      db.close();
      return nome;
    },
    rodarGit: async (...a) => {
      git.chamadas.push(a.join(" "));
      if (a[0] === "rev-list") return "1";
      if (a[0] === "pull") git.head = DEPOIS;
      if (a[0] === "reset") git.head = a[2];
      return a[0] === "log" ? `${(a[3] ?? git.head).slice(0, 7)}|2026-12-28T10:00:00-03:00` : git.head;
    },
    ...extra,
  });
  assert.equal((await s.versao()).anterior, null);
  await s.atualizar();
  comBanco((b) => { b.gravarValor("teste", "depois"); naAtualizacao(b); });
  return { s, git, pasta, caminho, copias, backups, trocas, comBanco, esperar: () => new Promise((ok) => setTimeout(ok, 700)) };
}

test("voltar a versão mantém os dados quando o banco só ganhou coisas novas", async (t) => {
  const f = await atualizado(t), { anterior } = await f.s.versao();
  assert.deepEqual([anterior.commit, anterior.dadosVoltam], ["aaaaaaa", false]);
  assert.deepEqual(await f.s.voltar(), { voltou: true, reiniciando: true });
  await f.esperar();
  assert.deepEqual([f.git.head, f.trocas.at(-1), f.backups.at(-1)], [ANTES, false, "antes-de-voltar"]);
  assert.ok(f.git.chamadas.includes(`reset --keep ${ANTES}`));
  assert.equal(f.comBanco((b) => b.lerValor("teste")), "depois");
  // Volta uma vez só.
  assert.equal((await f.s.versao()).anterior, null);
  await assert.rejects(f.s.voltar(), /Não há uma versão anterior/);
});

test("banco que a versão de antes não entende: os dados voltam para a cópia de antes da atualização", async (t) => {
  const maisNovo = (b) => { b.db.exec(`PRAGMA user_version = ${VERSAO_DO_BANCO + 1}`); b.gravarValor("bancoServeDesde", VERSAO_DO_BANCO + 1); };
  const f = await atualizado(t, { naAtualizacao: maisNovo });
  assert.equal((await f.s.versao()).anterior.dadosVoltam, true);
  await f.s.voltar();
  await f.esperar();
  assert.equal(f.trocas.at(-1), true);
  assert.equal(f.comBanco((b) => b.lerValor("teste")), "antes");
  // Sem a cópia de antes, nada muda.
  const g = await atualizado(t, { naAtualizacao: maisNovo });
  rmSync(join(g.copias, COPIA));
  await assert.rejects(g.s.voltar(), /cópia dos dados de antes da atualização não está mais/);
  assert.equal(g.git.head, DEPOIS);
});

test("sem o backup de segurança, ou com o código mexido por fora, a versão não volta", async (t) => {
  const f = await atualizado(t);
  f.git.head = "c".repeat(40);
  assert.equal((await f.s.versao()).anterior, null);
  f.git.head = DEPOIS;
  writeFileSync(join(f.pasta, "atualizacao.json"), JSON.stringify({ de: "--upload-pack=calc", para: DEPOIS, banco: 1 }));
  assert.equal(lerAtualizacao(f.pasta), null);
  assert.equal((await f.s.versao()).anterior, null);
  let cheio = false;
  const g = await atualizado(t, { extra: { fazerBackup: async () => { if (cheio) throw new Error("disco cheio"); return COPIA; } } });
  cheio = true;
  await assert.rejects(g.s.voltar(), /Não voltei a versão: o backup de segurança falhou \(disco cheio\)/);
  assert.equal(g.git.head, DEPOIS);
  assert.ok(existsSync(join(g.pasta, "atualizacao.json")));
});

test("banco de uma versão mais nova abre se ele só ganhou coisas novas, e continua com a versão dele", (t) => {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-novo-")), caminho = join(pasta, "cotador.db");
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const nova = VERSAO_DO_BANCO + 2;
  let b = new Banco(caminho);
  b.db.exec(`ALTER TABLE contratos ADD COLUMN coisa_nova TEXT NOT NULL DEFAULT ''; PRAGMA user_version = ${nova}`);
  b.fechar();
  assert.equal(bancoServe(caminho, VERSAO_DO_BANCO), true);
  b = new Banco(caminho);
  assert.equal(b.db.prepare("PRAGMA user_version").get().user_version, nova);
  b.gravarValor("bancoServeDesde", nova);
  b.fechar();
  assert.equal(bancoServe(caminho, VERSAO_DO_BANCO), false);
  assert.throws(() => new Banco(caminho), /versão mais nova/);
});
