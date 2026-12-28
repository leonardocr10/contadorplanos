// Formulário na internet lenta, dois atendendo o mesmo pedido, planilha do Leads Site, tempo de atendimento e
// resultado por mês.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { Banco } from "../server/db.js";
import { raiz, subir } from "./apoio-leads.js";

const json = async (r) => (await r).json();
const mesDe = (em) => new Date(Date.parse(em) - 3 * 3600_000).toISOString().slice(0, 7);

test("formulário: antes de o script chegar, só a primeira pergunta aparece, o botão não envia e há como tentar de novo", async (t) => {
  const { entrar, pedir, criarLink } = await subir(t);
  const ana = await entrar("ana");
  const script = readFileSync(join(raiz, "public", "site-pagina.js"), "utf8");
  const importados = [...script.matchAll(/from "\.\/(\w+)\.js"/g)].map((m) => m[1]).sort();
  for (const formulario of ["", "PF", "CNPJ", null]) {
    const caminho = formulario === null ? "/" : `/?p=${(await criarLink(ana, { formulario })).codigo}`, html = await (await pedir(caminho)).text();
    const partes = [...html.matchAll(/<section class="parte" data-parte="\d"( hidden)?>/g)].map((m) => !!m[1]);
    assert.deepEqual(partes, partes.map((_, i) => i > 0), caminho);
    assert.ok(partes.length >= 4);
    // Desligado, o botão não deixa o navegador mandar o nome e o WhatsApp no endereço da página, nem com a tecla Enter.
    // O segundo é o da conta que confirma o pedido, que só aparece quando chegam muitos juntos.
    assert.deepEqual([...html.matchAll(/<button[^>]*type="submit"[^>]*>/g)].map((m) => m[0]), Array(2).fill('<button class="enviar" type="submit" disabled>'));
    // O link vazio recarrega o mesmo endereço, com o código do vendedor.
    assert.match(html, /<p class="demora" id="demora">[^<]+<a href="">Tentar de novo<\/a><\/p>/);
    assert.match(html, /\.demora\{[^}]*animation:surge 0s 8s both/);
    // Tudo o que o script importa é pedido junto com ele, e existe.
    const pedidos = [...html.matchAll(/<link rel="modulepreload" href="\/cotacao\/(\w+)\.js">/g)].map((m) => m[1]);
    assert.deepEqual(pedidos.sort(), importados);
    // A primeira pessoa já está na página, sem o botão de tirar.
    assert.equal([...html.matchAll(/<div class="pessoa">/g)].length, 1);
    assert.match(html, /<button type="button" class="tirar" hidden>/);
  }
  for (const m of importados) assert.equal((await pedir(`/cotacao/${m}.js`)).status, 200, m);
});

test("Leads Site: o WhatsApp avisa quando o pedido já está com outra pessoa", async (t) => {
  const { banco, entrar, pedir, mandar, enviar } = await subir(t);
  const ana = await entrar("ana"), bia = await entrar("bia");
  await enviar(null, { fone: "(34) 98888-8101" });
  const pedido = async () => (await json(pedir("/api/site", { cookie: ana }))).itens[0], { id } = await pedido();
  assert.equal((await mandar(bia, `/api/site/${id}/chamou`)).status, 204);
  const barrado = await mandar(ana, `/api/site/${id}/chamou`);
  assert.deepEqual([barrado.status, await barrado.json()], [409, { erro: "bia já está com este pedido.", codigo: "em_atendimento" }]);
  // Quem já está com ele chama quantas vezes quiser. Abrindo mesmo assim, o pedido não troca de mão.
  assert.equal((await mandar(bia, `/api/site/${id}/chamou`)).status, 204);
  const antes = banco.db.prepare("SELECT mexido_em FROM pedidos_site WHERE id = ?").get(id).mexido_em;
  await new Promise((r) => setTimeout(r, 5));
  assert.equal((await mandar(ana, `/api/site/${id}/chamou`, "POST", { mesmoAssim: true })).status, 204);
  assert.equal((await pedido()).atendente, "bia");
  assert.ok(banco.db.prepare("SELECT mexido_em FROM pedidos_site WHERE id = ?").get(id).mexido_em > antes);
  // Os dois tocando ao mesmo tempo: só um fica com o pedido.
  await enviar(null, { fone: "(34) 98888-8102" });
  const outro = (await json(pedir("/api/site", { cookie: ana }))).itens.find((p) => p.fone.endsWith("8102")).id;
  assert.deepEqual((await Promise.all([ana, bia].map((c) => mandar(c, `/api/site/${outro}/chamou`)))).map((r) => r.status).sort(), [204, 409]);
});

