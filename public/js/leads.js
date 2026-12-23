// O que Leads Site e Leads Instagram têm em comum: as situações, o pedido completo e a venda.
import { fmtFone } from "./calculo.js";
import { fmtCnpj } from "./cnpj.js";
import { S, api, avisoCentral, esc, pode, toast } from "./estado.js";
import { confirmar } from "./grade.js";
import { abrirVenda } from "./historico.js";
import { hojeLocal } from "./mensalidade.js";
import { lerNascimento, textoDaIdade } from "./nascimento.js";

export const SITUACOES = [
  { chave: "novo", rotulo: "Novos", um: "Novo", classe: "st-neg", explicacao: "A cotação deste cliente ainda não foi gerada." },
  { chave: "atendimento", rotulo: "Em atendimento", um: "Em atendimento", classe: "st-env", explicacao: "Alguém chamou o cliente ou abriu o pedido para gerar a cotação, mas ela ainda não foi salva." },
  { chave: "cotado", rotulo: "Cotados", um: "Cotado", classe: "st-ok", explicacao: "Quem atendeu já salvou a cotação deste cliente." },
  { chave: "vendido", rotulo: "Vendidos", um: "Vendido", classe: "st-vend", explicacao: "Uma cotação deste WhatsApp, feita depois do pedido, ficou como Vendida." },
];
// Só no Leads Instagram: quem marca é o vendedor, em Anotar.
export const SITUACOES_DO_LEAD = [...SITUACOES, { chave: "perdido", rotulo: "Perdidos", um: "Perdido", classe: "st-perd", explicacao: "Você marcou que este lead não vai virar venda." }];
export const situacao = (p) => SITUACOES_DO_LEAD.find((s) => s.chave === p.situacao);
export const cidade = (p) => (p.uf ? `${p.municipio} - ${p.uf}` : p.municipio);
export const contratacao = (p) => (p.tipo === "PF" ? "Pessoa física" : p.empresa === "MEI" ? "CNPJ (MEI)" : "CNPJ");
export const pessoas = (p) => p.nascimentos.map((data) => ({ data, idade: lerNascimento(data, hojeLocal()).idade }));
export const diaHora = (iso) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
// Com mais de quatro pessoas no pedido, as três primeiras idades e quantas faltam. A lista inteira fica na dica e em Ver.
export const idadesCurtas = (ps) => { const max = ps.length > 4 ? 3 : 4; return `${ps.slice(0, max).map((x) => x.idade).join(", ")}${ps.length > max ? ` +${ps.length - max}` : ""}`; };
// Quantas vezes o mesmo WhatsApp pediu, ao lado do telefone. Com destaque enquanto ninguém abriu o último pedido.
const primeiroPedido = (p) => [p.criadoEm, ...(p.anteriores ?? []).map((a) => a.em)].sort()[0];
export const marcaDeRepetido = (p) => (p.repeticoes ? `<span class="lead-marca${p.rever ? " lead-pediu" : ""}" title="${p.rever ? `Pediu de novo em ${esc(diaHora(p.recebidoEm))}: abra em Ver para conferir.\n` : ""}Este WhatsApp pediu ${p.repeticoes + 1} vezes. O primeiro pedido foi em ${esc(diaHora(primeiroPedido(p)))}. Os outros pedidos estão em Ver.">${p.repeticoes + 1}x${p.rever ? "<i> pediu de novo</i>" : ""}</span>` : "");
// Pedido só de menor de idade: quem contrata é o responsável, e nem todo plano aceita.
export const soMenores = (ps) => ps.length > 0 && ps.every((x) => x.idade < 18);
export const marcaDeMenor = (ps) => (soMenores(ps) ? ' <span class="lead-marca lead-menor" title="O pedido é só de menor de idade: confirme com o cliente quem é o responsável e se falta alguém.">menor</span>' : "");
// A primeira conversa já abre escrita. Quem já recebeu a cotação está no meio de uma conversa: abre em branco.
const nomeBonito = (nome) => { const n = String(nome ?? "").trim().split(/\s+/)[0] ?? ""; return n && n[0].toLocaleUpperCase("pt-BR") + n.slice(1).toLocaleLowerCase("pt-BR"); };
export function mensagemDoLead(l) {
  if (!["novo", "atendimento"].includes(l.situacao)) return "";
  const eu = nomeBonito(S.eu?.nome);
  return `Olá, ${nomeBonito(l.cliente)}! Aqui é ${eu ? `${eu}, ` : ""}do HubSaúde. Recebi o seu pedido de cotação de plano de saúde${l.tipo === "CNPJ" ? " para a sua empresa" : ""} e já estou montando as opções. Posso enviar por aqui?`;
}
// Só o administrador recebe: lead do Instagram que ficou sem vendedor, no meio dos pedidos do site.
export const origemSemVendedor = (p) => (!p.postId ? "" : p.repassado ? `Lead do Instagram repassado${p.vendedor ? ` a ${p.vendedor}` : ""}` : p.vendedor ? `Link do Instagram de ${p.vendedor}` : "Link do Instagram que não existe mais");
export const marcaDoInstagram = (p) => (p.postId ? `<span class="lead-marca" title="${esc(origemSemVendedor(p))}. O vendedor não atende mais por ele, e só o administrador vê este lead.">Instagram</span>` : "");
export const dicaDaSituacao = (p) => (p.situacao === "perdido" ? `Perdido: ${p.motivoPerda}` : p.atendente ? `Com ${p.atendente} desde ${diaHora(p.atendidoEm)}` : situacao(p).explicacao);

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

