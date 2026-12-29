// Leads: telefone com e sem o 9, correção dos dados, repasse, situação, avisos, Lixeira da equipe, LGPD, resultado por mês e cidades.
import test from "node:test";
import assert from "node:assert/strict";
import { criarAvisoDeEspera } from "../server/leads-esperando.js";
import { cidadesDoSite } from "../server/site.js";
import { normFone } from "../public/js/calculo.js";
import { mascaraFone } from "../public/js/fone.js";
import { mesmosDados, pedeAtencao } from "../public/js/lead-regras.js";
import { completarData, mascaraDeData } from "../public/js/nascimento.js";
import { acharCidade, codigoDoLink } from "../public/js/pedido.js";
import { subir } from "./apoio-leads.js";

const json = async (r) => (await r).json();

test("link, telefone e data digitados de outro jeito", () => {
  for (const colado of ["ana-lima", "ANA-LIMA", "ana-lima.", "ana-lima/", " ana-lima)", "ana-lima-", "ana-lima veja"]) assert.equal(codigoDoLink(colado), "ana-lima", colado);
  for (const nada of ["", "...", null, undefined, 5, ["ana"]]) assert.equal(codigoDoLink(nada), "", String(nada));
  for (const fone of ["034 98877-1234", "+55 34 98877-1234", "+55 034 98877 1234", "0055 34 98877-1234"]) assert.equal(normFone(fone), "34988771234", fone);
  // O que foi gravado errado antes desta regra continua igual, para o cadastro ainda poder ser corrigido.
  assert.deepEqual([normFone("00999990000"), normFone("00000000000")], ["00999990000", "00000000000"]);
  assert.deepEqual([normFone("0800 123 4567"), mascaraFone("034988771234"), mascaraFone("0"), mascaraFone("")], ["08001234567", "(34) 98877-1234", "(0", ""]);
  const hoje = "2026-12-23";
  for (const [digitada, certa] of [["03/05/90", "03/05/1990"], ["3/5/1990", "03/05/1990"], ["03-05-1990", "03/05/1990"], ["3.5.05", "03/05/2005"], ["01/02/26", "01/02/2026"], ["01/02/27", "01/02/1927"], ["03/05/19", "03/05/19"], ["03/05/20", "03/05/20"], ["1990-05-03", "1990-05-03"], ["x", "x"]]) assert.equal(completarData(digitada, hoje), certa, digitada);
  for (const [digitando, fica] of [["3", "3"], ["3/", "03"], ["03/", "03"], ["03/5/", "03/05"], ["3/5/1990", "03/05/1990"], ["03051990", "03/05/1990"], ["03/05/1990123", "03/05/1990"], ["", ""]]) assert.equal(mascaraDeData(digitando), fica, digitando);
});

test("cidade: entende o estado escrito de qualquer jeito e sugere só o nome", async (t) => {
  const { banco, pedir } = await subir(t), cidades = cidadesDoSite(banco.listarPlanos()), achar = (x) => { const c = acharCidade(x, cidades); return c ? `${c.cidade} ${c.uf}` : ""; };
  for (const x of ["Uberlândia", "uberlandia mg", "Uberlândia/MG", "UBERLANDIA - MG", "Uberlândia, Minas Gerais", "Uberlândia (MG).", " uberlândia  mg "]) assert.equal(achar(x), "Uberlândia MG", x);
  for (const x of ["", "MG", "Minas Gerais", "Cidade Que Não Existe - MG", "Uberlândia - SP"]) assert.equal(achar(x), "", x);
  const r = await pedir("/cotacao/cidades"), lista = await r.json();
  assert.equal(r.status, 200);
  assert.ok(lista.includes("Uberlândia - MG") && lista.length === cidades.length && lista.every((c) => typeof c === "string"));
});

