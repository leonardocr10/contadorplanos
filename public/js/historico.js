// Tela "Histórico" e o quadro "Histórico deste número" da cotação.
import { brl, fmtFone, normFone, parseBRL, problemaNoFone } from "./calculo.js";
import { nascimentosDoTexto } from "./nascimento.js";
import { $, S, api, avisoCentral, dadosMudaram, esc, pode, render, show, toast } from "./estado.js";
import { carregarContratos } from "./contratos.js";
import { carregarFinanceiro } from "./financeiro.js";
import { linkConversaDireta, waHtml } from "./mensagem.js";
import { normalizar } from "./filtro-select.js";
import { travarFone } from "./fone.js";
import { confirmar, botaoIcone, cabecalho, desenharCards, desenharPaginacao, desenharSeletorDeDia, desenharSeletorDeMes, diaLocal, mesDeHoje, mesLocal, guardarPorPagina, lerPorPagina, ordenarPor, paginar, proximaOrdem } from "./grade.js";

const STATUS = ["Enviada", "Em Negociação", "Vendida", "Negativa"];
const stClass = (s) => ({ "Em Negociação": "st-neg", "Vendida": "st-ok", "Negativa": "st-off" }[s] || "st-env");
const fmtData = (iso) => {
  try { return new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }); } catch { return ""; }
};
// Na grade, só a data (a hora continua nas cotações abertas abaixo da linha).
const fmtDiaHist = (iso) => {
  try { return new Date(iso).toLocaleDateString("pt-BR"); } catch { return ""; }
};

// A lista vem por mês, e só os meses que mudaram: com milhares de cotações, as mais novas aparecem logo, as antigas chegam
// em seguida, e salvar ou excluir uma busca de novo só o mês dela.
const meses = new Map();
let buscando = null, buscarDeNovo = false;
async function buscarMeses() {
  for (let volta = 0; volta < 500; volta++) {
    const tem = [...meses].map(([mes, m]) => `${mes}:${m.marca}`).join(",");
    const r = await api(`/api/cotacoes?partes=1&tem=${tem}`);
    const existem = new Set(r.meses.map((m) => m.mes));
    for (const mes of meses.keys()) if (!existem.has(mes)) meses.delete(mes);
    for (const m of r.meses) if (m.itens) meses.set(m.mes, m);
    // Enquanto faltam meses já abertos antes, a lista antiga deles continua na tela.
    S.hist = r.meses.flatMap((m) => meses.get(m.mes)?.itens ?? []);
    S.histFaltam = r.faltam;
    if (!r.faltam) return;
    if (!S.histLoaded) { S.histLoaded = true; mostrarHistorico(); }
  }
}
export async function carregarHistorico() {
  if (!pode("historico")) return;
  // Um pedido feito durante outro roda logo depois dele: o que acabou de ser salvo não fica de fora.
  if (buscando) { buscarDeNovo = true; return buscando; }
  buscando = (async () => {
    do {
      buscarDeNovo = false;
      try {
        await buscarMeses();
        S.histLoaded = true;
        S.histErr = null;
      } catch (e) {
        S.histErr = e.message;
      }
    } while (buscarDeNovo);
  })();
  await buscando.finally(() => { buscando = null; });
  mostrarHistorico();
}
function mostrarHistorico() {
  dadosMudaram();
  renderHist();
  renderHistCli();
  // Sem nenhuma cotação, renderHist para antes de redesenhar a janela: ela fecha aqui.
  desenharCotacoes();
}

// A lista vem sem a mensagem e sem os valores digitados: eles são buscados na cotação que a pessoa abre.
const cotacaoCompleta = (h) => (h.mensagem !== undefined ? h : api(`/api/cotacoes/${encodeURIComponent(h.id)}`));

// Com id, atualiza a cotação em andamento; se ela foi excluída nesse meio-tempo, cria de novo.
export async function saveQuote(dados, id = null) {
  try {
    let salva = null;
    if (id) {
      try {
        salva = await api(`/api/cotacoes/${encodeURIComponent(id)}`, { metodo: "PUT", json: dados });
      } catch (e) {
        if (e.status !== 404) throw e;
      }
    }
    salva ||= await api("/api/cotacoes", { metodo: "POST", json: dados });
    await carregarHistorico();
    return salva;
  } catch (e) {
    toast(`Não deu para salvar no histórico: ${e.message}`, "erro");
    return null;
  }
}

