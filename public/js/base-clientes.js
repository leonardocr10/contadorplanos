// Tela "Base de Clientes" (só administradores): nome e telefone cadastrados à mão, que recebem a mensagem automática pelo
// WhatsApp do administrador. O envio é o mesmo do Resgate (Evolution API, no servidor), com mensagem e ritmo próprios.
import { fmtFone, normFone } from "./calculo.js";
import { $, api, avisoCentral, eAdmin, esc, toast } from "./estado.js";
import { linkConversaDireta, waHtml } from "./mensagem.js";
import { normalizar } from "./filtro-select.js";
import { travarFone } from "./fone.js";
import { lerClientesDaPlanilha, planejarImportacao } from "./ler-planilha.js";
import { criarConexaoWhatsApp } from "./conexao-whatsapp.js";
import { confirmar, abrirJanelaDaGrade, janelaDaGrade, botaoIcone, cabecalho, desenharCards, desenharPaginacao, guardarPorPagina, lerPorPagina, ordenarPor, paginar, proximaOrdem } from "./grade.js";

const SITUACOES = [
  { chave: "pendente", rotulo: "Na fila", classe: "st-neg" },
  { chave: "enviado", rotulo: "Enviada", classe: "st-ok" },
  { chave: "incerto", rotulo: "Conferir envio", classe: "st-neg" },
  { chave: "erro", rotulo: "Não enviada", classe: "st-off" },
  { chave: "cancelado", rotulo: "Cancelada", classe: "st-env" },
];
const situacao = (s) => SITUACOES.find((x) => x.chave === s) ?? SITUACOES[0];
const diaHora = (iso) => { try { return new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }); } catch { return ""; } };
const quantosClientes = (n) => `${n} ${n === 1 ? "cliente" : "clientes"}`;

let dados = null, erro = null, aberto = "", editando = "";
const CHAVE_POR_PAGINA = "cotador.clientes.porPagina";
let filtro = "todos", pagina = 1, ordem = { campo: "cliente", dir: "asc" }, porPagina = lerPorPagina(CHAVE_POR_PAGINA);

const whatsapp = criarConexaoWhatsApp({
  prefixo: "cli", rota: "/api/clientes",
  semServidor: "O envio automático ainda não foi ligado no servidor. Você já pode cadastrar os clientes; as mensagens começam a sair quando a Evolution API for configurada.",
  conectado: () => (dados?.ativo ? "As mensagens da fila saem sozinhas." : "O envio automático está desligado."),
  desconectado: "Conecte o seu número para as mensagens da fila saírem sozinhas.",
});

export async function carregarBaseClientes({ comWhatsApp = false } = {}) {
  if (!eAdmin()) return;
  try {
    dados = await api("/api/clientes");
    erro = null;
  } catch (e) {
    erro = e.message;
  }
  render();
  if (comWhatsApp) await whatsapp.verificar();
}

/* ---------- cadastro ---------- */
function editar(c) {
  editando = c?.id ?? "";
  $("#cli-nome").value = c?.cliente ?? "";
  $("#cli-fone").value = c ? fmtFone(c.fone) : "";
  $("#cli-cadastrar").textContent = c ? "Salvar alterações" : "Cadastrar cliente";
  $("#cli-cancelar-edicao").hidden = !c;
  if (c) { $("#cli-form").scrollIntoView({ block: "center" }); $("#cli-nome").focus(); }
}

async function salvarCliente(e) {
  e.preventDefault();
  const cliente = $("#cli-nome").value.trim(), fone = normFone($("#cli-fone").value);
  if (!cliente) { toast("Informe o nome do cliente.", "erro"); $("#cli-nome").focus(); return; }
  if (fone.length < 10) { toast("Informe o telefone do cliente com DDD.", "erro"); $("#cli-fone").focus(); return; }
  const botao = $("#cli-cadastrar"), id = editando;
  botao.disabled = true;
  try {
    await api(id ? `/api/clientes/${encodeURIComponent(id)}` : "/api/clientes", { metodo: id ? "PUT" : "POST", json: { cliente, fone } });
    editar(null);
    await carregarBaseClientes();
    avisoCentral(id ? "Cliente alterado com sucesso" : "Cliente cadastrado com sucesso");
    $("#cli-nome").focus();
  } catch (falha) {
    toast(falha.message, "erro");
  } finally {
    botao.disabled = false;
  }
}

/* ---------- importar planilha ---------- */
const MAX_PLANILHA = 10 * 1024 * 1024;
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