test("Leads Site: o Excel fica no registro, e só baixa quem vê a tela", async (t) => {
  const { banco, id, entrar, pedir, mandar } = await subir(t);
  const bia = await entrar("bia"), chefe = await entrar("chefe");
  assert.deepEqual([(await mandar(bia, "/api/site/excel", "POST", { quantos: 0 })).status, (await mandar(bia, "/api/site/excel", "POST", { quantos: 1 })).status], [400, 204]);
  const baixou = (await json(pedir("/api/registro", { cookie: chefe }))).find((r) => r.acao === "Baixou");
  assert.deepEqual([baixou.autor, baixou.item, baixou.detalhe], ["bia", "Excel dos Leads Site", "1 lead"]);
  banco.alterarAcessoDoUsuario(id("bia"), { perfil: "usuario", ativo: true, permissoes: { site: "nenhum" } });
  assert.equal((await mandar(bia, "/api/site/excel", "POST", { quantos: 1 })).status, 403);
});

test("resultado por vendedor: o tempo até atender só conta das 8h às 20h", async (t) => {
  const { banco, entrar, pedir, criarLink, enviar } = await subir(t);
  const ana = await entrar("ana"), chefe = await entrar("chefe"), post = await criarLink(ana);
  await enviar(post);
  // Horários de Brasília, com 3 horas a mais no banco.
  const espera = async (chegou, atendeu, desde = null) => {
    const utc = (d) => d && new Date(`${d}:00-03:00`).toISOString();
    banco.db.prepare("UPDATE pedidos_site SET criado_em = ?, respondido_em = ?, espera_desde = ?").run(utc(chegou), utc(atendeu), utc(desde));
    return (await json(pedir("/api/posts/resumo", { cookie: chefe }))).vendedores[0].segundos / 60;
  };
  assert.equal(await espera("2026-12-10T23:30", "2026-12-11T08:05"), 5);
  assert.equal(await espera("2026-12-10T10:00", "2026-12-10T10:40"), 40);
  assert.equal(await espera("2026-12-10T19:50", "2026-12-11T08:10"), 20);
  assert.equal(await espera("2026-12-10T19:00", "2026-12-12T09:00"), 60 + 12 * 60 + 60);
  assert.equal(await espera("2026-12-10T21:00", "2026-12-10T22:00"), 0);
  assert.equal(await espera("2026-12-10T05:00", "2026-12-10T08:00"), 0);
  assert.equal(await espera("2026-12-31T19:55", "2027-01-01T08:05"), 10);
  assert.equal(await espera("2026-12-01T10:00", "2026-12-10T10:30", "2026-12-10T10:00"), 30);
  assert.equal(await espera("2026-12-10T10:00", "2026-12-10T09:00"), 0);
});