test("telefone: com e sem o 9 é o mesmo cliente, e a cotação e a venda encontram o lead", async (t) => {
  const { entrar, criarLink, enviar, tela, cotar } = await subir(t);
  const ana = await entrar("ana"), post = await criarLink(ana);
  await enviar(post, { fone: "(34) 8877-1234" });
  await enviar(post, { fone: "(34) 98877-1234", nome: "Joana Souza" });
  let { leads } = await tela(ana);
  // O número completo passa a valer; os outros dados só mudam quando quem atende escolher.
  assert.deepEqual(leads.map((l) => [l.fone, l.cliente, l.repeticoes, l.rever]), [["34988771234", "Joana Lima", 1, true]]);
  await enviar(post, { fone: "(34) 8866-1234" });
  cotar("ana", "34988661234", "Vendida");
  ({ leads } = await tela(ana));
  assert.equal(leads.find((l) => l.fone === "3488661234").situacao, "vendido");
  // Telefone fixo de verdade continua como está.
  await enviar(post, { fone: "(34) 3232-1234" });
  assert.ok((await tela(ana)).leads.some((l) => l.fone === "3432321234"));
});

test("o mesmo pedido em maiúsculas não vira pedido repetido, e link colado com sujeira continua do vendedor", async (t) => {
  const { entrar, pedir, criarLink, enviar, tela } = await subir(t);
  const ana = await entrar("ana"), post = await criarLink(ana, { formulario: "PF" });
  await enviar(post);
  await enviar({ codigo: `${post.codigo.toUpperCase()}.` }, { nome: " JOANA  LIMA ", cidade: "Uberlândia/MG" });
  const { leads } = await tela(ana);
  assert.deepEqual(leads.map((l) => [l.cliente, l.repeticoes, l.rever]), [["Joana Lima", 0, false]]);
  assert.ok(mesmosDados({ cliente: "JOSÉ" }, { cliente: "jose " }) && !mesmosDados({ cliente: "José" }, { cliente: "João" }));
  for (const colado of [`?p=${post.codigo}.`, `?P=${post.codigo}`, `?p=${post.codigo}&p=${post.codigo}`]) assert.ok((await (await pedir("/" + colado)).text()).includes('name="tipo" value="PF" checked hidden'), colado);
});

test("corrigir os dados do lead: confere igual ao formulário, acha a cotação e junta os pedidos do mesmo WhatsApp", async (t) => {
  const { entrar, pedir, mandar, criarLink, enviar, tela, cotar } = await subir(t);
  const ana = await entrar("ana"), bia = await entrar("bia"), chefe = await entrar("chefe"), post = await criarLink(ana);
  await enviar(post, { fone: "(34) 98888-7101" });
  const { id } = (await tela(ana)).leads[0], corrigir = (cookie, dados) => mandar(cookie, `/api/posts/leads/${id}/dados`, "PUT", dados);
  assert.equal((await corrigir(bia, { nome: "Outra" })).status, 404);
  for (const ruim of [{ fone: "123" }, { fone: "(34) 99999-9999" }, { nome: "" }, { cidade: "www.golpe" }, [1]]) assert.equal((await corrigir(ana, ruim)).status, 400, JSON.stringify(ruim));
  cotar("ana", "34988887102", "Vendida");
  assert.equal((await tela(ana)).leads[0].situacao, "novo");
  const { juntou, pedido } = await json(corrigir(ana, { fone: "(34) 98888-7102", cidade: "araguari mg" }));
  assert.deepEqual([juntou, pedido.fone, pedido.municipio, pedido.uf, pedido.cliente, pedido.situacao], [false, "34988887102", "Araguari", "MG", "Joana Lima", "vendido"]);
  // Vendido: o telefone é o elo com a venda, e não muda mais. O nome, sim.
  assert.deepEqual([(await corrigir(ana, { fone: "(34) 98888-7109" })).status, (await corrigir(ana, { nome: "Joana de Lima" })).status], [400, 200]);
  const registro = (await json(pedir("/api/registro", { cookie: chefe }))).filter((r) => r.acao === "Alterou").map((r) => [r.item, r.detalhe]);
  assert.ok(registro.some(([item, detalhe]) => item === "Lead de post: Joana L. (final 7101)" && detalhe === "WhatsApp, cidade"));

  // O cliente errou o telefone, pediu de novo com o certo, e quem atende corrige o primeiro.
  await enviar(post, { fone: "(34) 98888-7103" });
  await enviar(post, { fone: "(34) 98888-7104", nome: "Joana Certa" });
  const errado = (await tela(ana)).leads.find((l) => l.fone.endsWith("7103"));
  assert.equal((await json(mandar(ana, `/api/posts/leads/${errado.id}/dados`, "PUT", { fone: "34988887104" }))).juntou, true);
  const juntos = (await tela(ana)).leads.filter((l) => /710[34]$/.test(l.fone));
  assert.deepEqual(juntos.map((l) => [l.id, l.fone, l.repeticoes, l.anteriores.map((a) => a.cliente)]), [[errado.id, "34988887104", 1, ["Joana Certa"]]]);
});

