// Tela "Resgate": clientes que estão sem cotar há mais dias que o escolhido pelo corretor (padrão: 90), que não fecharam e não estão como Negativa. A mensagem sai sozinha pelo WhatsApp
// de cada vendedor (Evolution API, no servidor); aqui ele conecta o número, ajusta o texto e acompanha os envios.
import { fmtFone } from "./calculo.js";
import { $, api, avisoCentral, esc, pode, toast } from "./estado.js";
import { MENSAGEM_RESGATE_PADRAO, linkConversaDireta, waHtml } from "./mensagem.js";
import { normalizar } from "./filtro-select.js";
import { criarConexaoWhatsApp } from "./conexao-whatsapp.js";
import { confirmar, abrirJanelaDaGrade, janelaDaGrade, botaoIcone, cabecalho, desenharCards, desenharPaginacao, desenharSeletorDeMes, doisNomes, guardarPorPagina, lerPorPagina, mesLocal, ordenarPor, paginar, proximaOrdem } from "./grade.js";

const SITUACOES = [
  { chave: "pendente", rotulo: "Na fila", classe: "st-neg" },
  { chave: "enviado", rotulo: "Enviada", classe: "st-ok" },
  { chave: "incerto", rotulo: "Conferir envio", classe: "st-neg" },
  { chave: "erro", rotulo: "Não enviada", classe: "st-off" },
  { chave: "cancelado", rotulo: "Cancelada", classe: "st-env" },
];
// O filtro tem também "Enviada hoje", a mesma conta do card: só os envios do dia, no horário de Brasília, como o limite por dia.
const OPCOES_SITUACAO = SITUACOES.flatMap((s) => (s.chave === "enviado" ? [{ chave: "enviado_hoje", rotulo: "Enviada hoje" }, s] : [s]));
const diaEmBrasilia = (data) => new Date(data).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
const naSituacao = (r, chave) => (chave === "enviado_hoje" ? r.status === "enviado" && !!r.enviadoEm && diaEmBrasilia(r.enviadoEm) === diaEmBrasilia(Date.now()) : r.status === chave);
const situacao = (s) => SITUACOES.find((x) => x.chave === s) ?? SITUACOES[0];
const dia = (iso) => { try { return new Date(iso).toLocaleDateString("pt-BR"); } catch { return ""; } };
const diaHora = (iso) => { try { return new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }); } catch { return ""; } };

let dados = null, erro = null;
const CHAVE_POR_PAGINA = "cotador.resgate.porPagina";
// Começa em todos os meses: a fila costuma ter cotações de vários, e os cards precisam bater com o número do menu.
let filtro = "todos", mes = "todos", porPagina = lerPorPagina(CHAVE_POR_PAGINA);
const abertos = new Set();

export async function carregarResgate({ comWhatsApp = false, automatico = false } = {}) {
  if (!pode("resgate")) return;
  try {
    dados = await api("/api/resgate", { automatico });
    erro = null;
  } catch (e) {
    erro = e.message;
  }
  renderResgate();
  if (comWhatsApp) await whatsapp.verificar();
}

/* ---------- WhatsApp do vendedor ---------- */
const whatsapp = criarConexaoWhatsApp({
  prefixo: "res", rota: "/api/resgate",
  semServidor: "O envio automático ainda não foi ligado no servidor. A lista acima continua sendo montada; as mensagens começam a sair quando o administrador configurar a Evolution API.",
  conectado: () => (dados?.ativo === false ? "O envio automático está desligado." : "As mensagens da fila saem sozinhas."),
  desconectado: "Conecte o seu número para as mensagens da fila saírem sozinhas.",
});

/* ---------- mensagem ---------- */
async function salvarConfig(json, aviso) {
  try {
    const cfg = await api("/api/resgate/config", { metodo: "PUT", json });
    Object.assign(dados, cfg);
    whatsapp.desenhar();
    avisoCentral(aviso);
  } catch (e) {
    toast(`Não deu para salvar: ${e.message}`, "erro");
  }
}

