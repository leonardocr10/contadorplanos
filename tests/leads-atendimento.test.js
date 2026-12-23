// Formulário na internet lenta, dois atendendo o mesmo pedido, planilha do Leads Site, tempo de atendimento, resultado por mês e
// aviso de lead no WhatsApp do vendedor.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { criarAvisoNoWhatsApp, mensagemDeLead } from "../server/aviso-whatsapp.js";
import { criarResgate } from "../server/resgate.js";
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
    assert.match(html, /<button class="enviar" type="submit" disabled>/);
    assert.equal([...html.matchAll(/<button[^>]*type="submit"/g)].length, 1);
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

/* ---------- aviso no WhatsApp do vendedor ---------- */
const evolutionFalsa = ({ estado = "open", numero = "5534911110000", resposta = { ok: true } } = {}) => {
  const e = { enviados: [], situacao: estado, resposta, estado: async () => ({ estado: e.situacao, numero }), enviarTexto: async (instancia, para, texto) => { e.enviados.push({ instancia, para, texto }); return typeof e.resposta === "function" ? e.resposta() : e.resposta; } };
  return e;
};
const comZap = async (t, opcoes) => {
  const zap = evolutionFalsa(opcoes), s = await subir(t, {}, (banco) => ({ resgate: criarResgate({ banco, env: {}, evolution: zap }) }));
  s.banco.atualizarDadosDoUsuario(s.id("ana"), { fone: "(34) 98888-0001" });
  s.banco.atualizarDadosDoUsuario(s.id("chefe"), { fone: "(34) 91111-0000" });
  // Meio-dia de hoje em Brasília, ou o próximo: os leads dos testes chegam agora.
  const relogio = { agora: new Date(`${new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)}T15:00:00.000Z`) };
  const aviso = criarAvisoNoWhatsApp({ banco: s.banco, evolution: zap, relogio: () => relogio.agora, pausa: 0 });
  const passar = (min) => { relogio.agora = new Date(relogio.agora.getTime() + min * 60_000); };
  // O lead chega na hora do relógio do teste.
  const chegar = async (post, mudar) => {
    const antes = new Set(s.banco.db.prepare("SELECT id FROM pedidos_site").all().map((l) => l.id)), r = await s.enviar(post, mudar);
    assert.equal(r.status, 201);
    const novo = s.banco.db.prepare("SELECT id FROM pedidos_site").all().find((l) => !antes.has(l.id));
    if (novo) s.banco.db.prepare("UPDATE pedidos_site SET criado_em = ? WHERE id = ?").run(relogio.agora.toISOString(), novo.id);
    return novo?.id;
  };
  return { ...s, zap, relogio, aviso, passar, chegar };
};

test("aviso no WhatsApp: só o administrador liga, com o WhatsApp dele conectado", async (t) => {
  const { zap, banco, id, entrar, pedir, mandar } = await comZap(t, { estado: "close" });
  const ana = await entrar("ana"), chefe = await entrar("chefe"), rota = "/api/posts/aviso-whatsapp";
  assert.deepEqual([(await pedir(rota, { cookie: ana })).status, (await mandar(ana, rota, "PUT", { ligado: true })).status], [403, 403]);
  assert.equal((await mandar(chefe, rota, "PUT", { ligado: "sim" })).status, 400);
  const semConexao = await mandar(chefe, rota, "PUT", { ligado: true });
  assert.deepEqual([semConexao.status, (await semConexao.json()).erro], [400, "Conecte o seu WhatsApp na tela Resgate antes de ligar o aviso."]);
  assert.equal((await json(pedir("/api/avisos", { cookie: ana }))).noWhatsApp, null);
  assert.equal((await mandar(ana, "/api/avisos/whatsapp", "PUT", { recebe: false })).status, 400);
  zap.situacao = "open";
  const ligado = await json(mandar(chefe, rota, "PUT", { ligado: true }));
  assert.deepEqual(ligado, { configurado: true, ligado: true, remetente: "chefe", recebem: ["ana"], fora: [{ nome: "bia", motivo: "sem-telefone" }] });
  assert.equal(banco.lerAvisoNoWhatsApp("posts").de, id("chefe"));
  // Cada vendedor desliga o seu; quem envia não tem o que escolher.
  assert.deepEqual([(await json(pedir("/api/avisos", { cookie: ana }))).noWhatsApp, (await json(pedir("/api/avisos", { cookie: chefe }))).noWhatsApp], [{ recebe: true, motivo: "" }, null]);
  assert.equal((await mandar(ana, "/api/avisos/whatsapp", "PUT", { recebe: false })).status, 204);
  assert.deepEqual((await json(pedir(rota, { cookie: chefe }))).fora.map((u) => u.motivo), ["desligou", "sem-telefone"]);
  assert.equal((await json(mandar(chefe, rota, "PUT", { ligado: false }))).ligado, false);
  const registro = (await json(pedir("/api/registro", { cookie: chefe }))).filter((r) => r.item === "Aviso de lead no WhatsApp dos vendedores");
  assert.deepEqual(registro.map((r) => r.detalhe), ["desligado", "ligado"]);
});