function resumoPlanos(h) {
  return (h.planos || []).map((x) => `<b>${esc(x.nome)}</b>${x.enf != null ? ` · Enf. R$ ${brl(x.enf)}` : ""}${x.apto != null ? ` · Apto R$ ${brl(x.apto)}` : ""}`).join("<br>");
}

function quoteRow(h, withDelete) {
  const nv = (h.vidas || []).reduce((a, b) => a + b, 0);
  const data = `<span class="hq-date">${fmtData(h.criadoEm)} · ${h.tipo === "CNPJ" ? "CNPJ" : "PF"}${h.municipio ? ` · ${esc(h.municipio)}` : ""}${nv ? ` · ${nv} ${nv === 1 ? "vida" : "vidas"}` : ""}${h.idades ? ` (${esc(h.idades)})` : ""}</span>`;
  // Na janela de cotações do cliente, a caixinha marca a cotação para a exclusão em lote.
  const marca = withDelete && pode("historico", "editar")
    ? `<div class="hq-esq"><input type="checkbox" class="hq-marca" data-marca aria-label="Selecionar a cotação de ${fmtData(h.criadoEm)}"${selecionadas.has(h.id) ? " checked" : ""}>${data}</div>`
    : data;
  return `<div class="hq" data-hid="${esc(h.id)}">
    <div class="hq-top">${marca}
      <select class="hq-st ${stClass(h.status)}" aria-label="Situação da cotação" ${pode("historico", "editar") ? "" : "disabled"}>${STATUS.map((s) => `<option ${s === h.status ? "selected" : ""}>${s}</option>`).join("")}</select></div>
    <div class="hq-plans">${resumoPlanos(h)}</div>
    <div class="actions">${pode("cotacao") ? `<button class="btn" data-reopen="1">Reabrir cotação</button>` : ""}${withDelete && pode("historico", "editar") ? `<button class="btn danger" data-del="1">Excluir</button>` : ""}</div>
    <div class="status" data-confirm hidden>Excluir esta cotação do histórico? Ela fica 30 dias na Lixeira, em Configurações. <span class="actions" style="margin-top:8px"><button class="btn danger" data-del2="1">Sim, excluir</button><button class="btn" data-delno="1">Manter</button></span></div>
    <details data-mensagem><summary>Ver mensagem enviada</summary><div class="bubble" style="margin-top:8px;max-width:100%">Carregando…</div></details>
  </div>`;
}

function wireRows(box) {
  box.querySelectorAll(".hq").forEach((row) => {
    const h = S.hist.find((x) => x.id === row.dataset.hid);
    if (!h) return;
    const reabrir = row.querySelector("[data-reopen]");
    if (reabrir) reabrir.onclick = () => reopen(h);
    const msg = row.querySelector("[data-mensagem]");
    msg.ontoggle = async () => {
      if (!msg.open || msg.dataset.pronta) return;
      const bolha = msg.querySelector(".bubble");
      try {
        bolha.innerHTML = waHtml((await cotacaoCompleta(h)).mensagem || "");
        msg.dataset.pronta = "1";
      } catch (e) {
        bolha.textContent = `Não deu para carregar a mensagem: ${e.message}`;
      }
    };
    const st = row.querySelector(".hq-st");
    st.onchange = () => mudarSituacao(h, st.value, () => (st.value = h.status || "Enviada"));
    const d = row.querySelector("[data-del]");
    if (d) {
      const c = row.querySelector("[data-confirm]");
      d.onclick = () => (c.hidden = false);
      row.querySelector("[data-delno]").onclick = () => (c.hidden = true);
      row.querySelector("[data-del2]").onclick = async () => {
        try {
          await api(`/api/cotacoes/${encodeURIComponent(h.id)}`, { metodo: "DELETE" });
          await carregarHistorico();
          avisoCentral("Cotação excluída com sucesso");
        } catch (e) {
          toast(`Não deu para excluir: ${e.message}`, "erro");
        }
      };
    }
  });
}

