// Instagram: conexão da conta pela Meta, renovação do acesso e publicação de story, com uma Meta simulada.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Banco } from "../server/db.js";
import { criarApp } from "../server/app.js";
import { criarAppExterna, criarAppPublica } from "../server/publico.js";
import { gerarHash } from "../server/senhas.js";
import { criarInstagram } from "../server/instagram.js";

const raiz = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 3)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypisom"), Buffer.alloc(64, 2)]);
const ENV = { INSTAGRAM_APP_ID: "123", INSTAGRAM_APP_SECRET: "segredo-de-teste" };
const DIA = 86_400_000;

// Meta de mentira: guarda as chamadas e responde como a documentação. "estado" muda o andamento do container.
function metaSimulada() {
  const chamadas = [], meta = { chamadas, estado: "FINISHED", falharMedia: null, baixou: [] };
  meta.buscar = async (url, opcoes = {}) => {
    const u = new URL(url), corpo = Object.fromEntries(new URLSearchParams(opcoes.body ?? ""));
    chamadas.push({ caminho: u.pathname, metodo: opcoes.method ?? "GET", params: Object.fromEntries(u.searchParams), corpo });
    const json = (dados, status = 200) => ({ ok: status < 400, status, json: async () => dados });
    if (u.pathname === "/oauth/access_token") return corpo.code === "bom" ? json({ data: [{ access_token: "curto", user_id: "17841", permissions: "instagram_business_basic,instagram_business_content_publish" }] }) : json({ error: { message: "Invalid code", code: 100 } }, 400);
    if (u.pathname === "/access_token") return json({ access_token: "longo-1", token_type: "bearer", expires_in: 5184000 });
    if (u.pathname === "/refresh_access_token") return json({ access_token: "longo-2", token_type: "bearer", expires_in: 5184000 });
    if (u.pathname.endsWith("/me")) return json({ data: [{ user_id: "17841", username: "corretora.teste", account_type: "Business" }] });
    if (u.pathname.endsWith("/media")) {
      if (meta.falharMedia) return json({ error: meta.falharMedia }, 400);
      meta.baixou.push(corpo.image_url ?? corpo.video_url);
      return json({ id: "container-1" });
    }
    if (u.pathname.endsWith("/container-1")) return json({ status_code: meta.estado, id: "container-1" });
    if (u.pathname.endsWith("/media_publish")) return json({ id: "midia-9" });
    return json({ error: { message: "rota desconhecida" } }, 404);
  };
  return meta;
}

async function subir(t, { env = ENV, url = "https://cotador.exemplo.test" } = {}) {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-ig-"));
  const banco = new Banco(join(pasta, "c.db"), join(raiz, "dados", "planos.json"));
  const criar = (login, perfil) => banco.criarUsuario({ login, senhaHash: gerarHash("senha-de-teste"), perfil, nome: login });
  criar("chefe", "admin");
  criar("ana", "usuario");
  criar("bia", "usuario");
  const meta = metaSimulada(), fila = [];
  const linkPublico = () => ({ estado: "ativo", url });
  const instagram = criarInstagram({ banco, env, linkPublico, buscar: meta.buscar, agendar: (fn) => fila.push(fn), avisos: { mandar: (usuarioId, aviso) => banco.criarAviso({ usuarioId, ...aviso }) } });
  const pastaPublica = join(raiz, "public"), pastaUploads = join(pasta, "uploads");
  const cotador = criarApp({ banco, pastaPublica, pastaUploads, pastaBackups: join(pasta, "b"), env: {}, exigirLogin: true, linkPublico, instagram });
  const s = criarAppExterna({ publica: criarAppPublica({ banco, pastaPublica, pastaUploads, instagram }), cotador }).listen(0, "127.0.0.1");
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
  const novoPost = async (cookie, dados, tipo) => (await pedir("/api/posts", { cookie, metodo: "POST", corpo: dados, cabecalhos: { "Content-Type": tipo, "X-Titulo": "arte" } })).json();
  // Roda o que a integração deixou agendado (o acompanhamento do container).
  const andar = async () => { while (fila.length) await fila.shift()(); };
  // Faz a conexão inteira: pede o endereço, "autoriza" no Instagram e volta pelo retorno.
  const conectar = async (cookie, code = "bom") => {
    const { url: autorizar } = await (await pedir("/api/instagram/conectar", { cookie, metodo: "POST", json: {} })).json();
    const estado = new URL(autorizar).searchParams.get("state");
    return pedir(`/instagram/retorno?code=${code}&state=${estado}`);
  };
  return { banco, meta, instagram, entrar, pedir, novoPost, andar, conectar, id: (login) => banco.listarUsuarios().find((u) => u.login === login).id };
}

