import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { get } from "node:http";
import { Banco } from "../server/db.js";
import { criarApp } from "../server/app.js";
import { criarAppPublica } from "../server/publico.js";

const raiz = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

async function subir(t) {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-cache-"));
  const banco = new Banco(join(pasta, "c.db"), join(raiz, "dados", "planos.json"));
  const pastaUploads = join(pasta, "u");
  mkdirSync(pastaUploads, { recursive: true });
  writeFileSync(join(pastaUploads, "imagem-teste.png"), "png");
  const opcoes = { banco, pastaPublica: join(raiz, "public"), pastaUploads };
  const ouvir = (app) => new Promise((ok) => { const s = app.listen(0, "127.0.0.1", () => ok(s)); });
  const [cotador, publica] = await Promise.all([ouvir(criarApp({ ...opcoes, pastaBackups: join(pasta, "b"), env: {} })), ouvir(criarAppPublica(opcoes))]);
  t.after(() => new Promise((fim) => {
    for (const s of [cotador, publica]) s.closeAllConnections();
    cotador.close(() => publica.close(() => { banco.fechar(); rmSync(pasta, { recursive: true, force: true }); fim(); }));
  }));
  const cache = async (porta, rota) => (await fetch(`http://127.0.0.1:${porta.address().port}${rota}`)).headers.get("cache-control");
  return { cotador: (rota) => cache(cotador, rota), publica: (rota) => cache(publica, rota) };
}

test("dados da API não ficam guardados no navegador", async (t) => {
  const { cotador } = await subir(t);
  for (const rota of ["/api/cotacoes", "/api/status", "/api/backup", "/api/nao-existe"]) assert.equal(await cotador(rota), "no-store", rota);
  // A lista de planos (sem dados de clientes) fica guardada e é conferida a cada abertura.
  assert.equal(await cotador("/api/planos"), "private, no-cache");
});

test("lista de planos vem comprimida e responde 304 quando nada mudou", async (t) => {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-gzip-"));
  const banco = new Banco(join(pasta, "c.db"), join(raiz, "dados", "planos.json"));
  const app = criarApp({ banco, pastaPublica: join(raiz, "public"), pastaUploads: join(pasta, "u"), pastaBackups: join(pasta, "b"), env: {} });
  const servidor = await new Promise((ok) => { const s = app.listen(0, "127.0.0.1", () => ok(s)); });
  t.after(() => new Promise((fim) => { servidor.closeAllConnections(); servidor.close(() => { banco.fechar(); rmSync(pasta, { recursive: true, force: true }); fim(); }); }));
  const url = `http://127.0.0.1:${servidor.address().port}/api/planos`;
  const r = await fetch(url, { headers: { "Accept-Encoding": "gzip" } });
  assert.equal(r.headers.get("content-encoding"), "gzip");
  assert.ok((await r.json()).length > 0);
  const etag = r.headers.get("etag");
  assert.ok(etag);
  // Como o navegador faz: só o If-None-Match (o fetch do Node acrescentaria Cache-Control: no-cache).
  const status = (cabecalhos) => new Promise((ok) => get(url, { headers: cabecalhos }, (res) => { res.resume(); ok(res.statusCode); }));
  assert.equal(await status({ "If-None-Match": etag }), 304);
  // Depois de salvar um plano, a lista muda e vem de novo.
  const p = banco.listarPlanos()[0];
  banco.gravarPlano(p.id, { ...p, subtitulo: "Outro subtítulo" });
  assert.equal(await status({ "If-None-Match": etag }), 200);
  // A lista guardada pronta acompanha o banco: sem compressão, com compressão, depois de excluir e de restaurar.
  const lista = async (cabecalhos) => {
    const r = await new Promise((ok) => get(url, { headers: cabecalhos }, ok));
    const partes = [];
    for await (const c of r) partes.push(c);
    return { encoding: r.headers["content-encoding"], etag: r.headers.etag, corpo: Buffer.concat(partes) };
  };
  const semGzip = await lista({});
  assert.equal(semGzip.encoding, undefined);
  const planos = JSON.parse(semGzip.corpo);
  assert.equal(planos.find((x) => x.id === p.id).subtitulo, "Outro subtítulo");
  assert.deepEqual(await (await fetch(url, { headers: { "Accept-Encoding": "gzip" } })).json(), planos);
  const backup = banco.gerarBackup();
  assert.ok(banco.excluirPlano(p.id));
  const semPlano = await lista({});
  assert.notEqual(semPlano.etag, semGzip.etag);
  assert.equal(JSON.parse(semPlano.corpo).length, planos.length - 1);
  banco.restaurar(backup);
  const restaurada = await lista({});
  assert.equal(restaurada.etag, semGzip.etag);
  assert.deepEqual(JSON.parse(restaurada.corpo), planos);
  // A tela e os scripts também vêm comprimidos.
  const js = await fetch(url.replace("/api/planos", "/js/cotacao.js"), { headers: { "Accept-Encoding": "gzip" } });
  assert.equal(js.headers.get("content-encoding"), "gzip");
});