test("situação: cotar tira de Novo e de Perdido, e gerar de novo não muda desde quando", async (t) => {
  const { banco, entrar, mandar, criarLink, enviar, tela, cotar } = await subir(t);
  const ana = await entrar("ana"), post = await criarLink(ana), lead = async () => (await tela(ana)).leads[0];
  await enviar(post);
  // Direto pela Nova Cotação, sem abrir o lead. A cotação de outro vendedor não muda nada.
  cotar("bia", "34999990022");
  assert.equal((await lead()).situacao, "novo");
  cotar("ana", "3499990022");
  const atendido = await lead();
  assert.deepEqual([atendido.situacao, atendido.atendente], ["cotado", "ana"]);
  await new Promise((r) => setTimeout(r, 5));
  await mandar(ana, `/api/posts/leads/${atendido.id}/atender`);
  assert.equal((await lead()).atendidoEm, atendido.atendidoEm);
  await mandar(ana, `/api/posts/leads/${atendido.id}/anotacao`, "PUT", { nota: "Sumiu", motivo: "Não respondeu" });
  assert.equal((await lead()).situacao, "perdido");
  banco.db.exec("UPDATE cotacoes SET criado_em = '2020-01-01T00:00:00.000Z'");
  cotar("ana", "34999990022");
  assert.deepEqual([(await lead()).situacao, (await lead()).motivoPerda, (await lead()).nota], ["cotado", "", "Sumiu"]);

  // Perdido, e o cliente volta com outro pedido: a venda é do novo. Desmarcando o antigo, os dois viram um.
  await mandar(ana, `/api/posts/leads/${atendido.id}/anotacao`, "PUT", { nota: "Sumiu", motivo: "Não respondeu" });
  banco.db.exec("DELETE FROM cotacoes");
  await new Promise((r) => setTimeout(r, 5));
  await enviar(post, { nome: "Joana Voltou" });
  await new Promise((r) => setTimeout(r, 5));
  cotar("ana", "34999990022", "Vendida");
  assert.deepEqual((await tela(ana)).leads.map((l) => [l.cliente, l.situacao]), [["Joana Voltou", "vendido"], ["Joana Lima", "perdido"]]);
  banco.db.exec("DELETE FROM cotacoes");
  assert.equal((await json(mandar(ana, `/api/posts/leads/${atendido.id}/anotacao`, "PUT", { nota: "Sumiu", motivo: "" }))).juntou, true);
  assert.deepEqual((await tela(ana)).leads.map((l) => [l.cliente, l.anteriores.map((a) => a.cliente)]), [["Joana Lima", ["Joana Voltou"]]]);
});

