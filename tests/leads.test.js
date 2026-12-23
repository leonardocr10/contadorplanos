// Leads Instagram: dono de cada lead, pedidos repetidos e suspeitos, atendimento, anotação, Lixeira, prazo e links pausados.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Banco } from "../server/db.js";
import { permissoesDoUsuario } from "../server/permissoes.js";
import { criarApp } from "../server/app.js";
import { criarAvisos } from "../server/avisos.js";
import { criarAvisoDeEspera } from "../server/leads-esperando.js";
import { criarAppExterna, criarAppPublica } from "../server/publico.js";
import { gerarHash } from "../server/senhas.js";
import { AUTORIZACAO } from "../server/site.js";
import { foneInventado, problemaNoNome } from "../public/js/pedido.js";

const raiz = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const PEDIDO = { tipo: "PF", empresa: "", nascimentos: ["03/05/1990"], cidade: "uberlandia - mg", nome: "Joana Lima", fone: "(34) 99999-0022", aceito: true, site: "" };
const SENHA = gerarHash("senha-de-teste");

async function subir(t, limites = {}) {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-leads-")), banco = new Banco(join(pasta, "c.db"), join(raiz, "dados", "planos.json"));
  for (const [login, perfil] of [["chefe", "admin"], ["ana", "usuario"], ["bia", "usuario"]]) banco.criarUsuario({ login, senhaHash: SENHA, perfil, nome: login, permissoes: perfil === "admin" ? undefined : { site: "editar" }, email: `${login}@exemplo.test` });
  banco.gravarSiteNoAr(true);
  const emails = [], avisos = criarAvisos({ banco, enviarEmail: async (m) => { emails.push(m); } });
  const pastaPublica = join(raiz, "public"), pastaUploads = join(pasta, "uploads");
  const cotador = criarApp({ banco, pastaPublica, pastaUploads, pastaBackups: join(pasta, "b"), env: {}, exigirLogin: true, linkPublico: () => ({ estado: "ativo", url: "https://exemplo.test" }) });
  const s = criarAppExterna({ publica: criarAppPublica({ banco, pastaPublica, pastaUploads, avisos, limites }), cotador }).listen(0, "127.0.0.1");
  await new Promise((r) => s.once("listening", r));
  t.after(() => new Promise((fim) => { s.closeAllConnections(); s.close(() => { banco.fechar(); rmSync(pasta, { recursive: true, force: true }); fim(); }); }));
  const base = `http://127.0.0.1:${s.address().port}`;
  const entrar = async (login) => (await fetch(`${base}/login`, { method: "POST", redirect: "manual", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ usuario: login, senha: "senha-de-teste" }) })).headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const pedir = (caminho, { cookie = "", metodo = "GET", json, corpo, ip = "" } = {}) => fetch(base + caminho, { method: metodo, redirect: "manual", body: json ? JSON.stringify(json) : corpo,
    headers: { ...(cookie ? { cookie } : {}), ...(json || corpo ? { "Content-Type": "application/json" } : {}), ...(ip ? { "X-Forwarded-For": ip } : {}) } });
  const mandar = (cookie, caminho, metodo = "POST", json = {}) => pedir(caminho, { cookie, metodo, json });
  const criarLink = async (cookie, json = {}) => (await mandar(cookie, "/api/posts", "POST", { titulo: "Link", ...json })).json();
  const enviar = (post, mudar = {}, ip = "") => pedir("/cotacao/pedir", { metodo: "POST", ip, json: { ...PEDIDO, post: post?.codigo, ...mudar } });
  const tela = async (cookie) => (await pedir("/api/posts", { cookie })).json();
  const id = (login) => banco.listarUsuarios().find((u) => u.login === login).id;
  const cotar = (login, fone, status = "Enviada") => {
    const { cotacao } = banco.salvarCotacao({ usuarioId: id(login), fone, cliente: "x", tipo: "PF", municipio: "Uberlândia", idades: "", vidas: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0], over: {}, planos: [{ id: "x", nome: "X", enf: 1, apto: 2 }], mensagem: login, status: "Enviada" });
    if (status !== "Enviada") banco.mudarStatus(cotacao.id, status);
    return cotacao;
  };
  return { banco, avisos, emails, entrar, pedir, mandar, criarLink, enviar, tela, id, cotar };
}

