// Tela "Tabelas de valores" e o editor do plano em janela modal.
import { ESTADOS, FAIXAS, brl, colarPlanilha, entidadesDoPlano, gruposDeAdesao, gruposDeVidas, hasFaixas, lerArea, lerPercentual, lines, nomeDaEntidade, parseBRL, redeDaCidade, resumoDaRede } from "./calculo.js";
import { $, S, api, avisoCentral, carregarPlanos, esc, pode, render, toast } from "./estado.js";
import { wireUpdater } from "./atualizar.js";
import { filtrarOpcoes } from "./filtro-select.js";

const IMAGES = {
  "img/plam-carencia-2026.jpg": "PLAM – carências (mar/2026)", "img/plam-copart-2026.jpg": "PLAM – coparticipação (mar/2026)",
  "img/plam-carencia.png": "PLAM – carências (antiga)", "img/plam-copart.png": "PLAM – coparticipação (antiga)",
  "img/plamedh-carencia-2026.jpg": "PLAMEDH – carências (Union)", "img/plamedh-copart-2026.jpg": "PLAMEDH – coparticipação (Union)",
  "img/plamedh-carencia.jpg": "PLAMEDH – carências", "img/plamedh-copart.png": "PLAMEDH – coparticipação",
  "img/amil-carencia-2026.jpg": "Amil – redução de carências (out/2026)", "img/amil-copart-total-2026.jpg": "Amil – coparticipação total (out/2026)", "img/amil-copart-parcial-2026.jpg": "Amil – coparticipação parcial (out/2026)",
  "img/amil-copart-total-prata.jpg": "Amil Prata MG I – copart. total", "img/amil-copart-total-ouro.jpg": "Amil Ouro – copart. total", "img/amil-copart-total-platinum.jpg": "Amil Platinum – copart. total",
  "img/amil-copart-parcial-prata.jpg": "Amil Prata MG I – copart. parcial", "img/amil-copart-parcial-ouro.jpg": "Amil Ouro – copart. parcial", "img/amil-copart-parcial-platinum.jpg": "Amil Platinum – copart. parcial",
  "img/amil-carencia.png": "Amil – carências", "img/amil-copart.png": "Amil – coparticipação",
  "img/unimed-copart-2025.jpg": "Unimed On – coparticipação (nov/2025)",
  "img/unimed-carencia.png": "Unimed – carências", "img/unimed-copart-pf.png": "Unimed – coparticipação PF",
  "img/unimed-copart-cnpj.png": "Unimed – coparticipação CNPJ",
};

const CATEGORIAS = { PF: "Pessoa física", CNPJ: "CNPJ" };
let abaDosPlanos = "PF";

export function renderCat() {
  const box = $("#cat");
  if (!S.loaded) { box.innerHTML = `<div class="status">${S.dbErr ? esc(S.dbErr) : "Carregando planos…"}</div>`; return; }
  if (!S.plans.length) { box.innerHTML = `<div class="status">Nenhum plano cadastrado ainda.${pode("planos", "editar") ? " Clique em <b>Novo plano</b> para adicionar o primeiro." : ""}</div>`; return; }
  const encontrados = filtrarOpcoes(S.plans.map((p) => ({ plano: p, texto: `${p.nome} ${p.subtitulo || ""} ${p.administradora || ""}` })), $("#cat-busca").value).map((o) => o.plano);
  if (!encontrados.length) { box.innerHTML = `<div class="status">Nenhum plano encontrado.</div>`; return; }
  // Cadastros do mesmo plano (um por administradora ou entidade) viram uma linha só; a escolha fica no painel.
  const achados = new Set(encontrados.map((p) => p.id));
  const grupos = gruposDeAdesao(S.plans).filter((g) => g.some((p) => achados.has(p.id)));
  const daCategoria = (cat) => grupos.filter((g) => g[0].categoria === cat);
  // Na busca, se só a outra aba tem resultado, mostra ela sem mudar a aba escolhida.
  const buscando = !!$("#cat-busca").value.trim();
  const outra = abaDosPlanos === "PF" ? "CNPJ" : "PF";
  const aba = buscando && !daCategoria(abaDosPlanos).length ? outra : abaDosPlanos;
  const planosDaAba = daCategoria(aba);
  if (!planosDaAba.flat().some((p) => p.id === planoVisto)) planoVisto = null;
  // Na busca pela administradora, a linha abre já no cadastro encontrado.
  const abre = (g) => g.find((p) => p.id === planoVisto) ?? g.find((p) => achados.has(p.id));
  const abas = Object.entries(CATEGORIAS).map(([cat, nome]) => `<button type="button" class="cfg-item" data-aba="${cat}" aria-current="${cat === aba}">${nome} <span class="cat-qtd">${daCategoria(cat).length}</span></button>`).join("");
  const lista = planosDaAba.map((g) => [g, abre(g)]).map(([g, p]) => `<div class="catrow" data-ver="${esc(p.id)}" data-grupo="${esc(g.map((x) => x.id).join(" "))}"><button type="button" class="cat-nome">${g.every((x) => x.ativo === false) ? '<span class="pill off">OCULTO</span>' : ""}${esc(p.nome)}</button>${pode("planos", "editar") ? `<button class="btn" data-ed>Editar</button>` : ""}</div>`).join("") || `<div class="status">Nenhum plano de ${CATEGORIAS[aba]} cadastrado.</div>`;
  box.innerHTML = `<nav class="cfg-abas" aria-label="Tipo de contratação">${abas}</nav><div class="cat-mestre"><div class="cat cat-lista">${lista}</div><aside class="cat-detalhe" id="cat-detalhe" aria-live="polite"></aside></div>`;
  box.querySelectorAll("[data-aba]").forEach((b) => (b.onclick = () => { abaDosPlanos = b.dataset.aba; renderCat(); }));
  box.querySelectorAll("[data-ed]").forEach((b) => (b.onclick = () => openEditor(S.plans.find((p) => p.id === b.closest(".catrow").dataset.ver))));
  box.querySelectorAll(".catrow").forEach((row) => row.querySelector(".cat-nome").addEventListener("click", () => { planoVisto = row.dataset.ver; pintarPlanoVisto(); }));
  pintarPlanoVisto();
}