// Troca a situação da cotação (no Histórico e ao arrastar no Kanban); aoDesistir desfaz a escolha na tela.
export async function mudarSituacao(h, nova, aoDesistir = () => {}) {
  // Vendida leva o cliente para Contratos Vendidos: a janela pede a data de ativação e só ela salva a situação.
  // Cancelar volta a situação de antes.
  if (nova === "Vendida" && !h.emContratos && pode("contratos", "editar")) {
    abrirVenda(h, aoDesistir);
    return;
  }
  // Sair de Vendida tira de Contratos Vendidos o contrato desta venda (com os documentos dele): pede confirmação.
  if (nova !== "Vendida" && h.contratoDaVenda && !(await confirmar({
    titulo: "Tirar de Vendida?",
    texto: `O contrato de <b>${esc(h.cliente || "este cliente")}</b> sai de <b>Contratos Vendidos</b>, com os documentos salvos nele, e fica 30 dias na <b>Lixeira</b>, em Configurações.`,
    botao: `Mudar para ${nova}`, perigo: true,
  }))) {
    aoDesistir();
    return;
  }
  try {
    const salva = await api(`/api/cotacoes/${encodeURIComponent(h.id)}`, { metodo: "PATCH", json: { status: nova } });
    await carregarHistorico();
    if (salva?.contratoRemovido) {
      avisoCentral("Situação salva. O contrato saiu de Contratos Vendidos");
      await carregarContratos();
      carregarFinanceiro();
    } else {
      avisoCentral(nova === "Vendida" && h.emContratos ? "Situação salva. O cliente já está em Contratos Vendidos" : "Situação salva com sucesso");
    }
  } catch (e) {
    toast(`Não deu para atualizar: ${e.message}`, "erro");
    aoDesistir();
  }
}

/* ---------- venda: a cotação vira contrato em Contratos Vendidos ---------- */
// Janela aberta: a cotação, as opções de plano e o que fazer se a pessoa desistir.
let venda = null;
// Data de hoje no relógio do computador, no formato da data de ativação (aaaa-mm-dd).
const hojeLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const fmtDia = (iso) => iso.split("-").reverse().join("/");

// Uma opção por plano e acomodação cotados, com o valor total da cotação.
function opcoesDaVenda(h) {
  const opcoes = [];
  for (const p of h.planos || []) {
    if (p.enf != null) opcoes.push({ plano: p.nome, valor: p.enf, rotulo: `${p.nome} · Enfermaria · R$ ${brl(p.enf)}` });
    if (p.apto != null) opcoes.push({ plano: p.nome, valor: p.apto, rotulo: `${p.nome} · Apartamento · R$ ${brl(p.apto)}` });
    if (p.enf == null && p.apto == null) opcoes.push({ plano: p.nome, valor: null, rotulo: p.nome });
  }
  return opcoes;
}

// aoSalvar: quem abriu a janela de outra tela (o Leads Site) atualiza a própria lista depois da venda.
export function abrirVenda(h, aoDesistir = () => {}, aoSalvar = () => {}) {
  const opcoes = opcoesDaVenda(h);
  venda = { h, opcoes, aoDesistir, aoSalvar, salva: false };
  $("#hist-venda-sub").textContent = `${h.cliente || "Cliente"} · ${fmtFone(h.fone || "")} · cotação de ${fmtData(h.criadoEm)}`;
  const sel = $("#hv-plano");
  sel.innerHTML = opcoes.map((o, i) => `<option value="${i}">${esc(o.rotulo)}</option>`).join("");
  sel.value = "0";
  $("#hv-valor").value = opcoes[0]?.valor != null ? brl(opcoes[0].valor) : "";
  $("#hv-ativacao").value = "";
  $("#hv-nome").value = h.cliente || "";
  $("#hv-fone").value = fmtFone(h.fone || "");
  $("#hv-email").value = "";
  $("#hv-salvar").disabled = false;
  $("#hist-venda").showModal();
  $("#hv-ativacao").focus();
}

// Confere os dados antes de mandar ao servidor; devolve a mensagem do primeiro problema.
function problemaNaVenda(d, foneDaCotacao) {
  if (!d.plano) return "Escolha o plano vendido.";
  if (!(d.valor > 0)) return "Informe o valor do contrato.";
  if (!d.ativacao) return "Informe a data de ativação do plano.";
  if (!d.nome) return "Informe o nome do cliente.";
  if (d.fone.length < 10) return "Informe o telefone do cliente com DDD.";
  if (d.fone !== foneDaCotacao && problemaNoFone(d.fone)) return problemaNoFone(d.fone);
  if (d.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) return "Informe um e-mail válido, como nome@exemplo.com, ou deixe em branco.";
  return "";
}