test("repasse: quem pede de novo pelo link de antes continua com quem recebeu, e a venda conta para o link", async (t) => {
  const { banco, entrar, pedir, mandar, criarLink, enviar, tela, cotar, id } = await subir(t);
  const ana = await entrar("ana"), bia = await entrar("bia"), chefe = await entrar("chefe"), post = await criarLink(ana);
  await enviar(post);
  await enviar(post, { fone: "(34) 98888-7201" });
  await mandar(chefe, `/api/usuarios/${id("ana")}`, "PUT", { ativo: false });
  assert.equal((await json(mandar(chefe, `/api/usuarios/${id("ana")}/repassar-leads`, "POST", { para: id("bia") }))).quantos, 2);
  const daFila = async () => (await json(pedir("/api/site", { cookie: chefe }))).itens.length, daBia = async () => (await tela(bia)).leads.map((l) => [l.fone.slice(-4), l.tipo, l.repeticoes]).sort();
  await enviar(post, { nome: "Joana de Novo", fone: "(34) 9999-0022" });
  await enviar(post, { tipo: "CNPJ", empresa: "mei" });
  assert.deepEqual([await daBia(), await daFila()], [[["0022", "CNPJ", 0], ["0022", "PF", 1], ["7201", "PF", 0]], 0]);
  // Cliente novo pelo mesmo link é do administrador. Com o vendedor de volta, o repassado continua com quem recebeu.
  await enviar(post, { fone: "(34) 98888-7202" });
  assert.equal(await daFila(), 1);
  await mandar(chefe, `/api/usuarios/${id("ana")}`, "PUT", { ativo: true });
  await enviar(post, { nome: "Joana Outra Vez" });
  assert.deepEqual((await tela(await entrar("ana"))).leads.map((l) => l.fone.slice(-4)), ["7202"]);

  // A venda de quem recebeu conta no resultado do link, só para o administrador, e continua depois que o lead sai do sistema.
  cotar("bia", "34988887201", "Vendida");
  const resumo = async (mes = "") => (await json(pedir(`/api/posts/resumo${mes && `?mes=${mes}`}`, { cookie: chefe }))).vendedores.find((v) => v.nome === "ana");
  assert.deepEqual([(await resumo()).leads, (await resumo()).vendidos], [4, 1]);
  assert.equal((await tela(await entrar("ana"))).posts[0].vendidos, 0);
  const vendido = (await tela(bia)).leads.find((l) => l.fone.endsWith("7201"));
  await mandar(bia, `/api/posts/leads/${vendido.id}`, "DELETE");
  assert.deepEqual([(await resumo()).leads, (await resumo()).vendidos, (await tela(await entrar("ana"))).posts[0].vendidos], [4, 1, 0]);
  const [naLixeira] = await json(pedir("/api/lixeira", { cookie: bia }));
  assert.equal((await mandar(bia, `/api/lixeira/${naLixeira.id}/restaurar`)).status, 200);
  assert.deepEqual([(await resumo()).leads, (await resumo()).vendidos], [4, 1]);

  // Por mês: só o que chegou nele, no horário de Brasília. O tempo até atender é a média de quem já respondeu, só das 8h às 20h:
  // o lead das 23h atendido às 8h30 esperou meia hora.
  banco.db.prepare("UPDATE pedidos_site SET criado_em = '2026-11-01T02:00:00.000Z', espera_desde = NULL, respondido_em = '2026-11-01T11:30:00.000Z' WHERE id = ?").run(vendido.id);
  assert.deepEqual([(await resumo("2026-10")).leads, (await resumo("2026-10")).vendidos, (await resumo("2026-10")).visitas], [1, 1, 0]);
  const daQuemAtendeu = (await json(pedir("/api/posts/resumo?mes=2026-10", { cookie: chefe }))).vendedores.find((v) => v.nome === "bia");
  assert.deepEqual([daQuemAtendeu?.respondidos, daQuemAtendeu?.segundos], (await tela(bia)).bio ? [1, 1800] : [undefined, undefined]);
  const { meses, visitasDesde } = await json(pedir("/api/posts/resumo", { cookie: chefe }));
  assert.ok(meses.includes("2026-10") && Date.parse(visitasDesde) > 0);
  for (const ruim of ["2026-13", "x", "2026-1"]) assert.equal((await pedir(`/api/posts/resumo?mes=${ruim}`, { cookie: chefe })).status, 400, ruim);
});

