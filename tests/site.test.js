// Cotações do Site: a página em que o cliente pede a cotação e a fila da equipe.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Banco } from "../server/db.js";
import { criarApp } from "../server/app.js";
import { criarAppExterna, criarAppPublica } from "../server/publico.js";
import { gerarHash } from "../server/senhas.js";
import { cnpjValido, fmtCnpj } from "../public/js/cnpj.js";
import { cidadesDoSite, validarPedido } from "../server/site.js";

const raiz = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const PEDIDO = {
  tipo: "PF", empresa: "", nascimentos: ["03/05/1990", "12/07/2018"], cidade: "uberlandia - mg", acomodacao: "apartamento",
  profissao: "Professora", preferencia: "Hospital perto", nome: "  Maria   da Silva ", fone: "(34) 99999-0011", aceito: true, site: "",
};

async function subir(t, opcoes = {}) {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-site-"));
  const banco = new Banco(join(pasta, "c.db"), join(raiz, "dados", "planos.json"));
  const criar = (login, perfil, permissoes) => banco.criarUsuario({ login, senhaHash: gerarHash("senha-de-teste"), perfil, nome: login, permissoes });
  criar("chefe", "admin");
  criar("equipe", "usuario", { site: "editar" });
  criar("outro", "usuario", { site: "editar" });
  criar("fora", "usuario");
  const pastaPublica = join(raiz, "public"), pastaUploads = join(pasta, "uploads");
  const cotador = criarApp({ banco, pastaPublica, pastaUploads, pastaBackups: join(pasta, "b"), env: {}, exigirLogin: true, linkPublico: () => ({ estado: "ativo", url: "https://exemplo.test" }) });
  const s = criarAppExterna({ publica: criarAppPublica({ banco, pastaPublica, pastaUploads, ...opcoes }), cotador }).listen(0, "127.0.0.1");
  await new Promise((r) => s.once("listening", r));
  t.after(() => new Promise((fim) => { s.closeAllConnections(); s.close(() => { banco.fechar(); rmSync(pasta, { recursive: true, force: true }); fim(); }); }));
  const base = `http://127.0.0.1:${s.address().port}`;
  const entrar = async (login) => {
    const r = await fetch(`${base}/login`, { method: "POST", redirect: "manual", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ usuario: login, login, senha: "senha-de-teste" }) });
    return r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  };
  const pedir = (caminho, { cookie = "", metodo = "GET", json, redirect = "follow" } = {}) => fetch(base + caminho, { method: metodo, redirect, headers: { ...(cookie ? { cookie } : {}), ...(json ? { "Content-Type": "application/json" } : {}) }, body: json ? JSON.stringify(json) : undefined });
  const enviar = (mudar = {}) => pedir("/cotacao/pedir", { metodo: "POST", json: { ...PEDIDO, ...mudar } });
  return { banco, entrar, pedir, enviar, id: (login) => banco.listarUsuarios().find((u) => u.login === login).id };
}

test("a página só abre depois de posta no ar, e só o administrador põe no ar", async (t) => {
  const { banco, entrar, pedir, enviar } = await subir(t);
  // Fora do ar, a raiz leva ao painel.
  const fora = await pedir("/", { redirect: "manual" });
  assert.deepEqual([fora.status, fora.headers.get("location")], [302, "/painel"]);
  assert.equal((await enviar()).status, 404);
  const equipe = await entrar("equipe"), chefe = await entrar("chefe");
  assert.equal((await pedir("/api/site/config", { cookie: equipe, metodo: "PUT", json: { noAr: true } })).status, 403);
  assert.equal((await pedir("/api/site/config", { cookie: chefe, metodo: "PUT", json: { noAr: 2 } })).status, 400);
  assert.equal((await pedir("/api/site/config", { cookie: chefe, metodo: "PUT", json: { noAr: true } })).status, 200);
  assert.equal(banco.siteNoAr(), true);
  assert.equal((await pedir("/api/site", { cookie: chefe }).then((r) => r.json())).noAr, true);
  // A página fica na raiz; o endereço antigo leva a ela.
  const antigo = await pedir("/cotacao", { redirect: "manual" });
  assert.deepEqual([antigo.status, antigo.headers.get("location")], [301, "/"]);
  const r = await pedir("/");
  assert.equal(r.status, 200);
  assert.match(await r.clone().text(), /href="\/painel"[^>]*>.*Área do corretor/);
  assert.equal(r.headers.get("x-robots-tag"), null);
  const html = await r.text();
  assert.ok(html.includes('id="formulario"') && !html.includes("data-previa"));
  // Quem tinha um dos modelos antigos no ar continua no ar.
  banco.db.prepare("UPDATE config SET valor = '2' WHERE chave = 'modeloDoSite'").run();
  assert.equal((await pedir("/")).status, 200);
  // Tirar do ar fecha a página e os pedidos.
  assert.equal((await pedir("/api/site/config", { cookie: chefe, metodo: "PUT", json: { noAr: false } })).status, 200);
  assert.equal((await pedir("/", { redirect: "manual" })).status, 302);
  assert.equal((await enviar()).status, 404);
  for (const m of ["pagina", "calculo", "fone", "nascimento"]) assert.equal((await pedir(`/cotacao/${m}.js`)).status, 200, m);
});

