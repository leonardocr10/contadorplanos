// Tela "Nova cotação": formulário, cartões de planos, prévia do WhatsApp e imagens da proposta.
import { FAIXAS, SUFIXOS, adesaoDoPlano, brl, chaveAdesao, nomeDaEntidade, colunasDeCarencia, comIof, fmtFone, hasFaixas, linhaDoPlano, operadoraEmLinha, lerArea, locaisDosPlanos, mesmoFone, normFone, parseBRL, percentual, planPrices, problemaNoFone, redeDaCidade, totalVidas, vendidoEm } from "./calculo.js";
import { fmtCnpj } from "./cnpj.js";
import { $, S, api, avisoCentral, comNovaTentativa, esc, pode, render, show, toast } from "./estado.js";
import { buildMsg, linkConversaDireta, textoDosLinks, waHtml } from "./mensagem.js";
import { paginaParaPng } from "./imagem-proposta.js";
import { imagemParaPdf } from "./pdf-imagem.js";
import { abrirComparativo } from "./comparativo.js";
import { renderHistCli, saveQuote } from "./historico.js";
import { travarFone } from "./fone.js";
import { hojeLocal } from "./mensalidade.js";
import { dataBR, lerNascimento, mascaraDeData, textoDaIdade, textoDosNascimentos } from "./nascimento.js";
import { icone } from "./grade.js";
import { normalizar } from "./filtro-select.js";

const todosEscolhidos = () => S.selected.map((id) => S.plans.find((p) => p.id === id)).filter(Boolean);
// Plano por adesão sem a entidade escolhida ainda não tem valor: fica fora da mensagem, das imagens e do link.
const esperaEntidade = (p) => { const a = adesaoDoPlano(p, S.over); return a.entidades.length > 0 && !a.entidade; };
const planosEscolhidos = () => todosEscolhidos().filter((p) => !esperaEntidade(p));
const nomeCliente = () => $("#cliente").value.trim();
const corretor = () => ({ nome: S.cor.nome.trim(), fone: S.cor.fone.trim(), empresa: S.cor.empresa.trim() });
// Coparticipação, rede e legenda de acomodação vão em toda cotação: texto, imagem, PDF e link.
const opcoes = () => ({ copart: true, rede: true, acom: true });
const prices = (p) => planPrices(p, S.vidas, S.over);
// Plano que não aceita estes beneficiários: grupo pequeno ou grande demais, ou faixa etária sem valor.
const limiteDoPreco = (v) => (v.minimo ? `Para grupos a partir de ${v.minimo} vidas` : v.maximo ? `Para grupos de até ${v.maximo} vidas` : v.soFaixas ? `Só para ${v.soFaixas}` : v.semAdulto ? "Não cota só menores de 18 anos" : "");

/* ---------- beneficiários ---------- */
// Nome e WhatsApp do cliente são obrigatórios: as faixas etárias só liberam depois dos dois.
// Telefone que não pode existir só vale para cliente que já está no histórico com ele (cotações antigas).
const problemaNoCliente = (fone) => (S.hist.some((h) => h.fone === fone) ? "" : problemaNoFone(fone));
const clienteIdentificado = () => !!nomeCliente() && !problemaNoCliente(normFone($("#fone").value));
const AVISO_FAIXAS = "Preencha o <b>nome</b> e o <b>WhatsApp</b> do cliente para informar os beneficiários.";

function renderFaixas() {
  const tv = totalVidas(S.vidas), liberado = clienteIdentificado();
  $("#vidas-total").textContent = `${tv} ${tv === 1 ? "vida" : "vidas"}`;
  const aviso = $("#faixas-aviso"), digitado = normFone($("#fone").value);
  aviso.hidden = liberado;
  // Número completo, mas impossível: diz o que está errado nele.
  aviso.innerHTML = digitado.length >= 10 && problemaNoCliente(digitado) ? esc(problemaNoCliente(digitado)) : AVISO_FAIXAS;
  $("#faixas").setAttribute("aria-disabled", String(!liberado));
  const trava = liberado ? "" : " disabled";
  $("#faixas").innerHTML = FAIXAS.map((f, i) => `<div class="fx" data-on="${S.vidas[i] ? 1 : 0}"><span>${f}</span><div class="ctr"><button class="iconbtn" data-m="${i}" aria-label="Menos uma pessoa de ${f} anos"${trava}>−</button><b>${S.vidas[i]}</b><button class="iconbtn" data-p="${i}" aria-label="Mais uma pessoa de ${f} anos"${trava}>+</button></div></div>`).join("");
  $("#faixas").querySelectorAll("[data-m]").forEach((b) => (b.onclick = () => {
    const i = +b.dataset.m;
    S.vidas[i] = Math.max(0, S.vidas[i] - 1);
    // Tirar alguém da faixa tira também a última data de nascimento que caía nela.
    const daFaixa = S.nascimentos.filter((n) => n.faixa === i);
    if (daFaixa.length > S.vidas[i]) { S.nascimentos.splice(S.nascimentos.lastIndexOf(daFaixa.at(-1)), 1); }
    render();
  }));
  $("#faixas").querySelectorAll("[data-p]").forEach((b) => (b.onclick = () => { const i = +b.dataset.p; S.vidas[i]++; render(); }));
  $("#nasc").setAttribute("aria-disabled", String(!liberado));
  $("#nasc-texto").disabled = $("#nasc-cal").disabled = !liberado;
  lerCampoDeNascimento();
}

/* ---------- data de nascimento ---------- */
// Um campo só, na frente do título: enquanto digita, mostra a idade e marca a faixa; a seta (ou Enter)
// põe a pessoa na faixa e limpa o campo para a próxima data. A data fica guardada na cotação.
function lerCampoDeNascimento() {
  const texto = $("#nasc-texto").value;
  const lido = texto.length === 10 ? lerNascimento(texto, hojeLocal()) : null;
  const ok = !!lido && !lido.erro;
  $("#nasc").dataset.estado = !texto ? "vazio" : !lido ? "digitando" : lido.erro ? "erro" : "ok";
  $("#nasc-idade").textContent = lido?.erro ?? (ok ? textoDaIdade(lido.idade) : "");
  $("#nasc-enviar").disabled = !ok || $("#nasc-texto").disabled;
  $("#faixas").querySelectorAll(".fx").forEach((fx, i) => fx.classList.toggle("fx-alvo", ok && i === lido.faixa));
  return ok ? lido : null;
}

function enviarNascimento() {
  const lido = lerCampoDeNascimento();
  if (!lido) return;
  S.nascimentos.push({ iso: lido.iso, faixa: lido.faixa });
  S.vidas[lido.faixa]++;
  $("#nasc-texto").value = "";
  render();
  $("#nasc-texto").focus();
}

function iniciarNascimentos() {
  $("#nasc-cal").innerHTML = icone("calendario");
  $("#nasc-enviar").innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6"/></svg>';
  const hoje = hojeLocal();
  $("#nasc-picker").max = hoje;
  $("#nasc-picker").min = `${Number(hoje.slice(0, 4)) - 120}${hoje.slice(4)}`;
  $("#nasc-texto").addEventListener("input", (e) => { e.target.value = mascaraDeData(e.target.value); lerCampoDeNascimento(); });
  $("#nasc-texto").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); enviarNascimento(); } });
  $("#nasc-enviar").onclick = enviarNascimento;
  $("#nasc-cal").onclick = () => {
    const lido = lerCampoDeNascimento();
    $("#nasc-picker").value = lido?.iso ?? "";
    try { $("#nasc-picker").showPicker(); } catch { $("#nasc-texto").focus(); }
  };
  $("#nasc-picker").addEventListener("change", (e) => {
    if (!e.target.value) return;
    $("#nasc-texto").value = dataBR(e.target.value);
    lerCampoDeNascimento();
    $("#nasc-enviar").focus();
  });
}

/* ---------- cidade ---------- */
// Só troca as opções quando elas mudam: a cotação redesenha a cada alteração e há centenas de cidades.
const opcoesAtuais = new Map();
const trocarOpcoes = (select, html, valor, quantas) => {
  if (opcoesAtuais.get(select) !== html) { select.innerHTML = html; opcoesAtuais.set(select, html); }
  select.value = valor;
  select.disabled = quantas < 1;
};

