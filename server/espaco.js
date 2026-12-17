// Espaço do disco onde ficam os documentos dos clientes. Com o disco cheio o banco também para de gravar, então os
// arquivos param de entrar antes disso.
import { existsSync, statfsSync } from "node:fs";
import { dirname } from "node:path";

const RESERVA = 500 * 1024 * 1024;

// Bytes livres, ou null quando o sistema não informa. A pasta dos documentos só existe depois do primeiro arquivo.
export function espacoLivreEm(pasta) {
  try {
    const d = statfsSync(existsSync(pasta) ? pasta : dirname(pasta));
    return d.bavail * d.bsize;
  } catch {
    return null;
  }
}

export const faltaEspaco = (livre, tamanho) => livre !== null && livre - tamanho < RESERVA;
