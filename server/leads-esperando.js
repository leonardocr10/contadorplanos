// Lead parado (Leads Instagram e Leads Site): passado o tempo de espera sem atendimento, quem atende recebe um aviso no sino
// e por e-mail. Cada lead avisa uma vez, e vários juntos viram um aviso só. À noite ninguém é avisado: o aviso sai às 8h.
// Quem pediu de novo, e ninguém abriu, também espera: avisa no máximo a cada 2 horas.
// Os pedidos separados para conferir avisam enquanto ninguém confere: uma vez por dia, ou a cada 2 horas se chegarem outros.
// Lead que um vendedor não atendeu em 24 horas: o administrador fica sabendo quantos são, no máximo uma vez por dia.
import { HORARIO_DOS_LEADS, HORAS_PARA_O_ADMIN, MINUTOS_DE_ESPERA } from "../public/js/lead-regras.js";

const VOLTA = 5 * 60_000;
const UMA_HORA = 60 * 60_000, SEPARADOS_NOVOS = 2 * UMA_HORA, SEPARADOS_DE_ANTES = 24 * UMA_HORA, PEDIU_DE_NOVO = 2 * UMA_HORA;
export function noHorarioDosLeads(data) {
  const hora = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", hour: "numeric", hourCycle: "h23" }).format(data));
  return hora >= HORARIO_DOS_LEADS.inicio && hora < HORARIO_DOS_LEADS.fim;
}

export function criarAvisoDeEspera({ banco, avisos, relogio = () => new Date() }) {
  let timer = null;

  function rodada() {
    const agora = relogio();
    if (!noHorarioDosLeads(agora)) return;
    try {
      const ha = (ms) => new Date(agora.getTime() - ms).toISOString(), antes = ha(MINUTOS_DE_ESPERA * 60_000);
      for (const s of banco.separadosEsperando(antes)) {
        if (s.avisadoEm ? agora.getTime() - Date.parse(s.avisadoEm) < (s.novos ? SEPARADOS_NOVOS : SEPARADOS_DE_ANTES) : !s.novos) continue;
        banco.marcarSeparadosAvisados(s.quem, agora.toISOString());
        avisos.separados(s.quem, s.n);
      }
      for (const [quem, leads] of banco.leadsEsperando(antes, ha(PEDIU_DE_NOVO))) {
        // Marca antes de avisar: na dúvida, ninguém recebe duas vezes.
        banco.marcarEsperaAvisada(leads.map((l) => l.id), agora.toISOString());
        avisos.esperando(quem, leads);
      }
      if (banco.lerValor("leadsParadosAvisadoEm", "") <= ha(24 * UMA_HORA)) {
        const { vendedores, novos } = banco.leadsParados(ha(HORAS_PARA_O_ADMIN * UMA_HORA));
        if (novos.length) {
          banco.gravarValor("leadsParadosAvisadoEm", agora.toISOString());
          banco.marcarParadosAvisados(novos);
          avisos.parados(vendedores);
        }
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
