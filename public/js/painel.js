// Telas que juntam as outras: "Início" (o que fazer hoje, do perfil Usuário), "Relatórios" (os números do mês) e "Kanban"
// (os clientes por etapa da venda). Usam o que o Histórico, os Aceites, os Contratos e o Financeiro já carregaram, sempre só
// do próprio login; a parte de uma tela que o login não vê não aparece.
import { brl } from "./calculo.js";
import { $, S, api, dadosMudaram, esc, pode, show } from "./estado.js";
import { abrirCotacoes, abrirVenda, carregarHistorico, grupos, mudarSituacao } from "./historico.js";
import { abrirNosAceites, aceitesAtuais, carregarAceites } from "./aceites.js";
import { abrirNosContratos, carregarContratos, contratosAtuais } from "./contratos.js";
import { carregarFinanceiro, comissoesAtuais } from "./financeiro.js";
import { icone, mesDeHoje, nomeDoMes } from "./grade.js";
import { linkConversaDireta } from "./mensagem.js";
import {
  DIAS_PARADA, ETAPAS, aceitesEsperando, comissaoDoMes, comissoesPorMes, cotacoesDoMesAnterior, diasEntre, etapasDoKanban, mesDe, negociacoesParadas, nomeDoGrupo,
  novidadeEm, numerosDoMes, operadorasDoMes, paraContatar, planoDaCotacao, proximasAtivacoes, retornoDoMes,
} from "./painel-dados.js";

const TELAS = ["inicio", "relatorios", "kanban"];
const telaAberta = () => TELAS.find((v) => !$("#v-" + v).hidden);
const real = (n) => `R$ ${brl(n)}`;
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const diaMes = (iso) => iso.slice(0, 10).split("-").reverse().slice(0, 2).join("/");
const MES_CURTO = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const mesCurto = (aaaamm) => MES_CURTO[Number(aaaamm.slice(5, 7)) - 1];
const doDia = (iso) => { const d = new Date(iso); return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`; };
const quando = (iso, agora) => { const n = diasEntre(iso, agora); return n <= 0 ? "hoje" : n === 1 ? "ontem" : `em ${doDia(iso)}`; };

// O que esta tela busca por conta própria: o andamento das mensagens automáticas e a conexão do WhatsApp.
let mensagens = null, whatsapp = null, carregada = false;
let mesRel = mesDeHoje(), periodo = 30, arrastando = null;
const abertas = new Set(); // grupos do Início e colunas do Kanban com a lista inteira à mostra

async function carregarMensagens() {
  if (!pode("resgate") && !pode("clientes")) return;
  try { mensagens = await api("/api/mensagens-automaticas"); } catch { mensagens = null; }
  dadosMudaram();
}
// Conferir a conexão fala com o WhatsApp, o que pode demorar: a tela aparece antes.
async function verWhatsApp() {
  if (!pode("resgate") && !pode("clientes")) return;
  try { whatsapp = await api(`/api/${pode("resgate") ? "resgate" : "clientes"}/whatsapp`, { automatico: true }); } catch { whatsapp = null; }
  dadosMudaram();
}

// Entrar na tela pelo menu busca tudo de novo. Na abertura do sistema (soExtras), as outras telas já estão carregando.
export async function carregarPainel({ soExtras = false } = {}) {
  const tela = telaAberta();
  if (tela === "inicio") verWhatsApp();
  await Promise.all([
    carregarMensagens(),
    ...(soExtras ? [] : [carregarHistorico(), pode("aceites") ? carregarAceites() : null, carregarContratos(), carregarFinanceiro()]),
  ]);
  if (!soExtras) painelCarregado();
}
export function painelCarregado() {
  carregada = true;
  desenhar();
}

// Só troca o que mudou: um redesenho automático não tira o foco nem fecha a lista que a pessoa está usando.
function pintar(caixa, html) {
  if (caixa.dataset.html === html) return false;
  const foco = caixa.contains(document.activeElement) ? document.activeElement.dataset.foco : null;
  caixa.innerHTML = html;
  caixa.dataset.html = html;
  if (foco) [...caixa.querySelectorAll("[data-foco]")].find((x) => x.dataset.foco === foco)?.focus({ preventScroll: true });
  return true;
}

function dadosDaTela() {
  const ve = { cotacoes: pode("historico"), aceites: pode("aceites"), contratos: pode("contratos"), comissoes: pode("financeiro") && pode("contratos") };
  return {
    ve, cotacoes: ve.cotacoes ? S.hist : [], grupos: ve.cotacoes ? grupos() : [], aceites: ve.aceites ? aceitesAtuais() : [],
    contratos: ve.contratos ? contratosAtuais() : [], comissoes: ve.comissoes ? comissoesAtuais() : [],
  };
}

function desenhar() {
  const tela = telaAberta();
  if (!tela || !S.eu || arrastando) return;
  if (!carregada) { $(`#${tela}-corpo`).innerHTML = `<div class="status">Carregando…</div>`; delete $(`#${tela}-corpo`).dataset.html; return; }
  ({ inicio: desenharInicio, relatorios: desenharRelatorios, kanban: desenharKanban })[tela](dadosDaTela(), new Date());
}