/* ---------- informações do plano selecionado ---------- */
let planoVisto = null;

function pintarPlanoVisto() {
  for (const row of document.querySelectorAll("#cat .catrow")) {
    const eh = !!planoVisto && row.dataset.grupo.split(" ").includes(planoVisto);
    // O Editar da linha abre o cadastro que está no painel.
    if (eh) row.dataset.ver = planoVisto;
    row.classList.toggle("visto", eh);
    row.querySelector(".cat-nome").setAttribute("aria-current", eh);
  }
  const painel = $("#cat-detalhe");
  painel.innerHTML = detalheDoPlano(S.plans.find((p) => p.id === planoVisto));
  painel.scrollTop = 0;
  const trocar = (id, campo) => { planoVisto = id; pintarPlanoVisto(); $(campo)?.focus(); };
  const adm = $("#cat-adm"), ent = $("#cat-ent");
  if (adm) adm.onchange = () => trocar(adm.value, "#cat-adm");
  if (ent) ent.onchange = () => trocar(ent.value, "#cat-ent");
}

// Cadastros do mesmo plano: a administradora e as entidades escolhidas definem os valores e as regras mostrados.
const nomeDaAdm = (p) => String(p.administradora || "").trim() || "Administradora não informada";
function entidadesEmLinha(p) {
  const nomes = entidadesDoPlano(p).map(nomeDaEntidade);
  return nomes.length > 4 ? `${nomes.slice(0, 3).join(" / ")} e mais ${nomes.length - 3}` : nomes.join(" / ") || "Sem entidade";
}
const nomeDoCadastro = (p) => [p.administradora, entidadesEmLinha(p)].filter(Boolean).join(" · ");
const grupoDoPlano = (p) => gruposDeAdesao(S.plans).find((g) => g.some((x) => x.id === p.id)) ?? [p];
function escolhaDoCadastro(p, prefixo = "cat") {
  const grupo = grupoDoPlano(p);
  if (grupo.length < 2) return "";
  const daAdm = grupo.filter((x) => nomeDaAdm(x) === nomeDaAdm(p));
  const adms = [...new Map(grupo.map((x) => [nomeDaAdm(x), x]).reverse())].reverse();
  const opcao = (x, texto) => `<option value="${esc(x.id)}"${x.id === p.id ? " selected" : ""}>${esc(texto)}</option>`;
  const texto = (x) => [entidadesEmLinha(x), x.taxa && `taxa de R$ ${brl(x.taxa)}`, x.ativo === false && "oculto"].filter(Boolean).join(" · ");
  return `<div class="row cat-escolha">
    <div class="field"><label for="${prefixo}-adm">Administradora</label><select id="${prefixo}-adm"${adms.length < 2 ? " disabled" : ""}>${adms.map(([nome, x]) => opcao(nome === nomeDaAdm(p) ? p : x, nome)).join("")}</select></div>
    <div class="field"><label for="${prefixo}-ent">Entidades</label><select id="${prefixo}-ent"${daAdm.length < 2 ? " disabled" : ""}>${daAdm.map((x) => opcao(x, texto(x))).join("")}</select></div>
  </div>`;
}