// Parâmetros do topo: dias sem cotar, mensagens por dia e intervalo entre uma e outra (em minutos).
const PARAMETROS = [
  { chave: "dias", campo: "#res-dias", faixa: (r) => [r.diasMin, r.diasMax], nome: "os dias sem cotar" },
  { chave: "limite", campo: "#res-limite", faixa: (r) => [r.limiteMin, r.limiteMax], nome: "as mensagens por dia" },
  { chave: "intervaloMin", campo: "#res-int-min", faixa: (r) => [r.intervaloMin, r.intervaloMax], nome: "o intervalo mínimo" },
  { chave: "intervaloMax", campo: "#res-int-max", faixa: (r) => [r.intervaloMin, r.intervaloMax], nome: "o intervalo máximo" },
  { chave: "baseDias", campo: "#res-base", faixa: (r) => [0, r.baseMax], nome: "os dias para ir para a Base de Clientes" },
];
const editandoParametro = () => PARAMETROS.some((p) => document.activeElement === $(p.campo));

// Com outros dias, o servidor refaz a fila na hora; a lista é carregada de novo para mostrar quem entrou e quem saiu.
async function salvarParametros() {
  const json = {};
  for (const p of PARAMETROS) {
    const [min, max] = p.faixa(dados.regras);
    const texto = $(p.campo).value.trim(), valor = Number(texto);
    if (!/^\d+$/.test(texto) || valor < min || valor > max) {
      toast(`Informe ${p.nome} de ${min} a ${max}.`, "erro");
      $(p.campo).focus();
      return;
    }
    if (valor !== dados[p.chave]) json[p.chave] = valor;
  }
  if ((json.intervaloMin ?? dados.intervaloMin) > (json.intervaloMax ?? dados.intervaloMax)) {
    toast("O intervalo mínimo não pode ser maior que o máximo.", "erro");
    return;
  }
  if (!Object.keys(json).length) return;
  $("#res-dias-salvar").disabled = true;
  try {
    await api("/api/resgate/config", { metodo: "PUT", json });
    document.activeElement?.blur();
    await carregarResgate();
    avisoCentral("Parâmetros do resgate salvos");
  } catch (e) {
    toast(`Não deu para salvar: ${e.message}`, "erro");
  }
  $("#res-dias-salvar").disabled = false;
}

const quantosClientes = (n) => `${n} ${n === 1 ? "cliente" : "clientes"}`;
const minutos = (n) => `${n} ${n === 1 ? "minuto" : "minutos"}`;
const intervaloTexto = ({ intervaloMin: a, intervaloMax: b }) => (a === b ? minutos(a) : `${a} a ${minutos(b)}`);

/* ---------- grade ---------- */
const dataDoEnvio = (r) => (["enviado", "incerto"].includes(r.status) && r.enviadoEm) || "";
// O mês de cada cliente: o do envio, para quem já recebeu; o da última cotação, para os outros.
const mesDoItem = (r) => mesLocal(dataDoEnvio(r) || r.cotacaoEm);
const COLUNAS = [
  { campo: "cliente", rotulo: "Cliente", valor: (r) => normalizar(r.cliente || "") },
  { campo: "fone", rotulo: "Telefone", valor: (r) => r.fone },
  { campo: "plano", rotulo: "Plano cotado", valor: (r) => normalizar(r.plano || "") },
];
// A lista tem dois lados: quem espera a mensagem e quem já saiu da fila. Cada lado tem a sua ordem e a sua página.
const LADOS = [
  {
    chave: "fila", titulo: "Na fila", vazio: "Ninguém na fila.", tem: (r) => r.status === "pendente",
    colunas: [...COLUNAS, { campo: "cotacao", rotulo: "Última cotação", valor: (r) => r.cotacaoEm }],
    ordem: { campo: "cotacao", dir: "asc" }, pagina: 1, // a ordem em que as mensagens saem
  },
  {
    chave: "fora", titulo: "Já saíram da fila", vazio: "Nenhum cliente saiu da fila ainda.", tem: (r) => r.status !== "pendente",
    colunas: [
      ...COLUNAS,
      { campo: "situacao", rotulo: "Situação", valor: (r) => SITUACOES.findIndex((s) => s.chave === r.status) },
      { campo: "envio", rotulo: "Data do envio", valor: (r) => dataDoEnvio(r) },
    ],
    ordem: { campo: "envio", dir: "desc" }, pagina: 1, // quem recebeu por último aparece primeiro
  },
];
const primeiraPagina = () => { for (const l of LADOS) l.pagina = 1; };

