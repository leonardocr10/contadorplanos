// Data de nascimento dos beneficiários: a idade na data de hoje e a faixa etária que ela ocupa.
// Funções puras: rodam na Nova Cotação, no Histórico, no assistente e nos testes.
import { faixaDe } from "./calculo.js";

// Até 120 anos: um ano digitado errado (ex.: 1099) não vira um beneficiário de 900 anos.
const IDADE_MAXIMA = 120;

// Só os números, com as barras no lugar: "03051990" vira "03/05/1990" enquanto a pessoa digita. Quem digita a barra, o ponto
// ou o traço depois de um número só ("3/") ganha o zero na frente.
export function mascaraDeData(texto) {
  const [dia, mes, ...resto] = String(texto ?? "").trim().split(/\D+/), comZero = (n, acabou) => (acabou && n?.length === 1 ? `0${n}` : n ?? "");
  const d = (comZero(dia, mes !== undefined) + comZero(mes, resto.length > 0) + resto.join("")).slice(0, 8);
  return [d.slice(0, 2), d.slice(2, 4), d.slice(4)].filter(Boolean).join("/");
}

// "3/5/90" e "03-05-1990" viram "03/05/1990". Com dois números no ano, vale o século que não fica no futuro. Só 19 e 20 ficam
// como estão: podem ser um ano pela metade (1990, 2015). O que não parece uma data também volta como veio.
export function completarData(texto, hojeIso) {
  const m = typeof texto === "string" && /^\s*(\d{1,2})[/.\s-]+(\d{1,2})[/.\s-]+(\d{4}|\d{2})\s*$/.exec(texto);
  if (!m || m[3] === "19" || m[3] === "20") return texto;
  const ano = m[3].length === 4 ? m[3] : String(Number(m[3]) <= Number(hojeIso.slice(2, 4)) ? 2000 + Number(m[3]) : 1900 + Number(m[3]));
  return `${m[1].padStart(2, "0")}/${m[2].padStart(2, "0")}/${ano}`;
}

// Anos completos em hojeIso (aaaa-mm-dd): a idade só sobe no dia do aniversário.
// Quem nasceu em 29 de fevereiro faz aniversário em 1º de março nos anos que não são bissextos.
export function idadeEm(nascIso, hojeIso) {
  const [a, m, d] = nascIso.split("-").map(Number);
  const [ha, hm, hd] = hojeIso.split("-").map(Number);
  return ha - a - (hm < m || (hm === m && hd < d) ? 1 : 0);
}

// "03/05/1990" → { iso: "1990-05-03", idade, faixa }, ou { erro } quando a data não existe, está no futuro
// ou passa de 120 anos. hojeIso: a data de hoje (aaaa-mm-dd).
export function lerNascimento(texto, hojeIso) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(texto ?? "").trim());
  if (!m) return { erro: "Use DD/MM/AAAA" };
  const [d, mes, a] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const data = new Date(Date.UTC(a, mes - 1, d));
  if (data.getUTCFullYear() !== a || data.getUTCMonth() !== mes - 1 || data.getUTCDate() !== d) return { erro: "Data inválida" };
  const iso = `${m[3]}-${m[2]}-${m[1]}`;
  if (iso > hojeIso) return { erro: "Data no futuro" };
  const idade = idadeEm(iso, hojeIso);
  if (idade > IDADE_MAXIMA) return { erro: "Confira o ano" };
  return { iso, idade, faixa: faixaDe(idade) };
}

export const dataBR = (iso) => iso.split("-").reverse().join("/");
export const textoDaIdade = (idade) => (idade === 0 ? "menos de 1 ano" : `${idade} ${idade === 1 ? "ano" : "anos"}`);

// O que a cotação guarda no campo "idades": a data e a idade de cada um, como "03/05/1990 – 35 anos; 12/07/2018 – 7 anos".
export function textoDosNascimentos(nascimentos, hojeIso) {
  return nascimentos.filter((n) => n.iso).map((n) => `${dataBR(n.iso)} – ${idadeEm(n.iso, hojeIso)} ${idadeEm(n.iso, hojeIso) === 1 ? "ano" : "anos"}`).join("; ");
}

// Ao reabrir uma cotação: as datas guardadas e as vidas por faixa. Quem mudou de faixa desde a cotação
// (fez aniversário) passa para a faixa de hoje, para o preço sair certo.
export function nascimentosDoTexto(texto, vidas, hojeIso) {
  const novas = Array.isArray(vidas) && vidas.length === 10 ? [...vidas] : Array(10).fill(0);
  const nascimentos = [];
  for (const m of String(texto ?? "").matchAll(/(\d{2}\/\d{2}\/\d{4})(?:\s*[–-]\s*(\d{1,3}) anos?)?/g)) {
    const lido = lerNascimento(m[1], hojeIso);
    if (lido.erro) continue;
    const faixaGuardada = m[2] != null ? faixaDe(Number(m[2])) : lido.faixa;
    if (faixaGuardada !== lido.faixa && novas[faixaGuardada] > 0) {
      novas[faixaGuardada]--;
      novas[lido.faixa]++;
    } else if (novas[lido.faixa] < nascimentos.filter((n) => n.faixa === lido.faixa).length + 1) {
      novas[lido.faixa]++; // a faixa não tinha essa pessoa contada
    }
    nascimentos.push({ iso: lido.iso, faixa: lido.faixa });
  }
  return { nascimentos, vidas: novas };
}
