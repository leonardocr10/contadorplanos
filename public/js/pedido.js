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

// Código do link do Instagram (/?p=código). Copiado de uma mensagem, ele pode vir com um ponto, uma barra ou um espaço junto:
// vale só o código, em minúsculas. Vazio quando não há.
export const codigoDoLink = (texto) => (typeof texto === "string" ? /[a-z0-9]+(?:-[a-z0-9]+)*/.exec(texto.toLowerCase())?.[0].slice(0, 50) ?? "" : "");

/* ---------- cidade ---------- */
const ESTADOS = { AC: "Acre", AL: "Alagoas", AP: "Amapá", AM: "Amazonas", BA: "Bahia", CE: "Ceará", DF: "Distrito Federal", ES: "Espírito Santo", GO: "Goiás", MA: "Maranhão", MT: "Mato Grosso", MS: "Mato Grosso do Sul",
  MG: "Minas Gerais", PA: "Pará", PB: "Paraíba", PR: "Paraná", PE: "Pernambuco", PI: "Piauí", RJ: "Rio de Janeiro", RN: "Rio Grande do Norte", RS: "Rio Grande do Sul", RO: "Rondônia", RR: "Roraima", SC: "Santa Catarina",
  SP: "São Paulo", SE: "Sergipe", TO: "Tocantins" };
// Sem acento, maiúscula nem pontuação: "Uberlândia/MG", "uberlandia - mg" e "Uberlândia (MG)." viram "uberlandia mg".
export const simplificarCidade = (t) => String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const FINAIS = Object.entries(ESTADOS).flatMap(([uf, nome]) => [[uf, uf.toLowerCase()], [uf, simplificarCidade(nome)]]).sort((a, b) => b[1].length - a[1].length);

// A cidade da lista ({ uf, cidade }) que a pessoa quis dizer, com ou sem o estado no fim. null: não está na lista, ou o nome
// existe em mais de um estado e ela não disse qual.
export function acharCidade(digitado, cidades) {
  const alvo = simplificarCidade(digitado), iguais = cidades.filter((c) => simplificarCidade(c.cidade) === alvo);
  if (iguais.length) return iguais.length === 1 ? iguais[0] : null;
  for (const [uf, fim] of FINAIS) {
    if (!alvo.endsWith(` ${fim}`)) continue;
    const nome = alvo.slice(0, -fim.length).trim(), achada = cidades.find((c) => c.uf === uf && simplificarCidade(c.cidade) === nome);
    if (achada) return achada;
  }
  return null;
}

// Cidade: só o nome (e o estado, se a pessoa quiser), sem número nem endereço de site.
const FIM_DE_SITE = /\.(?:com?|net|org|br|me|ly|io|app|site|online|link|xyz|info|shop|store|club|top|gg|tv|live|page|digital)\b/i;
export function problemaNaCidade(cidade) {
  const c = String(cidade ?? "").replace(/\s+/g, " ").trim();
  if ((c.match(/\p{L}/gu) ?? []).length < 2 && !/\d/.test(c)) return "Informe a cidade de quem vai usar o plano.";
  return !/^[\p{L}\p{M}'’`´.,()/ -]+$/u.test(c) || /\bwww\./i.test(c) || FIM_DE_SITE.test(c) ? "Escreva só o nome da cidade, sem números ou links." : "";
}

// Os 8 dígitos finais todos iguais (99999-9999) ou em sequência (91234-5678). Recebe o telefone já sem máscara.
export function foneInventado(fone) {
  const fim = String(fone ?? "").slice(-8);
  return /^(\d)\1{7}$/.test(fim) || "01234567890".includes(fim) || "09876543210".includes(fim);
}
export const AVISO_FONE_INVENTADO = "Confira o número do seu WhatsApp: é por ele que a cotação chega.";
