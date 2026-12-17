// Tela "Base de Clientes": nome e telefone cadastrados à mão ou por planilha, que recebem a mensagem automática pelo
// WhatsApp do login. O envio é o mesmo do Resgate (Evolution API, no servidor), com mensagem e ritmo próprios.
import { fmtFone, normFone, problemaNoFone } from "./calculo.js";
import { $, api, avisoCentral, esc, pode, toast } from "./estado.js";
import { abrirNoHistorico } from "./historico.js";
import { linkConversaDireta, waHtml } from "./mensagem.js";
import { normalizar } from "./filtro-select.js";
import { travarFone } from "./fone.js";
import { lerClientesDaPlanilha, planejarImportacao } from "./ler-planilha.js";
import { criarConexaoWhatsApp } from "./conexao-whatsapp.js";
import { confirmar, abrirJanelaDaGrade, janelaDaGrade, botaoIcone, cabecalho, desenharCards, desenharPaginacao, doisNomes, guardarPorPagina, lerPorPagina, ordenarPor, paginar, proximaOrdem } from "./grade.js";

const SITUACOES = [
  { chave: "pendente", rotulo: "Na fila", classe: "st-neg" },
  { chave: "aguardando", rotulo: "Aguardando", classe: "st-env" },
  { chave: "enviado", rotulo: "Enviada", classe: "st-ok" },
  { chave: "incerto", rotulo: "Conferir envio", classe: "st-neg" },
  { chave: "erro", rotulo: "Não enviada", classe: "st-off" },
  { chave: "cancelado", rotulo: "Cancelada", classe: "st-env" },
  { chave: "fora", rotulo: "Fora da fila", classe: "st-env" },
];
// O filtro tem também "Enviada hoje", a mesma conta do card.
const OPCOES_SITUACAO = SITUACOES.flatMap((s) => (s.chave === "enviado" ? [{ chave: "enviado_hoje", rotulo: "Enviada hoje" }, s] : [s]));
// Na fila (ou esperando para entrar nela), mas já em negociação ou comprou: a mensagem não sai (o servidor pula).
const situacaoDe = (c) => (["pendente", "aguardando"].includes(c.status) && c.naoRecebe ? "fora" : c.status);
const situacao = (c) => SITUACOES.find((x) => x.chave === situacaoDe(c)) ?? SITUACOES[0];

// "enviado_hoje" (card) conta só os envios do dia, no horário de Brasília, como o limite por dia.
const diaEmBrasilia = (data) => new Date(data).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
const naSituacao = (c, chave) => (chave === "enviado_hoje" ? c.status === "enviado" && !!c.enviadoEm && diaEmBrasilia(c.enviadoEm) === diaEmBrasilia(Date.now()) : situacaoDe(c) === chave);

// O que aconteceu depois da mensagem, só com as cotações e os contratos deste login.
const RESULTADOS = [
  { chave: "sem_retorno", rotulo: "Sem retorno", classe: "st-env", dica: "Recebeu a mensagem e não cotou" },
  { chave: "cotou", rotulo: "Cotou", classe: "st-neg", dica: "Cotou dentro do prazo depois da mensagem" },
  { chave: "vendido", rotulo: "Vendido", classe: "st-ok", dica: "Cotou depois da mensagem e fechou" },
  { chave: "negativa", rotulo: "Negativa", classe: "st-off", dica: "Cotou depois da mensagem, e a cotação virou Negativa" },
  { chave: "atendimento", rotulo: "Em atendimento", classe: "st-env", dica: "Está em negociação ou comprou há pouco, sem ter sido pela mensagem" },
];
const COTARAM = ["cotou", "vendido", "negativa"];
// "cotaram" (card) junta os três resultados de quem cotou depois da mensagem.
const noResultado = (c, chave) => (chave === "cotaram" ? COTARAM.includes(c.resultado.tipo) : c.resultado.tipo === chave);
const diaHora = (iso) => { try { return new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }); } catch { return ""; } };
const quantosClientes = (n) => `${n} ${n === 1 ? "cliente" : "clientes"}`;

let dados = null, erro = null, aberto = "";
const CHAVE_POR_PAGINA = "cotador.clientes.porPagina";
let filtro = "todos", filtroRes = "todos", porPagina = lerPorPagina(CHAVE_POR_PAGINA);

