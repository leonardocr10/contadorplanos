// O que Leads Site e Leads Instagram têm em comum: as situações, o pedido completo e a venda.
import { fmtFone } from "./calculo.js";
import { fmtCnpj } from "./cnpj.js";
import { api, esc, pode, toast } from "./estado.js";
import { abrirVenda } from "./historico.js";
import { hojeLocal } from "./mensalidade.js";
import { lerNascimento, textoDaIdade } from "./nascimento.js";

export const SITUACOES = [
  { chave: "novo", rotulo: "Novos", um: "Novo", classe: "st-neg", explicacao: "A cotação deste cliente ainda não foi gerada." },
  { chave: "atendimento", rotulo: "Em atendimento", um: "Em atendimento", classe: "st-env", explicacao: "Alguém abriu o pedido para gerar a cotação, mas ela ainda não foi salva." },
  { chave: "cotado", rotulo: "Cotados", um: "Cotado", classe: "st-ok", explicacao: "Quem atendeu já salvou a cotação deste cliente." },
  { chave: "vendido", rotulo: "Vendidos", um: "Vendido", classe: "st-vend", explicacao: "Uma cotação deste WhatsApp, feita depois do pedido, ficou como Vendida." },
];
export const situacao = (p) => SITUACOES.find((s) => s.chave === p.situacao);
export const cidade = (p) => (p.uf ? `${p.municipio} - ${p.uf}` : p.municipio);
export const contratacao = (p) => (p.tipo === "PF" ? "Pessoa física" : p.empresa === "MEI" ? "CNPJ (MEI)" : "CNPJ");
export const pessoas = (p) => p.nascimentos.map((data) => ({ data, idade: lerNascimento(data, hojeLocal()).idade }));
export const diaHora = (iso) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
export const dicaDaSituacao = (p) => (p.atendente ? `Com ${p.atendente} desde ${diaHora(p.atendidoEm)}` : situacao(p).explicacao);

// Marcar como vendido: abre a mesma venda do Histórico com a última cotação do próprio login para este WhatsApp.
// A cotação fica Vendida e o cliente entra em Contratos Vendidos; o pedido passa a Vendido por causa dela.
export const podeVender = () => pode("historico", "editar") && pode("contratos", "editar");
export async function vender(p, depois) {
  if (!p.minhaCotacao) {
    toast("Gere a cotação deste cliente primeiro: a venda sai de uma cotação sua para este WhatsApp.", "erro");
    return;
  }
  try {
    const h = await api(`/api/cotacoes/${encodeURIComponent(p.minhaCotacao)}`);
    if (h.emContratos) { toast("Este cliente já está em Contratos Vendidos. Marque a cotação como Vendida no Histórico.", "erro"); return; }
    abrirVenda(h, () => {}, depois);
  } catch (e) {
    toast(e.message, "erro");
  }
}

// gerar: o que o botão Gerar cotação faz (sem ele, o botão não aparece). origem: de qual link veio, no Leads Instagram.
export function ver(p, { nome, gerar = null, origem = "" }) {
  const dlg = document.createElement("dialog");
  dlg.className = "men-modal cli-editar";
  dlg.setAttribute("aria-label", nome);
  const linhas = [
    ["Recebido", diaHora(p.criadoEm)], ["Veio de", origem], ["WhatsApp", fmtFone(p.fone)], ["Cidade", `${cidade(p)}${p.uf ? "" : " (fora da lista de cidades com plano)"}`],
    ["Contratação", p.tipo === "PF" ? "Pessoa física" : `CNPJ: ${p.empresa}`], ["CNPJ", fmtCnpj(p.cnpj)],
    ["Pessoas", pessoas(p).map((x) => `${x.data} (${textoDaIdade(x.idade)})`).join("\n")],
    ["Quarto", p.acomodacao], ["Profissão", p.profissao], ["Hospital ou operadora", p.preferencia],
    ["Situação", `${situacao(p).um}${p.atendente ? `, com ${p.atendente} desde ${diaHora(p.atendidoEm)}` : ""}`],
  ].filter(([, v]) => v);
  dlg.innerHTML = `<header class="men-modal-topo"><h2>${esc(p.cliente)}</h2><button class="gaveta-fechar" type="button" data-nao aria-label="Fechar">×</button></header>
    <div class="men-modal-corpo"><dl class="site-dados">${linhas.map(([n, v]) => `<div><dt>${n}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl></div>
    <footer class="men-modal-rodape"><button class="btn" type="button" data-nao>Fechar</button>${gerar ? '<button class="btn primary" type="button" data-sim>Gerar cotação</button>' : ""}</footer>`;
  const fechar = () => { if (dlg.open) dlg.close(); dlg.remove(); };
  dlg.querySelectorAll("[data-nao]").forEach((b) => (b.onclick = fechar));
  dlg.addEventListener("close", fechar);
  if (gerar) dlg.querySelector("[data-sim]").onclick = () => { fechar(); gerar(p); };
  document.body.append(dlg);
  dlg.showModal();
}