/* ---------- peças ---------- */
const bloco = (titulo, conteudo, { link = "", classe = "" } = {}) => `<section class="panel pn-bloco ${classe}"><div class="pn-titulo"><h3>${titulo}</h3>${link}</div>${conteudo}</section>`;
const irPara = (view, texto) => (pode(view === "comissoes" ? "financeiro" : view) ? `<button type="button" class="pn-link" data-ir="${view}" data-foco="ir-${view}">${texto}</button>` : "");
const barra = (parte, total) => `<span class="pn-barra"><i style="width:${total ? Math.min(100, (parte / total) * 100) : 0}%"></i></span>`;
const linhaDeBarra = (nome, qtd, maior, classe = "") => `<div class="pn-faixa ${classe}" title="${esc(nome)}: ${qtd}"><span>${esc(nome)}</span>${barra(qtd, maior)}<b>${qtd}</b></div>`;

/* ---------- Início ---------- */
const MAX_LINHAS = 5;
const iniciais = (nome) => { const p = String(nome).trim().split(/\s+/).filter(Boolean); return ((p[0]?.[0] ?? "?") + (p.length > 1 ? p.at(-1)[0] : "")).toUpperCase(); };
function tarefa({ cor, nome, porque, selo = "", acao, abrir = "" }) {
  return `<li class="pn-tarefa"><span class="pn-ico ${cor}" aria-hidden="true">${esc(iniciais(nome))}</span><div class="pn-texto">${abrir ? `<button type="button" class="pn-nome" ${abrir}>${esc(nome)}</button>` : `<span class="pn-nome">${esc(nome)}</span>`}<span>${esc(porque)}${selo ? ` <em class="pn-selo ${cor}">${esc(selo)}</em>` : ""}</span></div>${acao}</li>`;
}
function grupoDeTarefas(chave, titulo, itens) {
  if (!itens.length) return "";
  const todas = abertas.has(chave);
  return `<div class="pn-grupo"><h4><span class="pn-ico ${itens[0].cor}">${icone(itens[0].ico)}</span>${titulo} <b class="pn-selo ${itens[0].cor}">${itens.length}</b></h4><ul>${(todas ? itens : itens.slice(0, MAX_LINHAS)).map(tarefa).join("")}</ul>${itens.length > MAX_LINHAS ? `<button type="button" class="pn-link" data-mais="${chave}" data-foco="mais-${chave}">${todas ? "Mostrar menos" : `Ver mais ${itens.length - MAX_LINHAS}`}</button>` : ""}</div>`;
}

