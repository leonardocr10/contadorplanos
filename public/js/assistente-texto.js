// Texto das respostas do assistente: um markdown simples (parágrafos, negrito, listas, títulos e tabelas).
// Tudo é escapado antes: a resposta da IA nunca vira HTML ou script na tela.
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const inline = (t) => esc(t)
  .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
  .replace(/`([^`]+)`/g, "<code>$1</code>");

const celulasDaLinha = (l) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());

export function markdown(texto) {
  const linhas = String(texto ?? "").replace(/\r/g, "").split("\n");
  const html = [];
  let lista = null, tabelas = 0;
  const fecharLista = () => { if (lista) { html.push(`</${lista}>`); lista = null; } };
  for (let i = 0; i < linhas.length; i++) {
    const l = linhas[i];
    // Tabela: linha com | seguida da linha separadora (|---|---|).
    if (/^\s*\|.*\|\s*$/.test(l) && /^\s*\|?\s*:?-{2,}/.test(linhas[i + 1] ?? "")) {
      fecharLista();
      const cab = celulasDaLinha(l);
      const corpo = [];
      i += 2;
      while (i < linhas.length && /^\s*\|.*\|\s*$/.test(linhas[i])) corpo.push(celulasDaLinha(linhas[i++]));
      i--;
      html.push(`<div class="assist-tabela" data-tabela="${tabelas++}"><table><thead><tr>${cab.map((c) => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>${corpo.map((r) => `<tr>${cab.map((_, j) => `<td>${inline(r[j] ?? "")}</td>`).join("")}</tr>`).join("")}</tbody></table><button type="button" class="assist-baixar" data-baixar>Baixar planilha</button></div>`);
      continue;
    }
    const titulo = /^\s*#{1,4}\s+(.*)$/.exec(l);
    if (titulo) { fecharLista(); html.push(`<h4>${inline(titulo[1])}</h4>`); continue; }
    const item = /^\s*([-*•]|\d+[.)])\s+(.*)$/.exec(l);
    if (item) {
      const tipo = /\d/.test(item[1]) ? "ol" : "ul";
      if (lista !== tipo) { fecharLista(); html.push(`<${tipo}>`); lista = tipo; }
      html.push(`<li>${inline(item[2])}</li>`);
      continue;
    }
    fecharLista();
    if (l.trim()) html.push(`<p>${inline(l)}</p>`);
  }
  fecharLista();
  return html.join("");
}