async function salvarVenda(e) {
  e.preventDefault();
  if (!venda) return;
  const { h, opcoes } = venda, escolhida = opcoes[Number($("#hv-plano").value)] ?? opcoes[0];
  const d = {
    plano: escolhida?.plano ?? "",
    valor: parseBRL($("#hv-valor").value),
    ativacao: $("#hv-ativacao").value,
    nome: $("#hv-nome").value.trim(),
    fone: normFone($("#hv-fone").value),
    email: $("#hv-email").value.trim().toLowerCase(),
  };
  const problema = problemaNaVenda(d, h.fone);
  if (problema) return toast(problema, "erro");
  const botao = $("#hv-salvar");
  botao.disabled = true;
  try {
    await api(`/api/cotacoes/${encodeURIComponent(h.id)}/contrato`, { metodo: "POST", json: d });
    venda.salva = true;
    const { aoSalvar } = venda;
    $("#hist-venda").close();
    aoSalvar();
    avisoCentral(d.ativacao <= hojeLocal()
      ? `Venda de ${d.nome} cadastrada em Contratos Vendidos. O plano já está ativo: entre em contato com o cliente`
      : `Venda de ${d.nome} cadastrada em Contratos Vendidos. No dia ${fmtDia(d.ativacao)} o sistema avisa para entrar em contato`);
    await Promise.all([carregarHistorico(), carregarContratos()]);
    carregarFinanceiro();
  } catch (erro) {
    toast(`Não deu para cadastrar a venda: ${erro.message}`, "erro");
    botao.disabled = false;
  }
}

function iniciarVenda() {
  const dlg = $("#hist-venda");
  $("#hist-venda-form").onsubmit = salvarVenda;
  dlg.querySelectorAll("[data-fechar]").forEach((b) => (b.onclick = () => dlg.close()));
  // Fechar sem salvar (Cancelar, × ou Esc) desfaz a troca da situação.
  dlg.addEventListener("close", () => {
    if (venda && !venda.salva) venda.aoDesistir();
    venda = null;
  });
  $("#hv-plano").addEventListener("change", () => {
    const o = venda?.opcoes[Number($("#hv-plano").value)];
    if (o?.valor != null) $("#hv-valor").value = brl(o.valor);
  });
  $("#hv-valor").addEventListener("blur", () => {
    const v = parseBRL($("#hv-valor").value);
    if (v != null) $("#hv-valor").value = brl(v);
  });
}

async function reopen(resumo) {
  let h;
  try {
    h = await cotacaoCompleta(resumo);
  } catch (e) {
    toast(`Não deu para reabrir a cotação: ${e.message}`, "erro");
    return;
  }
  if ($("#hist-cotacoes").open) $("#hist-cotacoes").close();
  S.tipo = h.tipo === "CNPJ" ? "CNPJ" : "PF";
  for (const x of $("#tipo").children) x.setAttribute("aria-pressed", x.dataset.t === S.tipo);
  $("#cliente").value = h.cliente || "";
  $("#fone").value = fmtFone(h.fone || "");
  // As datas de nascimento voltam junto; quem fez aniversário e mudou de faixa já entra na faixa de hoje.
  ({ vidas: S.vidas, nascimentos: S.nascimentos } = nascimentosDoTexto(h.idades, h.vidas, hojeLocal()));
  S.over = h.over && typeof h.over === "object" ? JSON.parse(JSON.stringify(h.over)) : {};
  const ids = (h.planos || []).map((x) => x.id);
  S.selected = ids.filter((id) => S.plans.some((p) => p.id === id));
  // Cotação antiga não tem cidade salva: reabre mostrando todos os planos.
  S.uf = h.uf || "";
  S.municipio = h.municipio || "";
  // Reabrir não cria cotação: só uma alteração gera outra, e a original fica como estava.
  S.recomecarHistorico = true;
  show("cotacao");
  render();
  renderHistCli();
  scrollTo({ top: 0, behavior: "auto" });
  avisoCentral(S.selected.length < ids.length ? "Cotação reaberta, mas algum plano não existe mais" : "Cotação reaberta com os valores atuais");
}