// Lê a planilha, mostra o que vai entrar e só grava depois da confirmação.
async function importarPlanilha() {
  const campo = $("#cli-arquivo"), arquivo = campo.files[0], botao = $("#cli-importar");
  campo.value = "";
  if (!arquivo || !dados) return;
  if (arquivo.size > MAX_PLANILHA) { toast("A planilha é grande demais. O limite é 10 MB.", "erro"); return; }
  botao.disabled = true;
  try {
    const { clientes, invalidas, repetidas } = await lerClientesDaPlanilha(await arquivo.arrayBuffer(), arquivo.name);
    const { novos, nomes, fones, iguais } = planejarImportacao(dados.itens, clientes);
    const atualizar = nomes.length + fones.length;
    const exemplos = (lista, mostrar) => lista.slice(0, 3).map(mostrar).join("<br>") + (lista.length > 3 ? "<br>…" : "");
    const avisos = [
      iguais ? `${plural(iguais, "cliente já está", "clientes já estão")} na base sem nenhuma mudança.` : "",
      repetidas ? `${plural(repetidas, "linha repete", "linhas repetem")} um telefone da própria planilha; vale o nome da última.` : "",
      invalidas.length ? `${plural(invalidas.length, "linha ficou", "linhas ficaram")} de fora, sem nome ou sem telefone com DDD: ${invalidas.slice(0, 10).join(", ")}${invalidas.length > 10 ? "…" : ""}.` : "",
    ].filter(Boolean);
    if (!novos.length && !atualizar) { toast(["Nada para importar ou atualizar nesta planilha.", ...avisos].join(" ")); return; }
    const texto = [
      `Planilha <b>${esc(arquivo.name)}</b>`,
      novos.length ? `<b>${plural(novos.length, "cliente novo", "clientes novos")}:</b><br>${exemplos(novos, (c) => `${esc(c.cliente)} · ${esc(fmtFone(c.fone))}`)}` : "",
      nomes.length ? `<b>${plural(nomes.length, "cliente já cadastrado muda", "clientes já cadastrados mudam")} de nome</b> (mesmo telefone):<br>${exemplos(nomes, (c) => `${esc(c.antes)} → ${esc(c.cliente)}`)}` : "",
      fones.length ? `<b>${plural(fones.length, "cliente já cadastrado muda", "clientes já cadastrados mudam")} de telefone</b> (mesmo nome):<br>${exemplos(fones, (c) => `${esc(c.cliente)}: ${esc(fmtFone(c.antes))} → ${esc(fmtFone(c.fone))}`)}` : "",
      ...avisos,
      dados.ativo && novos.length ? `<b>O envio automático está ligado:</b> ${novos.length === 1 ? "o cliente novo vai" : "os clientes novos vão"} receber a mensagem salva.` : "",
    ].filter(Boolean).join("<br><br>");
    if (!(await confirmar({ titulo: "Importar planilha?", texto, botao: novos.length ? "Importar" : "Atualizar" }))) return;
    const r = await api("/api/clientes/importar", { metodo: "POST", json: { clientes } });
    editar(null);
    await carregarBaseClientes();
    avisoCentral([r.novos ? plural(r.novos, "cliente importado", "clientes importados") : "", r.atualizados ? plural(r.atualizados, "cliente atualizado", "clientes atualizados") : ""].filter(Boolean).join(" e "));
  } catch (e) {
    toast(e.message, "erro");
  } finally {
    botao.disabled = false;
  }
}

/* ---------- mensagem e regras ---------- */
async function salvarConfig(json, aviso) {
  try {
    Object.assign(dados, await api("/api/clientes/config", { metodo: "PUT", json }));
    whatsapp.desenhar();
    render();
    avisoCentral(aviso);
    return true;
  } catch (e) {
    toast(`Não deu para salvar: ${e.message}`, "erro");
    return false;
  }
}

async function salvarMensagem() {
  const campo = $("#cli-mensagem");
  if (await salvarConfig({ mensagem: campo.value.trim() }, "Mensagem salva com sucesso")) delete campo.dataset.alterado;
}

