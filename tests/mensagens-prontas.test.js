import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Banco } from "../server/db.js";
import { criarApp } from "../server/app.js";
import { MENSAGEM_PRONTA_MODELO, preencherMensagemPronta } from "../public/js/mensagem.js";

const raiz = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const seed = join(raiz, "dados", "planos.json");
const SENHA_ADMIN = "senha-do-admin-1";

async function subir(t) {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-msg-"));
  const banco = new Banco(join(pasta, "c.db"), seed);
  const sistema = { versao: async () => ({ commit: "abc", data: "2026-01-01" }), atualizar: async () => ({ atualizado: false }) };
  const app = criarApp({ banco, pastaPublica: join(raiz, "public"), pastaUploads: join(pasta, "u"), pastaBackups: join(pasta, "b"), env: { LOGIN_USUARIO: "chefe", LOGIN_SENHA: SENHA_ADMIN }, exigirLogin: true, sistema });
  const servidor = await new Promise((ok) => { const s = app.listen(0, "127.0.0.1", () => ok(s)); });
  t.after(() => new Promise((fim) => { servidor.closeAllConnections(); servidor.close(() => { banco.fechar(); rmSync(pasta, { recursive: true, force: true }); fim(); }); }));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  const entrar = async (usuario, senha) => {
    const r = await fetch(base + "/login", { method: "POST", redirect: "manual", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ usuario, senha }) });
    return r.headers.get("set-cookie")?.split(";")[0];
  };
  const pedir = (cookie, rota, metodo = "GET", json) => fetch(base + rota, { method: metodo, redirect: "manual", headers: { cookie, ...(json ? { "Content-Type": "application/json" } : {}) }, body: json ? JSON.stringify(json) : undefined });
  const admin = await entrar("chefe", SENHA_ADMIN);
  // Cria um corretor com as permissões pedidas (as outras telas ficam sem acesso).
  const corretor = async (login, permissoes) => {
    await pedir(admin, "/api/usuarios", "POST", { login, email: `${login}@exemplo.com`, senha: "senha-do-corretor" });
    const u = (await (await pedir(admin, "/api/usuarios")).json()).find((x) => x.login === login);
    const nenhum = Object.fromEntries(Object.keys(u.permissoes).map((k) => [k, "nenhum"]));
    assert.equal((await pedir(admin, `/api/usuarios/${u.id}`, "PUT", { permissoes: { ...nenhum, ...permissoes } })).status, 200);
    return entrar(login, "senha-do-corretor");
  };
  return { banco, pedir, admin, corretor };
}

test("mensagens prontas: salva por plano, texto vazio exclui e o plano apagado leva a mensagem junto", async (t) => {
  const { banco, pedir, admin } = await subir(t);
  const lista = await (await pedir(admin, "/api/mensagens-prontas")).json();
  // Todos os planos aparecem, na ordem de Planos e valores, ainda sem mensagem.
  assert.equal(lista.length, banco.planosResumidos().length);
  assert.ok(lista.every((p) => p.texto === "" && ["PF", "CNPJ"].includes(p.tipo)));

  const r = await pedir(admin, "/api/mensagens-prontas/plam-saude-pf", "PUT", { texto: "  Olá, {nome}! Bem-vindo ao {plano}.  " });
  assert.equal(r.status, 200);
  const salvo = await r.json();
  assert.equal(salvo.texto, "Olá, {nome}! Bem-vindo ao {plano}.");
  assert.ok(salvo.atualizadoEm);
  assert.equal((await (await pedir(admin, "/api/mensagens-prontas")).json()).find((p) => p.id === "plam-saude-pf").texto, salvo.texto);

  assert.equal((await pedir(admin, "/api/mensagens-prontas/nao-existe", "PUT", { texto: "x" })).status, 404);
  assert.equal((await pedir(admin, "/api/mensagens-prontas/plam-saude-pf", "PUT", { texto: "x".repeat(2001) })).status, 400);
  assert.equal((await pedir(admin, "/api/mensagens-prontas/plam-saude-pf", "PUT", { texto: 12 })).status, 400);

  // Texto vazio tira a mensagem: o plano volta ao aviso de plano ativo.
  assert.equal((await (await pedir(admin, "/api/mensagens-prontas/plam-saude-pf", "PUT", { texto: "" })).json()).texto, "");
  assert.equal(banco.db.prepare("SELECT COUNT(*) AS n FROM mensagens_prontas").get().n, 0);

  banco.salvarMensagemPronta("plamedh-pf", "Texto do Plamedh");
  banco.excluirPlano("plamedh-pf");
  assert.equal(banco.db.prepare("SELECT COUNT(*) AS n FROM mensagens_prontas").get().n, 0);
});

test("mensagens prontas: quem vê a tela ou os contratos lê; só com Editar altera", async (t) => {
  const { pedir, corretor } = await subir(t);
  const soVe = await corretor("corretor-ve", { mensagens: "ver" });
  assert.equal((await pedir(soVe, "/api/mensagens-prontas")).status, 200);
  assert.equal((await pedir(soVe, "/api/mensagens-prontas/plam-saude-pf", "PUT", { texto: "x" })).status, 403);

  // Contratos vendidos usa as mensagens no WhatsApp, mesmo sem acesso à tela delas.
  const contratos = await corretor("corretor-contratos", { contratos: "editar" });
  assert.equal((await pedir(contratos, "/api/mensagens-prontas")).status, 200);
  assert.equal((await pedir(contratos, "/api/mensagens-prontas/plam-saude-pf", "PUT", { texto: "x" })).status, 403);

  const nada = await corretor("corretor-nada", { cotacao: "editar" });
  assert.equal((await pedir(nada, "/api/mensagens-prontas")).status, 403);

  const edita = await corretor("corretor-edita", { mensagens: "editar" });
  assert.equal((await pedir(edita, "/api/mensagens-prontas/plam-saude-pf", "PUT", { texto: "Olá" })).status, 200);
});

test("mensagens prontas: os campos viram os dados do contrato e o que fica sem dado some", () => {
  const corretor = { nome: "Ana Souza", empresa: "Corretora Boa", fone: "(34) 99999-0000" };
  assert.equal(
    preencherMensagemPronta("Olá, *{nome}*! Seu {PLANO} está ativo.\n\n*{corretor}*\n{empresa} · {telefone}", { cliente: "Maria da Silva", plano: "PLAM TOTAL", corretor }),
    "Olá, *Maria*! Seu PLAM TOTAL está ativo.\n\n*Ana Souza*\nCorretora Boa · (34) 99999-0000",
  );
  // Sem nome, sem corretora e sem corretor: nada de "Olá, !", "**" ou "·" sobrando.
  const vazio = preencherMensagemPronta(MENSAGEM_PRONTA_MODELO, { cliente: "", plano: "AMIL OURO", corretor: { fone: "(34) 3333-0000" } });
  assert.match(vazio, /^Olá! Tudo bem\?/);
  assert.ok(vazio.includes("*AMIL OURO*"));
  assert.ok(vazio.endsWith("por aqui.\n\n(34) 3333-0000"));
  assert.ok(!vazio.includes("**") && !vazio.includes("·") && !vazio.includes("{"));
});

test("o menu Mensagens Prontas fica logo abaixo do Resgate", () => {
  const html = readFileSync(join(raiz, "public", "index.html"), "utf8");
  const menu = [...html.matchAll(/<button[^>]*data-view="([\w-]+)"/g)].map((m) => m[1]);
  assert.equal(menu[menu.indexOf("resgate") + 1], "mensagens");
  assert.ok(html.includes('id="v-mensagens"'));
});