test("a página não mostra preço nem nome de plano, e a prévia fica fora dos buscadores", async (t) => {
  const { banco, pedir } = await subir(t);
  const planos = banco.listarPlanos();
  {
    const r = await pedir("/cotacao/previa"), html = await r.text(), n = "prévia";
    assert.equal(r.status, 200);
    assert.match(r.headers.get("x-robots-tag"), /noindex/);
    assert.ok(html.includes('data-previa="1"'));
    assert.ok(!/R\$/.test(html), `modelo ${n} mostra valor`);
    assert.ok(!planos.some((p) => p.nome.length > 8 && html.includes(p.nome)), `modelo ${n} mostra um plano`);
    assert.ok(!html.includes("acomodacao") && !html.includes("<datalist"), `modelo ${n}: sem quarto e sem lista de cidades`);
    for (const campo of ["tipo", "empresa", "cidade", "profissao", "preferencia", "nome", "fone", "aceito"]) assert.ok(html.includes(`name="${campo}"`), `modelo ${n} sem ${campo}`);
  }
  // As prévias de cada modelo, de antes, levam à prévia da página.
  for (const n of [1, 4]) {
    const r = await pedir(`/cotacao/modelo/${n}`, { redirect: "manual" });
    assert.deepEqual([r.status, r.headers.get("location")], [301, "/cotacao/previa"]);
  }
});

test("dados da empresa: só o administrador muda, e a página mostra só o que foi preenchido", async (t) => {
  const { entrar, pedir } = await subir(t);
  const vazia = await (await pedir("/cotacao/previa")).text();
  assert.ok(vazia.includes("Quem somos") && !vazia.includes("whatsapp.com") && !vazia.includes("instagram.com"));
  const gravar = (cookie, json) => pedir("/api/site/empresa", { cookie, metodo: "PUT", json });
  const chefe = await entrar("chefe");
  assert.equal((await gravar(await entrar("equipe"), { sobre: "x" })).status, 403);
  assert.equal((await gravar(chefe, { fone: "123" })).status, 400);
  assert.equal((await gravar(chefe, { email: "sem-arroba" })).status, 400);
  assert.equal((await gravar(chefe, { sobre: "Primeiro <b>texto</b>\n\nSegundo", fone: "(34) 99999-0011", instagram: "https://www.instagram.com/hub.teste/" })).status, 200);
  const html = await (await pedir("/cotacao/previa")).text();
  for (const trecho of ["<p>Primeiro &lt;b&gt;texto&lt;/b&gt;</p><p>Segundo</p>", "phone=5534999990011&amp;text=", "instagram.com/hub.teste", 'id="formulario"']) assert.ok(html.includes(trecho), trecho);
});

