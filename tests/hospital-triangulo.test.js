import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Banco } from "../server/db.js";
import { montarSnapshot, paraProposta } from "../server/proposta-html.js";
import { renderizarComparativo } from "../server/comparativo-html.js";

const raiz = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const seed = join(raiz, "dados", "planos.json");

test("os planos de fábrica já usam o nome Hospital do Triângulo", () => {
  const texto = readFileSync(seed, "utf8");
  assert.ok(!texto.includes("Hospital de Clínicas do Triângulo"));
  assert.ok(texto.includes("Hospital do Triângulo – Uberlândia"));
});

test("banco antigo troca Hospital de Clínicas do Triângulo por Hospital do Triângulo", (t) => {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-triangulo-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const arq = join(pasta, "cotador.db");
  let b = new Banco(arq, seed);
  const versao = b.db.prepare("PRAGMA user_version").get().user_version;
  // Volta o banco para antes da troca, com o nome antigo na rede.
  b.db.exec("UPDATE planos SET rede = REPLACE(rede, 'Hospital do Triângulo', 'Hospital de Clínicas do Triângulo')");
  b.db.exec(`PRAGMA user_version = ${versao - 1}`);
  assert.ok(b.obterPlano("plam-saude-pf").rede.includes("Hospital de Clínicas do Triângulo"));
  b.fechar();

  b = new Banco(arq, seed);
  try {
    const comNomeAntigo = b.db.prepare("SELECT COUNT(*) n FROM planos WHERE rede LIKE '%Clínicas do Triângulo%'").get().n;
    assert.equal(comNomeAntigo, 0);
    assert.ok(b.obterPlano("plam-saude-pf").rede.includes("Hospital do Triângulo"));
  } finally {
    b.fechar();
  }
});

test("no comparativo o Hospital do Triângulo aparece com o nome inteiro", () => {
  const planos = JSON.parse(readFileSync(seed, "utf8"));
  const pedido = { vidas: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0], over: {}, cliente: "", opts: { copart: true, rede: true, acom: true }, municipio: "Uberlândia" };
  const corretor = { nome: "C", fone: "34999990000", empresa: "E" };
  const snaps = ["plam-saude-pf", "amil-ouro-total"].map((id) => montarSnapshot(planos.find((p) => p.id === id), pedido, corretor));
  assert.ok(paraProposta(snaps[0]).rede.hospitais.some((h) => /^Hospital do Triângulo/.test(h)));
  const html = renderizarComparativo(snaps);
  assert.match(html, /<th scope="row">Hospital do Triângulo<\/th>/);
  assert.ok(!html.includes("Clínicas do Triângulo"));
});
