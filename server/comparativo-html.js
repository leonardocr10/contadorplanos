// Página do comparativo: vários planos lado a lado, para virar imagem e PDF.
// Cada operadora escreve as tabelas do seu jeito, por isso as linhas são localizadas pelo assunto.
import { FONTE, esc, logoDoPlano, moeda, paletaProposta, paraProposta } from "./proposta-html.js";

export const MAX_PLANOS_COMPARATIVO = 6;
const VAZIO = "—";

const normalizar = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// A primeira linha que tem o assunto e não tem as palavras de exceção.
const achar = (linhas, nomeDe, tem, exceto) => linhas.find((l) => {
  const nome = normalizar(nomeDe(l));
  return tem.test(nome) && !(exceto && exceto.test(nome));
});

const COPARTICIPACAO = [
  { titulo: "Consulta", tem: /consulta/, exceto: /pronto|\bps\b|hospita|familia/ },
  { titulo: "Pronto-socorro", tem: /pronto|consultas? ps|\(ps\)|consultas? em hospita/ },
  { titulo: "Terapias", tem: /^terapias?\b|fisioterapia/ },
  // "Internações, exceto psiquiátricas" é a linha geral; só a internação psiquiátrica fica de fora.
  { titulo: "Internação em enfermaria", tem: /interna/, exceto: /apart|(?<!exceto )psiqui/, preferir: /enferm/ },
  { titulo: "Internação em apartamento", tem: /interna/, exceto: /enferm|(?<!exceto )psiqui/, preferir: /apart/ },
];

const CARENCIAS = [
  { titulo: "Urgência e emergência", tem: /urgencia|pronto.?socorro/ },
  { titulo: "Consulta", tem: /consulta/, exceto: /pronto/ },
  { titulo: "Exames básicos", tem: /exames.*basicos|exames laboratoriais|exames? simples/ },
  { titulo: "Terapias", tem: /\bterapias?\b|fisioterapia/, exceto: /exceto|quimio/ },
  { titulo: "Internação", tem: /interna|ambiente hospitalar/, exceto: /obstetr|psiqui/ },
  { titulo: "Parto", tem: /parto|obstetr/ },
  { titulo: "Preexistência", tem: /preexist|^cpt\b|cobertura parcial/, exceto: /nao relacionad/ },
];

function textoCoparticipacao(l) {
  if (!l) return VAZIO;
  if (l.tipo === "isento") return "Isento";
  if (l.tipo === "fixo") return moeda(l.valor);
  if (l.tipo === "pct") return l.teto != null ? `${l.pct}%, até ${moeda(l.teto)}` : `${l.pct}%`;
  return l.texto || VAZIO;
}

function linhaDeCoparticipacao(regra, P) {
  const nomeDe = (l) => l.nome;
  const exata = regra.preferir && achar(P.coparticipacao, nomeDe, regra.preferir, /psiqui/);
  return textoCoparticipacao(exata || achar(P.coparticipacao, nomeDe, regra.tem, regra.exceto));
}

function linhaDeCarencia(regra, P) {
  const achada = achar(P.carencias, (c) => c.nome, regra.tem, regra.exceto);
  return achada?.prazos[0]?.texto || VAZIO;
}

// O mesmo hospital aparece com nomes diferentes nas tabelas das operadoras.
const APELIDOS = { "uberlandia medical center": "umc", "orthomed center": "orthomed", "clinicas do triangulo": "triangulo", "e maternidade madrecor": "madrecor",
  "e maternidade santa clara": "santa clara", "casa de saude santa marta": "santa marta", "uberlandia medical center - umc": "umc" };
const semCidade = (nome) => nome.replace(/\s+[–-]\s+(Uberlândia|Uberaba|Patos de Minas|Ituiutaba|Araguari|Tupaciguara|Araxá)$/i, "").trim();
function chaveDaRede(nome) {
  const limpo = normalizar(semCidade(nome)).replace(/\bhospital\b/g, "").replace(/\s+/g, " ").trim().replace(/^(de|do|da) /, "");
  return APELIDOS[limpo] ?? limpo;
}

// O comparativo mostra só hospitais: laboratórios, clínicas e centros de imagem ficam na proposta de cada plano.
const HOSPITAL = /\bhosp(ital)?\b|\bhospitalar\b|santa casa|\bsta\.? casa|casa (de )?caridade|casa de sa[uú]de|maternidade|\bmat\.|interna[cç][aã]o|irmandade|\bfund(a[cç][aã]o|\.)|medical center|madrecor|prontocor|biocor|lifecenter/i;
export const ehHospital = (nome) => HOSPITAL.test(nome) && !/^(lab|laborat)/i.test(nome);

