// Site fora do ar: o endereço /saude, que um serviço de fora confere, e o aviso aos administradores quando o sistema volta.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { criarApp } from "../server/app.js";
import { criarAvisos } from "../server/avisos.js";
import { Banco } from "../server/db.js";
import { criarAvisoDeParada } from "../server/paradas.js";
import { criarAppExterna, criarAppPublica } from "../server/publico.js";

const raiz = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
function abrir(t) {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-parada-")), banco = new Banco(join(pasta, "c.db"));
  let aberto = true;
  const fechar = () => { if (aberto) banco.fechar(); aberto = false; };
  t.after(() => { fechar(); rmSync(pasta, { recursive: true, force: true }); });
  return { pasta, banco, fechar };
}

test("volta de uma parada avisa só os administradores, com o horário; reiniciar rápido não avisa", (t) => {
  const { banco } = abrir(t);
  const chefe = banco.criarUsuario({ login: "chefe", senhaHash: "x", perfil: "admin" }).id, ana = banco.criarUsuario({ login: "ana", senhaHash: "x", perfil: "usuario" }).id;
  let agora = "2026-12-28T18:00:00Z";
  const nova = () => criarAvisoDeParada({ banco, avisos: criarAvisos({ banco }), relogio: () => new Date(agora) });
  const textos = (id) => banco.listarAvisos(id).itens.map((a) => a.texto);
  // Primeira vez que esta versão abre: não há o que comparar.
  assert.equal(nova().conferir(), false);
  nova().bater();
  agora = "2026-12-28T18:02:00Z";
  assert.equal(nova().conferir(), false);
  agora = "2026-12-28T19:25:00Z";
  assert.equal(nova().conferir(), true);
  nova().bater();
  agora = "2026-12-29T10:26:00Z";
  assert.equal(nova().conferir(), true);
  nova().bater();
  agora = "2027-01-02T10:26:00Z";
  nova().conferir();
  assert.deepEqual(textos(chefe), [
    "O sistema ficou fora do ar por 4 dias: de 29/12 às 07:26 até 02/01 às 07:26. Já voltou.",
    "O sistema ficou fora do ar por 15 horas e 1 minuto: de 28/12 às 16:25 até 29/12 às 07:26. Já voltou.",
    "O sistema ficou fora do ar por 1 hora e 25 minutos: de 28/12 às 15:00 até 16:25. Já voltou.",
  ]);
  assert.deepEqual(textos(ana), []);
  // Relógio do servidor que voltou no tempo não vira parada.
  agora = "2026-12-01T10:00:00Z";
  assert.equal(nova().conferir(), false);
});

test("/saude responde sem login, sem contar nada do sistema, e acusa quando o banco não responde", async (t) => {
  const { pasta, banco, fechar } = abrir(t), pastas = { pastaPublica: join(raiz, "public"), pastaUploads: join(pasta, "u") };
  banco.criarUsuario({ login: "chefe", senhaHash: "x", perfil: "admin" });
  const cotador = criarApp({ banco, ...pastas, pastaBackups: join(pasta, "b"), env: {}, exigirLogin: true });
  const s = await new Promise((ok) => { const x = criarAppExterna({ publica: criarAppPublica({ banco, ...pastas }), cotador }).listen(0, "127.0.0.1", () => ok(x)); });
  t.after(() => { s.closeAllConnections(); s.close(); });
  const ver = async (metodo = "GET") => { const r = await fetch(`http://127.0.0.1:${s.address().port}/saude`, { method: metodo }); return [r.status, await r.text(), r.headers.get("cache-control")]; };
  assert.deepEqual(await ver(), [200, "ok", "no-store"]);
  assert.deepEqual((await ver("HEAD")).slice(0, 1), [200]);
  fechar();
  assert.deepEqual(await ver(), [503, "fora do ar", "no-store"]);
});
