// Guarda em arquivo tudo o que aparece na janela do cotador: um arquivo por dia, com a hora de cada mensagem.
import { appendFileSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { format } from "node:util";

export const DIAS_DE_REGISTRO = 30;
// Um erro que se repete sem parar não pode encher o disco.
const TAMANHO_MAXIMO = 20 * 1024 * 1024;
const NOME = /^cotador-(\d{4}-\d{2}-\d{2})\.log$/;
const p2 = (n) => String(n).padStart(2, "0");
const diaDe = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;

// Com os dados em outra pasta (como numa cópia de teste), os registros ficam junto deles.
export const pastaDosRegistros = (env = process.env) => join(env.COTADOR_PASTA_DADOS || join(dirname(fileURLToPath(import.meta.url)), ".."), "logs");

export function criarRegistro(pasta, { relogio = () => new Date(), tamanhoMaximo = TAMANHO_MAXIMO } = {}) {
  let diaAtual = "";
  const virarDia = (dia, agora) => {
    diaAtual = dia;
    mkdirSync(pasta, { recursive: true });
    const limite = diaDe(new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() - DIAS_DE_REGISTRO));
    for (const nome of readdirSync(pasta)) if ((NOME.exec(nome)?.[1] ?? limite) < limite) rmSync(join(pasta, nome), { force: true });
  };
  // Nunca lança erro: sem conseguir gravar, o cotador segue funcionando.
  return (nivel, ...partes) => {
    try {
      const agora = relogio(), dia = diaDe(agora);
      if (dia !== diaAtual) virarDia(dia, agora);
      const arquivo = join(pasta, `cotador-${dia}.log`);
      if ((statSync(arquivo, { throwIfNoEntry: false })?.size ?? 0) >= tamanhoMaximo) return;
      appendFileSync(arquivo, `${p2(agora.getHours())}:${p2(agora.getMinutes())}:${p2(agora.getSeconds())} ${nivel} ${format(...partes)}\n`);
    } catch {
      // Sem disco ou sem permissão.
    }
  };
}

export function guardarConsoleEmArquivo(pasta) {
  const registrar = criarRegistro(pasta);
  for (const [metodo, nivel] of [["log", "INFO "], ["info", "INFO "], ["warn", "AVISO"], ["error", "ERRO "]]) {
    const original = console[metodo].bind(console);
    console[metodo] = (...partes) => {
      registrar(nivel, ...partes);
      original(...partes);
    };
  }
}