test("telas e scripts são sempre conferidos, e fontes e imagens ficam guardadas", async (t) => {
  const { cotador, publica } = await subir(t);
  // Telas e scripts: a versão nova de uma atualização vale na próxima abertura.
  for (const rota of ["/", "/index.html", "/js/app.js", "/css/app.css"]) assert.equal(await cotador(rota), "private, no-cache", rota);
  assert.match(await cotador("/fonts/figtree-latin-wght-normal.woff2"), /^public, max-age=2592000$/);
  assert.match(await cotador("/img/logo-plam.png"), /^public, max-age=86400$/);
  // A imagem enviada tem nome único: nunca muda, então pode ficar guardada.
  assert.match(await cotador("/uploads/imagem-teste.png"), /^private, max-age=\d+, immutable$/);
  // Na porta pública, o que é dos planos pode ser guardado por qualquer um; o script da página é sempre conferido.
  assert.match(await publica("/uploads/imagem-teste.png"), /^public, max-age=\d+, immutable$/);
  assert.match(await publica("/img/logo-plam.png"), /^public, max-age=86400$/);
  assert.equal(await publica("/proposta-pagina.js"), "public, no-cache");
  assert.equal(await publica("/p/tokenquenaoexistedeverdade123"), null);
});

test("scripts e estilo com a versão no endereço ficam guardados, e a versão muda quando um arquivo muda", async (t) => {
  const { cpSync } = await import("node:fs");
  const pasta = mkdtempSync(join(tmpdir(), "cotador-versao-"));
  // Cópia da pasta public, para mudar um arquivo sem mexer no original.
  const publica = join(pasta, "public");
  cpSync(join(raiz, "public"), publica, { recursive: true, filter: (o) => !/[\/](vendor|img|fonts)$/.test(o) });
  const banco = new Banco(join(pasta, "c.db"), join(raiz, "dados", "planos.json"));
  const app = criarApp({ banco, pastaPublica: publica, pastaUploads: join(pasta, "u"), pastaBackups: join(pasta, "b"), env: {} });
  const servidor = await new Promise((ok) => { const s = app.listen(0, "127.0.0.1", () => ok(s)); });
  t.after(() => new Promise((fim) => { servidor.closeAllConnections(); servidor.close(() => { banco.fechar(); rmSync(pasta, { recursive: true, force: true }); fim(); }); }));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  const tela = await (await fetch(base + "/")).text();
  const v = /js\/app\.js\?v=([\w-]+)"/.exec(tela)?.[1];
  assert.ok(v, "a tela pede o app.js com a versão");
  // Tudo que a tela pede de js/ e css/ vai com a mesma versão.
  const pedidos = [...tela.matchAll(/(?:src|href)="((?:js|css)\/[^"]+)"/g)].map((m) => m[1]);
  assert.ok(pedidos.length > 20);
  for (const p of pedidos) assert.ok(p.endsWith(`?v=${v}`), p);
  // Com a versão: guardado de vez, e os imports do módulo levam a mesma versão.
  const app_ = await fetch(`${base}/js/app.js?v=${v}`);
  assert.equal(app_.headers.get("cache-control"), "private, max-age=31536000, immutable");
  assert.match(app_.headers.get("content-type"), /javascript/);
  const codigo = await app_.text();
  const imports = [...codigo.matchAll(/from\s*"(\.\/[^"]+)"/g)].map((m) => m[1]);
  assert.ok(imports.length > 5);
  for (const i of imports) assert.ok(i.endsWith(`.js?v=${v}`), i);
  const css = await fetch(`${base}/css/app.css?v=${v}`);
  assert.equal(css.headers.get("cache-control"), "private, max-age=31536000, immutable");
  assert.match(css.headers.get("content-type"), /css/);
  // Sem a versão, ou com a de outra época: como antes, sempre conferido e sem mexer nos imports.
  for (const rota of ["/js/app.js", "/js/app.js?v=antiga", "/css/app.css"]) assert.equal((await fetch(base + rota)).headers.get("cache-control"), "private, no-cache", rota);
  assert.match(await (await fetch(base + "/js/app.js")).text(), /from\s*"\.\/estado\.js";/);
  // A tela sempre é conferida, e uma atualização muda a versão (passados os 2 segundos entre conferências).
  assert.equal((await fetch(base + "/")).headers.get("cache-control"), "private, no-cache");
  writeFileSync(join(publica, "js", "html.js"), "export const x = 1;\n");
  await new Promise((ok) => setTimeout(ok, 2100));
  const nova = /js\/app\.js\?v=([\w-]+)"/.exec(await (await fetch(base + "/index.html")).text())?.[1];
  assert.ok(nova && nova !== v);
  assert.equal((await fetch(`${base}/js/app.js?v=${v}`)).headers.get("cache-control"), "private, no-cache");
});
