// Leads Instagram: o vendedor gera o link, e o pedido feito pelo link do post é só dele.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Banco } from "../server/db.js";
import { criarApp } from "../server/app.js";
import { criarAppExterna, criarAppPublica } from "../server/publico.js";
import { gerarHash } from "../server/senhas.js";

const raiz = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const PEDIDO = {
  tipo: "PF", empresa: "", nascimentos: ["03/05/1990"], cidade: "uberlandia - mg", nome: "Joana Lima", fone: "(34) 99999-0022", aceito: true, site: "",
};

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
  const gerarLink = (cookie, titulo) => pedir("/api/posts", { cookie, metodo: "POST", json: { titulo } });
  return { banco, entrar, pedir, gerarLink, id: (login) => banco.listarUsuarios().find((u) => u.login === login).id };
}

test("posts: o vendedor gera o link, e o lead desse link é só dele", async (t) => {
  const { banco, entrar, pedir, gerarLink, id } = await subir(t);
  const ana = await entrar("ana"), bia = await entrar("bia"), sem = await entrar("sem");
  assert.equal((await pedir("/api/posts", { cookie: sem })).status, 403);
  assert.equal((await gerarLink(ana, "  ")).status, 400);

  const r = await gerarLink(ana, "Promoção");
  assert.equal(r.status, 201);
  const post = await r.json();
  assert.equal(post.titulo, "Promoção");
  assert.match(post.link, /^https:\/\/exemplo\.test\/\?p=[a-z2-9]{6}$/);
  assert.equal((await pedir(`/api/posts/${post.id}`, { cookie: ana, metodo: "PUT", json: { titulo: "Promoção MEI" } })).status, 204);

  // Outro vendedor não vê, não altera e não apaga o post.
  const daBia = await (await pedir("/api/posts", { cookie: bia })).json();
  assert.deepEqual(daBia.posts, []);
  assert.notEqual(daBia.bio.codigo, post.codigo);
  assert.equal((await pedir(`/api/posts/${post.id}`, { cookie: bia, metodo: "PUT", json: { titulo: "x" } })).status, 404);
  assert.equal((await pedir(`/api/posts/${post.id}`, { cookie: bia, metodo: "DELETE" })).status, 404);

  // O cliente abre o link e pede a cotação com o código do post.
  const codigo = post.link.split("=")[1];
  const pagina = await pedir(`/?p=${codigo}`), html = await pagina.text();
  assert.equal(pagina.status, 200);
  // Pelo link abre só o formulário; quem entra pelo endereço do site vê a página inteira.
  assert.match(html, /id="pedido"/);
  assert.match(html, /noindex/);
  for (const resto of ["quem-somos", "logo-band\"", "Área do corretor", "id=\"contato\"", "class=\"hero\""]) assert.ok(!html.includes(resto), resto);
  const inteira = await (await pedir("/")).text();
  assert.match(inteira, /id="pedido"/);
  assert.match(inteira, /id="quem-somos"/);
  assert.equal((await pedir("/cotacao/pedir", { metodo: "POST", json: { ...PEDIDO, post: codigo } })).status, 201);
  // Código que não existe vai para o administrador.
  assert.equal((await pedir("/cotacao/pedir", { metodo: "POST", json: { ...PEDIDO, fone: "(34) 99999-0033", post: "naoexiste" } })).status, 201);

  const daAna = await (await pedir("/api/posts", { cookie: ana })).json();
  assert.equal(daAna.posts[0].leads, 1);
  assert.equal(daAna.leads.length, 1);
  const lead = daAna.leads[0];
  assert.deepEqual([lead.cliente, lead.postTitulo, lead.situacao], ["Joana Lima", "Promoção MEI", "novo"]);
  assert.equal((await (await pedir("/api/posts", { cookie: bia })).json()).leads.length, 0);
  // Na fila do administrador só fica o pedido do link que não existe; o da Ana não aparece nem se mexe por lá. A equipe não vê nenhum.
  const fila = (await (await pedir("/api/site", { cookie: bia })).json()).itens;
  assert.deepEqual(fila, []);
  assert.deepEqual(banco.listarPedidosDoSite(null, { admin: true }).map((p) => p.fone), ["34999990033"]);
  assert.deepEqual([banco.contarPedidosDoSiteNovos(), banco.contarPedidosDoSiteNovos({ admin: true })], [0, 1]);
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

  // Marcar como vendido usa a cotação que ela mesma salvou para este WhatsApp, nunca a de outro vendedor.
  const meuLead = async () => (await (await pedir("/api/posts", { cookie: ana })).json()).leads[0];
  const cotar = (login) => banco.salvarCotacao({ usuarioId: id(login), fone: lead.fone, cliente: lead.cliente, tipo: "PF", municipio: "Uberlândia", idades: "", vidas: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0], over: {}, planos: [{ id: "x", nome: "X", enf: 1, apto: 2 }], mensagem: "", status: "Enviada" }).cotacao;
  cotar("bia");
  assert.equal((await meuLead()).minhaCotacao, "");
  const cotacao = cotar("ana");
  assert.deepEqual([(await meuLead()).minhaCotacao, (await meuLead()).situacao], [cotacao.id, "cotado"]);
  banco.mudarStatus(cotacao.id, "Vendida");
  assert.equal((await meuLead()).situacao, "vendido");

  // Excluir o post: o lead continua com ela, com o nome do link, e o link excluído não se mexe mais.
  assert.equal((await pedir(`/api/posts/${post.id}`, { cookie: ana, metodo: "DELETE" })).status, 204);
  const depois = await (await pedir("/api/posts", { cookie: ana })).json();
  assert.deepEqual(depois.posts, []);
  assert.equal(depois.leads.length, 1);
  assert.deepEqual([depois.leads[0].postTitulo, depois.leads[0].postExcluido], [lead.postTitulo, true]);
  assert.equal((await pedir(`/api/posts/${post.id}`, { cookie: ana, metodo: "DELETE" })).status, 404);
});

