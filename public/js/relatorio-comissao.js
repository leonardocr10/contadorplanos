// Lê o relatório de pagamentos da corretora (linhas de uma planilha ou de um PDF) e cruza com as comissões dos contratos.
// Tudo acontece no navegador: o arquivo não é enviado nem guardado.
import { calcularComissao } from "./comissao.js";

export class ErroRelatorio extends Error {}

const r2 = (v) => Math.round(v * 100) / 100;
const simples = (s) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9%]+/g, " ").trim();

// Títulos de cada coluna, do mais certo para o menos certo; "fora" descarta títulos parecidos.
const COLUNAS = {
  nome: { titulos: [/^nome (do |da )?(beneficiario|cliente|titular|segurado)/, /^(beneficiario|cliente|titular|segurado)$/, /^nome\b/], fora: /vendedor|corretor|empresa|plano/ },
  comissao: { titulos: [/^(valor|vlr|vl) (da |de )?comissao/, /^comissao/, /comissao/, /^(valor|vlr|vl) (a )?(pagar|receber|recebido|liquido)/], fora: /perc|%|aliq|data|dt\b|tipo/ },
  titular: { titulos: [/^cpf.*titular/, /^cpf.*(beneficiario|cliente)/], fora: /vendedor/ },
  parcela: { titulos: [/^(numero |n |no )?(da )?parcela/, /^parc\b/], fora: /valor|vlr|total|qtd/ },
  base: { titulos: [/^(valor|vlr|vl) (da |do )?(boleta|boleto|mensalidade|fatura|base)/, /^(mensalidade|premio|base)/], fora: /data|dt\b|comissao/ },
  data: { titulos: [/concil/, /^(data|dt).*(pagamento|pagto|pgto|recebimento|credito|baixa)/, /^(data|dt).*venc/, /^vencimento/], fora: /valor/ },
  adesao: { titulos: [/^(data|dt).*(adesao|ativacao|vigencia)/, /^(adesao|ativacao|vigencia)/], fora: /valor/ },
  estorno: { titulos: [/^(valor |vlr )?estorno$/], fora: /pago/ },
};

// Onde está cada coluna numa linha de títulos; null quando a linha não é o cabeçalho.
export function acharCabecalho(celulas) {
  const titulos = celulas.map(simples), mapa = {}, usadas = new Set();
  for (const [campo, { titulos: padroes, fora }] of Object.entries(COLUNAS)) {
    mapa[campo] = -1;
    for (const p of padroes) {
      const i = titulos.findIndex((t, n) => t && !usadas.has(n) && p.test(t) && !fora.test(t));
      if (i >= 0) { mapa[campo] = i; usadas.add(i); break; }
    }
  }
  return mapa.nome >= 0 && mapa.comissao >= 0 ? mapa : null;
}

// Número do Excel (274.79) ou escrito em português (R$ 1.274,79).
export function lerNumero(v) {
  let t = String(v ?? "").replace(/R\$|\s|%/g, "");
  if (!t) return null;
  const negativo = /^\(.*\)$/.test(t);
  t = t.replace(/[()]/g, "");
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  const n = /^-?\d*\.?\d+(e[+-]?\d+)?$/i.test(t) ? Number(t) : NaN;
  return Number.isFinite(n) ? (negativo ? -n : n) : null;
}

// Data em aaaa-mm-dd: número de dias do Excel, dd/mm/aaaa ou aaaa-mm-dd.
export function lerData(v) {
  const t = String(v ?? "").trim(), br = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/.exec(t), iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  let d = null;
  if (br) d = [br[3].length === 2 ? 2000 + Number(br[3]) : Number(br[3]), Number(br[2]), Number(br[1])];
  else if (iso) d = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (/^\d{5}(\.\d+)?$/.test(t)) return new Date((Math.floor(Number(t)) - 25569) * 864e5).toISOString().slice(0, 10);
  if (!d) return "";
  const x = new Date(Date.UTC(d[0], d[1] - 1, d[2]));
  return x.getUTCMonth() === d[1] - 1 && x.getUTCDate() === d[2] && d[0] >= 2000 && d[0] <= 2100 ? x.toISOString().slice(0, 10) : "";
}

// "2", "2/12", "2ª parcela" viram p1; angariação ou adesão, ang.
const lerParcela = (v) => {
  const t = simples(v);
  if (/angaria|adesao/.test(t)) return "ang";
  const n = Number(/^\d{1,3}/.exec(t.replace(/^(parcela|parc) /, ""))?.[0]);
  return n >= 1 ? `p${n - 1}` : "";
};