/* ---------- pedidos fora do ritmo normal, separados para conferir ---------- */
// Desenha o aviso com o botão que mostra só eles (ou volta para a lista). rota: de onde são ("/api/posts" ou "/api/site").
export function avisoDeSeparados(caixa, { quantos, vendo, edita, rota, alternar, recarregar }) {
  caixa.hidden = !quantos;
  if (!quantos) return;
  const um = quantos === 1;
  caixa.innerHTML = `<span>${um ? "<b>1 pedido</b> chegou" : `<b>${quantos} pedidos</b> chegaram`} fora do ritmo normal e ${um ? "ficou separado" : "ficaram separados"}. ${um ? "Pode ser" : "Podem ser"} de robô ou de cliente de verdade: confira.</span>
    <span class="lead-separados-acoes"><button type="button" class="btn" data-alternar>${vendo ? "Voltar para a lista" : "Conferir"}</button>${vendo && edita ? '<button type="button" class="btn danger" data-apagar-todos>Apagar todos</button>' : ""}</span>`;
  caixa.querySelector("[data-alternar]").onclick = alternar;
  caixa.querySelector("[data-apagar-todos]")?.addEventListener("click", async () => {
    const texto = `${um ? "O pedido separado sai" : `Os ${quantos} pedidos separados saem`} do sistema e não ${um ? "volta" : "voltam"}. Confira antes se não há nenhum cliente de verdade.`;
    if (!(await confirmar({ titulo: "Apagar os pedidos separados?", texto, botao: "Apagar todos", perigo: true }))) return;
    try {
      await api(`${rota}/suspeitos/excluir`, { metodo: "POST", json: {} });
      avisoCentral("Pedidos separados apagados");
    } catch (e) {
      toast(e.message, "erro");
    }
    recarregar();
  });
}
export async function confirmarSeparado(p, rota, recarregar) {
  try {
    await api(`${rota}/${encodeURIComponent(p.id)}/liberar`, { metodo: "POST", json: {} });
    avisoCentral("Pedido na lista");
  } catch (e) {
    toast(e.message, "erro");
  }
  recarregar();
}

// Os campos que o cliente preenche e que podem mudar de um pedido para o outro (o WhatsApp e PF ou CNPJ são sempre os mesmos).
const CAMPOS_DO_CLIENTE = ["cliente", "empresa", "uf", "municipio", "nascimentos", "acomodacao", "profissao", "preferencia", "cnpj"];
const mesmosDados = (a, b) => CAMPOS_DO_CLIENTE.every((c) => String(a[c] ?? "") === String(b[c] ?? ""));
// Chegou um pedido mais novo, com dados diferentes dos que estão à mostra, e ninguém conferiu ainda.
export const temDadosNovos = (p) => !!p.rever && (p.anteriores ?? []).some((a) => a.em > p.dadosEm && !mesmosDados(a, p));