test("posts: lead da bio é do vendedor, e vai para o administrador se ele deixar de estar ativo", async (t) => {
  const { banco, entrar, pedir, id } = await subir(t);
  const ana = await entrar("ana");
  const { bio } = await (await pedir("/api/posts", { cookie: ana })).json();
  assert.match(bio.link, /\?p=/);
  assert.equal((await pedir("/cotacao/pedir", { metodo: "POST", json: { ...PEDIDO, post: bio.codigo } })).status, 201);
  assert.equal((await (await pedir("/api/posts", { cookie: ana })).json()).leads[0].postBio, true);
  assert.equal(banco.listarPedidosDoSite(null, { admin: true }).length, 0);
  banco.db.prepare("UPDATE usuarios SET ativo = 0 WHERE id = ?").run(id("ana"));
  assert.deepEqual([banco.listarPedidosDoSite(null, { admin: true }).length, banco.listarPedidosDoSite().length], [1, 0]);
});

test("posts: o link abre o formulário para pessoa física, para CNPJ ou perguntando", async (t) => {
  const { entrar, pedir } = await subir(t);
  const ana = await entrar("ana");
  const criar = (json) => pedir("/api/posts", { cookie: ana, metodo: "POST", json });
  assert.equal((await criar({ titulo: "x", formulario: "outro" })).status, 400);
  const abrir = async (post) => (await pedir(`/?p=${post.codigo}`)).text();
  const barras = (html) => html.match(/data-arco=/g).length;

  const pf = await (await criar({ titulo: "Idoso", formulario: "PF" })).json(), paginaPf = await abrir(pf);
  assert.ok(!paginaPf.includes("Para quem é o plano?"));
  assert.ok(!paginaPf.includes('name="empresa"'));
  assert.match(paginaPf, /name="tipo" value="PF" checked hidden/);
  assert.equal(barras(paginaPf), 4);
  // Só a página do link se fecha ao concluir o pedido.
  assert.match(paginaPf, /id="fechar"/);
  assert.ok(!(await (await pedir("/")).text()).includes('id="fechar"'));

  const cnpj = await (await criar({ titulo: "PME", formulario: "CNPJ" })).json(), paginaCnpj = await abrir(cnpj);
  assert.ok(!paginaCnpj.includes("Para quem é o plano?"));
  assert.match(paginaCnpj, /Qual é o tipo da empresa\?/);
  assert.match(paginaCnpj, /name="tipo" value="CNPJ" checked hidden/);
  assert.equal(barras(paginaCnpj), 5);

  // Sem escolha (os links de antes), a bio e a página do site continuam perguntando.
  const { bio } = await (await pedir("/api/posts", { cookie: ana })).json();
  for (const html of [await abrir(await (await criar({ titulo: "Dois" })).json()), await abrir(bio), await (await pedir("/")).text()]) {
    assert.match(html, /Para quem é o plano\?/);
    assert.ok(!html.includes("checked hidden"));
  }

  // Trocar a escolha vale para o link que já foi divulgado.
  assert.equal((await pedir(`/api/posts/${pf.id}`, { cookie: ana, metodo: "PUT", json: { titulo: "Idoso", formulario: "CNPJ" } })).status, 204);
  assert.match(await abrir(pf), /Qual é o tipo da empresa\?/);
});

