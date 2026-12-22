// Telas que se atualizam sozinhas enquanto estão abertas (Leads Site, Leads Instagram, Resgate e Base de Clientes): a cada minuto, sem tirar da
// pessoa o que ela está fazendo.
import { $ } from "./estado.js";

export const ESPERA_ATUALIZACAO = 60_000;

// Com uma janela ou um seletor aberto, ou com a aba escondida, a atualização espera.
const ocupada = (secao) => document.hidden || !!document.querySelector("dialog[open]") || !!$(secao).querySelector("[aria-expanded=true]");

// Confere a cada segundo: quem estava com algo aberto, ou em outra aba, recebe a atualização assim que termina.
// carregar recebe podeMostrar, para descartar a resposta que chegou depois de a pessoa abrir alguma coisa.
export function atualizarSozinha({ tela, carregar }) {
  const aberta = () => location.hash === `#${tela}` && !ocupada(`#v-${tela}`);
  let ultima = Date.now(), rodando = false;
  addEventListener("hashchange", () => { if (location.hash === `#${tela}`) ultima = Date.now(); });
  setInterval(async () => {
    if (rodando || Date.now() - ultima < ESPERA_ATUALIZACAO || !aberta()) return;
    rodando = true;
    ultima = Date.now();
    try { await carregar(aberta); } finally { rodando = false; }
  }, 1000);
}

// Campos das regras com o valor salvo. O que a pessoa digitou e ainda não aplicou fica como está.
export function preencherParametros(parametros, dados) {
  if (parametros.some((p) => document.activeElement === $(p.campo))) return;
  for (const p of parametros) {
    const campo = $(p.campo), salvo = String(dados[p.chave]);
    if (campo.dataset.salvo === undefined || campo.value === campo.dataset.salvo) campo.value = salvo;
    campo.dataset.salvo = salvo;
  }
}
