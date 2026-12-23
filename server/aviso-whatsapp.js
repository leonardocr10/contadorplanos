// Aviso de lead no WhatsApp do vendedor: chegou um pedido pelo link dele no Instagram, ele recebe uma mensagem no número do
// cadastro, só com o primeiro nome do cliente (LGPD). Sai do WhatsApp do administrador que ligou o aviso (a conexão é a mesma da
// tela Resgate, pela Evolution API), porque uma mensagem do próprio número não toca no celular. Nada vai para o cliente.
// Só das 8h às 20h: o que chega à noite avisa às 8h. Lead já atendido não avisa, e vários juntos viram uma mensagem só.
import { mesmoFone, normFone } from "../public/js/calculo.js";
import { primeiro } from "./avisos.js";
import { noHorarioDosLeads } from "./leads-esperando.js";
import { instanciaDoLogin, numeroComPais } from "./resgate.js";

const MINUTO = 60_000;
// Entre dois avisos para o mesmo vendedor, e antes de tentar de novo o que não saiu.
const DESCANSO = 5 * MINUTO, NOVA_TENTATIVA = 15 * MINUTO;
// Pausa entre mensagens para números diferentes, para o número não parecer robô.
const PAUSA_WHATSAPP = 20_000;
// WhatsApp do administrador desconectado por muito tempo: ao voltar, só avisa dos leads do último dia.
const VALE_POR = 24 * 60 * MINUTO;
const MAX_NOMES = 5;

export function mensagemDeLead(clientes) {
  const nomes = clientes.slice(0, MAX_NOMES).map((c) => `*${primeiro(c)}*`), resto = clientes.length - nomes.length;
  if (clientes.length === 1) return `HubSaúde: chegou um lead do Instagram para você. ${nomes[0]} pediu uma cotação e espera o seu contato. Os dados estão em Leads Instagram.`;
  if (resto) nomes.push(`mais ${resto}`);
  return `HubSaúde: chegaram ${clientes.length} leads do Instagram para você: ${nomes.slice(0, -1).join(", ")} e ${nomes.at(-1)}. Os dados estão em Leads Instagram.`;
}

// Por que um vendedor não recebe o aviso; vazio quando recebe.
export function motivoSemAviso(banco, u) {
  const fone = normFone(u.fone ?? "");
  return !fone ? "sem-telefone" : banco.semAvisoNoWhatsApp(u.id, fone);
}

// De quem o aviso sai. Quem ligou foi bloqueado, excluído ou deixou de ser administrador: nada mais sai do WhatsApp dele.
export function quemEnviaAviso(banco) {
  const u = banco.obterUsuario(banco.lerAvisoNoWhatsApp().de);
  return u?.ativo && u.perfil === "admin" ? u : null;
}

export function criarAvisoNoWhatsApp({ banco, evolution = null, relogio = () => new Date(), pausa = PAUSA_WHATSAPP }) {
  let rodando = false, timer = null;
  const esperar = (ms) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : null);
  // Quando cada vendedor pode receber o próximo aviso.
  const proximo = new Map();
  const pendentes = (cfg) => {
    const limite = new Date(relogio().getTime() - VALE_POR).toISOString();
    return Map.groupBy(banco.leadsParaAvisarNoWhatsApp(cfg.desde > limite ? cfg.desde : limite), (l) => l.dono);
  };

  async function rodada() {
    if (rodando || !evolution) return { enviados: 0 };
    rodando = true;
    let enviados = 0;
    try {
      const cfg = banco.lerAvisoNoWhatsApp();
      if (!cfg.ligado || !quemEnviaAviso(banco) || !noHorarioDosLeads(relogio())) return { enviados };
      const vendedores = [...pendentes(cfg).keys()].filter((id) => relogio().getTime() >= (proximo.get(id) ?? 0));
      if (!vendedores.length) return { enviados };
      const instancia = instanciaDoLogin(banco, cfg.de), { estado, numero } = await evolution.estado(instancia);
      if (estado !== "open") return { enviados };
      for (const id of vendedores) {
        // Lê de novo a cada vendedor: durante as pausas, ele pode ter atendido, ou o administrador ter desligado o aviso.
        const atual = banco.lerAvisoNoWhatsApp(), leads = atual.ligado && quemEnviaAviso(banco) ? pendentes(atual).get(id) : null, u = banco.obterUsuario(id);
        if (!leads || !u) continue;
        const ids = leads.map((l) => l.id), fone = normFone(u.fone ?? "");
        banco.marcarAvisoNoWhatsApp(ids, relogio().toISOString());
        // Quem não recebe fica marcado também: ao cadastrar o telefone, não chegam os avisos de antes. O do próprio número não toca.
        if (motivoSemAviso(banco, u) || mesmoFone(fone, normFone(numero))) continue;
        if (enviados) await esperar(pausa);
        let r;
        try {
          r = await evolution.enviarTexto(instancia, numeroComPais(fone), mensagemDeLead(leads.map((l) => l.cliente)));
        } catch (e) {
          r = { ok: false, incerto: true, erro: e.message };
        }
        proximo.set(id, relogio().getTime() + (r.ok || r.incerto || r.semWhatsApp ? DESCANSO : NOVA_TENTATIVA));
        if (r.ok) enviados++;
        else if (r.semWhatsApp) banco.anotarSemWhatsApp(id, fone);
        // Só volta para a fila o que com certeza não saiu: na dúvida, o vendedor não recebe duas vezes (o aviso continua no sino).
        else if (!r.incerto) {
          banco.marcarAvisoNoWhatsApp(ids, null);
          console.error("Aviso de lead no WhatsApp: não saiu.", r.erro);
        }
      }
    } catch (e) {
      console.error("Aviso de lead no WhatsApp:", e.message);
    } finally {
      rodando = false;
    }
    return { enviados };
  }

  return {
    rodada,
    iniciar(intervalo = 30_000) {
      if (timer || !evolution) return;
      timer = setInterval(rodada, intervalo);
      timer.unref?.();
    },
  };
}