export function renderHistCli() {
  const box = $("#hist-cli"), f = normFone($("#fone").value);
  if (f.length < 10 || !pode("historico")) { box.innerHTML = ""; return; }
  if (!S.histLoaded) { box.innerHTML = `<div class="note">${S.histErr ? esc(S.histErr) : "Buscando histórico deste número…"}</div>`; return; }
  const list = S.hist.filter((h) => h.fone === f);
  if (!list.length) { box.innerHTML = `<div class="note">Cliente novo: nenhuma cotação anterior para ${fmtFone(f)}.</div>`; return; }
  box.innerHTML = `<details class="hist-box" open><summary>Histórico deste número · ${list.length} ${list.length === 1 ? "cotação" : "cotações"}</summary><div class="cat" style="margin-top:10px">${list.slice(0, 5).map((h) => quoteRow(h, false)).join("")}</div>${list.length > 5 ? `<p class="note">Veja todas na aba Histórico.</p>` : ""}</details>`;
  wireRows(box);
}

/* ---------- grade: um cliente por linha, com as cotações dele num painel ---------- */
const CHAVE_POR_PAGINA = "cotador.historico.porPagina";
let filtroSt = "Todas", mesHist = mesDeHoje(), diaHist = "todos", pagina = 1, ordem = { campo: "ultima", dir: "desc" };
let porPagina = lerPorPagina(CHAVE_POR_PAGINA);
// Cliente com as cotações abertas na janela (chave do grupo).
let clienteAberto = null;
// Cotações marcadas na janela para a exclusão em lote (ids).
const selecionadas = new Set();

const nomeDoGrupo = (l) => l.find((h) => h.cliente)?.cliente || "Sem nome";
const COLUNAS = [
  { campo: "cliente", rotulo: "Cliente", valor: (g) => normalizar(nomeDoGrupo(g.lista)) },
  { campo: "fone", rotulo: "Telefone", valor: (g) => g.lista[0].fone || "￿" },
  { campo: "planos", rotulo: "Última cotação", valor: (g) => normalizar((g.lista[0].planos || []).map((p) => p.nome).join(" ")) },
  { campo: "qtd", rotulo: "Cotações", valor: (g) => g.lista.length, centro: true, desc: true },
  { campo: "ultima", rotulo: "Última em", valor: (g) => g.lista[0].criadoEm, desc: true },
  { campo: "situacao", rotulo: "Situação", valor: (g) => STATUS.indexOf(g.lista[0].status || "Enviada") },
];

// Sem WhatsApp, as cotações são agrupadas pelo nome do cliente.
export function grupos() {
  const mapa = new Map();
  for (const h of S.hist) {
    const chave = h.fone || `sem-whatsapp:${(h.cliente || "").trim().toLowerCase()}`;
    if (!mapa.has(chave)) mapa.set(chave, []);
    mapa.get(chave).push(h);
  }
  return [...mapa.entries()].map(([chave, lista]) => ({ chave, lista }));
}

function linhaDoCliente(g) {
  const l = g.lista, h = l[0], f = h.fone;
  const planos = (h.planos || []).map((p) => p.nome);
  // Maleta: cadastra a venda em Contratos Vendidos (a última cotação fica como Vendida). Vendida sem contrato fica em destaque.
  const emContratos = l.some((x) => x.emContratos), vendida = h.status === "Vendida";
  const acoes = [
    botaoIcone("ver", `Ver ${l.length === 1 ? "a cotação" : `as ${l.length} cotações`}`, { atributos: "data-ver-cotacoes aria-haspopup=\"dialog\"", numero: l.length > 1 ? l.length : 0 }),
    f ? botaoIcone("whatsapp", "Abrir conversa no WhatsApp", { href: linkConversaDireta(f, "", navigator.userAgent) }) : "",
    pode("cotacao") ? botaoIcone("reabrir", "Reabrir a última cotação", { atributos: "data-reabrir-ultima" }) : "",
    f && pode("historico", "editar") && pode("contratos", "editar")
      ? botaoIcone("contrato", emContratos ? "Já está em Contratos Vendidos" : vendida ? "Vendida: cadastrar em Contratos Vendidos (informe a data de ativação)" : "Vendeu? Cadastrar em Contratos Vendidos (a última cotação fica como Vendida)", {
        atributos: `data-vender${emContratos ? " disabled" : ""}`, classe: emContratos ? "feito" : vendida ? "primario" : "" })
      : "",
  ].join("");
  return `<tr class="grade-linha" data-grupo="${esc(g.chave)}">
      <td><div class="grade-nome" title="${esc(nomeDoGrupo(l))}">${esc(nomeDoGrupo(l))}</div></td>
      <td class="grade-fone">${f ? esc(fmtFone(f)) : "Sem WhatsApp"}</td>
      <td><div class="grade-plano grade-plano-uma" title="${esc(planos.join(", "))}">${esc(planos[0] || "—")}${planos.length > 1 ? ` <span class="ctr-sub">+${planos.length - 1}</span>` : ""} <span class="ctr-sub">· ${h.tipo === "CNPJ" ? "CNPJ" : "PF"}</span></div></td>
      <td class="centro">${l.length}</td>
      <td class="grade-data">${esc(fmtDiaHist(h.criadoEm))}</td>
      <td><span class="pill ${stClass(h.status)}">${esc(h.status || "Enviada")}</span></td>
      <td><div class="grade-acoes">${acoes}</div></td>
    </tr>`;
}

