// Regras do pedido de cotação que valem na página do cliente e no servidor: o nome precisa parecer de uma pessoa, e o
// telefone não pode ser um número de enfeite.
const TITULOS = /^(dr|dra|sr|sra|prof|profa|eng|jr)$/i;
// Endereço de site escondido no nome ("golpe.com Maria"): duas palavras grudadas por um ponto, fora os títulos ("Dr.João").
const temEndereco = (nome) => /\bwww\./i.test(nome) || [...nome.matchAll(/(\p{L}{2,})\.\p{L}{2,}/gu)].some((m) => !TITULOS.test(m[1]));

export function problemaNoNome(nome) {
  const n = String(nome ?? "").replace(/\s+/g, " ").trim(), letras = n.match(/\p{L}/gu) ?? [];
  if (n.length < 2) return "Informe o seu nome.";
  if (!/^[\p{L}\p{M}'’`´.,() -]+$/u.test(n) || temEndereco(n)) return "Escreva só o seu nome, sem números, links ou símbolos.";
  return letras.length < 2 || new Set(letras.map((l) => l.toLowerCase())).size < 2 ? "Informe o seu nome." : "";
}

// Os 8 dígitos finais todos iguais (99999-9999) ou em sequência (91234-5678). Recebe o telefone já sem máscara.
export function foneInventado(fone) {
  const fim = String(fone ?? "").slice(-8);
  return /^(\d)\1{7}$/.test(fim) || "01234567890".includes(fim) || "09876543210".includes(fim);
}
export const AVISO_FONE_INVENTADO = "Confira o número do seu WhatsApp: é por ele que a cotação chega.";