test("posts: o link da bio leva o nome do vendedor, e o código de antes continua valendo", async (t) => {
  const { banco, entrar, pedir, id } = await subir(t);
  const nomear = (login, nome) => banco.db.prepare("UPDATE usuarios SET nome = ? WHERE id = ?").run(nome, id(login));
  nomear("ana", "João da Silva Araújo");
  nomear("bia", "JOAO ARAUJO");
  const bioDe = async (cookie) => (await (await pedir("/api/posts", { cookie })).json()).bio;
  const ana = await entrar("ana"), bia = await entrar("bia");
  assert.equal((await bioDe(ana)).link, "https://exemplo.test/?p=joao-araujo");
  assert.equal((await bioDe(bia)).link, "https://exemplo.test/?p=joao-araujo-2");
  // Mudar o nome não muda o link já divulgado.
  nomear("ana", "Outro Nome");
  assert.equal((await bioDe(ana)).codigo, "joao-araujo");
  // O nome (mesmo em maiúsculas) e o código sorteado de antes abrem o formulário, contam a visita e levam o lead ao mesmo vendedor.
  const antigo = banco.db.prepare("SELECT codigo FROM posts_instagram WHERE usuario_id = ? AND bio = 1").get(id("ana")).codigo;
  assert.match(antigo, /^[a-z2-9]{6}$/);
  for (const p of ["Joao-Araujo", antigo]) assert.equal((await pedir(`/?p=${p}`)).status, 200);
  for (const post of ["joao-araujo", antigo]) await pedir("/cotacao/visita", { metodo: "POST", json: { post, etapa: "abriu" } });
  assert.equal((await bioDe(ana)).visitas, 2);
  assert.equal((await pedir("/cotacao/pedir", { metodo: "POST", json: { ...PEDIDO, post: "joao-araujo" } })).status, 201);
  assert.equal((await pedir("/cotacao/pedir", { metodo: "POST", json: { ...PEDIDO, fone: "(34) 99999-0044", post: antigo } })).status, 201);
  assert.equal((await bioDe(ana)).leads, 2);
  assert.equal((await bioDe(bia)).leads, 0);
});

test("posts: tudo o que o script do formulário procura existe em cada tipo de link", async (t) => {
  const { entrar, pedir } = await subir(t);
  const ana = await entrar("ana");
  // Um campo que falta para o script inteiro, e o formulário não envia. Só estes podem faltar: o script confere antes de usar.
  const podeFaltar = new Set(["fechar", "barra-pedir"]);
  const script = await readFile(new URL("../public/site-pagina.js", import.meta.url), "utf8");
  const ids = [...new Set([...script.matchAll(/\$\("#([\w-]+)"\)/g)].map((m) => m[1]))].filter((id) => !podeFaltar.has(id));
  assert.ok(ids.includes("cnpj") && ids.includes("pedido"));
  const paginas = { site: await (await pedir("/")).text() };
  for (const formulario of ["PF", "CNPJ", ""]) {
    const post = await (await pedir("/api/posts", { cookie: ana, metodo: "POST", json: { titulo: "x", formulario } })).json();
    paginas[formulario || "os dois"] = await (await pedir(`/?p=${post.codigo}`)).text();
  }
  for (const [nome, html] of Object.entries(paginas)) {
    for (const id of ids) assert.equal(html.split(`id="${id}"`).length - 1, 1, `${nome}: id "${id}"`);
  }
});