test("nome e telefone do pedido: recusa link, número e telefone de enfeite", () => {
  for (const certo of ["Joana Lima", "Dr.João", "Maria D’Ávila", "José A. Souza", "Ana-Clara (mãe)", "Li Yu"]) assert.equal(problemaNoNome(certo), "", certo);
  for (const errado of ["aa", "a", "12345", "🙂🙂", "https://golpe.example/entrar Maria", "golpe.com Maria", "www.x.com", "Maria @perfil", ".. ."]) assert.ok(problemaNoNome(errado), errado);
  for (const falso of ["34999999999", "34900000000", "34912345678", "34998765432"]) assert.ok(foneInventado(falso), falso);
  for (const certo of ["34999990011", "3432123456", "34988884701"]) assert.ok(!foneInventado(certo), certo);
});

test("lead: a venda de outro vendedor não aparece, e o mesmo pedido chega aos dois vendedores", async (t) => {
  const { entrar, criarLink, enviar, tela, cotar } = await subir(t);
  const ana = await entrar("ana"), bia = await entrar("bia"), daAna = await criarLink(ana), daBia = await criarLink(bia);
  for (const post of [daAna, daBia]) assert.equal((await enviar(post)).status, 201);
  assert.deepEqual([(await tela(ana)).leads.length, (await tela(bia)).leads.length], [1, 1]);
  cotar("bia", "34999990022", "Vendida");
  assert.deepEqual([(await tela(ana)).leads[0].situacao, (await tela(ana)).posts[0].vendidos], ["novo", 0]);
  assert.deepEqual([(await tela(bia)).leads[0].situacao, (await tela(bia)).posts[0].vendidos], ["vendido", 1]);
  // Nem o id de quem é o lead vai para a tela.
  assert.ok(!("dono" in (await tela(ana)).leads[0]));
});

test("pedido repetido: entra no mesmo lead, com os dados de antes guardados e sem encher o e-mail", async (t) => {
  const { banco, emails, entrar, criarLink, enviar, tela, cotar, mandar, id } = await subir(t);
  const ana = await entrar("ana"), post = await criarLink(ana);
  await enviar(post, { contar: ["abriu", "comecou", "parte1", "parte2", "parte3"] });
  await enviar(post); // o mesmo pedido, clicado de novo
  assert.equal((await tela(ana)).leads[0].repeticoes, 0);
  await enviar(post, { nome: "Joana Lima Souza", nascimentos: ["03/05/1990", "12/07/2018"] });
  await enviar(post, { nome: "Joana L. Souza" });
  let [lead, ...outros] = (await tela(ana)).leads;
  assert.equal(outros.length, 0);
  assert.deepEqual([lead.cliente, lead.repeticoes, lead.anteriores.map((a) => a.cliente), lead.anteriores[1].nascimentos], ["Joana L. Souza", 2, ["Joana Lima", "Joana Lima Souza"], ["03/05/1990", "12/07/2018"]]);
  assert.ok(lead.recebidoEm > lead.criadoEm);
  assert.deepEqual([(await tela(ana)).posts[0].leads, emails.length], [1, 1]);
  assert.equal(banco.listarAvisos(id("ana")).itens.length, 2);
  // Muitos seguidos do mesmo WhatsApp: para, sem criar nada.
  await enviar(post, { nome: "Joana Quatro" });
  assert.equal((await enviar(post, { nome: "Joana Cinco" })).status, 429);
  // Empresa é outra cotação, e o que já foi vendido ou perdido começa um lead novo.
  const novoFone = "(34) 99999-0055";
  await enviar(post, { fone: novoFone });
  await enviar(post, { fone: novoFone, tipo: "CNPJ", empresa: "mei" });
  cotar("ana", "34999990055", "Vendida");
  await enviar(post, { fone: novoFone, nome: "Joana Nova" });
  const doFone = (await tela(ana)).leads.filter((l) => l.fone === "34999990055");
  assert.deepEqual(doFone.map((l) => [l.tipo, l.repeticoes]), [["PF", 0], ["CNPJ", 0], ["PF", 0]]);
  await mandar(ana, `/api/posts/leads/${doFone[0].id}/anotacao`, "PUT", { nota: "", motivo: "Preço" });
  await enviar(post, { fone: novoFone, nome: "Joana Voltou" });
  assert.equal((await tela(ana)).leads.filter((l) => l.fone === "34999990055").length, 4);
  // A autorização fica guardada com o texto e a data.
  assert.equal(lead.autorizacao, AUTORIZACAO);
  assert.ok(lead.autorizadoEm);
});