test("o pedido entra na fila conferido, uma vez só, e avisa quem tem a tela", async (t) => {
  const { banco, enviar, id } = await subir(t);
  banco.gravarSiteNoAr(true);
  assert.equal((await enviar()).status, 201);
  assert.equal((await enviar()).status, 201); // clicou duas vezes
  const [p, ...resto] = banco.listarPedidosDoSite();
  assert.equal(resto.length, 0);
  assert.deepEqual([p.cliente, p.fone, p.uf, p.municipio, p.nascimentos, p.situacao], ["Maria da Silva", "34999990011", "MG", "Uberlândia", ["1990-05-03", "2018-07-12"], "novo"]);
  const avisos = (login) => banco.listarAvisos(id(login)).itens.map((a) => a.texto);
  assert.deepEqual(avisos("chefe"), ["Maria pediu uma cotação pelo site."]);
  assert.equal(avisos("equipe").length, 1);
  assert.equal(avisos("fora").length, 0);
  // Campo escondido preenchido (robô, ou o navegador de um cliente de verdade): a mesma resposta, e o pedido fica separado.
  assert.equal((await enviar({ nome: "Robô", fone: "(34) 98888-1234", site: "http://x" })).status, 201);
  assert.deepEqual(banco.listarPedidosDoSite().map((x) => [x.cliente, x.suspeito]), [["Robô", true], ["Maria da Silva", false]]);
});

test("pedido incompleto volta com o campo que falta", async (t) => {
  const { banco, enviar } = await subir(t);
  banco.gravarSiteNoAr(true);
  const casos = { tipo: "X", nascimentos: ["31/02/2000"], cidade: "", acomodacao: "toString", nome: "A", fone: "(34) 1234", aceito: "sim" };
  for (const [campo, valor] of Object.entries(casos)) {
    const r = await enviar({ [campo]: valor });
    assert.equal(r.status, 400, campo);
    assert.equal((await r.json()).campo, campo);
  }
  assert.equal((await (await enviar({ tipo: "CNPJ" })).json()).campo, "empresa");
  assert.equal((await enviar({ nascimentos: Array(31).fill("03/05/1990") })).status, 400);
  assert.equal(banco.listarPedidosDoSite().length, 0);
});

test("fora do normal: o pedido entra separado para conferir, e a equipe confirma ou apaga", async (t) => {
  const { banco, entrar, pedir, enviar, id } = await subir(t, { limites: { porDestino: 1, separadosNoTotal: 2 } });
  banco.gravarSiteNoAr(true);
  const equipe = await entrar("equipe"), fora = await entrar("fora"), fones = ["(34) 99999-0012", "(34) 99999-0013", "(34) 99999-0014"];
  const enviados = [await enviar()];
  for (const fone of fones) enviados.push(await enviar({ fone }));
  assert.deepEqual(enviados.map((r) => r.status), [201, 201, 201, 429]);
  const lista = async () => (await (await pedir("/api/site", { cookie: equipe })).json()).itens;
  assert.deepEqual((await lista()).map((p) => p.suspeito), [true, true, false]);
  // O número do menu e os avisos não crescem com eles: um aviso só, sem um para cada pedido.
  assert.equal(banco.contarPedidosDoSiteNovos(), 1);
  assert.equal(banco.listarAvisos(id("equipe")).itens.length, 2);
  const [separado] = await lista();
  assert.equal((await pedir(`/api/site/${separado.id}/liberar`, { cookie: fora, metodo: "POST", json: {} })).status, 403);
  assert.equal((await pedir(`/api/site/${separado.id}/liberar`, { cookie: equipe, metodo: "POST", json: {} })).status, 204);
  assert.equal(banco.contarPedidosDoSiteNovos(), 2);
  assert.deepEqual(await (await pedir("/api/site/suspeitos/excluir", { cookie: equipe, metodo: "POST", json: {} })).json(), { quantos: 1 });
  assert.equal((await lista()).length, 2);
});

test("cidade fora da lista fica como o cliente escreveu, sem estado", () => {
  const cidades = cidadesDoSite([{ id: "a", ativo: true, areaComercializacao: "MG: Uberlândia" }]);
  const ler = (cidade) => validarPedido({ ...PEDIDO, cidade }, { cidades, hoje: "2026-12-18" });
  assert.deepEqual([ler("UBERLANDIA").uf, ler("UBERLANDIA").municipio], ["MG", "Uberlândia"]);
  assert.deepEqual([ler("Paris").uf, ler("Paris").municipio], ["", "Paris"]);
});