test("aviso no WhatsApp: sai uma vez por lead, com o primeiro nome, e junta os que chegam juntos", async (t) => {
  const { zap, banco, id, aviso, passar, chegar, entrar, criarLink, mandar, relogio } = await comZap(t);
  const ana = await entrar("ana"), bia = await entrar("bia"), post = await criarLink(ana), daBia = await criarLink(bia), ligar = (ligado = true) => banco.gravarAvisoNoWhatsApp("posts", { ligado, de: id("chefe"), desde: relogio.agora.toISOString() });
  await chegar(post, { fone: "(34) 98888-8301" });
  // Desligado, nada sai; e o lead de antes de ligar não avisa.
  await aviso.rodada();
  passar(1);
  ligar();
  await aviso.rodada();
  assert.deepEqual(zap.enviados, []);
  await chegar(post, { fone: "(34) 98888-8302", nome: "Maria Aparecida Prado" });
  await chegar(null, { fone: "(34) 98888-8303" }); // da equipe: não é de vendedor
  await chegar(daBia, { fone: "(34) 98888-8304" }); // vendedora sem telefone no cadastro
  assert.equal((await aviso.rodada()).enviados, 1);
  await aviso.rodada();
  assert.equal(zap.enviados.length, 1);
  assert.deepEqual([zap.enviados[0].para, zap.enviados[0].instancia], ["5534988880001", `cotador-${id("chefe")}`]);
  assert.match(zap.enviados[0].texto, /\*Maria\*/);
  assert.doesNotMatch(zap.enviados[0].texto, /Aparecida|Prado|8302|http/);
  // Logo depois, os próximos esperam 5 minutos e vão juntos. O já atendido e o separado para conferir não entram.
  await chegar(post, { fone: "(34) 98888-8305", nome: "Rita Lima" });
  await chegar(post, { fone: "(34) 98888-8306", nome: "Beto Dias" });
  const atendido = await chegar(post, { fone: "(34) 98888-8307", nome: "Igor Pires" }), separado = await chegar(post, { fone: "(34) 98888-8308", nome: "Nara Cruz" });
  await mandar(ana, `/api/posts/leads/${atendido}/chamou`);
  banco.db.prepare("UPDATE pedidos_site SET suspeito = 1 WHERE id = ?").run(separado);
  await aviso.rodada();
  assert.equal(zap.enviados.length, 1);
  passar(5);
  await aviso.rodada();
  assert.match(zap.enviados[1].texto, /chegaram 2 leads .*\*Rita\* e \*Beto\*/);
  // Conferido pelo vendedor: ele já sabe que chegou.
  await mandar(ana, `/api/posts/leads/${separado}/liberar`);
  passar(6);
  await aviso.rodada();
  // Ao cadastrar o telefone, a vendedora só recebe os próximos.
  banco.atualizarDadosDoUsuario(id("bia"), { fone: "(34) 98888-0002" });
  await aviso.rodada();
  assert.equal(zap.enviados.length, 2);
  await chegar(daBia, { fone: "(34) 98888-8309" });
  await aviso.rodada();
  assert.equal(zap.enviados.at(-1).para, "5534988880002");
  ligar(false);
  await chegar(daBia, { fone: "(34) 98888-8310" });
  passar(6);
  await aviso.rodada();
  assert.equal(zap.enviados.length, 3);
});

