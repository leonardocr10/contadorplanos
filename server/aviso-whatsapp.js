// Aviso de lead no WhatsApp de quem atende, no número do cadastro e só com o primeiro nome do cliente (LGPD).
// Leads Instagram: chegou pelo link do vendedor, avisa o vendedor. Leads Site: o pedido é da equipe, avisa cada um que atende a tela
// (o de vendedor sem acesso, só os administradores), até alguém atender. Cada tela tem a sua chave, e o administrador liga.
// Sai do WhatsApp do administrador que ligou (a conexão é a mesma da tela Resgate, pela Evolution API), porque uma mensagem do
// próprio número não toca no celular. Nada vai para o cliente.
// Só das 8h às 20h: o que chega à noite avisa às 8h. Lead já atendido não avisa, e vários juntos viram uma mensagem só.
import { mesmoFone, normFone } from "../public/js/calculo.js";
import { primeiro } from "./avisos.js";
import { noHorarioDosLeads } from "./leads-esperando.js";
import { atende } from "./permissoes.js";
import { instanciaDoLogin, numeroComPais } from "./resgate.js";

export const TELAS_DO_AVISO = ["posts", "site"];
const MINUTO = 60_000;
// Entre dois avisos para a mesma pessoa, e antes de tentar de novo o que não saiu.
const DESCANSO = 5 * MINUTO, NOVA_TENTATIVA = 15 * MINUTO;
// Pausa entre mensagens para números diferentes, para o número não parecer robô.
const PAUSA_WHATSAPP = 20_000;
// WhatsApp do administrador desconectado por muito tempo: ao voltar, só avisa dos leads do último dia.
const VALE_POR = 24 * 60 * MINUTO;
const MAX_NOMES = 5;

export function mensagemDeLead(clientes, tela = "posts") {
  const site = tela === "site", nomes = clientes.slice(0, MAX_NOMES).map((c) => `*${primeiro(c)}*`), resto = clientes.length - nomes.length;
  const fim = site ? "Abra Leads Site para atender." : "Os dados estão em Leads Instagram.";
  if (clientes.length === 1) return `HubSaúde: chegou um ${site ? "pedido em Leads Site" : "lead do Instagram para você"}. ${nomes[0]} pediu uma cotação e espera ${site ? "atendimento" : "o seu contato"}. ${fim}`;
  if (resto) nomes.push(`mais ${resto}`);
  return `HubSaúde: chegaram ${clientes.length} ${site ? "pedidos em Leads Site" : "leads do Instagram para você"}: ${nomes.slice(0, -1).join(", ")} e ${nomes.at(-1)}. ${fim}`;
}

// Quem atende a tela: login ativo que pode editar (só ver não atende).
export const atendeTela = (tela, u) => u.ativo && atende(u.permissoes[tela], "editar");

// Por que uma pessoa não recebe o aviso; vazio quando recebe.
export function motivoSemAviso(banco, u) {
  const fone = normFone(u.fone ?? "");
  return !fone ? "sem-telefone" : banco.semAvisoNoWhatsApp(u.id, fone);
}

// De quem o aviso sai. Quem ligou foi bloqueado, excluído ou deixou de ser administrador: nada mais sai do WhatsApp dele.
export function quemEnviaAviso(banco, tela) {
  const u = banco.obterUsuario(banco.lerAvisoNoWhatsApp(tela).de);
  return u?.ativo && u.perfil === "admin" ? u : null;
}

export function criarAvisoNoWhatsApp({ banco, evolution = null, relogio = () => new Date(), pausa = PAUSA_WHATSAPP }) {
  let rodando = false, timer = null;
  const esperar = (ms) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : null);
  // Quando cada pessoa pode receber o próximo aviso, de qualquer tela.
  const proximo = new Map();
  // Os leads que cada pessoa ainda não soube: Map do login para a lista. Vazio com o aviso desligado.
  function pendentes(tela) {
    const cfg = banco.lerAvisoNoWhatsApp(tela);
    if (!cfg.ligado || !quemEnviaAviso(banco, tela)) return new Map();
    const limite = new Date(relogio().getTime() - VALE_POR).toISOString(), desde = cfg.desde > limite ? cfg.desde : limite;
    if (tela === "posts") return Map.groupBy(banco.leadsParaAvisarNoWhatsApp(desde), (l) => l.dono);
    const pedidos = banco.pedidosParaAvisarNoWhatsApp(desde), porPessoa = new Map();
    for (const u of pedidos.length ? banco.listarUsuarios() : []) {
      const dele = atendeTela(tela, u) ? pedidos.filter((p) => (p.daEquipe || u.perfil === "admin") && !p.avisados.includes(u.id)) : [];
      if (dele.length) porPessoa.set(u.id, dele);
    }
    return porPessoa;
  }
  const marcar = (tela, id, leads, avisado) => {
    const ids = leads.map((l) => l.id);
    if (tela === "posts") banco.marcarAvisoNoWhatsApp(ids, avisado ? relogio().toISOString() : null);
    else banco.marcarPedidoAvisado(ids, id, avisado);
  };

  async function rodada() {
    if (rodando || !evolution) return { enviados: 0 };
    rodando = true;
    let enviados = 0, tentou = false;
    try {
      if (!noHorarioDosLeads(relogio())) return { enviados };
      for (const tela of TELAS_DO_AVISO) {
        const pessoas = [...pendentes(tela).keys()].filter((id) => relogio().getTime() >= (proximo.get(id) ?? 0));
        if (!pessoas.length) continue;
        const instancia = instanciaDoLogin(banco, banco.lerAvisoNoWhatsApp(tela).de), { estado, numero } = await evolution.estado(instancia);
        if (estado !== "open") continue;
        for (const id of pessoas) {
          const u = banco.obterUsuario(id), fone = normFone(u?.fone ?? "");
          // Quem não recebe fica marcado também: ao cadastrar o telefone, não chegam os avisos de antes. O do próprio número não toca.
          const recebe = u && !motivoSemAviso(banco, u) && !mesmoFone(fone, normFone(numero));
          if (recebe && tentou) await esperar(pausa);
          // Lê de novo depois da pausa: alguém pode ter atendido, ou o administrador ter desligado o aviso.
          const leads = pendentes(tela).get(id);
          if (!leads) continue;
          marcar(tela, id, leads, true);
          if (!recebe) continue;
          tentou = true;
          let r;
          try {
            r = await evolution.enviarTexto(instancia, numeroComPais(fone), mensagemDeLead(leads.map((l) => l.cliente), tela));
          } catch (e) {
            r = { ok: false, incerto: true, erro: e.message };
          }
          proximo.set(id, relogio().getTime() + (r.ok || r.incerto || r.semWhatsApp ? DESCANSO : NOVA_TENTATIVA));
          if (r.ok) enviados++;
          else if (r.semWhatsApp) banco.anotarSemWhatsApp(id, fone);
          // Só volta para a fila o que com certeza não saiu: na dúvida, ninguém recebe duas vezes (o aviso continua no sino).
          else if (!r.incerto) {
            marcar(tela, id, leads, false);
            console.error("Aviso de lead no WhatsApp: não saiu.", r.erro);
          }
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