test("avisos: o número do menu e o lembrete contam quem pediu de novo; o administrador sabe dos parados há um dia", async (t) => {
  const { banco, avisos, emails, entrar, pedir, mandar, criarLink, enviar, tela, id } = await subir(t);
  const ana = await entrar("ana"), bia = await entrar("bia"), post = await criarLink(ana);
  const selos = async (cookie) => { const r = await json(pedir("/api/avisos", { cookie })); return [r.postsNovos, r.siteNovos]; };
  await enviar(post, { fone: "(34) 98888-7301" });
  await enviar(null, { fone: "(34) 98888-7302" });
  assert.deepEqual([await selos(ana), await selos(bia)], [[1, 1], [0, 1]]);
  const lead = async () => (await tela(ana)).leads[0], chamar = async () => mandar(ana, `/api/posts/leads/${(await lead()).id}/chamou`);
  await chamar();
  assert.deepEqual(await selos(ana), [0, 1]);
  await enviar(post, { fone: "(34) 98888-7301", preferencia: "Santa Genoveva" });
  assert.deepEqual([await selos(ana), pedeAtencao(await lead())], [[1, 1], true]);
  // Com dados novos, chamar não basta: o destaque só sai ao abrir. O lembrete também vale para quem pediu de novo.
  await chamar();
  assert.equal((await lead()).rever, true);
  banco.db.exec("UPDATE pedidos_site SET repetido_em = '2026-12-22T14:00:00.000Z', criado_em = '2026-12-22T13:00:00.000Z', espera_avisada = CASE WHEN dono = '' THEN '2026-12-22T13:40:00.000Z' END");
  let agora;
  const espera = criarAvisoDeEspera({ banco, avisos, relogio: () => agora }), passar = (hora) => { agora = new Date(hora); espera.rodada(); };
  const daAna = () => banco.listarAvisos(id("ana")).itens.filter((a) => /espera(m)? atendimento há mais de 30/.test(a.texto)).length;
  passar("2026-12-22T15:00:00.000Z");
  assert.equal(daAna(), 1);
  passar("2026-12-22T15:10:00.000Z");
  assert.equal(daAna(), 1);
  await mandar(ana, `/api/posts/leads/${(await lead()).id}/visto`);
  assert.deepEqual(await selos(ana), [0, 1]);

  // Parado há mais de 24 horas: o administrador recebe só as quantidades, uma vez.
  for (const n of [3, 4]) await enviar(post, { fone: `(34) 98888-730${n}`, nome: "Cliente Sigiloso" });
  await enviar(await criarLink(bia), { fone: "(34) 98888-7305" });
  banco.db.exec("UPDATE pedidos_site SET criado_em = '2026-12-21T13:00:00.000Z' WHERE fone >= '34988887303'");
  const doChefe = () => banco.listarAvisos(id("chefe")).itens.filter((a) => a.alvo === "resumo");
  passar("2026-12-22T15:20:00.000Z");
  passar("2026-12-23T16:00:00.000Z");
  assert.deepEqual(doChefe().map((a) => a.texto), ["3 leads do Instagram esperam atendimento há mais de 24 horas: ana (2) e bia (1)."]);
  assert.ok(emails.some((e) => e.para === "chefe@exemplo.test" && e.assunto === "Leads parados") && !emails.some((e) => e.assunto === "Leads parados" && /Sigiloso|7303/.test(e.texto)));
});

