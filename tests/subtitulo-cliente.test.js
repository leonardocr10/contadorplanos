// Planos Unimed ON PME: o texto, a imagem e o link da cotação não repetem o tipo, as vidas e o atendimento do
// subtítulo; fica só "Com coparticipação". Os outros planos mostram o subtítulo inteiro.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildMsg, subtituloParaCliente } from "../public/js/mensagem.js";
import { montarSnapshot, renderizarProposta } from "../server/proposta-html.js";

const raiz = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const planos = JSON.parse(readFileSync(join(raiz, "dados", "planos.json"), "utf8"));
const corretor = { nome: "", fone: "", empresa: "" };

test("só os planos Unimed ON perdem o tipo e o atendimento", () => {
  assert.equal(subtituloParaCliente("Empresarial PME (2 a 99 vidas) – Atendimento em Uberlândia, com coparticipação"), "Com coparticipação");
  assert.equal(subtituloParaCliente("Empresarial PME (2 a 99 vidas) – Atendimento nacional nas Unimeds locais, com coparticipação"), "Com coparticipação");
  for (const s of ["Empresarial PME (3 a 99 vidas) – Coparticipação 30% – Apartamento – Fidelidade de 24 meses", "Coletivo por adesão (Qualicorp) – Estadual, com coparticipação", "Plam Total Adesão – plano com coparticipação"]) {
    assert.equal(subtituloParaCliente(s), s);
  }
  assert.equal(subtituloParaCliente(undefined), "");
  const mudam = planos.filter((p) => subtituloParaCliente(p.subtitulo) !== String(p.subtitulo ?? "").trim()).map((p) => p.id).sort();
  assert.deepEqual(mudam, ["unimed-pleno-on-pme", "unimed-pontual-on-pme", "unimed-udiplan-on-pme", "unimed-uniplan-on-pme"]);
});

test("o texto e a proposta do UNIMED PLENO ON trazem só \"Com coparticipação\"", () => {
  const pleno = planos.find((p) => p.id === "unimed-pleno-on-pme");
  const vidas = [0, 1, 0, 1, 0, 0, 0, 0, 0, 0];
  const msg = buildMsg({ items: [pleno], vidas, over: {}, nome: "Rogério", corretor, opts: {} });
  assert.match(msg, /🏥 \*UNIMED PLENO ON\*\n_Com coparticipação_\n/);
  assert.ok(!msg.includes("Atendimento em Uberlândia") && !msg.includes("Empresarial PME ("));
  const html = renderizarProposta(montarSnapshot(pleno, { vidas, over: {}, cliente: "Rogério", opts: {} }, corretor));
  assert.match(html, /<span class="sub">Com coparticipação<\/span>/);
  assert.ok(!html.includes("Atendimento em Uberlândia"));
});