export function montarRede(propostas) {
  const itens = new Map();
  propostas.forEach((P, i) => {
    for (const nome of P.rede.hospitais.filter(ehHospital)) {
      const chave = chaveDaRede(nome);
      if (!itens.has(chave)) itens.set(chave, { nome: semCidade(nome), planos: new Set() });
      const item = itens.get(chave);
      // Entre os nomes do mesmo lugar, fica o que diz que é um hospital.
      if (/^hospital\b/i.test(nome) && !/^hospital\b/i.test(item.nome)) item.nome = semCidade(nome);
      item.planos.add(i);
    }
  });
  return [...itens.values()].sort((a, b) => b.planos.size - a.planos.size);
}

// Destaca o menor valor, a não ser que todos sejam iguais ou que só um plano tenha valor.
function menoresValores(valores) {
  const existentes = valores.filter((v) => v != null);
  if (existentes.length < 2) return [];
  const menor = Math.min(...existentes);
  return existentes.every((v) => v === menor) ? [] : valores.map((v, i) => (v === menor ? i : -1)).filter((i) => i >= 0);
}

const valorDe = (P, rotulo) => P.precos.find((p) => p.label === rotulo)?.valor ?? null;

// Linha de tabela: o rótulo em <th> e um <td> por plano. data-quebra marca onde o PDF pode mudar de página.
const linhaTexto = (titulo, celulas, classe = "") =>
  `<tr${classe ? ` class="${classe}"` : ""} data-quebra><th scope="row">${esc(titulo)}</th>${celulas.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`;

// Cada assunto é uma tabela própria, com o cabeçalho escuro trazendo o nome dos planos.
// A primeira linha não é ponto de corte: o título e o cabeçalho nunca ficam sozinhos no fim da folha.
function tabela(titulo, primeira, nomes, linhas) {
  if (!linhas) return "";
  return `<section class="bloco" data-quebra="bloco">
    <h2>${esc(titulo)}</h2>
    <table>
      <colgroup><col class="rotulos">${nomes.map(() => "<col>").join("")}</colgroup>
      <thead><tr><th scope="col">${esc(primeira)}</th>${nomes.map((n) => `<th scope="col">${esc(n)}</th>`).join("")}</tr></thead>
      <tbody>${linhas.replace(" data-quebra", "")}</tbody>
    </table>
  </section>`;
}

// Algumas tabelas agrupam idades ("19 a 58"); a faixa etária do topo vem do plano mais detalhado.
function idadesDaFaixa(faixa) {
  const [de, ate] = String(faixa).match(/\d+/g).map(Number);
  return { de, ate: ate ?? Infinity };
}

function propostaMaisDetalhada(propostas) {
  const amplitude = (P) => P.faixas.linhas.reduce((soma, l) => { const { de, ate } = idadesDaFaixa(l.faixa); return soma + Math.min(ate, 120) - de; }, 0);
  return [...propostas].sort((a, b) => b.faixas.linhas.length - a.faixas.linhas.length || amplitude(a) - amplitude(b))[0];
}

const SIM = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
const NAO = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';
// Na tabela da rede o hospital aparece com o nome completo, como "Hospital Madrecor". O nome curto ("Madrecor",
// "UMC") ganha o "Hospital" na frente; o que já diz o que é (Santa Casa, Maternidade...) fica como está.
const JA_DIZ_O_QUE_E = /\bhosp(ital)?\b|hospitalar|santa casa|\bsta\.? casa|casa (de )?caridade|casa de sa[uú]de|maternidade|\bmat\.|irmandade|\bfund(a[cç][aã]o|\.)|instituto|cl[ií]nica|pronto/i;
const comHospital = (nome) => (JA_DIZ_O_QUE_E.test(nome) ? nome : `Hospital ${nome}`);

function linhasRede(propostas, rede) {
  return rede.map((item) => `<tr data-quebra><th scope="row">${esc(comHospital(item.nome))}</th>${propostas.map((P, i) => `<td>${
    !P.rede.hospitais.length ? "Não informada" : item.planos.has(i) ? `<span class="sim">${SIM}Atende</span>` : `<span class="nao">${NAO}Não atende</span>`
  }</td>`).join("")}</tr>`).join("");
}

