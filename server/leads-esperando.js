// Lead do Instagram parado: passado o tempo de espera sem atendimento, o vendedor recebe um aviso no sino e por e-mail.
// Cada lead avisa uma vez, e vários juntos viram um aviso só. À noite ninguém é avisado: o aviso sai às 8h.
import { MINUTOS_DE_ESPERA } from "../public/js/lead-regras.js";

const VOLTA = 5 * 60_000, INICIO = 8, FIM = 20;
const horaEmBrasilia = (data) => Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", hour: "numeric", hourCycle: "h23" }).format(data));

export function criarAvisoDeEspera({ banco, avisos, relogio = () => new Date() }) {
  let timer = null;

  function rodada() {
    const agora = relogio(), hora = horaEmBrasilia(agora);
    if (hora < INICIO || hora >= FIM) return;
    try {
      for (const [dono, leads] of banco.leadsEsperando(new Date(agora.getTime() - MINUTOS_DE_ESPERA * 60_000).toISOString())) {
        // Marca antes de avisar: na dúvida, o vendedor não recebe duas vezes.
        banco.marcarEsperaAvisada(leads.map((l) => l.id), agora.toISOString());
        avisos.esperando(dono, leads);
      }
    } catch (e) {
      console.error("Leads esperando:", e.message);
    }
  }

  return {
    rodada,
    iniciar() {
      if (timer) return;
      timer = setInterval(rodada, VOLTA);
      timer.unref?.();
    },
  };
}
