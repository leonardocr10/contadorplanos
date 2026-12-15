// Preparação para produção: scripts minificados, cabeçalhos de segurança, envios de outros sites recusados,
// limite de pedidos e nenhum arquivo do projeto exposto na porta da internet.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { transformSync } from "esbuild";
import { Banco } from "../server/db.js";
import { criarApp } from "../server/app.js";
import { criarAppExterna, criarAppPublica } from "../server/publico.js";
import { limitarPedidos } from "../server/protecao.js";
import { minificacaoLigada } from "../server/minificar.js";

const raiz = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const pastaPublica = join(raiz, "public");

function subir(t) {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-protecao-"));
  const banco = new Banco(join(pasta, "cotador.db"), join(raiz, "dados", "planos.json"));
  const pastaUploads = join(pasta, "uploads");
  const env = { LOGIN_USUARIO: "fulano", LOGIN_SENHA: "1234" };
  const cotador = criarApp({ banco, pastaPublica, pastaUploads, pastaBackups: join(pasta, "b"), env, exigirLogin: true, aceitarQualquerHost: true });
  const app = criarAppExterna({ publica: criarAppPublica({ banco, pastaPublica, pastaUploads }), cotador });
  return new Promise((ok) => {
    const s = app.listen(0, "127.0.0.1", () => {
      t.after(() => new Promise((fim) => { s.closeAllConnections(); s.close(() => { banco.fechar(); rmSync(pasta, { recursive: true, force: true }); fim(); }); }));
      ok(s.address().port);
    });
  });
}
const pedir = (port, path, { method = "GET", headers = {}, corpo } = {}) => new Promise((ok, erro) => {
  const r = http.request({ port, host: "127.0.0.1", path, method, headers: { Host: "66.94.100.166:9090", ...headers } }, (res) => {
    let texto = ""; res.on("data", (d) => (texto += d)); res.on("end", () => ok({ status: res.statusCode, headers: res.headers, texto }));
  });
  r.on("error", erro); r.end(corpo);
});
const entrar = async (p) => {
  const r = await pedir(p, "/login", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, corpo: "usuario=fulano&senha=1234" });
  return String(r.headers["set-cookie"]).split(";")[0];
};

test("os scripts e o estilo saem minificados, sem comentários e sem source map, e continuam válidos", async (t) => {
  assert.ok(minificacaoLigada(), "o esbuild precisa estar instalado");
  const p = await subir(t);
  const cookie = await entrar(p);
  const tela = (await pedir(p, "/", { headers: { Cookie: cookie } })).texto;
  const pedidos = [...tela.matchAll(/(?:src|href)="((?:js|css)\/[^"]+)"/g)].map((m) => m[1]);
  const modulos = readdirSync(join(pastaPublica, "js")).filter((n) => n.endsWith(".js")).map((n) => `js/${n}?v=x`);
  for (const caminho of [...new Set([...pedidos, ...modulos])]) {
    const r = await pedir(p, `/${caminho}`, { headers: { Cookie: cookie } });
    assert.equal(r.status, 200, caminho);
    const original = readFileSync(join(pastaPublica, caminho.split("?")[0]), "utf8");
    assert.ok(r.texto.length < original.length, `${caminho} ficou menor`);
    assert.ok(!/sourceMappingURL/.test(r.texto), caminho);
    assert.ok(!/^\s*\/\/ /m.test(r.texto), `${caminho} sem comentários de linha`);
    // O código entregue ainda é JavaScript/CSS válido.
    transformSync(r.texto, { loader: caminho.includes(".css") ? "css" : "js" });
  }
  for (const s of ["/proposta-pagina.js", "/documentos-pagina.js", "/filtro-select.js"]) {
    const r = await pedir(p, s);
    assert.equal(r.status, 200, s);
    assert.ok(!r.texto.includes("// "), `${s} sem comentários`);
    transformSync(r.texto, { loader: "js" });
  }
});