// Liga com a mensagem que está salva: texto digitado e não salvo não sairia, então a tela pede para salvar antes.
async function ligarOuDesligar() {
  const chave = $("#cli-ativo"), ligar = chave.checked;
  if (ligar) {
    const recusar = (texto) => { chave.checked = false; toast(texto, "erro"); $("#cli-mensagem").focus(); };
    if ($("#cli-mensagem").dataset.alterado) return recusar("Salve a mensagem antes de ligar o envio automático.");
    if (!dados.mensagem) return recusar("Escreva e salve a mensagem antes de ligar o envio automático.");
    const n = dados.itens.filter((c) => c.status === "pendente").length;
    if (n && !(await confirmar({ titulo: "Ligar o envio automático?", texto: `${quantosClientes(n)} na fila ${n === 1 ? "vai" : "vão"} receber a mensagem salva, pelo seu WhatsApp, no ritmo das regras de envio.`, botao: "Ligar o envio" }))) {
      chave.checked = false;
      return;
    }
  }
  if (!(await salvarConfig({ ativo: ligar }, ligar ? "Envio automático ligado" : "Envio automático desligado"))) chave.checked = dados.ativo;
}

const PARAMETROS = [
  { chave: "limite", campo: "#cli-limite", faixa: (r) => [r.limiteMin, r.limiteMax], nome: "as mensagens por dia" },
  { chave: "intervaloMin", campo: "#cli-int-min", faixa: (r) => [r.intervaloMin, r.intervaloMax], nome: "o intervalo mínimo" },
  { chave: "intervaloMax", campo: "#cli-int-max", faixa: (r) => [r.intervaloMin, r.intervaloMax], nome: "o intervalo máximo" },
];

async function salvarRegras() {
  const json = {};
  for (const p of PARAMETROS) {
    const [min, max] = p.faixa(dados.regras), texto = $(p.campo).value.trim(), valor = Number(texto);
    if (!/^\d+$/.test(texto) || valor < min || valor > max) {
      toast(`Informe ${p.nome} de ${min} a ${max}.`, "erro");
      $(p.campo).focus();
      return;
    }
    json[p.chave] = valor;
  }
  if (json.intervaloMin > json.intervaloMax) { toast("O intervalo mínimo não pode ser maior que o máximo.", "erro"); return; }
  document.activeElement?.blur();
  await salvarConfig(json, "Regras de envio salvas");
}

async function reenviarTodos() {
  const n = dados.itens.filter((c) => c.status === "enviado").length;
  if (!n) return;
  if ($("#cli-mensagem").dataset.alterado) { toast("Salve a mensagem nova antes de enviar de novo.", "erro"); return; }
  if (!(await confirmar({ titulo: "Enviar de novo para todos?", texto: `${quantosClientes(n)} que já ${n === 1 ? "recebeu" : "receberam"} uma mensagem ${n === 1 ? "volta" : "voltam"} para a fila e ${n === 1 ? "recebe" : "recebem"} o texto salvo agora.`, botao: "Colocar na fila" }))) return;
  try {
    const { quantos } = await api("/api/clientes/reenviar", { metodo: "POST" });
    await carregarBaseClientes();
    avisoCentral(`${quantosClientes(quantos)} de volta na fila`);
  } catch (e) {
    toast(e.message, "erro");
  }
}

/* ---------- grade ---------- */
const COLUNAS = [
  { campo: "cliente", rotulo: "Cliente", valor: (c) => normalizar(c.cliente) },
  { campo: "fone", rotulo: "Telefone", valor: (c) => c.fone },
  { campo: "cadastro", rotulo: "Cadastro", valor: (c) => c.criadoEm },
  { campo: "situacao", rotulo: "Situação", valor: (c) => SITUACOES.findIndex((s) => s.chave === c.status) },
  { campo: "envio", rotulo: "Último envio", valor: (c) => c.enviadoEm || "" },
];