test("muitos clientes no mesmo endereço não são recusados, e o ataque a um link não fecha os outros", async (t) => {
  const { emails, entrar, criarLink, enviar, tela, mandar } = await subir(t, { porEndereco: 3, porDestino: 5, separadosNoTotal: 4 });
  const ana = await entrar("ana"), bia = await entrar("bia"), daAna = await criarLink(ana), daBia = await criarLink(bia);
  const fone = (n) => `(34) 98888-${4000 + n}`;
  // Mesmo 4G: depois do terceiro na hora, o pedido entra separado em vez de ser recusado.
  for (let i = 1; i <= 5; i++) assert.equal((await enviar(daAna, { fone: fone(i) }, "203.0.113.7")).status, 201);
  assert.deepEqual((await tela(ana)).leads.map((l) => l.suspeito), [true, true, false, false, false]);
  // Um endereço para cada pedido: passa do limite do link, e depois só o link atacado recusa.
  const respostas = [];
  for (let i = 6; i <= 9; i++) respostas.push((await enviar(daAna, { fone: fone(i) }, `198.51.100.${i}`)).status);
  assert.deepEqual(respostas, [201, 201, 429, 429]);
  assert.equal((await enviar(daBia, { fone: fone(20) }, "192.0.2.4")).status, 201);
  assert.equal((await tela(bia)).leads[0].suspeito, false);
  // Os separados não contam no link nem mandam e-mail. Confirmado, o lead entra na conta com a visita dele.
  assert.deepEqual([(await tela(ana)).posts[0].leads, emails.filter((e) => e.para === "ana@exemplo.test").length], [3, 3]);
  const [separado] = (await tela(ana)).leads;
  assert.equal((await mandar(bia, `/api/posts/leads/${separado.id}/liberar`)).status, 404);
  assert.equal((await mandar(ana, `/api/posts/leads/${separado.id}/liberar`)).status, 204);
  const p = (await tela(ana)).posts[0];
  assert.deepEqual([p.leads, p.visitas, p.comecaram, p.partes], [4, 4, 4, [4, 4, 4, 4, 4]]);
  assert.deepEqual(await (await mandar(bia, "/api/posts/suspeitos/excluir")).json(), { quantos: 0 });
  assert.deepEqual(await (await mandar(ana, "/api/posts/suspeitos/excluir")).json(), { quantos: 3 });
  assert.equal((await tela(ana)).leads.length, 4);
});

test("cliente de verdade no meio de um ataque: só o endereço do ataque é recusado", async (t) => {
  const { entrar, criarLink, enviar, tela, pedir } = await subir(t, { porEndereco: 1, porDestino: 2, separadosPorDia: 2 });
  const ana = await entrar("ana"), post = await criarLink(ana), respostas = [];
  for (let i = 1; i <= 5; i++) respostas.push((await enviar(post, { fone: `(34) 98888-410${i}` }, "203.0.113.7")).status);
  assert.deepEqual(respostas, [201, 201, 201, 429, 429]);
  assert.equal((await enviar(post, { nome: "Cliente de Verdade", fone: "(34) 98888-4201" }, "198.51.100.9")).status, 201);
  assert.deepEqual((await tela(ana)).leads.map((l) => [l.cliente, l.suspeito])[0], ["Cliente de Verdade", true]);
  // Uma fase nunca passa da anterior, mesmo que o aviso de abertura não tenha chegado.
  const outro = await criarLink(ana);
  for (const ip of ["203.0.113.1", "203.0.113.2"]) await pedir("/cotacao/visita", { metodo: "POST", ip, json: { post: outro.codigo, etapa: "parte1" } });
  const p = (await tela(ana)).posts.find((x) => x.id === outro.id);
  assert.deepEqual([p.visitas, p.comecaram, p.partes[1]], [2, 2, 2]);
});

