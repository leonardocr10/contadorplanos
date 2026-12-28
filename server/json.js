// Leitura do JSON que chega nos pedidos. Um objeto com a chave "toString" ou "valueOf" quebra qualquer conversão em texto ou
// número: nenhuma tela manda isso, então o pedido é recusado aqui, com o aviso de dados inválidos, e não vira erro interno.
import express from "express";

const recusarChavesDoObjeto = (chave, valor) => {
  if (chave === "toString" || chave === "valueOf") throw new SyntaxError("Chave não permitida.");
  return valor;
};

export const lerJson = (limite) => express.json({ limit: limite, reviver: recusarChavesDoObjeto });
