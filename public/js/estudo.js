// Tela Estudo de Troca: o corretor informa o plano que o cliente tem e o novo, e a imagem do estudo sai pronta, em 3
// modelos, para mandar no WhatsApp. Nada fica salvo: os dados ficam na tela até limpar ou recarregar a página.
import { $, S, api, esc, pode, toast } from "./estado.js";
import { brl, comIof, faixaDe, hasFaixas, lines, normFone, parseBRL, percentual, planPrices, problemaNoFone, redeDaCidade, totalVidas } from "./calculo.js";
import { AVISO_SEM_COPIA, copiarImagem, copiarTexto } from "./cotacao.js";
import { ABRANGENCIAS, ACOMODACOES, CARENCIAS_DO_NOVO, COPARTICIPACOES, MAX_BENEFICIOS, MAX_CUSTOS, MAX_HOSPITAIS, MESES, MODELOS_DO_ESTUDO, custosDaTabela, mensagemDoEstudo } from "./estudo-conta.js";
import { travarFone } from "./fone.js";
import { paginaParaPng } from "./imagem-proposta.js";
import { linkConversaDireta, waHtml } from "./mensagem.js";
import { imagemParaPdf } from "./pdf-imagem.js";
import { chaveDaRede, ehHospital, semCidade } from "./rede-nomes.js";
import { abrirDocumento } from "./visor-documento.js";

const valor = (id) => $(`#est-${id}`).value.trim();
const escrever = (id, texto) => { $(`#est-${id}`).value = texto; };

let modelo = MODELOS_DO_ESTUDO[0].id, hospitais = [], imagem = null, pedido = 0, espera = null;

/* ---------- o que está na tela ---------- */
// "1.480" é mil quatrocentos e oitenta: sem a vírgula, o ponto separa o milhar.
const lerValor = (texto) => parseBRL(/^\D*\d{1,3}(\.\d{3})+\D*$/.test(texto) ? texto.replaceAll(".", "") : texto);
const lerIdades = () => (valor("idades").match(/\d+/g) ?? []).map(Number).filter((n) => n <= 120);
function lerDados() {
  const plano = (l) => ({
    operadora: valor(`${l}-operadora`), plano: valor(`${l}-plano`), valor: lerValor(valor(`${l}-valor`)),
    acomodacao: valor(`${l}-acomodacao`), copart: valor(`${l}-copart`), copartPct: lerValor(valor(`${l}-copart-pct`)), abrangencia: valor(`${l}-abrangencia`),
  });
  return {
    cliente: valor("cliente"), vidas: lerIdades().length,
    atual: { ...plano("a"), reajuste: lerValor(valor("a-reajuste")), mesReajuste: Number(valor("a-mes")) || null },
    novo: { ...plano("n"), taxa: lerValor(valor("n-taxa")), carencia: valor("carencia"), carenciaTexto: valor("carencia-texto") },
    hospitais: hospitais.filter((h) => h.atual || h.novo),
    diferenciais: lines(valor("diferenciais")).slice(0, MAX_BENEFICIOS), custos: lines(valor("custos")).slice(0, MAX_CUSTOS),
    produto: valor("produto"), observacao: valor("observacao"),
  };
}
const oQueFalta = (d) => [
  !d.atual.operadora && "a operadora atual", !d.atual.valor && "a mensalidade atual",
  !d.novo.operadora && "a operadora nova", !d.novo.valor && "a mensalidade nova",
].filter(Boolean);

