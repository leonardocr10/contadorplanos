// Aniversário do contrato: é perto dele que o reajuste costuma chegar, e o vendedor fala com o cliente antes.
// Usado pela tela Contratos Vendidos e pelo aviso do sino (server/aniversarios.js).
export const DIAS_DO_ANIVERSARIO = 30;

const p2 = (n) => String(n).padStart(2, "0");

// O próximo aniversário (1 ano ou mais) de um contrato ativado em "ativacao", se ele cai de hoje até tantos dias. Datas em
// aaaa-mm-dd. Quem ativou em 29 de fevereiro faz aniversário no dia 28 nos anos que não têm o 29. Devolve { dia, anos } ou null.
export function aniversarioDoContrato(ativacao, hoje, dias = DIAS_DO_ANIVERSARIO) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ativacao ?? "");
  if (!m) return null;
  const limite = new Date(Date.parse(`${hoje}T00:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10), este = Number(hoje.slice(0, 4));
  for (const ano of [este, este + 1]) {
    const ultimo = new Date(Date.UTC(ano, Number(m[2]), 0)).getUTCDate(), dia = `${ano}-${m[2]}-${p2(Math.min(Number(m[3]), ultimo))}`;
    if (ano > Number(m[1]) && dia >= hoje && dia <= limite) return { dia, anos: ano - Number(m[1]) };
  }
  return null;
}

export const textoDosAnos = (anos) => `${anos} ${anos === 1 ? "ano" : "anos"}`;
