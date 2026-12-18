// Atualização sozinha do Resgate e da Base de Clientes: a cada minuto, sem tirar da pessoa o que ela está fazendo.
import test from "node:test";
import assert from "node:assert/strict";

const campos = {};
let janela = false;
const ouvintes = [];
globalThis.document = { hidden: false, activeElement: null, querySelector: (s) => (s === "dialog[open]" ? (janela ? {} : null) : (campos[s] ??= { value: "", dataset: {}, querySelector: () => null })) };
globalThis.location = { hash: "#clientes" };
globalThis.addEventListener = (_nome, fazer) => ouvintes.push(fazer);
const { atualizarSozinha, preencherParametros } = await import("../public/js/atualizacao.js");

test("a tela aberta se atualiza a cada minuto; com janela, aba escondida ou outra tela, espera", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval", "Date"] });
  let vezes = 0;
  atualizarSozinha({ tela: "clientes", carregar: async (podeMostrar) => { vezes++; assert.equal(podeMostrar(), true); } });
  const passar = async (segundos) => { for (let s = 0; s < segundos; s += 5) { t.mock.timers.tick(5000); await new Promise((r) => setImmediate(r)); } };
  await passar(55);
  assert.equal(vezes, 0);
  await passar(5);
  assert.equal(vezes, 1);
  await passar(120);
  assert.equal(vezes, 3);
  // Janela aberta segura a atualização, que sai logo depois de fechar.
  janela = true;
  await passar(90);
  assert.equal(vezes, 3);
  janela = false;
  await passar(5);
  assert.equal(vezes, 4);
  document.hidden = true;
  await passar(90);
  document.hidden = false;
  location.hash = "#inicio";
  await passar(90);
  assert.equal(vezes, 4);
  // Ao voltar, a própria tela já carrega: o minuto conta de novo.
  location.hash = "#clientes";
  ouvintes.forEach((f) => f());
  await passar(55);
  assert.equal(vezes, 4);
  await passar(5);
  assert.equal(vezes, 5);
});

test("a atualização não troca o valor digitado e ainda não aplicado", () => {
  const regras = [{ chave: "limite", campo: "#limite" }];
  preencherParametros(regras, { limite: 30 });
  assert.equal(campos["#limite"].value, "30");
  campos["#limite"].value = "45";
  preencherParametros(regras, { limite: 30 });
  assert.equal(campos["#limite"].value, "45");
  // Depois de aplicar, volta a acompanhar o valor salvo.
  preencherParametros(regras, { limite: 45 });
  preencherParametros(regras, { limite: 20 });
  assert.equal(campos["#limite"].value, "20");
});
