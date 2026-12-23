// CNPJ: máscara, conferência e formatação. Funções puras, usadas na página do pedido, no servidor e nas telas de leads.
// Vale também o CNPJ com letras, que a Receita emite desde julho de 2026: 12 letras ou números e 2 dígitos no final.
export const normCnpj = (texto) => (typeof texto === "string" ? texto.toUpperCase().replace(/[^0-9A-Z]/g, "") : "");

// "11222333000181" vira "11.222.333/0001-81", inclusive pela metade, enquanto a pessoa digita.
export function fmtCnpj(texto) {
  const c = normCnpj(texto).slice(0, 14);
  return [[0, 2, ""], [2, 5, "."], [5, 8, "."], [8, 12, "/"], [12, 14, "-"]].map(([de, ate, antes]) => (c.length > de ? antes + c.slice(de, ate) : "")).join("");
}

// Os dois dígitos do final saem dos 12 primeiros caracteres; cada letra vale o seu código menos 48.
function digito(base) {
  let peso = 2, soma = 0;
  for (let i = base.length - 1; i >= 0; i--) {
    soma += (base.charCodeAt(i) - 48) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }
  return soma % 11 < 2 ? 0 : 11 - (soma % 11);
}
export function cnpjValido(texto) {
  const c = normCnpj(texto);
  if (!/^[0-9A-Z]{12}\d{2}$/.test(c) || /^(.)\1+$/.test(c)) return false;
  const d1 = digito(c.slice(0, 12));
  return c.slice(12) === `${d1}${digito(c.slice(0, 12) + d1)}`;
}