// Pagamentos do relatório, um por família (mesmo CPF do titular) e parcela, somando as pessoas dela.
export function lerPagamentos(linhas) {
  let cab = null, i = 0;
  for (; i < linhas.length && !cab; i++) cab = acharCabecalho(linhas[i].celulas);
  if (!cab) throw new ErroRelatorio("Não encontrei as colunas do relatório. Ele precisa ter uma linha de títulos com o nome do cliente (ou beneficiário) e a comissão.");
  const pessoas = [], de = (l, campo) => (cab[campo] < 0 ? "" : l.celulas[cab[campo]] ?? "");
  for (const l of linhas.slice(i)) {
    const nome = String(de(l, "nome")).replace(/\s+/g, " ").trim(), comissao = lerNumero(de(l, "comissao"));
    // Sem nome ou sem comissão: linha de total, observação ou título repetido.
    if (!/\p{L}{2}/u.test(nome) || /^(sub)?total\b/i.test(nome) || comissao === null || comissao === 0) continue;
    pessoas.push({ nome, chaveNome: simples(nome), titular: String(de(l, "titular")).replace(/\D/g, ""), chave: lerParcela(de(l, "parcela")), comissao,
      base: lerNumero(de(l, "base")) || 0, data: lerData(de(l, "data")), adesao: lerData(de(l, "adesao")), estorno: comissao < 0 || (lerNumero(de(l, "estorno")) || 0) !== 0 });
  }
  if (!pessoas.length) throw new ErroRelatorio("O relatório não tem nenhum pagamento de comissão.");
  return pessoas;
}

// Nome abreviado ou com um sobrenome a menos: todas as palavras de um estão no outro, com o mesmo primeiro nome.
const LIGACOES = new Set(["de", "da", "do", "das", "dos", "e"]);
const palavras = (chave) => chave.split(" ").filter((p) => p && !LIGACOES.has(p));
function parecido(a, b) {
  const [menor, maior] = [palavras(a), palavras(b)].sort((x, y) => x.length - y.length);
  return menor.length >= 2 && menor[0] === maior[0] && menor.every((p) => maior.includes(p));
}

// Junta as pessoas em pagamentos e procura o contrato de cada um pelo nome. Quando mais de uma pessoa da mesma família tem
// contrato próprio, cada uma fica com o seu.
export function cruzar(pessoas, contratos) {
  const nomes = contratos.map((c) => ({ c, chave: simples(c.nome) }));
  const iguais = (p) => nomes.filter((n) => n.chave === p.chaveNome).map((n) => n.c);
  const familias = new Map();
  for (const p of pessoas) { const k = p.titular || p.chaveNome; familias.set(k, [...(familias.get(k) ?? []), p]); }
  const grupos = new Map();
  for (const [k, membros] of familias) {
    const donos = new Set(membros.flatMap((p) => iguais(p).map((c) => simples(c.nome))));
    for (const p of membros) {
      const id = `${k}|${donos.size > 1 ? p.chaveNome : ""}|${p.chave || p.data}`;
      const g = grupos.get(id) ?? { id, pessoas: [], todos: donos.size > 1 ? [p] : membros, chaveLida: p.chave, valor: 0, base: 0, data: "", adesao: p.adesao, estorno: false };
      g.pessoas.push(p.nome);
      g.valor = r2(g.valor + p.comissao);
      g.base = r2(g.base + p.base);
      if (p.data > g.data) g.data = p.data;
      g.estorno ||= p.estorno;
      grupos.set(id, g);
    }
  }
  return [...grupos.values()].map(({ todos, ...g }) => {
    g.pessoas = [...new Set(g.pessoas)];
    const unicos = (l) => [...new Map(l.map((c) => [c.id, c])).values()];
    let achados = unicos(todos.flatMap(iguais)), certeza = true;
    if (!achados.length) { certeza = false; achados = unicos(todos.flatMap((p) => nomes.filter((n) => parecido(n.chave, p.chaveNome)).map((n) => n.c))); }
    // Mais de um contrato com o nome: vale o único ativado na data de adesão do relatório.
    if (achados.length > 1 && g.adesao) { const naData = achados.filter((c) => c.ativacao === g.adesao); if (naData.length === 1) achados = naData; }
    return { ...g, candidatos: achados.map((c) => c.id), contratoId: achados.length === 1 ? achados[0].id : "", certeza: certeza && achados.length === 1 };
  });
}

