// Contas das telas Início e Kanban. Funções puras: recebem o que as outras telas já carregaram (só os dados
// do próprio login) e a hora atual, e devolvem o que aparece. Usadas na tela e nos testes.
import { operadoraDoPlano } from "./mensagem.js";
import { pedeAtencao } from "./lead-regras.js";

// Cotação ou aceite sem novidade há mais de tantos dias aparece como parado.
export const DIAS_PARADA = 5;

const dois = (n) => String(n).padStart(2, "0");
// "aaaa-mm-dd" e "aaaa-mm" no relógio de quem usa.
export const diaDe = (data) => { const d = new Date(data); return Number.isNaN(d.getTime()) ? "" : `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`; };
export const mesDe = (data) => diaDe(data).slice(0, 7);
// Dias do calendário entre duas datas: ontem à noite conta 1, mesmo com poucas horas.
export function diasEntre(de, ate) {
  const emDias = (x) => { const [a, m, d] = (/^\d{4}-\d{2}-\d{2}$/.test(x) ? x : diaDe(x)).split("-").map(Number); return Date.UTC(a, m - 1, d) / 86_400_000; };
  return Math.round(emDias(ate) - emDias(de));
}
export const somarMes = (aaaamm, n) => { const [a, m] = aaaamm.split("-").map(Number), d = new Date(a, m - 1 + n, 1); return `${d.getFullYear()}-${dois(d.getMonth() + 1)}`; };
const soma = (lista, valor) => Math.round(lista.reduce((t, x) => t + (Number(valor(x)) || 0), 0) * 100) / 100;
const haDias = (n) => (n <= 0 ? "hoje" : n === 1 ? "ontem" : `há ${n} dias`);

/* ---------- cotações ---------- */
export const nomeDoGrupo = (lista) => lista.find((h) => h.cliente)?.cliente || "Sem nome";
const situacaoDe = (h) => h.status || "Enviada";
// A última novidade da cotação: quando foi feita ou quando a situação mudou.
export const novidadeEm = (h) => (h.statusEm && h.statusEm > h.criadoEm ? h.statusEm : h.criadoEm);
// "Amil Prata, 3 pessoas": o primeiro plano da cotação e quantos mais.
export function planoDaCotacao(h) {
  const planos = h.planos || [], vidas = (h.vidas || []).reduce((a, b) => a + b, 0);
  return [planos.length ? `${planos[0].nome}${planos.length > 1 ? ` e mais ${planos.length - 1}` : ""}` : "", vidas ? `${vidas} ${vidas === 1 ? "pessoa" : "pessoas"}` : ""].filter(Boolean).join(", ");
}
// Menor valor da cotação, e se há outros (aí ele é "a partir de").
export function valorDaCotacao(h) {
  const valores = (h.planos || []).flatMap((p) => [p.enf, p.apto]).filter((v) => v != null);
  return valores.length ? { valor: Math.min(...valores), aPartir: new Set(valores).size > 1 } : null;
}

/* ---------- o que espera por quem vende (Início) ---------- */
// Contratos com o plano ativo e sem contato feito; o mais atrasado primeiro.
export const paraContatar = (contratos, agora) => contratos.filter((c) => !c.contatoEm && c.ativacao <= diaDe(agora)).sort((a, b) => a.ativacao.localeCompare(b.ativacao));
export const proximasAtivacoes = (contratos, agora) => contratos.filter((c) => !c.contatoEm && c.ativacao > diaDe(agora)).sort((a, b) => a.ativacao.localeCompare(b.ativacao));

// Aceites parados do lado de quem vende: falta pedir os documentos, ou eles chegaram e falta enviar a proposta.
export function aceitesEsperando(aceites) {
  const passo = (a) => (a.emContratos || a.propostaEnviadaEm ? "" : a.docsConcluidoEm ? "recebidos" : !a.arquivos.length && !a.docsEnviadosEm ? "pedir" : "");
  return aceites.map((a) => ({ a, passo: passo(a), desde: a.docsConcluidoEm || a.aceitoEm })).filter((x) => x.passo)
    .sort((x, y) => (x.passo === y.passo ? x.desde.localeCompare(y.desde) : x.passo === "recebidos" ? -1 : 1));
}

/* ---------- números do mês ---------- */
// Pagamentos de comissão: previstos no mês e ainda não pagos, e os já pagos (a mesma conta da tela Comissões).
export function comissaoDoMes(comissoes, mes) {
  const itens = comissoes.flatMap((x) => x.itens).filter((i) => i.data?.startsWith(mes));
  return { aReceber: soma(itens.filter((i) => !i.pago), (i) => i.valor), recebida: soma(itens.filter((i) => i.pago), (i) => i.valor), semRegra: comissoes.filter((x) => !x.regra).length };
}

