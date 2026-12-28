// Página HTML da proposta, aberta pelo cliente: layout com painel lateral, sem rolagem no computador.
import { brl, carenciaDaColuna, FAIXAS, comIof, lines, normFone, parseBRL, percentual, planPrices, r2, redeDaCidade, totalVidas } from "../public/js/calculo.js";
import { linkConversaDireta, subtituloParaCliente } from "../public/js/mensagem.js";
import { hex2rgb, lumRGB, mixRGB, toHex } from "../public/js/cores.js";

export const FONTE = '@font-face{font-family:Manrope;font-weight:200 800;font-display:swap;src:url(/fonts/manrope-latin-wght-normal.woff2) format("woff2")}';
import { esc } from "../public/js/html.js";
export { esc };
const temTabela = (t) => String(t || "").includes("|");
export const moeda = (v) => `R$ ${brl(v)}`;

export function montarSnapshot(p, { vidas, over, cliente, opts, municipio = "" }, corretor, agora = new Date()) {
  const v = planPrices(p, vidas, over);
  // O corretor pode ter escolhido uma só coluna da tabela de carências.
  const carenciaTabela = carenciaDaColuna(p.carenciaTabela, over?.[p.id]?.carencia);
  return {
    cliente,
    corretor: { nome: corretor.nome, fone: corretor.fone, empresa: corretor.empresa, usuarioId: corretor.usuarioId },
    data: agora.toLocaleDateString("pt-BR"),
    vidas: totalVidas(vidas),
    precos: {
      porFaixa: v.porFaixa, enf: v.enf ?? null, apto: v.apto ?? null, tabelaVidas: v.tabelaVidas || "",
      // Plano sem tabela por idade: o preço do cadastro neste dia, para saber se ele mudou (o da proposta pode ser digitado).
      ...(v.porFaixa ? {} : { cadastro: { enf: p.enfermaria ?? null, apto: p.apartamento ?? null } }),
      linhas: v.linhas.map((l) => ({
        faixa: l.faixa, n: l.n,
        enf: l.enf != null ? r2(l.enf * l.n) : null,
        apto: l.apto != null ? r2(l.apto * l.n) : null,
      })),
    },
    plano: {
      id: p.id, nome: p.nome, subtitulo: p.subtitulo, categoria: p.categoria, cidade: p.cidade, taxa: p.taxa, odonto: p.odonto, fidelidade: p.fidelidade, fidelidadeMeses: p.fidelidadeMeses ?? null, iof: p.iof ?? null,
      corPrimaria: p.corPrimaria, corEscura: p.corEscura,
      beneficios: p.mostrarExtras ? lines(p.extras) : [],
      observacao: p.mostrarObservacao ? p.descricao : "",
      copartTexto: opts.copart ? p.copartTexto : "",
      copartTabela: temTabela(p.copartTabela) ? p.copartTabela : "", copartNota: p.copartNota,
      carenciaTabela: temTabela(carenciaTabela) ? carenciaTabela : "", carenciaNota: p.carenciaNota,
      imgCopart: temTabela(p.copartTabela) ? "" : p.imgCopart,
      imgCarencia: temTabela(p.carenciaTabela) ? "" : p.imgCarencia,
      rede: opts.rede ? redeDaCidade(p, municipio) : [],
      redeCidade: municipio,
    },
    legendaAcomodacao: !!opts.acom,
  };
}

// Acomodações que o cliente pode aceitar: só as que têm valor nesta proposta.
export function opcoesDeAceite(s) {
  const o = [];
  if (s.precos.enf != null) o.push({ nome: "Enfermaria", valor: s.precos.enf });
  if (s.precos.apto != null) o.push({ nome: "Apartamento", valor: s.precos.apto });
  return o;
}

// A proposta ainda vale com os planos de hoje? "" = vale; "plano" = o plano foi excluído; "preco" = os valores mudaram.
// O cliente continua vendo a proposta, mas não aceita um preço que não existe mais. planos: ver planosDaProposta.
export function motivoDesatualizada(s, planos) {
  if (!planos.length) return "plano";
  const igual = (a, b) => (a == null || b == null ? (a ?? null) === (b ?? null) : Math.round(a * 100) === Math.round(b * 100));
  const mesmoPreco = (p) => {
    if (!s.precos.porFaixa) {
      const antes = s.precos.cadastro;
      return !antes || (igual(antes.enf, p.enfermaria) && igual(antes.apto, p.apartamento));
    }
    // As vidas voltam das linhas da proposta. Nos planos de 3 faixas, a linha "19 a 58" vai para a primeira idade dela.
    const vidas = Array(FAIXAS.length).fill(0);
    for (const l of s.precos.linhas) vidas[FAIXAS.findIndex((f) => parseInt(f, 10) === parseInt(l.faixa, 10))] += l.n;
    const hoje = planPrices(p, vidas);
    return opcoesDeAceite(s).every((o) => igual(o.valor, o.nome === "Enfermaria" ? hoje.enf : hoje.apto));
  };
  return planos.some(mesmoPreco) ? "" : "preco";
}

/* ---------- adaptador: dados da proposta para o formato do layout ---------- */
const celulas = (txt) => String(txt || "").split("\n").map((l) => l.split("|").map((x) => x.trim())).filter((r) => r.some(Boolean));
const semParenteses = (s) => s.trim().replace(/^\((.*)\)$/, "$1");

// Texto que o layout não sabe separar em % e teto aparece como está na tabela da operadora.
export function linhaCoparticipacao(colunas) {
  const [nome, ...valores] = colunas;
  const original = valores.filter(Boolean).join(" · ");
  if (valores.length === 2) {
    const pct = valores[0].match(/^(\d+(?:[.,]\d+)?)\s*%$/);
    const limite = /^[\d.]+,\d{2}$/.test(valores[1].replace(/^R\$\s*/, "")) ? parseBRL(valores[1]) : null;
    if (pct && limite != null) return { nome, tipo: "pct", pct: pct[1], teto: limite };
    if (/^[–—-]?$/.test(valores[0]) && limite != null) return { nome, tipo: "fixo", valor: limite };
    return { nome, tipo: "texto", texto: original };
  }
  if (valores.length !== 1) return { nome, tipo: "texto", texto: original };
  const v = valores[0];
  if (/^isento$/i.test(v)) return { nome, tipo: "isento" };
  const pct = v.match(/^(\d+(?:[.,]\d+)?)\s*%(?:\s+limitado a\s+R\$\s*([\d.]+,\d{2}))?(.*)$/i);
  if (pct) return { nome, tipo: "pct", pct: pct[1], teto: pct[2] ? parseBRL(pct[2]) : null, detalhe: semParenteses(pct[3]) };
  const fixo = v.match(/^R\$\s*([\d.]+,\d{2})(.*)$/);
  if (fixo) return { nome, tipo: "fixo", valor: parseBRL(fixo[1]), detalhe: semParenteses(fixo[2]) };
  return { nome, tipo: "texto", texto: original };
}

export const fmtDias = (d) => (d >= 720 && d % 30 === 0 ? `${d / 30} meses` : d <= 1 ? `${d} dia` : `${d} dias`);
export const nivelPrazo = (d) => (d == null ? "neutro" : d === 0 ? "ok" : d <= 30 ? "low" : d < 180 ? "mid" : "high");

// Prazos em dias seguem o padrão do layout; "24 horas" e "24 meses" ficam como na tabela da operadora.
export function prazo(texto) {
  const m = String(texto).match(/^(\d+)\s*(hora|dia|m[eê]s|mes|ano)/i);
  if (!m) return { texto, dias: null };
  const n = Number(m[1]), unidade = m[2].toLowerCase();
  if (unidade === "dia") return { texto: fmtDias(n), dias: n };
  const dias = unidade === "hora" ? Math.ceil(n / 24) : unidade === "ano" ? n * 365 : n * 30;
  return { texto, dias };
}

