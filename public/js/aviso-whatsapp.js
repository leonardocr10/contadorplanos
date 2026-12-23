// Quadro que liga o aviso de lead no WhatsApp de quem atende: um em Leads Instagram, outro em Leads Site, cada um com a sua chave.
// Só o administrador vê. O envio fica no servidor (server/aviso-whatsapp.js).
import { $, api, avisoCentral, eAdmin, esc, toast } from "./estado.js";

const POR_QUE_NAO = { "sem-telefone": "sem telefone no cadastro", "sem-whatsapp": "o telefone do cadastro não tem WhatsApp", desligou: "desligou o aviso no sino" };
const SETA = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
const COMO_SAI = "A mensagem sai do seu WhatsApp, conectado na tela Resgate, por uma ligação que não é oficial do WhatsApp. Por sair do seu número, você não recebe. O cliente também não recebe nada.";

// caixa: o <details> da tela. rota: "/api/posts" ou "/api/site". texto: quem recebe, e quando.
export function quadroDoAviso({ caixa, rota, titulo, texto }) {
  let dados = null;
  const el = (parte) => $(`${caixa} [data-zap="${parte}"]`);

  function desenhar() {
    const { configurado, ligado, remetente, recebem, fora } = dados;
    el("resumo").textContent = !configurado ? "Falta configurar a Evolution API no servidor" : !ligado ? "Desligado" : remetente ? `Ligado, sai do WhatsApp de ${remetente}` : "Parado: quem ligou não é mais administrador. Ligue de novo com o seu WhatsApp.";
    el("ligar").hidden = !configurado || (ligado && !!remetente);
    el("desligar").hidden = !ligado;
    const valendo = ligado && !!remetente;
    el("quem").innerHTML = [
      recebem.length ? `<b>${valendo ? "Recebem" : "Vão receber"}:</b> ${recebem.map(esc).join(", ")}.` : `<b>${valendo ? "Ninguém recebe por enquanto." : "Por enquanto, ninguém receberia."}</b>`,
      fora.length ? `<b>${valendo ? "Não recebem" : "Não vão receber"}:</b> ${fora.map((u) => `${esc(u.nome)} (${POR_QUE_NAO[u.motivo]})`).join(", ")}.` : "",
    ].filter(Boolean).join("<br>");
  }

  async function mudar(ligado) {
    const botao = el(ligado ? "ligar" : "desligar");
    botao.disabled = true;
    try {
      dados = await api(`${rota}/aviso-whatsapp`, { metodo: "PUT", json: { ligado } });
      desenhar();
      avisoCentral(ligado ? "Aviso no WhatsApp ligado" : "Aviso no WhatsApp desligado");
    } catch (e) {
      toast(e.message, "erro");
    } finally {
      botao.disabled = false;
    }
  }

  return {
    iniciar() {
      $(caixa).innerHTML = `<summary><h3 class="ctr-bloco-titulo">${titulo}</h3><span class="note" data-zap="resumo"></span>${SETA}</summary>
        <div class="cli-regras-corpo quadro-zap">
          <div class="aval-envio">
            <p class="note">${texto} ${COMO_SAI}</p>
            <button type="button" class="btn" data-zap="desligar" hidden>Desligar aviso</button>
            <button type="button" class="btn primary" data-zap="ligar" hidden>Ligar aviso</button>
          </div>
          <p class="note" data-zap="quem"></p>
        </div>`;
      el("ligar").onclick = () => mudar(true);
      el("desligar").onclick = () => mudar(false);
    },
    async carregar(automatico = false) {
      const q = $(caixa);
      if (!eAdmin()) { q.hidden = true; return; }
      if (automatico && !q.open) return;
      try { dados = await api(`${rota}/aviso-whatsapp`, { automatico }); } catch { if (!dados) q.hidden = true; return; }
      q.hidden = false;
      desenhar();
    },
  };
}