export function numerosDoMes({ cotacoes, grupos, contratos }, mes) {
  const vendas = contratos.filter((c) => mesDe(c.criadoEm) === mes);
  const clientes = grupos.filter((g) => mesDe(g.lista[0].criadoEm) === mes);
  return {
    cotacoes: cotacoes.filter((h) => mesDe(h.criadoEm) === mes).length, clientes: clientes.length,
    vendas: vendas.length, mensalidades: soma(vendas, (c) => c.valor),
    situacoes: ["Enviada", "Em Negociação", "Vendida", "Negativa"].map((s) => ({ nome: s, qtd: clientes.filter((g) => situacaoDe(g.lista[0]) === s).length })),
  };
}

// Cotações do mês anterior, para comparar: até o mesmo dia quando o mês escolhido é o atual; senão, o mês inteiro.
export function cotacoesDoMesAnterior(cotacoes, mes, agora) {
  const antes = somarMes(mes, -1), atual = mes === mesDe(agora), dia = diaDe(agora).slice(8);
  const doMes = cotacoes.filter((h) => mesDe(h.criadoEm) === antes);
  return { mes: antes, dia: atual ? Number(dia) : null, qtd: (atual ? doMes.filter((h) => diaDe(h.criadoEm).slice(8) <= dia) : doMes).length };
}

// Os seis meses que terminam no escolhido.
export const comissoesPorMes = (comissoes, mes, quantos = 6) => Array.from({ length: quantos }, (_, i) => somarMes(mes, i - quantos + 1)).map((m) => ({ mes: m, ...comissaoDoMes(comissoes, m) }));

export function operadorasDoMes(contratos, mes, maximo = 5) {
  const conta = new Map();
  for (const c of contratos) if (mesDe(c.criadoEm) === mes) { const op = operadoraDoPlano(c.plano) || "Sem plano"; conta.set(op, (conta.get(op) ?? 0) + 1); }
  const todas = [...conta].map(([nome, qtd]) => ({ nome, qtd })).sort((a, b) => b.qtd - a.qtd || a.nome.localeCompare(b.nome, "pt-BR"));
  return todas.length <= maximo ? todas : [...todas.slice(0, maximo - 1), { nome: "Outras", qtd: soma(todas.slice(maximo - 1), (x) => x.qtd) }];
}

// Mensagens automáticas enviadas no mês e o que veio depois de cada uma (quem vendeu também cotou), com a parte das enviadas.
export function retornoDoMes(envios, mes) {
  const doMes = envios.filter((e) => mesDe(e.enviadoEm) === mes), enviadas = doMes.length;
  const cotaram = doMes.filter((e) => ["cotou", "vendido", "negativa"].includes(e.resultado)).length, venderam = doMes.filter((e) => e.resultado === "vendido").length;
  const parte = (n) => (enviadas ? Math.round((n / enviadas) * 100) : 0);
  return { enviadas, cotaram, venderam, pctCotaram: parte(cotaram), pctVenderam: parte(venderam) };
}

// Leads: os que esperam atendimento, novos ou que pediram de novo (o mais recente primeiro), e o resultado dos recebidos no mês.
export function resumoDosLeads(itens, agora) {
  const mes = mesDe(agora), doMes = itens.filter((p) => mesDe(p.criadoEm) === mes), recebidos = doMes.length;
  const quando = (p) => String(p.recebidoEm ?? p.criadoEm), novos = itens.filter(pedeAtencao).sort((a, b) => quando(b).localeCompare(quando(a)));
  const cotados = doMes.filter((p) => ["cotado", "vendido"].includes(p.situacao)).length, vendidos = doMes.filter((p) => p.situacao === "vendido").length;
  const parte = (n) => (recebidos ? Math.round((n / recebidos) * 100) : 0);
  return { novos, recebidos, cotados, vendidos, pctCotados: parte(cotados), pctVendidos: parte(vendidos) };
}

/* ---------- Kanban ---------- */
export const ETAPAS = [
  { chave: "enviada", rotulo: "Cotação enviada", acao: "Confirmar se viu a proposta", status: "Enviada" },
  { chave: "negociacao", rotulo: "Em negociação", acao: "Tirar dúvidas e fechar", status: "Em Negociação" },
  { chave: "aceitou", rotulo: "Aceitou", acao: "Pedir os documentos" },
  { chave: "documentos", rotulo: "Documentos", acao: "Conferir e enviar a proposta" },
  { chave: "vendida", rotulo: "Vendida", acao: "Acompanhar a ativação", status: "Vendida" },
];
const diaMes = (iso) => iso.slice(0, 10).split("-").reverse().slice(0, 2).join("/");

