import test from "node:test";
import assert from "node:assert/strict";
import { idadeEm, lerNascimento, mascaraDeData, nascimentosDoTexto, textoDosNascimentos } from "../public/js/nascimento.js";

test("a idade só sobe no dia do aniversário", () => {
  assert.equal(idadeEm("1990-05-03", "2026-05-02"), 35);
  assert.equal(idadeEm("1990-05-03", "2026-05-03"), 36);
  assert.equal(idadeEm("1990-12-31", "2026-01-01"), 35);
  assert.equal(idadeEm("2026-01-10", "2026-12-09"), 0);
  // 29 de fevereiro: em ano comum, o aniversário conta a partir de 1º de março.
  assert.equal(idadeEm("2008-02-29", "2026-02-28"), 17);
  assert.equal(idadeEm("2008-02-29", "2026-03-01"), 18);
});

test("a data vira idade e faixa; data inválida, futura ou antiga demais é recusada", () => {
  const hoje = "2026-12-09";
  assert.deepEqual(lerNascimento("03/05/1990", hoje), { iso: "1990-05-03", idade: 36, faixa: 4 });
  // Faz 19 hoje: já passa para a faixa de 19 a 23; quem faz amanhã ainda está na de 0 a 18.
  assert.deepEqual([lerNascimento("09/12/2007", hoje).idade, lerNascimento("09/12/2007", hoje).faixa], [19, 1]);
  assert.deepEqual([lerNascimento("10/12/2007", hoje).idade, lerNascimento("10/12/2007", hoje).faixa], [18, 0]);
  assert.equal(lerNascimento("01/01/1960", hoje).faixa, 9);
  assert.equal(lerNascimento("31/02/1990", hoje).erro, "Data inválida");
  assert.equal(lerNascimento("29/02/2023", hoje).erro, "Data inválida");
  assert.equal(lerNascimento("00/05/1990", hoje).erro, "Data inválida");
  assert.equal(lerNascimento("10/12/2026", hoje).erro, "Data no futuro");
  assert.equal(lerNascimento("01/01/1899", hoje).erro, "Confira o ano");
  assert.equal(lerNascimento("3/5/1990", hoje).erro, "Use DD/MM/AAAA");
  assert.equal(lerNascimento("09/12/2026", hoje).idade, 0); // nasceu hoje
});

test("a máscara põe as barras enquanto a pessoa digita", () => {
  assert.equal(mascaraDeData("03"), "03");
  assert.equal(mascaraDeData("030"), "03/0");
  assert.equal(mascaraDeData("03051990"), "03/05/1990");
  assert.equal(mascaraDeData("03/05/19901"), "03/05/1990");
  assert.equal(mascaraDeData("ab03-05"), "03/05");
});

test("a cotação guarda data e idade, e ao reabrir quem mudou de faixa passa para a de hoje", () => {
  const texto = textoDosNascimentos([{ iso: "1990-05-03", faixa: 4 }, { iso: null, faixa: null }, { iso: "2025-06-01", faixa: 0 }], "2026-12-09");
  assert.equal(texto, "03/05/1990 – 36 anos; 01/06/2025 – 1 ano");
  // Cotada em 2026 com 18 anos (faixa 0 a 18); reaberta depois do aniversário de 19.
  const vidas = [1, 0, 0, 0, 1, 0, 0, 0, 0, 0];
  const r = nascimentosDoTexto("10/12/2007 – 18 anos; 03/05/1990 – 36 anos", vidas, "2026-12-10");
  assert.deepEqual(r.vidas, [0, 1, 0, 0, 1, 0, 0, 0, 0, 0]);
  assert.deepEqual(r.nascimentos.map((n) => n.faixa), [1, 4]);
  assert.deepEqual(vidas, [1, 0, 0, 0, 1, 0, 0, 0, 0, 0]); // não altera o original
  // Cotação antiga, sem datas (só as idades soltas): as vidas ficam como estão.
  assert.deepEqual(nascimentosDoTexto("20, 30", vidas, "2026-12-10"), { nascimentos: [], vidas });
});
