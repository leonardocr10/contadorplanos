// Cálculo da comissão de um contrato vendido. Usado na tela Financeiro e nos testes do servidor.
// A regra tem a angariação (paga no ato da venda) e até 4 parcelas (uma por mês a partir da ativação),
// todas em % sobre a mensalidade do contrato.

export const SEGMENTOS = ["PF", "PME"];
export const ROTULO_SEGMENTO = { PF: "Pessoa física", PME: "PME" };
export const rotuloDoSegmento = (s) => ROTULO_SEGMENTO[s] ?? s;
// Planos de cada segmento: Pessoa física usa os planos PF e PME os planos CNPJ.
export const CATEGORIA_DO_SEGMENTO = { PF: "PF", PME: "CNPJ" };
export const MAX_PARCELAS = 4;
// Comissão vitalícia (ex.: UNICOR, 50% na 1ª e 1% por mês): depois da última parcela da regra, o percentual vale todo mês
// enquanto o contrato estiver ativo. Só administrador cadastra. A conta mostra os meses já vencidos e a previsão até completar 12 meses, contando o atual.
const MESES_PREVISTOS = 12;

const r2 = (v) => Math.round(v * 100) / 100;

// Parcela de uma posição (1ª a 4ª); a que não foi informada vale zero.
export const parcelaDe = (regra, i) => Number(regra?.parcelas?.[i]) || 0;

export const totalDaRegra = (regra) => r2((Number(regra?.angariacao) || 0) + (regra?.parcelas || []).reduce((a, b) => a + (Number(b) || 0), 0));

// Soma meses a uma data aaaa-mm-dd, ficando no último dia quando o mês é mais curto.
export function somarMeses(iso, n) {
  const [a, m, d] = String(iso).split("-").map(Number);
  if (!a || !m || !d) return "";
  const alvo = new Date(Date.UTC(a, m - 1 + n, 1));
  const ultimo = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0)).getUTCDate();
  alvo.setUTCDate(Math.min(d, ultimo));
  return alvo.toISOString().slice(0, 10);
}

const hojeIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const mesesEntre = (de, ate) => { const [a, m] = de.split("-").map(Number), [b, n] = ate.split("-").map(Number); return (b - a) * 12 + n - m; };
// Posição do primeiro pagamento vitalício: a seguinte à última parcela informada na regra.
const inicioDoVitalicio = (regra) => { let n = regra.parcelas?.length ?? 0; while (n && !parcelaDe(regra, n - 1)) n--; return n; };

// Detalhamento: a angariação no ato da venda e cada parcela no mês correspondente, tudo sobre a mensalidade.
// Os ajustes do contrato trocam o percentual e a data prevista de cada pagamento (chave "ang" ou "p0".."p3"; na vitalícia, segue em "p4", "p5"...)
// e marcam os pagamentos já recebidos (pago). O pago traz um recibo com os valores do momento em que foi marcado:
// mudar a regra, a mensalidade ou a ativação depois não altera o que já foi recebido.
// comissaoFim é a data em que o contrato foi cancelado: os pagamentos vitalícios depois dela deixam de existir.
export function calcularComissao({ valor, ativacao, ajustes, comissaoFim }, regra, hoje = hojeIso()) {
  const itens = [], vitalicio = Number(regra?.vitalicio) || 0, inicio = vitalicio ? inicioDoVitalicio(regra) : Infinity;
  const ultima = vitalicio && ativacao ? Math.min(999, Math.max(inicio, mesesEntre(ativacao, hoje) + MESES_PREVISTOS - 1)) : 0;
  const posicoes = new Set(Array.from({ length: Math.max(MAX_PARCELAS, ultima + 1) }, (_, i) => i));
  // O que já foi pago continua na conta, mesmo que a regra atual não tenha mais aquela posição.
  for (const [k, a] of Object.entries(ajustes ?? {})) if (a.pago && a.recibo && /^p\d+$/.test(k)) posicoes.add(Number(k.slice(1)));
  ["ang", ...[...posicoes].sort((a, b) => a - b).map((i) => `p${i}`)].forEach((chave) => {
    const a = ajustes?.[chave] ?? {}, ang = chave === "ang", i = ang ? -1 : Number(chave.slice(1)), vit = i >= inicio && i <= ultima;
    const dataRegra = ang ? ativacao : somarMeses(ativacao, i);
    const encerrado = vit && !!comissaoFim && dataRegra > comissaoFim;
    const percRegra = !regra || encerrado ? 0 : ang ? (regra.segmento !== "PME" ? Number(regra.angariacao) || 0 : 0) : vit ? vitalicio : parcelaDe(regra, i);
    const recibo = a.pago === true ? a.recibo : null;
    if (!(percRegra > 0) && !recibo) return;
    const percentual = a.percentual ?? percRegra;
    itens.push({
      chave, rotulo: ang ? "Angariação" : `${i + 1}ª parcela${vit ? " (vitalícia)" : ""}`, percentual, percentualDaRegra: percRegra, base: valor,
      data: a.data || dataRegra, dataDaRegra: dataRegra, ajustado: a.percentual !== undefined || !!a.data, pago: a.pago === true,
      valor: r2(valor * percentual / 100), corretoraId: regra?.corretoraId ?? "", corretora: regra?.corretora ?? "", ...recibo,
    });
  });
  return { itens, total: r2(itens.reduce((a, x) => a + x.valor, 0)) };
}

// Só os pagamentos já recebidos, sem os ajustes feitos sobre a regra: é o que fica quando a regra sai do contrato.
export const soOsPagos = (ajustes) => Object.fromEntries(Object.entries(ajustes ?? {}).filter(([, a]) => a.pago && a.recibo).map(([k, a]) => [k, { pago: true, recibo: a.recibo }]));

// Ajustes prontos para gravar: o pagamento marcado agora ganha o recibo, e o que já estava pago fica como estava.
export function comRecibos({ valor, ativacao, ajustes, comissaoFim }, regra, anteriores = {}) {
  const itens = new Map(calcularComissao({ valor, ativacao, ajustes, comissaoFim }, regra).itens.map((i) => [i.chave, i]));
  const saida = {};
  for (const [chave, a] of Object.entries(ajustes ?? {})) {
    const antes = anteriores[chave], i = itens.get(chave);
    if (a.pago && antes?.pago && antes.recibo) saida[chave] = antes;
    else if (a.pago && i) saida[chave] = { ...a, recibo: { percentual: i.percentual, data: i.data, base: i.base, valor: i.valor, corretoraId: i.corretoraId, corretora: i.corretora } };
    else if (regra && !a.pago) saida[chave] = a;
  }
  return saida;
}
