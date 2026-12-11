// Editor das tabelas de coparticipação e carências: cada linha tem um campo para o texto (procedimento ou
// cobertura) e um campo para cada valor. O plano continua guardando o mesmo texto de antes, no textarea
// original (1ª linha com os títulos, colunas separadas por |): o editor só lê e escreve nele.
import { esc } from "./html.js";

const ICONE = {
  tirar: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  mais: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  texto: '<path d="M4 7V4h16v3"/><path d="M9 20h6"/><path d="M12 4v16"/>',
  grade: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18"/><path d="M3 15h18"/><path d="M9 3v18"/>',
};
const svg = (n) => `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONE[n]}</svg>`;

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
  let modoTexto = false;
  let tabela = lerTabela(campo.value, titulosPadrao);

  const salvar = () => { campo.value = escreverTabela(tabela); };

  function desenhar(foco) {
    const n = tabela.titulos.length;
    const valores = tabela.titulos.slice(1);
    caixa.innerHTML = `
      <div class="tg-rolagem"${modoTexto ? " hidden" : ""}>
        <div class="tg-grade" style="--valores:${n - 1}">
          <div class="tg-cab">
            <span class="tg-num" aria-hidden="true">#</span>
            <input class="tg-titulo" data-col="0" value="${esc(tabela.titulos[0])}" aria-label="Título da coluna do texto">
            ${valores.map((t, i) => `<span class="tg-titulo-valor"><input class="tg-titulo" data-col="${i + 1}" value="${esc(t)}" aria-label="Título da coluna ${i + 2}">${n > 2 ? `<button type="button" class="tg-btn tg-tirar-col" data-col="${i + 1}" title="Remover a coluna ${esc(t || i + 2)}" aria-label="Remover a coluna ${esc(t || i + 2)}">${svg("tirar")}</button>` : ""}</span>`).join("")}
            <span></span>
          </div>
          ${tabela.itens.map((l, r) => `<div class="tg-linha" data-linha="${r}">
            <span class="tg-num">${r + 1}</span>
            <input class="tg-texto" data-linha="${r}" data-col="0" value="${esc(l[0])}" title="${esc(l[0])}" placeholder="${esc(exemplo[0] || tabela.titulos[0])}" aria-label="${esc(tabela.titulos[0] || "Texto")}, linha ${r + 1}">
            ${valores.map((t, i) => `<input class="tg-valor" data-linha="${r}" data-col="${i + 1}" value="${esc(l[i + 1])}" placeholder="${esc(exemplo[i + 1] || t)}" aria-label="${esc(t || "Valor")}, linha ${r + 1}" data-rotulo="${esc(t)}">`).join("")}
            <span class="tg-acoes">
              <button type="button" class="tg-btn tg-perigo" data-acao="tirar" title="Remover a linha" aria-label="Remover a linha ${r + 1}">${svg("tirar")}</button>
            </span>
          </div>`).join("")}
        </div>
        ${tabela.itens.length ? "" : '<p class="tg-vazia">Nenhuma linha ainda. Sem tabela, a proposta usa a imagem escolhida em "Imagens da proposta".</p>'}
      </div>
      <div class="tg-rodape">
        ${modoTexto ? "" : `<button type="button" class="btn compacto tg-nova-linha">${svg("mais")}Adicionar linha</button>
        <button type="button" class="btn compacto tg-nova-col">${svg("mais")}Adicionar coluna</button>`}
        <button type="button" class="btn compacto tg-modo" aria-pressed="${modoTexto}">${svg(modoTexto ? "grade" : "texto")}${modoTexto ? "Voltar para as linhas" : "Editar como texto"}</button>
      </div>`;
    if (modoTexto) {
      campo.hidden = false;
    } else {
      campo.hidden = true;
    }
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

  // Enter no último campo da linha abre uma linha nova, como numa planilha.
  caixa.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.shiftKey || !e.target.matches(".tg-valor, .tg-texto")) return;
    e.preventDefault();
    const r = Number(e.target.dataset.linha);
    if (r === tabela.itens.length - 1 && e.target.matches(".tg-valor:last-of-type")) {
      tabela.itens.push(tabela.titulos.map(() => ""));
      salvar();
      desenhar(`.tg-texto[data-linha="${r + 1}"]`);
    } else {
      const campos = [...caixa.querySelectorAll(".tg-texto, .tg-valor")];
      campos[campos.indexOf(e.target) + 1]?.focus();
    }
  });

  caixa.addEventListener("click", (e) => {
    const botao = e.target.closest("button");
    if (!botao) return;
    if (botao.classList.contains("tg-modo")) {
      if (modoTexto) tabela = lerTabela(campo.value, titulosPadrao);
      modoTexto = !modoTexto;
      desenhar(modoTexto ? null : ".tg-modo");
      if (modoTexto) campo.focus();
      return;
    }
    if (botao.classList.contains("tg-nova-linha")) {
      tabela.itens.push(tabela.titulos.map(() => ""));
      desenhar(`.tg-texto[data-linha="${tabela.itens.length - 1}"]`);
      salvar();
      return;
    }
    if (botao.classList.contains("tg-nova-col")) {
      tabela.titulos.push(`Coluna ${tabela.titulos.length + 1}`);
      tabela.itens.forEach((l) => l.push(""));
      salvar();
      desenhar(`.tg-titulo[data-col="${tabela.titulos.length - 1}"]`);
      return;
    }
    if (botao.classList.contains("tg-tirar-col")) {
      const col = Number(botao.dataset.col);
      const comValor = tabela.itens.some((l) => l[col]);
      if (comValor && !confirm(`Remover a coluna "${tabela.titulos[col]}" e os valores dela?`)) return;
      tabela.titulos.splice(col, 1);
      tabela.itens.forEach((l) => l.splice(col, 1));
      salvar();
      desenhar(".tg-nova-col");
      return;
    }
    const r = Number(botao.closest(".tg-linha")?.dataset.linha);
    if (Number.isNaN(r)) return;
    if (botao.dataset.acao !== "tirar") return;
    tabela.itens.splice(r, 1);
    salvar();
    desenhar(tabela.itens.length ? `.tg-linha[data-linha="${Math.min(r, tabela.itens.length - 1)}"] [data-acao="tirar"]` : ".tg-nova-linha");
  });

  // O texto pode mudar por fora: no modo texto e quando o material da operadora preenche a tabela.
  campo.addEventListener("input", () => { tabela = lerTabela(campo.value, titulosPadrao); if (!modoTexto) desenhar(); });

  desenhar();
  return { recarregar: () => { tabela = lerTabela(campo.value, titulosPadrao); desenhar(); } };
}
