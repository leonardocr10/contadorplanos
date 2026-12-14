// O processo do cotador, ligado pelo vigia (index.js): guarda as mensagens em arquivo e registra o motivo de uma queda.
import { guardarConsoleEmArquivo, pastaDosRegistros } from "./registro.js";

guardarConsoleEmArquivo(pastaDosRegistros());

// Depois de um erro que ninguém tratou, o estado não é confiável: registra o motivo e sai, e o vigia liga de novo.
const cair = (erro) => {
  console.error("ERRO GRAVE, o cotador vai reiniciar:", erro);
  process.exit(1);
};
process.on("uncaughtException", cair);
process.on("unhandledRejection", cair);
// O vigia sumiu (janela fechada à força): encerra como se fosse pelo fechamento da janela.
process.on("disconnect", () => {
  if (!process.emit("SIGTERM")) process.exit(0);
});

await import("./cotador.js").catch(cair);