function tabelaDeTexto(texto) {
  const linhas = lines(texto).map((l) => l.split("|").map((c) => c.trim()));
  if (linhas.length < 2) return "";
  return `<div class="cat-rolagem"><table class="ftab"><thead><tr>${linhas[0].map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead><tbody>${linhas.slice(1).map((l) => `<tr>${l.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}

function valoresDoPlano(p) {
  if (!hasFaixas(p)) {
    const v = [p.enfermaria != null && `Enfermaria: R$ ${brl(p.enfermaria)}`, p.apartamento != null && `Apartamento: R$ ${brl(p.apartamento)}`].filter(Boolean);
    return `<p>${v.length ? v.join(" · ") : "Valores sob consulta"}</p>`;
  }
  // Com 3 faixas, a linha de 19 a 23 anos vale para todas as idades até 58.
  const faixas = p.faixasModelo === "3" ? [[0, "0 a 18"], [1, "19 a 58"], [9, "59 ou mais"]] : FAIXAS.map((f, i) => [i, f]);
  // Com preço por tamanho do grupo, cada grupo de vidas tem as suas colunas.
  const grupos = gruposDeVidas(p);
  const colunas = (grupos.length
    ? grupos.flatMap((g) => [[`Enf. ${g.nome}`, g.faixasEnf], [`Apto ${g.nome}`, g.faixasApto]])
    : [["Enfermaria", p.faixasEnf], ["Apartamento", p.faixasApto], ["Enf. 3+ vidas", p.faixasEnfFamilia], ["Apto 3+ vidas", p.faixasAptoFamilia]]).filter(([, c]) => c?.some((x) => x != null));
  return `<div class="cat-rolagem"><table class="ftab"><thead><tr><th>Faixa etária</th>${colunas.map(([t]) => `<th>${t}</th>`).join("")}</tr></thead><tbody>${faixas.map(([i, f]) => `<tr><td>${f} anos</td>${colunas.map(([, c]) => `<td>${c[i] != null ? `R$ ${brl(c[i])}` : "—"}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}

function areaDoPlano(p) {
  const { estados } = lerArea(p.areaComercializacao);
  if (!estados.length) return `<p>Não informada.</p>`;
  return estados.map((e) => {
    const nome = `${ESTADOS[e.uf]}: ${e.cidades.length} ${e.cidades.length === 1 ? "cidade" : "cidades"}`;
    return e.cidades.length > 12 ? `<details><summary>${nome}</summary><p>${esc(e.cidades.join(", "))}</p></details>` : `<p><b>${nome}.</b> ${esc(e.cidades.join(", "))}</p>`;
  }).join("");
}

function redeDoPlano(p) {
  const linhas = lines(p.rede);
  if (!linhas.length) return `<p>Não informada.</p>`;
  const resumo = resumoDaRede(p);
  const separada = resumo.cidades.length && (!resumo.semCidade || resumo.destinoSemCidade);
  if (!separada) return `<ul>${linhas.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>`;
  const cidades = resumo.cidades.map((c) => c.cidade);
  if (resumo.semCidade && !cidades.includes(resumo.destinoSemCidade)) cidades.push(resumo.destinoSemCidade);
  cidades.sort((a, b) => a.localeCompare(b, "pt-BR"));
  return cidades.map((c) => {
    const rede = redeDaCidade(p, c);
    return `<details${cidades.length <= 3 ? " open" : ""}><summary>${esc(c)}: ${rede.length} ${rede.length === 1 ? "prestador" : "prestadores"}</summary><ul>${rede.map((l) => `<li>${esc(l)}</li>`).join("")}</ul></details>`;
  }).join("");
}

function detalheDoPlano(p) {
  if (!p) return `<p class="note">Selecione um plano na lista para ver as informações dele.</p>`;
  const secao = (titulo, conteudo) => (conteudo ? `<section><h3>${titulo}</h3>${conteudo}</section>` : "");
  const dados = [
    p.categoria === "CNPJ" ? "CNPJ" : "Pessoa física",
    p.administradora && `Administradora: ${p.administradora}`,
    p.cidade && `Cidade principal: ${p.cidade}`,
    p.vidasMinimas && `A partir de ${p.vidasMinimas} vidas`,
    p.exigeAdulto && "Não cota só menores de 18 anos",
    p.taxa ? `Taxa associativa: R$ ${brl(p.taxa)}` : "Sem taxa associativa",
    p.iof && `IOF de ${brl(p.iof)}% sobre a mensalidade`,
    p.fidelidade ? `Fidelidade de ${p.fidelidadeMeses || 12} meses` : "Sem fidelidade",
    p.odonto && "Odontológico incluso",
    p.ativo === false && "Oculto na cotação",
  ].filter(Boolean);
  const imagem = (caminho, alt) => (caminho ? `<img src="${esc(caminho)}" alt="${alt}">` : "");
  const extras = lines(p.extras);
  return `<header><h2>${esc(p.nome)}</h2>${p.subtitulo ? `<p>${esc(p.subtitulo)}</p>` : ""}<div class="cat-dados">${dados.map((d) => `<span class="pill">${esc(d)}</span>`).join("")}</div></header>
    ${escolhaDoCadastro(p)}
    ${secao("Valores por pessoa", valoresDoPlano(p))}
    ${secao("Entidades", entidadesDoPlano(p).map((e) => `<span class="pill" title="${esc(e.publico)}"><b>${esc(e.sigla)}</b>${e.publico ? ` – ${esc(e.publico)}` : ""}</span>`).join(" "))}
    ${secao("Área de comercialização", areaDoPlano(p))}
    ${secao("Coparticipação", `${p.copartTexto ? `<p>${esc(p.copartTexto)}</p>` : ""}${tabelaDeTexto(p.copartTabela) || imagem(p.imgCopart, "Tabela de coparticipação")}${p.copartNota ? `<p class="note">${esc(p.copartNota)}</p>` : ""}`)}
    ${secao("Carências", `${tabelaDeTexto(p.carenciaTabela) || imagem(p.imgCarencia, "Tabela de carências")}${p.carenciaNota ? `<p class="note">${esc(p.carenciaNota)}</p>` : ""}`)}
    ${secao("Rede credenciada", redeDoPlano(p))}
    ${secao(p.mostrarExtras ? "Benefícios" : "Benefícios (não aparecem na proposta)", extras.length ? `<ul>${extras.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>` : "")}
    ${secao(p.mostrarObservacao ? "Observação" : "Observação (não aparece na proposta)", p.descricao ? `<p>${esc(p.descricao)}</p>` : "")}`;
}

let lastFocus = null;
export function openModal() {
  lastFocus = document.activeElement;
  $("#modal").hidden = false;
  document.documentElement.style.overflow = "hidden";
}
export function closeModal() {
  $("#modal").hidden = true;
  $("#editor").innerHTML = "";
  // A mesma janela serve ao comparativo: o tamanho do editor não passa para ele.
  $("#editor").classList.remove("editor-plano");
  $("#editor").style.width = "";
  $("#editor").style.height = "";
  document.documentElement.style.overflow = "";
  try { lastFocus?.focus(); } catch { /* o botão pode ter saído da tela */ }
}

function openEditor(p) {
  const ed = $("#editor"), isNew = !p;
  p = p || { fidelidade: abaDosPlanos === "CNPJ", categoria: abaDosPlanos, subtitulo: "Plano com coparticipação", cidade: "Uberlândia", ativo: true, ordem: (S.plans.length + 1) * 10 };
  const opt = (cur) => `<option value="">Sem imagem</option>` + (cur && !IMAGES[cur] ? `<option value="${esc(cur)}" selected>Imagem enviada</option>` : "") + Object.entries(IMAGES).map(([k, v]) => `<option value="${k}" ${cur === k ? "selected" : ""}>${v}</option>`).join("");
  const grupos = gruposDeVidas(p);
  const temFamilia = [p.faixasEnfFamilia, p.faixasAptoFamilia].some((c) => c?.some((x) => x != null));
  const tabelas = [{ sufixo: "", nome: grupos[0]?.nome || (temFamilia ? "Até 2 vidas" : "Tabela"), enf: p.faixasEnf, apto: p.faixasApto }];
  if (temFamilia) tabelas.push({ sufixo: "-fam", nome: grupos.length ? "Família, 3 vidas ou mais" : "3 vidas ou mais", enf: p.faixasEnfFamilia, apto: p.faixasAptoFamilia });
  grupos.slice(1).forEach((g, k) => tabelas.push({ sufixo: "-g" + k, nome: g.nome, enf: g.faixasEnf, apto: g.faixasApto }));
  let abaDaTabela = 0;
  openModal();
  ed.classList.add("editor-plano");
  ed.innerHTML = `<div class="modal-head"><h2 id="ed-title">${isNew ? "Novo plano" : "Editar " + esc(grupoDoPlano(p).length > 1 ? `${p.nome} · ${nomeDaAdm(p)}` : p.nome)}</h2><button class="iconbtn" id="e-x" aria-label="Fechar">×</button></div>
  <details class="upd"${isNew ? " open" : ""}>
    <summary class="label">Atualizar com nova tabela</summary>
    <div class="upd-corpo">
    <p class="note" style="margin:0">Envie o PDF ou as imagens do material da operadora. O Claude lê valores por faixa, taxa, rede, benefícios, carências e coparticipação, e você revisa tudo antes de salvar.</p>
    <div class="actions"><label class="btn primary" for="u-file" tabindex="0">Escolher PDF ou imagem</label><input id="u-file" type="file" accept="application/pdf,image/png,image/jpeg,image/webp" hidden><span class="note" id="u-fname"></span></div>
    <div id="u-pages" class="upages"></div>
    <div id="u-work" class="stack" style="gap:12px"></div>
    <div id="u-msg" class="note" role="status"></div>
    </div>
  </details>
  ${isNew || grupoDoPlano(p).length < 2 ? "" : `<section class="ed-secao" id="ed-cadastro"><h3 class="ed-titulo">Tabela que você está editando<span class="ed-titulo-extra">cada uma tem os seus valores e regras</span></h3>${escolhaDoCadastro(p, "ed")}
    <div id="ed-trocar" class="status" hidden>Há alterações não salvas nesta tabela. <div class="actions" style="margin-top:8px"><button type="button" class="btn danger" id="ed-trocar-sim">Trocar sem salvar</button><button type="button" class="btn" id="ed-trocar-nao">Continuar editando</button></div></div></section>`}
  <div class="ed-colunas"><div class="ed-coluna">
  <section class="ed-secao">
    <h3 class="ed-titulo">Identificação</h3>
    <div class="row">
      <div class="field"><label for="e-nome">Nome</label><input id="e-nome" type="text" value="${esc(p.nome || "")}"></div>
      <div class="field"><label for="e-cat">Tipo</label><select id="e-cat"><option value="PF" ${p.categoria === "PF" ? "selected" : ""}>Pessoa física</option><option value="CNPJ" ${p.categoria === "CNPJ" ? "selected" : ""}>CNPJ</option></select></div>
      <div class="field"><label for="e-sub">Subtítulo</label><input id="e-sub" type="text" value="${esc(p.subtitulo || "")}"></div>
    </div>
  </section>
  <section class="ed-secao">
    <h3 class="ed-titulo">Tabela por faixa etária<span class="ed-titulo-extra">valor por pessoa</span></h3>
    ${tabelas.length > 1 ? `<div class="rg-abas ed-abas" role="tablist" aria-label="Tabelas de preço">${tabelas.map((t, k) => `<button type="button" role="tab" data-tabela="${k}" aria-selected="${k === 0}">${esc(t.nome)}</button>`).join("")}</div>` : ""}
    <label class="ed-chave ed-chave-solta" ${p.id === "plamedh-basic-pme" ? "" : "style=\"display:none\""}><input type="checkbox" id="e-fx3" ${p.faixasModelo === "3" ? "checked" : ""}><span class="rg-trilho"></span><span class="ed-chave-texto"><b>Tabela de 3 faixas</b><small>0 a 18, 19 a 58 e 59 ou mais</small></span></label>
    <div class="field"><label for="e-paste">Colar da planilha</label><small class="ed-ajuda">Copie as 10 linhas do Excel (faixa, enfermaria, apartamento) e cole aqui: a tabela ${tabelas.length > 1 ? "aberta " : ""}se preenche sozinha.</small>
      <textarea id="e-paste" style="min-height:56px" placeholder="De 0 a 18 anos	R$ 171,20	R$ 190,04"></textarea></div>
    ${tabelas.map((t, k) => `<div class="ed-tabela" data-tabela="${k}"${k ? " hidden" : ""}><table class="ftab"><thead><tr><th>Faixa</th><th>Enfermaria R$</th><th>Apartamento R$</th></tr></thead><tbody>
      ${FAIXAS.map((f, i) => `<tr data-faixa="${i}"><td class="ed-faixa">${f} anos</td><td><input class="money" type="text" inputmode="decimal" id="e-fe${t.sufixo}-${i}" aria-label="Enfermaria, ${f} anos, ${esc(t.nome)}" value="${brl(t.enf?.[i])}"></td><td><input class="money" type="text" inputmode="decimal" id="e-fa${t.sufixo}-${i}" aria-label="Apartamento, ${f} anos, ${esc(t.nome)}" value="${brl(t.apto?.[i])}"></td></tr>`).join("")}
    </tbody></table></div>`).join("")}
  </section>
  <section class="ed-secao">
    <h3 class="ed-titulo">Valores e regras</h3>
    <div class="row">
      <div class="field"><label for="e-taxa">Taxa associativa R$</label><input class="money" id="e-taxa" type="text" inputmode="decimal" placeholder="Sem taxa" value="${brl(p.taxa)}"></div>
      <div class="field"><label for="e-iof">IOF sobre a mensalidade (%)</label><input class="money" id="e-iof" type="text" inputmode="decimal" placeholder="Sem IOF" value="${brl(p.iof)}"></div>
      <div class="field"><label for="e-minvidas">Mínimo de vidas</label><input id="e-minvidas" type="text" inputmode="numeric" value="${esc(p.vidasMinimas ?? "")}" placeholder="Sem mínimo"></div>
    </div>
    <div class="ed-fid">
      <label class="ed-chave ed-chave-solta"><input type="checkbox" id="e-fid" ${p.fidelidade ? "checked" : ""}><span class="rg-trilho"></span><span class="ed-chave-texto"><b>Prazo de fidelidade</b><small>Para contratação via CNPJ; vai como aviso na cotação</small></span></label>
      <div class="ed-seg" role="radiogroup" aria-label="Meses de fidelidade">${[12, 24].map((m) => `<label><input type="radio" name="e-fid-meses" value="${m}" ${(p.fidelidadeMeses || 12) === m ? "checked" : ""}><span>${m} meses</span></label>`).join("")}</div>
    </div>
  </section>
  <section class="ed-secao">
    <h3 class="ed-titulo">Exibição</h3>
    <div class="ed-chaves">
      <label class="ed-chave"><input type="checkbox" id="e-ativo" ${p.ativo !== false ? "checked" : ""}><span class="rg-trilho"></span><span class="ed-chave-texto"><b>Mostrar na cotação</b><small>O plano entra na lista para cotar</small></span></label>
      <label class="ed-chave"><input type="checkbox" id="e-showex" ${p.mostrarExtras ? "checked" : ""}><span class="rg-trilho"></span><span class="ed-chave-texto"><b>Benefícios na proposta</b><small>Mostra a lista de benefícios</small></span></label>
      <label class="ed-chave"><input type="checkbox" id="e-showobs" ${p.mostrarObservacao ? "checked" : ""}><span class="rg-trilho"></span><span class="ed-chave-texto"><b>Observação na proposta</b><small>Mostra a observação do plano</small></span></label>
      <label class="ed-chave"><input type="checkbox" id="e-adulto" ${p.exigeAdulto ? "checked" : ""}><span class="rg-trilho"></span><span class="ed-chave-texto"><b>Não cotar só menores</b><small>Precisa de alguém com 19 anos ou mais</small></span></label>
    </div>
  </section>
  <section class="ed-secao">
    <h3 class="ed-titulo">Aparência</h3>
    <div class="row ed-aparencia">
      <div class="field"><label for="e-cidade">Cidade da rede</label><input id="e-cidade" type="text" value="${esc(p.cidade || "")}"></div>
      <div class="field"><label for="e-ordem">Ordem na lista</label><input id="e-ordem" type="text" inputmode="numeric" value="${esc(p.ordem ?? "")}"></div>
      <div class="field"><label for="e-cor1">Cor principal</label><span class="ed-cor"><input id="e-cor1" type="color" value="${esc(p.corPrimaria || "#0f9d4f")}"><small>Da operadora</small></span></div>
      <div class="field"><label for="e-cor2">Cor escura</label><span class="ed-cor"><input id="e-cor2" type="color" value="${esc(p.corEscura || "#0b5a45")}"><small>Cabeçalho e rodapé</small></span></div>
    </div>
  </section>
  <section class="ed-secao">
    <h3 class="ed-titulo">Imagens da proposta<span class="ed-titulo-extra">usadas quando a tabela correspondente estiver vazia</span></h3>
    <div class="row">
      <div class="field"><label for="e-imgcop">Coparticipação</label><select id="e-imgcop">${opt(p.imgCopart)}</select></div>
      <div class="field"><label for="e-imgcar">Carências</label><select id="e-imgcar">${opt(p.imgCarencia)}</select></div>
    </div>
  </section>
  </div><div class="ed-coluna">
  <section id="e-adesao" class="ed-secao"${p.categoria === "CNPJ" ? " hidden" : ""}>
    <h3 class="ed-titulo">Adesão<span class="ed-titulo-extra">só pessoa física</span></h3>
    <div class="field"><label for="e-adm">Administradora</label><input id="e-adm" type="text" list="e-adm-lista" value="${esc(p.administradora || "")}" placeholder="Ex.: Qualicorp"><datalist id="e-adm-lista">${[...new Set(S.plans.map((x) => String(x.administradora || "").trim()).filter(Boolean))].sort().map((a) => `<option value="${esc(a)}">`).join("")}</datalist></div>
    <div class="field"><label for="e-ent">Entidades que o titular pode usar</label><small class="ed-ajuda">Uma por linha: sigla – público, como UNIPRO – Profissionais liberais. Na cotação, escolher a entidade mostra só os planos que a aceitam.</small><textarea id="e-ent" style="min-height:72px">${esc(p.entidades || "")}</textarea></div>
  </section>
  <section class="ed-secao">
    <h3 class="ed-titulo">Onde vale</h3>
    <div class="field"><label for="e-area">Área de comercialização</label><small class="ed-ajuda">Uma linha por estado, como MG: Uberlândia, Araguari. Define em quais cidades o plano aparece na cotação.</small><textarea id="e-area">${esc(p.areaComercializacao || "")}</textarea></div>
    <div class="field"><label for="e-rede">Rede hospitalar</label><small class="ed-ajuda">Um hospital por linha.</small><textarea id="e-rede">${esc(p.rede || "")}</textarea></div>
  </section>
  <section class="ed-secao">
    <h3 class="ed-titulo">Textos da proposta</h3>
    <div class="field"><label for="e-desc">Observação do plano <span class="ed-opcional">opcional</span></label><small class="ed-ajuda">Aparece na imagem e no link quando "Observação na proposta" está ligada.</small><textarea id="e-desc">${esc(p.descricao || "")}</textarea></div>
    <div class="field"><label for="e-extras">Benefícios do plano</label><small class="ed-ajuda">Um por linha. Aparecem na proposta quando "Benefícios na proposta" está ligado.</small><textarea id="e-extras">${esc(p.extras || "")}</textarea></div>
    <div class="field"><label for="e-copart">Como funciona a coparticipação</label><textarea id="e-copart">${esc(p.copartTexto || "")}</textarea></div>
  </section>
  <section class="ed-secao">
    <h3 class="ed-titulo">Tabelas da proposta</h3>
    <p class="ed-ajuda">1ª linha com os títulos; colunas separadas por | . Quando preenchida, a tabela substitui a imagem.</p>
    <div class="field"><label for="e-tcop">Coparticipação</label><textarea id="e-tcop" class="mono">${esc(p.copartTabela || "")}</textarea></div>
    <div class="field"><label for="e-ncop">Observação abaixo da coparticipação <span class="ed-opcional">opcional</span></label><input id="e-ncop" type="text" value="${esc(p.copartNota || "")}"></div>
    <div class="field"><label for="e-tcar">Carências</label><textarea id="e-tcar" class="mono">${esc(p.carenciaTabela || "")}</textarea></div>
    <div class="field"><label for="e-ncar">Observação abaixo das carências <span class="ed-opcional">opcional</span></label><input id="e-ncar" type="text" value="${esc(p.carenciaNota || "")}"></div>
  </section>
  </div></div>
  <div class="actions modal-acoes"><button class="btn primary" id="e-save">Salvar plano</button><button class="btn" id="e-cancel">Cancelar</button>${isNew ? "" : `<button class="btn danger" id="e-del">Excluir plano</button>`}</div>
  <div id="e-confirm" hidden class="status">Excluir <b>${esc(!isNew && grupoDoPlano(p).length > 1 ? `${p.nome} · ${nomeDoCadastro(p)}` : p.nome)}</b> de vez? <div class="actions" style="margin-top:8px"><button class="btn danger" id="e-del2">Sim, excluir</button><button class="btn" id="e-del-no">Manter</button></div></div>
`;
  $("#modal").scrollTop = 0;
  setTimeout(() => $("#e-nome").focus(), 0);
  // Com 3 faixas, a linha de 19 a 23 vale para todas as idades até 58 anos.
  const aplicarModeloFaixas = () => {
    const tres = $("#e-fx3").checked;
    ed.querySelectorAll("tr[data-faixa]").forEach((tr) => {
      const i = Number(tr.dataset.faixa);
      tr.hidden = tres && i >= 2 && i <= 8;
      if (i === 1) tr.querySelector(".ed-faixa").textContent = tres ? "19 a 58 anos" : FAIXAS[1] + " anos";
    });
  };
  // Cada aba mostra uma das tabelas de preço do plano.
  ed.querySelectorAll(".ed-abas [data-tabela]").forEach((b) => (b.onclick = () => {
    abaDaTabela = Number(b.dataset.tabela);
    ed.querySelectorAll(".ed-abas [data-tabela]").forEach((x) => x.setAttribute("aria-selected", String(x === b)));
    ed.querySelectorAll(".ed-tabela[data-tabela]").forEach((d) => (d.hidden = d.dataset.tabela !== b.dataset.tabela));
  }));
  $("#e-fx3").onchange = aplicarModeloFaixas;
  aplicarModeloFaixas();
  // Administradora e entidades são só do plano de pessoa física por adesão: no CNPJ os campos somem.
  $("#e-cat").onchange = () => {
    const cnpj = $("#e-cat").value === "CNPJ";
    $("#e-adesao").hidden = cnpj;
    if (isNew) $("#e-fid").checked = cnpj;
  };
  // Escolher 12 ou 24 meses já liga o prazo de fidelidade.
  const mesesDeFidelidade = () => Number(ed.querySelector('input[name="e-fid-meses"]:checked')?.value) || 12;
  ed.querySelectorAll('input[name="e-fid-meses"]').forEach((r) => r.addEventListener("change", () => ($("#e-fid").checked = true)));
  // Trocar a administradora ou as entidades abre a outra tabela do mesmo plano; com alteração não salva, pergunta antes.
  const camposDoEditor = () => JSON.stringify([...ed.querySelectorAll('[id^="e-"], [name="e-fid-meses"]')].filter((c) => c.matches("input,select,textarea") && c.id !== "e-paste").map((c) => (c.matches('[type="checkbox"],[type="radio"]') ? c.checked : c.value)));
  const aoAbrir = camposDoEditor();
  const selAdm = $("#ed-adm"), selEnt = $("#ed-ent");
  if (selAdm) {
    const abrirCadastro = (id) => { planoVisto = id; renderCat(); closeModal(); openEditor(S.plans.find((x) => x.id === id)); };
    const pedirTroca = (sel) => {
      const id = sel.value;
      if (id === p.id) return;
      if (camposDoEditor() === aoAbrir) { abrirCadastro(id); return; }
      $("#ed-trocar").hidden = false;
      $("#ed-trocar-sim").onclick = () => abrirCadastro(id);
      $("#ed-trocar-nao").onclick = () => { selAdm.value = selEnt.value = p.id; $("#ed-trocar").hidden = true; };
    };
    selAdm.onchange = () => pedirTroca(selAdm);
    selEnt.onchange = () => pedirTroca(selEnt);
  }
  $("#e-cancel").onclick = closeModal;
  $("#e-x").onclick = closeModal;
  wireUpdater();
  $("#e-paste").addEventListener("input", () => {
    const rows = colarPlanilha($("#e-paste").value);
    const { sufixo, nome } = tabelas[abaDaTabela];
    rows.forEach((r, i) => { $(`#e-fe${sufixo}-${i}`).value = r.enf; $(`#e-fa${sufixo}-${i}`).value = r.apto; });
    if (rows.length) toast(`${rows.length} faixa${rows.length > 1 ? "s" : ""} preenchida${rows.length > 1 ? "s" : ""}${tabelas.length > 1 ? ` em ${nome}` : ""}. Confira e clique em Salvar plano.`);
  });
  if (!isNew) {
    $("#e-del").onclick = () => ($("#e-confirm").hidden = false);
    $("#e-del-no").onclick = () => ($("#e-confirm").hidden = true);
    $("#e-del2").onclick = async () => {
      try {
        await api(`/api/planos/${encodeURIComponent(p.id)}`, { metodo: "DELETE" });
        await carregarPlanos();
        closeModal();
        render();
        avisoCentral("Plano excluído com sucesso");
      } catch (e) {
        toast("Não deu para excluir: " + e.message, "erro");
      }
    };
  }
  $("#e-save").onclick = async () => {
    const nome = $("#e-nome").value.trim();
    if (!nome) { toast("Dê um nome ao plano.", "erro"); return; }
    // Com 3 faixas, a linha de 19 a 23 anos vale para todas as idades até 58.
    const tres = $("#e-fx3").checked;
    const lerTabela = (sufixo) => {
      const ler = (col) => FAIXAS.map((_, i) => parseBRL($(`#e-f${col}${sufixo}-${tres && i >= 1 && i <= 8 ? 1 : i}`).value));
      return { enf: ler("e"), apto: ler("a") };
    };
    const preenchida = (c) => (c.some((x) => x != null) ? c : null);
    const principal = lerTabela(""), familia = temFamilia ? lerTabela("-fam") : null;
    const porVidas = Array.isArray(p.tabelasPorVidas) && p.tabelasPorVidas.length
      ? [...p.tabelasPorVidas].sort((a, b) => a.aPartirDe - b.aPartirDe).map((tb, k) => { const lida = lerTabela("-g" + k); return { ...tb, faixasEnf: lida.enf, faixasApto: lida.apto }; })
      : p.tabelasPorVidas ?? null;
    const data = {
      nome, categoria: $("#e-cat").value, subtitulo: $("#e-sub").value.trim(),
      enfermaria: p.enfermaria ?? null, apartamento: p.apartamento ?? null, taxa: parseBRL($("#e-taxa").value), iof: lerPercentual($("#e-iof").value),
      odonto: !!p.odonto, fidelidade: $("#e-fid").checked, fidelidadeMeses: mesesDeFidelidade() === 12 ? null : mesesDeFidelidade(), ativo: $("#e-ativo").checked, mostrarExtras: $("#e-showex").checked, mostrarObservacao: $("#e-showobs").checked, exigeAdulto: $("#e-adulto").checked,
      corPrimaria: $("#e-cor1").value, corEscura: $("#e-cor2").value, cidade: $("#e-cidade").value.trim(), ordem: parseBRL($("#e-ordem").value) ?? 0,
      areaComercializacao: $("#e-area").value.trim(),
      // Plano CNPJ não tem administradora nem entidades.
      administradora: $("#e-cat").value === "CNPJ" ? "" : $("#e-adm").value.trim(),
      entidades: $("#e-cat").value === "CNPJ" ? "" : $("#e-ent").value.trim(),
      rede: $("#e-rede").value.trim(), descricao: $("#e-desc").value.trim(), extras: $("#e-extras").value.trim(), copartTexto: $("#e-copart").value.trim(),
      copartTabela: $("#e-tcop").value.trim(), copartNota: $("#e-ncop").value.trim(), carenciaTabela: $("#e-tcar").value.trim(), carenciaNota: $("#e-ncar").value.trim(),
      imgCopart: $("#e-imgcop").value, imgCarencia: $("#e-imgcar").value,
      faixasModelo: $("#e-fx3").checked ? "3" : "",
      faixasEnfFamilia: familia ? preenchida(familia.enf) : p.faixasEnfFamilia ?? null, faixasAptoFamilia: familia ? preenchida(familia.apto) : p.faixasAptoFamilia ?? null,
      tabelasPorVidas: porVidas, vidasMinimas: Math.round(parseBRL($("#e-minvidas").value) ?? 0) || null,
      faixasEnf: principal.enf, faixasApto: principal.apto,
    };
    const btn = $("#e-save");
    btn.disabled = true;
    try {
      const salvo = await api(isNew ? "/api/planos" : `/api/planos/${encodeURIComponent(p.id)}`, { metodo: isNew ? "POST" : "PUT", json: data });
      delete S.over[salvo.id];
      abaDosPlanos = salvo.categoria;
      await carregarPlanos();
      closeModal();
      render();
      avisoCentral("Plano salvo com sucesso");
    } catch (e) {
      toast("Não deu para salvar: " + e.message, "erro");
      btn.disabled = false;
    }
  };
}

export function iniciarPlanos() {
  $("#novo").onclick = () => openEditor(null);
  $("#cat-busca").addEventListener("input", renderCat);
  $("#modal").addEventListener("mousedown", (e) => { if (e.target.id === "modal") closeModal(); });
  // Ao sair do campo, o preço aparece como foi entendido: "1500" vira "1.500,00". O IOF é porcentagem e fica como está.
  $("#modal").addEventListener("change", (e) => { const v = e.target.matches("input.money:not(#e-iof)") ? parseBRL(e.target.value) : null; if (v != null) e.target.value = brl(v); });
  addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#modal").hidden) closeModal(); });
}