test("aviso no WhatsApp: à noite espera as 8h, e falha não perde nem repete o aviso", async (t) => {
  const { zap, banco, id, aviso, passar, chegar, entrar, criarLink, relogio } = await comZap(t);
  const ana = await entrar("ana"), post = await criarLink(ana), chefe = await entrar("chefe"), doChefe = await criarLink(chefe);
  relogio.agora = new Date(relogio.agora.getTime() + 11 * 3600_000); // 23h
  banco.gravarAvisoNoWhatsApp("posts", { ligado: true, de: id("chefe"), desde: relogio.agora.toISOString() });
  await chegar(post, { fone: "(34) 98888-8401" });
  await aviso.rodada();
  passar(8 * 60 + 59);
  await aviso.rodada();
  assert.equal(zap.enviados.length, 0);
  passar(1);
  // WhatsApp do administrador desconectado: nada se perde.
  zap.situacao = "close";
  await aviso.rodada();
  assert.equal(zap.enviados.length, 0);
  zap.situacao = "open";
  // Com certeza não saiu: tenta de novo depois de 15 minutos.
  zap.resposta = { ok: false, erro: "fora do ar" };
  await aviso.rodada();
  passar(14);
  await aviso.rodada();
  assert.equal(zap.enviados.length, 1);
  zap.resposta = { ok: true };
  passar(1);
  await aviso.rodada();
  assert.equal(zap.enviados.length, 2);
  // Na dúvida, não repete.
  zap.resposta = { ok: false, incerto: true };
  await chegar(post, { fone: "(34) 98888-8402" });
  passar(6);
  await aviso.rodada();
  passar(60);
  await aviso.rodada();
  assert.equal(zap.enviados.length, 3);
  // Número sem WhatsApp: para de tentar, até o telefone do cadastro mudar.
  zap.resposta = { ok: false, semWhatsApp: true };
  await chegar(post, { fone: "(34) 98888-8403" });
  await aviso.rodada();
  await chegar(post, { fone: "(34) 98888-8404" });
  passar(6);
  await aviso.rodada();
  assert.equal(zap.enviados.length, 4);
  assert.equal(banco.semAvisoNoWhatsApp(id("ana"), "34988880001"), "sem-whatsapp");
  banco.atualizarDadosDoUsuario(id("ana"), { fone: "(34) 98888-0009" });
  zap.resposta = { ok: true };
  await chegar(post, { fone: "(34) 98888-8405" });
  await aviso.rodada();
  assert.equal(zap.enviados.at(-1).para, "5534988880009");
  // Do próprio número não toca no celular: o administrador que envia não recebe.
  await chegar(doChefe, { fone: "(34) 98888-8406" });
  await aviso.rodada();
  assert.equal(zap.enviados.length, 5);
  // Quem ligou deixou de ser administrador: nada mais sai do WhatsApp dele.
  banco.db.prepare("UPDATE usuarios SET perfil = 'usuario' WHERE id = ?").run(id("chefe"));
  await chegar(post, { fone: "(34) 98888-8407" });
  passar(6);
  await aviso.rodada();
  banco.db.prepare("UPDATE usuarios SET perfil = 'admin', ativo = 0 WHERE id = ?").run(id("chefe"));
  await aviso.rodada();
  assert.equal(zap.enviados.length, 5);
  banco.db.prepare("UPDATE usuarios SET ativo = 1 WHERE id = ?").run(id("chefe"));
  await aviso.rodada();
  assert.equal(zap.enviados.length, 6);
});

test("aviso no WhatsApp: o texto nunca leva sobrenome, telefone nem link", () => {
  assert.match(mensagemDeLead(["golpe.com/x Silva"]), /\*golpe\* pediu/);
  assert.match(mensagemDeLead(["123"]), /\*O cliente\* pediu/);
  assert.match(mensagemDeLead(["Ana Lima", "Bia Reis", "Caio Luz", "Davi Sá", "Eva Paz", "Fred Só", "Gil Rey"]), /chegaram 7 leads .*\*Ana\*, \*Bia\*, \*Caio\*, \*Davi\*, \*Eva\* e mais 2\./);
});