// Card de cada plano: o total mensal de cada acomodação e a fidelidade.
// O menor valor de cada acomodação fica em verde, e o plano que tem algum deles ganha o selo.
function cards(snapshots, propostas, misturados) {
  const enf = propostas.map((P) => valorDe(P, "Enfermaria")), apto = propostas.map((P) => valorDe(P, "Apartamento"));
  const menorEnf = menoresValores(enf), menorApto = menoresValores(apto);
  const temEnf = enf.some((v) => v != null), temApto = apto.some((v) => v != null);
  const valor = (rotulo, v, menor, iof) => `<div class="valor"><span class="rot">${rotulo}</span><span class="preco${menor ? " menor" : ""}"><b>${v != null ? moeda(v) : VAZIO}</b>${v != null ? "<small>/mês</small>" : ""}</span>${iof ? `<span class="iof">Total com IOF: ${moeda(iof.total)}</span>` : ""}</div>`;
  return propostas.map((P, i) => {
    const plano = snapshots[i].plano;
    const melhor = menorEnf.includes(i) || menorApto.includes(i);
    const tipo = misturados ? `<span class="tipo">${plano.categoria === "CNPJ" ? "CNPJ" : "Pessoa física"}</span>` : "";
    const extras = P.fidelidade ? [`Fidelidade: ${P.fidelidade} meses`] : [];
    const valores = !temEnf && !temApto
      ? `<div class="valor"><span class="rot">Valor mensal</span><span class="preco"><b>Sob consulta</b></span></div>`
      : (temEnf ? valor("Enfermaria", enf[i], menorEnf.includes(i), P.iof?.enf) : "") + (temApto ? valor("Apartamento", apto[i], menorApto.includes(i), P.iof?.apto) : "");
    return `<article class="card${melhor ? " melhor" : ""}" style="--cor:${paletaProposta(plano).navy}">
      <div class="card-logo">${logoDoPlano(P.plano)}${melhor ? '<span class="selo">Menor valor</span>' : ""}</div>
      <span class="nome">${esc(P.plano)}</span>${tipo}
      <div class="valores">${valores}</div>
      ${extras.length ? `<div class="extras">${extras.map((e) => `<span>${esc(e)}</span>`).join("")}</div>` : ""}
    </article>`;
  }).join("");
}

const CSS = `${FONTE}
*{box-sizing:border-box}
:root{--ink:#111827;--muted:#5b6472;--escuro:#0f1b2d;--line:#e6e9ef;--fundo:#eef1f5;--verde:#0a7a42;--verde-claro:#dcf5e6;--verde-borda:#22c55e}
body{margin:0;background:var(--fundo);color:var(--ink);font-family:Manrope,system-ui,sans-serif}
.page{position:relative;min-height:100vh;display:flex;flex-direction:column;gap:20px;padding:0 40px 28px}
.page::before{content:"";position:absolute;inset:0 0 auto;height:206px;background:var(--escuro)}
.page>*{position:relative}
header{display:flex;justify-content:space-between;align-items:flex-start;gap:24px;padding-top:30px;color:#fff}
.data{display:inline-block;padding:4px 12px;border-radius:999px;background:rgba(255,255,255,.13);font-size:12.5px;font-weight:700}
h1{margin:8px 0 0;font-size:34px;font-weight:800;letter-spacing:-.025em;line-height:1.1}
.dados{margin-top:8px;font-size:15px;color:#c3cad6}
.consultor{text-align:right;font-size:14px;line-height:1.5;color:#c3cad6}
.consultor b{display:block;font-size:16px;font-weight:800;color:#fff}
.cards{display:grid;grid-template-columns:repeat(var(--n),minmax(0,1fr));gap:16px}
.card{display:flex;flex-direction:column;gap:6px;min-width:0;padding:16px 18px;background:#fff;border:2px solid #fff;border-radius:18px;box-shadow:0 12px 30px -14px rgba(15,27,45,.35)}
.card.melhor{border-color:var(--verde-borda)}
.card-logo{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:36px;margin-bottom:4px}
.logo-plano{display:block;height:36px;width:auto;max-width:140px;object-fit:contain}
.selo{flex:none;padding:3px 10px;border-radius:999px;background:var(--verde-claro);color:var(--verde);font-size:11.5px;font-weight:800;white-space:nowrap}
.nome{font-size:17px;font-weight:800;line-height:1.25;color:var(--cor)}
.tipo{align-self:flex-start;padding:2px 10px;border-radius:999px;font-size:11.5px;font-weight:800;color:#fff;background:var(--cor)}
.valores{display:flex;flex-direction:column;gap:8px;margin-top:4px}
.valor{display:flex;flex-direction:column;gap:1px}
.rot{font-size:11px;font-weight:700;letter-spacing:.07em;text-transform:uppercase;color:var(--muted)}
.preco b{font-size:23px;font-weight:800;letter-spacing:-.02em;white-space:nowrap;font-variant-numeric:tabular-nums}
.preco small{margin-left:2px;font-size:13px;font-weight:600;color:var(--muted)}
.preco.menor b{color:var(--verde)}
.iof{font-size:12px;font-weight:600;color:var(--muted)}
.extras{display:flex;flex-direction:column;gap:2px;margin-top:auto;padding-top:12px;border-top:1px solid var(--line);font-size:12.5px;color:var(--muted)}
.valores+.extras{margin-top:12px}
.bloco{display:flex;flex-direction:column;gap:8px}
h2{margin:0;font-size:19px;font-weight:800;letter-spacing:-.01em}
table{width:100%;border-collapse:separate;border-spacing:0;table-layout:fixed;font-size:14px;font-variant-numeric:tabular-nums;background:#fff;border-radius:14px;overflow:hidden;box-shadow:0 1px 2px rgba(15,27,45,.06)}
col.rotulos{width:28%}
thead th{padding:10px 10px;background:var(--escuro);color:#fff;font-size:13px;font-weight:700;text-align:center;line-height:1.3}
thead th:first-child{padding-left:16px;text-align:left}
tbody th{padding:8px 16px;font-weight:700;text-align:left;line-height:1.35;border-top:1px solid var(--line)}
tbody td{padding:8px 10px;text-align:center;line-height:1.35;border-top:1px solid var(--line);overflow-wrap:break-word}
tbody tr:first-child>*{border-top:0}
tr.situacao>*{color:var(--muted);font-weight:600}
.sim,.nao{display:inline-flex;align-items:center;gap:5px;font-weight:700;white-space:nowrap}
.sim{color:var(--verde)}.nao{color:#c0262d}
.muitos .sim,.muitos .nao{gap:3px;font-size:11.5px}
footer{text-align:center;font-size:12.5px;line-height:1.5;color:var(--muted)}
/* Com 5 ou 6 planos, cada coluna precisa caber em menos espaço. */
.muitos{padding-left:28px;padding-right:28px}
.muitos .cards{gap:10px}
.muitos .card{padding:14px 12px;border-radius:14px}
.muitos .card-logo{flex-direction:column;align-items:flex-start;min-height:0}
.muitos .logo-plano{height:28px;max-width:110px}
.muitos .nome{font-size:14px}
.muitos .preco b{font-size:18px}
.muitos .preco small{font-size:11px}
.muitos .extras{font-size:11px}
.muitos table{font-size:12.5px}
.muitos col.rotulos{width:19%}
.muitos thead th{padding:9px 4px;font-size:11.5px}
.muitos tbody th{padding:7px 10px}
.muitos tbody td{padding:7px 4px}
`;