test("instagram: sem o aplicativo da Meta no .env, a tela explica e nada conecta", async (t) => {
  const { entrar, pedir } = await subir(t, { env: {} });
  const ana = await entrar("ana");
  const { instagram } = await (await pedir("/api/posts", { cookie: ana })).json();
  assert.equal(instagram.pronto, false);
  assert.match(instagram.motivo, /INSTAGRAM_APP_ID/);
  const r = await pedir("/api/instagram/conectar", { cookie: ana, metodo: "POST", json: {} });
  assert.equal(r.status, 400);
});

test("instagram: sem HTTPS a Meta não aceita, e o sistema avisa", async (t) => {
  const { entrar, pedir } = await subir(t, { url: "http://cotador.exemplo.test" });
  const { instagram } = await (await pedir("/api/posts", { cookie: await entrar("ana") })).json();
  assert.equal(instagram.pronto, false);
  assert.match(instagram.motivo, /HTTPS/);
});

test("instagram: conecta a conta pela tela do Instagram, guarda o token cifrado e só o dono vê", async (t) => {
  const { banco, meta, entrar, pedir, conectar } = await subir(t);
  const ana = await entrar("ana"), bia = await entrar("bia");
  const { url } = await (await pedir("/api/instagram/conectar", { cookie: ana, metodo: "POST", json: {} })).json();
  const autorizar = new URL(url);
  assert.equal(autorizar.origin + autorizar.pathname, "https://www.instagram.com/oauth/authorize");
  assert.equal(autorizar.searchParams.get("client_id"), "123");
  assert.equal(autorizar.searchParams.get("redirect_uri"), "https://cotador.exemplo.test/instagram/retorno");
  assert.equal(autorizar.searchParams.get("scope"), "instagram_business_basic,instagram_business_content_publish");

  const r = await pedir(`/instagram/retorno?code=bom&state=${autorizar.searchParams.get("state")}`);
  assert.equal(r.status, 200);
  assert.match(await r.text(), /@corretora\.teste/);
  const [conta] = banco.listarContasInstagram();
  assert.equal(conta.username, "corretora.teste");
  assert.ok(!conta.token.includes("longo"), "o token fica cifrado no banco");
  // A troca do código usou o segredo e o mesmo endereço de retorno.
  const troca = meta.chamadas.find((c) => c.caminho === "/oauth/access_token");
  assert.deepEqual([troca.corpo.client_secret, troca.corpo.redirect_uri, troca.corpo.grant_type], ["segredo-de-teste", "https://cotador.exemplo.test/instagram/retorno", "authorization_code"]);

  const daAna = (await (await pedir("/api/posts", { cookie: ana })).json()).instagram.contas;
  assert.deepEqual(daAna.map((c) => c.username), ["corretora.teste"]);
  assert.ok(!("token" in daAna[0]) && !("igId" in daAna[0]));
  assert.deepEqual((await (await pedir("/api/posts", { cookie: bia })).json()).instagram.contas, []);
  assert.equal((await pedir(`/api/instagram/contas/${conta.id}`, { cookie: bia, metodo: "DELETE" })).status, 404);

  // O código de segurança vale uma vez só; código ruim da Meta não grava nada.
  const usado = await pedir(`/instagram/retorno?code=bom&state=${autorizar.searchParams.get("state")}`);
  assert.equal(usado.status, 400);
  assert.equal((await conectar(ana, "ruim")).status, 400);
  assert.equal(banco.listarContasInstagram().length, 1);

  assert.equal((await pedir(`/api/instagram/contas/${conta.id}`, { cookie: ana, metodo: "DELETE" })).status, 204);
  assert.equal(banco.listarContasInstagram().length, 0);
});

test("instagram: publica a arte JPG como story, a Meta busca a arte pelo endereço público, e o aviso chega", async (t) => {
  const { banco, meta, entrar, pedir, novoPost, andar, conectar, id } = await subir(t);
  const ana = await entrar("ana"), bia = await entrar("bia");
  await conectar(ana);
  const conta = banco.listarContasInstagram()[0];
  const post = await novoPost(ana, JPG, "image/jpeg");
  // Outro vendedor não publica o post nem usa a conta da Ana.
  assert.equal((await pedir(`/api/posts/${post.id}/stories?conta=${conta.id}`, { cookie: bia, metodo: "POST", json: {} })).status, 404);

  const r = await pedir(`/api/posts/${post.id}/stories?conta=${conta.id}`, { cookie: ana, metodo: "POST", json: {} });
  assert.equal(r.status, 202);
  assert.equal((await r.json()).situacao, "processando");
  const criar = meta.chamadas.find((c) => c.caminho === "/v27.0/17841/media");
  assert.equal(criar.corpo.media_type, "STORIES");
  assert.equal(criar.corpo.access_token, "longo-1");
  assert.match(criar.corpo.image_url, /^https:\/\/cotador\.exemplo\.test\/instagram\/arte\/[\w-]+\.jpg$/);
  // A arte está no endereço que a Meta recebeu (testado pelo caminho, na porta local).
  const arte = await pedir(new URL(criar.corpo.image_url).pathname);
  assert.equal(arte.headers.get("content-type"), "image/jpeg");
  assert.ok(Buffer.from(await arte.arrayBuffer()).equals(JPG));
  assert.equal((await pedir("/instagram/arte/qualquercoisa.jpg")).status, 404);

  await andar();
  const publicado = meta.chamadas.find((c) => c.caminho === "/v27.0/17841/media_publish");
  assert.equal(publicado.corpo.creation_id, "container-1");
  const { posts } = await (await pedir("/api/posts", { cookie: ana })).json();
  assert.equal(posts[0].stories[0].situacao, "publicado");
  assert.ok(posts[0].stories[0].publicadoEm);
  assert.ok(banco.listarAvisos(id("ana")).itens.some((a) => a.tipo === "story" && /publicado em @corretora\.teste/.test(a.texto)));
  // Depois de publicado, a arte sai do endereço público.
  assert.equal((await pedir(new URL(criar.corpo.image_url).pathname)).status, 404);
});