test("aviso no WhatsApp em Leads Site: chave própria, avisa quem atende a tela, até alguém atender", async (t) => {
  const { zap, banco, id, aviso, passar, chegar, entrar, criarLink, pedir, mandar, relogio } = await comZap(t);
  const ana = await entrar("ana"), bia = await entrar("bia"), chefe = await entrar("chefe"), rota = "/api/site/aviso-whatsapp", post = await criarLink(ana);
  banco.atualizarDadosDoUsuario(id("bia"), { fone: "(34) 98888-0002" });
  const para = () => zap.enviados.splice(0).map((e) => e.para.slice(-4)).sort();
  assert.deepEqual([(await pedir(rota, { cookie: ana })).status, (await mandar(ana, rota, "PUT", { ligado: true })).status], [403, 403]);
  // Desligado, mostra quem receberia; quem está vendo é quem envia, e não entra na conta.
  assert.deepEqual(await json(pedir(rota, { cookie: chefe })), { configurado: true, ligado: false, remetente: "", recebem: ["ana", "bia"], fora: [] });
  assert.equal((await json(mandar(chefe, rota, "PUT", { ligado: true }))).remetente, "chefe");
  // Ligar no site não liga em Leads Instagram.
  assert.equal((await json(pedir("/api/posts/aviso-whatsapp", { cookie: chefe }))).ligado, false);
  assert.deepEqual((await json(pedir("/api/registro", { cookie: chefe }))).filter((r) => r.item === "Aviso no WhatsApp dos pedidos de Leads Site").map((r) => r.detalhe), ["ligado"]);
  banco.gravarAvisoNoWhatsApp("site", { ligado: true, de: id("chefe"), desde: relogio.agora.toISOString() });
  await chegar(post, { fone: "(34) 98888-8501" });
  await aviso.rodada();
  assert.deepEqual(para(), []);
  const primeiroPedido = await chegar(null, { fone: "(34) 98888-8502", nome: "Rita Lima" });
  await aviso.rodada();
  assert.match(zap.enviados[0].texto, /pedido em Leads Site\. \*Rita\* pediu/);
  assert.doesNotMatch(zap.enviados[0].texto, /Lima|8502|http/);
  assert.deepEqual(para(), ["0001", "0002"]);
  passar(6);
  await aviso.rodada();
  assert.deepEqual(para(), []);
  // Só quem pode editar a tela, e quem desligou no sino fica de fora.
  await mandar(ana, "/api/avisos/whatsapp", "PUT", { recebe: false });
  await chegar(null, { fone: "(34) 98888-8503" });
  await aviso.rodada();
  assert.deepEqual(para(), ["0002"]);
  await mandar(ana, "/api/avisos/whatsapp", "PUT", { recebe: true });
  banco.alterarAcessoDoUsuario(id("bia"), { perfil: "usuario", ativo: true, permissoes: { site: "ver", posts: "nenhum" } });
  assert.equal((await json(pedir("/api/avisos", { cookie: bia }))).noWhatsApp, null);
  passar(6);
  await chegar(null, { fone: "(34) 98888-8504" });
  await aviso.rodada();
  assert.deepEqual(para(), ["0001"]);
  banco.alterarAcessoDoUsuario(id("bia"), { perfil: "usuario", ativo: true, permissoes: { site: "editar", posts: "editar" } });
  // Alguém atendeu entre uma mensagem e outra: os próximos não recebem.
  passar(6);
  await chegar(null, { fone: "(34) 98888-8505" }).then((novo) => {
    zap.resposta = () => { banco.atenderPedidoDoSite(novo, id("ana"), false, { daFila: true }); return { ok: true }; };
  });
  for (const l of banco.db.prepare("SELECT id FROM pedidos_site WHERE dono = '' AND fone NOT LIKE '%8505'").all()) banco.atenderPedidoDoSite(l.id, id("ana"), false, { daFila: true });
  await aviso.rodada();
  assert.equal(para().length, 1);
  // Falhou só para uma pessoa: só ela recebe de novo.
  let vez = 0;
  zap.resposta = () => (++vez === 1 ? { ok: false, erro: "fora do ar" } : { ok: true });
  passar(6);
  await chegar(null, { fone: "(34) 98888-8506" });
  await aviso.rodada();
  const [falhou, deuCerto] = zap.enviados.splice(0).map((e) => e.para);
  assert.notEqual(falhou, deuCerto);
  passar(15);
  await aviso.rodada();
  assert.deepEqual(zap.enviados.splice(0).map((e) => e.para), [falhou]);
  // O lead do vendedor sem acesso cai em Leads Site só para os administradores: a equipe não fica sabendo.
  banco.alterarAcessoDoUsuario(id("ana"), { perfil: "usuario", ativo: false, permissoes: {} });
  passar(6);
  await chegar(post, { fone: "(34) 98888-8507" });
  await aviso.rodada();
  assert.deepEqual(para(), []);
  banco.alterarAcessoDoUsuario(id("bia"), { perfil: "admin", ativo: true, permissoes: {} });
  await aviso.rodada();
  assert.deepEqual(para(), ["0002"]);
  assert.ok(primeiroPedido);
});

test("aviso no WhatsApp em Leads Site: o separado que alguém conferiu não avisa, e o pedido volta da Lixeira sem avisar de novo", async (t) => {
  const { zap, banco, id, aviso, passar, chegar, entrar, mandar, pedir, relogio } = await comZap(t);
  const ana = await entrar("ana");
  banco.gravarAvisoNoWhatsApp("site", { ligado: true, de: id("chefe"), desde: relogio.agora.toISOString() });
  const separado = await chegar(null, { fone: "(34) 98888-8601" });
  banco.db.prepare("UPDATE pedidos_site SET suspeito = 1 WHERE id = ?").run(separado);
  await aviso.rodada();
  await mandar(ana, `/api/site/${separado}/liberar`);
  await aviso.rodada();
  assert.equal(zap.enviados.length, 0);
  const pedido = await chegar(null, { fone: "(34) 98888-8602" });
  await aviso.rodada();
  assert.equal(zap.enviados.length, 1);
  await mandar(ana, `/api/site/${pedido}`, "DELETE");
  const naLixeira = (await json(pedir("/api/lixeira", { cookie: ana }))), item = (naLixeira.itens ?? naLixeira)[0];
  assert.ok((await mandar(ana, `/api/lixeira/${item.id}/restaurar`)).ok);
  passar(6);
  await aviso.rodada();
  assert.equal(zap.enviados.length, 1);
});
