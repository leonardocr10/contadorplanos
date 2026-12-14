// Entrada do cotador (iniciar.bat): liga o sistema em outro processo e fica de vigia. Se ele cair, liga de novo.
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { guardarConsoleEmArquivo, pastaDosRegistros } from "./registro.js";
import { vigiar } from "./vigia.js";

guardarConsoleEmArquivo(pastaDosRegistros());
const processo = fileURLToPath(new URL("./processo.js", import.meta.url));

const vigia = vigiar({
  ligar: (vez) => spawn(process.execPath, [...process.execArgv, processo], {
    // O canal "ipc" avisa o cotador se este vigia sumir, para ele não ficar sozinho segurando a porta.
    stdio: ["inherit", "inherit", "inherit", "ipc"],
    // O navegador só abre na primeira vez, e não a cada volta.
    env: vez > 1 ? { ...process.env, COTADOR_NAO_ABRIR: "1" } : process.env,
  }),
  sair: (codigo) => process.exit(codigo),
});
for (const sinal of ["SIGINT", "SIGTERM", "SIGBREAK", "SIGHUP"]) process.on(sinal, () => vigia.encerrar());
