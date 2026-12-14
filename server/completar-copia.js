// Completa a cópia do banco (documentos, imagens e conferência) numa linha de execução à parte: com muitos documentos
// isso leva segundos, e o cotador continua atendendo enquanto isso.
import { fileURLToPath } from "node:url";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { completarCopia } from "./db.js";

export function completarCopiaSemTravar(caminho, pastas) {
  return new Promise((ok, erro) => {
    const w = new Worker(fileURLToPath(import.meta.url), { workerData: { completarCopia: true, caminho, pastas } });
    let resposta = null;
    w.on("message", (m) => { resposta = m; });
    w.on("error", erro);
    // Só termina com o arquivo já fechado.
    w.on("exit", () => (resposta?.ok ? ok(resposta.r) : erro(new Error(resposta?.erro || "a cópia foi interrompida"))));
  });
}

if (!isMainThread && workerData?.completarCopia) {
  try {
    parentPort.postMessage({ ok: true, r: completarCopia(workerData.caminho, workerData.pastas) });
  } catch (e) {
    parentPort.postMessage({ erro: e.message });
  }
}