/* ---------- prévia ---------- */
function soltarImagem() {
  if (imagem) URL.revokeObjectURL(imagem.url);
  imagem = null;
}
const aviso = (texto) => { $("#est-chat").innerHTML = `<div class="empty">${esc(texto)}</div>`; };
function desenharPrevia(mensagem) {
  const hora = `<span class="meta">${new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })} ✓✓</span>`;
  $("#est-chat").innerHTML = `<div class="bubble img"><button type="button" class="imgs-abrir" id="est-ampliar" title="Clique para ampliar" aria-label="Ampliar o estudo"><img src="${imagem.url}" alt="Estudo de troca de plano, modelo ${esc(imagem.nome)}"></button>${hora}</div>
    <div class="bubble">${waHtml(mensagem)}${hora}</div>`;
  $("#est-ampliar").onclick = () => abrirDocumento([{ id: imagem.url, nome: "Estudo de troca de plano", detalhe: imagem.nome, tipo: "image/png", url: imagem.url, urlBaixar: imagem.url }], 0);
}
function liberarBotoes(prontos) {
  for (const b of document.querySelectorAll("#est-acoes button")) b.disabled = !prontos;
}

async function gerar() {
  const dados = lerDados(), falta = oQueFalta(dados), vez = ++pedido, chat = $("#est-chat");
  $("#est-pv-nome").textContent = dados.cliente || "Cliente";
  $("#est-av").textContent = (dados.cliente[0] || "?").toUpperCase();
  liberarBotoes(false);
  if (falta.length) {
    chat.removeAttribute("aria-busy");
    soltarImagem();
    aviso(`Para montar o estudo, falta ${falta.length > 1 ? `${falta.slice(0, -1).join(", ")} e ${falta.at(-1)}` : falta[0]}.`);
    return;
  }
  chat.setAttribute("aria-busy", "true");
  if (!imagem) aviso("Montando o estudo…");
  try {
    const { html, largura, alturaMinima } = await api("/api/estudos/previa", { metodo: "POST", json: { ...dados, modelo } });
    const { blob, quebras } = await paginaParaPng(html, { largura, alturaMinima, comQuebras: true });
    if (vez !== pedido) return;
    soltarImagem();
    // O modelo deitado não tem pontos de quebra: o PDF dele é uma página só, do tamanho da imagem.
    imagem = { blob, url: URL.createObjectURL(blob), nome: MODELOS_DO_ESTUDO.find((m) => m.id === modelo).nome, paginas: { quebras, largura } };
    desenharPrevia(mensagemDoEstudo(dados, S.cor));
    liberarBotoes(true);
  } catch (e) {
    if (vez !== pedido) return;
    console.error("Falha ao gerar o estudo:", e);
    soltarImagem();
    aviso(`Não consegui montar o estudo: ${e.message}`);
  }
  chat.removeAttribute("aria-busy");
}
// Espera a pessoa parar de digitar. Os botões travam já: não dá para enviar uma imagem com os números de antes.
function agendar() {
  liberarBotoes(false);
  // Sem coparticipação não há porcentagem para informar.
  for (const l of ["a", "n"]) $(`#est-${l}-copart-pct`).disabled = valor(`${l}-copart`) === "sem";
  clearTimeout(espera);
  espera = setTimeout(gerar, 450);
}