test("vendedor desativado: só os leads sem atendimento passam, e só para o administrador", async (t) => {
  const { banco, entrar, pedir, mandar, criarLink, enviar, tela, id } = await subir(t);
  const ana = await entrar("ana"), bia = await entrar("bia"), chefe = await entrar("chefe"), post = await criarLink(ana);
  for (const n of [1, 2, 3, 4]) await enviar(post, { fone: `(34) 98888-500${n}` });
  const porFone = async (cookie, rota = "/api/posts", lista = "leads") => Object.fromEntries((await (await pedir(rota, { cookie })).json())[lista].map((l) => [l.fone.slice(-1), l]));
  const leads = await porFone(ana);
  assert.equal((await mandar(ana, `/api/posts/leads/${leads[1].id}/chamou`)).status, 204);
  assert.equal((await mandar(ana, `/api/posts/leads/${leads[2].id}/anotacao`, "PUT", { nota: "Achou caro", motivo: "Preço" })).status, 204);
  assert.equal((await mandar(ana, `/api/posts/leads/${leads[3].id}/anotacao`, "PUT", { nota: "Só eu leio", motivo: "" })).status, 204);
  const daLista = async () => (await (await pedir("/api/usuarios", { cookie: chefe })).json()).find((u) => u.login === "ana").leads;
  assert.deepEqual(await daLista(), { novos: 2, atendidos: 2 });
  assert.equal((await mandar(chefe, `/api/usuarios/${id("ana")}`, "PUT", { ativo: false })).status, 200);
  const fila = await porFone(chefe, "/api/site", "itens");
  assert.deepEqual(Object.keys(fila), ["3", "4"]);
  assert.deepEqual([fila[3].nota, fila[3].vendedor], ["", "ana"]);
  // Quem é da equipe e tem o Leads Site não vê nem mexe nesses leads.
  assert.deepEqual(Object.keys(await porFone(bia, "/api/site", "itens")), []);
  assert.deepEqual([(await mandar(bia, `/api/site/${fila[3].id}/atender`)).status, (await mandar(bia, `/api/site/${fila[3].id}/liberar`)).status, (await mandar(bia, `/api/site/${fila[3].id}`, "DELETE")).status], [404, 404, 404]);
  // Atendido pelo administrador, fica com ele mesmo que o vendedor volte. O resto volta, inclusive o que ele já tinha atendido.
  assert.equal((await mandar(chefe, `/api/site/${fila[3].id}/atender`)).status, 200);
  // Não dá para excluir o login com leads atendidos: eles não somem nem vão para a equipe.
  const recusa = await mandar(chefe, `/api/usuarios/${id("ana")}`, "DELETE");
  assert.equal(recusa.status, 409);
  assert.match((await recusa.json()).erro, /2 leads do Instagram atendidos/);
  await mandar(chefe, `/api/usuarios/${id("ana")}`, "PUT", { ativo: true });
  assert.deepEqual(Object.keys(await porFone(await entrar("ana"))), ["1", "2", "4"]);
  assert.deepEqual([Object.keys(await porFone(chefe, "/api/site", "itens")), Object.keys(await porFone(bia, "/api/site", "itens"))], [["3"], []]);
  assert.equal(banco.obterPedidoDoSite(fila[3].id).atendente, "chefe");
});