function renderLocal() {
  // O valor guarda o estado junto: nomes de cidade podem se repetir entre estados.
  const cidades = locaisDosPlanos(S.plans.filter((p) => p.ativo !== false))
    .flatMap((l) => l.cidades.map((c) => [`${l.uf}|${c}`, c, l.uf]))
    .sort((a, b) => a[1].localeCompare(b[1], "pt-BR") || a[2].localeCompare(b[2]));
  const atual = `${S.uf}|${S.municipio}`;
  const existe = cidades.some(([v]) => v === atual);
  // Enquanto os planos carregam a lista está vazia: a cidade padrão só cai se não existir de verdade.
  if (S.loaded && !existe) { S.uf = ""; S.municipio = ""; }
  const html = `<option value="" data-icone="todos">Todas as cidades</option><optgroup label="Cidades">${cidades.map(([v, c, uf]) => `<option value="${esc(v)}" data-selo="${esc(uf)}">${esc(c)}</option>`).join("")}</optgroup>`;
  trocarOpcoes($("#municipio"), html, existe ? atual : "", cidades.length);
  $("#limpar-local").disabled = !S.municipio && !$("#cliente").value && !$("#fone").value;
}

// Plano fora da área sai da cotação junto com o cartão, para não ir na proposta por engano.
function aplicarLocal() {
  const fora = todosEscolhidos().filter((p) => !vendidoEm(p, S.uf, S.municipio));
  S.selected = S.selected.filter((id) => !fora.some((p) => p.id === id));
  render();
  if (fora.length) toast(fora.length === 1 ? `${fora[0].nome} saiu da cotação: não é comercializado nesse local` : `${fora.length} planos saíram da cotação: não são comercializados nesse local`);
}

/* ---------- administradora e entidade ---------- */
// O mesmo plano de pessoa física pode ter várias tabelas (cadastros com o mesmo nome): uma por administradora, ou
// uma por entidade da mesma administradora, cada uma com o seu preço. Na cotação ele é um cartão só: ao selecionar,
// o corretor escolhe a administradora e a entidade numa janela, e só então aparecem os valores daquela tabela.
function variantesDe(p) {
  if (p.categoria !== "PF") return [p];
  const v = S.plans.filter((x) => x.categoria === "PF" && x.ativo !== false && vendidoEm(x, S.uf, S.municipio) && chaveAdesao(x) === chaveAdesao(p));
  return v.length ? v : [p];
}
const varianteEscolhida = (p) => variantesDe(p).find((v) => S.selected.includes(v.id)) ?? null;
// Há o que escolher: mais de uma administradora, ou mais de uma entidade.
const exigeEscolha = (p) => { const v = variantesDe(p); return v.length > 1 || adesaoDoPlano(v[0]).entidades.length > 1; };

let escolha = null;
const nomeAdm = (v) => adesaoDoPlano(v).administradora || "Administradora não informada";
// Opções de entidade da administradora: cada uma aponta para a tabela (cadastro) que tem aquela entidade.
// A mesma administradora pode ter uma tabela por entidade, cada uma com o seu preço.
function opcoesDeEntidade(adm) {
  return escolha.variantes.flatMap((v, i) => {
    if (nomeAdm(v) !== adm) return [];
    const { entidades } = adesaoDoPlano(v);
    return entidades.length ? entidades.map((e) => ({ valor: `${i}|${e.sigla}`, texto: nomeDaEntidade(e) })) : [{ valor: `${i}|`, texto: "" }];
  });
}
function abrirEscolhaAdesao(p) {
  const variantes = variantesDe(p);
  const atual = variantes.find((v) => S.selected.includes(v.id)) ?? variantes[0];
  escolha = { variantes };
  $("#adesao-escolha-sub").textContent = p.nome;
  const adms = [...new Set(variantes.map(nomeAdm))];
  const adm = $("#ae-adm");
  adm.innerHTML = adms.map((a) => `<option value="${esc(a)}">${esc(a)}</option>`).join("");
  adm.value = nomeAdm(atual);
  adm.disabled = adms.length < 2;
  preencherEntidades(S.selected.includes(atual.id) ? `${variantes.indexOf(atual)}|${S.over[atual.id]?.entidade ?? ""}` : "");
  $("#adesao-escolha").showModal();
}
function preencherEntidades(valor) {
  const opcoes = opcoesDeEntidade($("#ae-adm").value);
  const comEntidade = opcoes.filter((o) => o.texto);
  const ent = $("#ae-ent");
  ent.innerHTML = comEntidade.length
    ? `${opcoes.length > 1 ? `<option value="">Escolha a entidade do titular</option>` : ""}${comEntidade.map((o) => `<option value="${esc(o.valor)}">${esc(o.texto)}</option>`).join("")}`
    : `<option value="${esc(opcoes[0]?.valor ?? "")}">Nenhuma entidade cadastrada para esta administradora</option>`;
  ent.value = opcoes.some((o) => o.valor === valor) ? valor : opcoes.length === 1 ? opcoes[0].valor : "";
  ent.disabled = opcoes.length < 2;
  $("#ae-aviso").textContent = "";
}
function confirmarEscolha(e) {
  e.preventDefault();
  if (!escolha) return;
  const valor = $("#ae-ent").value;
  if (!valor) { $("#ae-aviso").textContent = "Escolha a entidade do titular para ver os valores."; return; }
  const [i, ...resto] = valor.split("|");
  const v = escolha.variantes[Number(i)];
  if (!v) return;
  const ids = escolha.variantes.map((x) => x.id);
  S.selected = [...S.selected.filter((id) => !ids.includes(id)), v.id];
  S.over[v.id] = { ...S.over[v.id], entidade: resto.join("|") };
  escolha = null;
  $("#adesao-escolha").close();
  render();
}
function iniciarEscolhaAdesao() {
  const dlg = $("#adesao-escolha");
  $("#adesao-escolha-form").onsubmit = confirmarEscolha;
  dlg.querySelectorAll("[data-fechar]").forEach((b) => (b.onclick = () => dlg.close()));
  // O aviso de fechamento pode chegar depois de a janela já ter reaberto para outro plano: só limpa se fechou mesmo.
  dlg.addEventListener("close", () => { if (!dlg.open) escolha = null; });
  $("#ae-adm").addEventListener("change", () => preencherEntidades(""));
}