function desenharInicio({ ve, cotacoes, grupos: clientes, aceites, contratos, comissoes }, agora) {
  const contatos = paraContatar(contratos, agora), esperando = aceitesEsperando(aceites), paradas = negociacoesParadas(clientes, { aceites, contratos }, agora);
  const total = contatos.length + esperando.length + paradas.length, hora = agora.getHours();
  const primeiro = (S.eu.nome || S.eu.login || "").trim().split(/\s+/)[0];
  $("#inicio-ola").textContent = `${hora < 12 ? "Bom dia" : hora < 18 ? "Boa tarde" : "Boa noite"}${primeiro ? `, ${primeiro}` : ""}`;
  const data = agora.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
  $("#inicio-data").textContent = `${data[0].toUpperCase()}${data.slice(1)}. ${total ? `Você tem ${plural(total, "pendência", "pendências")} para hoje.` : "Nenhuma pendência para hoje."}`;

  const botao = (texto, atributos) => `<button type="button" class="btn" ${atributos}>${texto}</button>`;
  const tarefas = [
    grupoDeTarefas("contatos", "Plano ativado, falar com o cliente", contatos.map((c) => {
      const atraso = diasEntre(c.ativacao, agora), abrir = `data-contrato="${esc(c.id)}"`;
      return { ico: "contato", cor: "vermelho", nome: c.nome, porque: `${c.plano} ativado ${atraso ? `em ${diaMes(c.ativacao)}.` : "hoje."}`, selo: atraso ? `Contato atrasado ${plural(atraso, "dia", "dias")}` : "", abrir: `${abrir} data-foco="cn-${esc(c.id)}"`,
        acao: pode("contratos", "editar") ? botao("Preparar mensagem", `${abrir} data-mensagem data-foco="cm-${esc(c.id)}"`) : "" };
    })),
    grupoDeTarefas("aceites", "Aceites esperando você", esperando.map(({ a, passo }) => {
      const recebidos = passo === "recebidos", abrir = `data-aceite="${esc(a.token)}"`;
      return { ico: "documentos", cor: "azul", nome: a.cliente || "Sem nome", abrir: `${abrir} data-foco="an-${esc(a.token)}"`,
        porque: recebidos ? "Enviou todos os documentos. Falta enviar a proposta." : `Aceitou a proposta ${quando(a.aceitoEm, agora)}. Falta pedir os documentos.`,
        acao: recebidos || pode("aceites", "editar") ? botao(recebidos ? "Ver documentos" : "Pedir documentos", `${abrir} data-janela="${passo}" data-foco="ab-${esc(a.token)}"`) : "" };
    })),
    grupoDeTarefas("paradas", `Em negociação, sem novidade há mais de ${DIAS_PARADA} dias`, paradas.map(({ chave, lista }) => {
      const h = lista[0], abrir = `data-cotacoes="${esc(chave)}"`;
      return { ico: "whatsapp", cor: "amarelo", nome: nomeDoGrupo(lista), porque: `${planoDaCotacao(h) || "Cotação"}, de ${doDia(h.criadoEm)}.`, selo: `Parada há ${diasEntre(novidadeEm(h), agora)} dias`, abrir: `${abrir} data-foco="qn-${esc(chave)}"`,
        acao: h.fone ? `<a class="btn" href="${esc(linkConversaDireta(h.fone, "", navigator.userAgent))}" target="_blank" rel="noopener" title="Abrir a conversa no WhatsApp" data-foco="qb-${esc(chave)}">Retomar</a>` : botao("Ver cotação", `${abrir} data-foco="qb-${esc(chave)}"`) };
    })),
  ].join("");
  const vazio = ve.cotacoes || ve.aceites || ve.contratos
    ? `<p class="pn-vazio pn-em-dia">Tudo em dia. Aqui aparecem os planos que ativaram, os aceites que esperam você e as negociações paradas.</p>` : `<p class="pn-vazio">Peça ao administrador acesso ao Histórico, aos Aceites ou aos Contratos para ver as suas pendências aqui.</p>`;

  const lado = [];
  if (mensagens?.resgate || mensagens?.clientes) {
    const ligado = whatsapp?.estado === "open";
    const linha = (nome, x) => (x ? `<div class="pn-envio"><span><b>${nome}</b><span><b>${x.hoje}</b> de ${x.limite}</span></span>${barra(x.hoje, x.limite)}</div>` : "");
    const estado = !whatsapp?.configurado ? "" : `<span class="pn-zap${ligado ? " ligado" : ""}">${ligado ? "WhatsApp conectado" : "WhatsApp desconectado"}</span>`;
    const semana = [...(mensagens.resgate?.envios ?? []), ...(mensagens.clientes?.envios ?? [])].filter((e) => diasEntre(e.enviadoEm, agora) < 7 && ["cotou", "vendido", "negativa"].includes(e.resultado)).length;
    lado.push(bloco("Mensagens automáticas hoje", estado + linha("Resgate", mensagens.resgate) + linha("Base de Clientes", mensagens.clientes)
      + (semana ? `<p class="pn-nota">Das mensagens dos últimos 7 dias, ${plural(semana, "cliente já cotou", "clientes já cotaram")}.</p>` : ""), { link: irPara(mensagens.resgate ? "resgate" : "clientes", "Ver fila") }));
  }
  const proximas = proximasAtivacoes(contratos, agora);
  if (ve.contratos) lado.push(bloco("Próximas ativações", proximas.length ? `<ul class="pn-ativacoes">${proximas.slice(0, 4).map((c) => `<li><span class="pn-dia"><b>${c.ativacao.slice(8, 10)}</b>${mesCurto(c.ativacao)}</span><span class="pn-texto"><button type="button" class="pn-nome" data-contrato="${esc(c.id)}" data-foco="at-${esc(c.id)}">${esc(c.nome)}</button><span>${esc(c.plano)}</span></span></li>`).join("")}</ul>` : `<p class="pn-vazio">Nenhum plano para ativar.</p>`, { link: irPara("contratos", "Ver contratos") }));
  const mes = mesDe(agora), n = numerosDoMes({ cotacoes, grupos: clientes, contratos }, mes);
  const numeros = [ve.cotacoes && ["Cotações", n.cotacoes], ve.contratos && ["Vendas", n.vendas], ve.comissoes && ["Comissão a receber", real(comissaoDoMes(comissoes, mes).aReceber)]].filter(Boolean);
  if (numeros.length) lado.push(bloco(`${nomeDoMes(mes).split(" ")[0]} até agora`, `<dl class="pn-numeros">${numeros.map(([t, v]) => `<div${t.startsWith("Comissão") ? ' class="largo"' : ""}><dt>${t}</dt><dd>${v}</dd></div>`).join("")}</dl>`));
  pintar($("#inicio-corpo"), `<div class="pn-dia-grade">${bloco("Para fazer hoje", tarefas || vazio)}${lado.length ? `<div class="pn-lado">${lado.join("")}</div>` : ""}</div>`);
}

