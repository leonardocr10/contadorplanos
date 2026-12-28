// O que Leads Site e Leads Instagram têm em comum: as situações, o pedido completo, a anotação, a correção dos dados e a venda.
import { fmtFone, locaisDosPlanos, normFone } from "./calculo.js";
import { fmtCnpj } from "./cnpj.js";
import { $, S, api, avisoCentral, esc, pode, toast } from "./estado.js";
import { travarFone } from "./fone.js";
import { confirmar, diaLocal, doisNomes, nomeDoMes } from "./grade.js";
import { MOTIVOS_DA_PERDA, mesmosDados, temDadosNovos } from "./lead-regras.js";
import { abrirVenda } from "./historico.js";
import { hojeLocal } from "./mensalidade.js";
import { lerNascimento, textoDaIdade } from "./nascimento.js";
import { baixarXlsx, gerarXlsx } from "./xlsx.js";

export const SITUACOES = [
  { chave: "novo", rotulo: "Novos", um: "Novo", classe: "st-neg", explicacao: "A cotação deste cliente ainda não foi gerada." },
  { chave: "atendimento", rotulo: "Em atendimento", um: "Em atendimento", classe: "st-env", explicacao: "Alguém chamou o cliente ou abriu o pedido para gerar a cotação, mas ela ainda não foi salva." },
  { chave: "cotado", rotulo: "Cotados", um: "Cotado", classe: "st-ok", explicacao: "Quem atendeu já salvou a cotação deste cliente." },
  { chave: "vendido", rotulo: "Vendidos", um: "Vendido", classe: "st-vend", explicacao: "Uma cotação deste WhatsApp, feita depois do pedido, ficou como Vendida." },
  { chave: "perdido", rotulo: "Perdidos", um: "Perdido", classe: "st-perd", explicacao: "Foi marcado, em Anotar, que este lead não vai virar venda. Uma cotação nova para ele tira a marca." },
];
export const situacao = (p) => SITUACOES.find((s) => s.chave === p.situacao);
// Número ao lado do menu: leads que pedem atenção.
export function marcarSelo(id, n) {
  const s = $(id);
  if (!s || !Number.isInteger(n)) return;
  s.textContent = n > 99 ? "99+" : n;
  s.hidden = !n;
}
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

/* ---------- planilha ---------- */
// Leva os leads da lista, com os filtros escolhidos, em todas as páginas. Tem dados de clientes: só baixa depois de ficar no
// registro de alterações quem baixou. nome: do arquivo e da aba. origem: de onde o lead veio. equipe: com quem ele está (Leads Site).
export async function baixarLeads({ leads, rota, nome, mes, origem, equipe = false }) {
  if (!leads.length) return;
  try {
    await api(`${rota}/excel`, { metodo: "POST", json: { quantos: leads.length } });
  } catch (e) {
    toast(e.message, "erro");
    return;
  }
  const colunas = [["Recebido", "data", 12, (l) => diaLocal(l.recebidoEm)], ["Cliente", "texto", 30, (l) => l.cliente], ["WhatsApp", "texto", 17, (l) => fmtFone(l.fone)], ["Cidade", "texto", 24, cidade],
    ["Contratação", "texto", 16, contratacao], ["CNPJ", "texto", 20, (l) => fmtCnpj(l.cnpj)], ["Idades", "texto", 16, (l) => pessoas(l).map((x) => x.idade).join(", ")], ["Profissão", "texto", 20, (l) => l.profissao],
    ["Hospital ou operadora", "texto", 26, (l) => l.preferencia], ["Veio de", "texto", 24, origem], ["Situação", "texto", 16, (l) => situacao(l).um], ...(equipe ? [["Atendido por", "texto", 22, (l) => l.atendente]] : []),
    ["Motivo da perda", "texto", 24, (l) => l.motivoPerda], ["Anotação", "texto", 40, (l) => l.nota], ["Pedidos", "numero", 9, (l) => l.repeticoes + 1]];
  baixarXlsx(`${nome} - ${mes === "todos" ? "todos os meses" : nomeDoMes(mes)}.xlsx`, gerarXlsx({
    aba: nome, colunas: colunas.map(([titulo, tipo, largura]) => ({ titulo, tipo, largura })), linhas: leads.map((l) => colunas.map(([, , , valor]) => valor(l))),
  }));
  avisoCentral("Excel gerado com sucesso");
}