function linha(c) {
  const s = situacao(c.status);
  const dica = c.status === "enviado" ? `Enviada em ${diaHora(c.enviadoEm)}` : ["erro", "incerto"].includes(c.status) ? c.erro
    : c.status === "pendente" ? (c.erro ? `Vai tentar de novo. Última falha: ${c.erro}` : "Sai na próxima vez que houver envio") : "Não será enviada";
  const acoes = [
    c.mensagem ? botaoIcone("ver", "Ver a última mensagem", { atributos: "data-ver" }) : "",
    botaoIcone("whatsapp", "Abrir conversa no WhatsApp", { href: linkConversaDireta(c.fone, "", navigator.userAgent) }),
    c.status === "incerto" ? botaoIcone("contato", "Chegou: marcar como enviada", { atributos: 'data-acao="confirmar"' }) : "",
    c.status === "pendente"
      ? botaoIcone("bloquear", "Não enviar para este cliente", { atributos: 'data-acao="cancelar"' })
      : botaoIcone("desfazer", "Colocar na fila de novo", { atributos: 'data-acao="reenviar"' }),
    botaoIcone("editar", "Editar cliente", { atributos: "data-editar" }),
    botaoIcone("excluir", "Excluir da base", { atributos: "data-excluir" }),
  ].join("");
  return `<tr class="grade-linha" data-id="${esc(c.id)}">
      <td><div class="grade-nome" title="${esc(c.cliente)}">${esc(c.cliente)}</div></td>
      <td class="grade-fone">${esc(fmtFone(c.fone))}</td>
      <td class="grade-data">${esc(new Date(c.criadoEm).toLocaleDateString("pt-BR"))}</td>
      <td><span class="pill ${s.classe}" title="${esc(dica)}">${s.rotulo}</span></td>
      <td class="grade-data">${c.enviadoEm ? esc(diaHora(c.enviadoEm)) : "—"}</td>
      <td><div class="grade-acoes">${acoes}</div>${janelaDaGrade(`cli-${c.id}`, `Mensagem para ${c.cliente}`, aberto === c.id ? `<div class="bubble res-previa">${waHtml(c.mensagem)}</div>` : "")}</td>
    </tr>`;
}

const PERGUNTAS = {
  enviado: { titulo: "Enviar de novo?", texto: "Este cliente já recebeu uma mensagem. Ele volta para a fila e recebe o texto salvo agora.", botao: "Colocar na fila" },
  incerto: { titulo: "Enviar de novo?", texto: "Confira antes na conversa do WhatsApp: se a primeira mensagem chegou, o cliente vai receber outra.", botao: "Colocar na fila" },
};
const AVISOS = { cancelar: "Este cliente não vai receber a mensagem", confirmar: "Mensagem marcada como enviada", reenviar: "Cliente de volta na fila" };

async function mudar(c, acao) {
  if (acao === "reenviar" && PERGUNTAS[c.status] && !(await confirmar(PERGUNTAS[c.status]))) return;
  try {
    Object.assign(c, await api(`/api/clientes/${encodeURIComponent(c.id)}`, { metodo: "PATCH", json: { acao } }));
    render();
    avisoCentral(AVISOS[acao]);
  } catch (e) {
    toast(e.message, "erro");
  }
}

async function excluir(c) {
  if (!(await confirmar({ titulo: "Excluir da base?", texto: `<b>${esc(c.cliente)}</b> sai da base de clientes e não recebe mais mensagens desta tela.`, botao: "Excluir", perigo: true }))) return;
  try {
    await api(`/api/clientes/${encodeURIComponent(c.id)}`, { metodo: "DELETE" });
    if (editando === c.id) editar(null);
    await carregarBaseClientes();
    avisoCentral("Cliente excluído da base");
  } catch (e) {
    toast(e.message, "erro");
  }
}

