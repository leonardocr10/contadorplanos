import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { escreverTabela, lerTabela } from "../public/js/tabela-editor.js";

const raiz = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const planos = JSON.parse(readFileSync(join(raiz, "dados", "planos.json"), "utf8"));
const PADRAO = ["Procedimento", "Valor"];
// Mesmo texto, sem diferença de espaços em volta das barras.
const normal = (t) => String(t || "").split("\n").map((l) => l.split("|").map((c) => c.trim()).join(" | ")).filter((l) => l.replace(/[|\s]/g, "")).join("\n");

test("abrir e salvar a tabela em linhas não muda nenhuma tabela dos planos", () => {
  for (const p of planos) {
    for (const campo of ["copartTabela", "carenciaTabela"]) {
      if (!String(p[campo] || "").includes("|")) continue;
      assert.equal(normal(escreverTabela(lerTabela(p[campo], PADRAO))), normal(p[campo]), `${p.id} ${campo}`);
    }
  }
});

test("linha mais curta que o cabeçalho continua curta ao salvar", () => {
  const texto = "Cobertura | Contratual | Promocional\nUrgência | 24 horas\nParto | 300 dias | 180 dias";
  const tabela = lerTabela(texto, PADRAO);
  assert.deepEqual(tabela.itens[0], ["Urgência", "24 horas", ""]);
  assert.equal(escreverTabela(tabela), texto);
});

test("tabela vazia usa os títulos padrão e salva vazia", () => {
  const tabela = lerTabela("", PADRAO);
  assert.deepEqual(tabela, { titulos: ["Procedimento", "Valor"], itens: [] });
  tabela.itens.push(["", ""]);
  assert.equal(escreverTabela(tabela), "");
});

test("a barra digitada num campo não quebra as colunas", () => {
  const tabela = { titulos: ["Procedimento", "Valor"], itens: [["Consulta | PS", "R$ 30,00"], ["", ""], ["Exame\ncomplementar", "R$ 5,00"]] };
  assert.equal(escreverTabela(tabela), "Procedimento | Valor\nConsulta / PS | R$ 30,00\nExame complementar | R$ 5,00");
});

test("entidades e rede em linhas: abrir e salvar não muda nenhum plano", async () => {
  const { lerLista, escreverLista } = await import("../public/js/tabela-editor.js");
  for (const p of planos) {
    for (const campo of ["rede", "entidades"]) {
      const texto = String(p[campo] || "").trim();
      assert.equal(escreverLista(lerLista(texto)), texto.split("\n").filter((l) => l.trim()).join("\n"), `${p.id} ${campo}`);
    }
  }
  assert.equal(escreverLista(["Hospital A", "", "  ", "Hospital B"]), "Hospital A\nHospital B");
});

test("entidade em duas colunas: o cotador lê sigla e público como antes", async () => {
  const { partesDaEntidade, juntarEntidade } = await import("../public/js/tabela-editor.js");
  const { entidadesDoPlano } = await import("../public/js/calculo.js");
  for (const p of planos) {
    const linhas = String(p.entidades || "").split("\n").filter((l) => l.trim());
    // Refazer a linha pelas duas colunas dá o mesmo texto, e a leitura do cotador dá a mesma sigla e público.
    const refeitas = linhas.map((l) => juntarEntidade(...partesDaEntidade(l)));
    assert.deepEqual(entidadesDoPlano({ entidades: refeitas.join("\n") }), entidadesDoPlano(p), p.id);
    refeitas.forEach((l, i) => assert.equal(l, linhas[i].trim(), p.id));
  }
  assert.deepEqual(partesDaEntidade("ASPROFI"), ["ASPROFI", ""]);
  assert.equal(juntarEntidade("UNIPRO", "Profissionais liberais"), "UNIPRO – Profissionais liberais");
  assert.equal(juntarEntidade("ASPROFI", ""), "ASPROFI");
});
