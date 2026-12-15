/* Menu lateral fixo ou recolhido (só no computador). O cadeado fechado deixa o menu sempre aberto; aberto,
   o menu recolhe para a faixa de ícones e abre por cima da tela ao passar o mouse. A escolha fica no navegador. */
(() => {
  const CHAVE = "cotador.menu";
  const corpo = document.body;
  let guardado = null;
  try { guardado = localStorage.getItem(CHAVE); } catch {}
  // Aplicado antes do resto da página aparecer, para o menu não abrir e fechar ao carregar.
  corpo.classList.toggle("menu-recolhido", guardado === "recolhido");

  document.addEventListener("DOMContentLoaded", () => {
    const menu = document.querySelector("header.top");
    const cadeado = document.getElementById("menu-cadeado");
    const pintar = () => {
      const fixo = !corpo.classList.contains("menu-recolhido");
      cadeado.classList.toggle("fixado", fixo);
      cadeado.setAttribute("aria-pressed", String(fixo));
      cadeado.title = fixo ? "Menu fixo: clique para recolher" : "Menu recolhido: clique para fixar";
      cadeado.querySelector(".sr").textContent = fixo ? "Menu fixo" : "Menu recolhido";
    };
    cadeado.onclick = () => {
      const recolher = !corpo.classList.contains("menu-recolhido");
      corpo.classList.toggle("menu-recolhido", recolher);
      try { localStorage.setItem(CHAVE, recolher ? "recolhido" : "fixo"); } catch {}
      // Ao recolher, o mouse ainda está em cima do menu: ele só volta a abrir depois que o mouse sair e voltar.
      if (recolher) menu.classList.add("saindo-do-mouse");
      pintar();
    };
    menu.addEventListener("mouseleave", () => menu.classList.remove("saindo-do-mouse"));
    pintar();

    // No celular o menu é uma faixa que rola para o lado: a tela aberta fica sempre à vista nela.
    const faixa = menu.querySelector(".tabs");
    const celular = matchMedia("(max-width:900px)");
    const mostrarAtiva = () => {
      const ativa = faixa?.querySelector('[aria-selected="true"]');
      if (!celular.matches || !ativa) return;
      const f = faixa.getBoundingClientRect(), b = ativa.getBoundingClientRect();
      if (b.left < f.left + 8 || b.right > f.right - 8) faixa.scrollLeft += b.left - f.left - 8;
    };
    if (faixa) {
      new MutationObserver(mostrarAtiva).observe(faixa, { subtree: true, attributes: true, attributeFilter: ["aria-selected"] });
      celular.addEventListener("change", mostrarAtiva);
      requestAnimationFrame(mostrarAtiva);
      // Com o Financeiro aberto, a faixa mostra só os submenus e a seta de voltar (o resto some pelo CSS).
      // Ao voltar, o menu inteiro reaparece com o Financeiro à vista.
      const grupo = faixa.querySelector(".tabs-grupo");
      grupo?.addEventListener("click", () => requestAnimationFrame(() => {
        if (!celular.matches) return;
        const aberto = grupo.getAttribute("aria-expanded") === "true";
        faixa.scrollLeft = aberto ? 0 : faixa.scrollLeft + grupo.getBoundingClientRect().left - faixa.getBoundingClientRect().left - 8;
      }));
    }
  });
})();
