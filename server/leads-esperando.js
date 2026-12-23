// Lead parado (Leads Instagram e Leads Site): passado o tempo de espera sem atendimento, quem atende recebe um aviso no sino
// e por e-mail. Cada lead avisa uma vez, e vários juntos viram um aviso só. À noite ninguém é avisado: o aviso sai às 8h.
// Os pedidos separados para conferir avisam enquanto ninguém confere: uma vez por dia, ou a cada 2 horas se chegarem outros.
import { MINUTOS_DE_ESPERA } from "../public/js/lead-regras.js";

const VOLTA = 5 * 60_000, INICIO = 8, FIM = 20;
const UMA_HORA = 60 * 60_000, SEPARADOS_NOVOS = 2 * UMA_HORA, SEPARADOS_DE_ANTES = 24 * UMA_HORA;
const horaEmBrasilia = (data) => Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", hour: "numeric", hourCycle: "h23" }).format(data));

export function criarAvisoDeEspera({ banco, avisos, relogio = () => new Date() }) {
  let timer = null;

  function rodada() {
    const agora = relogio(), hora = horaEmBrasilia(agora);
    if (hora < INICIO || hora >= FIM) return;
    try {
      const antes = new Date(agora.getTime() - MINUTOS_DE_ESPERA * 60_000).toISOString();
      for (const s of banco.separadosEsperando(antes)) {
        if (s.avisadoEm ? agora.getTime() - Date.parse(s.avisadoEm) < (s.novos ? SEPARADOS_NOVOS : SEPARADOS_DE_ANTES) : !s.novos) continue;
        banco.marcarSeparadosAvisados(s.quem, agora.toISOString());
        avisos.separados(s.quem, s.n);
      }
      for (const [quem, leads] of banco.leadsEsperando(antes)) {
        // Marca antes de avisar: na dúvida, ninguém recebe duas vezes.
        banco.marcarEsperaAvisada(leads.map((l) => l.id), agora.toISOString());
        avisos.esperando(quem, leads);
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
