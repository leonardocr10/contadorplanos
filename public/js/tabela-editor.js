// Editor das tabelas de coparticipação e carências: cada linha tem um campo para o texto (procedimento ou
// cobertura) e um campo para cada valor. O plano continua guardando o mesmo texto de antes, no textarea
// original (1ª linha com os títulos, colunas separadas por |): o editor só lê e escreve nele.
import { esc } from "./html.js";

// Texto do plano para linhas e colunas. A barra separa as colunas, por isso ela não pode ficar dentro de um campo.
export function lerTabela(texto, titulosPadrao) {
  const linhas = String(texto || "").split("\n").map((l) => l.split("|").map((c) => c.trim())).filter((l) => l.some(Boolean));
  const [titulos = titulosPadrao, ...itens] = linhas;
  const colunas = Math.max(2, titulos.length, ...itens.map((l) => l.length));
  const completar = (l, padrao = []) => Array.from({ length: colunas }, (_, i) => l[i] ?? padrao[i] ?? "");
  return { titulos: completar(titulos, titulosPadrao), itens: itens.map((l) => completar(l)) };
}

export function escreverTabela({ titulos, itens }) {
  const limpar = (c) => String(c ?? "").replace(/\|/g, "/").replace(/\s*\n\s*/g, " ").trim();
  // Colunas vazias no fim da linha saem: a linha fica como estava antes, sem uma coluna a mais.
  const semVaziasNoFim = (l) => { const c = [...l]; while (c.length > 1 && !c.at(-1)) c.pop(); return c; };
  const usadas = itens.map((l) => semVaziasNoFim(l.map(limpar))).filter((l) => l.some(Boolean));
  // Sem nenhuma linha preenchida a tabela fica vazia: a proposta volta a usar a imagem.
  if (!usadas.length) return "";
  return [titulos.map(limpar), ...usadas].map((l) => l.join(" | ")).join("\n");
}

export function montarEditorDeTabela(campo, { titulosPadrao, exemplo = [] }) {
  const caixa = document.createElement("div");
  caixa.className = "tg";
  campo.before(caixa);
  campo.classList.add("tg-fonte");
  campo.hidden = true;
  let tabela = lerTabela(campo.value, titulosPadrao);

  const salvar = () => { campo.value = escreverTabela(tabela); };

  function desenhar(foco) {
    const n = tabela.titulos.length;
    const valores = tabela.titulos.slice(1);
    caixa.innerHTML = `
      <div class="tg-rolagem">
        <div class="tg-grade" style="--valores:${n - 1}">
          <div class="tg-cab">
            <span class="tg-num" aria-hidden="true">#</span>
            <input class="tg-titulo" data-col="0" value="${esc(tabela.titulos[0])}" aria-label="Título da coluna do texto">
            ${valores.map((t, i) => `<input class="tg-titulo" data-col="${i + 1}" value="${esc(t)}" title="${esc(t)}" aria-label="Título da coluna ${i + 2}">`).join("")}
          </div>
          ${tabela.itens.map((l, r) => `<div class="tg-linha" data-linha="${r}">
            <span class="tg-num">${r + 1}</span>
            <input class="tg-texto" data-linha="${r}" data-col="0" value="${esc(l[0])}" title="${esc(l[0])}" placeholder="${esc(exemplo[0] || tabela.titulos[0])}" aria-label="${esc(tabela.titulos[0] || "Texto")}, linha ${r + 1}">
            ${valores.map((t, i) => `<input class="tg-valor" data-linha="${r}" data-col="${i + 1}" value="${esc(l[i + 1])}" placeholder="${esc(exemplo[i + 1] || t)}" aria-label="${esc(t || "Valor")}, linha ${r + 1}" data-rotulo="${esc(t)}">`).join("")}
          </div>`).join("")}
        </div>
        ${tabela.itens.length ? "" : '<p class="tg-vazia">Nenhuma linha ainda: as linhas vêm da tabela importada em "Atualizar com nova tabela". Sem tabela, a proposta usa a imagem escolhida em "Imagens da proposta".</p>'}
      </div>
`;
    if (foco) caixa.querySelector(foco)?.focus();
  }

  caixa.addEventListener("input", (e) => {
    const alvo = e.target, col = Number(alvo.dataset.col);
    if (alvo.classList.contains("tg-titulo")) tabela.titulos[col] = alvo.value;
    else if (alvo.dataset.linha != null) tabela.itens[Number(alvo.dataset.linha)][col] = alvo.value;
    else return;
    if (alvo.classList.contains("tg-texto")) alvo.title = alvo.value;
    salvar();
  });

  // Enter passa para o próximo campo, como numa planilha.
  caixa.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.shiftKey || !e.target.matches(".tg-valor, .tg-texto")) return;
    e.preventDefault();
    const campos = [...caixa.querySelectorAll(".tg-texto, .tg-valor")];
    campos[campos.indexOf(e.target) + 1]?.focus();
  });

  // O texto muda por fora quando o material da operadora preenche a tabela.
  campo.addEventListener("input", () => { tabela = lerTabela(campo.value, titulosPadrao); desenhar(); });

  desenhar();
  return { recarregar: () => { tabela = lerTabela(campo.value, titulosPadrao); desenhar(); } };
}

