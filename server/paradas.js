// Quando o sistema volta de uma parada, os administradores ficam sabendo de que horas até que horas ele ficou fora do ar.
// Enquanto está parado, ele não tem como avisar: para isso, um serviço de fora confere o endereço /saude (ver publico.js).
const SINAL = 60_000;
// Uma atualização reinicia em menos que isso, e não conta como parada.
export const PARADA_MINIMA = 3 * 60_000;

const hora = (d, comDia) => d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", ...(comDia ? { day: "2-digit", month: "2-digit" } : {}), hour: "2-digit", minute: "2-digit" }).replace(", ", " às ");
function duracao(ms) {
  const min = Math.round(ms / 60_000), h = Math.floor(min / 60), resto = min % 60;
  if (h >= 48) return `${Math.floor(h / 24)} dias`;
  return [h ? `${h} ${h === 1 ? "hora" : "horas"}` : "", resto ? `${resto} ${resto === 1 ? "minuto" : "minutos"}` : ""].filter(Boolean).join(" e ");
}

export function criarAvisoDeParada({ banco, avisos, relogio = () => new Date() }) {
  let timer = null;
  // Sem conseguir gravar agora, a próxima volta tenta de novo.
  const bater = () => { try { banco.gravarValor("cotadorSinal", relogio().toISOString()); } catch (e) { console.error("Sinal do cotador:", e.message); } };
  return {
    bater,
    conferir() {
      const antes = new Date(banco.lerValor("cotadorSinal", "")), agora = relogio(), fora = agora - antes;
      if (!(fora >= PARADA_MINIMA)) return false;
      const outroDia = hora(antes, true).slice(0, 5) !== hora(agora, true).slice(0, 5);
      avisos.admins({ tipo: "parada", assunto: "O sistema ficou fora do ar", texto: `O sistema ficou fora do ar por ${duracao(fora)}: de ${hora(antes, true)} até ${hora(agora, outroDia)}. Já voltou.` });
      return true;
    },
    iniciar() {
      if (timer) return;
      this.conferir();
      bater();
      timer = setInterval(bater, SINAL);
      timer.unref?.();
    },
  };
}