// Situação de um pagamento do relatório no contrato: a parcela, o valor previsto e se dá para marcar como pago.
// pronto: marcado sozinho; conferir: a pessoa confirma; os outros não podem ser marcados.
export function situacaoDoPagamento(g, contrato, regra) {
  if (g.estorno) return { tipo: "estorno", texto: "Estorno ou desconto: ajuste na calculadora", chave: g.chaveLida };
  if (!contrato) return g.candidatos.length > 1 ? { tipo: "escolher", texto: "Mais de um contrato com este nome: escolha", chave: g.chaveLida } : { tipo: "nao-achado", texto: "Nenhum contrato com este nome", chave: g.chaveLida };
  if (!regra) return { tipo: "sem-regra", texto: "Contrato sem regra: escolha a regra em Comissões", chave: g.chaveLida };
  const itens = calcularComissao(contrato, regra).itens, abertos = itens.filter((i) => !i.pago);
  let chave = g.chaveLida, duvida = "";
  if (!chave) {
    // Relatório sem o número da parcela: a do mês do pagamento; se não houver uma só, a de mesmo valor.
    const doMes = g.data ? itens.filter((i) => i.data?.slice(0, 7) === g.data.slice(0, 7)) : [], doValor = abertos.filter((i) => Math.abs(i.valor - g.valor) <= 0.05);
    const item = doMes.length === 1 ? doMes[0] : doMes.find((i) => Math.abs(i.valor - g.valor) <= 0.05) ?? doValor[0];
    if (!item) return { tipo: "sem-parcela", texto: "Não deu para saber qual é a parcela", chave: "" };
    chave = item.chave;
    duvida = "Parcela encontrada pelo mês ou pelo valor: confira";
  }
  const item = itens.find((i) => i.chave === chave), base = { chave, previsto: item && !item.pago ? item.valor : null };
  if (item?.pago) return { tipo: "ja-pago", texto: "Já estava paga", ...base };
  if (!item) return { tipo: "conferir", texto: "A regra do contrato não prevê esta parcela", ...base };
  if (!g.certeza && !g.escolhido) return { tipo: "conferir", texto: `Nome parecido com ${contrato.nome}: confira`, ...base };
  if (duvida) return { tipo: "conferir", texto: duvida, ...base };
  return { tipo: "pronto", texto: Math.abs(item.valor - g.valor) > 0.05 ? "Valor diferente do previsto" : "Confere com o previsto", difere: Math.abs(item.valor - g.valor) > 0.05, ...base };
}

// O que vai para o servidor: um por contrato e parcela, somando as linhas que caírem no mesmo lugar.
export function pagamentosParaGravar(lista) {
  const m = new Map();
  for (const { contrato, chave, valor, base, data } of lista) {
    const k = `${contrato.id}|${chave}`, a = m.get(k);
    if (!a) m.set(k, { contratoId: contrato.id, chave, valor, base, data });
    else { a.valor = r2(a.valor + valor); a.base = r2(a.base + base); if (data > a.data) a.data = data; }
  }
  return [...m.values()];
}

// Textos do PDF viram linhas e colunas: cada página traz [{ str, x, y, w, h }]. As palavras vizinhas formam uma célula, e cada
// célula entra na coluna do título que está acima dela.
export function linhasDoTextoDoPdf(paginas) {
  const saida = [];
  let colunas = null;
  for (const itens of paginas) {
    const linhas = [];
    for (const it of itens.filter((x) => x.str.trim()).sort((a, b) => b.y - a.y || a.x - b.x)) {
      const l = linhas.at(-1);
      if (l && Math.abs(l.y - it.y) <= Math.max(2, it.h * 0.4)) l.itens.push(it); else linhas.push({ y: it.y, itens: [it] });
    }
    for (const l of linhas) {
      const celulas = [];
      for (const it of l.itens.sort((a, b) => a.x - b.x)) {
        const c = celulas.at(-1);
        if (c && it.x - c.fim <= it.h * 0.45) { c.t += (it.x - c.fim > it.h * 0.12 ? " " : "") + it.str; c.fim = it.x + it.w; } else celulas.push({ t: it.str, x: it.x, fim: it.x + it.w });
      }
      if (acharCabecalho(celulas.map((c) => c.t))) {
        if (!colunas) saida.push({ numero: saida.length + 1, celulas: celulas.map((c) => c.t) });
        colunas ??= celulas;
        // O título repetido em outra página pode estar em outra posição.
        if (celulas.length === colunas.length) colunas = celulas;
        continue;
      }
      if (!colunas) continue;
      const linha = colunas.map(() => "");
      for (const c of celulas) {
        const distancia = (k) => { const junto = Math.min(c.fim, k.fim) - Math.max(c.x, k.x); return junto > 0 ? -junto : -junto + 0.01; };
        const n = colunas.reduce((m, k, i) => (distancia(k) < distancia(colunas[m]) ? i : m), 0);
        linha[n] = `${linha[n]} ${c.t}`.trim();
      }
      saida.push({ numero: saida.length + 1, celulas: linha });
    }
  }
  return saida;
}
