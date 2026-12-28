// Ponto de entrada: navegação entre as abas, dados do usuário, backup e carga inicial.
import { $, S, VIEWS, abrirGrupoDoMenu, api, avisoCentral, carregarPlanos, definirRender, esc, pode, render, show, toast } from "./estado.js";
import { iniciarCotacao, novaCotacao, renderCotacao } from "./cotacao.js";
import { iniciarPlanos, renderCat } from "./planos.js";
import { iniciarEstudo, renderEstudo } from "./estudo.js";
import { carregarHistorico, iniciarHistorico, renderHist } from "./historico.js";
import { carregarResgate, iniciarResgate } from "./resgate.js";
import { carregarBaseClientes, iniciarBaseClientes } from "./base-clientes.js";
import { carregarSite, iniciarSite } from "./site.js";
import { carregarPosts, iniciarPosts } from "./posts.js";
import { carregarMensagensProntas, iniciarMensagensProntas, renderMensagensProntas } from "./mensagens-prontas.js";
import { carregarAceites, iniciarAceites, renderAceites } from "./aceites.js";
import { carregarDocumentos, iniciarDocumentos, renderDocumentos } from "./documentos.js";
import { atualizarPlanosDoContrato, carregarContratos, conferirDiaDosContratos, iniciarContratos } from "./contratos.js";
import { atualizarPlanosDaRegra, carregarFinanceiro, iniciarFinanceiro } from "./financeiro.js";
import { iniciarVerComo } from "./ver-como.js";
import { atualizarOnline, iniciarOnline } from "./usuarios-online.js";
import { atualizarAvisos, iniciarAvisos } from "./avisos.js";
import { abrirItem, aplicarPerfil, atualizarPresenca, avatarDoUsuario, carregarUsuarios, iniciarConfiguracoes, mostrarUsuarioLogado } from "./configuracoes.js";
import { iniciarFiltroSelects } from "./filtro-select.js";
import { confirmar, iniciarBorrachas, iniciarOlhosDeSenha } from "./grade.js";
import { prepararAssistente } from "./assistente.js";
import { montarManual } from "./manual.js";
import { carregarPainel, iniciarPainel, painelCarregado } from "./painel.js";
import { carregarMensalidades } from "./mensalidades.js";
import "./sessao.js";

iniciarFiltroSelects();

// Telas que usam a lista de planos (a mesma regra do servidor).
const TELAS_COM_PLANOS = ["cotacao", "estudo", "planos", "documentos", "contratos", "financeiro"];

definirRender(() => {
  renderCotacao();
  renderEstudo();
  renderCat();
  renderDocumentos();
  atualizarPlanosDoContrato();
  atualizarPlanosDaRegra();
});

