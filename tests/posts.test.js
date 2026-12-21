// Posts Instagram: o vendedor envia a arte (imagem ou vídeo) e o pedido feito pelo link do post é só dele.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Banco } from "../server/db.js";
import { criarApp } from "../server/app.js";
import { criarAppExterna, criarAppPublica } from "../server/publico.js";
import { gerarHash } from "../server/senhas.js";
import { tipoDoPost } from "../server/arquivos.js";

const raiz = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const PEDIDO = {
  tipo: "PF", empresa: "", nascimentos: ["03/05/1990"], cidade: "uberlandia - mg", nome: "Joana Lima", fone: "(34) 99999-0022", aceito: true, site: "",
};
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypisom"), Buffer.alloc(64, 2)]);

async function subir(t) {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-posts-"));
  const banco = new Banco(join(pasta, "c.db"), join(raiz, "dados", "planos.json"));
  const criar = (login, perfil, permissoes) => banco.criarUsuario({ login, senhaHash: gerarHash("senha-de-teste"), perfil, nome: login, permissoes });
  criar("chefe", "admin");
  criar("ana", "usuario", { site: "editar" });
  criar("bia", "usuario", { site: "editar" });
  criar("sem", "usuario", { posts: "nenhum" });
  banco.gravarSiteNoAr(true);
  const pastaPublica = join(raiz, "public"), pastaUploads = join(pasta, "uploads");
  const cotador = criarApp({ banco, pastaPublica, pastaUploads, pastaBackups: join(pasta, "b"), env: {}, exigirLogin: true, linkPublico: () => ({ estado: "ativo", url: "https://exemplo.test" }) });
  const s = criarAppExterna({ publica: criarAppPublica({ banco, pastaPublica, pastaUploads }), cotador }).listen(0, "127.0.0.1");
  await new Promise((r) => s.once("listening", r));
  t.after(() => new Promise((fim) => { s.closeAllConnections(); s.close(() => { banco.fechar(); rmSync(pasta, { recursive: true, force: true }); fim(); }); }));
  const base = `http://127.0.0.1:${s.address().port}`;
  const entrar = async (login) => {
    const r = await fetch(`${base}/login`, { method: "POST", redirect: "manual", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ usuario: login, login, senha: "senha-de-teste" }) });
    return r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  };
  const pedir = (caminho, { cookie = "", metodo = "GET", json, corpo, cabecalhos = {} } = {}) => fetch(base + caminho, {
    method: metodo, headers: { ...(cookie ? { cookie } : {}), ...(json ? { "Content-Type": "application/json" } : {}), ...cabecalhos }, body: json ? JSON.stringify(json) : corpo,
  });
  const enviarArte = (cookie, dados, tipo, titulo = "") => pedir("/api/posts", { cookie, metodo: "POST", corpo: dados, cabecalhos: { "Content-Type": tipo, "X-Nome-Arquivo": "arte", "X-Titulo": encodeURIComponent(titulo) } });
  return { banco, entrar, pedir, enviarArte, id: (login) => banco.listarUsuarios().find((u) => u.login === login).id };
}

test("posts: arte conferida pelo conteúdo, imagem ou vídeo", () => {
  assert.equal(tipoDoPost(PNG), "image/png");
  assert.equal(tipoDoPost(MP4), "video/mp4");
  assert.equal(tipoDoPost(Buffer.concat([Buffer.from([0, 0, 0, 0x14]), Buffer.from("ftypqt  "), Buffer.alloc(8)])), "video/quicktime");
  assert.equal(tipoDoPost(Buffer.from("%PDF-1.7 qualquer coisa")), null);
  assert.equal(tipoDoPost(Buffer.from("<html></html>")), null);
});