test("vendedor sem o menu Leads Instagram: os leads novos vão só para o administrador e voltam com o acesso", async (t) => {
  const { banco, avisos, entrar, pedir, mandar, criarLink, enviar, tela, id } = await subir(t);
  const ana = await entrar("ana"), bia = await entrar("bia"), chefe = await entrar("chefe"), post = await criarLink(ana);
  const acesso = (posts) => mandar(chefe, `/api/usuarios/${id("ana")}`, "PUT", { permissoes: { site: "nenhum", posts } });
  const fila = async (cookie) => (await (await pedir("/api/site", { cookie })).json()).itens.map((l) => l.fone.slice(-1)).sort();
  const sino = async (cookie) => (await (await pedir("/api/avisos", { cookie })).json());
  await enviar(null, { fone: "(34) 98888-6109" });
  for (const n of [1, 2]) await enviar(post, { fone: `(34) 98888-610${n}` });
  assert.equal((await mandar(ana, `/api/posts/leads/${(await tela(ana)).leads.find((l) => l.fone.endsWith("1")).id}/chamou`)).status, 204);
  assert.deepEqual([await fila(chefe), await fila(bia)], [["9"], ["9"]]);
  // Só visualização ainda mostra os leads a ele: nada muda de lugar.
  assert.equal((await acesso("ver")).status, 200);
  assert.deepEqual([(await tela(ana)).leads.length, await fila(chefe)], [2, ["9"]]);

  assert.equal((await acesso("nenhum")).status, 200);
  assert.equal((await pedir("/api/posts", { cookie: ana })).status, 403);
  assert.deepEqual([await fila(chefe), await fila(bia)], [["2", "9"], ["9"]]);
  // O link continua recebendo, e só o administrador é avisado. O cliente que ele já tinha atendido e pede de novo não se perde.
  const antes = (await sino(bia)).itens.length;
  assert.equal((await enviar(post, { fone: "(34) 98888-6103", nome: "Rita Souza" })).status, 201);
  assert.equal((await enviar(post, { fone: "(34) 98888-6101", nome: "Joana de Novo" })).status, 201);
  assert.equal((await enviar(post, { fone: "(34) 98888-6101", nome: "Joana de Novo Mesmo" })).status, 201);
  assert.deepEqual([await fila(chefe), await fila(bia)], [["1", "2", "3", "9"], ["9"]]);
  const doChefe = await sino(chefe), daBia = await sino(bia);
  assert.deepEqual([doChefe.siteNovos, daBia.siteNovos, daBia.itens.length], [4, 1, antes]);
  assert.ok(doChefe.itens.some((a) => a.tipo === "site" && a.texto === "Rita pediu uma cotação pelo link do Instagram de ana, que está sem acesso."));
  assert.equal(banco.leadsEsperando("2999-01-01T00:00:00.000Z").size, 0);
  // Os separados para conferir seguem a mesma regra: a equipe não apaga os do administrador.
  banco.db.prepare("UPDATE pedidos_site SET suspeito = 1 WHERE fone = '34988886103'").run();
  assert.deepEqual([(await (await mandar(bia, "/api/site/suspeitos/excluir")).json()).quantos, (await (await mandar(chefe, "/api/site/suspeitos/excluir")).json()).quantos], [0, 1]);

  assert.equal((await acesso("editar")).status, 200);
  assert.deepEqual([(await tela(ana)).leads.map((l) => l.fone.slice(-1)).sort(), await fila(chefe)], [["1", "1", "2"], ["9"]]);
});

test("vendedor excluído ou bloqueado por mensalidade: os leads vão só para o administrador", async (t) => {
  const { banco, entrar, pedir, mandar, criarLink, enviar, id } = await subir(t);
  const ana = await entrar("ana"), bia = await entrar("bia"), chefe = await entrar("chefe"), post = await criarLink(ana);
  const fila = async (cookie) => (await (await pedir("/api/site", { cookie })).json()).itens.map((l) => [l.fone.slice(-1), l.vendedor]).sort();
  await enviar(post, { fone: "(34) 98888-6201" });
  // Bloqueio automático: ninguém clicou, então o administrador recebe o aviso.
  banco.db.prepare("INSERT INTO assinaturas (usuario_id, valor, dia, inicio, ativa, criado_em) VALUES (?, 50, 5, '2026-01', 1, '2026-01-01')").run(id("ana"));
  banco.db.prepare("INSERT INTO mensalidades (id, usuario_id, competencia, vencimento, valor, criado_em) VALUES ('m1', ?, '2026-01', '2026-01-05', 50, '2026-01-01')").run(id("ana"));
  banco.gravarConfigMensalidade({ diasBloqueio: 5 });
  assert.deepEqual(banco.aplicarBloqueios("2026-12-23").bloqueados, [id("ana")]);
  assert.ok(banco.listarAvisos(id("chefe")).itens.some((a) => /O login de ana foi bloqueado por mensalidade atrasada, e 1 lead do Instagram sem atendimento passou para você em Leads Site/.test(a.texto)));
  assert.equal((await enviar(post, { fone: "(34) 98888-6202" })).status, 201);
  assert.deepEqual([await fila(chefe), await fila(bia)], [[["1", "ana"], ["2", "ana"]], []]);

  banco.db.prepare("DELETE FROM mensalidades").run();
  banco.db.prepare("DELETE FROM assinaturas").run();
  assert.equal((await mandar(chefe, `/api/usuarios/${id("ana")}`, "DELETE")).status, 204);
  // O link que ficou publicado continua chegando ao administrador, e não se mistura com o pedido feito pela página do site.
  assert.equal((await enviar(post, { fone: "(34) 98888-6203" })).status, 201);
  assert.equal((await enviar(null, { fone: "(34) 98888-6203" })).status, 201);
  assert.deepEqual([await fila(chefe), await fila(bia)], [[["1", ""], ["2", ""], ["3", ""], ["3", ""]], [["3", ""]]]);
});

