// Cópias do banco que o sistema faz na pasta temporária do Windows: a do botão Fazer backup e a que chega pelo Restaurar.
// As duas saem no fim, mas ficam para trás se o cotador for derrubado no meio, e elas têm os dados e os documentos dos clientes.
import { readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Só os nomes que o próprio sistema gera (ver /api/backup, /api/restaurar e db.js): nenhum outro arquivo sai.
const NOME = /^cotador-(backup|restaurar)-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.db(-journal|-wal|-shm)?$/;
const UMA_HORA = 60 * 60_000;
// Uma cópia em uso (um download demorado, ou outro cotador aberto no mesmo computador) não pode sumir no meio.
const PARADA_HA = 6 * UMA_HORA;

export function apagarCopiasEsquecidas({ pasta = tmpdir(), relogio = () => new Date() } = {}) {
  let n = 0;
  for (const nome of readdirSync(pasta)) {
    if (!NOME.test(nome)) continue;
    const caminho = join(pasta, nome);
    try {
      if (relogio().getTime() - statSync(caminho).mtimeMs < PARADA_HA) continue;
      rmSync(caminho, { force: true });
      n++;
    } catch (e) {
      // Outro programa pode estar com o arquivo aberto: a próxima volta tenta de novo.
      if (e.code !== "ENOENT") console.error(`Temporários: não deu para apagar ${nome}.`, e.message);
    }
  }
  return n;
}

// Ao abrir e de hora em hora.
export function iniciarLimpezaDosTemporarios() {
  const rodar = () => {
    try {
      const n = apagarCopiasEsquecidas();
      if (n) console.log(`Temporários: ${n} arquivo(s) de backup esquecido(s) apagado(s).`);
    } catch (e) {
      console.error("Temporários: não deu para conferir agora.", e.message);
    }
  };
  rodar();
  setInterval(rodar, UMA_HORA).unref();
}