// Pediu para não receber (respondeu SAIR ou falou com o corretor): nada mais sai para ele, até voltar a receber.
const textoDaSaida = (r) => `Pediu para não receber mensagens em ${dia(r.saiuEm)}`;
function linha(r, lado) {
  const s = r.saiuEm ? { rotulo: "Pediu para sair", classe: "st-off" } : situacao(r.status), aberto = abertos.has(r.id), editar = pode("resgate", "editar");
  const dica = r.saiuEm ? `${textoDaSaida(r)}${r.enviadoEm ? `\nEnviada em ${diaHora(r.enviadoEm)}` : ""}` : r.status === "enviado" ? `Enviada em ${diaHora(r.enviadoEm)}${r.vaiParaBaseEm ? `\nSem venda, vai para a Base de Clientes em ${dia(r.vaiParaBaseEm)}` : ""}` : ["erro", "incerto"].includes(r.status) ? r.erro : r.status === "pendente" ? (r.erro ? `Vai tentar de novo. Última falha: ${r.erro}` : "Sai na próxima vez que houver envio") : "Não será enviada";
  const acoes = [
    r.mensagem ? botaoIcone("ver", aberto ? "Fechar a mensagem" : r.status === "incerto" ? "Ver a mensagem" : "Ver a mensagem enviada", { atributos: `data-ver aria-expanded="${aberto}"` }) : "",
    botaoIcone("whatsapp", "Abrir conversa no WhatsApp", { href: linkConversaDireta(r.fone, "", navigator.userAgent) }),
    editar && r.status === "pendente" ? botaoIcone("excluir", "Não enviar para este cliente", { atributos: "data-cancelar" }) : "",
    editar && r.status === "incerto" ? botaoIcone("contato", "Chegou: marcar como enviada", { atributos: "data-confirmar-envio" }) : "",
    editar && r.status === "incerto" ? botaoIcone("desfazer", "Não chegou: colocar na fila de novo", { atributos: "data-reenviar-incerto" }) : "",
    editar && r.saiuEm && !r.mensagem ? botaoIcone("desfazer", "Voltar a receber", { atributos: "data-liberar" }) : "",
    editar && !r.saiuEm && ["erro", "cancelado"].includes(r.status) ? botaoIcone("desfazer", "Colocar na fila de novo", { atributos: "data-reenviar" }) : "",
  ].join("");
  // Parar e voltar a receber ficam na janela da mensagem: são raros, e a linha não ganha mais um botão.
  const pedido = !editar ? "" : r.saiuEm ? `<div class="actions"><span class="note">${esc(textoDaSaida(r))}.</span><button type="button" class="btn" data-liberar>Voltar a receber</button></div>`
    : r.status === "enviado" ? `<div class="actions"><button type="button" class="btn" data-sair>O cliente pediu para não receber mais</button></div>` : "";
  const cotou = `Última cotação em ${dia(r.cotacaoEm)}`;
  const doLado = lado.chave === "fila"
    ? `<td class="grade-data" title="${esc(dica)}">${esc(dia(r.cotacaoEm))}</td>`
    : `<td><span class="pill ${s.classe}" title="${esc(dica)}">${s.rotulo}</span></td>
      <td class="grade-data" title="${esc(cotou)}">${dataDoEnvio(r) ? esc(diaHora(dataDoEnvio(r))) : "—"}</td>`;
  // Em tela média, com os dois lados juntos, a coluna do plano dá lugar à linha pequena embaixo do nome.
  return `<tr class="grade-linha" data-id="${esc(r.id)}">
      <td><div class="grade-nome" title="${esc(r.cliente)}">${esc(doisNomes(r.cliente || "") || "Sem nome")}</div><small class="res-plano-junto" title="${esc(r.plano)}">${esc(r.plano || "—")}</small></td>
      <td class="grade-fone"${lado.chave === "fila" ? ` title="${esc(dica)}"` : ""}>${esc(fmtFone(r.fone))}${lado.chave === "fila" && r.erro ? `<br><span class="pill st-off" style="white-space:nowrap" title="${esc(dica)}">Nova tentativa</span>` : ""}</td>
      <td><div class="grade-plano grade-plano-uma" title="${esc(r.plano)}">${esc(r.plano || "—")}</div></td>
      ${doLado}
      <td><div class="grade-acoes">${acoes}</div>${janelaDaGrade(`res-${r.id}`, `Mensagem para ${r.cliente || "o cliente"}`, aberto ? `<div class="bubble res-previa">${waHtml(r.mensagem)}</div>${pedido}` : "")}</td>
    </tr>`;
}

