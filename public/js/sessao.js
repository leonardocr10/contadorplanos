// Sessão do cotador na tela: conta ao servidor que a tela está aberta e se foi usada, avisa antes do fim por
// inatividade e leva ao login quando a sessão acaba. Quem decide se a sessão vale é sempre o servidor
// (server/login.js): daqui só saem sinais, e nada aqui mantém alguém conectado sem o servidor concordar.
//
// - Cada aba dá um sinal (pulso) por minuto, mesmo escondida. Sem sinal de nenhuma aba, o servidor encerra a sessão.
// - O pulso diz se houve uso desde o anterior: clique, toque, tecla, campo preenchido, rolagem ou troca de tela.
//   Os pedidos que a tela faz sozinha não contam (ver api() em estado.js).
// - Ao fechar a aba, o navegador avisa o servidor. As outras abas abertas respondem na hora, e a sessão segue.
// - As abas conversam entre si (BroadcastChannel): o uso em uma adia o aviso em todas.
// O módulo começa sozinho ao ser importado (app.js e manual.js), uma vez só por página.

const PULSO = 60_000;
const AVISO_ANTES = 5 * 60_000;
const EVENTOS = ["pointerdown", "keydown", "input", "change", "wheel", "touchstart", "hashchange"];

let usou = false, prazo = 0, ligado = true, pulsando = null;
let timerPulso = 0, timerAviso = 0, relogio = 0, caixa = null;
const canal = typeof BroadcastChannel === "function" ? new BroadcastChannel("cotador-sessao") : null;

function irParaLogin(motivo) {
  if (!ligado) return;
  ligado = false;
  clearTimeout(timerPulso);
  clearTimeout(timerAviso);
  clearInterval(relogio);
  // A tela de login mostra o motivo que o servidor informou (inatividade, sistema fechado...).
  location.replace(/^\w+$/.test(motivo ?? "") ? `/login?motivo=${motivo}` : "/login");
}

function pulsar() {
  if (!ligado) return Promise.resolve();
  if (pulsando) return pulsando;
  clearTimeout(timerPulso);
  const foiUsada = usou;
  usou = false;
  pulsando = (async () => {
    let r;
    try {
      r = await fetch("/api/sessao/pulso", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json", "X-Cotador-Automatico": "1" },
        body: JSON.stringify({ ativo: foiUsada }),
      });
    } catch {
      // Sem conexão (cotador reiniciando, internet caiu): o uso fica guardado para o próximo pulso.
      usou ||= foiUsada;
      return;
    }
    if (r.status === 401) return irParaLogin((await r.json().catch(() => null))?.motivo);
    // Cotador sem login (só nos testes automáticos): não há sessão para cuidar.
    if (r.status === 404) { ligado = false; return; }
    const dados = r.ok ? await r.json().catch(() => null) : null;
    if (dados && Number.isFinite(dados.restanteMs)) {
      definirPrazo(Date.now() + dados.restanteMs);
      canal?.postMessage({ tipo: "prazo", prazo });
    }
  })().finally(() => {
    pulsando = null;
    if (ligado) timerPulso = setTimeout(pulsar, PULSO);
  });
  return pulsando;
}

function definirPrazo(novo) {
  prazo = novo;
  clearTimeout(timerAviso);
  const falta = prazo - Date.now();
  if (falta <= AVISO_ANTES) return mostrarAviso();
  esconderAviso();
  timerAviso = setTimeout(() => definirPrazo(prazo), falta - AVISO_ANTES);
}

const mmss = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

function criarCaixa() {
  const d = document.createElement("dialog");
  d.className = "men-modal sessao-aviso";
  d.setAttribute("aria-labelledby", "sessao-aviso-titulo");
  d.setAttribute("aria-describedby", "sessao-aviso-texto");
  d.innerHTML = `<header class="men-modal-topo"><h2 id="sessao-aviso-titulo">Sua sessão vai ser encerrada</h2></header>
  <div class="men-modal-corpo">
    <p id="sessao-aviso-texto">Por segurança, o acesso será encerrado por inatividade em <strong data-falta>5:00</strong>.</p>
    <p class="note">Para continuar, clique em <b>Continuar conectado</b> ou use o sistema normalmente.</p>
  </div>
  <footer class="men-modal-rodape">
    <form method="post" action="/sair"><button class="btn" type="submit">Sair agora</button></form>
    <button class="btn primary" type="button" data-continuar>Continuar conectado</button>
  </footer>`;
  const continuar = () => { usou = true; pulsar(); };
  d.querySelector("[data-continuar]").addEventListener("click", continuar);
  // Esc não fecha o aviso sem avisar o servidor: conta como uso e renova a sessão.
  d.addEventListener("cancel", (e) => { e.preventDefault(); continuar(); });
  document.body.append(d);
  return d;
}

function mostrarAviso() {
  caixa ??= criarCaixa();
  const atualizar = () => {
    const falta = prazo - Date.now();
    caixa.querySelector("[data-falta]").textContent = mmss(falta);
    // Na hora do fim, o servidor confirma: se outra aba foi usada, a sessão segue; senão, vai para o login.
    if (falta <= 0) { clearInterval(relogio); pulsar(); }
  };
  clearInterval(relogio);
  relogio = setInterval(atualizar, 1000);
  atualizar();
  if (!caixa.open) {
    try { caixa.showModal(); } catch { caixa.setAttribute("open", ""); }
  }
}

function esconderAviso() {
  clearInterval(relogio);
  if (caixa?.open) caixa.close();
}

function marcarUso() {
  usou = true;
  // Perto do fim (ou com o aviso aberto), o uso vai ao servidor na hora, sem esperar o próximo pulso.
  if (prazo && prazo - Date.now() < AVISO_ANTES + PULSO) pulsar();
}

function iniciar() {
  for (const ev of EVENTOS) addEventListener(ev, marcarUso, { capture: true, passive: true });
  canal?.addEventListener("message", ({ data }) => {
    if (!ligado || !data) return;
    if (data.tipo === "prazo" && Number.isFinite(data.prazo)) definirPrazo(data.prazo);
    // Outra aba fechou: esta confirma ao servidor que o sistema continua aberto. Duas vezes, porque o aviso
    // de fechamento pode chegar ao servidor depois do primeiro sinal.
    if (data.tipo === "fechando") { setTimeout(pulsar, 3000); setTimeout(pulsar, 10_000); }
  });
  // Fechar a aba (ou recarregar a página): o servidor espera alguns segundos por sinal de outra aba antes de encerrar.
  addEventListener("pagehide", () => {
    if (!ligado) return;
    canal?.postMessage({ tipo: "fechando" });
    // Dois jeitos de mandar o aviso, porque alguns navegadores descartam um deles ao fechar a página. O servidor
    // trata o aviso repetido como um só.
    try { navigator.sendBeacon?.("/api/sessao/fechar"); } catch { /* segue com o fetch */ }
    fetch("/api/sessao/fechar", { method: "POST", keepalive: true, cache: "no-store" }).catch(() => {});
  });
  // Página voltando do cache do navegador (botão Voltar) ou aba voltando a aparecer: confere na hora se a sessão vale.
  addEventListener("pageshow", (e) => { if (e.persisted) { ligado = true; pulsar(); } });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) pulsar(); });
  // O primeiro pulso espera um pouco: ao recarregar, ele chega depois do aviso de fechamento da página anterior.
  timerPulso = setTimeout(pulsar, 3000);
}

iniciar();