export function renderHist() {
  const box = $("#hist-list"), nav = $("#hist-paginacao");
  const todosOsGrupos = grupos();
  mesHist = desenharSeletorDeMes($("#hist-mes"), todosOsGrupos.map((g) => mesLocal(g.lista[0].criadoEm)), mesHist);
  // O dia é do mês escolhido; os dois valem para a última cotação de cada cliente.
  diaHist = desenharSeletorDeDia($("#hist-dia"), todosOsGrupos.map((g) => diaLocal(g.lista[0].criadoEm)), mesHist, diaHist);
  $("#hist-limpar-data").disabled = mesHist === mesDeHoje() && diaHist === "todos";
  const todos = todosOsGrupos.filter((g) => (mesHist === "todos" || mesLocal(g.lista[0].criadoEm) === mesHist) && (diaHist === "todos" || diaLocal(g.lista[0].criadoEm) === diaHist));
  // Situação de cada cliente é a da cotação mais recente dele.
  const quantas = (s) => todos.filter((g) => (g.lista[0].status || "Enviada") === s).length;
  const sel = $("#hist-filtro");
  // Só troca as opções quando as contagens mudam, para não fechar a lista aberta.
  const opcoes = `<option value="Todas" data-icone="todos">Todas as situações</option><optgroup label="Situações">${STATUS.map((s) => `<option value="${s}"${S.histLoaded ? ` data-selo="${quantas(s)}"` : ""}>${s}</option>`).join("")}</optgroup>`;
  if (sel.dataset.opcoes !== opcoes) { sel.innerHTML = opcoes; sel.dataset.opcoes = opcoes; }
  sel.value = filtroSt;
  $("#hist-por-pagina").value = String(porPagina);
  const q = $("#hist-busca").value.trim();
  $("#hist-limpar").disabled = filtroSt === "Todas" && !q;
  desenharCards($("#hist-cards"), [{ chave: "Todas", rotulo: "Todos os clientes", qtd: todos.length }, ...STATUS.map((s) => ({ chave: s, rotulo: s, qtd: quantas(s) }))], filtroSt,
    (chave) => { filtroSt = chave === "todos" ? "Todas" : chave; pagina = 1; renderHist(); });
  if (!S.histLoaded) { box.innerHTML = `<div class="status">${S.histErr ? esc(S.histErr) : "Carregando histórico…"}</div>`; nav.innerHTML = ""; return; }
  $("#hist-count").textContent = `${todosOsGrupos.length} ${todosOsGrupos.length === 1 ? "cliente" : "clientes"} · ${S.hist.length} ${S.hist.length === 1 ? "cotação" : "cotações"}${S.histFaltam ? " · carregando as mais antigas…" : ""}`;
  if (!S.hist.length) { box.innerHTML = `<div class="status">Nenhuma cotação salva ainda. Monte uma cotação em <b>Nova Cotação</b>: ela aparece aqui automaticamente.</div>`; nav.innerHTML = ""; return; }
  const qn = normalizar(q), qd = q.replace(/\D/g, "");
  const filtrados = todos.filter(({ lista: l }) => {
    if (filtroSt !== "Todas" && (l[0].status || "Enviada") !== filtroSt) return false;
    if (!q) return true;
    return (qd.length >= 3 && (l[0].fone || "").includes(qd)) || l.some((h) => normalizar(h.cliente || "").includes(qn) || (h.planos || []).some((p) => normalizar(p.nome).includes(qn)));
  });
  const pag = paginar(ordenarPor(filtrados, COLUNAS, ordem, (x, y) => String(y.lista[0].criadoEm).localeCompare(String(x.lista[0].criadoEm))), pagina, porPagina);
  pagina = pag.pagina;
  box.innerHTML = pag.quantos
    ? `<div class="grade-rolagem"><table class="grade-tabela grade-hist">${cabecalho(COLUNAS, ordem)}<tbody>${pag.itens.map(linhaDoCliente).join("")}</tbody></table></div>`
    : `<div class="status">Nenhum cliente encontrado com esses filtros.</div>`;
  desenharPaginacao(nav, pag, ["cliente", "clientes"], (p) => { pagina = p; renderHist(); box.scrollIntoView({ block: "nearest" }); });
  box.querySelectorAll("[data-ordem]").forEach((b) => (b.onclick = () => { ordem = proximaOrdem(ordem, b.dataset.ordem, COLUNAS); pagina = 1; renderHist(); }));
  const doGrupo = (el) => todos.find((g) => g.chave === el.closest("[data-grupo]").dataset.grupo);
  box.querySelectorAll("[data-ver-cotacoes]").forEach((b) => (b.onclick = () => abrirCotacoes(doGrupo(b).chave)));
  box.querySelectorAll("[data-reabrir-ultima]").forEach((b) => (b.onclick = () => reopen(doGrupo(b).lista[0])));
  box.querySelectorAll("[data-vender]").forEach((b) => (b.onclick = () => abrirVenda(doGrupo(b).lista[0])));
  wireRows(box);
  desenharCotacoes();
}