test("a fila é da equipe: sem a tela não vê; quem gera fica com o pedido; cotado quando salva a cotação", async (t) => {
  const { banco, entrar, pedir, enviar, id } = await subir(t);
  banco.gravarSiteNoAr(true);
  await enviar();
  const [fora, equipe, outro] = [await entrar("fora"), await entrar("equipe"), await entrar("outro")];
  assert.equal((await pedir("/api/site", { cookie: fora })).status, 403);
  const lista = await (await pedir("/api/site", { cookie: equipe })).json(), p = lista.itens[0];
  assert.equal(lista.link, "https://exemplo.test/");
  assert.deepEqual([p.nascimentos[0], p.acomodacao], ["03/05/1990", "Apartamento"]);
  const atender = (cookie, json = {}) => pedir(`/api/site/${p.id}/atender`, { cookie, metodo: "POST", json });
  assert.equal((await (await atender(equipe)).json()).situacao, "atendimento");
  const recusa = await atender(outro);
  assert.equal(recusa.status, 409);
  assert.equal((await recusa.json()).codigo, "em_atendimento");
  assert.equal((await (await atender(outro, { assumir: true })).json()).atendente, "outro");
  const { cotacao } = banco.salvarCotacao({ usuarioId: id("outro"), fone: p.fone, cliente: p.cliente, tipo: "PF", municipio: "Uberlândia", idades: "", vidas: [1, 0, 0, 1, 0, 0, 0, 0, 0, 0], over: {}, planos: [{ id: "x", nome: "X", enf: 1, apto: 2 }], mensagem: "", status: "Enviada" });
  assert.equal(banco.obterPedidoDoSite(p.id).situacao, "cotado");
  // "Marcar como vendido" usa a cotação do próprio login: quem não cotou não recebe a de outro vendedor (LGPD).
  const minha = async (cookie) => (await (await pedir("/api/site", { cookie })).json()).itens[0].minhaCotacao;
  assert.equal(await minha(outro), cotacao.id);
  assert.equal(await minha(equipe), "");
  // A cotação virou Vendida no Histórico: o pedido passa a Vendido, e volta a Cotado se sair de Vendida.
  banco.mudarStatus(cotacao.id, "Vendida");
  assert.equal(banco.obterPedidoDoSite(p.id).situacao, "vendido");
  banco.mudarStatus(cotacao.id, "Em Negociação");
  assert.equal(banco.obterPedidoDoSite(p.id).situacao, "cotado");
  // Quem atendia saiu do sistema: o pedido volta para a fila.
  banco.excluirUsuario(id("outro"));
  assert.equal(banco.obterPedidoDoSite(p.id).situacao, "novo");
  assert.equal((await pedir(`/api/site/${p.id}`, { cookie: equipe, metodo: "DELETE" })).status, 204);
  assert.equal(banco.listarPedidosDoSite().length, 0);
});

test("CNPJ no pedido: opcional, conferido e guardado só para empresa", async (t) => {
  assert.equal(fmtCnpj("11222333000181"), "11.222.333/0001-81");
  assert.equal(fmtCnpj("112223"), "11.222.3");
  // O exemplo com letras é o divulgado pela Receita Federal.
  for (const certo of ["11.222.333/0001-81", "12.abc.345/01DE-35"]) assert.ok(cnpjValido(certo), certo);
  for (const errado of ["11.222.333/0001-82", "00000000000000", "1122233300018", "", null]) assert.ok(!cnpjValido(errado), String(errado));

  const { banco, pedir } = await subir(t);
  const ler = (mudar) => validarPedido({ ...PEDIDO, tipo: "CNPJ", empresa: "mei", ...mudar }, { cidades: [], hoje: "2026-12-23" });
  assert.equal(ler({}).cnpj, "");
  assert.equal(ler({ cnpj: "11.222.333/0001-81" }).cnpj, "11222333000181");
  assert.equal(ler({ tipo: "PF", cnpj: "11.222.333/0001-81" }).cnpj, "");
  assert.throws(() => ler({ cnpj: "11.222.333/0001-82" }), (e) => e.campo === "cnpj");
  const pedido = banco.criarPedidoDoSite(ler({ cnpj: "11.222.333/0001-81" }));
  assert.equal(pedido.cnpj, "11222333000181");
  assert.equal((await pedir("/cotacao/cnpj.js")).status, 200);
});