/* ---------- Relatórios ---------- */
const CLASSE_DA_SITUACAO = { Enviada: "azul", "Em Negociação": "amarelo", Vendida: "verde", Negativa: "vermelho" };
const emMil = (v) => (v >= 1000 ? `${(v / 1000).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mil` : Math.round(v).toLocaleString("pt-BR"));

function graficoDeComissoes(meses, escolhido) {
  const maior = Math.max(...meses.map((m) => m.recebida + m.aReceber));
  if (!maior) return `<p class="pn-vazio">Nenhuma comissão prevista nestes meses. Ela aparece quando o contrato recebe a regra da corretora, em Financeiro, Comissões.</p>`;
  const altura = (v) => `height:${(v / maior) * 100}%`;
  return `<div class="pn-legenda"><span class="rec">Recebida</span><span class="prev">A receber</span></div>
    <div class="pn-colunas">${meses.map((m) => {
      const total = m.recebida + m.aReceber, dica = `${nomeDoMes(m.mes)}: ${real(m.recebida)} recebidos, ${real(m.aReceber)} a receber`;
      return `<div class="pn-coluna${m.mes === escolhido ? " atual" : ""}" tabindex="0" role="img" aria-label="${esc(dica)}" data-dica="${esc(`${nomeDoMes(m.mes)}\nRecebida: ${real(m.recebida)}\nA receber: ${real(m.aReceber)}`)}"><div class="pn-pilha"><b>${total ? emMil(total) : ""}</b>${m.aReceber ? `<i class="prev" style="${altura(m.aReceber)}"></i>` : ""}${m.recebida ? `<i class="rec" style="${altura(m.recebida)}"></i>` : ""}</div><span>${mesCurto(m.mes)}</span></div>`;
    }).join("")}</div>`;
}