export function renderizarComparativo(snapshots) {
  const propostas = snapshots.map(paraProposta);
  const n = propostas.length, base = propostas[0];
  const resumo = [base.cliente, base.vidas ? `${base.vidas} ${base.vidas === 1 ? "vida" : "vidas"}` : "", propostaMaisDetalhada(propostas).faixaEtaria].filter(Boolean).join(" · ");
  // Só quando há os dois tipos na comparação: aí o tipo é o que separa as colunas.
  const misturados = new Set(snapshots.map((s) => s.plano.categoria)).size > 1;
  const nomes = propostas.map((P) => P.plano);

  const temCoparticipacao = propostas.some((P) => P.coparticipacao.length);
  const temCarencias = propostas.some((P) => P.carencias.length);
  // Tabela de uma coluna só traz o título "Período", que não é uma situação do plano anterior.
  const situacoes = propostas.map((P) => (!P.situacoes[0] || /^per[ií]odo$/i.test(P.situacoes[0]) ? "Padrão" : P.situacoes[0]));
  const rede = montarRede(propostas);

  const blocos = [
    temCoparticipacao ? tabela("Coparticipação", "Serviço", nomes, COPARTICIPACAO.map((r) => linhaTexto(r.titulo, propostas.map((P) => (P.coparticipacao.length ? linhaDeCoparticipacao(r, P) : "Ver proposta")))).join("")) : "",
    temCarencias ? tabela("Carências", "Cobertura", nomes, linhaTexto("Situação considerada", situacoes, "situacao")
      + CARENCIAS.map((r) => linhaTexto(r.titulo, propostas.map((P) => (P.carencias.length ? linhaDeCarencia(r, P) : "Ver proposta")))).join("")) : "",
    rede.length ? tabela(base.rede.titulo.replace("Rede Credenciada", "Rede credenciada"), "Hospital", nomes, linhasRede(propostas, rede)) : "",
  ].join("");

  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Comparativo de planos</title>
<style>${CSS}</style>
</head>
<body>
<div class="page${n >= 5 ? " muitos" : ""}" style="--n:${n}">
  <header>
    <div>
      <span class="data">Cotação · ${esc(base.cotacao)}</span>
      <h1>Comparativo de planos</h1>
      ${resumo ? `<div class="dados">${esc(resumo)}</div>` : ""}
    </div>
    <div class="consultor"><b>${esc(base.consultor.nome)}</b>${esc(base.consultor.corretora)}<br>${esc(base.consultor.telefone)}</div>
  </header>
  <div class="cards" data-quebra>${cards(snapshots, propostas, misturados)}</div>
  ${blocos}
  <footer data-quebra="bloco">${esc(["Valores sujeitos a alteração pela operadora", base.consultor.nome, base.consultor.corretora].filter(Boolean).join(" · "))}</footer>
</div>
</body>
</html>`;
}