test("posts: conta quem abriu e quem começou a preencher, com o sistema aberto ou não, e sem robôs", async (t) => {
  const { banco, entrar, pedir, gerarLink } = await subir(t);
  const ana = await entrar("ana"), post = await (await gerarLink(ana, "Campanha")).json();
  const contar = async (json, extra = {}, contou = false) => assert.deepEqual(await (await pedir("/cotacao/visita", { metodo: "POST", json, ...extra })).json(), { contou });
  const numeros = async () => { const p = (await (await pedir("/api/posts", { cookie: ana })).json()).posts[0]; return [p.visitas, p.comecaram, p.visitasAntigas]; };
  // Só ler o endereço, como fazem os robôs, não conta.
  await pedir(`/?p=${post.codigo}`);
  assert.deepEqual(await numeros(), [0, 0, 0]);
  await contar({ post: post.codigo, etapa: "abriu" }, {}, true);
  await contar({ post: post.codigo, etapa: "abriu" }, {}, true);
  await contar({ post: post.codigo, etapa: "comecou" }, {}, true);
  assert.deepEqual(await numeros(), [2, 1, 0]);
  // Com o sistema aberto no mesmo navegador também conta.
  await contar({ post: post.codigo, etapa: "abriu" }, { cookie: ana }, true);
  assert.deepEqual(await numeros(), [3, 1, 0]);
  // Robô da prévia, etapa ou código que não existem: nada muda.
  await contar({ post: post.codigo, etapa: "abriu" }, { cabecalhos: { "User-Agent": "facebookexternalhit/1.1" } });
  await contar({ post: post.codigo, etapa: "outra" });
  // Link que não existe: a resposta é a mesma de um que existe, para ninguém descobrir por ela os links dos vendedores.
  await contar({ post: "naoexiste", etapa: "abriu" }, {}, true);
  await contar({ post: { a: 1 }, etapa: "comecou" });
  // Com a página fora do ar também não.
  banco.gravarSiteNoAr(false);
  await contar({ post: post.codigo, etapa: "abriu" });
  assert.deepEqual(await numeros(), [3, 1, 0]);
  // O número de antes fica à parte.
  banco.db.prepare("UPDATE posts_instagram SET visitas = 235 WHERE id = ?").run(post.id);
  assert.deepEqual(await numeros(), [3, 1, 235]);
});

test("posts: todo pedido enviado conta a visita e o preenchimento, e os leads de antes entram na conta", async (t) => {
  const { banco, entrar, pedir, gerarLink } = await subir(t);
  const ana = await entrar("ana"), post = await (await gerarLink(ana, "Campanha")).json();
  const numeros = async () => { const p = (await (await pedir("/api/posts", { cookie: ana })).json()).posts[0]; return [p.visitas, p.comecaram, p.leads]; };
  const enviar = async (fone, contar, cookie = "") => assert.equal((await pedir("/cotacao/pedir", { cookie, metodo: "POST", json: { ...PEDIDO, fone, post: post.codigo, contar } })).status, 201);
  // Os avisos de abertura se perderam no caminho: o pedido enviado conta por eles, com o sistema aberto ou não.
  await enviar("(34) 99999-0101", ["abriu", "comecou"], ana);
  assert.deepEqual(await numeros(), [1, 1, 1]);
  // O mesmo pedido mandado de novo (a resposta se perdeu) não vira outro lead nem conta outra vez.
  await enviar("(34) 99999-0101", ["abriu", "comecou"], ana);
  assert.deepEqual(await numeros(), [1, 1, 1]);
  // Aparelho que já tinha contado a visita: soma só o que faltava. Lista estranha não atrapalha o pedido.
  await enviar("(34) 99999-0102", ["comecou"]);
  await enviar("(34) 99999-0103", []);
  await enviar("(34) 99999-0104", "abriu");
  await enviar("(34) 99999-0105", ["outra", 1, null]);
  // Quem começou também abriu: as visitas nunca ficam menores.
  assert.deepEqual(await numeros(), [2, 2, 5]);

  // Atualização: cada lead de antes vale ao menos uma visita e um preenchimento. Quem já tem mais fica como está.
  const outro = await (await gerarLink(ana, "Com visitas")).json();
  banco.db.prepare("UPDATE posts_instagram SET abriram = 9, comecaram = 4 WHERE id = ?").run(outro.id);
  const arquivo = banco.db.prepare("PRAGMA database_list").get().file, copia = arquivo.replace(/c\.db$/, "antigo.db");
  banco.db.exec(`VACUUM INTO '${copia.replaceAll("'", "''")}'`);
  const antigo = new DatabaseSync(copia), versao = antigo.prepare("PRAGMA user_version").get().user_version;
  antigo.exec(`PRAGMA user_version = ${versao - 6}`);
  antigo.close();
  const novo = new Banco(copia, join(raiz, "dados", "planos.json"));
  try {
    const ler = (id) => { const l = novo.db.prepare("SELECT abriram, comecaram FROM posts_instagram WHERE id = ?").get(id); return [l.abriram, l.comecaram]; };
    assert.deepEqual(ler(post.id), [5, 5]);
    assert.deepEqual(ler(outro.id), [9, 4]);
  } finally { novo.fechar(); }
});