function desenharRelatorios({ ve, cotacoes, grupos: clientes, aceites, contratos, comissoes }, agora) {
  // Os números são sempre de um mês: o atual e os que têm cotação ou venda (sem "Todos os meses").
  const hoje = mesDe(agora), meses = [...new Set([hoje, ...cotacoes.map((h) => mesDe(h.criadoEm)), ...contratos.map((c) => mesDe(c.criadoEm))])].filter(Boolean).sort().reverse();
  if (!meses.includes(mesRel)) mesRel = hoje;
  const sel = $("#rel-mes"), opcoes = meses.map((m) => `<option value="${m}">${nomeDoMes(m)}</option>`).join("");
  if (sel.dataset.opcoes !== opcoes) { sel.innerHTML = opcoes; sel.dataset.opcoes = opcoes; }
  sel.value = mesRel;
  const limpar = $("#rel-limpar-mes"), atual = mesRel === hoje;
  limpar.dataset.padrao = hoje;
  limpar.disabled = atual;
  $("#rel-sub").textContent = atual ? `De 1 a ${agora.getDate()} de ${nomeDoMes(mesRel).split(" ")[0].toLowerCase()}` : nomeDoMes(mesRel);

  const contatos = paraContatar(contratos, agora).length, esperando = aceitesEsperando(aceites).length, paradas = negociacoesParadas(clientes, { aceites, contratos }, agora).length;
  const aviso = (qtd, um, varios, cor, view) => `<button type="button" class="pn-aviso ${qtd ? cor : ""}" data-ir="${view}" data-foco="av-${view}"><b>${qtd}</b><span>${qtd === 1 ? um : varios}</span><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg></button>`;
  const avisos = [
    ve.contratos && aviso(contatos, "cliente para contatar", "clientes para contatar", "vermelho", "contratos"),
    ve.aceites && aviso(esperando, "aceite esperando você", "aceites esperando você", "azul", "aceites"),
    ve.cotacoes && aviso(paradas, "negociação parada", "negociações paradas", "amarelo", pode("kanban") ? "kanban" : "historico"),
  ].filter(Boolean).join("");

  const n = numerosDoMes({ cotacoes, grupos: clientes, contratos }, mesRel), antes = cotacoesDoMesAnterior(cotacoes, mesRel, agora), com = comissaoDoMes(comissoes, mesRel);
  const nomeAntes = nomeDoMes(antes.mes).split(" ")[0].toLowerCase();
  const numero = (titulo, valor, sub) => `<div class="panel pn-numero"><span>${titulo}</span><b>${valor}</b><span>${sub}</span></div>`;
  const numeros = [
    ve.cotacoes && numero("Cotações", n.cotacoes, antes.dia ? `${antes.qtd} até ${antes.dia} de ${nomeAntes}` : `${antes.qtd} em ${nomeAntes}`),
    ve.contratos && numero("Vendas", n.vendas, ve.cotacoes && n.clientes && n.vendas <= n.clientes ? `${Math.round((n.vendas / n.clientes) * 100)}% dos clientes que cotaram` : "contratos cadastrados no mês"),
    ve.contratos && numero("Mensalidades vendidas", real(n.mensalidades), n.vendas ? `${real(n.mensalidades / n.vendas)} por contrato, em média` : "nenhuma venda no mês"),
    ve.comissoes && numero("Comissão a receber", real(com.aReceber), `${real(com.recebida)} já ${com.recebida === 1 ? "recebido" : "recebidos"}`),
  ].filter(Boolean).join("");

  const maior = Math.max(...n.situacoes.map((s) => s.qtd), 0), ops = operadorasDoMes(contratos, mesRel);
  const retorno = (nome, x) => {
    if (!x) return "";
    const r = retornoDoMes(x.envios, mesRel);
    return `<div class="pn-retorno"><h4>${nome}</h4><dl><div><dd>${r.enviadas}</dd><dt>${r.enviadas === 1 ? "enviada" : "enviadas"}</dt></div><div><dd>${r.cotaram}</dd><dt>${r.cotaram === 1 ? "cotou" : "cotaram"}</dt></div><div><dd>${r.venderam}</dd><dt>${r.venderam === 1 ? "vendeu" : "venderam"}</dt></div></dl></div>`;
  };
  const blocos = [
    ve.comissoes && bloco("Comissões por mês", graficoDeComissoes(comissoesPorMes(comissoes, mesRel), mesRel) + (com.semRegra ? `<p class="pn-nota">${plural(com.semRegra, "contrato sem regra não entra", "contratos sem regra não entram")} nesta conta.</p>` : ""), { link: irPara("comissoes", "Ver comissões"), classe: "largo" }),
    ve.cotacoes && bloco(n.clientes ? `Situação ${n.clientes === 1 ? "do cliente que cotou" : `dos ${n.clientes} clientes que cotaram`}` : "Situação das cotações", n.clientes ? `<div class="pn-faixas">${n.situacoes.map((s) => linhaDeBarra(s.nome, s.qtd, maior, CLASSE_DA_SITUACAO[s.nome])).join("")}</div>` : `<p class="pn-vazio">Nenhuma cotação neste mês.</p>`, { link: irPara("historico", "Ver histórico") }),
    (mensagens?.resgate || mensagens?.clientes) && bloco("Retorno das mensagens automáticas", `<div class="pn-retornos">${retorno("Resgate", mensagens.resgate)}${retorno("Base de Clientes", mensagens.clientes)}</div>`, { classe: "largo" }),
    ve.contratos && bloco("Operadoras mais vendidas", ops.length ? `<div class="pn-faixas">${ops.map((o) => linhaDeBarra(o.nome, o.qtd, Math.max(...ops.map((x) => x.qtd)))).join("")}</div>` : `<p class="pn-vazio">Nenhuma venda neste mês.</p>`),
  ].filter(Boolean).join("");
  pintar($("#relatorios-corpo"), avisos || blocos ? `${avisos ? `<div class="pn-avisos">${avisos}</div>` : ""}${numeros ? `<div class="pn-numeros-grandes">${numeros}</div>` : ""}<div class="pn-blocos">${blocos}</div>`
    : `<div class="status">Peça ao administrador acesso ao Histórico, aos Contratos e ao Financeiro para ver os números aqui.</div>`);
}