test("a regra de acesso do banco é a mesma das telas", async (t) => {
  const { banco, entrar, criarLink, enviar, id } = await subir(t);
  await enviar(await criarLink(await entrar("ana")));
  for (const [perfil, json] of [["usuario", ""], ["usuario", "{}"], ["usuario", "null"], ["usuario", "[]"], ["usuario", "quebrado"], ["usuario", '{"posts":"nenhum"}'], ["usuario", '{"posts":"ver"}'], ["usuario", '{"posts":"editar"}'], ["usuario", '{"posts":"outro"}'], ["admin", '{"posts":"nenhum"}']]) {
    banco.db.prepare("UPDATE usuarios SET perfil = ?, permissoes = ? WHERE id = ?").run(perfil, json, id("ana"));
    assert.equal(banco.listarPedidosDoSite(null, { admin: true }).length, permissoesDoUsuario(perfil, json).posts === "nenhum" ? 1 : 0, `${perfil} ${json}`);
    assert.equal(banco.listarPedidosDoSite().length, 0);
  }
});

test("anotação, perda e Lixeira do lead", async (t) => {
  const { entrar, pedir, mandar, criarLink, enviar, tela, cotar } = await subir(t);
  const ana = await entrar("ana"), bia = await entrar("bia");
  await enviar(await criarLink(ana));
  const lead = async () => (await tela(ana)).leads[0], { id } = await lead();
  const anotar = (cookie, json) => mandar(cookie, `/api/posts/leads/${id}/anotacao`, "PUT", json).then((r) => r.status);
  assert.deepEqual([await anotar(bia, { nota: "x", motivo: "" }), await anotar(ana, { nota: "x".repeat(1001), motivo: "" }), await anotar(ana, { nota: ["x"], motivo: "" }), await anotar(ana, { nota: "", motivo: "Outro" })], [404, 400, 400, 400]);
  assert.equal(await anotar(ana, { nota: " Ligar à tarde ", motivo: "Não respondeu" }), 204);
  assert.deepEqual([(await lead()).nota, (await lead()).situacao, (await lead()).motivoPerda], ["Ligar à tarde", "perdido", "Não respondeu"]);
  assert.equal(await anotar(ana, { nota: "Voltou", motivo: "" }), 204);
  assert.equal((await lead()).situacao, "novo");
  // Excluído, vai para a Lixeira só dela, e volta como estava.
  assert.equal((await pedir(`/api/posts/leads/${id}`, { cookie: ana, metodo: "DELETE" })).status, 204);
  assert.equal((await tela(ana)).leads.length, 0);
  assert.deepEqual(await (await pedir("/api/lixeira", { cookie: bia })).json(), []);
  const [item] = await (await pedir("/api/lixeira", { cookie: ana })).json();
  assert.deepEqual([item.tipo, item.titulo, item.podeMexer], ["lead", "Joana Lima", true]);
  assert.equal((await mandar(bia, `/api/lixeira/${item.id}/restaurar`)).status, 404);
  assert.equal((await mandar(ana, `/api/lixeira/${item.id}/restaurar`)).status, 200);
  assert.deepEqual([(await lead()).id, (await lead()).nota], [id, "Voltou"]);
  // Vendido não vira perdido.
  cotar("ana", "34999990022", "Vendida");
  assert.equal(await anotar(ana, { nota: "", motivo: "Preço" }), 400);
});

