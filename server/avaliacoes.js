// Avaliações dos clientes: no dia em que o plano ativa, o cliente recebe um link para avaliar o atendimento.
// Sai pelo WhatsApp de quem fez a venda (a conexão da tela Resgate), só em horário comercial e uma vez por contrato.
// A resposta chega em Leads Site e só aparece na página do site depois que o administrador publica.
import { normFone } from "../public/js/calculo.js";
import { hojeLocal } from "../public/js/mensalidade.js";
import { horaDeEnviar, instanciaDoLogin, numeroComPais } from "./resgate.js";

// Pausa entre duas mensagens, para o número não parecer robô.
const PAUSA_WHATSAPP = 20_000;

export function mensagemDaAvaliacao({ nome, plano }, link) {
  const primeiro = String(nome ?? "").trim().split(/\s+/)[0] ?? "";
  const nomeBonito = primeiro ? primeiro[0].toUpperCase() + primeiro.slice(1).toLowerCase() : "";
  return `Olá${nomeBonito ? `, ${nomeBonito}` : ""}! Seu plano${plano ? ` ${plano}` : ""} começa hoje. 🎉\n\n`
    + `Conta pra gente como foi o nosso atendimento? Leva menos de um minuto:\n${link}\n\nObrigado pela confiança!`;
}

export function criarEnvioDeAvaliacoes({ banco, evolution = null, endereco = () => "", relogio = () => new Date(), hoje = () => hojeLocal(), pausa = PAUSA_WHATSAPP }) {
  let rodando = false, timer = null;
  const esperar = (ms) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : null);

  async function rodada() {
    if (rodando) return { enviados: 0 };
    rodando = true;
    let enviados = 0, ultimo = 0;
    try {
      const base = String(endereco() ?? "").replace(/\/+$/, "");
      if (!evolution || !base || !banco.lerConfigAvaliacoes().ligado || !horaDeEnviar(relogio())) return { enviados };
      const prontos = new Map();
      for (const c of banco.contratosParaAvaliar(hoje())) {
        const fone = normFone(c.fone);
        if (!fone || !c.usuarioId) continue;
        // O WhatsApp de quem vendeu precisa estar conectado; senão, tenta de novo na próxima volta.
        if (!prontos.has(c.usuarioId)) {
          let pronto = false;
          try {
            pronto = (await evolution.estado(instanciaDoLogin(banco, c.usuarioId))).estado === "open";
          } catch {
            pronto = false;
          }
          prontos.set(c.usuarioId, pronto);
        }
        if (!prontos.get(c.usuarioId)) continue;
        if (ultimo) await esperar(pausa);
        // Entre um envio e outro passam alguns segundos: o cliente pode ter respondido SAIR, ou o login ter sido desativado.
        if (banco.saidaDe(c.usuarioId, c.fone) || !banco.obterUsuario(c.usuarioId)?.ativo) continue;
        // Marca antes de enviar: na dúvida, o cliente não recebe duas vezes.
        const { id, token } = banco.criarAvaliacao(c, relogio());
        let r;
        try {
          r = await evolution.enviarTexto(instanciaDoLogin(banco, c.usuarioId), numeroComPais(fone), mensagemDaAvaliacao(c, `${base}/avaliar/${token}`));
        } catch (e) {
          r = { ok: false, incerto: true, erro: e.message };
        }
        ultimo = Date.now();
        if (r.ok) {
          banco.marcarEnvioDaAvaliacao(id, "enviado");
          enviados++;
        } else if (r.incerto) {
          banco.marcarEnvioDaAvaliacao(id, "incerto");
        } else if (r.semWhatsApp) {
          banco.marcarEnvioDaAvaliacao(id, "falhou");
        } else {
          // Falha passageira, com certeza de que não saiu: some e tenta de novo na próxima volta.
          banco.excluirAvaliacao(id);
          console.error(`Avaliações: o link para o contrato ${c.id} não saiu.`, r.erro);
        }
      }
    } catch (e) {
      console.error("Avaliações:", e.message);
    } finally {
      rodando = false;
    }
    return { enviados };
  }

  return {
    rodada,
    iniciar(intervalo = 15 * 60_000) {
      if (timer) return;
      timer = setInterval(rodada, intervalo);
      timer.unref?.();
      setTimeout(rodada, 45_000).unref?.();
    },
  };
}