/* ---------- Kanban ---------- */
const MAX_CARTOES = 5;
// Arrastar muda a situação da cotação, como no Histórico: precisa poder editar as duas telas.
const podeMover = () => pode("kanban", "editar") && pode("historico", "editar");

function cartao(c) {
  const move = c.tipo === "cotacao" && podeMover();
  return `<li><button type="button" class="kb-cartao${c.alerta ? " alerta" : ""}" data-tipo="${c.tipo}" data-id="${esc(c.id)}" data-foco="kb-${c.tipo}-${esc(c.id)}"${move ? ' draggable="true"' : ""}>
    <b class="kb-nome">${esc(c.nome)}</b>${c.plano ? `<span>${esc(c.plano)}</span>` : ""}${c.valor ? `<span class="kb-valor">${c.valor.aPartir ? "<small>a partir de</small> " : ""}${real(c.valor.valor)}</span>` : ""}<span class="kb-tempo">${esc(c.texto)}</span></button></li>`;
}

function desenharKanban(d, agora) {
  const { ve, grupos: clientes, cotacoes, contratos, comissoes } = d;
  const corpo = $("#kanban-corpo");
  if (!ve.cotacoes && !ve.aceites && !ve.contratos) { pintar(corpo, `<div class="status">Peça ao administrador acesso ao Histórico, aos Aceites e aos Contratos para ver os clientes aqui.</div>`); return; }
  const mes = mesDe(agora), n = numerosDoMes({ cotacoes, grupos: clientes, contratos }, mes);
  const hoje = (mensagens?.resgate?.hoje ?? 0) + (mensagens?.clientes?.hoje ?? 0);
  const deCada10 = n.clientes && n.vendas <= n.clientes ? Math.round((n.vendas / n.clientes) * 10) : null;
  const resumo = [
    ve.contratos && ["Vendido no mês", real(n.mensalidades)],
    ve.comissoes && ["Comissão a receber no mês", real(comissaoDoMes(comissoes, mes).aReceber)],
    ve.contratos && ve.cotacoes && deCada10 != null && ["De cada 10 clientes que cotam", `${deCada10} ${deCada10 === 1 ? "compra" : "compram"}`],
    mensagens && ["Mensagens automáticas hoje", plural(hoje, "enviada", "enviadas")],
  ].filter(Boolean);
  const etapas = etapasDoKanban(d, agora, periodo);
  const visiveis = ETAPAS.filter((e) => ({ enviada: ve.cotacoes, negociacao: ve.cotacoes, aceitou: ve.aceites, documentos: ve.aceites, vendida: ve.contratos || ve.cotacoes })[e.chave]);
  pintar(corpo, `${resumo.length ? `<section class="panel kb-resumo" aria-label="Resumo do mês">${resumo.map(([t, v]) => `<div><span>${t}</span><b>${v}</b></div>`).join("")}</section>` : ""}
    <div class="kb-quadro" style="--colunas:${visiveis.length}">${visiveis.map((e) => {
      const lista = etapas[e.chave], todas = abertas.has(`kb-${e.chave}`);
      return `<section class="kb-coluna" data-etapa="${e.chave}" aria-label="${e.rotulo}: ${lista.length}"><header><h3>${e.rotulo}<b>${lista.length}</b></h3><p>${e.acao}</p></header>
        ${lista.length ? `<ul>${(todas ? lista : lista.slice(0, MAX_CARTOES)).map(cartao).join("")}</ul>` : `<p class="pn-vazio">Ninguém nesta etapa.</p>`}
        ${lista.length > MAX_CARTOES ? `<button type="button" class="pn-link" data-mais="kb-${e.chave}" data-foco="mais-kb-${e.chave}">${todas ? "Mostrar menos" : `Ver mais ${lista.length - MAX_CARTOES}`}</button>` : ""}</section>`;
    }).join("")}</div>`);
}