const whatsapp = criarConexaoWhatsApp({
  prefixo: "cli", rota: "/api/clientes",
  semServidor: "O envio automático ainda não foi ligado no servidor. Você já pode cadastrar os clientes; as mensagens começam a sair quando a Evolution API for configurada.",
  conectado: () => (dados?.ativo ? "As mensagens da fila saem sozinhas." : "O envio automático está desligado."),
  desconectado: "Conecte o seu número para as mensagens da fila saírem sozinhas.",
});

export async function carregarBaseClientes({ comWhatsApp = false } = {}) {
  if (!pode("clientes")) return;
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
// Confere e grava o nome e o telefone dos campos; serve para o cadastro e para a janela de editar. Devolve true se gravou.
async function gravarCliente({ nome, fone, botao, id = "", foneAtual = "" }) {
  const cliente = nome.value.trim(), numero = normFone(fone.value);
  if (!cliente) { toast("Informe o nome do cliente.", "erro"); nome.focus(); return false; }
  const problema = numero.length < 10 ? "Informe o telefone do cliente com DDD." : numero === foneAtual ? "" : problemaNoFone(numero);
  if (problema) { toast(problema, "erro"); fone.focus(); return false; }
  botao.disabled = true;
  try {
    await api(id ? `/api/clientes/${encodeURIComponent(id)}` : "/api/clientes", { metodo: id ? "PUT" : "POST", json: { cliente, fone: numero } });
    return true;
  } catch (falha) {
    toast(falha.message, "erro");
    return false;
  } finally {
    botao.disabled = false;
  }
}

async function cadastrar(e) {
  e.preventDefault();
  const nome = $("#cli-nome"), fone = $("#cli-fone");
  if (!(await gravarCliente({ nome, fone, botao: $("#cli-cadastrar") }))) return;
  nome.value = ""; fone.value = "";
  await carregarBaseClientes();
  avisoCentral("Cliente cadastrado com sucesso");
  nome.focus();
}

// Fica fora da grade: a grade pode se redesenhar sem apagar o que está sendo digitado.
function editar(c) {
  const dlg = document.createElement("dialog");
  dlg.className = "men-modal cli-editar";
  dlg.setAttribute("aria-label", "Editar cliente");
  dlg.innerHTML = `<form autocomplete="off" novalidate>
      <header class="men-modal-topo"><h2>Editar cliente</h2><button class="gaveta-fechar" type="button" data-nao aria-label="Fechar">×</button></header>
      <div class="men-modal-corpo">
        <div class="field"><label for="cli-ed-nome">Nome do cliente <span class="obrigatorio" title="Obrigatório">*</span></label><input id="cli-ed-nome" type="text" maxlength="200" autocomplete="off" value="${esc(c.cliente)}"></div>
        <div class="field"><label for="cli-ed-fone">WhatsApp do cliente <span class="obrigatorio" title="Obrigatório">*</span></label><input id="cli-ed-fone" type="tel" placeholder="(34) 99999-0000" autocomplete="off" value="${esc(fmtFone(c.fone))}"></div>
      </div>
      <footer class="men-modal-rodape"><button class="btn" type="button" data-nao>Cancelar</button><button class="btn primary" type="submit">Salvar alterações</button></footer>
    </form>`;
  const nome = dlg.querySelector("#cli-ed-nome"), fone = dlg.querySelector("#cli-ed-fone");
  travarFone(fone);
  // Os botões tiram a janela na hora; o evento close (Esc) pode demorar.
  const fechar = () => { if (dlg.open) dlg.close(); dlg.remove(); };
  dlg.querySelectorAll("[data-nao]").forEach((b) => (b.onclick = fechar));
  dlg.addEventListener("close", fechar);
  dlg.querySelector("form").onsubmit = async (e) => {
    e.preventDefault();
    if (!(await gravarCliente({ nome, fone, botao: dlg.querySelector("[type=submit]"), id: c.id, foneAtual: c.fone }))) return;
    fechar();
    await carregarBaseClientes();
    avisoCentral("Cliente alterado com sucesso");
  };
  document.body.append(dlg);
  dlg.showModal();
  nome.focus();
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
    const agora = new Date().toISOString();
    const n = dados.itens.filter((c) => situacaoDe(c) === "pendente" || (c.proximaEm && c.proximaEm <= agora)).length;
    if (n && !(await confirmar({ titulo: "Ligar o envio automático?", texto: `${quantosClientes(n)} ${n === 1 ? "vai" : "vão"} receber a mensagem salva, pelo seu WhatsApp, no ritmo das regras de envio.`, botao: "Ligar o envio" }))) {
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
  { chave: "repetirMeses", campo: "#cli-repetir", faixa: (r) => [0, r.repetirMax], nome: "o prazo para repetir, em meses," },
  { chave: "prazoDias", campo: "#cli-prazo", faixa: (r) => [1, r.prazoMax], nome: "o prazo do resultado, em dias," },
  { chave: "resgateMeses", campo: "#cli-resgate", faixa: (r) => [0, r.resgateMax], nome: "a espera de quem veio do Resgate, em meses," },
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
  // Com os prazos novos, mudam o resultado e a data da próxima mensagem de cada cliente.
  if (await salvarConfig(json, "Regras de envio salvas")) await carregarBaseClientes();
}

const podeRepetir = (c) => c.status === "enviado" && c.resultado.tipo === "sem_retorno";

async function reenviarTodos() {
  const n = dados.itens.filter(podeRepetir).length;
  if (!n) return;
  if ($("#cli-mensagem").dataset.alterado) { toast("Salve a mensagem nova antes de enviar de novo.", "erro"); return; }
  if (!(await confirmar({ titulo: "Enviar de novo para todos?", texto: `${quantosClientes(n)} sem retorno ${n === 1 ? "volta" : "voltam"} para a fila e ${n === 1 ? "recebe" : "recebem"} o texto salvo agora. Quem já cotou, comprou ou está em atendimento não recebe.`, botao: "Colocar na fila" }))) return;
  try {
    const { quantos } = await api("/api/clientes/reenviar", { metodo: "POST" });
    await carregarBaseClientes();
    avisoCentral(`${quantosClientes(quantos)} de volta na fila`);
  } catch (e) {
    toast(e.message, "erro");
  }
}

/* ---------- grade ---------- */
const COL_CLIENTE = { campo: "cliente", rotulo: "Cliente", valor: (c) => normalizar(c.cliente) };
const COL_FONE = { campo: "fone", rotulo: "Telefone", valor: (c) => c.fone };
// A lista tem dois lados: quem espera a mensagem e quem já mudou de situação. Cada lado tem a sua ordem e a sua página.
const LADOS = [
  {
    chave: "fila", titulo: "Na fila", vazio: "Ninguém na fila.", tem: (c) => situacaoDe(c) === "pendente",
    colunas: [COL_CLIENTE, COL_FONE, { campo: "cadastro", rotulo: "Cadastro", valor: (c) => c.criadoEm }],
    ordem: { campo: "cliente", dir: "asc" }, pagina: 1,
  },
  {
    chave: "fora", titulo: "Aguardando ou já saíram da fila", vazio: "Nenhum cliente saiu da fila ainda.", tem: (c) => situacaoDe(c) !== "pendente",
    colunas: [
      COL_CLIENTE,
      COL_FONE,
      { campo: "situacao", rotulo: "Situação", valor: (c) => SITUACOES.findIndex((s) => s.chave === situacaoDe(c)) },
      { campo: "envio", rotulo: "Último envio", valor: (c) => c.enviadoEm || "" },
      { campo: "resultado", rotulo: "Resultado", valor: (c) => RESULTADOS.findIndex((r) => r.chave === c.resultado.tipo) },
    ],
    ordem: { campo: "envio", dir: "desc" }, pagina: 1, // quem recebeu por último aparece primeiro
  },
];
const primeiraPagina = () => { for (const l of LADOS) l.pagina = 1; };

function celulaDoResultado(c) {
  const r = c.resultado;
  const tipo = RESULTADOS.find((x) => x.chave === r.tipo);
  if (!tipo) return "—";
  const detalhe = [r.em ? new Date(r.em).toLocaleDateString("pt-BR") : "", r.marcado && !r.plano ? "marcado à mão" : r.plano].filter(Boolean).join(" · ");
  const proxima = c.proximaEm ? `Nova mensagem a partir de ${new Date(c.proximaEm).toLocaleDateString("pt-BR")}` : "";
  return `<span class="pill ${tipo.classe}" title="${esc([tipo.dica, detalhe, proxima].filter(Boolean).join(" · "))}">${tipo.rotulo}</span>`;
}

function linha(c, lado) {
  const altera = pode("clientes", "editar");
  const s = c.saiuEm ? { chave: "saiu", rotulo: "Pediu para sair", classe: "st-off" } : situacao(c), r = c.resultado;
  const dica = c.saiuEm ? `Pediu para não receber mensagens em ${new Date(c.saiuEm).toLocaleDateString("pt-BR")}` : s.chave === "fora" ? "Está em negociação ou já comprou: a mensagem não sai" : c.status === "enviado" ? `Enviada em ${diaHora(c.enviadoEm)}` : ["erro", "incerto"].includes(c.status) ? c.erro
    : c.status === "pendente" ? (c.erro ? `Vai tentar de novo. Última falha: ${c.erro}` : "Sai na próxima vez que houver envio")
    : c.status === "aguardando" ? `Entra na fila em ${new Date(c.proximaEm).toLocaleDateString("pt-BR")}` : "Não será enviada";
  const acoes = [
    c.mensagem ? botaoIcone("ver", "Ver a última mensagem", { atributos: "data-ver" }) : "",
    botaoIcone("whatsapp", "Abrir conversa no WhatsApp", { href: linkConversaDireta(c.fone, "", navigator.userAgent) }),
    r.temCotacao && r.em && pode("historico") ? botaoIcone("documentos", "Ver a cotação no Histórico", { atributos: "data-historico" }) : "",
    ...(!altera ? [] : [
    c.status === "incerto" ? botaoIcone("contato", "Chegou: marcar como enviada", { atributos: 'data-acao="confirmar"' }) : "",
    r.tipo === "sem_retorno" ? botaoIcone("calculadora", "Cotou com outro telefone: marcar como Cotou", { atributos: 'data-acao="cotou"' }) : "",
    r.marcado ? botaoIcone("ocultar", "Desmarcar o Cotou marcado à mão", { atributos: 'data-acao="desmarcar"' }) : "",
    c.saiuEm ? botaoIcone("desfazer", "Voltar a receber", { atributos: 'data-acao="liberar"' }) : "",
    ["enviado", "aguardando"].includes(c.status) && !c.naoRecebe ? botaoIcone("bloquear", "Não enviar mais para este cliente", { atributos: 'data-acao="cancelar"' }) : "",
    c.saiuEm || (s.chave !== "pendente" && c.naoRecebe) ? "" : c.status === "pendente"
      ? botaoIcone("bloquear", "Não enviar para este cliente", { atributos: 'data-acao="cancelar"' })
      : botaoIcone("desfazer", c.status === "aguardando" ? "Colocar na fila agora" : "Colocar na fila de novo", { atributos: 'data-acao="reenviar"' }),
    botaoIcone("editar", "Editar cliente", { atributos: "data-editar" }),
    botaoIcone("excluir", "Excluir da base", { atributos: "data-excluir" }),
    ]),
  ].join("");
  const cadastro = new Date(c.criadoEm).toLocaleDateString("pt-BR");
  // Quem voltou para a fila já recebeu antes: o último envio e o resultado, sem coluna deste lado, ficam na dica do telefone e da data.
  const antes = c.enviadoEm ? [`Último envio: ${diaHora(c.enviadoEm)}`, `Resultado: ${RESULTADOS.find((x) => x.chave === r.tipo)?.rotulo ?? "—"}`] : [];
  const veio = c.resgateEm ? [`Veio do Resgate em ${new Date(c.resgateEm).toLocaleDateString("pt-BR")}`] : [];
  const dicaFila = esc([...veio, ...antes, dica].join("\n"));
  const doLado = lado.chave === "fila"
    ? `<td class="grade-data" title="${dicaFila}">${esc(cadastro)}</td>`
    : `<td><span class="pill ${s.classe}" title="${esc([...(c.status === "aguardando" ? veio : []), dica].join("\n"))}">${s.rotulo}</span></td>
      <td class="grade-data" title="${esc([`Cadastrado em ${cadastro}`, ...veio].join("\n"))}">${c.enviadoEm ? esc(diaHora(c.enviadoEm)) : "—"}</td>
      <td>${celulaDoResultado(c)}</td>`;
  return `<tr class="grade-linha" data-id="${esc(c.id)}">
      <td><div class="grade-nome" title="${esc(c.cliente)}">${esc(doisNomes(c.cliente) || "Sem nome")}</div></td>
      <td class="grade-fone"${lado.chave === "fila" ? ` title="${dicaFila}"` : ""}>${esc(fmtFone(c.fone))}${lado.chave === "fila" && c.erro ? `<br><span class="pill st-off" style="white-space:nowrap" title="${esc(dica)}">Nova tentativa</span>` : ""}</td>
      ${doLado}
      <td><div class="grade-acoes">${acoes}</div>${janelaDaGrade(`cli-${c.id}`, `Mensagem para ${c.cliente}`, aberto === c.id ? `<div class="bubble res-previa">${waHtml(c.mensagem)}</div>` : "")}</td>
    </tr>`;
}

const PERGUNTAS = {
  enviado: { titulo: "Enviar de novo?", texto: "Este cliente já recebeu uma mensagem. Ele volta para a fila e recebe o texto salvo agora.", botao: "Colocar na fila" },
  incerto: { titulo: "Enviar de novo?", texto: "Confira antes na conversa do WhatsApp: se a primeira mensagem chegou, o cliente vai receber outra.", botao: "Colocar na fila" },
};
const VOLTAR_A_RECEBER = { titulo: "Voltar a receber?", texto: "Este cliente pediu para não receber mensagens. Só continue se ele mesmo pediu para voltar.", botao: "Voltar a receber" };
const AVISOS = { liberar: "O cliente pode receber mensagens de novo", cotou: "Cliente marcado como Cotou", desmarcar: "Marcação desfeita", cancelar: "Este cliente não vai mais receber mensagens", confirmar: "Mensagem marcada como enviada", reenviar: "Cliente de volta na fila" };

async function mudar(c, acao) {
  if (acao === "liberar" && !(await confirmar(VOLTAR_A_RECEBER))) return;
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
    await carregarBaseClientes();
    avisoCentral("Cliente excluído da base");
  } catch (e) {
    toast(e.message, "erro");
  }
}

function render() {
  const box = $("#cli-list");
  if (!dados) { box.innerHTML = `<div class="status">${erro ? esc(erro) : "Carregando a base de clientes…"}</div>`; return; }
  const { itens, limite, intervaloMin, intervaloMax, regras: { horario } } = dados;
  const quantos = (chave) => itens.filter((c) => naSituacao(c, chave)).length;
  const comResultado = (chave) => itens.filter((c) => noResultado(c, chave)).length;
  // A porcentagem é sobre quem já recebeu a mensagem.
  const receberam = itens.filter((c) => c.enviadoEm).length;
  const parte = (n) => (receberam ? ` (${Math.round((n / receberam) * 100)}%)` : "");
  // O que a pessoa está digitando não é trocado.
  if (!PARAMETROS.some((p) => document.activeElement === $(p.campo))) for (const p of PARAMETROS) $(p.campo).value = String(dados[p.chave]);
  if (document.activeElement !== $("#cli-mensagem") && !$("#cli-mensagem").dataset.alterado) $("#cli-mensagem").value = dados.mensagem;
  $("#cli-ativo").checked = dados.ativo;
  $("#cli-sair").checked = dados.avisarSair;
  $("#cli-reenviar-todos").disabled = !itens.some(podeRepetir);
  $("#cli-count").textContent = quantosClientes(itens.length);
  const intervalo = intervaloMin === intervaloMax ? intervaloMin : `${intervaloMin} a ${intervaloMax}`;
  $("#cli-regras-resumo").textContent = `Até ${limite} por dia, com ${intervalo} ${intervaloMax === 1 ? "minuto" : "minutos"} entre uma e outra${dados.repetirMeses ? `; sem retorno, repete em ${plural(dados.repetirMeses, "mês", "meses")}` : ""}`;
  $("#cli-regras").textContent = `As mensagens saem de segunda a sexta (menos feriados nacionais e Carnaval), das ${horario.inicio}h às ${horario.fim}h (horário de Brasília), até ${limite} por dia e com ${intervalo} ${intervaloMax === 1 ? "minuto" : "minutos"} entre uma e outra. ${dados.repetirMeses ? `Quem fica sem retorno recebe a mensagem salva de novo depois de ${plural(dados.repetirMeses, "mês", "meses")}, com o envio ligado.` : "A mensagem não se repete para quem fica sem retorno."} A cotação conta como resultado da mensagem quando sai em até ${plural(dados.prazoDias, "dia", "dias")} depois dela. Quem veio do Resgate sem comprar ${dados.resgateMeses ? `espera ${plural(dados.resgateMeses, "mês", "meses")} e entra na fila` : "entra logo na fila"}. O limite desta tela é separado do limite do Resgate, e os dois usam o mesmo número. Muitas mensagens por dia ou intervalos curtos aumentam o risco de o WhatsApp bloquear o número.`;
  // Cards: aguardando, na fila, enviadas hoje, canceladas e o resultado da mensagem. As outras situações ficam só no filtro. Um card por vez; os dois seletores podem ser combinados.
  const { resgateMeses, prazoDias } = dados;
  const EXPLICACOES = {
    aguardando: `Vieram do Resgate sem comprar. ${resgateMeses ? `Depois de ${plural(resgateMeses, "mês", "meses")} aqui, entram na fila.` : "Entram na fila em seguida."}`,
    pendente: "Vão receber a próxima mensagem, quando o envio automático estiver ligado.",
    enviado_hoje: "Receberam a mensagem hoje. A contagem zera à meia-noite; para ver todas, escolha Enviada no filtro Situação.",
    cancelado: "Você tirou do envio. Não recebem mensagem, a não ser que volte com eles para a fila.",
    cotaram: `Cotaram com você em até ${plural(prazoDias, "dia", "dias")} depois da mensagem, contando quem comprou ou virou Negativa. A porcentagem é sobre quem já recebeu.`,
    vendido: "Cotaram depois da mensagem e fecharam a venda. A porcentagem é sobre quem já recebeu.",
  };
  const cards = ["aguardando", "pendente", "enviado_hoje", "cancelado"].map((chave) => ({ chave, rotulo: OPCOES_SITUACAO.find((s) => s.chave === chave).rotulo, qtd: quantos(chave) }));
  for (const [chave, rotulo] of [["cotaram", "Cotaram"], ["vendido", "Venderam"]]) { const qtd = comResultado(chave); cards.push({ chave, rotulo: rotulo + parte(qtd), qtd }); }
  desenharCards($("#cli-cards"), cards.map((c) => ({ ...c, explicacao: EXPLICACOES[c.chave] })), filtroRes !== "todos" ? (filtro === "todos" ? filtroRes : "") : filtro, (chave) => {
    const doResultado = ["cotaram", "vendido"].includes(chave);
    filtro = doResultado ? "todos" : chave;
    filtroRes = doResultado ? chave : "todos";
    primeiraPagina();
    render();
  });
  const selRes = $("#cli-resultado");
  const opcoesRes = `<option value="todos" data-icone="todos">Todos os resultados</option><optgroup label="Resultados">${[{ chave: "cotaram", rotulo: "Todos que cotaram" }, ...RESULTADOS].map((r) => `<option value="${r.chave}" data-selo="${comResultado(r.chave)}">${r.rotulo}</option>`).join("")}</optgroup>`;
  if (selRes.dataset.opcoes !== opcoesRes) { selRes.innerHTML = opcoesRes; selRes.dataset.opcoes = opcoesRes; }
  selRes.value = filtroRes;
  const sel = $("#cli-filtro");
  const opcoes = `<option value="todos" data-icone="todos">Todas as situações</option><optgroup label="Situações">${OPCOES_SITUACAO.map((s) => `<option value="${s.chave}" data-selo="${quantos(s.chave)}">${s.rotulo}</option>`).join("")}</optgroup>`;
  if (sel.dataset.opcoes !== opcoes) { sel.innerHTML = opcoes; sel.dataset.opcoes = opcoes; }
  sel.value = filtro;
  $("#cli-por-pagina").value = String(porPagina);
  const q = $("#cli-busca").value.trim(), qn = normalizar(q), qd = q.replace(/\D/g, "");
  $("#cli-limpar").disabled = filtro === "todos" && filtroRes === "todos" && !q;
  if (!itens.length) {
    box.innerHTML = `<div class="status">${pode("clientes", "editar") ? "Nenhum cliente na base ainda. Cadastre o primeiro acima ou importe uma planilha." : "Nenhum cliente na base."}</div>`;
    return;
  }
  const filtrados = itens.filter((c) => (filtro === "todos" || naSituacao(c, filtro)) && (filtroRes === "todos" || noResultado(c, filtroRes)) && (!q || (qd.length >= 3 && c.fone.includes(qd)) || normalizar(c.cliente).includes(qn)));
  // Com filtro ou busca, o lado sem ninguém some e o outro usa a largura toda.
  const filtrando = filtro !== "todos" || filtroRes !== "todos" || !!q;
  const lados = LADOS.map((lado) => {
    const pag = paginar(ordenarPor(filtrados.filter(lado.tem), lado.colunas, lado.ordem, (a, b) => a.id.localeCompare(b.id)), lado.pagina, porPagina);
    lado.pagina = pag.pagina;
    return { lado, pag };
  }).filter(({ pag }) => pag.quantos || !filtrando);
  box.innerHTML = lados.length
    ? `<div class="cli-lados">${lados.map(({ lado, pag }) => `<section class="cli-lado" data-lado="${lado.chave}" aria-labelledby="cli-lado-${lado.chave}">
        <h3 class="cli-lado-titulo" id="cli-lado-${lado.chave}">${lado.titulo} <span class="note">${quantosClientes(pag.quantos)}</span></h3>
        ${pag.quantos ? `<div class="grade-rolagem"><table class="grade-tabela grade-clientes">${cabecalho(lado.colunas, lado.ordem)}<tbody>${pag.itens.map((c) => linha(c, lado)).join("")}</tbody></table></div>` : `<div class="status">${lado.vazio}</div>`}
        <nav class="grade-paginacao" aria-label="Páginas: ${lado.titulo}"></nav>
      </section>`).join("")}</div>`
    : `<div class="status">Nenhum cliente encontrado com esses filtros.</div>`;
  abrirJanelaDaGrade(box, () => { aberto = ""; render(); });
  for (const { lado, pag } of lados) {
    const secao = box.querySelector(`[data-lado="${lado.chave}"]`);
    desenharPaginacao(secao.querySelector("nav"), pag, ["cliente", "clientes"], (p) => { lado.pagina = p; render(); box.querySelector(`[data-lado="${lado.chave}"]`)?.scrollIntoView({ block: "nearest" }); });
    secao.querySelectorAll("[data-ordem]").forEach((b) => (b.onclick = () => { lado.ordem = proximaOrdem(lado.ordem, b.dataset.ordem, lado.colunas); lado.pagina = 1; render(); }));
  }
  const cada = (seletor, fazer) => box.querySelectorAll(seletor).forEach((b) => (b.onclick = () => fazer(itens.find((c) => c.id === b.closest("[data-id]").dataset.id), b)));
  cada("[data-ver]", (c) => { aberto = c.id; render(); });
  cada("[data-historico]", (c) => abrirNoHistorico(c.fone));
  cada("[data-editar]", editar);
  cada("[data-excluir]", excluir);
  cada("[data-acao]", (c, b) => mudar(c, b.dataset.acao));
}

export function iniciarBaseClientes() {
  whatsapp.iniciar();
  travarFone($("#cli-fone"));
  $("#cli-form").onsubmit = cadastrar;
  $("#cli-importar").onclick = () => $("#cli-arquivo").click();
  $("#cli-arquivo").onchange = importarPlanilha;
  $("#cli-mensagem").addEventListener("input", () => { $("#cli-mensagem").dataset.alterado = "1"; });
  $("#cli-salvar").onclick = salvarMensagem;
  $("#cli-reenviar-todos").onclick = reenviarTodos;
  $("#cli-ativo").onchange = ligarOuDesligar;
  $("#cli-sair").onchange = async () => {
    const ligar = $("#cli-sair").checked;
    if (!(await salvarConfig({ avisarSair: ligar }, ligar ? "A mensagem passa a ensinar o cliente a sair" : "Frase retirada da mensagem"))) $("#cli-sair").checked = dados.avisarSair;
  };
  $("#cli-regras-salvar").onclick = salvarRegras;
  for (const p of PARAMETROS) $(p.campo).addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); salvarRegras(); } });
  $("#cli-busca").addEventListener("input", () => { primeiraPagina(); render(); });
  $("#cli-filtro").onchange = () => { filtro = $("#cli-filtro").value; primeiraPagina(); render(); };
  $("#cli-resultado").onchange = () => { filtroRes = $("#cli-resultado").value; primeiraPagina(); render(); };
  $("#cli-por-pagina").onchange = () => {
    porPagina = Number($("#cli-por-pagina").value) || 10;
    guardarPorPagina(CHAVE_POR_PAGINA, porPagina);
    primeiraPagina();
    render();
  };
  $("#cli-limpar").onclick = () => { $("#cli-busca").value = ""; filtro = "todos"; filtroRes = "todos"; primeiraPagina(); render(); };
  addEventListener("hashchange", () => { if (location.hash === "#clientes") carregarBaseClientes({ comWhatsApp: true }); });
}
