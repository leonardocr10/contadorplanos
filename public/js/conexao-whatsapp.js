// Bloco "Meu WhatsApp" das telas que enviam mensagens sozinhas (Resgate e Base de Clientes): mostra a conexão do login,
// conecta pelo QR Code e desconecta. A conexão é uma só por login; as duas telas mostram a mesma.
// prefixo: início dos ids da tela (res, cli); rota: endereço da tela no servidor; textos: o que muda de uma para a outra.
import { fmtFone } from "./calculo.js";
import { $, api, avisoCentral, esc, toast } from "./estado.js";
import { confirmar } from "./grade.js";

export function criarConexaoWhatsApp({ prefixo, rota, semServidor, conectado: textoConectado, desconectado }) {
  const el = (nome) => $(`#${prefixo}-${nome}`);
  let wa = null, esperaQr = null;

  function desenhar() {
    const caixa = el("wa-estado"), conectado = wa?.estado === "open";
    if (!wa) { caixa.textContent = "Verificando a conexão…"; return; }
    if (!wa.configurado) {
      caixa.innerHTML = semServidor;
    } else if (wa.estado === "falha") {
      caixa.innerHTML = `Não deu para ver a conexão agora: ${esc(wa.erro)}`;
    } else if (conectado) {
      caixa.innerHTML = `<b>Conectado${wa.numero ? `: ${esc(fmtFone(wa.numero.replace(/^55(?=\d{10,11}$)/, "")))}` : ""}.</b> ${textoConectado()}`;
    } else {
      caixa.innerHTML = `<b>WhatsApp desconectado.</b> ${desconectado}`;
    }
    caixa.classList.toggle("res-ok", conectado);
    el("conectar").hidden = !wa.configurado || conectado;
    el("desconectar").hidden = !wa.configurado || !conectado;
    if (conectado) pararQr();
  }

  async function verificar(automatico = false) {
    try {
      wa = await api(`${rota}/whatsapp`, { automatico });
    } catch (e) {
      wa = { configurado: true, estado: "falha", numero: "", erro: e.message };
    }
    desenhar();
    return wa;
  }

  function pararQr() {
    clearTimeout(esperaQr);
    esperaQr = null;
    el("qr").hidden = true;
  }

  // Mostra o QR Code e confere a cada 3 s se o vendedor já leu; o código é renovado a cada 30 s, por até 3 minutos.
  async function conectar() {
    const botao = el("conectar");
    botao.disabled = true;
    pararQr();
    const inicio = Date.now();
    let ultimoQr = 0;
    const passo = async () => {
      try {
        if (Date.now() - ultimoQr > 30_000) {
          const { qr } = await api(`${rota}/whatsapp/conectar`, { metodo: "POST", automatico: ultimoQr > 0 });
          ultimoQr = Date.now();
          if (qr) {
            el("qr").querySelector("img").src = qr.startsWith("data:") ? qr : `data:image/png;base64,${qr}`;
            el("qr").hidden = false;
          }
        }
        const atual = await verificar(true);
        if (atual.estado === "open") { avisoCentral("WhatsApp conectado com sucesso"); return; }
        if (Date.now() - inicio > 180_000) { pararQr(); toast("O código expirou. Clique em Conectar meu WhatsApp para tentar de novo."); return; }
        esperaQr = setTimeout(passo, 3000);
      } catch (e) {
        pararQr();
        toast(`Não deu para conectar: ${e.message}`, "erro");
      }
    };
    await passo();
    botao.disabled = false;
  }

  async function desconectar() {
    if (!(await confirmar({ titulo: "Desconectar o WhatsApp?", texto: "Todas as mensagens automáticas do seu número param de sair até você conectar de novo.", botao: "Desconectar", perigo: true }))) return;
    try {
      await api(`${rota}/whatsapp/desconectar`, { metodo: "POST" });
      await verificar();
      avisoCentral("WhatsApp desconectado");
    } catch (e) {
      toast(`Não deu para desconectar: ${e.message}`, "erro");
    }
  }

  return {
    desenhar,
    verificar,
    iniciar() {
      el("conectar").onclick = conectar;
      el("desconectar").onclick = desconectar;
    },
  };
}
