// Nomes de hospitais: o comparativo e o Estudo de Troca reconhecem o mesmo lugar escrito de jeitos diferentes.
export const normalizar = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// O mesmo hospital aparece com nomes diferentes nas tabelas das operadoras.
const APELIDOS = { "uberlandia medical center": "umc", "orthomed center": "orthomed", "clinicas do triangulo": "triangulo", "e maternidade madrecor": "madrecor",
  "e maternidade santa clara": "santa clara", "casa de saude santa marta": "santa marta", "uberlandia medical center - umc": "umc" };
export const semCidade = (nome) => nome.replace(/\s+[–-]\s+(Uberlândia|Uberaba|Patos de Minas|Ituiutaba|Araguari|Tupaciguara|Araxá)$/i, "").trim();
export function chaveDaRede(nome) {
  const limpo = normalizar(semCidade(nome)).replace(/\bhospital\b/g, "").replace(/\s+/g, " ").trim().replace(/^(de|do|da) /, "");
  return APELIDOS[limpo] ?? limpo;
}

// O comparativo mostra só hospitais: laboratórios, clínicas e centros de imagem ficam na proposta de cada plano.
const HOSPITAL = /\bhosp(ital)?\b|\bhospitalar\b|santa casa|\bsta\.? casa|casa (de )?caridade|casa de sa[uú]de|maternidade|\bmat\.|interna[cç][aã]o|irmandade|\bfund(a[cç][aã]o|\.)|medical center|madrecor|prontocor|biocor|lifecenter/i;
export const ehHospital = (nome) => HOSPITAL.test(nome) && !/^(lab|laborat)/i.test(nome);