function render() {
  const box = $("#cli-list"), nav = $("#cli-paginacao");
  if (!dados) { box.innerHTML = `<div class="status">${erro ? esc(erro) : "Carregando a base de clientes…"}</div>`; nav.innerHTML = ""; return; }
  const { itens, limite, intervaloMin, intervaloMax, regras: { horario } } = dados;
  const quantos = (chave) => itens.filter((c) => c.status === chave).length;
  // O que a pessoa está digitando não é trocado.
  if (!PARAMETROS.some((p) => document.activeElement === $(p.campo))) for (const p of PARAMETROS) $(p.campo).value = String(dados[p.chave]);
  if (document.activeElement !== $("#cli-mensagem") && !$("#cli-mensagem").dataset.alterado) $("#cli-mensagem").value = dados.mensagem;
  $("#cli-ativo").checked = dados.ativo;
  $("#cli-reenviar-todos").disabled = !quantos("enviado");
  $("#cli-count").textContent = quantosClientes(itens.length);
  const intervalo = intervaloMin === intervaloMax ? intervaloMin : `${intervaloMin} a ${intervaloMax}`;
  $("#cli-regras-resumo").textContent = `Até ${limite} por dia, com ${intervalo} ${intervaloMax === 1 ? "minuto" : "minutos"} entre uma e outra`;
  $("#cli-regras").textContent = `As mensagens saem de segunda a sexta (menos feriados nacionais e Carnaval), das ${horario.inicio}h às ${horario.fim}h (horário de Brasília), até ${limite} por dia e com ${intervalo} ${intervaloMax === 1 ? "minuto" : "minutos"} entre uma e outra. O limite desta tela é separado do limite do Resgate, e os dois usam o mesmo número. Muitas mensagens por dia ou intervalos curtos aumentam o risco de o WhatsApp bloquear o número.`;
  desenharCards($("#cli-cards"), SITUACOES.map((s) => ({ chave: s.chave, rotulo: s.rotulo, qtd: quantos(s.chave) })), filtro, (chave) => { filtro = chave; pagina = 1; render(); });
  const sel = $("#cli-filtro");
  const opcoes = `<option value="todos" data-icone="todos">Todas as situações</option><optgroup label="Situações">${SITUACOES.map((s) => `<option value="${s.chave}" data-selo="${quantos(s.chave)}">${s.rotulo}</option>`).join("")}</optgroup>`;
  if (sel.dataset.opcoes !== opcoes) { sel.innerHTML = opcoes; sel.dataset.opcoes = opcoes; }
  sel.value = filtro;
  $("#cli-por-pagina").value = String(porPagina);
  const q = $("#cli-busca").value.trim(), qn = normalizar(q), qd = q.replace(/\D/g, "");
  $("#cli-limpar").disabled = filtro === "todos" && !q;
  if (!itens.length) {
    box.innerHTML = `<div class="status">Nenhum cliente na base ainda. Cadastre o primeiro acima ou importe uma planilha.</div>`;
    nav.innerHTML = "";
    return;
  }
  const filtrados = itens.filter((c) => (filtro === "todos" || c.status === filtro) && (!q || (qd.length >= 3 && c.fone.includes(qd)) || normalizar(c.cliente).includes(qn)));
  const pag = paginar(ordenarPor(filtrados, COLUNAS, ordem, (a, b) => a.id.localeCompare(b.id)), pagina, porPagina);
  pagina = pag.pagina;
  box.innerHTML = pag.quantos
    ? `<div class="grade-rolagem"><table class="grade-tabela grade-clientes">${cabecalho(COLUNAS, ordem)}<tbody>${pag.itens.map(linha).join("")}</tbody></table></div>`
    : `<div class="status">Nenhum cliente encontrado com esses filtros.</div>`;
  abrirJanelaDaGrade(box, () => { aberto = ""; render(); });
  desenharPaginacao(nav, pag, ["cliente", "clientes"], (p) => { pagina = p; render(); box.scrollIntoView({ block: "nearest" }); });
  const cada = (seletor, fazer) => box.querySelectorAll(seletor).forEach((b) => (b.onclick = () => fazer(itens.find((c) => c.id === b.closest("[data-id]").dataset.id), b)));
  box.querySelectorAll("[data-ordem]").forEach((b) => (b.onclick = () => { ordem = proximaOrdem(ordem, b.dataset.ordem, COLUNAS); pagina = 1; render(); }));
  cada("[data-ver]", (c) => { aberto = c.id; render(); });
  cada("[data-editar]", editar);
  cada("[data-excluir]", excluir);
  cada("[data-acao]", (c, b) => mudar(c, b.dataset.acao));
}

export function iniciarBaseClientes() {
  whatsapp.iniciar();
  travarFone($("#cli-fone"));
  $("#cli-form").onsubmit = salvarCliente;
  $("#cli-cancelar-edicao").onclick = () => editar(null);
  $("#cli-importar").onclick = () => $("#cli-arquivo").click();
  $("#cli-arquivo").onchange = importarPlanilha;
  $("#cli-mensagem").addEventListener("input", () => { $("#cli-mensagem").dataset.alterado = "1"; });
  $("#cli-salvar").onclick = salvarMensagem;
  $("#cli-reenviar-todos").onclick = reenviarTodos;
  $("#cli-ativo").onchange = ligarOuDesligar;
  $("#cli-regras-salvar").onclick = salvarRegras;
  for (const p of PARAMETROS) $(p.campo).addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); salvarRegras(); } });
  $("#cli-busca").addEventListener("input", () => { pagina = 1; render(); });
  $("#cli-filtro").onchange = () => { filtro = $("#cli-filtro").value; pagina = 1; render(); };
  $("#cli-por-pagina").onchange = () => {
    porPagina = Number($("#cli-por-pagina").value) || 10;
    guardarPorPagina(CHAVE_POR_PAGINA, porPagina);
    pagina = 1;
    render();
  };
  $("#cli-limpar").onclick = () => { $("#cli-busca").value = ""; filtro = "todos"; pagina = 1; render(); };
  addEventListener("hashchange", () => { if (location.hash === "#clientes") carregarBaseClientes({ comWhatsApp: true }); });
}