/* ---------- abas ---------- */
// Financeiro abre e fecha os submenus (Regras de pagamento e Comissões).
$(".tabs-grupo").onclick = (e) => abrirGrupoDoMenu(e.currentTarget.getAttribute("aria-expanded") !== "true");
// Clicar no menu (mesmo na tela que já está aberta) busca de novo os dados dela: o que outro usuário, a VPS ou o link
// do cliente mudou aparece na hora, sem recarregar a página. Nova Cotação tem o próprio clique, logo abaixo.
const RECARREGAR = {
  inicio: () => carregarPainel(),
  kanban: () => carregarPainel(),
  historico: () => carregarHistorico(),
  aceites: () => (pode("aceites") ? carregarAceites() : null),
  estudo: () => carregarPlanos().then(renderEstudo),
  planos: () => carregarPlanos().then(render),
  documentos: () => (pode("documentos") ? carregarDocumentos() : null),
  // As mensagens prontas só preenchem o balão do WhatsApp: se faltarem, o contrato continua aparecendo, sem aviso de erro.
  contratos: () => Promise.all([carregarContratos(), carregarMensagensProntas().catch(() => {})]),
  regras: () => carregarFinanceiro(),
  comissoes: () => carregarFinanceiro(),
  resgate: () => carregarResgate({ comWhatsApp: true }),
  clientes: () => carregarBaseClientes({ comWhatsApp: true }),
  site: () => carregarSite(),
  posts: () => carregarPosts(),
  mensagens: () => { renderMensagensProntas(); return carregarMensagensProntas(); },
  configuracoes: () => (S.eu?.perfil === "admin" ? Promise.all([carregarUsuarios(), carregarMensalidades()]) : null),
};
const recarregarTela = (view) => Promise.resolve(RECARREGAR[view]?.()).catch((e) => toast(e.message, "erro"));
document.querySelectorAll(".tabs button[data-view]").forEach((b) => (b.onclick = () => {
  show(b.dataset.view);
  recarregarTela(b.dataset.view);
}));
// Nova cotação recomeça do zero na hora, sem recarregar a página; planos e histórico se atualizam ao fundo.
$("#tab-cot").onclick = async () => {
  await novaCotacao();
  show("cotacao");
  if (TELAS_COM_PLANOS.some((t) => pode(t))) carregarPlanos().then(render).catch(() => {});
  carregarHistorico();
};
// Sem tela no endereço, ou com uma que não existe mais (Relatórios, que hoje fica no Início), abre o Início; para quem não o
// tem, show() abre a primeira permitida.
const viewDoHash = () => (VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : "inicio");
// Manual de uso: a tela traz o conteúdo de manual.html na primeira vez que abre.
let manualCarregado = false;
async function carregarManual() {
  if (manualCarregado || viewDoHash() !== "manual") return;
  manualCarregado = true;
  try {
    const pagina = new DOMParser().parseFromString(await (await fetch("manual.html")).text(), "text/html");
    const conteudo = pagina.querySelector("main.manual");
    conteudo.querySelector(".manual-topo .btn")?.remove();
    $("#manual-conteudo").innerHTML = conteudo.innerHTML;
    // Menu das seções, busca, links internos (sem trocar de tela), progresso e imagens ampliadas: js/manual.js.
    await montarManual($("#manual-conteudo"));
  } catch {
    manualCarregado = false;
    $("#manual-conteudo").innerHTML = `<p class="status">Não deu para abrir o manual agora. Tente de novo.</p>`;
  }
}
// Voltar e Avançar do navegador, ou um link para outra tela: uma janela aberta é da tela que ficou para trás, e fecha. O
// Resgate e a Base de Clientes recarregam sozinhos; a Nova Cotação continua como estava.
addEventListener("hashchange", () => {
  const v = viewDoHash();
  document.querySelectorAll("dialog[open]").forEach((d) => d.close());
  show(v);
  carregarManual();
  if (S.eu && !["cotacao", "estudo", "resgate", "clientes", "site", "posts"].includes(v)) recarregarTela(v);
  if (v === "manual") scrollTo({ top: 0 });
});
show(viewDoHash());
carregarManual();

/* ---------- meus dados ---------- */
const EMAIL_VALIDO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CAMPOS_CONFIG = ["nome", "fone", "empresa"];
const lerDados = () => ({
  ...Object.fromEntries(CAMPOS_CONFIG.map((k) => [k, $("#c-" + k).value])),
  email: $("#c-email").value.trim().toLowerCase(),
});
const dadosAlterados = () => {
  const d = lerDados();
  return fotoPendente !== undefined || CAMPOS_CONFIG.some((k) => d[k] !== (S.cor?.[k] ?? "")) || d.email !== (S.eu?.email ?? "");
};