const resumoDoPedido = (p) => [p.cliente, contratacao(p), `${pessoas(p).map((x) => x.idade).join(", ")} ${pessoas(p).length === 1 && pessoas(p)[0].idade === 1 ? "ano" : "anos"}`, cidade(p), p.profissao, p.preferencia].filter(Boolean).join(" · ");
const JA_CLIENTE = { contrato: "Sim, está em Contratos Vendidos", base: "Está na sua Base de Clientes" };
// gerar: o que o botão Gerar cotação faz (sem ele, o botão não aparece). origem: de qual link veio, no Leads Instagram.
// rota e recarregar: de quem pode editar. Abrir tira o destaque de "pediu de novo", e dá para usar os dados de outro pedido.
export function ver(p, { nome, gerar = null, origem = "", rota = "", recarregar = () => {} }) {
  const novos = temDadosNovos(p);
  if (rota && p.rever) api(`${rota}/${encodeURIComponent(p.id)}/visto`, { metodo: "POST", json: {} }).then(() => recarregar(), () => { /* o destaque só continua na lista */ });
  const dlg = document.createElement("dialog");
  dlg.className = "men-modal cli-editar";
  dlg.setAttribute("aria-label", nome);
  const linhas = [
    ["Recebido", diaHora(p.criadoEm)], ["Pediu de novo", p.repeticoes ? `${diaHora(p.recebidoEm)} (${p.repeticoes + 1} pedidos ao todo)` : ""], ["Veio de", origem],
    ["Já é cliente", (p.jaCliente ?? []).map((x) => JA_CLIENTE[x]).join("\n")], ["WhatsApp", fmtFone(p.fone)], ["Cidade", `${cidade(p)}${p.uf ? "" : " (fora da lista de cidades com plano)"}`],
    ["Contratação", p.tipo === "PF" ? "Pessoa física" : `CNPJ: ${p.empresa}`], ["CNPJ", fmtCnpj(p.cnpj)],
    ["Pessoas", `${pessoas(p).map((x) => `${x.data} (${textoDaIdade(x.idade)})`).join("\n")}${soMenores(pessoas(p)) ? "\nSó menor de idade: confirme quem é o responsável." : ""}`],
    ["Quarto", p.acomodacao], ["Profissão", p.profissao], ["Hospital ou operadora", p.preferencia],
    ["Situação", `${situacao(p).um}${p.situacao === "perdido" ? ` (${p.motivoPerda})` : p.atendente ? `, com ${p.atendente} desde ${diaHora(p.atendidoEm)}` : ""}`], ["Anotação", p.nota],
    ["Autorização", p.autorizacao ? `${diaHora(p.autorizadoEm)}: “${p.autorizacao}”` : ""],
  ].filter(([, v]) => v);
  dlg.innerHTML = `<header class="men-modal-topo"><h2>${esc(p.cliente)}</h2><button class="gaveta-fechar" type="button" data-nao aria-label="Fechar">×</button></header>
    <div class="men-modal-corpo">${novos ? `<p class="lead-novos-dados">Este cliente pediu de novo em ${esc(diaHora(p.recebidoEm))}, com dados diferentes. Aqui estão os dados que já valiam: confira os novos em <b>Outros pedidos</b>.</p>` : ""}
      <dl class="site-dados">${linhas.map(([n, v]) => `<div><dt>${n}</dt><dd>${esc(v)}</dd></div>`).join("")}${p.anteriores?.length ? `<div><dt>Outros pedidos</dt><dd class="lead-outros">${[...p.anteriores].reverse().map((a) => `<p><span><b>${esc(diaHora(a.em))}${a.suspeito ? " (fora do ritmo normal)" : ""}</b> ${esc(resumoDoPedido(a))}</span>${rota && !mesmosDados(a, p) ? `<button type="button" class="btn" data-usar="${esc(a.em)}">Usar estes dados</button>` : ""}</p>`).join("")}</dd></div>` : ""}</dl></div>
    <footer class="men-modal-rodape"><button class="btn" type="button" data-nao>Fechar</button>${gerar ? '<button class="btn primary" type="button" data-sim>Gerar cotação</button>' : ""}</footer>`;
  const fechar = () => { if (dlg.open) dlg.close(); dlg.remove(); };
  dlg.querySelectorAll("[data-nao]").forEach((b) => (b.onclick = fechar));
  dlg.addEventListener("close", fechar);
  if (gerar) dlg.querySelector("[data-sim]").onclick = () => { fechar(); gerar(p); };
  dlg.querySelectorAll("[data-usar]").forEach((b) => (b.onclick = async () => {
    b.disabled = true;
    try {
      await api(`${rota}/${encodeURIComponent(p.id)}/usar`, { metodo: "POST", json: { em: b.dataset.usar } });
      fechar();
      avisoCentral("Dados do lead trocados");
      recarregar();
    } catch (e) {
      b.disabled = false;
      toast(e.message, "erro");
    }
  }));
  document.body.append(dlg);
  dlg.showModal();
}