test("links: o vendedor vê o resultado de cada mês, e a soma dos meses é o total", async (t) => {
  const { banco, id, entrar, pedir, mandar, criarLink, enviar, tela, cotar } = await subir(t);
  const ana = await entrar("ana"), bia = await entrar("bia"), post = await criarLink(ana);
  const agora = mesDe(new Date().toISOString());
  await pedir("/cotacao/visita", { metodo: "POST", json: { post: post.codigo, etapa: "abriu" } });
  for (const fim of ["8201", "8202", "8203"]) await enviar(post, { fone: `(34) 98888-${fim}`, contar: ["abriu", "comecou"] });
  const doFone = (fim) => banco.db.prepare("SELECT id FROM pedidos_site WHERE fone LIKE ?").get(`%${fim}`).id;
  // Chegou às 23h do dia 31 de outubro em Brasília: é de outubro, não de novembro.
  banco.db.prepare("UPDATE pedidos_site SET criado_em = '2026-11-01T02:00:00.000Z' WHERE id = ?").run(doFone("8201"));
  cotar("ana", "34988888201", "Vendida");
  const link = async (cookie = ana) => (await tela(cookie)).posts[0];
  let p = await link();
  assert.deepEqual(p.meses["2026-10"], { visitas: 0, comecaram: 0, leads: 1, vendidos: 1 });
  assert.deepEqual([p.meses[agora].visitas, p.meses[agora].comecaram, p.meses[agora].leads, p.meses[agora].vendidos], [4, 3, 2, 0]);
  const confere = (x) => { for (const c of ["visitas", "comecaram", "leads", "vendidos"]) assert.equal(Object.values(x.meses).reduce((s, m) => s + m[c], 0), x[c], c); };
  confere(p);
  // Lead excluído continua na conta do mês em que chegou.
  await mandar(ana, `/api/posts/leads/${doFone("8201")}`, "DELETE");
  p = await link();
  assert.deepEqual(p.meses["2026-10"], { visitas: 0, comecaram: 0, leads: 1, vendidos: 1 });
  confere(p);
  // A venda de outro vendedor, no lead repassado, não aparece para quem criou o link, nem depois que o lead sai do sistema.
  banco.repassarLeads(id("ana"), id("bia"));
  cotar("bia", "34988888202", "Vendida");
  assert.deepEqual([(await link()).vendidos, (await link()).meses[agora].leads, (await link()).meses[agora].vendidos], [1, 2, 0]);
  await mandar(bia, `/api/posts/leads/${doFone("8202")}`, "DELETE");
  p = await link();
  assert.deepEqual([p.leads, p.vendidos, p.meses[agora].leads, p.meses[agora].vendidos], [3, 1, 2, 0]);
  confere(p);
  assert.ok(Date.parse((await tela(ana)).visitasDesde) > 0);
  assert.deepEqual((await tela(bia)).posts, []);
});

test("atualização: o que era do aviso no WhatsApp sai do banco, e os leads ficam, com os da Lixeira", async (t) => {
  const { banco, entrar, pedir, mandar, enviar } = await subir(t);
  const ana = await entrar("ana"), pasta = mkdtempSync(join(tmpdir(), "cotador-zap-")), copia = join(pasta, "antigo.db");
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  await enviar(null, { fone: "(34) 98888-8701" });
  await enviar(null, { fone: "(34) 98888-8702" });
  // Como estava na versão com o aviso, com um lead já na Lixeira.
  banco.db.exec("ALTER TABLE pedidos_site ADD COLUMN zap_em TEXT; ALTER TABLE pedidos_site ADD COLUMN zap_para TEXT; UPDATE pedidos_site SET zap_em = '2026-12-23T15:00:00.000Z', zap_para = '[]'");
  banco.gravarValor("avisoZap", { ligado: true, de: "x", desde: "2026-12-23" });
  const { itens } = await json(pedir("/api/site", { cookie: ana }));
  await mandar(ana, `/api/site/${itens[0].id}`, "DELETE");
  banco.db.exec(`VACUUM INTO '${copia.replaceAll("'", "''")}'`);
  const antigo = new DatabaseSync(copia);
  antigo.exec(`PRAGMA user_version = ${antigo.prepare("PRAGMA user_version").get().user_version - 1}`);
  antigo.close();
  const novo = new Banco(copia, join(raiz, "dados", "planos.json"));
  try {
    assert.ok(!novo.db.prepare("PRAGMA table_info(pedidos_site)").all().some((c) => c.name.startsWith("zap_")));
    assert.equal(novo.lerValor("avisoZap"), null);
    novo.restaurarDaLixeira(novo.db.prepare("SELECT id FROM lixeira").get().id);
    assert.deepEqual(novo.db.prepare("SELECT id FROM pedidos_site").all().map((l) => l.id).sort(), itens.map((p) => p.id).sort());
  } finally { novo.fechar(); }
});