/* A foto escolhida só é enviada ao salvar: undefined = sem mudança, null = remover. */
let fotoPendente;
const LADO_DA_FOTO = 256;
async function reduzirFoto(arquivo) {
  const imagem = await createImageBitmap(arquivo);
  const lado = Math.min(imagem.width, imagem.height);
  const tela = document.createElement("canvas");
  tela.width = tela.height = LADO_DA_FOTO;
  tela.getContext("2d").drawImage(imagem, (imagem.width - lado) / 2, (imagem.height - lado) / 2, lado, lado, 0, 0, LADO_DA_FOTO, LADO_DA_FOTO);
  imagem.close();
  const blob = await new Promise((ok) => tela.toBlob(ok, "image/jpeg", 0.85));
  return { blob, previa: tela.toDataURL("image/jpeg", 0.85) };
}
function pintarFoto(src) {
  const nome = $("#c-nome").value || S.eu?.login;
  $("#foto-previa").innerHTML = avatarDoUsuario({ foto: src, nome, login: S.eu?.login });
  $("#foto-remover").hidden = !src;
  $("#foto-dica").textContent = fotoPendente !== undefined
    ? "Clique em Salvar alterações para aplicar."
    : "JPG, PNG ou WebP. A foto aparece no menu ao lado do seu nome.";
}
$("#foto-escolher").onclick = () => $("#foto-arquivo").click();
$("#foto-arquivo").onchange = async () => {
  const arquivo = $("#foto-arquivo").files[0];
  $("#foto-arquivo").value = "";
  if (!arquivo) return;
  try {
    const { blob, previa } = await reduzirFoto(arquivo);
    fotoPendente = blob;
    pintarFoto(previa);
  } catch {
    toast("Não deu para ler esta imagem. Use um arquivo JPG, PNG ou WebP.", "erro");
  }
};
$("#foto-remover").onclick = () => {
  fotoPendente = S.eu?.foto ? null : undefined;
  pintarFoto("");
};
$("#usuario-logado").onclick = () => { show("configuracoes"); abrirItem("dados"); };
async function salvarFoto() {
  if (fotoPendente === undefined) return;
  if (fotoPendente) S.eu.foto = (await api("/api/eu/foto", { metodo: "POST", corpo: fotoPendente, tipo: "image/jpeg" })).foto;
  else {
    await api("/api/eu/foto", { metodo: "DELETE" });
    S.eu.foto = "";
  }
  fotoPendente = undefined;
}
// Nova cotação recarrega a página: avisa antes de perder o que não foi salvo.
addEventListener("beforeunload", (e) => { if (S.eu && dadosAlterados()) e.preventDefault(); });
$("#dados-form").onsubmit = async (e) => {
  e.preventDefault();
  const dados = lerDados();
  if (dados.email && !EMAIL_VALIDO.test(dados.email)) { toast("Confira o e-mail: ele parece incompleto.", "erro"); return; }
  $("#dados-salvar").disabled = true;
  try {
    await api("/api/config", { metodo: "PUT", json: dados });
    const { email, ...cor } = dados;
    S.cor = cor;
    S.eu.email = email;
    S.eu.nome = cor.nome;
    $("#c-email").value = email;
    await salvarFoto();
    pintarFoto(S.eu.foto);
    mostrarUsuarioLogado(S.eu);
    render();
    avisoCentral("Dados salvos com sucesso");
    // O cadastro de usuários mostra estes mesmos dados.
    if (S.eu.perfil === "admin") carregarUsuarios();
  } catch (erro) {
    toast(`Não deu para salvar: ${erro.message}`, "erro");
  }
  $("#dados-salvar").disabled = false;
};