test("Leads Site: anotar, perder e a Lixeira da equipe; os do Instagram, só do administrador", async (t) => {
  const { banco, entrar, pedir, mandar, criarLink, enviar, id } = await subir(t);
  const ana = await entrar("ana"), bia = await entrar("bia"), chefe = await entrar("chefe"), post = await criarLink(ana);
  await enviar(null, { fone: "(34) 98888-7401" });
  await enviar(post, { fone: "(34) 98888-7402" });
  await mandar(ana, `/api/posts/leads/${(await json(pedir("/api/posts", { cookie: ana }))).leads[0].id}/anotacao`, "PUT", { nota: "Só da Ana", motivo: "" });
  await mandar(chefe, `/api/usuarios/${id("ana")}`, "PUT", { ativo: false });
  const fila = async (cookie) => (await json(pedir("/api/site", { cookie }))).itens, doSite = (await fila(bia))[0], daAna = (await fila(chefe)).find((p) => p.postId);
  assert.equal((await mandar(bia, `/api/site/${doSite.id}/anotacao`, "PUT", { nota: "Achou caro", motivo: "Preço" })).status, 200);
  assert.deepEqual((await fila(bia)).map((p) => [p.situacao, p.nota, p.motivoPerda, p.atendente]), [["perdido", "Achou caro", "Preço", "bia"]]);
  assert.equal((await json(pedir("/api/avisos", { cookie: bia }))).siteNovos, 0);
  // O lead do vendedor bloqueado: a anotação dele não aparece, e a do administrador fica. O lead passa a ser do administrador.
  assert.equal(daAna.nota, "");
  assert.deepEqual([(await mandar(bia, `/api/site/${daAna.id}/anotacao`, "PUT", { nota: "x", motivo: "" })).status, (await mandar(chefe, `/api/site/${daAna.id}/anotacao`, "PUT", { nota: "Ligar amanhã", motivo: "" })).status], [404, 200]);
  assert.deepEqual((await fila(chefe)).find((p) => p.id === daAna.id).nota, "Ligar amanhã");

  const lixeira = async (cookie) => (await json(pedir("/api/lixeira", { cookie }))).filter((l) => l.tipo === "pedido");
  await mandar(bia, `/api/site/${doSite.id}`, "DELETE");
  await mandar(chefe, `/api/site/${daAna.id}`, "DELETE");
  assert.deepEqual([(await fila(chefe)).length, (await lixeira(bia)).length, (await lixeira(chefe)).length], [0, 1, 2]);
  // Quem não vê Leads Site não vê a Lixeira dele, e quem só vê não restaura.
  const acesso = (site) => mandar(chefe, `/api/usuarios/${id("bia")}`, "PUT", { permissoes: { site } }), [item] = await lixeira(bia);
  await acesso("nenhum");
  assert.equal((await lixeira(bia)).length, 0);
  await acesso("ver");
  assert.deepEqual([(await lixeira(bia))[0].podeMexer, (await mandar(bia, `/api/lixeira/${item.id}/restaurar`)).status], [false, 400]);
  await acesso("editar");
  assert.equal((await json(mandar(bia, `/api/lixeira/${item.id}/restaurar`))).tipo, "pedido");
  assert.deepEqual((await fila(bia)).map((p) => [p.id, p.nota, p.situacao]), [[doSite.id, "Achou caro", "perdido"]]);
  assert.equal(banco.listarLixeira(["equipe"]).length, 0);
});

test("LGPD: o administrador apaga pelo telefone, vendo só a quantidade, e os números do link continuam", async (t) => {
  const { banco, entrar, pedir, mandar, criarLink, enviar, tela } = await subir(t);
  const ana = await entrar("ana"), bia = await entrar("bia"), chefe = await entrar("chefe"), daAna = await criarLink(ana), daBia = await criarLink(bia);
  for (const post of [daAna, daBia, null]) await enviar(post);
  await enviar(daAna, { fone: "(34) 98888-7501" });
  await mandar(bia, `/api/posts/leads/${(await tela(bia)).leads[0].id}`, "DELETE");
  const fone = "(34) 9999-0022", procurar = (cookie, f = fone) => mandar(cookie, "/api/leads/do-telefone", "POST", { fone: f });
  assert.deepEqual([(await procurar(ana)).status, (await mandar(ana, "/api/leads/apagar-do-telefone", "POST", { fone })).status, (await procurar(chefe, "99")).status], [403, 403, 400]);
  assert.deepEqual(await json(procurar(chefe)), { leads: 2, naLixeira: 1 });
  assert.deepEqual(await json(mandar(chefe, "/api/leads/apagar-do-telefone", "POST", { fone })), { leads: 2, naLixeira: 1 });
  assert.deepEqual(await json(procurar(chefe)), { leads: 0, naLixeira: 0 });
  const { leads, posts } = await tela(ana);
  assert.deepEqual([leads.map((l) => l.fone), posts[0].leads, (await tela(bia)).posts[0].leads], [["34988887501"], 2, 1]);
  const guardado = JSON.stringify(["lixeira", "pedidos_site", "avisos"].map((x) => banco.db.prepare(`SELECT * FROM ${x}`).all()));
  assert.ok(!guardado.includes("99990022"));
  assert.equal(banco.db.prepare("SELECT COUNT(*) AS n FROM avisos").get().n, 1);
  const registro = (await json(pedir("/api/registro", { cookie: chefe }))).find((r) => r.acao === "Apagou de vez");
  assert.deepEqual([registro.item, registro.detalhe], ["Leads do telefone com final 0022", "3 leads, a pedido do cliente"]);
});

