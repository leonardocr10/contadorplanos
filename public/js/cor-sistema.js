/* Cor do sistema: o usuário escolhe a cor de destaque (botões, menu, seleção) no botão da paleta, no alto do menu.
   A escolha fica no navegador e vale na hora. Este script roda no <head>, antes da página aparecer, para não
   piscar a cor padrão ao carregar. As cores de cada opção ficam no app.css ([data-cor]). */
(() => {
  const CHAVE = "cotador.cor";
  const CORES = [
    { valor: "verde", nome: "Verde", amostra: "#0f9d4f" },
    { valor: "rosa", nome: "Rosa", amostra: "#d6336c" },
    { valor: "azul", nome: "Azul", amostra: "#2f6fd6" },
    { valor: "verde-agua", nome: "Verde-água", amostra: "#0f8a7c" },
    { valor: "laranja", nome: "Laranja", amostra: "#c4570c" },
    { valor: "grafite", nome: "Grafite", amostra: "#5b6270" },
  ];
  const raiz = document.documentElement;
  const aplicar = (valor) => {
    const cor = CORES.find((c) => c.valor === valor) ? valor : "verde";
    if (cor === "verde") delete raiz.dataset.cor; else raiz.dataset.cor = cor;
    return cor;
  };
  let guardada = null;
  try { guardada = localStorage.getItem(CHAVE); } catch {}
  aplicar(guardada);

  document.addEventListener("DOMContentLoaded", () => {
    const caixa = document.getElementById("cor-sistema");
    if (!caixa) return;
    const nome = document.getElementById("cor-sistema-nome");
    const opcoes = caixa.querySelector(".cor-opcoes");
    opcoes.innerHTML = CORES.map((c) => `<label class="cor-opcao" title="${c.nome}" style="--amostra:${c.amostra}">
      <input type="radio" name="cor-sistema" value="${c.valor}"><span class="sr">${c.nome}</span></label>`).join("");
    const pintar = (cor) => {
      opcoes.querySelectorAll("input").forEach((i) => { i.checked = i.value === cor; });
      nome.textContent = CORES.find((c) => c.valor === cor).nome;
    };
    pintar(aplicar(guardada));
    opcoes.addEventListener("change", (e) => {
      const cor = aplicar(e.target.value);
      try { localStorage.setItem(CHAVE, cor); } catch {}
      pintar(cor);
    });
    // O botão da paleta, no alto do menu, abre e fecha as cores; clicar fora ou apertar Esc fecha.
    const botao = document.getElementById("menu-cor-botao");
    if (!botao) return;
    const abrir = (aberto) => {
      caixa.hidden = !aberto;
      botao.setAttribute("aria-expanded", String(aberto));
      if (aberto) opcoes.querySelector("input:checked")?.focus();
    };
    botao.onclick = () => abrir(caixa.hidden);
    document.addEventListener("click", (e) => { if (!caixa.hidden && !e.target.closest("#menu-cor")) abrir(false); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !caixa.hidden) { abrir(false); botao.focus(); } });
  });
})();