// Cada cliente aparece uma vez, na etapa mais adiantada: contrato, aceite ou a última cotação. dias = período (0 = tudo);
// contrato sem o contato feito fica sempre à vista. Cada cartão: { tipo, id, nome, plano, valor, texto, alerta, desde }.
export function etapasDoKanban({ grupos, aceites, contratos }, agora, dias = 30) {
  const hoje = diaDe(agora), noPeriodo = (data) => !dias || diasEntre(data, agora) <= dias;
  const colunas = Object.fromEntries(ETAPAS.map((e) => [e.chave, []]));
  const ultima = new Map(grupos.filter((g) => g.lista[0].fone).map((g) => [g.lista[0].fone, g.lista[0]]));
  const vendidoDepois = (fone, data) => !!fone && contratos.some((c) => c.fone === fone && c.criadoEm >= data);

  for (const c of contratos) {
    if (c.contatoEm && !noPeriodo(c.criadoEm)) continue;
    const falar = !c.contatoEm && c.ativacao <= hoje;
    colunas.vendida.push({
      tipo: "contrato", id: c.id, nome: c.nome, plano: c.plano, valor: { valor: c.valor }, alerta: falar, desde: c.ativacao, ordem: falar ? 0 : c.contatoEm ? 2 : 1,
      texto: falar ? `Falar hoje: ativou ${c.ativacao === hoje ? "hoje" : diaMes(c.ativacao)}` : c.contatoEm ? "Contato feito" : `Ativa em ${diaMes(c.ativacao)}`,
    });
  }

  const comAceite = new Set();
  for (const a of [...aceites].sort((x, y) => y.aceitoEm.localeCompare(x.aceitoEm))) {
    if (a.emContratos || (a.fone && comAceite.has(a.fone)) || vendidoDepois(a.fone, a.aceitoEm)) continue;
    const h = a.fone ? ultima.get(a.fone) : null;
    // O cliente desistiu (Negativa) ou já foi marcado como vendido na cotação: vale a cotação.
    if (h && ["Negativa", "Vendida"].includes(situacaoDe(h))) continue;
    const desde = a.propostaEnviadaEm || a.docsConcluidoEm || a.docsEnviadosEm || a.aceitoEm, n = diasEntre(desde, agora);
    if (!noPeriodo(desde)) continue;
    if (a.fone) comAceite.add(a.fone);
    const documentos = !!(a.propostaEnviadaEm || a.docsConcluidoEm || a.arquivos.length);
    colunas[documentos ? "documentos" : "aceitou"].push({
      tipo: "aceite", id: a.token, nome: a.cliente || "Sem nome", plano: a.plano, valor: a.valor != null ? { valor: a.valor } : null, alerta: n > DIAS_PARADA, desde, ordem: 0,
      texto: a.propostaEnviadaEm ? `Proposta enviada ${haDias(n)}` : a.docsConcluidoEm ? `Todos recebidos ${haDias(n)}` : documentos ? "Enviando os documentos" : a.docsEnviadosEm ? `Documentos pedidos ${haDias(n)}` : `Aceitou ${haDias(n)}`,
    });
  }

  for (const { chave, lista } of grupos) {
    const h = lista[0], status = situacaoDe(h), desde = novidadeEm(h), n = diasEntre(desde, agora);
    if (status === "Negativa" || (h.fone && comAceite.has(h.fone)) || vendidoDepois(h.fone, h.criadoEm) || !noPeriodo(desde)) continue;
    // Vendida com o contrato já cadastrado: quem aparece é o contrato, na mesma coluna.
    if (status === "Vendida" && h.emContratos && contratos.length) continue;
    const etapa = ETAPAS.find((e) => e.status === status).chave;
    const semContrato = status === "Vendida" && !h.emContratos;
    colunas[etapa].push({
      tipo: "cotacao", id: chave, cotacaoId: h.id, nome: nomeDoGrupo(lista), plano: planoDaCotacao(h), valor: valorDaCotacao(h), desde, ordem: 0,
      alerta: semContrato || (status !== "Vendida" && n > DIAS_PARADA),
      texto: semContrato ? "Falta cadastrar o contrato" : status === "Vendida" ? `Vendida ${haDias(n)}`
        : status === "Em Negociação" ? (n > 1 ? `Parada ${haDias(n)}` : `Em negociação desde ${haDias(n)}`) : n > 1 ? `Sem retorno ${haDias(n)}` : `Enviada ${haDias(n)}`,
    });
  }
  // Quem está parado há mais tempo vem primeiro; em Vendida, quem precisa de contato e, depois, a próxima ativação. Os já contatados, do mais novo ao mais antigo.
  for (const c of Object.values(colunas)) c.sort((a, b) => a.ordem - b.ordem || (a.ordem === 2 ? b.desde.localeCompare(a.desde) : a.desde.localeCompare(b.desde)));
  return colunas;
}
