// Vigia do cotador: religa o sistema quando ele cai, esperando um pouco mais a cada queda seguida.
import { CODIGO_REINICIAR } from "./sistema.js";

export const ESPERAS = [2_000, 5_000, 15_000, 30_000, 60_000];
// Depois deste tempo no ar, a próxima queda volta a contar do começo.
export const TEMPO_ESTAVEL = 5 * 60_000;

// ligar(vez) devolve o processo; sair(codigo) encerra o vigia. Código 0 é fim normal (fechado pela pessoa, ou o
// cotador já estava aberto) e 75 é atualização: quem trata é o iniciar.bat. Qualquer outro fim é queda.
export function vigiar({ ligar, sair, esperar = setTimeout, agora = Date.now, esperas = ESPERAS }) {
  let vez = 0, seguidas = 0, filho = null, encerrando = false;

  const iniciar = () => {
    if (encerrando) return sair(0);
    const comecou = agora();
    let acabou = false;
    const fim = (codigo, motivo) => {
      if (acabou) return;
      acabou = true;
      filho = null;
      if (encerrando) return sair(0);
      if (codigo === 0 || codigo === CODIGO_REINICIAR) return sair(codigo);
      seguidas = agora() - comecou >= TEMPO_ESTAVEL ? 1 : seguidas + 1;
      const espera = esperas[Math.min(seguidas, esperas.length) - 1];
      console.error(`O cotador parou (${motivo}). Ligando de novo em ${Math.round(espera / 1000)} segundos.`);
      esperar(iniciar, espera);
    };
    vez++;
    filho = ligar(vez);
    filho.on("error", (e) => fim(1, e.message));
    filho.on("exit", (codigo, sinal) => fim(codigo, sinal ? `sinal ${sinal}` : `código ${codigo}`));
  };

  iniciar();
  return {
    // O sinal de fechar a janela chega também ao cotador; se ele não sair, o vigia encerra mesmo assim.
    encerrar() {
      if (encerrando) return;
      encerrando = true;
      if (!filho) return sair(0);
      if (filho.connected) filho.disconnect();
      esperar(() => sair(0), 5_000);
    },
  };
}