/* ---------- janela com as cotações de um cliente ---------- */
export function abrirCotacoes(chave) {
  clienteAberto = chave;
  selecionadas.clear();
  desenharCotacoes();
  $("#hist-cotacoes").showModal();
}

// Redesenha a janela aberta depois de cada mudança (situação, exclusão, venda); sem cotações, ela fecha.
function desenharCotacoes() {
  const dlg = $("#hist-cotacoes");
  if (!clienteAberto) return;
  const g = grupos().find((x) => x.chave === clienteAberto);
  if (!g) { if (dlg.open) dlg.close(); return; }
  const l = g.lista, f = l[0].fone;
  $("#hist-cot-titulo").textContent = `Cotações de ${nomeDoGrupo(l)}`;
  $("#hist-cot-sub").textContent = `${f ? fmtFone(f) : "Sem WhatsApp"} · ${l.length} ${l.length === 1 ? "cotação" : "cotações"}`;
  // Cotação que saiu (excluída ou de outro cliente) deixa de contar como marcada.
  for (const id of [...selecionadas]) if (!l.some((x) => x.id === id)) selecionadas.delete(id);
  const lista = $("#hist-cot-lista");
  lista.innerHTML = l.map((x) => quoteRow(x, true)).join("");
  wireRows(lista);
  lista.querySelectorAll("[data-marca]").forEach((c) => (c.onchange = () => {
    const id = c.closest(".hq").dataset.hid;
    if (c.checked) selecionadas.add(id); else selecionadas.delete(id);
    desenharLote(l);
  }));
  desenharLote(l);
}

// Rodapé da janela: "Selecionar todas" e o botão que exclui as marcadas (só para quem pode editar o histórico).
function desenharLote(l) {
  const lote = $("#hist-cot-lote"), todas = $("#hist-cot-todas"), botao = $("#hist-cot-excluir");
  lote.hidden = !pode("historico", "editar");
  const n = l.filter((x) => selecionadas.has(x.id)).length;
  todas.checked = n > 0 && n === l.length;
  todas.indeterminate = n > 0 && n < l.length;
  botao.disabled = !n;
  botao.textContent = n ? `Excluir ${n === 1 ? "1 selecionada" : `${n} selecionadas`}` : "Excluir selecionadas";
}

