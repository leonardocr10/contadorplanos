// "Ver como outro usuário" (só para o administrador): a pessoa é escolhida na janela dos usuários online
// (usuarios-online.js); depois de confirmar, o sistema abre com os menus, as telas e os dados dela. Uma barra no topo
// avisa o tempo todo de quem é a visão. Quem decide e guarda a visão é o servidor; aqui ficam só a confirmação e a barra.
import { $, api, esc, toast } from "./estado.js";

const PERFIS = { admin: "Administrador", usuario: "Usuário" };
const OLHO = '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>';
const CADEADO = { fechado: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>', aberto: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/>' };
const svg = (d, t) => `<svg viewBox="0 0 24 24" width="${t}" height="${t}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
let eu = null, aoConfirmar = null;

function perguntar({ titulo, pergunta, texto, botao }, acao) {
  $("#vc-conf-titulo").textContent = titulo;
  $("#vc-conf-pergunta").innerHTML = pergunta;
  $("#vc-conf-texto").textContent = texto;
  $("#vc-conf-ok").textContent = botao;
  aoConfirmar = acao;
  $("#vc-confirma").showModal();
}

// Trocar de visão recarrega a página inteira: nada da visão anterior continua na tela.
const trocarVisao = async (pedido) => { await pedido; location.replace("/painel"); };

export function escolher(u) {
  perguntar({
    titulo: "Ver como outro usuário", pergunta: `Ver o sistema como <b>${esc(u.nome || u.login)}</b>?`, botao: "Ver como",
    texto: "Menus, telas e dados aparecem como para essa pessoa, em modo somente leitura. Para sair, use “Voltar para minha conta” na barra do topo.",
  }, () => trocarVisao(api("/api/ver-como", { metodo: "POST", json: { usuarioId: u.id } })));
}

async function mudarAlteracoes(liberado) {
  eu.verComo = await api("/api/ver-como/alteracoes", { metodo: "POST", json: { liberado } });
  desenharBarra();
}

function desenharBarra() {
  const barra = $("#vc-barra"), v = eu?.verComo;
  barra.hidden = !v;
  if (!v) return;
  barra.classList.toggle("liberado", v.liberado);
  barra.innerHTML = `<span class="vc-barra-quem">${svg(OLHO, 18)}<span>Vendo como <b>${esc(eu.nome || eu.login)}</b> · ${PERFIS[eu.perfil]}</span></span>
    <span class="vc-barra-modo">${svg(v.liberado ? CADEADO.aberto : CADEADO.fechado, 14)}${v.liberado ? "Alterações liberadas" : "Somente leitura"}</span>
    <span class="vc-barra-botoes"><button type="button" data-liberar>${v.liberado ? "Bloquear alterações" : "Liberar alterações"}</button><button type="button" class="vc-voltar" data-voltar>← Voltar para minha conta</button></span>`;
  const erro = (e) => toast(e.message, "erro");
  barra.querySelector("[data-voltar]").onclick = () => trocarVisao(api("/api/ver-como", { metodo: "DELETE" })).catch(erro);
  barra.querySelector("[data-liberar]").onclick = () => {
    if (v.liberado) return mudarAlteracoes(false).catch(erro);
    perguntar({
      titulo: "Liberar alterações", pergunta: `Alterar os dados de <b>${esc(eu.nome || eu.login)}</b>?`, botao: "Liberar alterações",
      texto: "O que você salvar, enviar ou excluir vale de verdade, na conta dessa pessoa. A liberação fica registrada com o seu nome.",
    }, () => mudarAlteracoes(true));
  };
}

export function iniciarVerComo(usuario) {
  eu = usuario;
  desenharBarra();
  const confirma = $("#vc-confirma");
  confirma.querySelectorAll("[data-fechar]").forEach((b) => (b.onclick = () => confirma.close()));
  $("#vc-conf-ok").onclick = async () => {
    const ok = $("#vc-conf-ok");
    ok.disabled = true;
    try {
      await aoConfirmar();
      confirma.close();
    } catch (e) {
      toast(e.message, "erro");
    } finally {
      ok.disabled = false;
    }
  };
}