test("link: pausar, registrar as mudanças, aviso fora do ar e em qual pergunta as pessoas param", async (t) => {
  const { banco, entrar, pedir, mandar, criarLink, enviar, tela } = await subir(t, { visitas: 3 });
  const ana = await entrar("ana"), bia = await entrar("bia"), chefe = await entrar("chefe"), post = await criarLink(ana, { formulario: "PF" });
  const pausa = (cookie, id, pausado) => mandar(cookie, `/api/posts/${id}/pausa`, "PUT", { pausado }).then((r) => r.status);
  assert.deepEqual([await pausa(bia, post.id, true), await pausa(ana, (await tela(ana)).bio.id, true), await pausa(ana, post.id, "sim"), await pausa(ana, post.id, true)], [404, 404, 400, 204]);
  const abrir = async () => { const r = await pedir(`/?p=${post.codigo}`); return [r.status, await r.text()]; };
  const [status, html] = await abrir();
  assert.equal(status, 200);
  assert.ok(html.includes("Este formulário está pausado") && !html.includes('id="pedido"'));
  assert.equal((await enviar(post)).status, 409);
  assert.equal(await pausa(ana, post.id, false), 204);
  await mandar(ana, `/api/posts/${post.id}`, "PUT", { titulo: "Outro nome", formulario: "PF" });
  await mandar(ana, `/api/posts/${post.id}`, "PUT", { titulo: "Outro nome", formulario: "PF" }); // nada mudou
  const registro = (await (await pedir("/api/registro", { cookie: chefe })).json()).filter((r) => r.acao === "Alterou").map((r) => r.detalhe).reverse();
  assert.deepEqual(registro, ["pausado", "voltou a receber pedidos", "nome"]);

  // Cada etapa soma até o limite por endereço, com a mesma resposta para link que não existe.
  const visita = async (etapa, ip, codigo = post.codigo) => (await (await pedir("/cotacao/visita", { metodo: "POST", ip, json: { post: codigo, etapa } })).json()).contou;
  const doRobo = [], doNada = [];
  for (let i = 0; i < 5; i++) { doRobo.push(await visita("abriu", "203.0.113.9")); doNada.push(await visita("abriu", "203.0.113.9", "naoexiste")); }
  assert.deepEqual([doRobo, doNada], [[true, true, true, false, false], [true, true, true, false, false]]);
  for (const etapa of ["comecou", "parte1"]) for (const ip of ["203.0.113.1", "203.0.113.2"]) await visita(etapa, ip);
  await visita("parte2", "203.0.113.1");
  await visita("abriram = 99", "203.0.113.1");
  await visita("parte4", "203.0.113.1"); // a última é o próprio envio: só conta com o pedido
  await enviar(post, { contar: ["parte2", "parte3", "parte4"] });
  const p = (await tela(ana)).posts[0];
  assert.deepEqual([p.visitas, p.comecaram, p.partes, p.leads], [3, 2, [0, 2, 2, 1, 1], 1]);

  // Página fora do ar: o cliente do link não cai no login da equipe.
  banco.gravarSiteNoAr(false);
  const [fora, aviso] = await abrir();
  assert.equal(fora, 503);
  assert.ok(aviso.includes("Voltamos em breve") && !aviso.includes("/painel"));
  assert.equal((await pedir("/")).headers.get("location"), "/painel");
});

test("pedido adulterado é recusado com aviso, sem erro interno", async (t) => {
  const { entrar, pedir, criarLink, enviar, tela } = await subir(t);
  const ana = await entrar("ana"), post = await criarLink(ana), empresa = { tipo: "CNPJ", empresa: "mei" };
  const casos = { empresa: { tipo: "CNPJ", empresa: ["mei"] }, acomodacao: { acomodacao: ["enfermaria"] }, fone: { fone: ["34999990022"] }, nome: { nome: { a: 1 } }, tipo: { tipo: ["PF"] }, nascimentos: { nascimentos: [{ a: 1 }] } };
  for (const [campo, mudar] of Object.entries(casos)) {
    const r = await enviar(post, mudar);
    assert.deepEqual([campo, r.status, (await r.json()).campo], [campo, 400, campo]);
  }
  assert.equal((await enviar(post, { ...empresa, cnpj: { a: 1 } })).status, 201);
  const quebrado = await pedir("/cotacao/visita", { metodo: "POST", corpo: "{" });
  assert.equal(quebrado.status, 400);
  assert.ok((await quebrado.json()).erro);
  assert.equal((await tela(ana)).leads.length, 1);
});

