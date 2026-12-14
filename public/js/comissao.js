// Cálculo da comissão de um contrato vendido. Usado na tela Financeiro e nos testes do servidor.
// A regra tem a angariação (paga no ato da venda) e até 4 parcelas (uma por mês a partir da ativação),
// todas em % sobre a mensalidade do contrato.

export const SEGMENTOS = ["PF", "PME"];
export const ROTULO_SEGMENTO = { PF: "Pessoa física", PME: "PME" };
export const rotuloDoSegmento = (s) => ROTULO_SEGMENTO[s] ?? s;
// Planos de cada segmento: Pessoa física usa os planos PF e PME os planos CNPJ.
export const CATEGORIA_DO_SEGMENTO = { PF: "PF", PME: "CNPJ" };
export const MAX_PARCELAS = 4;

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

// Detalhamento: a angariação no ato da venda e cada parcela no mês correspondente, tudo sobre a mensalidade.
// Os ajustes do contrato trocam o percentual e a data prevista de cada pagamento (chave "ang" ou "p0".."p3")
// e marcam os pagamentos já recebidos (pago). O pago traz um recibo com os valores do momento em que foi marcado:
// mudar a regra, a mensalidade ou a ativação depois não altera o que já foi recebido.
const CHAVES = ["ang", "p0", "p1", "p2", "p3"];
export function calcularComissao({ valor, ativacao, ajustes }, regra) {
  const itens = [];
  CHAVES.forEach((chave, n) => {
    const a = ajustes?.[chave] ?? {}, ang = chave === "ang", i = n - 1;
    const percRegra = !regra ? 0 : ang ? (regra.segmento !== "PME" ? Number(regra.angariacao) || 0 : 0) : parcelaDe(regra, i);
    const recibo = a.pago === true ? a.recibo : null;
    if (!(percRegra > 0) && !recibo) return;
    const dataRegra = ang ? ativacao : somarMeses(ativacao, i);
    const percentual = a.percentual ?? percRegra;
    itens.push({
      chave, rotulo: ang ? "Angariação" : `${i + 1}ª parcela`, percentual, percentualDaRegra: percRegra, base: valor,
      data: a.data || dataRegra, dataDaRegra: dataRegra, ajustado: a.percentual !== undefined || !!a.data, pago: a.pago === true,
      valor: r2(valor * percentual / 100), corretoraId: regra?.corretoraId ?? "", corretora: regra?.corretora ?? "", ...recibo,
    });
  });
  return { itens, total: r2(itens.reduce((a, x) => a + x.valor, 0)) };
}

// Só os pagamentos já recebidos, sem os ajustes feitos sobre a regra: é o que fica quando a regra sai do contrato.
export const soOsPagos = (ajustes) => Object.fromEntries(Object.entries(ajustes ?? {}).filter(([, a]) => a.pago && a.recibo).map(([k, a]) => [k, { pago: true, recibo: a.recibo }]));

// Ajustes prontos para gravar: o pagamento marcado agora ganha o recibo, e o que já estava pago fica como estava.
export function comRecibos({ valor, ativacao, ajustes }, regra, anteriores = {}) {
  const itens = new Map(calcularComissao({ valor, ativacao, ajustes }, regra).itens.map((i) => [i.chave, i]));
  const saida = {};
  for (const [chave, a] of Object.entries(ajustes ?? {})) {
    const antes = anteriores[chave], i = itens.get(chave);
    if (a.pago && antes?.pago && antes.recibo) saida[chave] = antes;
    else if (a.pago && i) saida[chave] = { ...a, recibo: { percentual: i.percentual, data: i.data, base: i.base, valor: i.valor, corretoraId: i.corretoraId, corretora: i.corretora } };
    else if (regra && !a.pago) saida[chave] = a;
  }
  return saida;
}
