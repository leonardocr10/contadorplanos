import test from "node:test";
import assert from "node:assert/strict";
import { cotadorVoltou } from "../public/js/reinicio.js";

const rodar = async (respostas, opcoes = {}) => {
  let pedidos = 0;
  const buscar = async () => {
    const r = respostas[Math.min(pedidos++, respostas.length - 1)];
    if (r === "falha") throw new TypeError("Failed to fetch");
    return { status: r };
  };
  const voltou = await cotadorVoltou({ buscar, esperar: async () => {}, ...opcoes });
  return { voltou, pedidos };
};

test("o 502 do Caddy não conta como cotador de volta", async () => {
  assert.deepEqual(await rodar([502, 502, 503, 200]), { voltou: true, pedidos: 4 });
});

test("conexão recusada espera, e a resposta sem login (401) já é do cotador", async () => {
  assert.deepEqual(await rodar(["falha", "falha", 401]), { voltou: true, pedidos: 3 });
});

test("se ele não voltar, a espera termina e avisa", async () => {
  assert.deepEqual(await rodar([502], { tentativas: 5 }), { voltou: false, pedidos: 5 });
});