test("posts: o vendedor envia a arte, recebe o link, e o lead desse link é só dele", async (t) => {
  const { banco, entrar, pedir, enviarArte, id } = await subir(t);
  const ana = await entrar("ana"), bia = await entrar("bia"), sem = await entrar("sem");
  assert.equal((await pedir("/api/posts", { cookie: sem })).status, 403);
  assert.equal((await enviarArte(ana, Buffer.from("não é imagem"), "image/png")).status, 400);

  const r = await enviarArte(ana, MP4, "video/mp4", "Promoção MEI");
  assert.equal(r.status, 201);
  const post = await r.json();
  assert.equal(post.titulo, "Promoção MEI");
  assert.equal(post.tipo, "video/mp4");
  assert.match(post.link, /^https:\/\/exemplo\.test\/\?p=[a-z2-9]{6}$/);
  assert.equal((await pedir(`/api/posts/${post.id}`, { cookie: ana, metodo: "PUT", json: { titulo: "Promoção MEI", legenda: "Peça pelo link da bio" } })).status, 204);
  const arquivo = await pedir(`/api/posts/${post.id}/arquivo`, { cookie: ana });
  assert.equal(arquivo.headers.get("content-type"), "video/mp4");
  assert.ok(Buffer.from(await arquivo.arrayBuffer()).equals(MP4));

  // Outro vendedor não vê, não baixa, não altera e não apaga o post.
  const daBia = await (await pedir("/api/posts", { cookie: bia })).json();
  assert.deepEqual(daBia.posts, []);
  assert.notEqual(daBia.bio.codigo, post.codigo);
  assert.equal((await pedir(`/api/posts/${post.id}/arquivo`, { cookie: bia })).status, 404);
  assert.equal((await pedir(`/api/posts/${post.id}`, { cookie: bia, metodo: "PUT", json: { titulo: "x" } })).status, 404);
  assert.equal((await pedir(`/api/posts/${post.id}`, { cookie: bia, metodo: "DELETE" })).status, 404);

  // O cliente abre o link (conta a visita) e pede a cotação com o código do post.
  const codigo = post.link.split("=")[1];
  assert.equal((await pedir(`/?p=${codigo}`)).status, 200);
  assert.equal((await pedir("/cotacao/pedir", { metodo: "POST", json: { ...PEDIDO, post: codigo } })).status, 201);
  // Código que não existe cai na fila da equipe.
  assert.equal((await pedir("/cotacao/pedir", { metodo: "POST", json: { ...PEDIDO, fone: "(34) 99999-0033", post: "naoexiste" } })).status, 201);

  const daAna = await (await pedir("/api/posts", { cookie: ana })).json();
  assert.equal(daAna.posts[0].visitas, 1);
  assert.equal(daAna.posts[0].leads, 1);
  assert.equal(daAna.posts[0].legenda, "Peça pelo link da bio");
  assert.equal(daAna.leads.length, 1);
  const lead = daAna.leads[0];
  assert.deepEqual([lead.cliente, lead.postTitulo, lead.situacao], ["Joana Lima", "Promoção MEI", "novo"]);
  assert.equal((await (await pedir("/api/posts", { cookie: bia })).json()).leads.length, 0);
  // Na fila da equipe (Leads Site) só fica o pedido sem post; o da Ana não aparece nem se mexe por lá.
  const fila = (await (await pedir("/api/site", { cookie: bia })).json()).itens;
  assert.deepEqual(fila.map((p) => p.fone), ["34999990033"]);
  assert.equal(banco.contarPedidosDoSiteNovos(), 1);
  assert.equal((await pedir(`/api/site/${lead.id}/atender`, { cookie: bia, metodo: "POST", json: {} })).status, 404);
  assert.equal((await pedir(`/api/site/${lead.id}`, { cookie: bia, metodo: "DELETE" })).status, 404);
  assert.equal((await pedir(`/api/posts/leads/${lead.id}/atender`, { cookie: bia, metodo: "POST", json: {} })).status, 404);
  // O aviso vai só para a Ana.
  assert.ok(banco.listarAvisos(id("ana")).itens.some((a) => a.tipo === "post"));
  assert.ok(!banco.listarAvisos(id("bia")).itens.some((a) => a.tipo === "post"));

  // A Ana gera a cotação pelo lead dela.
  const atendido = await pedir(`/api/posts/leads/${lead.id}/atender`, { cookie: ana, metodo: "POST", json: {} });
  assert.equal(atendido.status, 200);
  assert.equal((await atendido.json()).situacao, "atendimento");

  // Excluir o post: o lead continua com ela.
  assert.equal((await pedir(`/api/posts/${post.id}`, { cookie: ana, metodo: "DELETE" })).status, 204);
  const depois = await (await pedir("/api/posts", { cookie: ana })).json();
  assert.deepEqual(depois.posts, []);
  assert.equal(depois.leads.length, 1);
  assert.equal(depois.leads[0].postTitulo, "");
});

test("posts: lead da bio é do vendedor, e volta para a equipe se ele deixar de estar ativo", async (t) => {
  const { banco, entrar, pedir, id } = await subir(t);
  const ana = await entrar("ana");
  const { bio } = await (await pedir("/api/posts", { cookie: ana })).json();
  assert.match(bio.link, /\?p=/);
  assert.equal((await pedir("/cotacao/pedir", { metodo: "POST", json: { ...PEDIDO, post: bio.codigo } })).status, 201);
  assert.equal((await (await pedir("/api/posts", { cookie: ana })).json()).leads[0].postBio, true);
  assert.equal(banco.listarPedidosDoSite().length, 0);
  banco.db.prepare("UPDATE usuarios SET ativo = 0 WHERE id = ?").run(id("ana"));
  assert.equal(banco.listarPedidosDoSite().length, 1);
  assert.equal(banco.postPorCodigo(bio.codigo), null);
});