export function renderResgate() {
  const box = $("#res-list");
  const todosOsItens = dados?.itens ?? [];
  const naFila = todosOsItens.filter((r) => r.status === "pendente").length;
  $("#res-selo").hidden = !naFila;
  $("#res-selo").textContent = naFila;
  if (!dados) { box.innerHTML = `<div class="status">${erro ? esc(erro) : "Carregando o resgate…"}</div>`; return; }
  const { dias, limite } = dados, { horario } = dados.regras;
  // Com 0 dias entra qualquer cliente que cotou, logo depois da cotação.
  const prazo = dias === 0 ? "qualquer idade" : `mais de ${dias} ${dias === 1 ? "dia" : "dias"}`;
  // A passagem para a Base de Clientes é só de quem tem essa tela.
  const temBase = pode("clientes");
  $("#res-base-campo").hidden = !temBase;
  if (!editandoParametro()) for (const p of PARAMETROS) $(p.campo).value = String(dados[p.chave]);
  $("#res-regras").textContent = `Clientes cuja última cotação tem ${prazo}, que não aceitaram a proposta, não fecharam e não estão como Negativa. As mensagens saem de segunda a sexta (menos feriados nacionais e Carnaval), das ${horario.inicio}h às ${horario.fim}h (horário de Brasília), até ${limite} por dia e com ${intervaloTexto(dados)} entre uma e outra.${temBase && dados.baseDias ? ` Quem recebeu a mensagem e não comprou vai para a Base de Clientes ${dados.baseDias} ${dados.baseDias === 1 ? "dia" : "dias"} depois.` : ""} Muitas mensagens por dia ou intervalos curtos aumentam o risco de o WhatsApp bloquear o número.`;
  // O mês do topo vale para os cards e a lista.
  mes = desenharSeletorDeMes($("#res-mes"), todosOsItens.map(mesDoItem), mes, "todos");
  $("#res-limpar-mes").disabled = mes === "todos";
  const itens = todosOsItens.filter((r) => mes === "todos" || mesDoItem(r) === mes);
  $("#res-count").textContent = `${mes === "todos" ? "" : `${itens.length} de `}${quantosClientes(todosOsItens.length)}`;
  const quantos = (chave) => itens.filter((r) => naSituacao(r, chave)).length;
  // O texto só é trocado quando a pessoa não está editando.
  if (document.activeElement !== $("#res-mensagem") && !$("#res-mensagem").dataset.alterado) $("#res-mensagem").value = dados.mensagem || dados.mensagemPadrao;
  $("#res-ativo").checked = dados.ativo;
  $("#res-sair").checked = dados.avisarSair;
  // Sem card de "todos": clicar de novo no card escolhido volta a mostrar todas as situações.
  const EXPLICACOES = {
    pendente: "Vão receber a mensagem, quando o envio automático estiver ligado. Com Todos os meses, é o mesmo número do menu.",
    enviado_hoje: "Receberam a mensagem hoje. A contagem zera à meia-noite, como o limite por dia.",
    enviado: `Todos os que já receberam a mensagem.${temBase && dados.baseDias ? ` Quem não compra sai daqui e vai para a Base de Clientes depois de ${dados.baseDias} ${dados.baseDias === 1 ? "dia" : "dias"}.` : ""}`,
    incerto: "O WhatsApp não confirmou se a mensagem saiu. O sistema confere sozinho em alguns minutos.",
    erro: "A mensagem não saiu: número sem WhatsApp ou falha depois de várias tentativas.",
    cancelado: "Você tirou do envio. Não recebem mensagem, a não ser que volte com eles para a fila.",
  };
  desenharCards($("#res-cards"), OPCOES_SITUACAO.map((s) => ({ chave: s.chave, rotulo: s.rotulo, qtd: quantos(s.chave), explicacao: EXPLICACOES[s.chave] })), filtro,
    (chave) => { filtro = chave; primeiraPagina(); renderResgate(); });
  const sel = $("#res-filtro");
  const opcoes = `<option value="todos" data-icone="todos">Todas as situações</option><optgroup label="Situações">${OPCOES_SITUACAO.map((s) => `<option value="${s.chave}" data-selo="${quantos(s.chave)}">${s.rotulo}</option>`).join("")}</optgroup>`;
  if (sel.dataset.opcoes !== opcoes) { sel.innerHTML = opcoes; sel.dataset.opcoes = opcoes; }
  sel.value = filtro;
  $("#res-por-pagina").value = String(porPagina);
  const q = $("#res-busca").value.trim(), qn = normalizar(q), qd = q.replace(/\D/g, "");
  $("#res-limpar").disabled = filtro === "todos" && !q;
  if (!todosOsItens.length) {
    box.innerHTML = `<div class="status">Nenhum cliente para resgatar ainda. ${dias === 0 ? "Quem cotar" : `Quem fizer a última cotação há ${prazo}`}, não fechar e não estiver como Negativa aparece aqui sozinho.</div>`;
    return;
  }
  const filtrados = itens.filter((r) => (filtro === "todos" || naSituacao(r, filtro)) &&
    (!q || (qd.length >= 3 && r.fone.includes(qd)) || normalizar(r.cliente || "").includes(qn) || normalizar(r.plano || "").includes(qn)));
  // Com filtro ou busca, o lado sem ninguém some e o outro usa a largura toda.
  const filtrando = filtro !== "todos" || !!q;
  const lados = LADOS.map((lado) => {
    const pag = paginar(ordenarPor(filtrados.filter(lado.tem), lado.colunas, lado.ordem, (a, b) => a.id.localeCompare(b.id)), lado.pagina, porPagina);
    lado.pagina = pag.pagina;
    return { lado, pag };
  }).filter(({ pag }) => pag.quantos || !filtrando);
  box.innerHTML = lados.length
    ? `<div class="cli-lados">${lados.map(({ lado, pag }) => `<section class="cli-lado" data-lado="${lado.chave}" aria-labelledby="res-lado-${lado.chave}">
        <h3 class="cli-lado-titulo" id="res-lado-${lado.chave}">${lado.titulo} <span class="note">${quantosClientes(pag.quantos)}</span></h3>
        ${pag.quantos ? `<div class="grade-rolagem"><table class="grade-tabela grade-clientes grade-resgate">${cabecalho(lado.colunas, lado.ordem)}<tbody>${pag.itens.map((r) => linha(r, lado)).join("")}</tbody></table></div>` : `<div class="status">${lado.vazio}</div>`}
        <nav class="grade-paginacao" aria-label="Páginas: ${lado.titulo}"></nav>
      </section>`).join("")}</div>`
    : `<div class="status">Nenhum cliente encontrado com esses filtros.</div>`;
  abrirJanelaDaGrade(box, () => { abertos.clear(); renderResgate(); });
  for (const { lado, pag } of lados) {
    const secao = box.querySelector(`[data-lado="${lado.chave}"]`);
    desenharPaginacao(secao.querySelector("nav"), pag, ["cliente", "clientes"], (p) => { lado.pagina = p; renderResgate(); box.querySelector(`[data-lado="${lado.chave}"]`)?.scrollIntoView({ block: "nearest" }); });
    secao.querySelectorAll("[data-ordem]").forEach((b) => (b.onclick = () => { lado.ordem = proximaOrdem(lado.ordem, b.dataset.ordem, lado.colunas); lado.pagina = 1; renderResgate(); }));
  }
  const doItem = (el) => itens.find((r) => r.id === el.closest("[data-id]").dataset.id);
  box.querySelectorAll("[data-ver]").forEach((b) => (b.onclick = () => {
    const { id } = doItem(b);
    if (abertos.has(id)) abertos.delete(id); else abertos.add(id);
    renderResgate();
  }));
  const acao = (nome, aviso, pergunta) => (b) => (b.onclick = async () => {
    if (pergunta && !(await confirmar(pergunta))) return;
    try {
      const novo = await api(`/api/resgate/${encodeURIComponent(doItem(b).id)}`, { metodo: "PATCH", json: { acao: nome } });
      Object.assign(doItem(b), novo);
      renderResgate();
      avisoCentral(aviso);
    } catch (e) {
      toast(e.message, "erro");
    }
  });
  box.querySelectorAll("[data-cancelar]").forEach(acao("cancelar", "Este cliente não vai receber a mensagem"));
  box.querySelectorAll("[data-confirmar-envio]").forEach(acao("confirmar", "Mensagem marcada como enviada"));
  box.querySelectorAll("[data-reenviar-incerto]").forEach(acao("reenviar", "Cliente de volta na fila", {
    titulo: "Enviar de novo?", texto: "Confira antes na conversa do WhatsApp: se a primeira mensagem chegou, o cliente vai receber a mesma mensagem outra vez.", botao: "Colocar na fila",
  }));
  box.querySelectorAll("[data-sair]").forEach(acao("sair", "Este cliente não recebe mais mensagens automáticas", {
    titulo: "Parar de enviar?", texto: "Este cliente não recebe mais mensagens automáticas, nem do Resgate nem da Base de Clientes.", botao: "Parar de enviar",
  }));
  box.querySelectorAll("[data-liberar]").forEach(acao("liberar", "O cliente pode receber mensagens de novo", {
    titulo: "Voltar a receber?", texto: "Este cliente pediu para não receber mensagens. Só continue se ele mesmo pediu para voltar.", botao: "Voltar a receber",
  }));
  box.querySelectorAll("[data-reenviar]").forEach(acao("reenviar", "Cliente de volta na fila"));
}

