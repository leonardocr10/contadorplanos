// A situação da cotação é um campo de escolha colorido. O visual padrão dos campos tem fundo próprio e vence a cor
// da situação: cada uma precisa repetir o fundo dela, senão "Vendida" fica com letra branca no branco.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../public/css/app.css", import.meta.url), "utf8");

test("no campo da situação, o fundo é sempre o da própria situação", () => {
  const padrao = css.indexOf("html .fs-botao{background:");
  assert.ok(padrao > 0);
  for (const st of ["st-env", "st-neg", "st-ok", "st-off"]) {
    const fundo = css.match(new RegExp(`^\\.${st}\\{background:(var\\(--[\\w-]+\\))`, "m"))[1];
    const regra = css.indexOf(`html .fs-botao.${st}{background:${fundo}`);
    assert.ok(regra > padrao, `${st} sem o fundo ${fundo} no campo de escolha`);
  }
});