function ligarArrasto(quadro) {
  const coluna = (e) => e.target.closest?.(".kb-coluna");
  const etapa = (col) => ETAPAS.find((x) => x.chave === col?.dataset.etapa);
  const aceita = (col) => arrastando && etapa(col)?.status && etapa(col).status !== arrastando.status;
  const limpar = () => quadro.querySelectorAll(".kb-alvo,.kb-solta,.kb-movendo").forEach((x) => x.classList.remove("kb-alvo", "kb-solta", "kb-movendo"));
  quadro.addEventListener("dragstart", (e) => {
    const b = e.target.closest?.('.kb-cartao[draggable="true"]'), h = b && grupos().find((g) => g.chave === b.dataset.id)?.lista[0];
    if (!h) return;
    arrastando = { h, status: h.status || "Enviada" };
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", b.querySelector(".kb-nome").textContent);
    b.classList.add("kb-movendo");
    quadro.querySelectorAll(".kb-coluna").forEach((c) => c.classList.toggle("kb-alvo", !!aceita(c)));
  });
  quadro.addEventListener("dragover", (e) => {
    const col = coluna(e);
    quadro.querySelectorAll(".kb-solta").forEach((c) => c !== col && c.classList.remove("kb-solta"));
    if (!aceita(col)) return;
    e.preventDefault();
    col.classList.add("kb-solta");
  });
  quadro.addEventListener("drop", (e) => {
    const col = coluna(e);
    if (!aceita(col)) return;
    e.preventDefault();
    const { h } = arrastando, nova = etapa(col).status;
    arrastando = null;
    limpar();
    mudarSituacao(h, nova);
  });
  quadro.addEventListener("dragend", () => { arrastando = null; limpar(); desenhar(); });
}

