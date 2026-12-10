// Manual de uso (Central de Ajuda): monta a navegação em volta do conteúdo de manual.html, tanto na página sozinha
// quanto dentro do cotador (tela #manual, onde app.js injeta o conteúdo). O texto do manual não muda aqui: só ganha
// o menu das seções com busca, os cartões do índice, a barra de progresso, o botão de voltar ao topo, os links de
// capítulos relacionados e o visualizador de imagens. O estilo fica em css/manual.css.

import { esc } from "./html.js";
import "./sessao.js";

const svg = (corpo) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${corpo}</svg>`;
const ICONES = {
  "primeiros-passos": svg('<path d="M4.5 16.5c-1.5 1.3-2 5-2 5s3.7-.5 5-2c.7-.8.7-2.1-.1-2.9a2.2 2.2 0 0 0-2.9-.1z"/><path d="m12 15-3-3a22 22 0 0 1 2-3.9A12.9 12.9 0 0 1 22 2c0 2.7-.8 7.5-6 11a22.4 22.4 0 0 1-4 2z"/><path d="M9 12H4s.6-3 2-4c1.6-1.1 5 0 5 0M12 15v5s3-.6 4-2c1.1-1.6 0-5 0-5"/>'),
  "nova-cotacao": svg('<circle cx="12" cy="12" r="10"/><path d="M8 12h8M12 8v8"/>'),
  "planos-documentos": svg('<path d="M12.6 2.6A2 2 0 0 0 11.2 2H4a2 2 0 0 0-2 2v7.2a2 2 0 0 0 .6 1.4l8.7 8.7a2.4 2.4 0 0 0 3.4 0l6.6-6.6a2.4 2.4 0 0 0 0-3.4z"/><circle cx="7.5" cy="7.5" r=".5" fill="currentColor"/>'),
  historico: svg('<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5M12 7v5l4 2"/>'),
  aceites: svg('<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>'),
  contratos: svg('<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>'),
  financeiro: svg('<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2"/><path d="M6 12h.01M18 12h.01"/>'),
  configuracoes: svg('<path d="M12.2 2h-.4a2 2 0 0 0-2 2v.2a2 2 0 0 1-1 1.7l-.4.3a2 2 0 0 1-2 0l-.2-.1a2 2 0 0 0-2.7.7l-.2.4a2 2 0 0 0 .7 2.7l.2.1a2 2 0 0 1 1 1.7v.5a2 2 0 0 1-1 1.7l-.2.1a2 2 0 0 0-.7 2.7l.2.4a2 2 0 0 0 2.7.7l.2-.1a2 2 0 0 1 2 0l.4.3a2 2 0 0 1 1 1.7v.2a2 2 0 0 0 2 2h.4a2 2 0 0 0 2-2v-.2a2 2 0 0 1 1-1.7l.4-.3a2 2 0 0 1 2 0l.2.1a2 2 0 0 0 2.7-.7l.2-.4a2 2 0 0 0-.7-2.7l-.2-.1a2 2 0 0 1-1-1.7v-.5a2 2 0 0 1 1-1.7l.2-.1a2 2 0 0 0 .7-2.7l-.2-.4a2 2 0 0 0-2.7-.7l-.2.1a2 2 0 0 1-2 0l-.4-.3a2 2 0 0 1-1-1.7V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>'),
  duvidas: svg('<circle cx="12" cy="12" r="10"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01"/>'),
};
const ICONE_PADRAO = svg('<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/>');
const UI = {
  lupa: '<svg class="lupa" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>',
  menu: svg('<path d="M4 6h16M4 12h16M4 18h10"/>'),
  fechar: svg('<path d="M18 6 6 18M6 6l12 12"/>'),
  topo: svg('<path d="m18 15-6-6-6 6"/>'),
  ampliar: svg('<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>'),
  ant: svg('<path d="m15 18-6-6 6-6"/>'),
  prox: svg('<path d="m9 18 6-6-6-6"/>'),
};
// Capítulos que tratam de assuntos ligados (seguem a ordem da venda e as referências do próprio texto).
const RELACIONADOS = {
  "primeiros-passos": ["nova-cotacao", "aceites", "contratos", "financeiro"],
  "nova-cotacao": ["planos-documentos", "historico", "aceites"],
  "planos-documentos": ["nova-cotacao", "aceites"],
  historico: ["nova-cotacao", "contratos"],
  aceites: ["planos-documentos", "contratos"],
  contratos: ["aceites", "historico", "financeiro"],
  financeiro: ["contratos", "configuracoes"],
  configuracoes: ["primeiros-passos", "historico"],
  duvidas: ["primeiros-passos", "configuracoes"],
};

// Sem acento e em minúsculas, com o mesmo tamanho do texto original (as posições continuam valendo para o trecho).
const normalizar = (t) => Array.from(String(t), (c) => {
  const n = c.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  return n.length === c.length ? n : c;
}).join("");
const slug = (t) => normalizar(t).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const semMovimento = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

// O login atual (perfil e acesso a cada tela), o mesmo que o cotador usa no menu.
async function buscarAcesso() {
  try {
    const r = await fetch("api/eu", { headers: { Accept: "application/json" } });
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}
// data-tela traz uma ou mais telas (basta acesso a uma); "admin" é só para o perfil administrador.
// Acesso "só visualização" também mostra a parte: a pessoa vê a tela.
const liberado = (telas, eu) => !telas || !eu || String(telas).split(/\s+/).some((t) =>
  eu.perfil === "admin" || (t !== "admin" && ["ver", "editar"].includes(eu.permissoes?.[t])));

// Tira do manual as partes das telas que o login não acessa: um tópico (h3 e o que vem até o próximo h3) ou o começo
// do capítulo (do h2 ao primeiro h3). O h3 sem data-tela segue o do h2. Capítulo sem nada liberado sai inteiro, e
// o link que apontava para uma parte retirada vira texto comum.
function filtrarPorAcesso(texto, eu) {
  if (!eu) return;
  texto.querySelectorAll("section.cap").forEach((sec) => {
    const h2 = sec.querySelector(":scope > h2");
    const telaCap = h2?.dataset.tela;
    const blocos = [{ tela: telaCap, els: [] }];
    for (const el of [...sec.children]) {
      if (el === h2) continue;
      if (el.tagName === "H3") blocos.push({ tela: el.dataset.tela || telaCap, els: [el] });
      else blocos.at(-1).els.push(el);
    }
    const ficam = blocos.filter((b) => b.els.length && liberado(b.tela, eu));
    if (!ficam.length) return sec.remove();
    const saem = blocos.filter((b) => !ficam.includes(b));
    saem.forEach((b) => b.els.forEach((el) => el.remove()));
    // Capítulo com o nome de duas telas ("Histórico e Resgate"): o título fica só com a que sobrou.
    const nomesQueSaem = saem.map((b) => b.els[0]?.tagName === "H3" && b.els[0].textContent.trim()).filter(Boolean);
    if (!h2 || !nomesQueSaem.length) return;
    const [, num = "", titulo = h2.textContent.trim()] = h2.textContent.trim().match(/^(\d+\.)\s*(.*)$/) || [];
    const partes = titulo.split(" e ");
    const ficamNoTitulo = partes.filter((p) => !nomesQueSaem.includes(p));
    if (partes.length < 2 || !ficamNoTitulo.length || ficamNoTitulo.length === partes.length) return;
    const novo = ficamNoTitulo.join(" e ");
    h2.textContent = num ? `${num} ${novo}` : novo;
    texto.querySelectorAll(`nav.indice a[href="#${CSS.escape(h2.id)}"]`).forEach((a) => (a.textContent = novo));
  });
  texto.querySelectorAll("nav.indice li").forEach((li) => {
    const a = li.querySelector("a[href^='#']");
    if (a && !texto.querySelector(`[id="${CSS.escape(a.getAttribute("href").slice(1))}"]`)) li.remove();
  });
  texto.querySelectorAll("a[href^='#']").forEach((a) => {
    if (!texto.querySelector(`[id="${CSS.escape(a.getAttribute("href").slice(1))}"]`)) a.replaceWith(...a.childNodes);
  });
}

export async function montarManual(raiz, { pagina = false, acesso = buscarAcesso } = {}) {
  if (!raiz || raiz.dataset.montado) return;
  raiz.dataset.montado = "1";
  const texto = raiz.querySelector(".manual-texto");
  const lado = raiz.querySelector(".manual-lado");
  if (!texto || !lado) return;

  // ---------- Só o que o login acessa ----------
  raiz.setAttribute("aria-busy", "true");
  filtrarPorAcesso(texto, await acesso());
  raiz.removeAttribute("aria-busy");

  // ---------- Capítulos e tópicos ----------
  const ids = new Set([...raiz.querySelectorAll("[id]")].map((e) => e.id));
  const caps = [...texto.querySelectorAll("section.cap")].map((sec, i) => {
    const h2 = sec.querySelector("h2");
    const [, , titulo = h2.textContent.trim()] = h2.textContent.trim().match(/^(\d+)\.\s*(.*)$/) || [];
    // A numeração segue os capítulos que ficaram.
    const num = String(i + 1);
    const icone = ICONES[h2.id] || ICONE_PADRAO;
    h2.innerHTML = `<span class="m-ico">${icone}</span><span>${num ? `<span class="m-cap-num">Capítulo ${num}</span>` : ""}${esc(titulo)}</span>`;
    const topicos = [...sec.querySelectorAll(":scope > h3")].map((h3) => {
      if (!h3.id) {
        let id = `m-${slug(h3.textContent)}`, n = 2;
        while (ids.has(id)) id = `m-${slug(h3.textContent)}-${n++}`;
        h3.id = id;
      }
      ids.add(h3.id);
      return { el: h3, id: h3.id, titulo: h3.textContent.trim() };
    });
    return { sec, h2, id: h2.id, num, titulo, icone, topicos };
  });
  const capDoId = Object.fromEntries(caps.map((c) => [c.id, c]));

  // Tabelas roláveis dentro de um cartão.
  texto.querySelectorAll("table").forEach((t) => {
    if (t.parentElement.classList.contains("m-tabela")) return;
    const caixa = document.createElement("div");
    caixa.className = "m-tabela";
    t.before(caixa);
    caixa.append(t);
  });

  // ---------- Números do cabeçalho (contados do próprio manual) ----------
  const figuras = [...texto.querySelectorAll("figure")];
  const nTopicos = caps.reduce((s, c) => s + c.topicos.length, 0);
  const nDuvidas = texto.querySelectorAll(".faq > p").length;
  const introHero = raiz.querySelector(".manual-hero-grade > div");
  if (introHero) {
    const ul = document.createElement("ul");
    ul.className = "manual-numeros";
    ul.innerHTML = [[caps.length, "capítulos"], [nTopicos, "tópicos"], [figuras.length, "imagens"], [nDuvidas, "dúvidas respondidas"]]
      .filter(([n]) => n).map(([n, r]) => `<li><b>${n}</b>${r}</li>`).join("");
    introHero.append(ul);
  }

  // ---------- Índice em cartões ----------
  raiz.querySelectorAll("nav.indice a[href^='#']").forEach((a) => {
    const cap = capDoId[a.getAttribute("href").slice(1)];
    if (!cap) return;
    const sub = cap.topicos.length ? cap.topicos.map((t) => t.titulo).join(" · ") : nDuvidas && cap.id === "duvidas" ? `${nDuvidas} perguntas e respostas` : "";
    a.innerHTML = `<span class="m-ico">${cap.icone}</span><span>${a.innerHTML}</span>${sub ? `<span class="m-cartao-sub">${esc(sub)}</span>` : ""}`;
  });

  // ---------- Menu das seções, com busca ----------
  lado.innerHTML = `
    <div class="m-lado-titulo" style="margin-top:0"><span>Central de Ajuda</span><button type="button" class="m-lado-fechar" aria-label="Fechar o menu">${UI.fechar}</button></div>
    <div class="m-busca" role="search">
      <label>${UI.lupa}<span class="sr">Buscar no manual</span><input type="search" placeholder="Buscar no manual…" autocomplete="off" spellcheck="false" aria-controls="m-resultados" aria-autocomplete="list"><kbd aria-hidden="true">/</kbd></label>
      <ul class="m-resultados" id="m-resultados" role="listbox" hidden></ul>
    </div>
    <div class="m-lado-titulo">Seções</div>
    <ul class="m-toc">${caps.map((c) => `
      <li data-cap="${c.id}"><a href="#${c.id}" data-alvo="${c.id}"><span class="m-ico">${c.icone}</span><span>${esc(c.titulo)}</span></a>${c.topicos.length ? `
        <ul>${c.topicos.map((t) => `<li><a href="#${t.id}" data-alvo="${t.id}">${esc(t.titulo)}</a></li>`).join("")}</ul>` : ""}</li>`).join("")}
    </ul>`;
  const linksToc = Object.fromEntries([...lado.querySelectorAll("a[data-alvo]")].map((a) => [a.dataset.alvo, a]));
  const cartoesIndice = Object.fromEntries([...raiz.querySelectorAll("nav.indice a[href^='#']")].map((a) => [a.getAttribute("href").slice(1), a]));

  // Barra do menu (tablet e celular) e cortina da gaveta.
  const barra = document.createElement("div");
  barra.className = "m-barra";
  barra.innerHTML = `<button type="button" aria-expanded="false">${UI.menu}Seções</button><span class="m-barra-atual"></span>`;
  texto.prepend(barra);
  const barraAtual = barra.querySelector(".m-barra-atual");
  const cortina = document.createElement("div");
  cortina.className = "m-cortina";
  raiz.append(cortina);
  const abrirMenu = (abrir) => {
    raiz.classList.toggle("menu-aberto", abrir);
    barra.querySelector("button").setAttribute("aria-expanded", String(abrir));
    if (abrir) lado.querySelector("a.ativo, a[data-alvo]")?.focus({ preventScroll: true });
  };
  barra.querySelector("button").onclick = () => abrirMenu(true);
  cortina.onclick = () => abrirMenu(false);
  lado.querySelector(".m-lado-fechar").onclick = () => abrirMenu(false);

  // ---------- Rodapé de cada capítulo: relacionados e anterior/próximo ----------
  caps.forEach((c, i) => {
    const rel = (RELACIONADOS[c.id] || []).map((id) => capDoId[id]).filter(Boolean);
    const ant = caps[i - 1], prox = caps[i + 1];
    const rodape = document.createElement("div");
    rodape.className = "m-rodape";
    rodape.innerHTML = `${rel.length ? `<div class="m-relacionados"><span>Veja também</span>${rel.map((r) => `<a href="#${r.id}"><span class="m-ico">${r.icone}</span>${esc(r.titulo)}</a>`).join("")}</div>` : ""}
      <nav class="m-navcap" aria-label="Capítulos">${ant ? `<a href="#${ant.id}"><small>← Anterior</small>${esc(ant.titulo)}</a>` : ""}${prox ? `<a class="prox" href="#${prox.id}"><small>Próximo →</small>${esc(prox.titulo)}</a>` : ""}</nav>`;
    c.sec.append(rodape);
  });

  // ---------- Navegação pelos links internos ----------
  const irPara = (id, { suave = true } = {}) => {
    const alvo = id && raiz.querySelector(`[id="${CSS.escape(id)}"]`);
    if (!alvo) return false;
    abrirMenu(false);
    alvo.scrollIntoView({ behavior: suave && !semMovimento() ? "smooth" : "auto", block: "start" });
    alvo.classList.remove("m-destaque");
    void alvo.offsetWidth;
    alvo.classList.add("m-destaque");
    // Na página sozinha, o endereço guarda a seção; dentro do cotador, o endereço é o da tela (#manual).
    if (pagina) history.replaceState(null, "", `#${id}`);
    return true;
  };
  raiz.addEventListener("click", (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (!a || !raiz.contains(a)) return;
    e.preventDefault();
    irPara(decodeURIComponent(a.getAttribute("href").slice(1)));
    fecharResultados();
  });

  // ---------- Busca ----------
  const blocos = [];
  caps.forEach((c) => {
    let atual = { id: c.id, titulo: c.titulo, cap: c.titulo, partes: [] };
    blocos.push(atual);
    for (const el of c.sec.children) {
      if (el === c.h2 || el.classList.contains("m-rodape")) continue;
      if (el.tagName === "H3") {
        atual = { id: el.id, titulo: el.textContent.trim(), cap: c.titulo, partes: [] };
        blocos.push(atual);
      } else atual.partes.push(el.textContent);
    }
  });
  blocos.forEach((b) => {
    b.texto = b.partes.join(" ").replace(/\s+/g, " ").trim();
    b.nTexto = normalizar(b.texto);
    b.nTitulo = normalizar(`${b.titulo} ${b.cap}`);
  });
  const entrada = lado.querySelector(".m-busca input");
  const lista = lado.querySelector(".m-resultados");
  let selecionado = -1;
  const fecharResultados = () => { lista.hidden = true; selecionado = -1; };
  const marcar = (t, termos) => {
    let html = esc(t);
    for (const termo of termos) {
      const n = normalizar(html);
      const partes = [];
      let i = 0, p;
      while (termo && (p = n.indexOf(termo, i)) !== -1) {
        // Não marca dentro de entidades (&amp;).
        partes.push(html.slice(i, p), `<mark>${html.slice(p, p + termo.length)}</mark>`);
        i = p + termo.length;
      }
      partes.push(html.slice(i));
      html = partes.join("");
    }
    return html;
  };
  const buscar = () => {
    const termos = normalizar(entrada.value.trim()).split(/\s+/).filter((t) => t.length > 1);
    if (!termos.length) return fecharResultados();
    const achados = blocos.map((b) => {
      if (!termos.every((t) => b.nTitulo.includes(t) || b.nTexto.includes(t))) return null;
      const pontos = termos.reduce((s, t) => s + (b.nTitulo.includes(t) ? 10 : 0) + Math.min(5, b.nTexto.split(t).length - 1), 0);
      return { b, pontos };
    }).filter(Boolean).sort((x, y) => y.pontos - x.pontos).slice(0, 8);
    lista.hidden = false;
    selecionado = -1;
    if (!achados.length) { lista.innerHTML = `<li class="r-vazio">Nada encontrado para “${esc(entrada.value.trim())}”.</li>`; return; }
    lista.innerHTML = achados.map(({ b }) => {
      const pos = Math.max(0, Math.min(...termos.map((t) => b.nTexto.indexOf(t)).filter((p) => p >= 0), Infinity));
      const ini = Number.isFinite(pos) ? Math.max(0, pos - 40) : 0;
      const trecho = (ini > 0 ? "…" : "") + b.texto.slice(ini, ini + 130) + (b.texto.length > ini + 130 ? "…" : "");
      const titulo = b.titulo === b.cap ? b.titulo : `${b.cap} › ${b.titulo}`;
      return `<li role="option"><a href="#${b.id}"><span class="r-titulo">${marcar(titulo, termos)}</span><span class="r-trecho">${marcar(trecho, termos)}</span></a></li>`;
    }).join("");
  };
  entrada.addEventListener("input", buscar);
  entrada.addEventListener("focus", () => entrada.value.trim() && buscar());
  entrada.addEventListener("keydown", (e) => {
    const itens = [...lista.querySelectorAll("a")];
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!itens.length) return;
      e.preventDefault();
      selecionado = (selecionado + (e.key === "ArrowDown" ? 1 : -1) + itens.length) % itens.length;
      itens.forEach((a, i) => a.classList.toggle("sel", i === selecionado));
      itens[selecionado].scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter") {
      const a = itens[Math.max(0, selecionado)];
      if (a) { e.preventDefault(); irPara(a.getAttribute("href").slice(1)); fecharResultados(); entrada.blur(); }
    } else if (e.key === "Escape") {
      if (!lista.hidden) { e.stopPropagation(); fecharResultados(); } else entrada.blur();
    }
  });
  document.addEventListener("click", (e) => { if (!e.target.closest?.(".m-busca")) fecharResultados(); });

  // ---------- Visualizador de imagens ----------
  const visor = document.createElement("dialog");
  visor.className = "m-visor";
  visor.setAttribute("aria-label", "Imagem ampliada");
  visor.innerHTML = `
    <div class="m-visor-topo"><span class="cont"></span><span class="esp"></span><button type="button" class="fechar" aria-label="Fechar">${UI.fechar}</button></div>
    <div class="m-visor-palco"><button type="button" class="ant" aria-label="Imagem anterior">${UI.ant}</button><img alt=""><button type="button" class="prox" aria-label="Próxima imagem">${UI.prox}</button></div>
    <div class="m-visor-legenda"></div>`;
  raiz.append(visor);
  let indiceVisor = 0;
  const mostrar = (i) => {
    indiceVisor = (i + figuras.length) % figuras.length;
    const fig = figuras[indiceVisor], img = fig.querySelector("img");
    Object.assign(visor.querySelector("img"), { src: img.currentSrc || img.src, alt: img.alt });
    visor.querySelector(".cont").textContent = `${indiceVisor + 1} de ${figuras.length}`;
    visor.querySelector(".m-visor-legenda").innerHTML = fig.querySelector("figcaption")?.innerHTML || "";
  };
  visor.querySelector(".ant").onclick = () => mostrar(indiceVisor - 1);
  visor.querySelector(".prox").onclick = () => mostrar(indiceVisor + 1);
  visor.querySelector(".fechar").onclick = () => visor.close();
  visor.addEventListener("click", (e) => {
    if (e.target === visor || e.target.matches(".m-visor-palco, .m-visor-palco img, .m-visor-legenda")) visor.close();
  });
  visor.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") mostrar(indiceVisor - 1);
    if (e.key === "ArrowRight") mostrar(indiceVisor + 1);
  });
  figuras.forEach((fig, i) => {
    const img = fig.querySelector("img");
    const botao = document.createElement("button");
    botao.type = "button";
    botao.className = "m-ampliar";
    botao.innerHTML = `${UI.ampliar}Ampliar`;
    botao.setAttribute("aria-label", `Ampliar a imagem: ${img.alt}`);
    fig.append(botao);
    const abrir = () => { mostrar(i); visor.showModal(); };
    img.onclick = abrir;
    botao.onclick = abrir;
  });

  // ---------- Progresso, seção atual e voltar ao topo ----------
  const progresso = document.createElement("div");
  progresso.className = "m-progresso";
  progresso.innerHTML = "<span></span>";
  const topo = document.createElement("button");
  topo.type = "button";
  topo.className = "m-topo-btn";
  topo.setAttribute("aria-label", "Voltar ao topo");
  topo.title = "Voltar ao topo";
  topo.innerHTML = UI.topo;
  topo.onclick = () => raiz.scrollIntoView({ behavior: semMovimento() ? "auto" : "smooth", block: "start" });
  raiz.append(progresso, topo);
  const barraProgresso = progresso.firstElementChild;
  const titulos = caps.flatMap((c) => [{ el: c.h2, id: c.id, cap: c }, ...c.topicos.map((t) => ({ el: t.el, id: t.id, cap: c, titulo: t.titulo }))]);
  let ativo = null, agendado = false;
  const atualizar = () => {
    agendado = false;
    if (!raiz.isConnected || raiz.offsetParent === null && getComputedStyle(raiz).position !== "fixed") return;
    const r = raiz.getBoundingClientRect();
    const total = Math.max(1, r.height - innerHeight);
    barraProgresso.style.transform = `scaleX(${Math.min(1, Math.max(0, -r.top / total))})`;
    topo.classList.toggle("visivel", r.top < -600);
    const linha = innerWidth <= 1100 ? 110 : 140;
    let atual = null;
    for (const t of titulos) { if (t.el.getBoundingClientRect().top <= linha) atual = t; else break; }
    if (atual === ativo) return;
    ativo = atual;
    lado.querySelectorAll("a.ativo").forEach((a) => a.classList.remove("ativo"));
    lado.querySelectorAll("li.aberto").forEach((li) => li.classList.remove("aberto"));
    Object.values(cartoesIndice).forEach((a) => a.classList.remove("ativo"));
    barraAtual.textContent = atual ? (atual.titulo ? `${atual.cap.titulo} › ${atual.titulo}` : atual.cap.titulo) : "";
    if (!atual) return;
    const linkCap = linksToc[atual.cap.id];
    linkCap?.classList.add("ativo");
    linkCap?.parentElement.classList.add("aberto");
    cartoesIndice[atual.cap.id]?.classList.add("ativo");
    const link = linksToc[atual.id];
    link?.classList.add("ativo");
    // Mantém o item ativo à vista dentro do menu, sem rolar a página.
    if (link && lado.scrollHeight > lado.clientHeight) {
      const lr = link.getBoundingClientRect(), ar = lado.getBoundingClientRect();
      if (lr.top < ar.top + 60 || lr.bottom > ar.bottom - 20) lado.scrollTop += lr.top - ar.top - ar.height / 3;
    }
  };
  const agendar = () => { if (!agendado) { agendado = true; requestAnimationFrame(atualizar); } };
  addEventListener("scroll", agendar, { passive: true });
  addEventListener("resize", agendar, { passive: true });
  addEventListener("hashchange", agendar);
  agendar();

  // Atalhos: "/" busca no manual; Esc fecha o menu do celular.
  document.addEventListener("keydown", (e) => {
    if (raiz.offsetParent === null) return;
    if (e.key === "Escape" && raiz.classList.contains("menu-aberto")) abrirMenu(false);
    if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.("input, textarea, select, [contenteditable]")) return;
    e.preventDefault();
    if (innerWidth <= 1100) abrirMenu(true);
    entrada.focus();
  });

  // Página aberta com uma seção no endereço (manual.html#aceites).
  if (pagina && location.hash.length > 1) requestAnimationFrame(() => irPara(decodeURIComponent(location.hash.slice(1)), { suave: false }));
}

// Na página manual.html (aberta sozinha), o módulo se monta: ela não pode ter script embutido (CSP).
if (document.body?.classList.contains("pagina-manual")) montarManual(document.querySelector("main.manual"), { pagina: true });
