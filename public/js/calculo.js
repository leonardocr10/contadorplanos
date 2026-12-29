// Funções puras de cálculo e formatação. Rodam no navegador, no servidor e nos testes.
export const FAIXAS = ["0 a 18", "19 a 23", "24 a 28", "29 a 33", "34 a 38", "39 a 43", "44 a 48", "49 a 53", "54 a 58", "59 ou mais"];

export const faixaDe = (idade) => (idade <= 18 ? 0 : idade >= 59 ? 9 : Math.floor((idade - 19) / 5) + 1);
export const r2 = (x) => Math.round(x * 100) / 100;
export const hasFaixas = (p) => [p.faixasEnf, p.faixasApto].some((a) => Array.isArray(a) && a.some((x) => x != null));
export const totalVidas = (vidas) => vidas.reduce((a, b) => a + b, 0);
// IOF cobrado sobre a mensalidade (ex.: SulAmérica PME, 2,38%): o valor do IOF e o total que o cliente paga.
export function comIof(iof, total) {
  if (!iof || total == null) return null;
  const valor = r2((total * iof) / 100);
  return { valor, total: r2(total + valor) };
}
export const percentual = (n) => `${String(n).replace(".", ",")}%`;

export const brl = (n) => (n == null || isNaN(n) ? "" : n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

// Só os algarismos e os separadores do que foi digitado, sem o ponto do fim da frase.
const soONumero = (s) => String(s ?? "").replace(/[^\d,.-]/g, "").replace(/[.,]+$/, "");
function lerDecimal(t) {
  const n = parseFloat(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
  return isNaN(n) ? null : n;
}

// Valor em reais. Sem a vírgula, o ponto antes de três algarismos separa o milhar: "1.500" é mil e quinhentos, não 1,50.
// "250.64" e "1500.50" continuam com centavos, e "1,500.00" (planilha em inglês) também é mil e quinhentos.
export function parseBRL(s) {
  if (typeof s === "number") return Number.isFinite(s) ? s : null;
  const t = soONumero(s);
  if (/^-?[1-9]\d{0,2}(\.\d{3})+(\.\d{1,2})?$/.test(t)) return lerDecimal(t.replace(/\.(?=\d{3})/g, ""));
  if (/^-?[1-9]\d{0,2}(,\d{3})+\.\d{1,2}$/.test(t)) return lerDecimal(t.replaceAll(",", ""));
  return lerDecimal(t);
}

// Porcentagem: não tem milhar, e o ponto é sempre a casa decimal ("2.500" é 2,5%).
export const lerPercentual = (s) => lerDecimal(soONumero(s));

export const lines = (s) => String(s || "").split("\n").map((x) => x.trim()).filter(Boolean);

// Tabela de 3 faixas: as idades continuam informadas nas 10 faixas e são somadas nestes grupos.
const GRUPOS_3_FAIXAS = [
  { faixa: "0 a 18", indices: [0] },
  { faixa: "19 a 58", indices: [1, 2, 3, 4, 5, 6, 7, 8] },
  { faixa: "59 ou mais", indices: [9] },
];

function agruparLinhas(linhas, modelo) {
  if (modelo !== "3") return linhas;
  return GRUPOS_3_FAIXAS.flatMap((g) => {
    const doGrupo = linhas.filter((l) => g.indices.includes(l.i));
    if (!doGrupo.length) return [];
    return [{ ...doGrupo[0], faixa: g.faixa, n: doGrupo.reduce((a, l) => a + l.n, 0) }];
  });
}

/* ---------- preço pelo total de vidas ---------- */
// Alguns planos de empresa mudam de preço com o tamanho do grupo (ex.: 2 a 4, 5 a 29 e 30 vidas ou mais).
// A tabela principal vale até a primeira de tabelasPorVidas; cada uma vale a partir do seu número de vidas.
const tabelasPorVidasDe = (p) => (Array.isArray(p.tabelasPorVidas) ? [...p.tabelasPorVidas].sort((a, b) => a.aPartirDe - b.aPartirDe) : []);

export function tabelaPorVidas(p, total) {
  return tabelasPorVidasDe(p).filter((t) => total >= t.aPartirDe).pop() ?? null;
}

const faixaDeVidas = (de, ate) => (ate == null ? `${de} vidas ou mais` : de === ate ? `${de} ${de === 1 ? "vida" : "vidas"}` : `${de} a ${ate} vidas`);

// Os grupos de vidas do plano, na ordem: [{ de, ate, faixasEnf, faixasApto }].
export function gruposDeVidas(p) {
  const tabelas = tabelasPorVidasDe(p);
  if (!tabelas.length) return [];
  const grupos = [{ de: p.vidasMinimas || 1, faixasEnf: p.faixasEnf, faixasApto: p.faixasApto }, ...tabelas.map((t) => ({ de: t.aPartirDe, faixasEnf: t.faixasEnf, faixasApto: t.faixasApto }))];
  // A última tabela pode ter um limite de vidas (ex.: 30 a 99 vidas).
  const limite = tabelas.at(-1).ate ?? null;
  return grupos.map((g, i) => {
    const ate = grupos[i + 1] ? grupos[i + 1].de - 1 : limite;
    return { ...g, ate, nome: faixaDeVidas(g.de, ate) };
  });
}

// Nome do grupo de vidas usado no preço, como "5 a 29 vidas". Vazio quando o plano tem uma tabela só.
function nomeDoGrupoDeVidas(p, total) {
  return gruposDeVidas(p).filter((g) => total >= g.de).pop()?.nome ?? "";
}

// "a faixa de 0 a 18 anos", "as faixas de 0 a 18 e 19 a 23 anos".
export function textoDasFaixas(indices) {
  const nomes = indices.map((i) => FAIXAS[i]);
  if (nomes.length === 1) return `a faixa de ${nomes[0]}${/mais/.test(nomes[0]) ? "" : " anos"}`;
  return `as faixas de ${nomes.slice(0, -1).join(", ")} e ${nomes.at(-1)}${/mais/.test(nomes.at(-1)) ? "" : " anos"}`;
}

export function planPrices(p, vidas, over = {}) {
  if (hasFaixas(p) && totalVidas(vidas) > 0) {
    const total = totalVidas(vidas);
    // Abaixo do mínimo de vidas o plano não tem preço.
    if (p.vidasMinimas && total < p.vidasMinimas) return { porFaixa: true, linhas: [], enf: null, apto: null, minimo: p.vidasMinimas, tabelaVidas: "" };
    // Plano que não cota só menores de 18 anos (ex.: PLAMEDH PF): precisa de alguém de 19 anos ou mais.
    if (p.exigeAdulto && !vidas.slice(1).some((n) => n > 0)) return { porFaixa: true, linhas: [], enf: null, apto: null, semAdulto: true, tabelaVidas: "" };
    // Acima do limite da última tabela também não: o preço é negociado direto com a operadora.
    const maximo = gruposDeVidas(p).at(-1)?.ate;
    if (maximo && total > maximo) return { porFaixa: true, linhas: [], enf: null, apto: null, maximo, tabelaVidas: "" };
    const porVidas = tabelaPorVidas(p, total);
    // Alguns planos têm preço menor para titular com 2 ou mais dependentes (3 vidas ou mais).
    const familia = !porVidas && total >= 3;
    const tabelaEnf = porVidas ? porVidas.faixasEnf : familia && p.faixasEnfFamilia ? p.faixasEnfFamilia : p.faixasEnf;
    const tabelaApto = porVidas ? porVidas.faixasApto : familia && p.faixasAptoFamilia ? p.faixasAptoFamilia : p.faixasApto;
    const linhas = [];
    let enf = 0, apto = 0, eOk = true, aOk = true;
    vidas.forEach((n, i) => {
      if (!n) return;
      const e = tabelaEnf?.[i] ?? null, a = tabelaApto?.[i] ?? null;
      if (e == null) eOk = false; else enf += e * n;
      if (a == null) aOk = false; else apto += a * n;
      linhas.push({ i, n, enf: e, apto: a, faixa: FAIXAS[i] });
    });
    // Plano com valor só para algumas faixas (ex.: PLAMEDH KIDS, só de 0 a 18 anos): com alguém de outra faixa,
    // o plano não tem preço e fica fora da cotação.
    const temValor = (i) => tabelaEnf?.[i] != null || tabelaApto?.[i] != null;
    const comValor = FAIXAS.map((_, i) => i).filter(temValor);
    if (comValor.length && vidas.some((n, i) => n && !temValor(i))) {
      return { porFaixa: true, linhas: [], enf: null, apto: null, soFaixas: textoDasFaixas(comValor), tabelaVidas: "" };
    }
    return { porFaixa: true, linhas: agruparLinhas(linhas, p.faixasModelo), enf: eOk ? r2(enf) : null, apto: aOk ? r2(apto) : null, tabelaVidas: nomeDoGrupoDeVidas(p, total) };
  }
  const o = over[p.id] || {};
  return { porFaixa: false, linhas: [], enf: o.enf !== undefined ? o.enf : p.enfermaria, apto: o.apto !== undefined ? o.apto : p.apartamento };
}
// Plano que não aceita estes beneficiários: grupo pequeno ou grande demais, ou faixa etária sem valor. A Nova Cotação e o
// Estudo de Troca bloqueiam o plano pela mesma regra. Recebe o que planPrices devolve.
export const limiteDoPreco = (v) => (v.minimo ? `Para grupos a partir de ${v.minimo} vidas` : v.maximo ? `Para grupos de até ${v.maximo} vidas` : v.soFaixas ? `Só para ${v.soFaixas}` : v.semAdulto ? "Não cota só menores de 18 anos" : "");

/* ---------- cartões de planos ---------- */
// Planos da mesma linha ("AMIL PRATA 30%", "AMIL PRATA 30% MEI", "AMIL PRATA PARCIAL"...) ficam num cartão só.
// O nome sem a coparticipação e sem o MEI é o da linha.
export const SUFIXOS = /\s+(\d+%|PARCIAL|MEI)(?=\s|$)/gi;
// Operadoras cujos planos (de nomes diferentes) ficam todos num cartão só, com o produto como opção.
const UMA_LINHA_POR_OPERADORA = [{ nome: "SULAMÉRICA", prefixo: /^SUL\s?AM[ÉE]RICA\s+/i }, { nome: "UNIMED BH", prefixo: /^UNIMED\s+BH\s+/i }, { nome: "UNIMED", prefixo: /^UNIMED\s+/i }];
export const operadoraEmLinha = (p) => UMA_LINHA_POR_OPERADORA.find((o) => o.prefixo.test(String(p.nome || "")));
export const linhaDoPlano = (p) => operadoraEmLinha(p)?.nome ?? String(p.nome || "").replace(SUFIXOS, "").trim();

/* ---------- colunas de carência ---------- */
// Tabelas com mais de uma coluna de prazos (ex.: PRC 10, 20 e 50): o corretor pode mandar só uma delas.
const linhasDaTabela = (t) => String(t ?? "").split("\n").map((l) => l.split("|").map((x) => x.trim())).filter((r) => r.some(Boolean));

export function colunasDeCarencia(tabela) {
  const linhas = linhasDaTabela(tabela);
  if (linhas.length < 2) return [];
  const n = Math.max(...linhas.map((r) => r.length));
  return n > 2 ? Array.from({ length: n - 1 }, (_, i) => linhas[0][i + 1] || `Coluna ${i + 1}`) : [];
}

// Coluna 1, 2, ... dos prazos; fora da tabela (ou 0) devolve a tabela inteira.
export function carenciaDaColuna(tabela, coluna) {
  const k = Number(coluna);
  if (!Number.isInteger(k) || k < 1 || k > colunasDeCarencia(tabela).length) return tabela;
  return linhasDaTabela(tabela).map((r) => `${r[0]} | ${r[k] ?? ""}`).join("\n");
}

/* ---------- carências ---------- */
// Toda tabela de carências traz terapias e preexistência; as linhas que já existem não mudam.
export function completarCarencias(tabela) {
  const linhas = lines(tabela);
  if (linhas.length < 2) return String(tabela ?? "").trim();
  const colunas = linhas[0].split("|").length - 1;
  const novaLinha = (nome, prazo) => [nome, ...Array(colunas).fill(prazo)].join(" | ");
  const nomes = linhas.slice(1).map((l) => l.split("|")[0].normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase());
  const temPreexistencia = nomes.some((n) => /preexist|cobertura parcial|\bcpt\b/.test(n) && !/nao relacionad/.test(n));
  const temTerapias = nomes.some((n) => /\bterapias?\b|fisioterapia/.test(n) && !/exceto/.test(n));
  if (!temTerapias) {
    // Fica antes da preexistência, que costuma ser a última linha da tabela.
    const posicao = temPreexistencia ? linhas.length - 1 : linhas.length;
    linhas.splice(posicao, 0, novaLinha("Terapias", "180 dias"));
  }
  if (!temPreexistencia) linhas.push(novaLinha("Doenças e lesões preexistentes", "24 meses"));
  return linhas.join("\n");
}

/* ---------- área de comercialização ---------- */
const semAcento = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

export const ESTADOS = {
  AC: "Acre", AL: "Alagoas", AM: "Amazonas", AP: "Amapá", BA: "Bahia", CE: "Ceará", DF: "Distrito Federal", ES: "Espírito Santo", GO: "Goiás",
  MA: "Maranhão", MG: "Minas Gerais", MS: "Mato Grosso do Sul", MT: "Mato Grosso", PA: "Pará", PB: "Paraíba", PE: "Pernambuco", PI: "Piauí", PR: "Paraná",
  RJ: "Rio de Janeiro", RN: "Rio Grande do Norte", RO: "Rondônia", RR: "Roraima", RS: "Rio Grande do Sul", SC: "Santa Catarina", SE: "Sergipe", SP: "São Paulo", TO: "Tocantins",
};

// A cotação confere a área de todos os planos a cada clique: a leitura de cada texto é guardada (e congelada,
// para ninguém alterar o resultado compartilhado), com as cidades já normalizadas para comparar.
const areasLidas = new Map();
function areaLida(texto) {
  const chave = String(texto ?? "");
  let r = areasLidas.get(chave);
  if (!r) {
    const { estados, invalidas } = lerAreaSemCache(chave);
    r = {
      area: Object.freeze({ estados: Object.freeze(estados.map((e) => Object.freeze({ uf: e.uf, cidades: Object.freeze(e.cidades) }))), invalidas: Object.freeze(invalidas) }),
      normalizadas: new Map(estados.map((e) => [e.uf, new Set(e.cidades.map(semAcento))])),
    };
    if (areasLidas.size > 500) areasLidas.clear();
    areasLidas.set(chave, r);
  }
  return r;
}
export const lerArea = (texto) => areaLida(texto).area;

// "MG: Uberlândia, Araguari", com um estado por linha. Devolve também as linhas que não seguem o formato.
function lerAreaSemCache(texto) {
  const estados = [], invalidas = [];
  for (const linha of lines(texto)) {
    const m = linha.match(/^([A-Za-z]{2})\s*:\s*(.*)$/);
    const uf = m?.[1].toUpperCase();
    if (!m || !ESTADOS[uf]) { invalidas.push(linha); continue; }
    const cidades = m[2].split(",").map((c) => c.trim().replace(/\.$/, "")).filter(Boolean);
    if (!cidades.length) { invalidas.push(linha); continue; }
    const existente = estados.find((e) => e.uf === uf);
    if (existente) existente.cidades.push(...cidades);
    else estados.push({ uf, cidades });
  }
  return { estados, invalidas };
}

// Plano sem área cadastrada continua aparecendo: não dá para afirmar que ele não é vendido na cidade.
export function vendidoEm(plano, uf, cidade) {
  if (!uf) return true;
  const { area, normalizadas } = areaLida(plano.areaComercializacao);
  if (!area.estados.length) return true;
  const cidades = normalizadas.get(uf);
  if (!cidades) return false;
  return !cidade || cidades.has(semAcento(cidade));
}

// Entidades do plano por adesão, uma por linha: "UNIPRO – Profissionais liberais". A sigla identifica a entidade
// entre os planos; sem traço, a linha inteira é a sigla.
export function entidadesDoPlano(plano) {
  return lines(plano.entidades).map((l) => {
    const [sigla, ...resto] = l.split(/\s+[–-]\s+/);
    return { sigla: sigla.trim(), publico: resto.join(" – ").trim() };
  }).filter((e) => e.sigla);
}

// A entidade por extenso: a sigla e, ao lado, de quem ela é.
export const nomeDaEntidade = (e) => (e.publico ? `${e.sigla} – ${e.publico}` : e.sigla);

// Administradora do plano de pessoa física e a entidade escolhida para ele na cotação (over[id].entidade).
// Com uma entidade só, ela já vem escolhida.
export function adesaoDoPlano(plano, over = {}) {
  const administradora = plano.categoria === "PF" ? String(plano.administradora ?? "").trim() : "";
  const entidades = plano.categoria === "PF" ? entidadesDoPlano(plano) : [];
  const escolhida = over?.[plano.id]?.entidade;
  const sigla = escolhida ?? (entidades.length === 1 ? entidades[0].sigla : "");
  const entidade = entidades.find((e) => semAcento(e.sigla) === semAcento(sigla)) ?? null;
  return { administradora, entidades, entidade };
}

// O mesmo plano de pessoa física pode ter vários cadastros com o mesmo nome: um por administradora ou por entidade.
export const chaveAdesao = (p) => `${p.categoria}|${semAcento(p.nome)}`;

// Junta esses cadastros num grupo só, na ordem da lista. Cidade diferente é outro grupo; plano CNPJ fica sozinho.
export function gruposDeAdesao(planos) {
  const grupos = new Map();
  for (const p of planos) {
    const chave = p.categoria === "PF" ? `${chaveAdesao(p)}|${semAcento(p.cidade)}` : `id|${p.id}`;
    if (!grupos.has(chave)) grupos.set(chave, []);
    grupos.get(chave).push(p);
  }
  return [...grupos.values()];
}

// A rede que vale na cidade. "Hospital – Araxá" é de Araxá; a linha sem cidade é da cidade do plano.
// O traço só indica cidade quando ela está na área: "LABAC – Laboratório" é parte do nome.
export function redeDaCidade(plano, cidade) {
  const linhas = lines(plano.rede);
  const naArea = new Set(lerArea(plano.areaComercializacao).estados.flatMap((e) => e.cidades).map(semAcento));
  const cidadeDoPlano = semAcento(plano.cidade);
  // Sem cidade escolhida vale a cidade do plano: a rede completa pode ter centenas de prestadores.
  const alvo = semAcento(cidade) || (naArea.has(cidadeDoPlano) ? cidadeDoPlano : "");
  if (!alvo) return linhas;
  const rede = [];
  for (const linha of linhas) {
    const m = linha.match(/^(.*\S)\s+[–-]\s+(\S.*)$/);
    if (m && naArea.has(semAcento(m[2]))) {
      if (semAcento(m[2]) === alvo) rede.push(m[1]);
    } else if (!naArea.has(cidadeDoPlano) || cidadeDoPlano === alvo) {
      // Plano sem área ou com região no lugar da cidade ("Triângulo Mineiro"): não dá para separar.
      rede.push(linha);
    }
  }
  return rede;
}

// Quantos prestadores cada cidade recebe, para conferir a rede antes de salvar.
export function resumoDaRede(plano) {
  const naArea = new Map(lerArea(plano.areaComercializacao).estados.flatMap((e) => e.cidades).map((c) => [semAcento(c), c]));
  const porCidade = new Map();
  let semCidade = 0;
  for (const linha of lines(plano.rede)) {
    const m = linha.match(/^(.*\S)\s+[–-]\s+(\S.*)$/);
    const cidade = m && naArea.get(semAcento(m[2]));
    if (cidade) porCidade.set(cidade, (porCidade.get(cidade) || 0) + 1);
    else semCidade++;
  }
  return {
    cidades: [...porCidade.entries()].map(([cidade, total]) => ({ cidade, total })).sort((a, b) => a.cidade.localeCompare(b.cidade, "pt-BR")),
    semCidade,
    // A linha sem cidade da área fica na cidade do plano; sem ela na área, aparece em todas.
    destinoSemCidade: naArea.get(semAcento(plano.cidade)) || "",
  };
}

// Estados e cidades que têm algum plano, em ordem alfabética.
// Recalculada só quando a lista de planos muda (a cotação pede a cada clique).
let locaisGuardados = { chave: null, valor: null };
export function locaisDosPlanos(planos) {
  const chave = planos.map((p) => `${p.id}|${p.atualizadoEm ?? p.areaComercializacao}`).join("\n");
  if (locaisGuardados.chave !== chave) locaisGuardados = { chave, valor: calcularLocais(planos) };
  return locaisGuardados.valor;
}

function calcularLocais(planos) {
  const porUf = new Map();
  for (const p of planos) {
    for (const { uf, cidades } of lerArea(p.areaComercializacao).estados) {
      if (!porUf.has(uf)) porUf.set(uf, new Map());
      for (const c of cidades) if (!porUf.get(uf).has(semAcento(c))) porUf.get(uf).set(semAcento(c), c);
    }
  }
  return [...porUf.entries()]
    .map(([uf, cidades]) => ({ uf, nome: ESTADOS[uf], cidades: [...cidades.values()].sort((a, b) => a.localeCompare(b, "pt-BR")) }))
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

export function normFone(s) {
  // O zero de antes do DDD ("034 99999-0000") não faz parte do número, e só sai se sobrar um telefone inteiro: o que foi gravado
  // errado no passado continua igual, para a tela achar o cadastro. O do 0800 e o do 0300 ficam.
  const semZero = (n) => { const resto = n.replace(/^0+/, ""); return /^0[38]00/.test(n) || resto.length < 10 ? n : resto; };
  const d = semZero((typeof s === "string" || typeof s === "number" ? String(s) : "").replace(/\D/g, ""));
  return d.length > 11 && d.startsWith("55") ? semZero(d.slice(2)) : d;
}

// Um cliente é o mesmo com ou sem o nono dígito: vale o DDD e os oito últimos dígitos.
export const chaveDoFone = (fone) => (fone.length >= 10 ? fone.slice(0, 2) + fone.slice(-8) : fone);
export const mesmoFone = (a, b) => a.length >= 10 && b.length >= 10 && chaveDoFone(a) === chaveDoFone(b);

const DDDS = new Set("11 12 13 14 15 16 17 18 19 21 22 24 27 28 31 32 33 34 35 37 38 41 42 43 44 45 46 47 48 49 51 53 54 55 61 62 63 64 65 66 67 68 69 71 73 74 75 77 79 81 82 83 84 85 86 87 88 89 91 92 93 94 95 96 97 98 99".split(" "));
// O que há de errado num telefone já sem máscara (ver normFone); "" = pode existir. Celular tem 11 dígitos e começa com 9;
// com 10, é fixo ou celular sem o nono dígito.
export function problemaNoFone(fone) {
  if (fone.length < 10 || fone.length > 11) return "Informe o telefone com DDD, como (34) 99999-0000.";
  if (!DDDS.has(fone.slice(0, 2))) return `O DDD ${fone.slice(0, 2)} não existe. Confira o telefone.`;
  if (fone.length === 11 ? fone[2] !== "9" : !/[2-9]/.test(fone[2])) return "Este telefone não existe. Confira o número digitado.";
  return /^(\d)\1+$/.test(fone) ? "Este telefone não existe. Confira o número digitado." : "";
}

export const fmtFone = (d) =>
  d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : d.length === 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}` : d;

// "Colar da planilha": os dois últimos valores de cada linha são Enfermaria e Apartamento.
export function colarPlanilha(texto) {
  return String(texto)
    .split(/\r?\n/)
    .map((l) => l.match(/\d{1,3}(?:\.\d{3})*,\d{2}/g))
    .filter(Boolean)
    .slice(0, 10)
    .map((m) => (m.length >= 2 ? { enf: m[m.length - 2], apto: m[m.length - 1] } : { enf: m[0], apto: "" }));
}