/* ---------- planos ---------- */
// Filtro da lista de planos: busca no nome e no subtítulo e escolha da operadora. Só esconde cartões; a seleção fica.
const filtroPlanos = { texto: "", operadora: "" };
const normal = (s) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const NOMES_OPERADORAS = { AMIL: "Amil", UNIMED: "Unimed", PLAM: "PLAM", PLAMEDH: "Plamedh", HAPVIDA: "Hapvida", AURORA: "Aurora Saúde", EVO: "EVO Saúde" };
function operadoraDe(p) {
  if (/^sul\s?america/.test(normal(p.nome))) return "SulAmérica";
  const primeira = String(p.nome || "").trim().split(/\s+/)[0].toUpperCase();
  return NOMES_OPERADORAS[primeira] || primeira.charAt(0) + primeira.slice(1).toLowerCase();
}
function passaNoFiltro(p) {
  if (filtroPlanos.operadora && operadoraDe(p) !== filtroPlanos.operadora) return false;
  const alvo = normal(`${p.nome} ${p.subtitulo}`);
  return normal(filtroPlanos.texto).split(/\s+/).filter(Boolean).every((t) => alvo.includes(t));
}
function limparFiltroPlanos() {
  filtroPlanos.texto = "";
  filtroPlanos.operadora = "";
  $("#busca-plano").value = "";
  renderPlans();
}
function renderFiltroPlanos(list) {
  const operadoras = [...new Set(list.map(operadoraDe))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  if (!operadoras.includes(filtroPlanos.operadora)) filtroPlanos.operadora = "";
  const sel = $("#operadora-plano");
  const opcoes = `<option value="" data-icone="todos">Todas as operadoras</option><optgroup label="Operadoras">${operadoras.map((o) => `<option value="${esc(o)}" data-selo="${list.filter((p) => operadoraDe(p) === o).length}">${esc(o)}</option>`).join("")}</optgroup>`;
  if (sel.dataset.opcoes !== opcoes) { sel.innerHTML = opcoes; sel.dataset.opcoes = opcoes; }
  sel.value = filtroPlanos.operadora;
  // Com poucos planos o filtro não ajuda: fica escondido.
  $("#filtro-planos").hidden = list.length < 6 && !filtroPlanos.texto && !filtroPlanos.operadora;
}

// Plano fora do tamanho de grupo que aceita, ou sem valor para alguma faixa marcada, sai da proposta, para não ir sem preço.
function tirarForaDoGrupo() {
  const fora = todosEscolhidos().filter((p) => limiteDoPreco(prices(p)));
  if (!fora.length) return;
  S.selected = S.selected.filter((id) => !fora.some((p) => p.id === id));
  const n = totalVidas(S.vidas), grupo = `${n} ${n === 1 ? "vida" : "vidas"}`;
  const v = prices(fora[0]);
  toast(fora.length === 1 ? `${fora[0].nome} saiu da cotação: ${v.soFaixas ? `é só para ${v.soFaixas}` : v.semAdulto ? "não cota só menores de 18 anos" : `não aceita grupos de ${grupo}`}` : `${fora.length} planos saíram da cotação: não aceitam estes beneficiários`);
}

// Planos da mesma linha ("AMIL PRATA 30%", "AMIL PRATA 30% MEI", "AMIL PRATA PARCIAL"...) ficam num cartão só,
// que abre as opções ao clicar. SUFIXOS, operadoraEmLinha e linhaDoPlano ficam em calculo.js:
// a tela Documentos usa os mesmos cartões.
// "ESPECIAL 100 RC" vira "Especial 100 RC": siglas e números ficam como estão.
const nomeDoProduto = (s) => s.toLowerCase().split(/\s+/).map((w, i) => (/\d|^r[c\d]$/.test(w) ? w.toUpperCase() : i > 0 && /^(de|da|do|e)$/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(" ");
const gruposAbertos = new Set();
const eMei = (p) => [...String(p.nome || "").matchAll(SUFIXOS)].some((m) => m[1].toUpperCase() === "MEI");
function rotuloDaOpcao(p) {
  const operadora = operadoraEmLinha(p);
  if (operadora) return esc(nomeDoProduto(String(p.nome).replace(operadora.prefixo, "")));
  const tokens = [...String(p.nome || "").matchAll(SUFIXOS)].map((m) => m[1].toUpperCase());
  const copart = tokens.filter((t) => t !== "MEI").map((t) => (t === "PARCIAL" ? "Coparticipação parcial" : `Coparticipação ${t}`)).join(" · ");
  // Sem sufixo, o subtítulo diz qual é a opção (ex.: "Coparticipação total").
  const texto = copart || (tokens.length ? "" : String(p.subtitulo || "").split(" – ")[0] || p.nome);
  // O "· MEI" desce inteiro para a linha de baixo quando não cabe.
  return `${esc(texto)}${tokens.includes("MEI") ? ` <span class="nw">· MEI</span>` : ""}`;
}

// Valores que não quebram no meio: se faltar espaço, o apartamento desce inteiro.
const valor = (rotulo, n) => `<span class="nw">${rotulo} R$ ${brl(n) || "—"}</span>`;
// Plano só de apartamento (ou só de enfermaria) mostra apenas o valor que tem.
const valores = (enf, apto) => (enf == null && apto != null ? valor("Apto", apto) : apto == null && enf != null ? valor("Enf.", enf) : `${valor("Enf.", enf)} · ${valor("Apto", apto)}`);

// O título vem em HTML pronto (opção de uma linha) ou é o nome do plano.
function cartaoDoPlano(rep, titulo = esc(rep.nome)) {
  // Com uma variante escolhida, o cartão mostra os valores dela e a administradora e a entidade.
  const escolhida = varianteEscolhida(rep);
  const p = escolhida ?? rep;
  const v = prices(p);
  const pendente = !escolhida && exigeEscolha(rep);
  const a = adesaoDoPlano(p, S.over);
  const adesao = escolhida && (a.administradora || a.entidade) ? `<span>${esc([a.administradora, a.entidade && nomeDaEntidade(a.entidade)].filter(Boolean).join(" · "))}</span>` : "";
  const semArea = S.uf && !lerArea(p.areaComercializacao).estados.length ? `<span>Área de comercialização não informada</span>` : "";
  const limite = limiteDoPreco(v);
  if (limite) {
    return `<button class="plan" aria-pressed="false" aria-disabled="true" data-id="${esc(p.id)}" data-limite="${esc(limite)}"><b>${titulo}</b><span>${limite}</span>${semArea}</button>`;
  }
  const grupo = v.tabelaVidas && !pendente ? `<span>Preço de ${esc(v.tabelaVidas)}</span>` : "";
  const pr = pendente ? (totalVidas(S.vidas) ? "Escolha a administradora e a entidade para ver os valores" : "Informe os beneficiários")
    : v.porFaixa ? valores(v.enf, v.apto)
    : hasFaixas(p) && !totalVidas(S.vidas) ? "Tabela por faixa etária: informe os beneficiários"
    : v.enf || v.apto ? valores(v.enf, v.apto) : "Valores sob consulta";
  // Plano com IOF (ex.: SulAmérica PME): o total com IOF é o que o cliente paga.
  const enfIof = !pendente && comIof(p.iof, v.enf), aptoIof = !pendente && comIof(p.iof, v.apto);
  const iof = enfIof || aptoIof ? `<span class="com-iof">Com IOF (${percentual(p.iof)}): ${valores(enfIof ? enfIof.total : null, aptoIof ? aptoIof.total : null)}</span>` : "";
  return `<button class="plan" aria-pressed="${!!escolhida}" aria-disabled="${!totalVidas(S.vidas)}" data-id="${esc(rep.id)}"><b>${titulo}</b><span>${pr}</span>${iof}${grupo}${adesao}${semArea}</button>`;
}

// Resumo da linha: quantas opções, o menor preço e quantas já estão na proposta.
// Linha sem beneficiários informados, ou em que nenhuma opção aceita o tamanho do grupo (ex.: Amil PME com 1 vida),
// fica apagada e fechada, como os outros cartões.
function limiteDaLinha(planos) {
  if (!totalVidas(S.vidas)) return "Informe a faixa etária dos beneficiários";
  const precos = planos.map(prices);
  if (!precos.every(limiteDoPreco)) return "";
  return limiteDoPreco(precos[0]);
}

// O título e o detalhe do cartão podem ser outros que o nome da linha (ex.: as tabelas da SulAmérica PME).
function cartaoDaLinha(nome, planos, aberto, { titulo = esc(nome), detalhe = "" } = {}) {
  const comValor = planos.map((p) => varianteEscolhida(p) ?? (exigeEscolha(p) ? null : p)).filter(Boolean);
  const precos = comValor.map(prices).filter((v) => v.porFaixa && !limiteDoPreco(v));
  const menor = (k) => { const x = precos.map((v) => v[k]).filter((n) => n != null); return x.length ? Math.min(...x) : null; };
  const limite = limiteDoPreco(planos.map(prices).find(limiteDoPreco) ?? {});
  const resumo = !totalVidas(S.vidas) ? "Informe os beneficiários para ver os valores"
    // Linha só de apartamento (ex.: Platinum) não mostra enfermaria.
    : precos.length ? `A partir de ${[menor("enf") != null && valor("Enf.", menor("enf")), menor("apto") != null && valor("Apto", menor("apto"))].filter(Boolean).join(" · ")}`
    : limite ? limite
    : planos.some(exigeEscolha) ? "escolha a administradora e a entidade para ver os valores" : "Valores sob consulta";
  const tabela = precos.find((v) => v.tabelaVidas)?.tabelaVidas;
  const marcados = planos.filter((p) => varianteEscolhida(p)).length;
  const fora = limiteDaLinha(planos);
  return `<button type="button" class="plan plan-linha" aria-expanded="${aberto}" aria-pressed="${marcados > 0}"${fora ? ` aria-disabled="true" data-limite="${esc(fora)}"` : ""} data-linha="${esc(nome)}"><b>${titulo}</b>${detalhe}<span>${planos.length} opções · ${resumo}</span>${tabela ? `<span>Preço de ${esc(tabela)}</span>` : ""}${marcados ? `<span class="na-proposta">${marcados} na proposta</span>` : ""}</button>`;
}

// SulAmérica PME (tabela MG-TM): as opções seguem a tabela da operadora. Primeiro a tabela (contratação, fidelidade
// e coparticipação), depois o produto. O nome diz tudo: "SULAMÉRICA EXECUTIVO R1 PME 30% 24 MESES".
const TABELA_SULAMERICA = /^SUL\s?AM[ÉE]RICA\s+(.+?)\s+(PME|FLEX|MEI)(\s+30%)?\s+(12|24)\s+MESES$/i;
const CONTRATACAO_SULAMERICA = {
  PME: { nome: "PME", detalhe: ["Compulsória", "Não MEI"] },
  FLEX: { nome: "Flex", detalhe: ["Não MEI"] },
  MEI: { nome: "Empresário Individual", detalhe: ["MEI"] },
};
function tabelaSulamerica(p) {
  const m = p.categoria === "CNPJ" && String(p.nome || "").trim().match(TABELA_SULAMERICA);
  if (!m) return null;
  const contratacao = m[2].toUpperCase(), copart = !!m[3], meses = Number(m[4]);
  const c = CONTRATACAO_SULAMERICA[contratacao];
  return {
    chave: `${meses}|${copart ? "30" : "0"}|${contratacao}`,
    // Na ordem da tabela: 12 meses antes de 24, sem coparticipação antes de com, e PME, Flex e MEI.
    ordem: meses * 100 + (copart ? 10 : 0) + Object.keys(CONTRATACAO_SULAMERICA).indexOf(contratacao),
    meses, produto: nomeDoProduto(m[1]),
    titulo: `MG-TM | ${c.nome} | ${meses} Meses`,
    detalhe: [...c.detalhe.slice(0, 1), copart ? "Coparticipação 30%" : "Sem coparticipação", ...c.detalhe.slice(1)].join(" · "),
  };
}
const ehSulamericaPme = (planos) => planos.length > 1 && planos.every(tabelaSulamerica);
const TITULO_SULAMERICA_PME = "SulAmérica Seguro Saúde – MG|TM";

function opcoesSulamericaPme(nome, planos, buscando) {
  const tabelas = new Map();
  for (const p of planos) {
    const t = tabelaSulamerica(p);
    if (!tabelas.has(t.chave)) tabelas.set(t.chave, { ...t, planos: [] });
    tabelas.get(t.chave).planos.push(p);
  }
  const cartao = (t) => {
    const chave = `${nome}|${t.chave}`;
    const aberto = !limiteDaLinha(t.planos) && (buscando || gruposAbertos.has(chave));
    const acomodacao = (p) => (p.faixasEnf ?? []).some((x) => x != null) ? "Enfermaria e Apartamento" : "Apartamento";
    const produtos = t.planos.map((p) => cartaoDoPlano(p, `${esc(tabelaSulamerica(p).produto)}<small>${acomodacao(p)}</small>`)).join("");
    return cartaoDaLinha(chave, t.planos, aberto, { titulo: esc(t.titulo), detalhe: `<span class="tabela-detalhe">${esc(t.detalhe)}</span>` })
      + (aberto ? `<div class="opcoes-plano" role="group" aria-label="Produtos de ${esc(t.titulo)}"><div class="opcoes-grade">${produtos}</div></div>` : "");
  };
  const ordenadas = [...tabelas.values()].sort((a, b) => a.ordem - b.ordem);
  const secoes = [...new Set(ordenadas.map((t) => t.meses))].map((meses) =>
    `<div class="opcoes-secao"><div class="opcoes-titulo">Fidelidade de ${meses} meses</div><div class="opcoes-grade">${ordenadas.filter((t) => t.meses === meses).map(cartao).join("")}</div></div>`);
  return `<div class="opcoes-plano" role="group" aria-label="Tabelas de ${TITULO_SULAMERICA_PME}">${secoes.join("")}</div>`;
}

// Com opções para MEI, as demais empresas ficam numa linha e as de MEI em outra.
function opcoesDaLinha(nome, planos, buscando = false) {
  if (ehSulamericaPme(planos)) return opcoesSulamericaPme(nome, planos, buscando);
  const mei = planos.filter(eMei), demais = planos.filter((p) => !eMei(p));
  const secao = (titulo, lista) => `<div class="opcoes-secao"><div class="opcoes-titulo">${titulo}</div><div class="opcoes-grade">${lista.map((p) => cartaoDoPlano(p, rotuloDaOpcao(p))).join("")}</div></div>`;
  const corpo = mei.length && demais.length ? secao("Demais empresas", demais) + secao("MEI", mei)
    : `<div class="opcoes-grade">${planos.map((p) => cartaoDoPlano(p, rotuloDaOpcao(p))).join("")}</div>`;
  return `<div class="opcoes-plano" role="group" aria-label="Opções de ${esc(nome)}">${corpo}</div>`;
}

// Operadoras com a ordem das categorias definida pela corretora; as demais ficam em ordem alfabética.
const CATEGORIAS = {
  AMIL: ["PRATA", "OURO", "PLATINUM R1", "PLATINUM R2"],
  UNIMED: ["PLENO", "UDIPLAN", "PONTUAL", "UNIPLAN"],
};
const categoriaDo = (nome) => {
  const n = normal(nome).toUpperCase();
  const operadora = Object.keys(CATEGORIAS).find((o) => n.startsWith(`${o} `));
  if (!operadora) return null;
  const i = CATEGORIAS[operadora].findIndex((c) => n.startsWith(`${operadora} ${c}`));
  return { operadora, posicao: i < 0 ? CATEGORIAS[operadora].length : i };
};
function compararCartoes(a, b) {
  const ca = categoriaDo(a), cb = categoriaDo(b);
  if (ca && cb && ca.operadora === cb.operadora && ca.posicao !== cb.posicao) return ca.posicao - cb.posicao;
  return a.localeCompare(b, "pt-BR", { numeric: true, sensitivity: "base" });
}

function renderPlans() {
  const box = $("#plans");
  tirarForaDoGrupo();
  if (!S.loaded) { box.innerHTML = `<div class="status">${S.dbErr ? esc(S.dbErr) : "Carregando planos…"}</div>`; return; }
  const doTipo = S.plans.filter((p) => p.categoria === S.tipo && p.ativo !== false);
  const nomeTipo = S.tipo === "PF" ? "para pessoa física" : "CNPJ";
  if (!doTipo.length) { box.innerHTML = `<div class="status">Nenhum plano ${nomeTipo} cadastrado. Adicione na tela <b>Tabelas de Valores</b>.</div>`; return; }
  const naArea = doTipo.filter((p) => vendidoEm(p, S.uf, S.municipio));
  renderFiltroPlanos(naArea);
  $("#contagem-planos").textContent = "";
  if (!naArea.length) { box.innerHTML = `<div class="status">Nenhum plano ${nomeTipo} comercializado em ${esc(S.municipio)}.</div>`; return; }
  const list = naArea.filter(passaNoFiltro).filter((p, i, l) => l.findIndex((x) => chaveAdesao(x) === chaveAdesao(p)) === i);
  if (list.length !== naArea.length) $("#contagem-planos").textContent = `${list.length} de ${naArea.length} planos`;
  if (!list.length) {
    box.innerHTML = `<div class="status">Nenhum plano encontrado com esse filtro. <button type="button" class="btn btn-limpar compacto" id="limpar-filtro-planos" title="Limpar o filtro de planos"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21"/><path d="M22 21H7"/><path d="m5 11 9 9"/></svg><span>Limpar filtro</span></button></div>`;
    $("#limpar-filtro-planos").onclick = limparFiltroPlanos;
    return;
  }
  // Agrupa os planos da mesma linha.
  const linhas = new Map();
  for (const p of list) {
    const nome = linhaDoPlano(p);
    if (!linhas.has(nome)) linhas.set(nome, []);
    linhas.get(nome).push(p);
  }
  // Com uma busca digitada, as linhas já vêm abertas para mostrar o que foi achado.
  const buscando = !!filtroPlanos.texto.trim();
  // Cartões em ordem alfabética pelo nome que aparece; na Amil e na Unimed, pela categoria (ver CATEGORIAS).
  // Dentro da linha, as opções seguem a ordem do cadastro.
  const nomeDoCartao = ([nome, planos]) => (planos.length === 1 ? planos[0].nome : nome);
  const ordenadas = [...linhas].sort((a, b) => compararCartoes(nomeDoCartao(a), nomeDoCartao(b)));
  box.innerHTML = ordenadas.map(([nome, planos]) => {
    if (planos.length === 1) return cartaoDoPlano(planos[0]);
    const aberto = !limiteDaLinha(planos) && (buscando || gruposAbertos.has(nome));
    const titulo = ehSulamericaPme(planos) ? { titulo: esc(TITULO_SULAMERICA_PME) } : {};
    return cartaoDaLinha(nome, planos, aberto, titulo)
      + (aberto ? opcoesDaLinha(nome, planos, buscando) : "");
  }).join("");
  box.querySelectorAll(".plan-linha").forEach((b) => (b.onclick = () => {
    if (!totalVidas(S.vidas)) { toast("Informe a faixa etária dos beneficiários antes de marcar o plano"); return; }
    if (b.dataset.limite) { toast(`${b.dataset.limite}: ajuste os beneficiários para ver as opções`); return; }
    const nome = b.dataset.linha;
    if (gruposAbertos.has(nome)) gruposAbertos.delete(nome); else gruposAbertos.add(nome);
    renderPlans();
  }));
  box.querySelectorAll(".plan[data-id]").forEach((b) => (b.onclick = () => {
    if (!totalVidas(S.vidas)) { toast("Informe a faixa etária dos beneficiários antes de marcar o plano"); return; }
    if (b.dataset.limite) { toast(`${b.dataset.limite}: ajuste os beneficiários para escolher este plano`); return; }
    const p = S.plans.find((x) => x.id === b.dataset.id);
    const ids = variantesDe(p).map((v) => v.id);
    if (ids.some((id) => S.selected.includes(id))) { S.selected = S.selected.filter((id) => !ids.includes(id)); render(); return; }
    if (exigeEscolha(p)) { abrirEscolhaAdesao(p); return; }
    S.selected = [...S.selected, p.id];
    render();
  }));
}

// Sem valor: o plano não tem essa acomodação (ex.: SulAmérica Especial só apartamento) ou falta preencher alguma faixa.
const semValor = (faixas, fixo) => ((faixas ?? []).some((x) => x != null) || fixo != null ? "falta valor" : "Não oferece");

// Abaixo do total: o IOF e o total com IOF, que é o que o cliente paga.
function comIofTexto(p, total) {
  const x = comIof(p.iof, total);
  return x ? `<small class="com-iof">+ IOF ${percentual(p.iof)} (R$ ${brl(x.valor)}): <b>R$ ${brl(x.total)}</b></small>` : "";
}

function renderSel() {
  const box = $("#sel"), items = todosEscolhidos();
  if (!items.length) { box.innerHTML = ""; return; }
  const tv = totalVidas(S.vidas);
  // Com os dois tipos marcados, cada plano diz o seu.
  const misturados = new Set(items.map((p) => p.categoria)).size > 1;
  const tipoDe = (p) => {
    // O aviso é só para o corretor: sem rede na cidade, a proposta sai sem essa seção.
    const semRede = S.municipio && !redeDaCidade(p, S.municipio).length ? `Sem rede cadastrada em ${esc(S.municipio)} · ` : "";
    return `${misturados ? `${p.categoria === "CNPJ" ? "CNPJ" : "Pessoa física"} · ` : ""}${semRede}`;
  };
  // Plano com várias colunas de carência: o corretor escolhe qual vai na proposta.
  const escolhaCarencia = (p) => {
    const colunas = colunasDeCarencia(p.carenciaTabela);
    if (!colunas.length) return "";
    const atual = S.over[p.id]?.carencia ?? 0;
    return `<div class="field car"><label for="car-${esc(p.id)}">Carência na proposta</label><select id="car-${esc(p.id)}" data-car="1">
      <option value="0"${atual ? "" : " selected"}>Todas as tabelas (o cliente escolhe)</option>
      ${colunas.map((c, i) => `<option value="${i + 1}"${atual === i + 1 ? " selected" : ""}>${esc(c)}</option>`).join("")}</select></div>`;
  };
  // Plano por adesão: a administradora e a entidade escolhidas, com o botão para trocar.
  const escolhaAdesao = (p) => {
    const { administradora, entidades, entidade } = adesaoDoPlano(p, S.over);
    if (!administradora && !entidades.length) return "";
    const partes = [administradora && `Administradora <b>${esc(administradora)}</b>`, entidade && `Entidade <b>${esc(entidade.sigla)}</b>${entidade.publico ? ` – ${esc(entidade.publico)}` : ""}`,
      !entidades.length && `<span class="adesao-sem">entidade não cadastrada em Tabelas de Valores</span>`].filter(Boolean);
    const trocar = exigeEscolha(p) ? `<button type="button" class="btn compacto" data-adesao="1">Trocar</button>` : "";
    return `<div class="adesao-plano"><span class="adesao-adm">${partes.join(" · ")}</span>${trocar}</div>`;
  };
  box.innerHTML = `<div class="note">Valores desta cotação:</div>` + items.map((p) => {
    const v = prices(p);
    const remover = `<button class="iconbtn" title="Tirar da proposta" aria-label="Tirar ${esc(p.nome)} da proposta" data-rm="1">×</button>`;
    // Cotação antiga ou entidade apagada: os valores só aparecem depois de escolher a entidade.
    if (esperaEntidade(p)) return `<div class="selitem" data-id="${esc(p.id)}"><div class="name">${esc(p.nome)}<small>${tipoDe(p)}${esc(p.subtitulo || "")}</small></div>
      <div class="adesao-falta"><button type="button" class="btn primary compacto" data-adesao="1">Escolher administradora e entidade</button></div>${remover}</div>`;
    if (v.porFaixa) return `<div class="selitem" data-id="${esc(p.id)}"><div class="name">${esc(p.nome)}<small>${tipoDe(p)}${esc(p.subtitulo || "")} · ${tv} ${tv === 1 ? "vida" : "vidas"}</small></div>
      <div class="tot"><small>Enfermaria total</small>${v.enf != null ? "R$ " + brl(v.enf) : semValor(p.faixasEnf, p.enfermaria)}${comIofTexto(p, v.enf)}</div>
      <div class="tot"><small>Apartamento total</small>${v.apto != null ? "R$ " + brl(v.apto) : semValor(p.faixasApto, p.apartamento)}${comIofTexto(p, v.apto)}</div>
      ${remover}${escolhaAdesao(p)}${escolhaCarencia(p)}</div>`;
    return `<div class="selitem" data-id="${esc(p.id)}"><div class="name">${esc(p.nome)}<small>${tipoDe(p)}${esc(p.subtitulo || "")}</small></div>
      <div class="field"><label for="enf-${esc(p.id)}">Enfermaria R$</label><input class="money" type="text" inputmode="decimal" id="enf-${esc(p.id)}" data-k="enf" value="${brl(v.enf)}"></div>
      <div class="field"><label for="apto-${esc(p.id)}">Apartamento R$</label><input class="money" type="text" inputmode="decimal" id="apto-${esc(p.id)}" data-k="apto" value="${brl(v.apto)}"></div>
      ${remover}${escolhaAdesao(p)}${escolhaCarencia(p)}</div>`;
  }).join("");
  box.querySelectorAll(".selitem").forEach((row) => {
    const id = row.dataset.id;
    row.querySelectorAll("input").forEach((inp) => inp.addEventListener("change", () => {
      S.over[id] = S.over[id] || {};
      S.over[id][inp.dataset.k] = parseBRL(inp.value);
      inp.value = brl(S.over[id][inp.dataset.k]);
      render();
    }));
    const adesao = row.querySelector("[data-adesao]");
    if (adesao) adesao.onclick = () => abrirEscolhaAdesao(S.plans.find((x) => x.id === id));
    const car = row.querySelector("[data-car]");
    if (car) car.onchange = () => {
      S.over[id] = S.over[id] || {};
      if (Number(car.value)) S.over[id].carencia = Number(car.value);
      else delete S.over[id].carencia;
      render();
    };
    row.querySelector("[data-rm]").onclick = () => { S.selected = S.selected.filter((x) => x !== id); render(); };
  });
}

/* ---------- mensagem ---------- */
// O texto da mensagem é sempre o montado a partir da cotação.
let lastAuto = "";
const currentMsg = () => lastAuto;

function paintChat(msg) {
  const chat = $("#chat");
  if (!msg) { chat.innerHTML = `<div class="empty">Escolha um ou mais planos para ver a mensagem aqui.</div>`; return; }
  const hh = new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  let h = `<div class="bubble">${waHtml(msg)}<span class="meta">${hh} ✓✓</span></div>`;
  for (const u of cardUrls) h += `<div class="bubble img"><img src="${u}" alt="Imagem da proposta"><span class="meta">${hh} ✓✓</span></div>`;
  chat.innerHTML = h;
}

function dadosCotacao(mensagem) {
  return {
    fone: normFone($("#fone").value), cliente: nomeCliente(), tipo: S.tipo, uf: S.uf, municipio: S.municipio, vidas: [...S.vidas],
    idades: textoDosNascimentos(S.nascimentos, hojeLocal()),
    over: JSON.parse(JSON.stringify(S.over)),
    planos: planosEscolhidos().map((p) => { const v = prices(p); return { id: p.id, nome: p.nome, enf: v.enf ?? null, apto: v.apto ?? null }; }),
    mensagem,
  };
}

/* ---------- histórico automático ---------- */
// Toda cotação vai para o histórico sozinha. Enquanto ela é montada, o mesmo registro é atualizado,
// para cada plano marcado ou letra digitada não virar uma cotação nova.
const auto = { id: null, fone: "", assinatura: "", timer: null, fila: Promise.resolve(false) };

// Só vai para o histórico com nome, WhatsApp completo e um plano com valor.
const podeSalvar = (d) => !!d.cliente && !problemaNoCliente(d.fone) && d.planos.some((p) => p.enf != null || p.apto != null);
const AVISO_SEM_DADOS = "Preencha o nome e o WhatsApp do cliente para salvar no histórico";

function salvar() {
  clearTimeout(auto.timer);
  auto.timer = null;
  const dados = dadosCotacao(currentMsg());
  // Com visualização, a pessoa simula, mas nada vai para o histórico.
  if (!pode("cotacao", "editar") || !podeSalvar(dados)) return Promise.resolve(false);
  const assinatura = JSON.stringify(dados);
  auto.fila = auto.fila.then(async () => {
    if (assinatura === auto.assinatura) return true;
    // Número trocado é outro cliente: a cotação anterior fica como está.
    if (auto.fone && dados.fone !== auto.fone) auto.id = null;
    const salva = await saveQuote(dados, auto.id);
    if (!salva) return false;
    auto.id = salva.id;
    auto.fone = dados.fone;
    auto.assinatura = assinatura;
    return true;
  });
  return auto.fila;
}

function agendarSalvar() {
  clearTimeout(auto.timer);
  auto.timer = setTimeout(salvar, 800);
}

// Para quem vai recarregar a página não perder a última alteração.
const salvarCotacaoPendente = () => (auto.timer ? salvar() : auto.fila);

// Volta a tela ao estado de quando a página abre, guardando antes o que faltava salvar.
export async function novaCotacao() {
  await salvarCotacaoPendente();
  if ($("#visor").open) $("#visor").close();
  S.tipo = "PF";
  for (const b of $("#tipo").children) b.setAttribute("aria-pressed", b.dataset.t === "PF");
  S.uf = "MG";
  S.municipio = "Uberlândia";
  S.selected = [];
  S.over = {};
  S.vidas = Array(10).fill(0);
  S.nascimentos = [];
  pedidoDoSite = null;
  $("#cliente").value = "";
  $("#fone").value = "";
  auto.id = null;
  auto.fone = "";
  S.recomecarHistorico = true;
  render();
  renderHistCli();
  scrollTo(0, 0);
  $("#cliente").focus();
}

// Pedido feito na página do site: começa uma cotação nova com os dados que o cliente informou; faltam só os planos.
// rota: a do lead ("/api/posts/leads" ou "/api/site"), para corrigir nele o telefone digitado errado.
let pedidoDoSite = null;
export async function abrirPedidoDoSite(p, rota) {
  await novaCotacao();
  S.tipo = p.tipo;
  for (const b of $("#tipo").children) b.setAttribute("aria-pressed", b.dataset.t === S.tipo);
  $("#cliente").value = p.cliente;
  $("#fone").value = fmtFone(p.fone);
  for (const data of p.nascimentos) {
    const lido = lerNascimento(data, hojeLocal());
    if (lido.erro) continue;
    S.nascimentos.push({ iso: lido.iso, faixa: lido.faixa });
    S.vidas[lido.faixa]++;
  }
  // Cidade que não está na lista dos planos: mostra todas, e o recado diz qual foi pedida.
  S.uf = p.uf;
  S.municipio = p.uf ? p.municipio : "";
  pedidoDoSite = { ...p, rota };
  S.recomecarHistorico = true;
  show("cotacao");
  render();
  renderHistCli();
  scrollTo({ top: 0, behavior: "auto" });
  document.activeElement?.blur();
}
// O que o cliente pediu e não tem campo na cotação. Some quando o telefone muda: já é outro cliente. Se o nome continua o
// mesmo, o telefone é que foi corrigido: oferece corrigir também no lead, senão a venda não aparece nele.
async function corrigirNoLead(fone) {
  try {
    const { pedido } = await api(`${pedidoDoSite.rota}/${encodeURIComponent(pedidoDoSite.id)}/dados`, { metodo: "PUT", json: { fone } });
    pedidoDoSite = { ...pedidoDoSite, ...pedido };
    avisoCentral("Telefone corrigido no lead");
  } catch (e) {
    toast(e.message, "erro");
  }
  renderPedidoDoSite();
}
function renderPedidoDoSite() {
  const box = $("#cot-site"), fone = normFone($("#fone").value), p = pedidoDoSite && mesmoFone(fone, pedidoDoSite.fone) ? pedidoDoSite : null;
  const trocou = !p && pedidoDoSite?.rota && !problemaNoFone(fone) && normalizar($("#cliente").value.trim()) === normalizar(pedidoDoSite.cliente);
  box.hidden = !p && !trocou;
  if (trocou) {
    box.innerHTML = `<span>O lead de <b>${esc(pedidoDoSite.cliente)}</b> está com outro telefone: ${esc(fmtFone(pedidoDoSite.fone))}.</span><button type="button" class="btn">Corrigir no lead</button>`;
    box.querySelector("button").onclick = (e) => { e.target.disabled = true; corrigirNoLead(fone); };
  }
  if (!p) return;
  const itens = [["Cidade", p.uf ? "" : `${p.municipio} (fora da lista)`], ["Empresa", p.empresa], ["CNPJ", fmtCnpj(p.cnpj)], ["Quarto", p.acomodacao], ["Profissão", p.profissao], ["Hospital ou operadora", p.preferencia]].filter(([, v]) => v);
  box.innerHTML = `<b>Pedido do site</b>${itens.map(([n, v]) => `<span>${n}: <b>${esc(v)}</b></span>`).join("")}`;
}

// O que está na tela vira o ponto de partida: só uma alteração a partir daqui cria outra cotação.
function recomecarHistorico() {
  clearTimeout(auto.timer);
  auto.timer = null;
  auto.id = null;
  auto.fone = "";
  auto.assinatura = JSON.stringify(dadosCotacao(currentMsg()));
}

/* ---------- imagens ---------- */
// Cada plano tem a imagem da proposta e, quando tem tabela de coparticipação ou de carências, uma segunda
// imagem só com elas (m.tabelas), mais estreita para ficar legível no celular.
const LAYOUT_TABELAS = { largura: 1080, alturaMinima: 200 };
let cardUrls = [], cards = [], cardSeq = 0;
// Todas as imagens na ordem da tela: proposta e tabelas de cada plano. É a lista da janela ampliada.
let imagens = [];
const comTabelas = (lista) => lista.flatMap((m) => (m.tabelas ? [m, m.tabelas] : [m]));
const soltarUrls = (lista) => comTabelas(lista).forEach((m) => URL.revokeObjectURL(m.url));

function figuraDaImagem(m, i) {
  const tabelas = m.tipo === "tabelas";
  const botoes = !pode("cotacao", "editar") ? ""
    : tabelas ? `<button class="btn primary" data-cp="${i}">Copiar e baixar</button>`
      : `<button class="btn primary" data-cp="${i}">Copiar e baixar</button><button class="btn" data-pdf="${i}">Baixar PDF</button>`;
  const rotulo = tabelas ? `as tabelas de ${m.p.nome}` : `a proposta de ${m.p.nome}`;
  return `<figure${tabelas ? ` class="so-tabelas"` : ""}><button type="button" class="imgs-abrir" data-ver="${i}" title="Clique para ampliar" aria-label="Ampliar ${esc(rotulo)}"><img src="${m.url}" alt=""></button><figcaption title="${esc(m.rotulo)}">${esc(m.rotulo)}</figcaption>${botoes}</figure>`;
}

async function renderCards() {
  const seq = ++cardSeq, items = planosEscolhidos(), box = $("#imgs");
  if (!items.length) {
    box.innerHTML = `<div class="note">As imagens aparecem quando você escolhe um plano.</div>`;
    soltarUrls(cards);
    cardUrls = [];
    cards = [];
    imagens = [];
    paintChat(currentMsg());
    return;
  }
  const made = [];
  try {
    const { paginas } = await api("/api/propostas/previa", {
      metodo: "POST",
      json: { planos: items.map((p) => p.id), vidas: S.vidas, over: S.over, cliente: nomeCliente(), opts: opcoes(), municipio: S.municipio },
    });
    for (const [i, p] of items.entries()) {
      if (seq !== cardSeq) break;
      const blob = await paginaParaPng(paginas[i].html);
      const card = { p, tipo: "proposta", titulo: `Proposta ${p.nome}`, rotulo: p.nome, blob, url: URL.createObjectURL(blob) };
      made.push(card);
      if (paginas[i].tabelas && seq === cardSeq) {
        const tb = await paginaParaPng(paginas[i].tabelas, LAYOUT_TABELAS);
        card.tabelas = { p, tipo: "tabelas", titulo: `Coparticipação e carências ${p.nome}`, rotulo: `Tabelas · ${p.nome}`, blob: tb, url: URL.createObjectURL(tb) };
      }
    }
  } catch (e) {
    console.error("Falha ao gerar a imagem:", e);
    soltarUrls(made);
    if (seq === cardSeq) box.innerHTML = `<div class="status">Não consegui gerar a imagem: ${esc(e.message)}</div>`;
    return;
  }
  if (seq !== cardSeq) { soltarUrls(made); return; }
  soltarUrls(cards);
  cards = made;
  imagens = comTabelas(made);
  cardUrls = made.map((m) => m.url);
  box.innerHTML = imagens.map(figuraDaImagem).join("");
  box.querySelectorAll("[data-ver]").forEach((b) => (b.onclick = () => abrirVisor(+b.dataset.ver)));
  box.querySelectorAll("[data-pdf]").forEach((b) => (b.onclick = () => savePdf(imagens[+b.dataset.pdf], b)));
  box.querySelectorAll("[data-cp]").forEach((b) => (b.onclick = () => copyCard(imagens[+b.dataset.cp])));
  // Se as imagens forem refeitas com a janela aberta, ela acompanha.
  if ($("#visor").open) { if (imagens.length) pintarVisor(); else $("#visor").close(); }
  paintChat(currentMsg());
}

/* ---------- imagem ampliada ---------- */
let visorIndice = 0;
function pintarVisor() {
  visorIndice = Math.min(visorIndice, imagens.length - 1);
  const m = imagens[visorIndice];
  $("#visor-titulo").textContent = m.rotulo;
  $("#visor-img").src = m.url;
  $("#visor-img").alt = m.titulo;
  $("#visor-conta").textContent = imagens.length > 1 ? `${visorIndice + 1} de ${imagens.length}` : "";
  $("#visor-ant").hidden = $("#visor-prox").hidden = imagens.length < 2;
  $("#visor-corpo").scrollTo(0, 0);
}
function abrirVisor(i) {
  visorIndice = i;
  pintarVisor();
  $("#visor").showModal();
}
function passarVisor(passo) {
  if (imagens.length < 2) return;
  visorIndice = (visorIndice + passo + imagens.length) % imagens.length;
  pintarVisor();
}
function definirZoom(ligado) {
  $("#visor-corpo").classList.toggle("zoom", ligado);
  $("#visor-corpo").scrollTo(0, 0);
  $("#visor-zoom").textContent = ligado ? "Ajustar à tela" : "Ampliar";
  $("#visor-zoom").setAttribute("aria-pressed", ligado);
}
function iniciarVisor() {
  const visor = $("#visor");
  const alternarZoom = () => definirZoom(!$("#visor-corpo").classList.contains("zoom"));
  $("#visor-zoom").onclick = alternarZoom;
  $("#visor-img").onclick = alternarZoom;
  $("#visor-fechar").onclick = () => visor.close();
  $("#visor-ant").onclick = () => passarVisor(-1);
  $("#visor-prox").onclick = () => passarVisor(1);
  $("#visor-copiar").onclick = () => copyCard(imagens[visorIndice]);
  $("#visor-pdf").onclick = (e) => savePdf(imagens[visorIndice], e.currentTarget);
  // Clique fora da imagem, no fundo escuro, fecha.
  visor.onclick = (e) => { if (e.target === visor) visor.close(); };
  visor.onkeydown = (e) => {
    if (e.key === "ArrowLeft") passarVisor(-1);
    if (e.key === "ArrowRight") passarVisor(1);
  };
  visor.onclose = () => definirZoom(false);
}

const fileName = (m, extensao = "png") => `${m.titulo.replace(/[\\/:*?"<>|]/g, "")}${nomeCliente() ? " - " + nomeCliente().replace(/[\\/:*?"<>|]/g, "") : ""}.${extensao}`;

function baixarArquivo(url, nome) {
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  return salvar();
}

function saveCard(m) {
  return baixarArquivo(m.url, fileName(m));
}

async function savePdf(m, botao) {
  botao.disabled = true;
  try {
    const url = URL.createObjectURL(await imagemParaPdf(m.blob, m.paginas));
    baixarArquivo(url, fileName(m, "pdf"));
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  } catch (e) {
    console.error("Falha ao gerar o PDF:", e);
    toast("Não consegui gerar o PDF: tente de novo", "erro");
  } finally {
    botao.disabled = false;
  }
}

export const AVISO_SEM_COPIA = "O navegador só copia imagem em endereço com HTTPS: ela foi baixada. Arraste o arquivo para a conversa";

export async function copiarImagem(m) {
  try {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": m.blob })]);
    return true;
  } catch (e) {
    console.error("Falha ao copiar a imagem:", e);
    return false;
  }
}

async function copyCard(m) {
  // A cópia vem antes, enquanto o clique ainda vale para o navegador. Em endereço sem HTTPS ela é recusada.
  const copiou = await copiarImagem(m);
  const salvou = await saveCard(m);
  if (!copiou) toast(AVISO_SEM_COPIA, "erro");
  else toast(salvou ? "Imagem copiada, baixada e salva no histórico: cole no WhatsApp" : `Imagem copiada e baixada. ${AVISO_SEM_DADOS}`, salvou ? "sucesso" : "aviso");
}

// O link do WhatsApp só leva texto. As imagens vão à parte: o navegador copia uma imagem por vez, então cada
// uma tem os próprios botões de copiar e baixar.
function abrirWhatsApp() {
  if (!currentMsg()) { toast("Escolha um plano primeiro"); return; }
  window.open(linkConversaDireta(normFone($("#fone").value), currentMsg(), navigator.userAgent), "_blank", "noopener");
  salvar();
  toast(cards.length > 1 ? "Conversa aberta com o texto: copie ou baixe cada imagem nos botões para enviar" : "Conversa aberta com o texto: copie ou baixe a imagem no botão para enviar", "sucesso");
}

/* ---------- link da proposta ---------- */
// Em endereço http, como o da VPS, o navegador não oferece a área de transferência moderna.
export async function copiarTexto(texto) {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {
    const campo = document.createElement("textarea");
    campo.value = texto;
    campo.style.cssText = "position:fixed;opacity:0";
    document.body.append(campo);
    campo.select();
    const ok = document.execCommand("copy");
    campo.remove();
    return ok;
  }
}

// O link leva à página com o botão de aceite. Ele fica visível, caso o navegador recuse a cópia.
async function copiarLink() {
  if (!planosEscolhidos().length) { toast("Escolha um plano primeiro"); return; }
  const caixa = $("#links-gerados");
  let texto, links;
  try {
    // Salva a cotação antes, para o link ficar ligado a ela: ao excluí-la do histórico, o link sai junto.
    await salvar();
    // Pedir de novo é seguro: a mesma proposta devolve o mesmo link. Uma falha passageira não chega à pessoa.
    ({ links } = await comNovaTentativa(() => api("/api/propostas", {
      metodo: "POST",
      json: { planos: planosEscolhidos().map((p) => p.id), vidas: S.vidas, over: S.over, cliente: nomeCliente(), fone: normFone($("#fone").value), opts: opcoes(), municipio: S.municipio, cotacaoId: auto.id },
    })));
    texto = textoDosLinks(links);
  } catch (e) {
    toast(e.message, "erro");
    return;
  }
  // Cada link com o próprio botão de copiar (copia só o endereço).
  caixa.innerHTML = links.map((l, i) => `<div class="link-gerado"><div>${links.length > 1 ? `<b>${esc(l.nome)}</b>` : ""}<span>${esc(l.url)}</span></div><button type="button" class="btn" data-copiar-link="${i}">Copiar</button></div>`).join("");
  caixa.querySelectorAll("[data-copiar-link]").forEach((b) => (b.onclick = async () => {
    const l = links[+b.dataset.copiarLink];
    if (await copiarTexto(l.url)) toast(`Link de ${l.nome} copiado: cole na conversa do cliente`, "sucesso");
    else toast("O navegador bloqueou a cópia: selecione o link e copie", "erro");
  }));
  caixa.hidden = false;
  // Com várias propostas o botão é "Mostrar links": os links só ficam à vista, um por plano, sem copiar.
  if (links.length > 1) {
    caixa.scrollIntoView({ block: "nearest", behavior: "smooth" });
    if (S.linkLocal) toast("Estes links só abrem neste computador: preencha PUBLIC_URL no .env", "aviso");
    return;
  }
  if (await copiarTexto(texto)) toast(S.linkLocal ? "Link copiado, mas ele só abre neste computador: preencha PUBLIC_URL no .env" : "Link copiado: cole na conversa do cliente", S.linkLocal ? "aviso" : "sucesso");
  else toast("O navegador bloqueou a cópia: selecione o link abaixo dos botões", "erro");
}

/* ---------- render ---------- */
let cardTimer;
export function renderCotacao() {
  // Sem beneficiários não há o que cotar: zerar as faixas também desmarca os planos.
  if (S.selected.length && !totalVidas(S.vidas)) {
    S.selected = [];
    toast("Planos desmarcados: informe a faixa etária dos beneficiários");
  }
  renderLocal();
  renderPedidoDoSite();
  renderFaixas();
  renderPlans();
  renderSel();
  const nome = nomeCliente();
  $("#pv-nome").textContent = nome || "Cliente";
  $("#av").textContent = (nome[0] || "?").toUpperCase();
  lastAuto = buildMsg({ items: planosEscolhidos(), vidas: S.vidas, over: S.over, nome, corretor: corretor(), opts: opcoes(), cidade: S.municipio });
  $("#links-gerados").hidden = true;
  $("#copiar-link").textContent = planosEscolhidos().length > 1 ? "Mostrar links" : "Copiar link";
  $("#comparar").hidden = planosEscolhidos().length < 2 || !pode("cotacao", "editar");
  $("#limpar-planos").disabled = !S.selected.length;
  paintChat(lastAuto);
  if (S.recomecarHistorico) {
    S.recomecarHistorico = false;
    recomecarHistorico();
  } else {
    agendarSalvar();
  }
  // A primeira imagem leva alguns segundos: sem imagem na tela ainda, avisa que está sendo gerada.
  if (planosEscolhidos().length && !$("#imgs figure")) $("#imgs").innerHTML = `<div class="note" role="status">Gerando a imagem da proposta…</div>`;
  clearTimeout(cardTimer);
  cardTimer = setTimeout(renderCards, 250);
}

export function iniciarCotacao() {
  travarFone($("#fone"));
  iniciarVisor();
  iniciarEscolhaAdesao();
  $("#tipo").onclick = (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    S.tipo = b.dataset.t;
    for (const x of $("#tipo").children) x.setAttribute("aria-pressed", x === b);
    // Os planos marcados continuam ao trocar de tipo, para comparar pessoa física com CNPJ.
    render();
  };
  $("#municipio").addEventListener("change", () => {
    [S.uf = "", S.municipio = ""] = $("#municipio").value ? $("#municipio").value.split("|") : [];
    aplicarLocal();
  });
  $("#limpar-local").onclick = () => {
    S.uf = "";
    S.municipio = "";
    $("#cliente").value = "";
    $("#fone").value = "";
    // Dados apagados são o começo de outra cotação, e a anterior fica no histórico como estava.
    S.recomecarHistorico = true;
    filtroPlanos.texto = "";
    filtroPlanos.operadora = "";
    $("#busca-plano").value = "";
    render();
    renderHistCli();
  };
  $("#limpar-planos").onclick = () => { S.selected = []; render(); };
  $("#busca-plano").addEventListener("input", (e) => { filtroPlanos.texto = e.target.value; renderPlans(); });
  $("#operadora-plano").addEventListener("change", (e) => { filtroPlanos.operadora = e.target.value; renderPlans(); });
  for (const id of ["cliente", "fone"]) $("#" + id).addEventListener("input", render);
  $("#limpar-vidas").onclick = () => { S.vidas = Array(10).fill(0); S.nascimentos = []; render(); };
  iniciarNascimentos();

  $("#copy").onclick = async () => {
    if (!currentMsg()) { toast("Escolha um plano primeiro"); return; }
    const t = currentMsg();
    // Em endereço http, como o da VPS, o navegador não oferece a área de transferência moderna:
    // copiarTexto usa a cópia antiga, que funciona ali. Só se as duas falharem o texto fica selecionado.
    if (await copiarTexto(t)) {
      const ok = await salvar();
      toast(ok ? "Mensagem copiada e salva no histórico" : `Mensagem copiada. ${AVISO_SEM_DADOS}`, ok ? "sucesso" : "aviso");
    } else {
      toast("O navegador bloqueou a cópia: tente de novo ou use Abrir no WhatsApp", "erro");
      salvar();
    }
  };
  $("#copiar-link").onclick = copiarLink;
  $("#comparar").onclick = () => abrirComparativo(
    planosEscolhidos(),
    { vidas: S.vidas, over: S.over, cliente: nomeCliente(), opts: opcoes(), municipio: S.municipio },
    { copiar: copyCard, baixarPdf: savePdf },
  );
  $("#wa").addEventListener("click", (e) => { e.preventDefault(); abrirWhatsApp(); });
  $("#fone").addEventListener("input", () => {
    const f = normFone($("#fone").value);
    if (f.length >= 10 && !nomeCliente()) {
      const h = S.hist.find((x) => x.fone === f && x.cliente);
      if (h) { $("#cliente").value = h.cliente; render(); }
    }
    renderHistCli();
  });
}
