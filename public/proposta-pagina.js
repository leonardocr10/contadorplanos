// Página pública da proposta: mostra só a lista de carências da situação escolhida.
import { iniciarFiltroSelects } from "/filtro-select.js";

iniciarFiltroSelects();

// Avisa o corretor de que a proposta foi aberta. Só conta com a página à vista: a aba carregada por trás espera.
const avisarAberta = () => {
  if (document.visibilityState !== "visible") return;
  document.removeEventListener("visibilitychange", avisarAberta);
  const token = location.pathname.match(/^\/p\/([^/]+)\/?$/)?.[1];
  if (token) fetch(`/p/${token}/aberta`, { method: "POST", keepalive: true }).catch(() => {});
};
document.addEventListener("visibilitychange", avisarAberta);
avisarAberta();

const seletor = document.getElementById("situacao");
if (seletor) {
  seletor.addEventListener("change", () => {
    for (const lista of document.querySelectorAll("[data-situacao]")) {
      lista.hidden = lista.dataset.situacao !== seletor.value;
    }
  });
  // Ao voltar para a página, o navegador pode restaurar a última escolha do seletor.
  seletor.dispatchEvent(new Event("change"));
}

// Telefone recusado no aceite: no celular o formulário fica no fim da página, então a tela vai até o aviso.
// Há duas cópias do formulário (celular e computador), e só uma está visível.
const avisoDoAceite = [...document.querySelectorAll(".erro-aceite")].find((e) => e.offsetParent);
if (avisoDoAceite) {
  avisoDoAceite.scrollIntoView({ block: "center" });
  avisoDoAceite.closest("form").querySelector('input[name="fone"]')?.focus({ preventScroll: true });
}