/* ---------- fazer backup ---------- */
// O backup junta o banco (com os documentos dos contratos) e as imagens num arquivo só, o que pode levar
// alguns minutos: o botão mostra o andamento e a mensagem avisa quando o arquivo foi baixado.
function andamentoDoBackup(texto) {
  $("#b-andamento").hidden = !texto;
  $("#b-andamento-texto").textContent = texto || "";
}
$("#b-fazer").onclick = async () => {
  const botao = $("#b-fazer");
  botao.disabled = true;
  botao.textContent = "Gerando backup…";
  andamentoDoBackup("Gerando o backup com os planos, o histórico, os contratos e os documentos dos clientes. Pode levar alguns minutos: não feche esta tela.");
  const inicio = Date.now();
  try {
    const r = await fetch("/api/backup");
    if (r.status === 401) { location.href = "/login"; return; }
    if (!r.ok) throw new Error((await r.json().catch(() => null))?.erro || "O cotador não conseguiu gerar o backup.");
    andamentoDoBackup("Baixando o arquivo do backup…");
    const arquivo = await r.blob();
    const nome = /filename="([^"]+)"/.exec(r.headers.get("Content-Disposition") || "")?.[1] || "cotador-backup.db";
    const link = document.createElement("a");
    link.href = URL.createObjectURL(arquivo);
    link.download = nome;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
    const segundos = Math.round((Date.now() - inicio) / 1000);
    avisoCentral(`Backup feito com sucesso (${(arquivo.size / 1024 / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB${segundos > 1 ? `, em ${segundos} s` : ""}). Guarde o arquivo em local seguro.`);
  } catch (e) {
    toast(e.message === "Failed to fetch" ? "Não consegui falar com o cotador. Verifique se a janela dele está aberta." : `Não deu para fazer o backup: ${e.message}`, "erro");
  }
  andamentoDoBackup("");
  botao.disabled = false;
  botao.textContent = "Fazer backup";
};

