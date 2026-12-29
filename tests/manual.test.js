// Manual de uso: cada parte marcada com data-tela aponta para uma tela de verdade (ou "admin"), e as telas do
// sistema que têm capítulo ou tópico próprio no manual estão marcadas, para quem não tem acesso não as ver.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { TELAS_DO_SISTEMA } from "../public/js/telas.js";

const raiz = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const html = readFileSync(join(raiz, "public", "manual.html"), "utf8");

test("manual: as partes marcadas por tela usam telas que existem", () => {
  const telas = new Set([...TELAS_DO_SISTEMA.map((t) => t.tela), "admin"]);
  const marcadas = [...html.matchAll(/<h[23][^>]*\sdata-tela="([^"]+)"/g)].flatMap((m) => m[1].split(/\s+/));
  assert.ok(marcadas.length >= 10);
  for (const t of marcadas) assert.ok(telas.has(t), `tela desconhecida no manual: ${t}`);
  for (const t of ["inicio", "kanban", "cotacao", "historico", "aceites", "planos", "documentos", "contratos", "financeiro", "resgate", "clientes", "mensagens", "assistente", "site", "estudo", "muse"]) {
    assert.ok(marcadas.includes(t), `o manual não marca a parte da tela ${t}`);
  }
});

test("manual: não traz nada do que é só do administrador", () => {
  assert.ok(!/administrador(?!a)|backup|Atualizar sistema|Ver como outro|data-tela="admin"|Régua de cobrança|Configurações (&gt;|›) (<\/?b>)?Usuários/i.test(html));
});