/* ---------- plano cadastrado: preenche o plano novo ---------- */
const OPERADORAS = [
  [/^PLAMEDH\s*/i, "Plamedh"], [/^PLAM(\s+|$)/i, "PLAM"], [/^AMIL\s*/i, "Amil"], [/^UNIMED BH\s*/i, "Unimed BH"], [/^UNIMED\s*/i, "Unimed Uberlândia"],
  [/^SUL\s?AM[ÉE]RICA\s*/i, "SulAmérica"], [/^AURORA( SA[ÚU]DE)?\s*/i, "Aurora Saúde"], [/^HAPVIDA\s*/i, "Hapvida"], [/^EVO( SA[ÚU]DE)?\s*/i, "EVO Saúde"],
];
const SIGLAS = /^(MEI|PME|KIDS|.{1,2}|.*\d.*)$/i;
const semGritar = (nome) => nome.split(/\s+/).map((p) => (SIGLAS.test(p) ? p : p.charAt(0) + p.slice(1).toLocaleLowerCase("pt-BR"))).join(" ");
function separarNome(p) {
  const achada = OPERADORAS.find(([regra]) => regra.test(p.nome));
  if (!achada) return { operadora: p.nome.split(/\s+/)[0], plano: semGritar(p.nome.split(/\s+/).slice(1).join(" ")) };
  const operadora = achada[1] === "Unimed Uberlândia" && p.cidade && !/^uberl[aâ]ndia$/i.test(p.cidade) ? "Unimed" : achada[1];
  return { operadora, plano: semGritar(p.nome.replace(achada[0], "").trim()) };
}
const planoEscolhido = () => S.plans.find((p) => p.id === $("#est-cadastro").value);
const redeDoPlano = (p) => redeDaCidade(p, "").filter(ehHospital);
function copartDoPlano(p) {
  const texto = `${p.nome} ${p.subtitulo}`;
  if (/sem coparticipa/i.test(texto)) return "sem";
  if (/parcial/i.test(texto)) return "parcial";
  return /coparticipa|copart|\d+%/i.test(texto) || p.copartTexto ? "total" : "";
}
// A porcentagem só vem do cadastro quando é uma só: está no nome do plano ou se repete na tabela toda, menos na
// internação, que costuma ter valor fixo.
function copartPctDoPlano(p) {
  const noNome = `${p.nome} ${p.subtitulo}`.match(/(\d+)\s*%/)?.[1];
  const naTabela = new Set(custosDaTabela(p.copartTabela).filter((c) => !c.startsWith("Internação")).map((c) => c.match(/: (\d+(?:,\d+)?)%/)?.[1] ?? ""));
  return noNome ?? (naTabela.size === 1 ? [...naTabela][0] : "");
}
// O cadastro mistura benefícios com taxas, rede e opcionais pagos: só os benefícios entram.
const NAO_E_BENEFICIO = /taxa|opcional|adicional|obrigat|tabela à parte|cobrad|vencimento|reajuste|laborat|^imagem:|^rede em|^para profissionais|demonstrativ|contratado junto/i;
function beneficiosDoPlano(p) {
  const lista = p.mostrarExtras ? lines(p.extras).map((l) => l.replace(/^[^\p{L}\p{N}(]+/u, "")).filter((l) => l && !NAO_E_BENEFICIO.test(l)) : [];
  if (p.odonto && !lista.some((l) => /odonto|dental/i.test(l))) lista.unshift("12 meses de odontológico incluso");
  return lista.slice(0, MAX_BENEFICIOS).join("\n");
}
const abrangenciaDoPlano = (p) => ABRANGENCIAS.map(([v]) => v).find((v) => new RegExp(v, "i").test(`${p.nome} ${p.subtitulo}`)) ?? "";

// A mensalidade da tabela depende das idades e da acomodação: é refeita quando elas mudam.
function calcularMensalidade() {
  const p = planoEscolhido(), nota = $("#est-cadastro-nota");
  nota.hidden = !p;
  if (!p) return;
  const vidas = Array(10).fill(0);
  for (const idade of lerIdades()) vidas[faixaDe(idade)]++;
  const n = totalVidas(vidas), v = planPrices(p, vidas);
  const sem = hasFaixas(p) && !n ? "Informe as idades dos beneficiários para calcular a mensalidade deste plano."
    : v.minimo ? `Este plano é para grupos a partir de ${v.minimo} vidas.`
      : v.maximo ? `Este plano é para grupos de até ${v.maximo} vidas.`
        : v.soFaixas ? `Este plano é só para ${v.soFaixas}.`
          : v.semAdulto ? "Este plano precisa de alguém de 19 anos ou mais." : "";
  const precos = { enfermaria: v.enf, apartamento: v.apto }, tem = Object.keys(precos).filter((k) => precos[k] != null);
  let escolhida = valor("n-acomodacao");
  if (!sem && !tem.includes(escolhida)) {
    escolhida = tem.length === 1 ? tem[0] : tem.includes(valor("a-acomodacao")) ? valor("a-acomodacao") : "";
    escrever("n-acomodacao", escolhida);
  }
  if (sem || !escolhida) {
    escrever("n-valor", "");
    nota.textContent = sem || (tem.length ? "Escolha a acomodação para calcular a mensalidade." : "Este plano não tem preço na tabela: digite a mensalidade.");
    return;
  }
  const iof = comIof(p.iof, precos[escolhida]);
  escrever("n-valor", brl(iof ? iof.total : precos[escolhida]));
  nota.textContent = [
    `Valor da tabela${n ? ` para ${n} ${n === 1 ? "vida" : "vidas"}` : ""}${iof ? `, já com o IOF de ${percentual(p.iof)}` : ""}.`,
    p.taxa ? `A taxa associativa de R$ ${brl(p.taxa)} não está somada.` : "",
  ].filter(Boolean).join(" ");
}
// Os valores por procedimento mudam com a acomodação (a internação). O que o corretor escreveu não é trocado.
let custosDoCadastro = "";
function preencherCustos(trocouDePlano) {
  const p = planoEscolhido();
  if (!p || (!trocouDePlano && valor("custos") !== custosDoCadastro)) return;
  custosDoCadastro = custosDaTabela(p.copartTabela, valor("n-acomodacao")).join("\n");
  escrever("custos", custosDoCadastro);
}
function usarPlanoCadastrado() {
  const p = planoEscolhido();
  $("#est-rede").innerHTML = p ? [...new Set(redeDoPlano(p).map(semCidade))].map((h) => `<option value="${esc(h)}"></option>`).join("") : "";
  if (p) {
    const { operadora, plano } = separarNome(p);
    escrever("n-operadora", operadora);
    escrever("n-plano", plano);
    escrever("n-copart", copartDoPlano(p));
    escrever("n-copart-pct", copartPctDoPlano(p));
    escrever("produto", "");
    escrever("n-abrangencia", abrangenciaDoPlano(p));
    escrever("diferenciais", beneficiosDoPlano(p));
    const rede = new Set(redeDoPlano(p).map(chaveDaRede));
    if (rede.size) for (const h of hospitais) h.novo = rede.has(chaveDaRede(h.nome));
    desenharHospitais();
  }
  calcularMensalidade();
  preencherCustos(true);
  agendar();
}
// Cadastros com o mesmo nome (uma administradora ou entidade cada um) mostram o que os separa.
let planosNaLista = null;
function desenharPlanos() {
  if (planosNaLista === S.plans) return;
  planosNaLista = S.plans;
  const ativos = S.plans.filter((p) => p.ativo), conta = new Map(), nome = (p) => `${p.nome} · ${p.categoria === "CNPJ" ? "CNPJ" : "Pessoa física"}`;
  for (const p of ativos) conta.set(nome(p), (conta.get(nome(p)) ?? 0) + 1);
  const rotulo = (p) => [nome(p), conta.get(nome(p)) > 1 && [p.administradora, lines(p.entidades).map((l) => l.split(/\s+[–-]\s+/)[0]).slice(0, 2).join(", "), p.cidade].filter(Boolean).join(", ")].filter(Boolean).join(" · ");
  const sel = $("#est-cadastro"), antes = sel.value;
  sel.innerHTML = `<option value="">Digitar os dados</option>${ativos.map((p) => `<option value="${esc(p.id)}">${esc(rotulo(p))}</option>`).join("")}`;
  sel.value = ativos.some((p) => p.id === antes) ? antes : "";
  $("#est-cadastro-campo").hidden = !ativos.length;
}

/* ---------- hospitais ---------- */
function desenharHospitais() {
  const caixa = $("#est-hospitais");
  const chave = (h, i, lado, nome) => `<button type="button" class="est-atende" data-i="${i}" data-lado="${lado}" aria-pressed="${h[lado]}">${nome}</button>`;
  caixa.innerHTML = hospitais.map((h, i) => `<li><span class="est-hosp-nome">${esc(h.nome)}</span>
      <span class="est-hosp-lados" role="group" aria-label="Planos que atendem em ${esc(h.nome)}">${chave(h, i, "atual", "Plano atual")}${chave(h, i, "novo", "Plano novo")}</span>
      <button type="button" class="iconbtn" data-tirar="${i}" aria-label="Tirar ${esc(h.nome)}">×</button>
      ${h.atual || h.novo ? "" : `<span class="note est-hosp-falta">Marque em qual plano ele atende para entrar no estudo.</span>`}</li>`).join("");
  caixa.hidden = !hospitais.length;
  $("#est-hosp-novo").disabled = $("#est-hosp-incluir").disabled = hospitais.length >= MAX_HOSPITAIS;
}
function incluirHospital() {
  const nome = valor("hosp-novo").slice(0, 80);
  if (!nome) { $("#est-hosp-novo").focus(); return; }
  if (hospitais.some((h) => chaveDaRede(h.nome) === chaveDaRede(nome))) { toast("Este hospital já está na lista"); return; }
  const p = planoEscolhido();
  hospitais.push({ nome, atual: false, novo: !!p && redeDoPlano(p).some((h) => chaveDaRede(h) === chaveDaRede(nome)) });
  escrever("hosp-novo", "");
  desenharHospitais();
  if (hospitais.length < MAX_HOSPITAIS) $("#est-hosp-novo").focus();
  agendar();
}

/* ---------- enviar ---------- */
const nomeDoArquivo = (extensao) => `${["Estudo de troca de plano", valor("cliente")].filter(Boolean).join(" - ").replace(/[\\/:*?"<>|]/g, "")}.${extensao}`;
function baixar(url, nome) {
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  document.body.append(a);
  a.click();
  a.remove();
}
async function copiarEBaixar() {
  const { blob, url } = imagem;
  // A cópia vem antes, enquanto o clique ainda vale para o navegador.
  const copiou = await copiarImagem({ blob });
  baixar(url, nomeDoArquivo("png"));
  toast(copiou ? "Imagem copiada e baixada: cole no WhatsApp" : AVISO_SEM_COPIA, copiou ? "sucesso" : "erro");
}
async function baixarPdf(e) {
  const botao = e.currentTarget, { blob, paginas } = imagem;
  botao.disabled = true;
  try {
    const url = URL.createObjectURL(await imagemParaPdf(blob, paginas));
    baixar(url, nomeDoArquivo("pdf"));
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  } catch (erro) {
    console.error("Falha ao gerar o PDF:", erro);
    toast("Não consegui gerar o PDF: tente de novo", "erro");
  }
  botao.disabled = !imagem;
}
async function copiarMensagem() {
  if (await copiarTexto(mensagemDoEstudo(lerDados(), S.cor))) toast("Mensagem copiada: cole na conversa do cliente", "sucesso");
  else toast("O navegador bloqueou a cópia: selecione o texto na prévia e copie", "erro");
}
function abrirWhatsApp() {
  const fone = normFone($("#est-fone").value), problema = fone && problemaNoFone(fone);
  if (problema) { toast(problema, "erro"); $("#est-fone").focus(); return; }
  window.open(linkConversaDireta(fone, mensagemDoEstudo(lerDados(), S.cor), navigator.userAgent), "_blank", "noopener");
  toast("Conversa aberta com o texto: copie ou baixe o estudo no botão para enviar junto", "sucesso");
}

/* ---------- tela ---------- */
function limpar() {
  for (const c of document.querySelectorAll("#v-estudo .stack :is(input,select,textarea)")) c.value = "";
  hospitais = [];
  usarPlanoCadastrado();
  desenharHospitais();
  $("#est-cliente").focus();
}
export function renderEstudo() {
  desenharPlanos();
  $("#est-so-ve").hidden = pode("estudo", "editar");
}
export function iniciarEstudo() {
  const opcoes = (lista, vazio) => `<option value="">${vazio}</option>${lista.map(([v, n]) => `<option value="${v}">${n}</option>`).join("")}`;
  for (const l of ["a", "n"]) {
    $(`#est-${l}-acomodacao`).innerHTML = opcoes(ACOMODACOES, "Não informar");
    $(`#est-${l}-copart`).innerHTML = opcoes(COPARTICIPACOES, "Não informar");
    $(`#est-${l}-abrangencia`).innerHTML = opcoes(ABRANGENCIAS, "Não informar");
  }
  $("#est-a-mes").innerHTML = opcoes(MESES.map((m, i) => [i + 1, m.charAt(0).toUpperCase() + m.slice(1)]), "Não sei");
  $("#est-carencia").innerHTML = opcoes(CARENCIAS_DO_NOVO, "A confirmar");
  $("#est-operadoras").innerHTML = [...new Set([...OPERADORAS.map(([, n]) => n), "Bradesco Saúde", "Unimed"])].sort((a, b) => a.localeCompare(b, "pt-BR")).map((n) => `<option value="${n}"></option>`).join("");
  $("#est-modelos").innerHTML = MODELOS_DO_ESTUDO.map((m) => `<button type="button" data-modelo="${m.id}" title="${m.dica}" aria-pressed="${m.id === modelo}">${m.nome}</button>`).join("");
  travarFone($("#est-fone"));

  const formulario = $("#v-estudo .stack");
  const mudou = (e) => {
    const id = e.target.id;
    // O WhatsApp só serve para abrir a conversa, e o hospital só entra ao incluir.
    if (id === "est-fone" || id === "est-hosp-novo" || id === "est-cadastro") return;
    if (id === "est-idades" || id === "est-n-acomodacao") { calcularMensalidade(); preencherCustos(false); }
    agendar();
  };
  formulario.addEventListener("input", mudou);
  formulario.addEventListener("change", (e) => {
    if (e.target.matches("select")) mudou(e);
    // Ao sair do campo, o valor aparece como foi entendido: "1480" vira "1.480,00".
    if (e.target.matches("[data-dinheiro]")) { const v = lerValor(e.target.value); e.target.value = v == null ? "" : brl(v); }
  });
  $("#est-cadastro").addEventListener("change", usarPlanoCadastrado);
  $("#est-hosp-incluir").onclick = incluirHospital;
  $("#est-hosp-novo").onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); incluirHospital(); } };
  $("#est-hospitais").onclick = (e) => {
    const lado = e.target.closest("[data-lado]"), tirar = e.target.closest("[data-tirar]");
    if (lado) hospitais[+lado.dataset.i][lado.dataset.lado] = lado.getAttribute("aria-pressed") !== "true";
    else if (tirar) hospitais.splice(+tirar.dataset.tirar, 1);
    else return;
    desenharHospitais();
    if (lado) $(`#est-hospitais [data-i="${lado.dataset.i}"][data-lado="${lado.dataset.lado}"]`).focus();
    agendar();
  };
  $("#est-modelos").onclick = (e) => {
    const b = e.target.closest("[data-modelo]");
    if (!b || b.dataset.modelo === modelo) return;
    modelo = b.dataset.modelo;
    for (const x of $("#est-modelos").children) x.setAttribute("aria-pressed", x === b);
    clearTimeout(espera);
    gerar();
  };
  $("#est-limpar").onclick = limpar;
  $("#est-png").onclick = copiarEBaixar;
  $("#est-pdf").onclick = baixarPdf;
  $("#est-copiar").onclick = copiarMensagem;
  $("#est-wa").onclick = abrirWhatsApp;
  desenharHospitais();
  renderEstudo();
  gerar();
}