async function excluirSelecionadas() {
  const g = grupos().find((x) => x.chave === clienteAberto);
  const alvo = (g?.lista || []).filter((x) => selecionadas.has(x.id));
  if (!alvo.length) return;
  const n = alvo.length, todas = n === g.lista.length;
  const vendidas = alvo.filter((x) => x.status === "Vendida").length;
  if (!(await confirmar({
    titulo: n === 1 ? "Excluir 1 cotação?" : `Excluir ${n} cotações?`,
    texto: `${todas ? `${n === 1 ? "A cotação" : "Todas as cotações"} de <b>${esc(nomeDoGrupo(g.lista))}</b> ${n === 1 ? "sai" : "saem"} do histórico, e o cliente some da lista.` : `${n === 1 ? "A cotação marcada sai" : `As ${n} cotações marcadas saem`} do histórico de <b>${esc(nomeDoGrupo(g.lista))}</b>.`}${vendidas ? ` ${n === 1 ? "Ela está" : vendidas === 1 ? "Uma delas está" : `${vendidas} delas estão`} como Vendida; o que já estiver em Contratos Vendidos continua lá.` : ""} ${n === 1 ? "Ela fica" : "Elas ficam"} 30 dias na <b>Lixeira</b>, em Configurações.`,
    botao: n === 1 ? "Excluir 1 cotação" : `Excluir ${n} cotações`, perigo: true,
  }))) return;
  const botao = $("#hist-cot-excluir");
  botao.disabled = true;
  let falhas = 0;
  for (const h of alvo) {
    try {
      await api(`/api/cotacoes/${encodeURIComponent(h.id)}`, { metodo: "DELETE" });
      selecionadas.delete(h.id);
    } catch (e) {
      // Já excluída (por outra aba, por exemplo) conta como feita.
      if (e.status === 404) selecionadas.delete(h.id); else falhas++;
    }
  }
  await carregarHistorico();
  if (falhas) toast(`Não deu para excluir ${falhas === 1 ? "1 cotação" : `${falhas} cotações`}. Tente de novo.`, "erro");
  else avisoCentral(n === 1 ? "Cotação excluída com sucesso" : `${n} cotações excluídas com sucesso`);
}

// Outra tela abre o Histórico já no cliente: todos os meses, sem filtro de situação, buscando pelo telefone.
export function abrirNoHistorico(fone) {
  $("#hist-busca").value = fmtFone(fone);
  filtroSt = "Todas"; mesHist = "todos"; diaHist = "todos"; pagina = 1;
  location.hash = "#historico";
  renderHist();
}

export function iniciarHistorico() {
  travarFone($("#hv-fone"));
  iniciarVenda();
  const cot = $("#hist-cotacoes");
  cot.querySelectorAll("[data-fechar]").forEach((b) => (b.onclick = () => cot.close()));
  cot.addEventListener("click", (e) => { if (e.target === cot) cot.close(); });
  cot.addEventListener("close", () => { clienteAberto = null; selecionadas.clear(); });
  $("#hist-cot-todas").onchange = () => {
    const g = grupos().find((x) => x.chave === clienteAberto);
    selecionadas.clear();
    if ($("#hist-cot-todas").checked) for (const h of g?.lista || []) selecionadas.add(h.id);
    desenharCotacoes();
  };
  $("#hist-cot-excluir").onclick = excluirSelecionadas;
  $("#hist-busca").addEventListener("input", () => { pagina = 1; renderHist(); });
  $("#hist-filtro").onchange = () => { filtroSt = $("#hist-filtro").value; pagina = 1; renderHist(); };
  $("#hist-mes").onchange = () => { mesHist = $("#hist-mes").value; diaHist = "todos"; pagina = 1; renderHist(); };
  $("#hist-dia").onchange = () => { diaHist = $("#hist-dia").value; pagina = 1; renderHist(); };
  $("#hist-limpar-data").onclick = () => { mesHist = mesDeHoje(); diaHist = "todos"; pagina = 1; renderHist(); };
  $("#hist-por-pagina").onchange = () => {
    porPagina = Number($("#hist-por-pagina").value) || 10;
    guardarPorPagina(CHAVE_POR_PAGINA, porPagina);
    pagina = 1;
    renderHist();
  };
  $("#hist-limpar").onclick = () => { $("#hist-busca").value = ""; filtroSt = "Todas"; pagina = 1; renderHist(); };
}