export function iniciarResgate() {
  whatsapp.iniciar();
  $("#res-mensagem").addEventListener("input", () => { $("#res-mensagem").dataset.alterado = "1"; });
  $("#res-salvar").onclick = async () => {
    const texto = $("#res-mensagem").value.trim();
    await salvarConfig({ mensagem: texto === dados.mensagemPadrao ? "" : texto }, "Mensagem salva com sucesso");
    delete $("#res-mensagem").dataset.alterado;
  };
  $("#res-padrao").onclick = () => {
    $("#res-mensagem").value = dados?.mensagemPadrao ?? MENSAGEM_RESGATE_PADRAO;
    $("#res-mensagem").dataset.alterado = "1";
  };
  $("#res-dias-salvar").onclick = salvarParametros;
  for (const p of PARAMETROS) $(p.campo).addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); salvarParametros(); } });
  $("#res-sair").onchange = () => salvarConfig({ avisarSair: $("#res-sair").checked }, $("#res-sair").checked ? "A mensagem passa a ensinar o cliente a sair" : "Frase retirada da mensagem");
  $("#res-ativo").onchange = () => salvarConfig({ ativo: $("#res-ativo").checked }, $("#res-ativo").checked ? "Envio automático ligado" : "Envio automático desligado");
  $("#res-busca").addEventListener("input", () => { primeiraPagina(); renderResgate(); });
  $("#res-filtro").onchange = () => { filtro = $("#res-filtro").value; primeiraPagina(); renderResgate(); };
  $("#res-mes").onchange = () => { mes = $("#res-mes").value; primeiraPagina(); renderResgate(); };
  $("#res-por-pagina").onchange = () => {
    porPagina = Number($("#res-por-pagina").value) || 10;
    guardarPorPagina(CHAVE_POR_PAGINA, porPagina);
    primeiraPagina();
    renderResgate();
  };
  $("#res-limpar").onclick = () => { $("#res-busca").value = ""; filtro = "todos"; primeiraPagina(); renderResgate(); };
  // Aberta pelo endereço (#resgate) ou pelo menu, a tela confere a lista e a conexão do WhatsApp.
  addEventListener("hashchange", () => { if (location.hash === "#resgate") carregarResgate({ comWhatsApp: true }); });
  // Com a tela aberta, os envios aparecem sozinhos, sem precisar sair e voltar. Espera se há uma janela ou um seletor aberto.
  setInterval(() => {
    const ocupado = document.hidden || document.querySelector("dialog[open]") || $("#v-resgate").querySelector("[aria-expanded=true]");
    if (location.hash === "#resgate" && !ocupado) carregarResgate({ automatico: true });
  }, 60_000);
}