/* ---------- ligações ---------- */
function aoClicar(e) {
  const b = e.target.closest("button");
  if (!b) return;
  const d = b.dataset;
  if (d.mais) { if (!abertas.delete(d.mais)) abertas.add(d.mais); desenhar(); }
  // O botão do menu abre a tela e busca os dados dela.
  else if (d.ir) { document.querySelector(`.tabs button[data-view="${d.ir}"]`)?.click(); scrollTo({ top: 0 }); }
  else if (d.contrato) abrirNosContratos(d.contrato, { comMensagem: "mensagem" in d });
  else if (d.aceite) abrirNosAceites(d.aceite, d.janela);
  else if (d.cotacoes) abrirCotacoes(d.cotacoes);
  else if (d.tipo === "contrato") abrirNosContratos(d.id);
  else if (d.tipo === "aceite") abrirNosAceites(d.id);
  else if (d.tipo === "cotacao") {
    const h = grupos().find((g) => g.chave === d.id)?.lista[0];
    // Vendida sem contrato: abre direto o cadastro, que é o que falta.
    if (h?.status === "Vendida" && !h.emContratos && h.fone && podeMover() && pode("contratos", "editar")) abrirVenda(h);
    else abrirCotacoes(d.id);
  }
}

// Dica do gráfico ao passar o mouse, focar ou tocar na coluna.
function ligarDica(caixa) {
  const dica = $("#pn-dica");
  const mostrar = (e) => {
    const col = e.target.closest?.("[data-dica]");
    if (!col) { dica.hidden = true; return; }
    dica.textContent = col.dataset.dica;
    dica.hidden = false;
    const r = col.getBoundingClientRect(), l = dica.offsetWidth;
    dica.style.left = `${Math.max(8, Math.min(innerWidth - l - 8, r.left + r.width / 2 - l / 2))}px`;
    dica.style.top = `${Math.max(8, r.top - dica.offsetHeight + 8)}px`;
  };
  for (const ev of ["mouseover", "focusin"]) caixa.addEventListener(ev, mostrar);
  for (const ev of ["mouseleave", "focusout"]) caixa.addEventListener(ev, () => (dica.hidden = true));
  addEventListener("scroll", () => (dica.hidden = true), { passive: true });
}

export function iniciarPainel() {
  for (const t of TELAS) $("#v-" + t).addEventListener("click", aoClicar);
  document.querySelectorAll("[data-nova-cotacao]").forEach((b) => (b.onclick = () => $("#tab-cot").click()));
  $("#rel-mes").onchange = () => { mesRel = $("#rel-mes").value; desenhar(); };
  $("#kb-periodo").onchange = () => { periodo = Number($("#kb-periodo").value); desenhar(); };
  ligarArrasto($("#kanban-corpo"));
  ligarDica($("#relatorios-corpo"));
  // Vários avisos seguidos (as telas carregam juntas) viram um redesenho só.
  let espera = 0;
  addEventListener("cotador:dados", () => { clearTimeout(espera); espera = setTimeout(desenhar, 0); });
  // Voltar para a aba do navegador com uma destas telas aberta traz o que mudou enquanto isso.
  document.addEventListener("visibilitychange", () => { if (!document.hidden && carregada && telaAberta()) carregarPainel().catch(() => {}); });
}