test("lead esperando: avisa uma vez, das 8h às 20h, só do que ninguém atendeu", async (t) => {
  const { banco, avisos, emails, entrar, mandar, criarLink, enviar, tela, id } = await subir(t);
  const ana = await entrar("ana"), post = await criarLink(ana);
  for (const n of [1, 2, 3]) await enviar(post, { nome: "Joana Lima", fone: `(34) 98888-600${n}` });
  const [atendido] = (await tela(ana)).leads;
  await mandar(ana, `/api/posts/leads/${atendido.id}/chamou`);
  assert.equal((await tela(ana)).leads[0].situacao, "atendimento");
  emails.length = 0;
  let agora = new Date("2027-01-05T02:00:00Z"); // 23h em Brasília
  const espera = criarAvisoDeEspera({ banco, avisos, relogio: () => agora });
  banco.db.exec("UPDATE pedidos_site SET criado_em = '2027-01-05T01:00:00.000Z'");
  espera.rodada();
  assert.equal(emails.length, 0);
  agora = new Date("2027-01-05T11:01:00Z"); // 8h01
  espera.rodada();
  espera.rodada();
  assert.deepEqual(emails.map((e) => [e.para, e.texto.split("\n")[0]]), [["ana@exemplo.test", "2 leads esperam atendimento há mais de 30 minutos em Leads Instagram."]]);
  assert.equal(banco.listarAvisos(id("ana")).itens[0].tipo, "post");
  // Chegou há pouco: ainda não avisa.
  await enviar(post, { fone: "(34) 98888-6009" });
  banco.db.exec("UPDATE pedidos_site SET criado_em = '2027-01-05T10:45:00.000Z' WHERE fone = '34988886009'");
  espera.rodada();
  assert.equal(emails.filter((e) => /espera/.test(e.assunto + e.texto)).length, 1);
});

test("prazo: o pedido parado há mais de 12 meses sai, e os números do link continuam", async (t) => {
  const { banco, entrar, pedir, criarLink, enviar, tela, cotar } = await subir(t);
  const ana = await entrar("ana"), post = await criarLink(ana);
  for (const n of [1, 2, 3]) await enviar(post, { fone: `(34) 98888-700${n}` });
  await enviar(null, { fone: "(34) 98888-7009" });
  cotar("ana", "34988887001", "Vendida");
  banco.db.exec("UPDATE pedidos_site SET criado_em = '2025-01-10T12:00:00.000Z'; UPDATE pedidos_site SET repetido_em = '2026-11-10T12:00:00.000Z' WHERE fone = '34988887003'");
  const agora = new Date("2026-12-23T12:00:00Z");
  assert.equal(banco.limparLeadsAntigos(agora), 3);
  assert.equal(banco.limparLeadsAntigos(agora), 0);
  const { leads, posts } = await tela(ana);
  assert.deepEqual([leads.map((l) => l.fone), posts[0].leads, posts[0].vendidos], [["34988887003"], 3, 1]);
  assert.equal(banco.listarPedidosDoSite(null, { admin: true }).length, 0);
  const pagina = await (await pedir("/privacidade")).text();
  for (const trecho of ["12 meses", "link de um vendedor", "aparelho", "texto da autorização"]) assert.ok(pagina.includes(trecho), trecho);
});

test("lead de quem já era cliente: só olha os contratos e a base do próprio vendedor", async (t) => {
  const { banco, entrar, criarLink, enviar, tela, id } = await subir(t);
  const contrato = (login, fone) => banco.criarContrato({ usuarioId: id(login), nome: "Maria", fone, email: "", plano: "AMIL OURO", valor: 300, ativacao: "2026-12-01" });
  contrato("ana", "3488888001"); // salvo sem o nono dígito
  contrato("bia", "34988888002");
  banco.criarBaseCliente({ usuarioId: id("ana"), cliente: "José", fone: "34988888003" });
  await new Promise((r) => setTimeout(r, 5));
  const ana = await entrar("ana"), post = await criarLink(ana);
  for (const n of [1, 2, 3]) await enviar(post, { fone: `(34) 98888-800${n}` });
  assert.deepEqual((await tela(ana)).leads.map((l) => l.jaCliente).reverse(), [["contrato"], [], ["base"]]);
  // O contrato feito depois do pedido é a venda deste lead, e não um cliente de antes.
  contrato("ana", "34988888002");
  assert.deepEqual((await tela(ana)).leads.find((l) => l.fone.endsWith("8002")).jaCliente, []);
});
