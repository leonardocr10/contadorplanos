/* Cor e tema do sistema: no alto do menu, o botão da paleta escolhe a cor de destaque (botões, menu, seleção) e o da
   lua/sol troca o tema claro ou escuro. A escolha fica no navegador e vale na hora. Este script roda no
   <head>, antes da página aparecer, para não piscar a cor e o tema padrão ao carregar. As cores ficam no app.css
   ([data-cor] e [data-theme]). */
(() => {
  const CHAVE = "cotador.cor", CHAVE_TEMA = "cotador.tema";
  const CORES = [
    { valor: "verde", nome: "Verde", amostra: "#0f9d4f" },
    { valor: "verde-agua", nome: "Verde-água", amostra: "#0f8a7c" },
    { valor: "oliva", nome: "Oliva", amostra: "#5a761c" },
    { valor: "azul", nome: "Azul", amostra: "#2f6fd6" },
    { valor: "azul-marinho", nome: "Azul-marinho", amostra: "#23468f" },
    { valor: "roxo", nome: "Roxo", amostra: "#7048c8" },
    { valor: "rosa", nome: "Rosa", amostra: "#d6336c" },
    { valor: "vermelho", nome: "Vermelho", amostra: "#c93636" },
    { valor: "laranja", nome: "Laranja", amostra: "#c4570c" },
    { valor: "mostarda", nome: "Mostarda", amostra: "#8f6800" },
    { valor: "marrom", nome: "Marrom", amostra: "#8b5a35" },
    { valor: "grafite", nome: "Grafite", amostra: "#5b6270" },
  ];
  // Automático segue o tema do aparelho (claro ou escuro).
  const TEMAS = [{ valor: "auto", nome: "Automático" }, { valor: "light", nome: "Claro" }, { valor: "dark", nome: "Escuro" }];
  const raiz = document.documentElement;
  const aplicar = (valor) => {
    const cor = CORES.find((c) => c.valor === valor) ? valor : "verde";
    if (cor === "verde") delete raiz.dataset.cor; else raiz.dataset.cor = cor;
    return cor;
  };
  const aplicarTema = (valor) => {
    const tema = TEMAS.find((t) => t.valor === valor) ? valor : "auto";
    if (tema === "auto") delete raiz.dataset.theme; else raiz.dataset.theme = tema;
    return tema;
  };
  const ler = (chave) => { try { return localStorage.getItem(chave); } catch { return null; } };
  const guardar = (chave, valor) => { try { localStorage.setItem(chave, valor); } catch {} };
  const guardada = ler(CHAVE), temaGuardado = ler(CHAVE_TEMA);
  aplicar(guardada);
  aplicarTema(temaGuardado);

  // Tema: o botão da lua (no claro) ou do sol (no escuro), no alto do menu, troca entre claro e escuro.
  // Sem escolha guardada, vale o tema do aparelho.
  const escuroNoAparelho = window.matchMedia?.("(prefers-color-scheme: dark)");
  const temaAtual = () => raiz.dataset.theme || (escuroNoAparelho?.matches ? "dark" : "light");
  document.addEventListener("DOMContentLoaded", () => {
    const botaoTema = document.getElementById("menu-tema");
    if (!botaoTema) return;
    const pintarTema = () => {
      const escuro = temaAtual() === "dark";
      botaoTema.setAttribute("aria-pressed", String(escuro));
      botaoTema.title = escuro ? "Tema escuro: clique para o claro" : "Tema claro: clique para o escuro";
      botaoTema.querySelector(".sr").textContent = escuro ? "Tema escuro" : "Tema claro";
    };
    botaoTema.onclick = () => {
      const tema = aplicarTema(temaAtual() === "dark" ? "light" : "dark");
      guardar(CHAVE_TEMA, tema);
      pintarTema();
    };
    escuroNoAparelho?.addEventListener?.("change", pintarTema);
    pintarTema();
  });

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
      guardar(CHAVE, cor);
      pintar(cor);
    });
    // O botão da paleta, no alto do menu, abre e fecha a janela; clicar fora ou apertar Esc fecha.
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