/* ---------- backup automático ---------- */
const tamanhoDe = (n) => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} GB` : `${(n / 1024 / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB`);
const copias = (n) => `${n} ${n === 1 ? "cópia" : "cópias"}`;
let copiasAMao = null;

// Cópias feitas à mão, na pasta backups: quantas são, quanto ocupam e em quantos dias saem sozinhas.
function desenharCopiasAMao(m) {
  copiasAMao = m;
  $("#b-amao").hidden = !m || (!m.quantas && !m.prazo);
  if (!m) return;
  $("#b-amao-texto").innerHTML = `<b>Cópias feitas à mão: ${m.quantas ? `${m.quantas}, com ${tamanhoDe(m.tamanho)}` : "nenhuma"}</b>${m.maisAntiga ? `, a mais antiga de ${esc(new Date(m.maisAntiga).toLocaleDateString("pt-BR"))}` : ""}. Ficam em ${esc(m.pasta)} e têm dados de clientes, inclusive dos que já foram excluídos do sistema.`;
  $("#b-prazo").innerHTML = m.porPrazo.map((p) => `<option value="${p.dias}">${p.dias ? `Com mais de ${p.dias} dias` : "Nunca"}</option>`).join("");
  $("#b-prazo").value = String(m.prazo);
}
$("#b-prazo-salvar").onclick = async () => {
  const dias = Number($("#b-prazo").value), agora = copiasAMao?.porPrazo.find((p) => p.dias === dias);
  if (dias && !(await confirmar({
    titulo: `Apagar as cópias com mais de ${dias} dias?`,
    texto: `${agora?.quantas ? `<b>${copias(agora.quantas)} (${tamanhoDe(agora.tamanho)})</b> ${agora.quantas === 1 ? "é apagada" : "são apagadas"} agora, e não dá para desfazer.` : "Nenhuma cópia passou deste prazo ainda."} Daqui em diante, cada cópia feita à mão sai sozinha depois de ${dias} dias. As cópias automáticas continuam.`,
    botao: agora?.quantas ? `Apagar ${copias(agora.quantas)}` : "Aplicar", perigo: true,
  }))) return;
  const botao = $("#b-prazo-salvar");
  botao.disabled = true;
  try {
    const r = await api("/api/backup/prazo", { metodo: "PUT", json: { dias } });
    desenharCopiasAMao(r.aMao);
    avisoCentral(r.apagadas ? `Prazo salvo. ${copias(r.apagadas)} ${r.apagadas === 1 ? "apagada" : "apagadas"}` : "Prazo salvo com sucesso");
  } catch (e) {
    toast(`Não deu para salvar: ${e.message}`, "erro");
  }
  botao.disabled = false;
};

async function verBackupAutomatico() {
  const caixa = $("#b-auto");
  try {
    const b = await api("/api/backup/automatico");
    caixa.hidden = !b;
    desenharCopiasAMao(b?.aMao ?? null);
    if (!b) return;
    const mb = (n) => (n / 1024 / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 1 });
    const falhas = [
      b.erro && `<b class="fin-falta">O último backup automático falhou: ${esc(b.erro)}.</b> O cotador tenta de novo a cada 15 minutos.`,
      b.faltando && `<b class="fin-falta">${b.faltando} ${b.faltando === 1 ? "documento de cliente não foi achado" : "documentos de clientes não foram achados"} na pasta documentos e ${b.faltando === 1 ? "ficou" : "ficaram"} fora do backup.</b>`,
      b.erroExtra && `<b class="fin-falta">A cópia para ${esc(b.pastaExtra)} falhou: ${esc(b.erroExtra)}.</b>`,
    ].filter(Boolean);
    const ultima = b.ultima
      ? `<b>Último backup automático: ${esc(new Date(b.ultima.quando).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }))}</b> (${mb(b.ultima.tamanho)} MB).`
      : "<b>Ainda não há backup automático.</b> O primeiro sai em instantes.";
    const fora = b.pastaExtra ? `Uma cópia também vai para ${esc(b.pastaExtra)}.` : "As cópias ficam neste mesmo computador: de vez em quando, guarde um backup em outro lugar.";
    caixa.innerHTML = `${falhas.map((f) => `${f}<br>`).join("")}${ultima} O cotador guarda uma cópia por dia e outra antes de cada atualização, em ${esc(b.pasta)}. ${fora}`;
  } catch (e) {
    caixa.hidden = false;
    caixa.textContent = `Não deu para ver o backup automático agora: ${e.message}`;
  }
}
document.querySelector('#cfg-menu [data-abre="backup"]').addEventListener("click", verBackupAutomatico);

/* ---------- restaurar backup ---------- */
let arquivoBackup = null;
document.querySelector('label[for="b-file"]').onkeydown = (e) => {
  if (e.key === "Enter" || e.key === " ") { e.preventDefault(); $("#b-file").click(); }
};
$("#b-file").onchange = () => {
  arquivoBackup = $("#b-file").files[0] || null;
  $("#b-file").value = "";
  if (!arquivoBackup) return;
  $("#b-nome").textContent = arquivoBackup.name;
  $("#b-confirm").hidden = false;
};
$("#b-nao").onclick = () => { arquivoBackup = null; $("#b-confirm").hidden = true; };
$("#b-sim").onclick = async () => {
  const btn = $("#b-sim");
  btn.disabled = true;
  try {
    await api("/api/restaurar", { metodo: "POST", corpo: arquivoBackup, tipo: "application/octet-stream" });
    S.over = {};
    S.selected = [];
    await carregar();
    avisoCentral("Backup restaurado com sucesso. Uma cópia dos dados anteriores ficou na pasta backups.");
  } catch (e) {
    toast(e.message, "erro");
  }
  btn.disabled = false;
  arquivoBackup = null;
  $("#b-confirm").hidden = true;
};

/* ---------- links das propostas ---------- */
// O servidor das páginas sobe logo depois do cotador, então a mensagem acompanha o estado dele.
async function verificarLink() {
  try {
    const { linkPublico } = await api("/api/status", { automatico: true });
    const ativo = linkPublico.estado === "ativo";
    if (ativo !== S.linkAtivo || linkPublico.local !== S.linkLocal) {
      S.linkAtivo = ativo;
      S.linkLocal = linkPublico.local;
      render();
    }
    return true;
  } catch {
    // O cotador pode estar sendo fechado; a próxima verificação tenta de novo.
    return false;
  }
}

/* ---------- carga inicial ---------- */
// Os pedidos saem juntos, em vez de um depois do outro: com o servidor longe, cada espera conta.
async function carregar() {
  let extras = null;
  try {
    // Status e planos já vão junto com as permissões; quem não pode ver os planos só ignora a resposta.
    const statusP = api("/api/status");
    const planosP = carregarPlanos().then(() => null, (e) => e);
    const eu = await api("/api/eu");
    S.eu = eu;
    aplicarPerfil(eu);
    iniciarOnline(eu);
    iniciarVerComo(eu);
    iniciarAvisos(eu);
    prepararAssistente();
    show(viewDoHash());
    extras = Promise.all([
      // O que só o Início e o Kanban usam; o resto deles é o que as outras telas carregam aqui embaixo.
      carregarPainel({ soExtras: true }),
      carregarHistorico(),
      carregarResgate({ comWhatsApp: viewDoHash() === "resgate" }),
      viewDoHash() === "clientes" ? carregarBaseClientes({ comWhatsApp: true }) : null,
      viewDoHash() === "site" ? carregarSite() : null,
      // Também fora da tela: o número de leads novos aparece ao lado do menu.
      carregarPosts(),
      pode("documentos") ? carregarDocumentos().catch((e) => toast(e.message, "erro")) : null,
      verificarAceites(),
      carregarContratos(),
      carregarFinanceiro(),
      carregarMensagensProntas().catch((e) => (pode("mensagens") ? toast(e.message, "erro") : null)),
    ]);
    const precisaDosPlanos = TELAS_COM_PLANOS.some((t) => pode(t));
    const [status, erroPlanos] = await Promise.all([statusP, planosP]);
    if (erroPlanos && precisaDosPlanos) throw erroPlanos;
    S.leituraDisponivel = status.leituraDisponivel;
    S.linkAtivo = status.linkPublico.estado === "ativo";
    S.linkLocal = status.linkPublico.local;
    S.cor = { nome: eu.nome ?? "", fone: eu.fone ?? "", empresa: eu.empresa ?? "" };
    for (const k of CAMPOS_CONFIG) $("#c-" + k).value = S.cor[k];
    $("#c-email").value = eu.email ?? "";
    pintarFoto(eu.foto);
  } catch (e) {
    S.dbErr = e.message;
  }
  render();
  await extras;
  painelCarregado();
}

// O aceite chega do link, fora desta tela, então a lista é conferida de tempos em tempos.
async function verificarAceites() {
  if (!pode("aceites")) return;
  try {
    await carregarAceites({ automatico: true });
  } catch {
    // O cotador pode estar sendo fechado; a próxima verificação tenta de novo.
  }
}

iniciarBorrachas();
iniciarOlhosDeSenha();
iniciarPainel();
iniciarCotacao();
iniciarEstudo();
iniciarPlanos();
iniciarHistorico();
iniciarResgate();
iniciarBaseClientes();
iniciarSite();
iniciarPosts();
iniciarMensagensProntas();
iniciarDocumentos();
iniciarConfiguracoes();
iniciarContratos();
iniciarFinanceiro();
renderHist();
iniciarAceites();
renderAceites();
render();
carregar();
// O link é conferido a cada 5 s com a aba à vista, e os aceites a cada 15 s (a lista é maior). Escondida, a aba só
// pergunta pelos avisos, uma vez por minuto; fora do ar, o servidor é consultado cada vez mais devagar (até 40 s), em vez de encher o console de erros.
let falhas = 0, voltas = 0, avisosEm = Date.now();
async function conferir() {
  conferirDiaDosContratos();
  if (!document.hidden) {
    const ok = await verificarLink();
    if (ok && voltas++ % 3 === 2) { await verificarAceites(); await atualizarAvisos(); }
    // Com a lista de usuários aberta, quem está online é atualizado a cada 30 s.
    if (ok && voltas % 6 === 0 && S.eu?.perfil === "admin") await atualizarPresenca();
    // O contador de usuários online, no alto do menu, a cada 60 s.
    if (ok && voltas % 12 === 0) await atualizarOnline();
    falhas = ok ? 0 : falhas + 1;
    avisosEm = Date.now();
  } else if (Date.now() - avisosEm >= 60_000) {
    avisosEm = Date.now();
    await atualizarAvisos();
  }
  setTimeout(conferir, 5000 * 2 ** Math.min(falhas, 3));
}
setTimeout(conferir, 5000);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) { verificarLink(); verificarAceites(); atualizarOnline(); atualizarAvisos(); }
});