// Listas de uma coluna (entidades e rede hospitalar), no mesmo visual de planilha. O campo continua com um
// item por linha, como antes: o editor só lê e escreve nele. A última linha fica vazia para incluir um item;
// apagar o texto de uma linha tira o item ao salvar, como apagar a linha no texto.
export const lerLista = (texto) => String(texto || "").split("\n").filter((l) => l.trim());
export const escreverLista = (itens) => itens.filter((l) => String(l).trim()).join("\n");

export function montarEditorDeLista(campo, { titulo, exemplo = "" }) {
  const caixa = document.createElement("div");
  caixa.className = "tg tg-lista";
  campo.before(caixa);
  campo.classList.add("tg-fonte");
  campo.hidden = true;
  let itens = lerLista(campo.value);

  const X = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
  const linha = (texto, r, nova) => `<div class="tg-linha${nova ? " tg-nova" : ""}" data-linha="${r}">
      ${nova ? `<span class="tg-num"><button type="button" class="tg-btn tg-mais" title="Cadastrar ${esc(titulo.toLowerCase())}" aria-label="Cadastrar ${esc(titulo.toLowerCase())}">+</button></span>` : `<span class="tg-num">${r + 1}</span>`}
      <input class="tg-texto" data-linha="${r}" value="${esc(texto)}" title="${esc(texto)}" placeholder="${nova ? esc(exemplo) : ""}" aria-label="${esc(titulo)}, ${nova ? "novo item" : `linha ${r + 1}`}">
      <span class="tg-acoes">${nova ? "" : `<button type="button" class="tg-btn tg-tirar" data-linha="${r}" title="Excluir" aria-label="Excluir ${esc(titulo.toLowerCase())} da linha ${r + 1}">${X}</button>`}</span>
    </div>`;

  function desenhar(foco) {
    caixa.innerHTML = `<div class="tg-rolagem"><div class="tg-grade" style="--valores:0">
        <div class="tg-cab"><span class="tg-num" aria-hidden="true">#</span><span class="tg-titulo">${esc(titulo)}</span><span></span></div>
        ${itens.map((t, r) => linha(t, r)).join("")}${linha("", itens.length, true)}
      </div></div>`;
    if (foco) {
      const alvo = caixa.querySelector(foco);
      alvo?.focus();
      alvo?.setSelectionRange?.(alvo.value.length, alvo.value.length);
    }
  }

  caixa.addEventListener("input", (e) => {
    const alvo = e.target;
    if (!alvo.classList.contains("tg-texto")) return;
    const r = Number(alvo.dataset.linha);
    itens[r] = alvo.value;
    alvo.title = alvo.value;
    campo.value = escreverLista(itens);
    // Escreveu na linha vazia: ela vira item e aparece outra vazia embaixo.
    if (r === itens.length - 1 && alvo.closest(".tg-nova")) desenhar(`.tg-texto[data-linha="${r}"]`);
  });

  caixa.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || !e.target.matches(".tg-texto")) return;
    e.preventDefault();
    const campos = [...caixa.querySelectorAll(".tg-texto")];
    campos[campos.indexOf(e.target) + 1]?.focus();
  });

  caixa.addEventListener("click", async (e) => {
    const botao = e.target.closest("button");
    if (!botao) return;
    // O + leva para a linha vazia do fim, onde o item novo é digitado.
    if (botao.classList.contains("tg-mais")) { caixa.querySelector(".tg-nova .tg-texto").focus(); return; }
    if (!botao.classList.contains("tg-tirar")) return;
    const r = Number(botao.dataset.linha);
    const texto = String(itens[r] || "").trim();
    if (texto) {
      const { confirmar } = await import("./grade.js");
      if (!(await confirmar({ titulo: `Excluir ${titulo.toLowerCase()}`, texto: `Deseja realmente excluir <b>${esc(texto)}</b>?`, botao: "Excluir", perigo: true }))) return;
    }
    itens.splice(r, 1);
    campo.value = escreverLista(itens);
    desenhar();
  });

  // O texto muda por fora quando o material da operadora preenche a rede.
  campo.addEventListener("input", () => { itens = lerLista(campo.value); desenhar(); });

  desenhar();
}
