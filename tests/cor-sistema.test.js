import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const raiz = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const ler = (...p) => readFileSync(join(raiz, ...p), "utf8");

test("cor do sistema: cada cor tem as regras claras e escuras, e a escolha fica no alto do menu", () => {
  const script = ler("public", "js", "cor-sistema.js"), css = ler("public", "css", "app.css"), pagina = ler("public", "index.html");
  const cores = [...script.matchAll(/valor: "([a-z-]+)", nome: "[^"]+", amostra/g)].map((m) => m[1]);
  assert.deepEqual(cores, ["verde", "verde-agua", "oliva", "azul", "azul-marinho", "roxo", "rosa", "vermelho", "laranja", "mostarda", "marrom", "grafite"]);
  assert.ok(cores.length >= 10, "pelo menos 10 cores");
  // O verde é o padrão do :root; as outras têm a versão clara, a do tema escuro do aparelho e a do tema escuro escolhido.
  for (const cor of cores.slice(1)) {
    assert.ok(css.includes(`:root[data-cor="${cor}"]{--accent:`), cor);
    assert.ok(css.includes(`:root[data-cor="${cor}"]:not([data-theme="light"]){--accent:`), cor);
    assert.ok(css.includes(`:root[data-theme="dark"][data-cor="${cor}"]{--accent:`), cor);
  }
  // O script roda no <head>, antes da página aparecer, para não piscar a cor padrão.
  assert.ok(pagina.indexOf('<script src="js/cor-sistema.js"></script>') < pagina.indexOf("</head>"));
  assert.ok(pagina.indexOf('id="menu-cor-botao"') < pagina.indexOf("<h1"));
  // Tema: ícone próprio ao lado dos outros, que troca entre claro e escuro pelo data-theme que o CSS já usa.
  assert.ok(script.includes('aplicarTema(temaAtual() === "dark" ? "light" : "dark")'));
  assert.ok(css.includes(':root[data-theme="dark"]{') && css.includes(':root:not([data-theme="light"])'));
  assert.ok(pagina.indexOf('id="menu-tema"') < pagina.indexOf("<h1"));
  // A faixa "Cliente" da prévia do WhatsApp segue a cor do sistema, no claro e no escuro; o chat e os balões não mudam.
  assert.ok(css.includes(".phone .bar{display:flex;align-items:center;gap:10px;padding:12px 16px;background:var(--wa-bar)"));
  assert.ok(css.includes("--wa-bar:var(--pine);"));
  assert.equal(css.split("--wa-bar:var(--accent-soft);").length - 1, 2, "os dois blocos do tema escuro");
  assert.ok(css.includes("--chat-bg:#efe7dc;") && css.includes("--bubble:#d9fdd3;"));
});