test("instagram: imagem que não é JPG precisa chegar convertida; vídeo vai como vídeo; erro da Meta vira aviso", async (t) => {
  const { banco, meta, entrar, pedir, novoPost, andar, conectar, id } = await subir(t);
  const ana = await entrar("ana");
  await conectar(ana);
  const conta = banco.listarContasInstagram()[0];
  const png = await novoPost(ana, PNG, "image/png");
  const semConverter = await pedir(`/api/posts/${png.id}/stories?conta=${conta.id}`, { cookie: ana, metodo: "POST", json: {} });
  assert.equal(semConverter.status, 400);
  assert.match((await semConverter.json()).erro, /JPG/);
  const convertido = await pedir(`/api/posts/${png.id}/stories?conta=${conta.id}`, { cookie: ana, metodo: "POST", corpo: JPG, cabecalhos: { "Content-Type": "image/jpeg" } });
  assert.equal(convertido.status, 202);
  await andar();

  const video = await novoPost(ana, MP4, "video/mp4");
  meta.estado = "IN_PROGRESS";
  await pedir(`/api/posts/${video.id}/stories?conta=${conta.id}`, { cookie: ana, metodo: "POST", json: {} });
  assert.match(meta.baixou.at(-1), /\.mp4$/);
  meta.estado = "ERROR";
  await andar();
  const pub = banco.publicacoesInstagramDoLogin(id("ana"))[0];
  assert.equal(pub.situacao, "erro");
  assert.match(pub.erro, /preparar a arte/);
  assert.ok(banco.listarAvisos(id("ana")).itens.some((a) => a.tipo === "story" && /não foi publicado/.test(a.texto)));

  // Limite de publicações da conta: a mensagem vem em português.
  meta.falharMedia = { message: "Application request limit reached", code: 4 };
  const limite = await pedir(`/api/posts/${video.id}/stories?conta=${conta.id}`, { cookie: ana, metodo: "POST", json: {} });
  assert.equal(limite.status, 502);
  assert.match((await limite.json()).erro, /limite de publicações/);
});

test("instagram: renova o acesso perto de vencer, e o que ficou no meio ao reiniciar é retomado ou falha", async (t) => {
  const { banco, meta, entrar, conectar, instagram, andar, novoPost, pedir } = await subir(t);
  const ana = await entrar("ana");
  await conectar(ana);
  const conta = banco.listarContasInstagram()[0];
  // Faltam 10 dias e a última renovação foi há 2 dias: renova.
  banco.db.prepare("UPDATE instagram_contas SET expira_em = ?, renovado_em = ? WHERE id = ?").run(new Date(Date.now() + 10 * DIA).toISOString(), new Date(Date.now() - 2 * DIA).toISOString(), conta.id);
  await instagram.renovarContas();
  assert.ok(meta.chamadas.some((c) => c.caminho === "/refresh_access_token"));
  assert.ok(Date.parse(banco.obterContaInstagram(conta.id).expiraEm) > Date.now() + 50 * DIA);

  const post = await novoPost(ana, JPG, "image/jpeg");
  const semContainer = banco.criarPublicacaoInstagram({ postId: post.id, conta, usuarioId: conta.usuarioId });
  const comContainer = banco.criarPublicacaoInstagram({ postId: post.id, conta, usuarioId: conta.usuarioId });
  banco.alterarPublicacaoInstagram(comContainer.id, { situacao: "processando", containerId: "container-1" });
  instagram.iniciar();
  await andar();
  assert.equal(banco.obterPublicacaoInstagram(semContainer.id).situacao, "erro");
  assert.equal(banco.obterPublicacaoInstagram(comContainer.id).situacao, "publicado");
  assert.equal((await pedir("/api/posts", { cookie: ana })).status, 200);
});