test("a tela vai sem as anotações internas do HTML, e com todos os elementos", async (t) => {
  const p = await subir(t);
  const cookie = await entrar(p);
  const original = readFileSync(join(pastaPublica, "index.html"), "utf8");
  assert.match(original, /<!--/);
  const ids = (html) => [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  for (const caminho of ["/", "/index.html"]) {
    const { texto } = await pedir(p, caminho, { headers: { Cookie: cookie } });
    assert.ok(!texto.includes("<!--") && !texto.includes("-->"), caminho);
    assert.deepEqual(ids(texto), ids(original), caminho);
  }
  // O manual é entregue direto do disco: não pode ter anotações.
  assert.ok(!readFileSync(join(pastaPublica, "manual.html"), "utf8").includes("<!--"));
});

test("nenhum arquivo do projeto, do .env ou do banco é entregue pela porta da internet", async (t) => {
  const p = await subir(t);
  const cookie = await entrar(p);
  for (const caminho of ["/.env", "/.env.example", "/package.json", "/server/app.js", "/dados/cotador.db", "/../.env", "/%2e%2e/.env", "/.git/config", "/js/app.js.map", "/README.md", "/backups/"]) {
    for (const headers of [{}, { Cookie: cookie }]) {
      const r = await pedir(p, caminho, { headers });
      assert.ok(r.status >= 300, `${caminho} -> ${r.status}`);
      assert.ok(!/LOGIN_SENHA|ANTHROPIC|"dependencies"|\[core\]|SQLite format/.test(r.texto), caminho);
    }
  }
});

test("cabeçalhos de segurança nas duas portas; HSTS só pelo HTTPS", async (t) => {
  const p = await subir(t);
  for (const caminho of ["/login", "/p/token-que-nao-existe-1234567890"]) {
    const h = (await pedir(p, caminho)).headers;
    assert.equal(h["x-content-type-options"], "nosniff", caminho);
    assert.equal(h["x-frame-options"], "DENY", caminho);
    assert.match(h["permissions-policy"], /camera=\(\)/, caminho);
    assert.ok(h["referrer-policy"], caminho);
    assert.equal(h["x-powered-by"], undefined, caminho);
    assert.equal(h["strict-transport-security"], undefined, caminho);
    const seguro = (await pedir(p, caminho, { headers: { "X-Forwarded-Proto": "https" } })).headers;
    assert.match(seguro["strict-transport-security"], /max-age=31536000/, caminho);
  }
  assert.match((await pedir(p, "/login")).headers["content-security-policy"], /script-src 'self'/);
});

test("envio (POST, PUT, DELETE) vindo de outro site é recusado; o do próprio site continua", async (t) => {
  const p = await subir(t);
  const cookie = await entrar(p);
  const outro = await pedir(p, "/api/planos", { method: "POST", headers: { Cookie: cookie, "Sec-Fetch-Site": "cross-site", "Content-Type": "application/json" }, corpo: "{}" });
  assert.equal(outro.status, 403);
  const login = await pedir(p, "/login", { method: "POST", headers: { "Sec-Fetch-Site": "cross-site", "Content-Type": "application/x-www-form-urlencoded" }, corpo: "usuario=fulano&senha=1234" });
  assert.equal(login.status, 403);
  assert.equal(login.headers["set-cookie"], undefined);
  // Do próprio site, a leitura e o login seguem normais.
  const mesmo = await pedir(p, "/api/status", { headers: { Cookie: cookie, "Sec-Fetch-Site": "same-origin" } });
  assert.equal(mesmo.status, 200);
  const ok = await pedir(p, "/login", { method: "POST", headers: { "Sec-Fetch-Site": "same-origin", "Content-Type": "application/x-www-form-urlencoded" }, corpo: "usuario=fulano&senha=1234" });
  assert.ok(ok.headers["set-cookie"]);
});

test("limite de pedidos por endereço: bloqueia o excesso, libera na janela seguinte e não limita o próprio computador", () => {
  let agora = 1_000_000;
  const limite = limitarPedidos({ max: 3, janela: 60_000, agora: () => agora });
  const chamar = (ip, path = "/api/x") => {
    const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(n) { this.codigo = n; return this; } };
    res.json = res.send = res.type = function () { return this; };
    let passou = false;
    limite({ path, socket: { remoteAddress: ip } }, res, () => { passou = true; });
    return { passou, codigo: res.codigo, espera: res.headers["Retry-After"] };
  };
  for (let i = 0; i < 3; i++) assert.ok(chamar("200.1.1.1").passou);
  const barrado = chamar("200.1.1.1");
  assert.equal(barrado.passou, false);
  assert.equal(barrado.codigo, 429);
  assert.equal(barrado.espera, "60");
  // Outro endereço não é afetado; o próprio computador nunca é limitado.
  assert.ok(chamar("200.2.2.2").passou);
  for (let i = 0; i < 10; i++) assert.ok(chamar("127.0.0.1").passou);
  agora += 60_000;
  assert.ok(chamar("200.1.1.1").passou);
});
