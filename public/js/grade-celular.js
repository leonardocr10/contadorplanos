/* Grades no celular: cada linha vira um cartão (ver "Grades no celular" em app.css). Para o cartão mostrar o nome de
   cada informação, a célula recebe o título da coluna em data-rotulo. Só aparência: nada da grade muda de função.
   As telas redesenham as grades a cada filtro ou página; o observador rotula de novo o que aparecer. */
(() => {
  const textoDoTitulo = (th) => {
    const c = th.cloneNode(true);
    c.querySelectorAll("i, svg, .so-leitor, .sr").forEach((x) => x.remove());
    return c.textContent.replace(/\s+/g, " ").trim();
  };

  const rotular = (tabela) => {
    const titulos = [];
    for (const th of tabela.querySelectorAll(":scope > thead > tr:last-child > th")) {
      const t = textoDoTitulo(th);
      for (let i = 0; i < (th.colSpan || 1); i++) titulos.push(t);
    }
    if (!titulos.length) return;
    for (const tr of tabela.querySelectorAll(":scope > tbody > tr")) {
      let col = 0;
      for (const td of tr.children) {
        const t = titulos[col] || "";
        col += td.colSpan || 1;
        // Nome do cliente (1ª coluna), ações e células que ocupam várias colunas dispensam o rótulo.
        const semRotulo = td === tr.firstElementChild || td.colSpan > 1 || td.querySelector(":scope > .grade-acoes") || !t || /^a[çc][õo]es$/i.test(t);
        if (semRotulo) td.removeAttribute("data-rotulo");
        else if (td.dataset.rotulo !== t) td.dataset.rotulo = t;
      }
    }
  };

  let agendado = false;
  const rotularTudo = () => {
    agendado = false;
    document.querySelectorAll("table.grade-tabela").forEach(rotular);
  };
  const agendar = () => {
    if (agendado) return;
    agendado = true;
    requestAnimationFrame(rotularTudo);
  };

  document.addEventListener("DOMContentLoaded", () => {
    rotularTudo();
    new MutationObserver(agendar).observe(document.body, { childList: true, subtree: true });
  });
})();