function nomeSituacao(titulo) {
  const m = titulo.match(/^(.*?)\s*\((PRC\s*\d+)\)$/i);
  return m ? `${m[1]} · ${m[2]}` : titulo;
}

const ICONE_POR_EMOJI = { "🦷": "smile", "📱": "phone", "✈": "plane", "💊": "pill" };

function beneficio(linha) {
  const inicio = linha.match(/^[^\p{L}\p{N}(]+/u)?.[0] ?? "";
  const icone = Object.entries(ICONE_POR_EMOJI).find(([e]) => inicio.includes(e))?.[1] ?? "check";
  const m = linha.slice(inicio.length).match(/^(.*?)\s*(\([^()]*\))?$/);
  return { icone, texto: m[1], detalhe: m[2] ?? "" };
}

function listaFaixas(linhas) {
  const f = linhas.map((l) => l.faixa);
  if (!f.length) return "";
  const lista = f.length > 1 ? `${f.slice(0, -1).join(", ")} e ${f.at(-1)}` : f[0];
  return `${lista} anos`;
}

export function paraProposta(s) {
  const p = s.plano, c = s.corretor;
  const tabelaCop = celulas(p.copartTabela), tabelaCar = celulas(p.carenciaTabela);
  const opcoes = opcoesDeAceite(s);
  const nColunas = Math.max(0, ...tabelaCar.map((r) => r.length));
  const beneficios = p.beneficios.map(beneficio);
  if (p.odonto && !beneficios.some((b) => b.icone === "smile")) beneficios.unshift({ icone: "smile", texto: "12 meses de odontológico incluso", detalhe: "" });
  return {
    cliente: s.cliente,
    vidas: s.vidas,
    faixaEtaria: listaFaixas(s.precos.linhas),
    tabelaVidas: s.precos.tabelaVidas || "",
    // Subtotal de cada faixa. Acomodação sem valor em alguma faixa fica de fora, como nos totais.
    faixas: {
      temEnf: s.precos.enf != null,
      temApto: s.precos.apto != null,
      totalEnf: s.precos.enf,
      totalApto: s.precos.apto,
      linhas: s.precos.linhas,
    },
    plano: p.nome,
    subtitulo: p.subtitulo,
    taxa: p.taxa ? `+ ${moeda(p.taxa)} de taxa associativa` : "",
    // IOF sobre a mensalidade: o valor e o total que o cliente paga, por acomodação.
    iof: p.iof ? { percentual: percentual(p.iof), enf: comIof(p.iof, s.precos.enf), apto: comIof(p.iof, s.precos.apto) } : null,
    cotacao: s.data,
    // Enfermaria e apartamento na mesma cor: nenhum dos dois fica em destaque.
    precos: opcoes.map((o) => ({ label: o.nome, valor: o.valor })),
    beneficios,
    rede: { cidade: p.cidade || "Uberlândia", hospitais: p.rede, titulo: `Rede Credenciada${p.redeCidade ? ` em ${p.redeCidade}` : ""}` },
    consultor: { nome: c.nome, corretora: c.empresa, telefone: c.fone },
    copartTexto: p.copartTexto,
    coparticipacao: tabelaCop.slice(1).map(linhaCoparticipacao),
    imagemCoparticipacao: p.imgCopart,
    situacoes: (tabelaCar[0] ?? []).slice(1, Math.max(nColunas, 1)).map(nomeSituacao),
    carencias: tabelaCar.slice(1).map((r) => ({ nome: r[0], prazos: Array.from({ length: nColunas - 1 }, (_, i) => prazo(r[i + 1] ?? "")) })),
    imagemCarencia: p.imgCarencia,
    // Meses de fidelidade (0 = sem). Propostas antigas não guardaram os meses: eram sempre 12.
    fidelidade: p.fidelidade ? p.fidelidadeMeses || 12 : 0,
    observacao: p.observacao || "",
    rodape: [p.copartNota, p.carenciaNota, s.legendaAcomodacao ? "Enfermaria: acomodação compartilhada. Apartamento: acomodação individual." : ""].filter(Boolean),
  };
}

/* ---------- cores da página, a partir da cor do plano ---------- */
const BRANCO = [255, 255, 255], PRETO = [0, 0, 0];
export const contraste = (a, b) => {
  const [x, y] = [lumRGB(a), lumRGB(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

// Cor de operadora clara demais é escurecida até ficar legível sobre o fundo, e o texto claro é clareado.
function ajustarContraste(cor, fundo, direcao) {
  let c = cor;
  // O arredondamento pode parar antes do branco ou do preto puros; por isso o limite de passos.
  for (let i = 0; i < 60; i++) {
    if (contraste(c, fundo) >= 4.5) return c;
    c = mixRGB(c, direcao, 0.05);
  }
  return direcao;
}
const legivelComBranco = (cor) => ajustarContraste(cor, BRANCO, PRETO);

export function paletaProposta(p) {
  const principal = hex2rgb(p.corPrimaria) ?? hex2rgb(p.corEscura) ?? [0, 103, 179];
  const escura = hex2rgb(p.corEscura) ?? mixRGB(principal, PRETO, 0.45);
  // O destaque também aparece nas linhas zebradas, um pouco mais escuras que o branco.
  const accent = ajustarContraste(principal, mixRGB(principal, BRANCO, 0.98), PRETO), navy = legivelComBranco(escura);
  const side = mixRGB(principal, BRANCO, 0.95);
  return {
    navy: toHex(navy),
    accent: toHex(accent),
    accentNaBarra: toHex(ajustarContraste(accent, side, PRETO)),
    side: toHex(side),
    zebra: toHex(mixRGB(principal, BRANCO, 0.98)),
    line: toHex(mixRGB(principal, BRANCO, 0.84)),
    lineSoft: toHex(mixRGB(principal, BRANCO, 0.93)),
    sobreNavy: toHex(ajustarContraste(mixRGB(navy, BRANCO, 0.8), navy, BRANCO)),
    rotuloNavy: toHex(ajustarContraste(mixRGB(navy, BRANCO, 0.68), navy, BRANCO)),
    sobreAccent: toHex(ajustarContraste(mixRGB(accent, BRANCO, 0.88), accent, BRANCO)),
  };
}

const variaveisDeCor = (c) => `:root{--navy:${c.navy};--accent:${c.accent};--accent-barra:${c.accentNaBarra};--side:${c.side};--zebra:${c.zebra};--line:${c.line};--line-soft:${c.lineSoft};--sobre-navy:${c.sobreNavy};--rotulo-navy:${c.rotuloNavy};--sobre-accent:${c.sobreAccent}}`;

/* ---------- blocos da página ---------- */
export const ICONES = {
  smile: '<circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><path d="M9 9h.01"/><path d="M15 9h.01"/>',
  phone: '<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M12 18h.01"/>',
  plane: '<path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/>',
  pill: '<path d="m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7Z"/><path d="m8.5 8.5 7 7"/>',
  pin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  // Ícones dos cartões de coparticipação e carências, escolhidos pelo nome do procedimento.
  estetoscopio: '<path d="M11 2v2"/><path d="M5 2v2"/><path d="M5 3H4a2 2 0 0 0-2 2v4a6 6 0 0 0 12 0V5a2 2 0 0 0-2-2h-1"/><path d="M8 15a6 6 0 0 0 12 0v-3"/><circle cx="20" cy="10" r="2"/>',
  ambulancia: '<path d="M10 10H6"/><path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.28a1 1 0 0 0-.684-.948l-1.923-.641a1 1 0 0 1-.578-.502l-1.539-3.076A1 1 0 0 0 16.382 8H14"/><path d="M8 8v4"/><path d="M9 18h6"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/>',
  tubo: '<path d="M14.5 2v17.5c0 1.4-1.1 2.5-2.5 2.5s-2.5-1.1-2.5-2.5V2"/><path d="M8.5 2h7"/><path d="M14.5 16h-5"/>',
  microscopio: '<path d="M6 18h8"/><path d="M3 22h18"/><path d="M14 22a7 7 0 1 0 0-14h-1"/><path d="M9 14h2"/><path d="M9 12a2 2 0 0 1-2-2V6h6v4a2 2 0 0 1-2 2Z"/><path d="M12 6V3a1 1 0 0 0-1-1H9a1 1 0 0 0-1 1v3"/>',
  pulso: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  leito: '<path d="M2 4v16"/><path d="M2 8h18a2 2 0 0 1 2 2v10"/><path d="M2 17h20"/><path d="M6 8v9"/>',
  seringa: '<path d="m18 2 4 4"/><path d="m17 7 3-3"/><path d="M19 9 8.7 19.3c-1 1-2.5 1-3.4 0l-.6-.6c-1-1-1-2.5 0-3.4L15 5"/><path d="m9 11 4 4"/><path d="m5 19-3 3"/><path d="m14 4 6 6"/>',
  bebe: '<path d="M9 12h.01"/><path d="M15 12h.01"/><path d="M10 16c.5.3 1.2.5 2 .5s1.5-.2 2-.5"/><path d="M19 6.3a9 9 0 0 1 1.8 3.9 2 2 0 0 1 0 3.6 9 9 0 0 1-17.6 0 2 2 0 0 1 0-3.6A9 9 0 0 1 12 3c2 0 3.5 1.1 3.5 2.5s-.9 2.5-2 2.5c-.8 0-1.5-.4-1.5-1"/>',
  escudo: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>',
  cruz: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  porcento: '<path d="M19 5 5 19"/><circle cx="6.5" cy="6.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/>',
  relogio: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  pessoas: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  // Imagem da mensagem pronta: título sem emoji e cartão do link.
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
};
const icone = (n) => `<span class="ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONES[n]}</svg></span>`;
const cabecalho = (n, h2, extra = "") => `<div class="sec-tit">${icone(n)}<div class="stack" style="gap:2px">${h2}${extra}</div></div>`;

const semAcento = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
// O ícone só ilustra: nome fora da lista fica com a cruz da saúde.
export function iconeDoProcedimento(nome) {
  const n = semAcento(nome);
  if (/pronto|socorro|urgencia|emergencia|\bps\b|em hospital/.test(n)) return "ambulancia";
  if (/consulta/.test(n)) return "estetoscopio";
  if (/parto|obstetr/.test(n)) return "bebe";
  if (/interna|hospitalar/.test(n)) return "leito";
  if (/terapia|fisio|fono|psico|sessao|reabilita/.test(n)) return "pulso";
  if (/especia|alta complex|ressonancia|tomografia/.test(n)) return "microscopio";
  if (/exame|diagnos|laborat|sadt|imagem/.test(n)) return "tubo";
  if (/cirurg|procediment/.test(n)) return "seringa";
  if (/preexist|cpt|doenca/.test(n)) return "escudo";
  return "cruz";
}
const svg = (n, s = 18) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" style="color:var(--accent)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONES[n]}</svg>`;
const SVG_TELEFONE = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>';
const imagem = (caminho, alt) => (/^(img|uploads)\/[\w.-]+$/.test(caminho || "") ? `<img class="tabimg" src="/${esc(caminho)}" alt="${esc(alt)}">` : "");

function blocoFaixas({ temEnf, temApto, totalEnf, totalApto, linhas }, iof = null) {
  if (!linhas.length || (!temEnf && !temApto)) return "";
  const porPessoa = (subtotal, n) => `<td class="r">${moeda(r2(subtotal / n))}</td>`;
  const total = linhas.reduce((a, l) => a + l.n, 0);
  // A última linha traz o total da cotação: a soma de todas as vidas, igual ao valor em destaque.
  // Com uma vida só, a tabela repete o valor em destaque: no celular ela some (classe uma-vida).
  return `<section class="faixas${linhas.length >= 4 ? " compacta" : ""}${total === 1 ? " uma-vida" : ""}">
      ${cabecalho("pessoas", "<h2>Valor por faixa etária</h2>")}
      <div class="faixas-rolagem"><table>
        <thead><tr><th>Faixa etária</th><th class="r">Vidas</th>${temEnf ? `<th class="r">Enfermaria por pessoa</th>` : ""}${temApto ? `<th class="r">Apartamento por pessoa</th>` : ""}</tr></thead>
        <tbody>${linhas.map((l) => `<tr><td>${esc(l.faixa)} anos</td><td class="r">${l.n}</td>${temEnf ? porPessoa(l.enf, l.n) : ""}${temApto ? porPessoa(l.apto, l.n) : ""}</tr>`).join("")}</tbody>
        <tfoot><tr><td>Total</td><td class="r">${total}</td>${temEnf ? `<td class="r">${moeda(totalEnf)}</td>` : ""}${temApto ? `<td class="r">${moeda(totalApto)}</td>` : ""}</tr>${linhasIof(iof, temEnf, temApto)}</tfoot>
      </table></div>
    </section>`;
}

// IOF no rodapé da tabela: o valor do IOF e o total com IOF.
function linhasIof(iof, temEnf, temApto) {
  if (!iof || (!iof.enf && !iof.apto)) return "";
  const celula = (x, campo) => `<td class="r">${x ? moeda(x[campo]) : "—"}</td>`;
  const linha = (classe, rotulo, campo) => `<tr class="${classe}"><td>${rotulo}</td><td></td>${temEnf ? celula(iof.enf, campo) : ""}${temApto ? celula(iof.apto, campo) : ""}</tr>`;
  return linha("iof", `IOF (${esc(iof.percentual)})`, "valor") + linha("com-iof", "Total com IOF", "total");
}

// O IOF também aparece no alto, junto do preço: é o valor que o cliente paga.
function textoIof(iof) {
  if (!iof || (!iof.enf && !iof.apto)) return "";
  const totais = [iof.enf && `Enfermaria ${moeda(iof.enf.total)}`, iof.apto && `Apartamento ${moeda(iof.apto.total)}`].filter(Boolean).join(" · ");
  return `+ IOF de ${iof.percentual}. Total com IOF: ${totais}`;
}

// A logo vem do nome do plano, por isso vale também para propostas já enviadas.
const LOGOS = [
  [/^PLAMEDH/i, "plamedh", "Plamedh"],
  [/^PLAM\s/i, "plam", "PLAM"],
  [/^AMIL/i, "amil", "Amil"],
  [/^UNIMED/i, "unimed", "Unimed Uberlândia"],
  [/^SUL\s?AM[ÉE]RICA/i, "sulamerica", "SulAmérica"],
  [/^AURORA/i, "aurora", "Aurora Saúde"],
  [/^HAPVIDA/i, "hapvida", "Hapvida"],
  [/^EVO\s/i, "evo", "EVO Saúde"],
];

export function logoDoPlano(nome) {
  const logo = LOGOS.find(([regra]) => regra.test(nome || ""));
  return logo ? `<img class="logo-plano" src="/img/logo-${logo[1]}.png" alt="${logo[2]}">` : "";
}

// Cartão que o WhatsApp mostra junto do link: a logo da operadora (ou o símbolo do HubSaúde) e o nome do plano.
// Sem o nome do cliente nem valores: aparece para qualquer pessoa a quem o link for encaminhado.
// A imagem precisa do endereço completo; sem ele, vai só o texto.
function cartaoDoLink(nome, endereco) {
  const logo = LOGOS.find(([regra]) => regra.test(nome || ""));
  const imagem = endereco ? `
<meta property="og:image" content="${esc(endereco)}/img/previa-${logo ? logo[1] : "hubsaude"}.jpg">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="800">
<meta property="og:image:height" content="420">
<meta property="og:image:alt" content="${esc(logo ? logo[2] : "HubSaúde")}">
<meta name="twitter:card" content="summary_large_image">` : "";
  return `<meta property="og:type" content="website">
<meta property="og:site_name" content="HubSaúde">
<meta property="og:title" content="Sua proposta ${esc(nome)} está pronta">
<meta property="og:description" content="Toque para ver valores, coparticipação e carências.">${imagem}`;
}

// Quem só monta o cartão do link (o WhatsApp) recebe apenas o cabeçalho: chega mais rápido que a página inteira.
export const soMontaCartao = (agente) => /^(WhatsApp\/|facebookexternalhit\/)/i.test(agente || "");
export function renderizarCartao(s, endereco) {
  const nome = paraProposta(s).plano;
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="robots" content="noindex, nofollow">
${cartaoDoLink(nome, endereco)}
<title>${esc(`Proposta ${nome}`)}</title></head><body></body></html>`;
}

// aceiteNoCelular: o botão de aceite repetido logo acima do consultor, que só aparece no celular.
function barraLateral(P, { foneCorretor, agente = "" } = {}, aceiteNoCelular = "") {
  const vidas = P.vidas ? `${P.vidas} ${P.vidas === 1 ? "vida" : "vidas"}${P.faixaEtaria ? ` · ${P.faixaEtaria}` : ""}${P.tabelaVidas ? ` · preço de ${P.tabelaVidas}` : ""}` : "";
  // Vale o telefone atual de Meus dados; o guardado na proposta só quando ele não estiver preenchido.
  const atual = normFone(foneCorretor ?? "");
  const usarAtual = atual.length >= 10 && atual !== normFone(P.consultor.telefone || "");
  const fone = usarAtual ? atual : String(P.consultor.telefone || "").replace(/\D/g, "");
  const foneNaTela = usarAtual ? foneCorretor : P.consultor.telefone;
  const whatsapp = linkConversaDireta(normFone(fone), `Olá! Vi a proposta do plano ${P.plano} e gostaria de falar com você.`, agente);
  return `<aside class="side">
    <div class="stack quem" style="gap:4px">
      <span class="eyebrow blue">Proposta para</span>
      <span class="client">${esc(P.cliente || "Você")}</span>
      ${vidas ? `<span class="small">${esc(vidas)}</span>` : ""}
    </div>
    ${P.beneficios.length ? `<div class="stack" style="gap:12px"><span class="eyebrow">Incluso no plano</span><div class="stack" style="gap:12px">${P.beneficios.map((b) =>
      `<div class="item">${svg(b.icone)}<span>${esc(b.texto)}${b.detalhe ? ` <span class="small">${esc(b.detalhe)}</span>` : ""}</span></div>`).join("")}</div></div>` : ""}
    ${P.rede.hospitais.length ? `<div class="stack rede-bloco" style="gap:8px"><span class="eyebrow">${esc(P.rede.titulo)}</span><div class="stack" style="gap:8px">${P.rede.hospitais.map((h) =>
      `<div class="item">${svg("pin", 16)}<span>${esc(h)}</span></div>`).join("")}</div></div>` : ""}
    ${P.observacao ? `<div class="stack observacao" style="gap:8px"><span class="eyebrow">Observação</span><p>${esc(P.observacao)}</p></div>` : ""}
    ${aceiteNoCelular ? `<div class="aceite-celular">${aceiteNoCelular}</div>` : ""}
    ${P.consultor.nome || fone ? `<div class="consultant">
      <span class="eyebrow">Seu consultor</span>
      ${P.consultor.nome ? `<span style="font-size:16px;font-weight:800">${esc(P.consultor.nome)}</span>` : ""}
      ${P.consultor.corretora ? `<span style="font-size:13px;color:var(--sobre-navy)">${esc(P.consultor.corretora)}</span>` : ""}
      ${fone ? `<a href="${esc(whatsapp)}" target="_blank" rel="noopener" title="Conversar pelo WhatsApp" aria-label="Conversar com ${esc(P.consultor.nome || "o consultor")} pelo WhatsApp: ${esc(foneNaTela)}">${SVG_TELEFONE}<span>${esc(foneNaTela)}</span></a>` : ""}
    </div>` : ""}
  </aside>`;
}

// Cada procedimento é um cartão: ícone, nome, e o valor em destaque com o teto logo abaixo.
function linhaCop(c) {
  const nome = `<span class="cop-nome">${esc(c.nome)}${c.detalhe ? ` <span class="small">${esc(c.detalhe)}</span>` : ""}</span>`;
  const valor = c.tipo === "texto" ? `<b class="texto">${esc(c.texto)}</b>`
    : c.tipo === "isento" ? "<b>Isento</b>"
    : c.tipo === "fixo" ? `<b>${moeda(c.valor)}</b>`
    // Com teto, o valor em reais fica em destaque e o percentual vai para a linha menor.
    : c.teto != null ? `<small>${esc(c.pct)}% limitado a</small><b>${moeda(c.teto)}</b>` : `<b>${esc(c.pct)}%</b>`;
  return `<div class="copart-row">${icone(iconeDoProcedimento(c.nome))}${nome}<span class="cop-valor">${valor}</span></div>`;
}

function secaoCoparticipacao(P) {
  const figura = imagem(P.imagemCoparticipacao, "Tabela de coparticipação");
  if (!P.coparticipacao.length && !figura) return "";
  return `<section class="col">
    ${cabecalho("porcento", "<h2>Coparticipação</h2>", P.copartTexto ? `<span class="explica">${esc(P.copartTexto)}</span>` : "")}
    ${P.coparticipacao.length ? `<div class="cartoes">${P.coparticipacao.map(linhaCop).join("")}</div>` : figura}
  </section>`;
}

function secaoCarencias(P) {
  const figura = imagem(P.imagemCarencia, "Tabela de carências");
  if (!P.carencias.length && !figura) return "";
  if (!P.carencias.length) return `<section class="col wide">${cabecalho("relogio", "<h2>Carências</h2>")}${figura}</section>`;
  const varias = P.situacoes.length > 1;
  const seletor = varias
    ? `<label class="sel">Situação do plano anterior<select id="situacao">${P.situacoes.map((s, i) => `<option value="${i}">${esc(s)}</option>`).join("")}</select></label>`
    : "";
  // Cada situação já vem pronta no HTML: o seletor só troca qual lista fica visível.
  const listas = P.situacoes.map((_, i) => `<div class="car-list" data-situacao="${i}"${i ? " hidden" : ""}>${P.carencias.map((c) => {
    const p = c.prazos[i];
    const nivel = p.texto ? nivelPrazo(p.dias) : "neutro";
    return `<div class="car-row ${nivel}">${icone(iconeDoProcedimento(c.nome))}<span class="car-nome">${esc(c.nome)}</span>${p.texto ? `<span class="pill ${nivel}">${esc(p.texto)}</span>` : ""}</div>`;
  }).join("")}</div>`).join("");
  return `<section class="col wide">
    <div class="car-top">${cabecalho("relogio", "<h2>Carências</h2>")}${seletor}</div>
    ${listas}
  </section>`;
}

// Só aceita quem informa o telefone para o qual a proposta foi feita: o link encaminhado serve para ver, não para aceitar.
// Nas propostas antigas, feitas sem o telefone do cliente, o informado no aceite passa a ser o acesso aos documentos.
export const propostaTemFone = (proposta) => normFone(proposta?.fone ?? "").length >= 10;

// tentativa: o que o cliente preencheu e o motivo, quando o telefone não conferiu; o formulário volta aberto.
function botaoAceite(s, { token, aceite, tentativa, desatualizada }, paraImagem) {
  const opcoes = opcoesDeAceite(s);
  if (paraImagem) return opcoes.length ? `<details class="aceitar"><summary>Aceitar proposta</summary></details>` : "";
  if (aceite?.aceitoEm || desatualizada || !token || !opcoes.length) return "";
  const unica = opcoes.length === 1;
  const fone = `
      <label class="fone-aceite"><span>Seu WhatsApp com DDD</span><input type="tel" name="fone" inputmode="tel" autocomplete="tel-national" placeholder="(34) 99999-0000" maxlength="20" required value="${esc(tentativa?.fone ?? "")}"><small>${propostaTemFone(aceite) ? "O mesmo número em que você recebeu esta proposta." : "Com ele você envia os documentos depois do aceite."}</small></label>`;
  return `<details class="aceitar"${tentativa ? " open" : ""}>
    <summary>Aceitar proposta</summary>
    <form class="painel" method="post" action="/p/${esc(token)}/aceite">${tentativa ? `
      <p class="erro-aceite" role="alert">${esc(tentativa.erro)}</p>` : ""}
      <fieldset><legend>Escolha a acomodação</legend>${opcoes.map((o) =>
    `<label class="opcao"><input type="radio" name="acomodacao" value="${o.nome}" required${unica || tentativa?.acomodacao === o.nome ? " checked" : ""}> <span>${o.nome}</span> <b>${moeda(o.valor)}</b></label>`).join("")}</fieldset>${fone}
      <label class="confirma"><input type="checkbox" name="confirmo" value="1" required> <span>Li as condições desta proposta e quero seguir com a contratação.</span></label>
      <p class="registro-aceite">Ao confirmar, guardamos a data, o telefone, o endereço de internet e o aparelho usados neste aceite.</p>
      <button class="botao" type="submit">Confirmar aceite</button>
    </form>
  </details>`;
}

// No lugar do botão de aceite, quando o preço mudou ou o plano saiu (ver motivoDesatualizada).
function avisoDesatualizada(s, { aceite, desatualizada, foneCorretor, agente = "" }) {
  if (!desatualizada || aceite?.aceitoEm) return "";
  const fone = [foneCorretor, s.corretor.fone].map(normFone).find((f) => f.length >= 10);
  return `<section class="aceito desatualizada">
    <h2>${desatualizada === "plano" ? "Este plano não está mais disponível" : "Os valores deste plano mudaram"}</h2>
    <p>Por isso, esta proposta não pode mais ser aceita. ${desatualizada === "plano" ? "Peça outra opção ao seu corretor." : "Peça a proposta atualizada ao seu corretor."}</p>
    ${fone ? `<a class="botao" href="${esc(linkConversaDireta(fone, `Olá! A proposta do plano ${s.plano.nome} está desatualizada. Pode me enviar uma nova?`, agente))}">Pedir proposta atualizada</a>` : ""}
  </section>`;
}

// Depois do aceite, o cliente envia os documentos pelo próprio link, entrando com o telefone.
function avisoAceito(s, { token, aceite, foneCorretor, agente = "" }) {
  if (!aceite?.aceitoEm) return "";
  const data = new Date(aceite.aceitoEm).toLocaleDateString("pt-BR");
  // O telefone é o atual de Meus dados; o da proposta só vale se ele não estiver preenchido.
  const fone = [foneCorretor, s.corretor.fone].map(normFone).find((f) => f.length >= 10);
  const contato = fone
    ? `<a class="botao claro" href="${esc(linkConversaDireta(fone, `Olá! Aceitei a proposta do plano ${s.plano.nome}.`, agente))}">Falar com o corretor no WhatsApp</a>`
    : "";
  return `<section class="aceito">
    <h2>Proposta aceita</h2>
    <p>Você aceitou esta proposta em ${esc(data)}: <b>${esc(aceite.acomodacao)}, ${moeda(aceite.valor)} por mês</b>.</p>
    ${token
    ? `<p>${aceite.docsConcluidoEm ? "Você já enviou os documentos. Se precisar, ainda pode acrescentar ou trocar algum." : "O próximo passo é enviar os documentos para a contratação. Você pode enviar aos poucos: o que já foi enviado fica guardado."}</p>
    <div class="aceito-botoes"><a class="botao" href="/p/${esc(token)}/documentos">${aceite.docsConcluidoEm ? "Ver documentos enviados" : "Enviar documentos"}</a>${contato}</div>`
    : `<p>Você receberá a lista de documentos necessários para contratação.</p>${contato}`}
  </section>`;
}

const CSS = `
${FONTE}
:root{--ink:#10243a;--muted:#4a5d70;
  --ok-bg:#e8f4ec;--ok:#145a32;--low-bg:#e6f1fb;--low:#00508c;--mid-bg:#fff6d6;--mid:#6b4d00;--high-bg:#ffe8d6;--high:#8a3b00}
*{box-sizing:border-box}
[hidden]{display:none!important}
body{margin:0;font-family:Manrope,system-ui,sans-serif;color:var(--ink);background:#fff}
.page{min-height:100vh;display:flex;flex-wrap:wrap}
.side{flex:1 1 270px;max-width:100%;background:var(--side);border-right:1px solid var(--line);padding:28px 24px;display:flex;flex-direction:column;gap:24px}
.main{flex:999 1 640px;min-width:0;padding:28px 36px;display:flex;flex-direction:column;gap:22px}
.eyebrow{font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
.eyebrow.blue{color:var(--accent-barra)}
.stack{display:flex;flex-direction:column}
.client{font-size:18px;font-weight:800;line-height:1.3}
.small{font-size:13px;color:var(--muted)}
.item{display:flex;gap:10px;align-items:flex-start;font-size:14px;line-height:1.4}
.item svg{flex:none;margin-top:1px}
.faixas{display:flex;flex-direction:column;gap:8px}
.faixas-rolagem{overflow-x:auto}
.faixas table{width:100%;border-collapse:collapse;font-size:13px;font-variant-numeric:tabular-nums}
.faixas th{padding:6px 10px;font-size:11px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;text-align:left;color:var(--muted);border-bottom:1px solid var(--line)}
.faixas th.r{text-align:right}
.faixas td{padding:6px 10px;white-space:nowrap;border-bottom:1px solid var(--line-soft)}
.faixas tbody tr:nth-child(even){background:var(--zebra)}
.faixas tfoot td{font-weight:800;color:var(--navy);border-top:2px solid var(--line);border-bottom:0}
.faixas tfoot tr.iof td{font-weight:600;color:var(--muted);border-top:1px solid var(--line-soft)}
.faixas tfoot tr.com-iof td{border-top:1px solid var(--line)}
.faixas.compacta table{font-size:11.5px}
.faixas.compacta th{padding:3px 10px;font-size:10px}
.faixas.compacta td{padding:2px 10px}
.marca{flex:1 1 400px;display:flex;align-items:center;gap:16px;min-width:0}
.logo-plano{display:block;flex:none;height:48px;width:auto;max-width:150px;object-fit:contain}
.consultant{margin-top:auto;background:var(--navy);color:#fff;border-radius:16px;padding:16px;display:flex;flex-direction:column;gap:6px}
.consultant .eyebrow{color:var(--rotulo-navy);letter-spacing:.06em}
.consultant a{margin-top:4px;min-height:44px;display:flex;align-items:center;justify-content:center;gap:8px;background:#fff;color:var(--navy);border-radius:10px;font-weight:700;font-size:14px;text-decoration:none}
.hero{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-end;gap:20px;padding-bottom:20px;border-bottom:1px solid var(--line)}
h1{margin:0;font-size:36px;font-weight:800;letter-spacing:-.02em;color:var(--navy)}
.meta{font-size:12px;font-weight:700;color:var(--muted)}
.sub{font-size:14px;color:var(--muted)}
.taxa{font-size:13px;font-weight:700;color:var(--accent)}
.lado{display:flex;flex-wrap:wrap;gap:12px;align-items:stretch}
.prices{display:flex;flex-wrap:wrap;gap:12px}
.price{min-width:200px;background:var(--side);border:1px solid var(--line-soft);border-left:4px solid var(--accent);border-radius:16px;padding:14px 18px;display:flex;flex-direction:column;gap:2px}
.price .value{color:var(--navy)}
.faixas-rolagem{border:1px solid var(--line-soft);border-radius:12px}
.faixas thead th{background:var(--side)}
.price .label{font-size:13px;font-weight:700;color:var(--muted)}
.price .value{font-size:30px;font-weight:800;letter-spacing:-.02em;white-space:nowrap}
.aceitar{position:relative;display:flex}
.aceitar summary{list-style:none;display:flex;align-items:center;justify-content:center;min-height:44px;padding:0 20px;border-radius:16px;background:var(--navy);color:#fff;font-weight:800;font-size:15px;cursor:pointer;width:100%}
.aceitar summary::-webkit-details-marker{display:none}
.aceitar summary:focus-visible,.botao:focus-visible,select:focus-visible,.consultant a:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.painel{position:absolute;right:0;top:calc(100% + 8px);z-index:5;width:340px;max-width:calc(100vw - 32px);background:#fff;border:1px solid var(--line);border-radius:16px;padding:16px;box-shadow:0 12px 32px rgba(0,40,70,.18)}
fieldset{border:0;margin:0 0 10px;padding:0}
legend{font-weight:800;font-size:14px;padding:0;margin-bottom:8px}
.opcao{display:flex;align-items:center;gap:10px;border:1px solid var(--line);border-radius:12px;padding:10px 12px;margin-bottom:8px;font-size:14px;cursor:pointer}
.opcao span{flex:1;font-weight:600}
.opcao b{white-space:nowrap;color:var(--navy)}
.fone-aceite{display:block;margin-bottom:12px;font-size:13px;font-weight:700}
.fone-aceite input{display:block;width:100%;margin:6px 0 4px;min-height:44px;padding:0 12px;border:1px solid var(--line);border-radius:12px;font:inherit;font-size:16px;font-weight:500;color:inherit;background:#fff}
.fone-aceite input:focus-visible{outline:3px solid var(--accent);outline-offset:1px}
.fone-aceite small{font-size:12px;font-weight:400}
.registro-aceite{margin:10px 0 12px;font-size:12px}
.erro-aceite{margin:0 0 12px;padding:10px 12px;border-radius:12px;background:#fdecea;color:#8c1d18;font-size:13px;line-height:1.4}
.confirma{display:flex;gap:10px;align-items:flex-start;font-size:13px;line-height:1.4;cursor:pointer}
input[type=radio],input[type=checkbox]{width:18px;height:18px;flex:none;accent-color:var(--accent)}
.botao{display:flex;align-items:center;justify-content:center;width:100%;min-height:44px;margin-top:12px;border:0;border-radius:10px;background:var(--accent);color:#fff;font:800 15px Manrope,system-ui,sans-serif;text-decoration:none;cursor:pointer}
.aceito{border:2px solid var(--accent);border-radius:16px;padding:16px 18px;font-size:14px;line-height:1.45}
.aceito p{margin:6px 0}
.aceito h3{margin:12px 0 0;font-size:15px;font-weight:800;color:var(--navy)}
.aceito ul{margin:4px 0;padding-left:20px}
.aceito .botao{max-width:340px}
.aceito-botoes{display:flex;flex-wrap:wrap;gap:0 12px}
.aceito-botoes .botao{flex:1 1 240px}
.botao.claro{background:#fff;color:var(--navy);border:1.5px solid var(--accent)}
.cols{display:flex;flex-wrap:wrap;gap:32px}
.col{flex:1 1 320px;min-width:0;display:flex;flex-direction:column;gap:10px}
.col.wide{flex:1.2 1 360px}
h2{margin:0;font-size:17px;font-weight:800;color:var(--navy)}
.explica{font-size:12px;line-height:1.4;color:var(--muted)}
.r{text-align:right}
.sec-tit{display:flex;align-items:flex-start;gap:12px;min-width:0}
.sec-tit h2{line-height:36px}
.sec-tit>.ico{width:36px;height:36px;border-radius:10px;background:var(--side);border:1px solid var(--line-soft);color:var(--accent)}
.sec-tit>.ico svg{width:19px;height:19px}
.ico{flex:none;display:grid;place-items:center;color:var(--accent)}
.ico svg{display:block}
.cartoes{display:flex;flex-direction:column;gap:8px}
.copart-row{display:grid;grid-template-columns:34px minmax(0,1fr) auto;gap:12px;align-items:center;min-height:56px;padding:9px 16px 9px 12px;font-size:13.5px;font-weight:600;line-height:1.3;background:var(--side);border:1px solid var(--line-soft);border-left:4px solid var(--accent);border-radius:12px}
.copart-row>.ico{width:34px;height:34px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgba(16,36,58,.08)}
.copart-row>.ico svg{width:17px;height:17px}
.copart-row .small{font-size:11.5px;font-weight:500}
.cop-valor{display:flex;flex-direction:column;align-items:flex-end;text-align:right;gap:1px}
.cop-valor b{font-size:20px;font-weight:800;letter-spacing:-.01em;color:var(--navy);white-space:nowrap;font-variant-numeric:tabular-nums}
.cop-valor b.texto{font-size:13px;white-space:normal;max-width:220px}
.cop-valor small{font-size:11px;font-weight:600;color:var(--muted);white-space:nowrap}
.car-top{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-end;gap:8px 16px}
label.sel{display:flex;flex-direction:column;gap:4px;min-width:0;max-width:100%;font-size:12px;font-weight:700;color:var(--muted)}
select{min-height:40px;width:100%;max-width:420px;padding:0 10px;border:1px solid var(--line);border-radius:10px;font:600 13px Manrope,system-ui,sans-serif;color:var(--ink);background:#fff}
label.sel select,label.sel .fs{width:420px;max-width:100%}
.fs-botao{font-size:13px;font-weight:600}
.car-list{display:flex;flex-direction:column;gap:6px}
.car-row{display:flex;align-items:center;gap:10px;min-height:40px;padding:6px 10px 6px 8px;font-size:13px;font-weight:600;line-height:1.3;background:#fff;border:1px solid var(--line-soft);border-left:4px solid var(--line);border-radius:10px}
.car-row>.ico{width:28px;height:28px;border-radius:50%;background:var(--side)}
.car-row>.ico svg{width:15px;height:15px}
.car-nome{flex:1;min-width:0}
.car-row.ok{border-left-color:#2e9e5b}.car-row.low{border-left-color:#2f7fd0}.car-row.mid{border-left-color:#d9a514}.car-row.high{border-left-color:#e07a2e}
.pill{flex:none;min-width:76px;text-align:center;padding:4px 10px;border-radius:999px;font-weight:800;font-size:12px;white-space:nowrap}
.pill.ok{background:var(--ok-bg);color:var(--ok)}.pill.low{background:var(--low-bg);color:var(--low)}
.pill.mid{background:var(--mid-bg);color:var(--mid)}.pill.high{background:var(--high-bg);color:var(--high)}
.pill.neutro{background:var(--line-soft);color:var(--ink)}
.tabimg{display:block;width:100%;height:auto;border:1px solid var(--line);border-radius:10px}
.note{margin:0;padding:12px 16px;font-size:12px;color:var(--muted);line-height:1.5;background:#f6f7f9;border:1px solid #eceef2;border-radius:12px}
.observacao p{margin:0;font-size:13px;line-height:1.45;white-space:pre-line}
.fidelidade{margin:0;font-size:13px;font-weight:800;color:#a3211f}
@media (max-width:640px){.main{padding:20px 16px}.side{padding:20px 16px;border-right:0;border-bottom:1px solid var(--line)}h1{font-size:28px}.lado,.prices,.aceitar{width:100%}.price{flex:1 1 100%}.aceitar{flex-direction:column}.painel{position:static;width:100%;max-width:100%;margin-top:8px}.marca{flex:1 1 100%;flex-direction:column;align-items:flex-start;gap:12px}}
/* Tela estreita (celular, tablet em pé): a coluna lateral desce para o fim. Primeiro vêm o plano, os valores e o
   aceite; depois as tabelas; por último o que está incluso, a rede e o consultor. O nome do cliente sobe para o
   topo. A imagem é gerada com 1440 px de largura e não muda. */
.para-quem{display:none}
.aceite-celular{display:none}
/* No celular: o aceite sai do topo e fica logo acima do consultor; com uma vida só, a tabela por faixa etária some. */
@media (max-width:909px){.consultant .eyebrow{display:none}.side .rede-bloco{background:#fff;border:1px solid var(--line);border-radius:16px;padding:16px}.lado .aceitar{display:none}.aceite-celular{display:flex;margin-top:8px}.aceite-celular .aceitar{width:100%}.aceite-celular .aceitar summary{width:100%}.faixas.uma-vida{display:none}.side{order:2;border-right:0;border-bottom:0;border-top:1px solid var(--line)}.side .quem{display:none}.para-quem{display:block}}
`;

// Imagem só com as tabelas de coparticipação e carências do plano, para mandar à parte no WhatsApp.
// Sem data nem nome do cliente. Vazia quando o plano não tem nenhuma das duas.
export function renderizarTabelas(s) {
  const P = paraProposta(s);
  const tabelas = secaoCoparticipacao(P) + secaoCarencias(P);
  if (!tabelas) return "";
  const notas = [s.plano.copartNota, s.plano.carenciaNota].filter(Boolean);
  const titulo = `Coparticipação e carências ${P.plano}`;
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(titulo)}</title>
<style>${variaveisDeCor(paletaProposta(s.plano))}${CSS}
.page.so-tabelas{min-height:0;display:block}
.so-tabelas .hero{align-items:center}</style>
</head>
<body>
<div class="page so-tabelas">
  <main class="main">
    <div class="hero">
      <div class="marca">${logoDoPlano(P.plano)}<div class="stack" style="gap:6px">
        <h1>${esc(P.plano)}</h1>
        <span class="sub">Coparticipação e carências</span>
      </div></div>
    </div>
    <div class="cols">${tabelas}</div>
    ${notas.length ? `<p class="note">${notas.map(esc).join(" ")}</p>` : ""}
  </main>
</div>
</body>
</html>`;
}

/* ---------- imagem da mensagem pronta ---------- */
// O texto já preenchido vira uma imagem no visual da imagem das tabelas, nas cores do plano. Nada fica solto:
// - o primeiro parágrafo é a abertura (ex.: "Olá, Ivo! Tudo bem?"), até onde começar uma lista numerada ou um link;
// - linha que termina com ":" (ex.: "Passo a passo do portal:") ou curta com emoji (ex.: "Atenção 🚨") é um título:
//   o que vem depois dela, até o próximo título, fica na seção dela;
// - linhas "1. ..." viram cartões numerados; "Usuário: CPF" vira cartão de dado; um endereço sozinho na linha vira o
//   cartão do link; linha que começa com emoji vira destaque; o resto vai num quadro;
// - o último parágrafo, quando tem o nome do corretor, vira o cartão do consultor.
const EMOJI = /(?:\p{Extended_Pictographic}|\p{Regional_Indicator})(?:\uFE0F|\u20E3|[\u{1F3FB}-\u{1F3FF}]|\u200D\p{Extended_Pictographic})*/u;
const EMOJI_INICIAL = new RegExp(`^(${EMOJI.source})\\s*`, "u");
const EMOJIS = new RegExp(EMOJI.source, "gu");
const PASSO = /^(\d{1,2})[.)º-]\s+(.+)$/;
const DADO = /^([^:]{2,30}):\s+(\S.{0,60})$/;
const LINK = /^(?:https?:\/\/|www\.)\S+$/i;
const comFormato = (t) => esc(t).replace(/\*([^*\n]+)\*/g, "<b>$1</b>").replace(/(^|[\s(])_([^_\n]+)_/g, "$1<i>$2</i>");
const semFormato = (t) => String(t).replace(/[*_]/g, "");
const separarEmoji = (linha) => {
  const m = linha.match(EMOJI_INICIAL);
  return m ? { emoji: m[1], resto: linha.slice(m[0].length) } : { emoji: "", resto: linha };
};
const caixaDoEmoji = (emoji) => `<span class="ico emoji" aria-hidden="true">${esc(emoji)}</span>`;

function tituloDaLinha(linha) {
  const emoji = linha.match(EMOJI)?.[0] ?? "";
  const texto = linha.replace(EMOJIS, "").replace(/\s+/g, " ").trim();
  if (!texto || LINK.test(texto) || PASSO.test(texto)) return null;
  if (texto.endsWith(":") && texto.length <= 80) return { emoji, texto: texto.replace(/\s*:$/, "") };
  if (emoji && semFormato(texto).split(" ").length <= 6 && !/[.!?,;]$/.test(texto)) return { emoji, texto };
  return null;
}

const tipoDaLinha = (l) => (PASSO.test(l) ? "passo" : LINK.test(l) ? "link" : DADO.test(semFormato(l)) ? "dado"
  : separarEmoji(l).emoji && separarEmoji(l).resto ? "destaque" : "texto");

// Cartões de uma seção (ou do que vem antes do primeiro título). Parágrafos seguidos ficam no mesmo quadro.
function cartoesDaMensagem(blocos) {
  const partes = [];
  let quadro = [];
  const fecharQuadro = () => { if (quadro.length) partes.push(`<div class="msg-caixa">${quadro.join("")}</div>`); quadro = []; };
  for (const linhas of blocos) {
    // Linhas seguidas do mesmo tipo andam juntas (os passos de uma lista, os dados de um acesso).
    const grupos = [];
    for (const l of linhas) {
      const tipo = tipoDaLinha(l);
      if (grupos.at(-1)?.tipo === tipo) grupos.at(-1).linhas.push(l);
      else grupos.push({ tipo, linhas: [l] });
    }
    for (const { tipo, linhas: ls } of grupos) {
      if (tipo === "texto") { quadro.push(`<p>${ls.map(comFormato).join("<br>")}</p>`); continue; }
      fecharQuadro();
      if (tipo === "passo") {
        partes.push(`<div class="cartoes">${ls.map((l) => { const [, n, t] = l.match(PASSO); return `<div class="msg-passo"><span class="ico msg-num">${esc(n)}</span><span>${comFormato(t)}</span></div>`; }).join("")}</div>`);
      } else if (tipo === "dado") {
        partes.push(`<div class="msg-dados">${ls.map((l) => { const [, rotulo, valor] = semFormato(l).match(DADO); return `<div class="msg-dado"><small>${esc(rotulo.trim())}</small><b>${esc(valor.trim())}</b></div>`; }).join("")}</div>`);
      } else if (tipo === "link") {
        partes.push(...ls.map((l) => `<div class="msg-link">${icone("link")}<div class="stack" style="gap:2px"><small>Link de acesso</small><span class="msg-url">${esc(l)}</span></div></div>`));
      } else {
        partes.push(...ls.map((l) => { const { emoji, resto } = separarEmoji(l); return `<div class="msg-destaque">${caixaDoEmoji(emoji)}<span>${comFormato(resto)}</span></div>`; }));
      }
    }
  }
  fecharQuadro();
  return partes.join("");
}

function corpoDaMensagem(blocos) {
  // Seções: a primeira, sem título, é o que vem antes do primeiro título.
  const secoes = [{ titulo: null, blocos: [] }];
  for (const linhas of blocos) {
    let atual = [];
    for (const l of linhas) {
      const titulo = tituloDaLinha(l);
      if (!titulo) { atual.push(l); continue; }
      if (atual.length) secoes.at(-1).blocos.push(atual);
      secoes.push({ titulo, blocos: [] });
      atual = [];
    }
    if (atual.length) secoes.at(-1).blocos.push(atual);
  }
  const [primeiro = [], ...outros] = secoes[0].blocos;
  // Mensagem que já começa em "1. ..." não tem abertura: o item 1 é um cartão como os outros.
  const corte = primeiro.findIndex((l) => ["passo", "link"].includes(tipoDaLinha(l)));
  const abertura = corte < 0 ? primeiro : primeiro.slice(0, corte);
  const resto = corte < 0 ? outros : [primeiro.slice(corte), ...outros];
  const inicio = !abertura.length ? cartoesDaMensagem(resto) : `<p class="msg-intro">${abertura.map(comFormato).join("<br>")}</p>${cartoesDaMensagem(resto)}`;
  return inicio + secoes.slice(1).map(({ titulo, blocos: bs }) => `<section class="msg-sec">
    <div class="sec-tit">${titulo.emoji ? caixaDoEmoji(titulo.emoji) : icone("info")}<h2>${comFormato(titulo.texto)}</h2></div>
    ${cartoesDaMensagem(bs)}
  </section>`).join("");
}

// plano: o cadastro (cores e logotipo); titulo: o nome que aparece no alto (o plano, ou a operadora nos grupos de CNPJ).
export function renderizarMensagem({ plano, titulo, texto, corretor = {} }) {
  const blocos = String(texto || "").replace(/\r/g, "").split(/\n[ \t]*\n/)
    .map((b) => b.split("\n").map((l) => l.trim()).filter(Boolean)).filter((b) => b.length);
  const nome = String(corretor.nome || "").trim();
  const assinatura = nome && blocos.length > 1 && blocos.at(-1).some((l) => semFormato(l).includes(nome)) ? blocos.pop() : null;
  const corpo = corpoDaMensagem(blocos);
  const consultor = assinatura ? `<div class="consultant msg-assina">
      <span class="eyebrow">Seu consultor</span>
      ${assinatura.map((l, i) => `<span class="${i ? "msg-assina-linha" : "msg-assina-nome"}">${comFormato(l)}</span>`).join("")}
    </div>` : "";
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(titulo)}</title>
<style>${variaveisDeCor(paletaProposta(plano))}${CSS}
.page.so-tabelas{min-height:0;display:block}
.so-tabelas .hero{align-items:center}
.emoji{font-family:"Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif;line-height:1}
.msg-corpo{display:flex;flex-direction:column;gap:18px}
.msg-intro{margin:0;font-size:19px;font-weight:600;line-height:1.55;color:var(--ink)}
.msg-sec{display:flex;flex-direction:column;gap:12px}
.sec-tit>.ico.emoji{font-size:19px}
.msg-passo{display:grid;grid-template-columns:36px minmax(0,1fr);gap:14px;align-items:center;min-height:56px;padding:10px 18px 10px 12px;font-size:16px;font-weight:600;line-height:1.4;background:var(--side);border:1px solid var(--line-soft);border-left:4px solid var(--accent);border-radius:12px}
.msg-num{width:36px;height:36px;border-radius:50%;background:var(--navy);color:#fff;font-size:16px;font-weight:800}
.msg-destaque{display:flex;align-items:center;gap:14px;padding:12px 18px 12px 12px;font-size:16px;font-weight:600;line-height:1.45;background:var(--side);border:1px solid var(--line-soft);border-radius:12px}
.msg-destaque>.ico{width:36px;height:36px;border-radius:50%;background:#fff;font-size:18px;box-shadow:0 1px 2px rgba(16,36,58,.08)}
.msg-caixa{display:flex;flex-direction:column;gap:10px;padding:14px 18px;font-size:16px;line-height:1.55;background:var(--side);border:1px solid var(--line-soft);border-radius:12px}
.msg-caixa p{margin:0}
.msg-dados{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px}
.msg-dado{display:flex;flex-direction:column;gap:2px;padding:10px 16px;background:var(--side);border:1px solid var(--line-soft);border-left:4px solid var(--accent);border-radius:12px}
.msg-dado small{font-size:12.5px;font-weight:600;color:var(--muted)}
.msg-dado b{font-size:16px;font-weight:800;color:var(--navy)}
.msg-link{display:flex;align-items:center;gap:14px;padding:12px 18px 12px 12px;background:#fff;border:1px solid var(--line);border-left:4px solid var(--accent);border-radius:12px}
.msg-link>.ico{width:36px;height:36px;border-radius:50%;background:var(--side)}
.msg-link>.ico svg{width:17px;height:17px}
.msg-link small{font-size:12.5px;font-weight:600;color:var(--muted)}
.msg-url{font-size:14.5px;font-weight:700;line-height:1.4;color:var(--accent);word-break:break-all}
.sec-tit>.ico svg{width:19px;height:19px}
.msg-assina{margin-top:4px;padding:18px 20px;gap:4px}
.msg-assina-nome{font-size:18px;font-weight:800}
.msg-assina-linha{font-size:14px;color:var(--sobre-navy)}</style>
</head>
<body>
<div class="page so-tabelas">
  <main class="main">
    <div class="hero">
      <div class="marca">${logoDoPlano(plano.nome)}<div class="stack" style="gap:6px">
        <h1>${esc(titulo)}</h1>
        <span class="sub">Informações do seu plano</span>
      </div></div>
    </div>
    <div class="msg-corpo">${corpo}${consultor}</div>
  </main>
</div>
</body>
</html>`;
}

// paraImagem: a mesma página do link, sem script e com o botão de aceite só desenhado.
// endereco: o endereço público do site, para a imagem do cartão do WhatsApp.
export function renderizarProposta(s, aceitacao = {}, { paraImagem = false, endereco = "" } = {}) {
  const P = paraProposta(s);
  const titulo = `Proposta ${P.plano}`;
  const precos = P.precos.length
    ? P.precos.map((p) => `<div class="price"><span class="label">${esc(p.label)}</span><span class="value">${moeda(p.valor)}</span></div>`).join("")
    : `<div class="price"><span class="label">Valor mensal</span><span class="value">Sob consulta</span></div>`;
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
${cartaoDoLink(P.plano, endereco)}
<title>${esc(titulo)}</title>
<style>${variaveisDeCor(paletaProposta(s.plano))}${CSS}</style>
</head>
<body>
<div class="page">
  ${barraLateral(P, aceitacao, paraImagem ? "" : botaoAceite(s, aceitacao, paraImagem))}
  <main class="main">
    ${avisoAceito(s, aceitacao)}${avisoDesatualizada(s, aceitacao)}
    <div class="hero">
      <div class="marca">${logoDoPlano(P.plano)}<div class="stack" style="gap:6px">
        <span class="meta">Cotação de ${esc(P.cotacao)}</span>
        <span class="meta para-quem">Proposta para ${esc(P.cliente || "você")}${P.vidas ? ` · ${P.vidas} ${P.vidas === 1 ? "vida" : "vidas"}${P.faixaEtaria ? ` · ${P.faixaEtaria}` : ""}` : ""}</span>
        <h1>${esc(P.plano)}</h1>
        ${subtituloParaCliente(P.subtitulo) ? `<span class="sub">${esc(subtituloParaCliente(P.subtitulo))}</span>` : ""}
        ${P.taxa ? `<span class="taxa">${esc(P.taxa)}</span>` : ""}
        ${textoIof(P.iof) ? `<span class="taxa">${esc(textoIof(P.iof))}</span>` : ""}
      </div></div>
      <div class="lado"><div class="prices">${precos}</div>${botaoAceite(s, aceitacao, paraImagem)}</div>
    </div>
    ${blocoFaixas(P.faixas, P.iof)}
    <div class="cols">${secaoCoparticipacao(P)}${secaoCarencias(P)}</div>
    ${P.fidelidade ? `<p class="fidelidade">Prazo de fidelidade de ${P.fidelidade} meses para contratação via CNPJ</p>` : ""}
    ${P.rodape.length ? `<p class="note">${P.rodape.map(esc).join(" ")}</p>` : ""}
  </main>
</div>
${paraImagem ? "" : '<script type="module" src="/proposta-pagina.js"></script>'}
</body>
</html>`;
}