test("link excluído: dá para ver, pausar e restaurar; o nome do link da bio não passa para outro vendedor", async (t) => {
  const { banco, entrar, pedir, mandar, criarLink, enviar, tela, id } = await subir(t);
  const ana = await entrar("ana"), bia = await entrar("bia"), post = await criarLink(ana);
  await mandar(ana, `/api/posts/${post.id}`, "DELETE");
  let r = await tela(ana);
  assert.deepEqual([r.posts.length, r.excluidos.map((p) => [p.id, p.excluido, p.link.endsWith(post.codigo)])], [0, [[post.id, true, true]]]);
  assert.deepEqual([(await mandar(bia, `/api/posts/${post.id}/restaurar`)).status, (await mandar(bia, `/api/posts/${post.id}/pausa`, "PUT", { pausado: true })).status, (await mandar(ana, `/api/posts/${post.id}`, "PUT", { titulo: "x" })).status], [404, 404, 404]);
  assert.equal((await mandar(ana, `/api/posts/${post.id}/pausa`, "PUT", { pausado: true })).status, 204);
  assert.ok((await (await pedir(`/?p=${post.codigo}`)).text()).includes("pausado"));
  assert.deepEqual([(await mandar(ana, `/api/posts/${post.id}/restaurar`)).status, (await mandar(ana, `/api/posts/${post.id}/restaurar`)).status], [204, 404]);
  r = await tela(ana);
  assert.deepEqual([r.posts.map((p) => [p.id, p.pausado]), r.excluidos], [[[post.id, true]], []]);

  const chefe = await entrar("chefe"), bio = r.bio.codigo;
  await mandar(chefe, `/api/usuarios/${id("ana")}`, "PUT", { ativo: false });
  assert.equal((await mandar(chefe, `/api/usuarios/${id("ana")}`, "DELETE")).status, 204);
  banco.criarUsuario({ login: "ana2", senhaHash: "x", perfil: "usuario", nome: "ana" });
  assert.deepEqual([bio, banco.listarPosts(id("ana2")).bio.codigo], ["ana", "ana-2"]);
  assert.equal((await enviar({ codigo: bio })).status, 201);
  assert.deepEqual([banco.listarPedidosDoSite(null, { admin: true }).length, banco.listarPedidosDoSite(null, { dono: id("ana2") }).length], [1, 0]);
});

test("onde as pessoas param: mudar o link de pessoa física para os dois não inventa parada na primeira pergunta", async (t) => {
  const { banco, entrar, pedir, mandar, criarLink, tela } = await subir(t);
  const ana = await entrar("ana"), post = await criarLink(ana, { formulario: "PF" });
  const passar = async (ip, ...etapas) => { for (const etapa of etapas) await pedir("/cotacao/visita", { metodo: "POST", ip, json: { post: post.codigo, etapa } }); };
  await passar("203.0.113.1", "abriu", "comecou", "parte1");
  await passar("203.0.113.2", "abriu", "comecou");
  await mandar(ana, `/api/posts/${post.id}`, "PUT", { titulo: "Link", formulario: "" });
  await passar("203.0.113.3", "abriu", "comecou");
  const [p] = (await tela(ana)).posts;
  assert.deepEqual([p.visitas, p.comecaram, p.partes], [3, 3, [2, 1, 0, 0, 0]]);
  // As visitas também ficam no mês, para o resultado por período.
  assert.deepEqual({ ...banco.db.prepare("SELECT abriram, comecaram, leads FROM posts_mes WHERE post_id = ?").get(post.id) }, { abriram: 3, comecaram: 3, leads: 0 });
});
