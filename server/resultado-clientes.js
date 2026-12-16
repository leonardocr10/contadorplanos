// Base de Clientes: a mensagem deu resultado? Compara o último envio com as cotações e os contratos do próprio dono da base
// (mesmo telefone). Nada de outro login entra nesta conta, por causa da LGPD.
const DIA = 86_400_000;
// Prazo para a cotação contar como resultado da mensagem (ajustável nas Regras de envio).
export const PRAZO_RESULTADO_PADRAO = 30, PRAZO_RESULTADO_MAX = 365;
// Quem comprou há menos de tantos dias não recebe mensagem.
const COMPRA_RECENTE_DIAS = 30;

const aberta = (c) => c?.status === "Enviada" || c?.status === "Em Negociação";
const somarDias = (iso, dias) => new Date(new Date(iso).getTime() + dias * DIA).toISOString();

// cotacoes [{ id, criadoEm, status, plano }] e contratos [{ criadoEm, plano }], da mais antiga para a mais nova. Devolve:
//   "cotou", "negativa" ou "vendido": cotou (ou fechou) até prazoDias depois da mensagem;
//   "atendimento": a última cotação está aberta sem ter vindo da mensagem, ou ele comprou nos últimos 30 dias;
//   "sem_retorno": recebeu e não cotou; "": ainda não recebeu.
export function resultadoDoCliente({ enviadoEm, cotouEm }, cotacoes, contratos, agora, prazoDias = PRAZO_RESULTADO_PADRAO) {
  const ultima = cotacoes.at(-1);
  const detalhe = (tipo, x) => ({ tipo, em: x?.criadoEm ?? null, plano: x?.plano ?? "", temCotacao: cotacoes.length > 0 });
  if (enviadoEm) {
    const fim = somarDias(enviadoEm, prazoDias);
    const depois = (x) => x.criadoEm >= enviadoEm, noPrazo = (x) => depois(x) && x.criadoEm <= fim;
    const marcado = !!cotouEm && cotouEm >= enviadoEm;
    if (marcado || cotacoes.some(noPrazo) || contratos.some(noPrazo)) {
      const venda = contratos.filter(depois).at(-1) ?? cotacoes.filter((c) => depois(c) && c.status === "Vendida").at(-1);
      if (venda) return detalhe("vendido", venda);
      const cotacao = cotacoes.filter(depois).at(-1);
      if (!cotacao) return { ...detalhe("cotou", { criadoEm: cotouEm }), marcado: true };
      return { ...detalhe(cotacao.status === "Negativa" ? "negativa" : "cotou", cotacao), marcado };
    }
  }
  const desde = somarDias(agora, -COMPRA_RECENTE_DIAS);
  const compra = contratos.filter((k) => k.criadoEm >= desde).at(-1) ?? cotacoes.filter((c) => c.status === "Vendida" && c.criadoEm >= desde).at(-1);
  if (aberta(ultima) || compra) return detalhe("atendimento", aberta(ultima) ? ultima : compra);
  return detalhe(enviadoEm ? "sem_retorno" : "", null);
}

// Sem retorno, a mensagem se repete depois de tantos meses (0 = não repete). Devolve a data a partir da qual ela sai.
export const REPETIR_MESES_PADRAO = 6, REPETIR_MESES_MAX = 24;
export function proximaMensagem(enviadoEm, meses) {
  if (!enviadoEm || !meses) return null;
  const d = new Date(enviadoEm), dia = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + meses);
  if (d.getUTCDate() !== dia) d.setUTCDate(0); // 31 de agosto + 6 meses = último dia de fevereiro
  return d.toISOString();
}

// Quem está em negociação ou já comprou não recebe mensagem, mesmo que esteja na fila.
export const naoRecebe = (resultado) => ["cotou", "vendido", "atendimento"].includes(resultado.tipo);