/* ---------- pedidos fora do normal, separados para conferir ---------- */
// Desenha o aviso com o botão que mostra só eles (ou volta para a lista). rota: de onde são ("/api/posts" ou "/api/site").
export function avisoDeSeparados(caixa, { quantos, vendo, edita, rota, alternar, recarregar }) {
  caixa.hidden = !quantos;
  if (!quantos) return;
  const um = quantos === 1;
  caixa.innerHTML = `<span>${um ? "<b>1 pedido</b> chegou" : `<b>${quantos} pedidos</b> chegaram`} fora do normal e ${um ? "ficou separado" : "ficaram separados"}. ${um ? "Pode ser" : "Podem ser"} de robô ou de cliente de verdade: confira.</span>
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

/* ---------- janelas: anotar e corrigir os dados ---------- */
// Janela com um formulário só. enviar recebe a janela e devolve o recado; se falhar, a janela fica aberta com o que foi digitado.
function janela({ titulo, nome, campos, botao = "Salvar", enviar }) {
  const dlg = document.createElement("dialog");
  dlg.className = "men-modal pst-janela";
  dlg.setAttribute("aria-label", nome);
  dlg.innerHTML = `<header class="men-modal-topo"><h2>${esc(titulo)}</h2><button class="gaveta-fechar" type="button" data-fechar aria-label="Fechar">×</button></header>
    <form class="men-modal-corpo pst-form" id="lead-form" novalidate>${campos}</form>
    <footer class="men-modal-rodape"><button class="btn" type="button" data-fechar>Cancelar</button><button class="btn primary" type="submit" form="lead-form" data-salvar>${botao}</button></footer>`;
  const fechar = () => { if (dlg.open) dlg.close(); dlg.remove(); }, salvar = dlg.querySelector("[data-salvar]");
  dlg.querySelectorAll("[data-fechar]").forEach((b) => (b.onclick = fechar));
  dlg.addEventListener("close", fechar);
  dlg.querySelector("form").onsubmit = async (e) => {
    e.preventDefault();
    salvar.disabled = true;
    try {
      const recado = await enviar(dlg);
      fechar();
      if (recado) avisoCentral(recado);
    } catch (falha) {
      toast(falha.message, "erro");
      salvar.disabled = false;
    }
  };
  document.body.append(dlg);
  dlg.showModal();
  dlg.querySelector("form :is(input,textarea)").focus();
  return dlg;
}

// quemVe: para quem a anotação aparece ("só você vê" ou "a equipe vê").
export function anotar(p, { rota, quemVe, recarregar }) {
  janela({ titulo: doisNomes(p.cliente), nome: "Anotar", campos: `
      <div class="field"><label for="lead-nota">Anotação (${quemVe})</label><textarea id="lead-nota" rows="4" maxlength="1000" placeholder="Ex.: pediu para ligar depois das 18h">${esc(p.nota)}</textarea></div>
      ${p.situacao === "vendido" ? "" : `<div class="field"><label for="lead-motivo">Este lead foi perdido?</label><select id="lead-motivo"><option value="">Não, ainda pode virar venda</option>${MOTIVOS_DA_PERDA.map((m) => `<option value="${esc(m)}"${p.motivoPerda === m ? " selected" : ""}>Sim: ${esc(m)}</option>`).join("")}</select></div>`}`,
    enviar: async (dlg) => {
      const { juntou } = await api(`${rota}/${encodeURIComponent(p.id)}/anotacao`, { metodo: "PUT", json: { nota: dlg.querySelector("#lead-nota").value, motivo: dlg.querySelector("#lead-motivo")?.value ?? "" } });
      recarregar();
      return juntou ? "Anotação salva. Este WhatsApp tinha outro pedido em aberto, e os dois viraram um só" : "Anotação salva";
    } });
}

// As cidades com plano, como na Nova Cotação. A do lead entra na lista mesmo quando está fora dela.
function opcoesDeCidade(p) {
  const cidades = locaisDosPlanos(S.plans.filter((x) => x.ativo !== false)).flatMap((u) => u.cidades.map((c) => [`${c} - ${u.uf}`, c, u.uf]))
    .sort((a, b) => a[1].localeCompare(b[1], "pt-BR") || a[2].localeCompare(b[2]));
  const atual = cidade(p), fora = cidades.some(([v]) => v === atual) ? "" : `<option value="${esc(atual)}">${esc(atual || "Selecionar")}</option>`;
  return `${fora}${cidades.length ? `<optgroup label="Cidades">${cidades.map(([v, c, uf]) => `<option value="${esc(v)}" data-selo="${esc(uf)}"${v === atual ? " selected" : ""}>${esc(c)}</option>`).join("")}</optgroup>` : ""}`;
}

// O cliente digitou errado: quem atende acerta o nome, o WhatsApp ou a cidade no próprio lead.
export function corrigirDados(p, { rota, recarregar }) {
  const dlg = janela({ titulo: "Corrigir dados", nome: "Corrigir os dados do lead", campos: `
      <div class="field"><label for="lead-nome">Nome</label><input id="lead-nome" type="text" maxlength="120" autocomplete="off" value="${esc(p.cliente)}"></div>
      <div class="field"><label for="lead-fone">WhatsApp</label><input id="lead-fone" type="text" autocomplete="off" value="${esc(fmtFone(p.fone))}"></div>
      <div class="field"><label for="lead-cidade">Cidade</label><select id="lead-cidade" data-icone="local" data-livre="120" data-busca="Buscar ou digitar outra…" data-contagem="cidade|cidades" data-selo-no-botao>${opcoesDeCidade(p)}</select></div>
      <p class="note" style="margin:0">Com o WhatsApp certo, a cotação e a venda deste cliente aparecem no lead.</p>`,
    enviar: async () => {
      const nome = dlg.querySelector("#lead-nome").value.trim(), fone = normFone(dlg.querySelector("#lead-fone").value), lugar = dlg.querySelector("#lead-cidade").value.trim();
      const json = { ...(nome !== p.cliente && { nome }), ...(fone !== p.fone && { fone }), ...(lugar !== cidade(p) && { cidade: lugar }) };
      if (!Object.keys(json).length) return "";
      const { juntou } = await api(`${rota}/${encodeURIComponent(p.id)}/dados`, { metodo: "PUT", json });
      recarregar();
      return juntou ? "Dados corrigidos. Este WhatsApp tinha outro pedido em aberto, e os dois viraram um só" : "Dados corrigidos";
    } });
  travarFone(dlg.querySelector("#lead-fone"));
}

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
      <dl class="site-dados">${linhas.map(([n, v]) => `<div><dt>${n}</dt><dd>${esc(v)}</dd></div>`).join("")}${p.anteriores?.length ? `<div><dt>Outros pedidos</dt><dd class="lead-outros">${[...p.anteriores].reverse().map((a) => `<p><span><b>${esc(diaHora(a.em))}${a.suspeito ? " (fora do normal)" : ""}</b> ${esc(resumoDoPedido(a))}</span>${rota && !mesmosDados(a, p) ? `<button type="button" class="btn" data-usar="${esc(a.em)}">Usar estes dados</button>` : ""}</p>`).join("")}</dd></div>` : ""}</dl></div>
    <footer class="men-modal-rodape"><button class="btn" type="button" data-nao>Fechar</button>${rota ? '<button class="btn" type="button" data-corrigir>Corrigir dados</button>' : ""}${gerar ? '<button class="btn primary" type="button" data-sim>Gerar cotação</button>' : ""}</footer>`;
  const fechar = () => { if (dlg.open) dlg.close(); dlg.remove(); };
  dlg.querySelectorAll("[data-nao]").forEach((b) => (b.onclick = fechar));
  dlg.addEventListener("close", fechar);
  if (gerar) dlg.querySelector("[data-sim]").onclick = () => { fechar(); gerar(p); };
  dlg.querySelector("[data-corrigir]")?.addEventListener("click", () => { fechar(); corrigirDados(p, { rota, recarregar }); });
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
