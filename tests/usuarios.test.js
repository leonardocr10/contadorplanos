import { filtrarOnline, foraDoSistema } from "../public/js/usuarios-online.js";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Banco } from "../server/db.js";
import { criarApp } from "../server/app.js";
import { conferirSenha, gerarHash } from "../server/senhas.js";
import { podar } from "../server/login.js";
import { criarEnviadorDeEmail } from "../server/email.js";
import net from "node:net";

// Todos os documentos cadastrados, na ordem em que foram criados (só para conferir nos testes).
const listarDocumentos = (banco) => banco.db.prepare("SELECT id, nome, tipo FROM documentos ORDER BY id").all().map((d) => ({ ...d }));


const raiz = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const seed = join(raiz, "dados", "planos.json");
const SENHA_ADMIN = "senha-do-admin-1";

async function subir(t, env = { LOGIN_USUARIO: "chefe", LOGIN_SENHA: SENHA_ADMIN }, preparar, linkPublico, enviarEmail = null) {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-usr-"));
  const banco = new Banco(join(pasta, "c.db"), seed);
  preparar?.(banco);
  const sistema = { versao: async () => ({ commit: "abc", data: "2026-01-01" }), atualizar: async () => ({ atualizado: false }) };
  const app = criarApp({ banco, pastaPublica: join(raiz, "public"), pastaUploads: join(pasta, "u"), pastaBackups: join(pasta, "b"), env, exigirLogin: true, sistema, ...(linkPublico ? { linkPublico } : {}), enviarEmail });
  const servidor = await new Promise((ok) => { const s = app.listen(0, "127.0.0.1", () => ok(s)); });
  t.after(() => new Promise((fim) => { servidor.closeAllConnections(); servidor.close(() => { banco.fechar(); rmSync(pasta, { recursive: true, force: true }); fim(); }); }));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  const entrar = async (usuario, senha) => {
    const r = await fetch(base + "/login", { method: "POST", redirect: "manual", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ usuario, senha }) });
    return { status: r.status, cookie: r.headers.get("set-cookie")?.split(";")[0] };
  };
  const pedir = (cookie, rota, metodo = "GET", json) => fetch(base + rota, { method: metodo, redirect: "manual", headers: { cookie, ...(json ? { "Content-Type": "application/json" } : {}) }, body: json ? JSON.stringify(json) : undefined });
  return { banco, base, entrar, pedir };
}

const pedido = { planos: ["plam-saude-pf"], vidas: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0], over: {}, cliente: "Maria", opts: {} };

test("cada usuário troca e remove a própria foto, e o arquivo antigo é apagado", async (t) => {
  const { base, entrar, pedir } = await subir(t);
  const admin = (await entrar("chefe", SENHA_ADMIN)).cookie;
  await pedir(admin, "/api/usuarios", "POST", { nome: "Corretor de Teste", login: "corretor1", email: "c@exemplo.com", senha: "senha-do-corretor" });
  const comum = (await entrar("corretor1", "senha-do-corretor")).cookie;
  const enviar = (cookie, corpo, tipo = "image/jpeg") => fetch(base + "/api/eu/foto", { method: "POST", redirect: "manual", headers: { cookie, "Content-Type": tipo }, body: corpo });
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]);
  assert.notEqual((await enviar("", jpg)).status, 201);
  // O conteúdo decide o tipo, não o cabeçalho.
  assert.equal((await enviar(comum, Buffer.from("<svg onload=alert(1)>"))).status, 400);
  assert.equal((await enviar(comum, Buffer.alloc(3 * 1024 * 1024, 0xff))).status, 413);
  const primeira = await enviar(comum, jpg);
  assert.equal(primeira.status, 201);
  const { foto } = await primeira.json();
  assert.match(foto, /^uploads\/foto-[\w-]+\.jpg$/);
  assert.equal((await (await pedir(comum, "/api/eu")).json()).foto, foto);
  assert.equal((await pedir(comum, `/${foto}`)).status, 200);
  assert.notEqual((await pedir("", `/${foto}`)).status, 200);
  const cadastro = await (await pedir(admin, "/api/usuarios")).json();
  const u = cadastro.find((x) => x.login === "corretor1");
  assert.equal(u.foto, foto);
  // Trocar apaga a anterior.
  const { foto: segunda } = await (await enviar(comum, jpg)).json();
  assert.notEqual(segunda, foto);
  assert.equal((await pedir(comum, `/${foto}`)).status, 404);
  // Remover limpa o cadastro e o arquivo.
  assert.equal((await pedir(comum, "/api/eu/foto", "DELETE")).status, 204);
  assert.equal((await (await pedir(comum, "/api/eu")).json()).foto, "");
  assert.equal((await pedir(comum, `/${segunda}`)).status, 404);
});

test("a senha guardada não é a senha e só confere com a certa", () => {
  const hash = gerarHash("minha-senha");
  assert.ok(!hash.includes("minha-senha"));
  assert.ok(conferirSenha("minha-senha", hash));
  assert.ok(!conferirSenha("outra", hash));
  assert.ok(!conferirSenha("minha-senha", "lixo"));
  assert.notEqual(gerarHash("minha-senha"), hash);
});

test("o .env cria só o primeiro administrador, com os dados que já existiam", async (t) => {
  const { banco, entrar, pedir } = await subir(t, undefined, (b) => b.gravarConfig({ nome: "Ruggieria", fone: "34988880000", empresa: "Consult" }));
  const { status, cookie } = await entrar("chefe", SENHA_ADMIN);
  assert.equal(status, 303);
  const eu = await (await pedir(cookie, "/api/eu")).json();
  assert.equal(eu.perfil, "admin");
  assert.equal(eu.nome, "Ruggieria");
  assert.equal(eu.empresa, "Consult");
  assert.equal(JSON.stringify(eu).includes("hash"), false);
  // O hash fica no banco, e a senha do .env não aparece em lugar nenhum dele.
  const guardado = banco.lerHashDaSenha(eu.id);
  assert.ok(!guardado.includes(SENHA_ADMIN));
  assert.ok(conferirSenha(SENHA_ADMIN, guardado));
  assert.equal(banco.contarUsuarios(), 1);
});

test("sem usuário nem .env, ninguém entra", async (t) => {
  const { base, entrar } = await subir(t, {});
  assert.equal((await entrar("x", "y")).status, 503);
  assert.match(await (await fetch(base + "/login")).text(), /LOGIN_USUARIO/);
});

test("login e senha errados são recusados, com o mesmo aviso", async (t) => {
  const { entrar } = await subir(t);
  assert.equal((await entrar("chefe", "errada")).status, 401);
  assert.equal((await entrar("ninguem", SENHA_ADMIN)).status, 401);
  // O login não diferencia maiúsculas.
  assert.equal((await entrar("CHEFE", SENHA_ADMIN)).status, 303);
});

test("usuário comum não acessa o que é do administrador", async (t) => {
  const { entrar, pedir } = await subir(t);
  const admin = (await entrar("chefe", SENHA_ADMIN)).cookie;
  const criado = await pedir(admin, "/api/usuarios", "POST", { nome: "Corretor de Teste", login: "corretor1", email: "corretor1@exemplo.com", senha: "senha-do-corretor", perfil: "usuario" });
  assert.equal(criado.status, 201);
  assert.equal(JSON.stringify(await criado.json()).includes("hash"), false);
  const comum = (await entrar("corretor1", "senha-do-corretor")).cookie;
  for (const [rota, metodo] of [["/api/usuarios", "GET"], ["/api/usuarios", "POST"], ["/api/backup", "GET"], ["/api/restaurar", "POST"], ["/api/sistema/versao", "GET"], ["/api/sistema/atualizar", "POST"], ["/api/usuarios/x", "PUT"]]) {
    assert.equal((await pedir(comum, rota, metodo, metodo === "GET" ? undefined : {})).status, 403, `${metodo} ${rota}`);
    assert.notEqual((await pedir(admin, rota, metodo === "POST" && rota === "/api/sistema/atualizar" ? "POST" : "GET")).status, 401);
  }
  assert.equal((await pedir(admin, "/api/backup")).status, 200);
  assert.equal((await pedir(admin, "/api/sistema/versao")).status, 200);
  assert.equal((await pedir(comum, "/api/planos")).status, 200);
});

test("nome, telefone e corretora são de cada login e vão na proposta dele", async (t) => {
  const { entrar, pedir } = await subir(t);
  const admin = (await entrar("chefe", SENHA_ADMIN)).cookie;
  await pedir(admin, "/api/config", "PUT", { nome: "Dono", fone: "3411", empresa: "Matriz" });
  await pedir(admin, "/api/usuarios", "POST", { nome: "Corretor de Teste", login: "corretor1", email: "corretor1@exemplo.com", senha: "senha-do-corretor" });
  const comum = (await entrar("corretor1", "senha-do-corretor")).cookie;
  assert.deepEqual(await (await pedir(comum, "/api/config")).json(), { nome: "Corretor de Teste", fone: "", empresa: "" }, "o nome vem do cadastro do usuário");
  await pedir(comum, "/api/config", "PUT", { nome: "Corretor Um", fone: "3422", empresa: "Filial" });
  assert.equal((await (await pedir(admin, "/api/config")).json()).nome, "Dono");
  const pagina = async (c) => (await (await pedir(c, "/api/propostas/previa", "POST", pedido)).json()).paginas[0].html;
  const doComum = await pagina(comum), doAdmin = await pagina(admin);
  assert.ok(doComum.includes("Corretor Um") && doComum.includes("Filial") && !doComum.includes("Dono"));
  assert.ok(doAdmin.includes("Dono") && !doAdmin.includes("Corretor Um"));
});

test("entrar de novo com o mesmo login derruba o acesso anterior, e só o dele", async (t) => {
  const { base, entrar, pedir } = await subir(t);
  const admin = (await entrar("chefe", SENHA_ADMIN)).cookie;
  await pedir(admin, "/api/usuarios", "POST", { nome: "Corretor de Teste", login: "corretor1", email: "corretor1@exemplo.com", senha: "senha-do-corretor" });
  const primeiro = (await entrar("corretor1", "senha-do-corretor")).cookie;
  assert.equal((await pedir(primeiro, "/api/eu")).status, 200);
  // Senha errada não derruba ninguém.
  assert.equal((await entrar("corretor1", "errada")).status, 401);
  assert.equal((await pedir(primeiro, "/api/eu")).status, 200);
  const segundo = (await entrar("corretor1", "senha-do-corretor")).cookie;
  assert.equal((await pedir(segundo, "/api/eu")).status, 200);
  const caiu = await pedir(primeiro, "/api/eu");
  assert.equal(caiu.status, 401);
  assert.equal((await caiu.json()).codigo, "sem_login");
  assert.equal((await pedir(admin, "/api/eu")).status, 200);
  // A tela de login explica o motivo a quem caiu, uma vez só.
  const tela = () => fetch(base + "/login", { headers: { cookie: primeiro } }).then((r) => r.text());
  assert.match(await tela(), /entrou em outro dispositivo/);
  assert.doesNotMatch(await tela(), /entrou em outro dispositivo/);
  assert.doesNotMatch(await fetch(base + "/login").then((r) => r.text()), /entrou em outro dispositivo/);
});

test("troca a própria senha conferindo a atual, e continua conectado", async (t) => {
  const { entrar, pedir } = await subir(t);
  const outra = (await entrar("chefe", SENHA_ADMIN)).cookie, a = (await entrar("chefe", SENHA_ADMIN)).cookie;
  const trocar = (atual, nova) => pedir(a, "/api/eu/senha", "PUT", { atual, nova });
  assert.equal((await pedir(a, "/api/eu/senha", "PUT", { nova: "nova-senha-longa" })).status, 400);
  assert.equal((await trocar("errada", "nova-senha-longa")).status, 400);
  assert.equal((await trocar(SENHA_ADMIN, "curta")).status, 400);
  assert.equal((await trocar(SENHA_ADMIN, "nova-senha-longa")).status, 200);
  assert.equal((await pedir(a, "/api/eu")).status, 200);
  assert.equal((await pedir(outra, "/api/eu")).status, 401);
  assert.equal((await entrar("chefe", SENHA_ADMIN)).status, 401);
  assert.equal((await entrar("chefe", "nova-senha-longa")).status, 303);
});

test("o administrador redefine, desativa e exclui, e o acesso cai na hora", async (t) => {
  const { entrar, pedir } = await subir(t);
  const admin = (await entrar("chefe", SENHA_ADMIN)).cookie;
  const u = await (await pedir(admin, "/api/usuarios", "POST", { nome: "Corretor de Teste", login: "corretor1", email: "corretor1@exemplo.com", senha: "senha-do-corretor" })).json();
  let comum = (await entrar("corretor1", "senha-do-corretor")).cookie;
  assert.equal((await pedir(admin, "/api/usuarios", "POST", { nome: "Corretor de Teste", login: "CORRETOR1", email: "corretor1@exemplo.com", senha: "outra-senha-boa" })).status, 400);
  assert.equal((await pedir(admin, "/api/usuarios", "POST", { nome: "Corretor de Teste", login: "a b", email: "ab@exemplo.com", senha: "outra-senha-boa" })).status, 400);
  assert.equal((await pedir(admin, "/api/usuarios", "POST", { nome: "Corretor de Teste", login: "novo", email: "novo@exemplo.com", senha: "curta" })).status, 400);

  await pedir(admin, `/api/usuarios/${u.id}`, "PUT", { senha: "senha-redefinida" });
  assert.equal((await pedir(comum, "/api/eu")).status, 401);
  assert.equal((await entrar("corretor1", "senha-do-corretor")).status, 401);
  comum = (await entrar("corretor1", "senha-redefinida")).cookie;

  await pedir(admin, `/api/usuarios/${u.id}`, "PUT", { ativo: false });
  assert.equal((await pedir(comum, "/api/eu")).status, 401);
  assert.equal((await entrar("corretor1", "senha-redefinida")).status, 401);

  await pedir(admin, `/api/usuarios/${u.id}`, "PUT", { ativo: true });
  comum = (await entrar("corretor1", "senha-redefinida")).cookie;
  assert.equal((await pedir(comum, "/api/eu")).status, 200);
});

test("usuário com dados não é excluído, só desativado, e os contratos e documentos dele ficam guardados", async (t) => {
  const { base, banco, entrar, pedir } = await subir(t);
  const admin = (await entrar("chefe", SENHA_ADMIN)).cookie;
  const u = await (await pedir(admin, "/api/usuarios", "POST", { nome: "Corretor de Teste", login: "corretor1", email: "corretor1@exemplo.com", senha: "senha-do-corretor" })).json();
  let comum = (await entrar("corretor1", "senha-do-corretor")).cookie;
  const c = await (await pedir(comum, "/api/contratos", "POST", { nome: "Maria", fone: "34999991111", plano: "AMIL OURO", valor: 300, ativacao: "2026-11-20" })).json();
  await fetch(`${base}/api/contratos/${c.id}/arquivos`, { method: "POST", headers: { cookie: comum, "Content-Type": "application/pdf", "X-Nome-Arquivo": "rg.pdf" }, body: Buffer.from("%PDF-1.4\nrg") });
  // Ativo não é excluído; desativado, também não, porque tem um contrato.
  assert.equal((await pedir(admin, `/api/usuarios/${u.id}`, "DELETE")).status, 400);
  // Desativado, não entra; os dados continuam no banco.
  assert.equal((await pedir(admin, `/api/usuarios/${u.id}`, "PUT", { ativo: false })).status, 200);
  const recusa = await pedir(admin, `/api/usuarios/${u.id}`, "DELETE");
  assert.equal(recusa.status, 409);
  assert.match((await recusa.json()).erro, /tem 1 contrato. Ele fica só desativado/);
  assert.ok(banco.obterUsuario(u.id));
  assert.equal((await (await pedir(admin, "/api/mensalidades")).json()).corretores.find((x) => x.id === u.id).excluivel, false);
  assert.equal((await entrar("corretor1", "senha-do-corretor")).status, 401);
  assert.equal(banco.listarContratos({ usuarioId: u.id }).length, 1);
  assert.equal(banco.db.prepare("SELECT COUNT(*) AS n FROM contratos_arquivos").get().n, 1);
  // Ativado de novo, vê os contratos e documentos como estavam.
  await pedir(admin, `/api/usuarios/${u.id}`, "PUT", { ativo: true });
  comum = (await entrar("corretor1", "senha-do-corretor")).cookie;
  const lista = await (await pedir(comum, "/api/contratos")).json();
  assert.deepEqual(lista.map((x) => [x.nome, x.arquivos.length]), [["Maria", 1]]);
});

test("o desativado sem nada guardado pode ser excluído de vez, com a foto e as configurações dele", async (t) => {
  const { base, banco, entrar, pedir } = await subir(t);
  const admin = (await entrar("chefe", SENHA_ADMIN)).cookie;
  const eu = await (await pedir(admin, "/api/eu")).json();
  const u = await (await pedir(admin, "/api/usuarios", "POST", { nome: "Teste Sistema", login: "teste", email: "teste@exemplo.com", senha: "senha-do-teste" })).json();
  const comum = (await entrar("teste", "senha-do-teste")).cookie;
  const { foto } = await (await fetch(base + "/api/eu/foto", { method: "POST", headers: { cookie: comum, "Content-Type": "image/jpeg" }, body: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]) })).json();
  // Ativo, aparece sem o botão de excluir e a exclusão é recusada.
  const ficha = async () => (await (await pedir(admin, "/api/mensalidades")).json()).corretores.find((x) => x.id === u.id);
  assert.equal((await ficha()).excluivel, false);
  assert.match((await (await pedir(admin, `/api/usuarios/${u.id}`, "DELETE")).json()).erro, /Desative o usuário antes/);
  await pedir(admin, `/api/usuarios/${u.id}`, "PUT", { ativo: false });
  assert.equal((await ficha()).excluivel, true);
  // Só o administrador exclui, e nunca o próprio login.
  assert.equal((await pedir(comum, `/api/usuarios/${u.id}`, "DELETE")).status, 401);
  assert.equal((await pedir(admin, `/api/usuarios/${eu.id}`, "DELETE")).status, 400);
  assert.equal((await pedir(admin, `/api/usuarios/${u.id}`, "DELETE")).status, 204);
  assert.equal(banco.obterUsuario(u.id), null);
  assert.equal(await ficha(), undefined);
  assert.ok(!(await (await pedir(admin, "/api/usuarios")).json()).some((x) => x.id === u.id));
  assert.equal((await pedir(admin, `/${foto}`)).status, 404, "a foto sai junto");
  assert.equal((await entrar("teste", "senha-do-teste")).status, 401);
  // O login fica livre para outro cadastro.
  assert.equal((await pedir(admin, "/api/usuarios", "POST", { nome: "Teste Sistema", login: "teste", email: "teste@exemplo.com", senha: "senha-do-teste" })).status, 201);
  assert.equal((await pedir(admin, `/api/usuarios/${u.id}`, "DELETE")).status, 404);
});

test("o sistema nunca fica sem administrador", async (t) => {
  const { entrar, pedir } = await subir(t);
  const admin = (await entrar("chefe", SENHA_ADMIN)).cookie;
  const eu = await (await pedir(admin, "/api/eu")).json();
  assert.equal((await pedir(admin, `/api/usuarios/${eu.id}`, "PUT", { ativo: false })).status, 400);
  assert.equal((await pedir(admin, `/api/usuarios/${eu.id}`, "PUT", { perfil: "usuario" })).status, 400);
});

const cotacao = (extra = {}) => ({ fone: "34999990000", cliente: "Maria", tipo: "PF", idades: "", vidas: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0], over: {}, planos: [{ id: "plam-saude-pf", nome: "PLAM SAÚDE", enf: 1, apto: 2 }], mensagem: "Olá", ...extra });

async function doisCorretores(t, preparar, linkPublico) {
  const ctx = await subir(t, undefined, preparar, linkPublico);
  const admin = (await ctx.entrar("chefe", SENHA_ADMIN)).cookie;
  const criar = async (login) => {
    await ctx.pedir(admin, "/api/usuarios", "POST", { nome: "Corretor de Teste", login, email: `${login}@exemplo.com`, senha: "senha-do-corretor" });
    return (await ctx.entrar(login, "senha-do-corretor")).cookie;
  };
  return { ...ctx, admin, um: await criar("corretor1"), dois: await criar("corretor2") };
}

test("cada usuário só vê e altera as próprias cotações, inclusive o administrador", async (t) => {
  const { pedir, admin, um, dois } = await doisCorretores(t);
  await pedir(admin, "/api/config", "PUT", { nome: "Dono" });
  await pedir(um, "/api/config", "PUT", { nome: "Corretor Um" });
  const c = await (await pedir(um, "/api/cotacoes", "POST", cotacao({ usuarioId: "tentativa-de-outro-dono" }))).json();
  await pedir(dois, "/api/cotacoes", "POST", cotacao());
  const lista = async (cookie) => (await pedir(cookie, "/api/cotacoes")).json();
  assert.deepEqual((await lista(um)).map((x) => x.id), [c.id]);
  assert.equal((await lista(um))[0].responsavel, undefined);
  assert.equal((await lista(dois)).length, 1);
  assert.notEqual((await lista(dois))[0].id, c.id);
  // O administrador também não vê as cotações dos outros.
  assert.deepEqual(await lista(admin), []);
  const minha = await (await pedir(admin, "/api/cotacoes", "POST", cotacao({ cliente: "Do administrador" }))).json();
  assert.deepEqual((await lista(admin)).map((x) => x.id), [minha.id]);
  assert.ok(!(await lista(um)).some((x) => x.id === minha.id));
  assert.notEqual(c.usuarioId, "tentativa-de-outro-dono");
  // A busca por número também respeita o dono.
  assert.equal((await (await pedir(um, "/api/cotacoes?fone=34999990000")).json()).length, 1);
  // Outro usuário não altera, nem descobre que a cotação existe.
  assert.equal((await pedir(dois, `/api/cotacoes/${c.id}`, "PUT", cotacao({ mensagem: "invadiu" }))).status, 404);
  assert.equal((await pedir(dois, `/api/cotacoes/${c.id}`, "PATCH", { status: "Vendida" })).status, 404);
  assert.equal((await pedir(dois, `/api/cotacoes/${c.id}`, "DELETE")).status, 404);
  assert.equal((await lista(um))[0].mensagem, "Olá");
  // A lista do Histórico vem leve; a cotação completa sai só para o dono.
  const [leve] = await (await pedir(um, "/api/cotacoes?resumo=1")).json(), inteira = await (await pedir(um, `/api/cotacoes/${c.id}`)).json();
  assert.deepEqual([leve.id, "mensagem" in leve, "over" in leve], [c.id, false, false]);
  assert.deepEqual({ ...leve, mensagem: inteira.mensagem, over: inteira.over }, inteira);
  assert.equal((await pedir(dois, `/api/cotacoes/${c.id}`)).status, 404);
  assert.equal((await pedir(um, "/api/cotacoes/nao-existe")).status, 404);
  assert.equal((await pedir(um, `/api/cotacoes/${c.id}/contrato`, "POST", { nome: "Cliente", fone: "34999990000", plano: "Plano Bom", valor: 300, ativacao: "2026-12-14" })).status, 201);
  for (const [metodo, corpo] of [["PUT", cotacao({ mensagem: "invadiu" })], ["PATCH", { status: "Negativa" }], ["DELETE"]]) {
    assert.equal((await pedir(admin, `/api/cotacoes/${c.id}`, metodo, corpo)).status, 404, metodo);
  }
  assert.equal((await lista(um))[0].status, "Vendida");
  assert.equal((await pedir(um, `/api/cotacoes/${c.id}`, "DELETE")).status, 204);
});

test("cotação sem dono, de antes dos logins, não aparece para ninguém, nem para o administrador", async (t) => {
  let antiga;
  const { pedir, admin, um } = await doisCorretores(t, (b) => { antiga = b.salvarCotacao({ ...cotacao(), cliente: "Antiga" }).cotacao; });
  for (const quem of [admin, um]) {
    assert.equal((await (await pedir(quem, "/api/cotacoes")).json()).length, 0);
    assert.equal((await pedir(quem, `/api/cotacoes/${antiga.id}`, "DELETE")).status, 404);
  }
});

test("cada usuário só vê os próprios aceites, inclusive o administrador, assinados pelo corretor da proposta", async (t) => {
  const propostaDe = (banco, usuarioId, cliente) => {
    const token = banco.salvarProposta({ cliente, corretor: { nome: "Na época", fone: "341", empresa: "", usuarioId }, precos: { linhas: [] }, plano: { id: "plam-saude-pf", nome: "PLAM SAÚDE", categoria: "PF" } }, "34999990000");
    banco.aceitarProposta(token, "Enfermaria", 100);
    return token;
  };
  const { banco, pedir, admin, um, dois } = await doisCorretores(t);
  const idDe = async (c) => (await (await pedir(c, "/api/eu")).json()).id;
  await pedir(um, "/api/config", "PUT", { nome: "Corretor Um", fone: "3499" });
  const deUm = propostaDe(banco, await idDe(um), "Cliente do Um");
  const antigo = propostaDe(banco, undefined, "Cliente antigo");
  const clientes = async (c) => (await (await pedir(c, "/api/aceites")).json());
  assert.deepEqual((await clientes(um)).map((a) => a.cliente), ["Cliente do Um"]);
  assert.equal((await clientes(um))[0].corretor.nome, "Corretor Um");
  assert.equal((await clientes(dois)).length, 0);
  // O administrador não vê os aceites dos corretores; fica só com os de antes dos logins (sem dono).
  const doAdmin = await clientes(admin);
  assert.deepEqual(doAdmin.map((a) => a.cliente), ["Cliente antigo"]);
  assert.equal(doAdmin[0].corretor, null);
  assert.equal((await pedir(admin, `/api/aceites/${deUm}/documentos`, "POST", {})).status, 404);
  assert.equal((await pedir(admin, `/api/aceites/${deUm}/contrato`, "POST", { ativacao: "2026-12-01" })).status, 404);
  assert.equal((await pedir(dois, `/api/aceites/${deUm}/documentos`, "POST", {})).status, 404);
  assert.equal((await pedir(um, `/api/aceites/${antigo}/documentos`, "POST", {})).status, 404);
  assert.equal((await pedir(um, `/api/aceites/${deUm}/documentos`, "POST", {})).status, 200);
});

test("a proposta guarda o corretor que a criou e entra só nos aceites dele", async (t) => {
  const { banco, pedir, admin, um, dois } = await doisCorretores(t, undefined, () => ({ estado: "ativo", url: "http://exemplo", local: false }));
  const eu = await (await pedir(um, "/api/eu")).json();
  const r = await pedir(um, "/api/propostas", "POST", { ...pedido, fone: "34999990000" });
  assert.equal(r.status, 201);
  const token = (await r.json()).links[0].url.split("/p/")[1];
  assert.equal(banco.obterProposta(token).dados.corretor.usuarioId, eu.id);
  banco.aceitarProposta(token, "Enfermaria", 100);
  const quantos = async (c) => (await (await pedir(c, "/api/aceites")).json()).length;
  assert.equal(await quantos(um), 1);
  assert.equal(await quantos(dois), 0);
  assert.equal(await quantos(admin), 0);
});

test("planos e documentos: todos consultam, só o administrador altera", async (t) => {
  const { banco, pedir, admin, um } = await doisCorretores(t);
  const plano = { nome: "PLANO NOVO", categoria: "PF" };
  const antes = listarDocumentos(banco).length;
  const doc = (await (await pedir(admin, "/api/documentos", "POST", { nome: "RG", tipo: "PF", cartao: "PLAM SAÚDE" })).json());
  const docId = doc.id;
  const proibidos = [
    ["/api/planos", "POST", plano], ["/api/planos/plam-saude-pf", "PUT", plano], ["/api/planos/plam-saude-pf", "DELETE"],
    ["/api/documentos", "POST", { nome: "CPF" }], [`/api/documentos/${docId}`, "PUT", { nome: "Outro" }], [`/api/documentos/${docId}`, "DELETE"],
    ["/api/ler-tabela", "POST", {}], ["/api/uploads", "POST", {}],
  ];
  for (const [rota, metodo, json] of proibidos) assert.equal((await pedir(um, rota, metodo, json)).status, 403, `${metodo} ${rota}`);
  // Nada mudou, e a consulta segue aberta.
  assert.ok(banco.obterPlano("plam-saude-pf"));
  assert.equal(listarDocumentos(banco).length, antes + 1);
  assert.equal((await pedir(um, "/api/planos")).status, 200);
  assert.deepEqual((await (await pedir(um, "/api/documentos")).json()).find((c) => c.nome === "PLAM SAÚDE").documentos.map((d) => d.nome), ["RG"]);
  // O administrador continua alterando.
  assert.equal((await pedir(admin, "/api/planos", "POST", plano)).status, 201);
  assert.equal((await pedir(admin, `/api/documentos/${docId}?tipo=PF&cartao=${encodeURIComponent("PLAM SAÚDE")}`, "DELETE")).status, 204);
  // A cotação do usuário continua usando os planos.
  assert.equal((await pedir(um, "/api/propostas/previa", "POST", pedido)).status, 200);
});

const EMAIL_LINK = () => ({ estado: "ativo", url: "http://exemplo:9090", local: false });

test("novo usuário precisa de e-mail válido e que ainda não exista", async (t) => {
  const { pedir, entrar } = await subir(t);
  const admin = (await entrar("chefe", SENHA_ADMIN)).cookie;
  const criar = (extra) => pedir(admin, "/api/usuarios", "POST", { nome: "Corretor de Teste", login: "novo.um", senha: "senha-boa-1234", ...extra });
  assert.equal((await criar({})).status, 400);
  assert.equal((await criar({ email: "sem-arroba" })).status, 400);
  const ok = await criar({ email: "Novo@Exemplo.com" });
  assert.equal(ok.status, 201);
  const u = await ok.json();
  assert.equal(u.email, "novo@exemplo.com");
  assert.equal((await pedir(admin, "/api/usuarios", "POST", { nome: "Corretor de Teste", login: "novo.dois", email: "NOVO@exemplo.com", senha: "senha-boa-1234" })).status, 400);
  // Dois pedidos iguais ao mesmo tempo: um cria, o outro recebe o aviso, sem erro no servidor.
  const juntos = await Promise.all([1, 2].map(() => pedir(admin, "/api/usuarios", "POST", { nome: "Corretor de Teste", login: "ao.mesmo.tempo", email: "juntos@exemplo.com", senha: "senha-boa-1234" })));
  assert.deepEqual(juntos.map((r) => r.status).sort(), [201, 400]);
  // O usuário e o administrador alteram o e-mail, sem repetir o de outro.
  const comum = (await entrar("novo.um", "senha-boa-1234")).cookie;
  await pedir(comum, "/api/config", "PUT", { email: "outro@exemplo.com" });
  assert.equal((await (await pedir(comum, "/api/eu")).json()).email, "outro@exemplo.com");
  // Salvar o mesmo e-mail é permitido, e o cadastro de usuários mostra a alteração.
  assert.equal((await pedir(comum, "/api/config", "PUT", { email: "outro@exemplo.com" })).status, 200);
  const cadastro = await (await pedir(admin, "/api/usuarios")).json();
  assert.equal(cadastro.find((x) => x.login === "novo.um").email, "outro@exemplo.com");
  const chefe = await (await pedir(admin, "/api/eu")).json();
  assert.equal((await pedir(admin, `/api/usuarios/${chefe.id}`, "PUT", { email: "outro@exemplo.com", senha: "senha-que-nao-vale" })).status, 400);
  // O erro no e-mail não pode deixar a senha trocada pela metade.
  assert.equal((await entrar("chefe", "senha-que-nao-vale")).status, 401);
  assert.equal((await pedir(admin, `/api/usuarios/${chefe.id}`, "PUT", { email: "chefe@exemplo.com" })).status, 200);
});

async function comRecuperacao(t) {
  const enviados = [];
  const ctx = await subir(t, undefined, undefined, EMAIL_LINK, async (m) => { enviados.push(m); });
  const admin = (await ctx.entrar("chefe", SENHA_ADMIN)).cookie;
  await ctx.pedir(admin, "/api/usuarios", "POST", { nome: "Corretor de Teste", login: "corretor1", email: "corretor@exemplo.com", senha: "senha-do-corretor" });
  const formulario = (rota, dados) => fetch(ctx.base + rota, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(dados) });
  return { ...ctx, admin, enviados, formulario };
}
const tokenDe = (m) => m.texto.match(/token=([\w-]+)/)[1];

test("recupera a senha pelo e-mail, e o link só vale uma vez", async (t) => {
  const { base, banco, entrar, enviados, formulario } = await comRecuperacao(t);
  assert.match(await (await fetch(base + "/login")).text(), /Esqueci minha senha/);
  const r = await formulario("/login/recuperar", { email: "CORRETOR@exemplo.com" });
  assert.equal(r.status, 200);
  assert.match(await r.text(), /Se este e-mail estiver cadastrado/);
  assert.equal(enviados.length, 1);
  assert.equal(enviados[0].para, "corretor@exemplo.com");
  assert.ok(enviados[0].texto.includes("http://exemplo:9090/login/redefinir?token="));
  assert.ok(!enviados[0].texto.includes("senha-do-corretor"));
  const token = tokenDe(enviados[0]);
  // O banco guarda só o hash do link.
  assert.equal(JSON.stringify(banco.db.prepare("SELECT * FROM recuperacoes_senha").all()).includes(token), false);
  const pagina = await fetch(`${base}/login/redefinir?token=${token}`);
  assert.equal(pagina.status, 200);
  assert.equal(pagina.headers.get("referrer-policy"), "no-referrer");
  assert.equal((await formulario("/login/redefinir", { token, senha: "curta", repete: "curta" })).status, 400);
  assert.equal((await formulario("/login/redefinir", { token, senha: "nova-senha-longa", repete: "outra-senha-longa" })).status, 400);
  assert.equal((await formulario("/login/redefinir", { token, senha: "nova-senha-longa", repete: "nova-senha-longa" })).status, 200);
  assert.equal((await entrar("corretor1", "senha-do-corretor")).status, 401);
  assert.equal((await entrar("corretor1", "nova-senha-longa")).status, 303);
  assert.equal((await fetch(`${base}/login/redefinir?token=${token}`)).status, 400);
  assert.equal((await formulario("/login/redefinir", { token, senha: "terceira-senha", repete: "terceira-senha" })).status, 400);
});

test("a recuperação não revela quem está cadastrado e não abre para quem foi desativado", async (t) => {
  const { pedir, admin, enviados, formulario } = await comRecuperacao(t);
  const existe = await (await formulario("/login/recuperar", { email: "corretor@exemplo.com" })).text();
  const naoExiste = await (await formulario("/login/recuperar", { email: "ninguem@exemplo.com" })).text();
  assert.equal(existe, naoExiste);
  assert.equal(enviados.length, 1);
  // Pedido repetido não dispara outro e-mail.
  await formulario("/login/recuperar", { email: "corretor@exemplo.com" });
  assert.equal(enviados.length, 1);
  const u = (await (await pedir(admin, "/api/usuarios")).json()).find((x) => x.login === "corretor1");
  const token = tokenDe(enviados[0]);
  await pedir(admin, `/api/usuarios/${u.id}`, "PUT", { ativo: false });
  assert.equal((await formulario("/login/redefinir", { token, senha: "nova-senha-longa", repete: "nova-senha-longa" })).status, 400);
});

test("o link vencido não serve, e sem e-mail configurado a tela avisa", async (t) => {
  const { banco, enviados, formulario } = await comRecuperacao(t);
  await formulario("/login/recuperar", { email: "corretor@exemplo.com" });
  banco.db.exec("UPDATE recuperacoes_senha SET expira_em = 1");
  const token = tokenDe(enviados[0]);
  assert.equal((await formulario("/login/redefinir", { token, senha: "nova-senha-longa", repete: "nova-senha-longa" })).status, 400);
  assert.equal((await formulario("/login/redefinir", { token: "inventado", senha: "nova-senha-longa", repete: "nova-senha-longa" })).status, 400);
  const sem = await subir(t);
  assert.match(await (await fetch(sem.base + "/login/recuperar")).text(), /ainda não foi configurada/);
  // Com link local, o e-mail levaria a um endereço que só abre no servidor.
  const local = await subir(t, undefined, undefined, () => ({ estado: "ativo", url: "http://127.0.0.1:9090", local: true }), async () => {});
  assert.match(await (await fetch(local.base + "/login/recuperar")).text(), /ainda não foi configurada/);
});

test("o envio funciona de verdade por SMTP", async (t) => {
  const recebido = [];
  const smtp = net.createServer((c) => {
    let dados = false;
    c.write("220 teste\r\n");
    c.on("data", (b) => {
      const texto = b.toString();
      if (dados) {
        recebido.push(texto);
        if (texto.includes("\r\n.\r\n")) { dados = false; c.write("250 ok\r\n"); }
        return;
      }
      if (/^DATA/i.test(texto)) { dados = true; c.write("354 envie\r\n"); return; }
      if (/^QUIT/i.test(texto)) { c.end("221 tchau\r\n"); return; }
      c.write("250 ok\r\n");
    });
  });
  await new Promise((ok) => smtp.listen(0, "127.0.0.1", ok));
  t.after(() => new Promise((fim) => smtp.close(fim)));
  assert.equal(criarEnviadorDeEmail({}), null);
  const enviar = criarEnviadorDeEmail({ SMTP_HOST: "127.0.0.1", SMTP_PORTA: String(smtp.address().port), SMTP_REMETENTE: "cotador@exemplo.com" });
  await enviar({ para: "corretor@exemplo.com", assunto: "Assunto de teste", texto: "Corpo de teste" });
  const mensagem = recebido.join("");
  assert.ok(mensagem.includes("corretor@exemplo.com") && mensagem.includes("Assunto de teste") && mensagem.includes("Corpo de teste"));
});

async function comPermissoes(t, permissoes) {
  const ctx = await subir(t, undefined, undefined, EMAIL_LINK);
  const admin = (await ctx.entrar("chefe", SENHA_ADMIN)).cookie;
  await ctx.pedir(admin, "/api/usuarios", "POST", { nome: "Corretor de Teste", login: "corretor1", email: "c@exemplo.com", senha: "senha-do-corretor", permissoes });
  return { ...ctx, admin, comum: (await ctx.entrar("corretor1", "senha-do-corretor")).cookie };
}

test("sem escolher, o usuário fica com o acesso padrão, e o administrador com tudo", async (t) => {
  const { pedir, admin, entrar } = await comPermissoes(t);
  assert.deepEqual((await (await pedir(admin, "/api/eu")).json()).permissoes, { inicio: "editar", kanban: "editar", cotacao: "editar", estudo: "editar", planos: "editar", documentos: "editar", historico: "editar", aceites: "editar", contratos: "editar", financeiro: "editar", resgate: "editar", clientes: "editar", mensagens: "editar", assistente: "editar", site: "editar", posts: "editar", muse: "editar" });
  const comum = (await entrar("corretor1", "senha-do-corretor")).cookie;
  assert.deepEqual((await (await pedir(comum, "/api/eu")).json()).permissoes, { inicio: "ver", kanban: "editar", cotacao: "editar", estudo: "editar", planos: "ver", documentos: "ver", historico: "editar", aceites: "editar", contratos: "editar", financeiro: "nenhum", resgate: "editar", clientes: "nenhum", mensagens: "editar", assistente: "editar", site: "nenhum", posts: "editar", muse: "editar" });
});

test("sem acesso a uma tela, as rotas dela ficam fechadas", async (t) => {
  const { pedir, comum } = await comPermissoes(t, { cotacao: "editar", planos: "nenhum", documentos: "nenhum", historico: "nenhum", aceites: "nenhum", contratos: "nenhum" });
  for (const rota of ["/api/documentos", "/api/cotacoes", "/api/aceites", "/api/contratos"]) assert.equal((await pedir(comum, rota)).status, 403, rota);
  assert.equal((await pedir(comum, "/api/planos")).status, 200);
  assert.equal((await pedir(comum, "/api/propostas/previa", "POST", pedido)).status, 200);
  // Cotação com edição salva mesmo sem ver a tela de histórico.
  assert.equal((await pedir(comum, "/api/cotacoes", "POST", cotacao())).status, 201);
});

test("sem nenhuma tela, a pessoa só acessa os próprios dados", async (t) => {
  const { pedir, comum } = await comPermissoes(t, { cotacao: "nenhum", planos: "nenhum", documentos: "nenhum", historico: "nenhum", aceites: "nenhum", contratos: "nenhum" });
  assert.equal((await pedir(comum, "/api/planos")).status, 403);
  assert.equal((await pedir(comum, "/api/propostas/previa", "POST", pedido)).status, 403);
  assert.equal((await pedir(comum, "/api/eu")).status, 200);
  assert.equal((await pedir(comum, "/api/config")).status, 200);
});

test("só com Contratos vendidos, a pessoa recebe a lista de planos para o campo plano", async (t) => {
  const { pedir, comum } = await comPermissoes(t, { cotacao: "nenhum", planos: "nenhum", documentos: "nenhum", historico: "nenhum", aceites: "nenhum", contratos: "editar" });
  assert.equal((await pedir(comum, "/api/planos")).status, 200);
  assert.equal((await pedir(comum, "/api/documentos")).status, 403);
});

test("com visualização, consulta e não altera", async (t) => {
  const { banco, pedir, admin, comum } = await comPermissoes(t, { cotacao: "ver", planos: "ver", documentos: "ver", historico: "ver", aceites: "ver", contratos: "ver" });
  const eu = await (await pedir(comum, "/api/eu")).json();
  for (const rota of ["/api/planos", "/api/documentos", "/api/cotacoes", "/api/aceites", "/api/contratos"]) assert.equal((await pedir(comum, rota)).status, 200, rota);
  assert.equal((await pedir(comum, "/api/propostas/previa", "POST", pedido)).status, 200);
  const c = banco.salvarCotacao({ ...cotacao(), usuarioId: eu.id }).cotacao;
  const proibidos = [
    ["/api/cotacoes", "POST", cotacao()], [`/api/cotacoes/${c.id}`, "PUT", cotacao()], [`/api/cotacoes/${c.id}`, "PATCH", { status: "Vendida" }], [`/api/cotacoes/${c.id}`, "DELETE"], [`/api/cotacoes/${c.id}/contrato`, "POST", { ...contrato(), plano: "PLAM SAÚDE" }],
    ["/api/propostas", "POST", { ...pedido, fone: "34999990000" }], ["/api/propostas/comparativo", "POST", { ...pedido, planos: ["plam-saude-pf", "plamedh-pf"] }],
    ["/api/planos", "POST", { nome: "X", categoria: "PF" }], ["/api/documentos", "POST", { nome: "Y" }], ["/api/aceites/qualquer/documentos", "POST", {}], ["/api/aceites/qualquer", "DELETE"],
    ["/api/contratos", "POST", contrato()], ["/api/contratos/qualquer", "PUT", contrato()], ["/api/contratos/qualquer/contato", "PATCH", { feito: true }], ["/api/contratos/qualquer", "DELETE"],
  ];
  for (const [rota, metodo, json] of proibidos) assert.equal((await pedir(comum, rota, metodo, json)).status, 403, `${metodo} ${rota}`);
  // A permissão muda na hora, sem precisar entrar de novo.
  const editar = { cotacao: "editar", planos: "editar", documentos: "editar", historico: "editar", aceites: "editar", contratos: "editar" };
  assert.equal((await pedir(admin, `/api/usuarios/${eu.id}`, "PUT", { permissoes: editar })).status, 200);
  assert.equal((await pedir(comum, "/api/planos", "POST", { nome: "X", categoria: "PF" })).status, 201);
  assert.equal((await pedir(admin, `/api/usuarios/${eu.id}`, "PUT", { permissoes: { ...editar, planos: "nada" } })).status, 400);
});

const contrato = (extra = {}) => ({ nome: "Maria da Silva", fone: "(34) 99999-1111", plano: "AMIL OURO", valor: 450.9, ativacao: "2026-11-20", ...extra });

test("contratos vendidos: cada usuário vê e altera só os próprios, inclusive o administrador", async (t) => {
  const { pedir, admin, comum } = await comPermissoes(t);
  const doCorretor = await (await pedir(comum, "/api/contratos", "POST", contrato())).json();
  assert.equal(doCorretor.fone, "34999991111");
  assert.equal(doCorretor.valor, 450.9);
  assert.equal(doCorretor.contatoEm, null);
  assert.ok(!("usuarioId" in doCorretor));
  const doAdmin = await (await pedir(admin, "/api/contratos", "POST", contrato({ nome: "João" }))).json();
  assert.deepEqual((await (await pedir(comum, "/api/contratos")).json()).map((c) => c.nome), ["Maria da Silva"]);
  assert.deepEqual((await (await pedir(admin, "/api/contratos")).json()).map((c) => c.nome), ["João"]);
  // O contrato de outro login não é encontrado, nem para o administrador.
  for (const [rota, metodo, json] of [[`/api/contratos/${doCorretor.id}`, "PUT", contrato()], [`/api/contratos/${doCorretor.id}/contato`, "PATCH", { feito: true }], [`/api/contratos/${doCorretor.id}`, "DELETE"]]) {
    assert.equal((await pedir(admin, rota, metodo, json)).status, 404, `${metodo} ${rota}`);
  }
  assert.equal((await pedir(comum, `/api/contratos/${doAdmin.id}`, "DELETE")).status, 404);
  // Contato feito; mudar a data de ativação volta o contato para pendente.
  const feito = await (await pedir(comum, `/api/contratos/${doCorretor.id}/contato`, "PATCH", { feito: true })).json();
  assert.ok(feito.contatoEm);
  const mesmaData = await (await pedir(comum, `/api/contratos/${doCorretor.id}`, "PUT", contrato({ valor: 500 }))).json();
  assert.ok(mesmaData.contatoEm);
  assert.equal(mesmaData.valor, 500);
  const outraData = await (await pedir(comum, `/api/contratos/${doCorretor.id}`, "PUT", contrato({ ativacao: "2026-12-01" }))).json();
  assert.equal(outraData.contatoEm, null);
  assert.equal((await pedir(comum, `/api/contratos/${doCorretor.id}`, "DELETE")).status, 204);
  assert.deepEqual(await (await pedir(comum, "/api/contratos")).json(), []);
});

test("contratos vendidos: documentos do cliente só para o dono do contrato", async (t) => {
  const { base, banco, pedir, admin, comum } = await comPermissoes(t);
  const c = await (await pedir(comum, "/api/contratos", "POST", contrato())).json();
  assert.deepEqual(c.arquivos, []);
  const enviar = (cookie, dados, nome) => fetch(`${base}/api/contratos/${c.id}/arquivos`, { method: "POST", headers: { cookie, "Content-Type": "application/octet-stream", "X-Nome-Arquivo": encodeURIComponent(nome) }, body: dados });
  const pdf = Buffer.from("%PDF-1.4\nconteudo de teste");
  const r = await enviar(comum, pdf, "RG da Maria.pdf");
  assert.equal(r.status, 201);
  const arquivo = await r.json();
  assert.equal(arquivo.nome, "RG da Maria.pdf");
  assert.equal(arquivo.tipo, "application/pdf");
  assert.equal(arquivo.tamanho, pdf.length);
  // Só PDF e imagem, conferidos pelo conteúdo; o nome não leva pastas.
  assert.equal((await enviar(comum, Buffer.from("MZ executavel"), "virus.pdf")).status, 400);
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  assert.equal((await (await enviar(comum, png, "C:\\fotos\\..\\cnh.png")).json()).nome, "cnh.png");
  const lista = await (await pedir(comum, "/api/contratos")).json();
  assert.deepEqual(lista[0].arquivos.map((a) => a.nome), ["RG da Maria.pdf", "cnh.png"]);
  const baixado = await pedir(comum, `/api/contratos/${c.id}/arquivos/${arquivo.id}?baixar=1`);
  assert.equal(baixado.status, 200);
  assert.equal(baixado.headers.get("content-type"), "application/pdf");
  assert.match(baixado.headers.get("content-disposition"), /^attachment; filename\*=UTF-8''RG%20da%20Maria\.pdf$/);
  assert.equal(baixado.headers.get("cache-control")?.includes("no-store"), true);
  assert.deepEqual(Buffer.from(await baixado.arrayBuffer()), pdf);
  // Outro login, mesmo o administrador, não vê, não envia e não apaga.
  assert.equal((await pedir(admin, `/api/contratos/${c.id}/arquivos/${arquivo.id}`)).status, 404);
  assert.equal((await enviar(admin, pdf, "x.pdf")).status, 404);
  assert.equal((await pedir(admin, `/api/contratos/${c.id}/arquivos/${arquivo.id}`, "DELETE")).status, 404);
  assert.equal((await pedir(comum, `/api/contratos/${c.id}/arquivos/${arquivo.id}`, "DELETE")).status, 204);
  assert.equal((await pedir(comum, `/api/contratos/${c.id}/arquivos/${arquivo.id}`)).status, 404);
  // Excluir o contrato manda para a lixeira; apagar de lá tira os documentos do disco. O conteúdo nunca entra no banco.
  const marca = "DOCUMENTO-PESSOAL-DO-CLIENTE";
  const grande = Buffer.concat([Buffer.from(`%PDF-1.4\n${marca}\n`), Buffer.alloc(2 * 1024 * 1024, 7)]);
  assert.equal((await enviar(comum, grande, "grande.pdf")).status, 201);
  const naPasta = () => readdirSync(banco.pastaDocumentos);
  assert.ok(naPasta().some((n) => readFileSync(join(banco.pastaDocumentos, n)).equals(grande)));
  assert.ok(!readFileSync(banco.caminho).includes(marca));
  assert.equal((await pedir(comum, `/api/contratos/${c.id}`, "DELETE")).status, 204);
  assert.equal(banco.db.prepare("SELECT COUNT(*) AS n FROM contratos_arquivos").get().n, 0);
  assert.ok(naPasta().length > 0);
  for (const l of banco.listarLixeira()) banco.apagarDaLixeira(l.id);
  assert.equal(banco.db.prepare("PRAGMA freelist_count").get().freelist_count, 0);
  assert.deepEqual(naPasta(), []);
  assert.ok(!readFileSync(banco.caminho).includes(marca), "o conteúdo do documento ficou no arquivo do banco");
});

test("contratos vendidos: dados obrigatórios conferidos no servidor", async (t) => {
  const { pedir, comum } = await comPermissoes(t);
  for (const errado of [{ nome: "" }, { fone: "3499" }, { plano: " " }, { valor: 0 }, { valor: "450" }, { ativacao: "" }, { ativacao: "2026-02-30" }, { ativacao: "20/11/2026" }]) {
    assert.equal((await pedir(comum, "/api/contratos", "POST", contrato(errado))).status, 400, JSON.stringify(errado));
  }
});

test("LOGIN_REDEFINIR_SENHA recupera o acesso do administrador", async (t) => {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-usr-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const banco = new Banco(join(pasta, "c.db"), seed);
  const admin = banco.criarUsuario({ login: "chefe", senhaHash: gerarHash("senha-esquecida"), perfil: "admin" });
  const abrir = (env) => criarApp({ banco, pastaPublica: join(raiz, "public"), pastaUploads: join(pasta, "u"), pastaBackups: join(pasta, "b"), env, exigirLogin: true });
  // Sem o pedido, o .env não muda a senha que já existe.
  abrir({ LOGIN_USUARIO: "chefe", LOGIN_SENHA: "senha-do-env" });
  assert.ok(conferirSenha("senha-esquecida", banco.lerHashDaSenha(admin.id)));
  abrir({ LOGIN_USUARIO: "chefe", LOGIN_SENHA: "senha-do-env", LOGIN_REDEFINIR_SENHA: "1" });
  assert.ok(conferirSenha("senha-do-env", banco.lerHashDaSenha(admin.id)));
  banco.fechar();
});

test("a tela só mostra ao administrador o que é dele", () => {
  const html = readFileSync(join(raiz, "public", "index.html"), "utf8");
  assert.ok(!html.includes('data-view="corretor"'));
  assert.match(html, /id="novo" data-edita="planos" hidden/);
  assert.match(html, /<form id="doc-form"[^>]*data-edita="documentos" hidden/);
  // Os itens do administrador começam fechados, e o caminho até eles só aparece para ele.
  for (const [id, item] of [["cfg-atualizar", "atualizar"], ["b-file", "backup"], ["usr-form", "usuarios"]]) {
    const antes = html.slice(0, html.indexOf(`id="${id}"`));
    assert.match(antes.slice(antes.lastIndexOf('class="panel')), new RegExp(`^class="panel cfg-painel[^"]*" data-cfg="${item}" hidden`), id);
    assert.match(html, new RegExp(`data-abre="${item}" data-admin hidden`), item);
  }
});

test("cada login vê e altera só as próprias corretoras e regras de comissão; as antigas ficam com o administrador", async (t) => {
  const ctx = await subir(t, undefined, (banco) => banco.criarCorretora("Antiga"));
  const { pedir, entrar } = ctx;
  const admin = (await entrar("chefe", SENHA_ADMIN)).cookie;
  const permissoes = { cotacao: "editar", planos: "ver", documentos: "ver", historico: "editar", aceites: "editar", contratos: "editar", financeiro: "editar" };
  await pedir(admin, "/api/usuarios", "POST", { nome: "Corretor de Teste", login: "corretor1", email: "c1@exemplo.com", senha: "senha-do-corretor", permissoes });
  const um = (await entrar("corretor1", "senha-do-corretor")).cookie;
  const nomes = async (cookie) => (await (await pedir(cookie, "/api/financeiro/corretoras")).json()).map((c) => c.nome);
  // A corretora sem dono, de antes da separação, vai para o administrador que abrir o Financeiro.
  assert.deepEqual(await nomes(um), []);
  assert.deepEqual(await nomes(admin), ["Antiga"]);
  assert.deepEqual(await nomes(um), []);
  // O mesmo nome pode existir em logins diferentes.
  const minha = await (await pedir(um, "/api/financeiro/corretoras", "POST", { nome: "Antiga" })).json();
  assert.equal((await pedir(um, "/api/financeiro/corretoras", "POST", { nome: "antiga" })).status, 400);
  const [doAdmin] = await (await pedir(admin, "/api/financeiro/corretoras")).json();
  const regra = { nome: "AMIL OURO", segmento: "PF", parcelas: [100] };
  assert.equal((await pedir(um, `/api/financeiro/corretoras/${doAdmin.id}/regras`, "POST", regra)).status, 404);
  assert.equal((await pedir(um, `/api/financeiro/corretoras/${doAdmin.id}`, "PUT", { nome: "Roubada" })).status, 404);
  assert.equal((await pedir(um, `/api/financeiro/corretoras/${doAdmin.id}`, "DELETE")).status, 404);
  const r = await (await pedir(admin, `/api/financeiro/corretoras/${doAdmin.id}/regras`, "POST", regra)).json();
  assert.equal((await pedir(um, `/api/financeiro/regras/${r.id}`, "PUT", regra)).status, 404);
  assert.equal((await pedir(um, `/api/financeiro/regras/${r.id}`, "DELETE")).status, 404);
  // O contrato de um login não usa a regra de outro.
  const c = await (await pedir(um, "/api/contratos", "POST", { nome: "Maria", fone: "34999991111", plano: "AMIL OURO", valor: 300, ativacao: "2026-11-20" })).json();
  assert.equal((await pedir(um, `/api/contratos/${c.id}/comissao`, "PATCH", { regraId: r.id })).status, 400);
  const minhaRegra = await (await pedir(um, `/api/financeiro/corretoras/${minha.id}/regras`, "POST", regra)).json();
  assert.equal((await pedir(um, `/api/contratos/${c.id}/comissao`, "PATCH", { regraId: minhaRegra.id })).status, 200);
  assert.deepEqual((await (await pedir(um, "/api/financeiro/corretoras")).json()).map((x) => [x.nome, x.regras.length, x.usuarioId]), [["Antiga", 1, undefined]]);
  // A comissão vitalícia é só do administrador, em qualquer corretora. Os outros não a cadastram nem mudam.
  const vit = { ...regra, vitalicio: 1 }, rotaRegras = `/api/financeiro/corretoras/${minha.id}/regras`;
  assert.equal((await pedir(um, rotaRegras, "POST", vit)).status, 403);
  assert.equal((await pedir(um, rotaRegras, "POST", [regra, vit])).status, 403);
  assert.equal((await pedir(um, `/api/financeiro/regras/${minhaRegra.id}`, "PUT", vit)).status, 403);
  assert.equal((await (await pedir(admin, `/api/financeiro/regras/${r.id}`, "PUT", vit)).json()).vitalicio, 1);
  // Quem não é administrador edita o resto da regra sem perder nem mudar o vitalício que ela já tinha.
  ctx.banco.gravarRegra(minhaRegra.id, { ...minhaRegra, vitalicio: 1 });
  assert.equal((await (await pedir(um, `/api/financeiro/regras/${minhaRegra.id}`, "PUT", { ...regra, parcelas: [40] })).json()).vitalicio, 1);
  assert.equal((await pedir(um, `/api/financeiro/regras/${minhaRegra.id}`, "PUT", { ...regra, vitalicio: 0 })).status, 403);
});

test("o cookie da sessão só é marcado como seguro quando o acesso vem por HTTPS", async (t) => {
  const { base } = await subir(t);
  const entrar = (cabecalhos = {}) => fetch(base + "/login", { method: "POST", redirect: "manual", headers: { "Content-Type": "application/x-www-form-urlencoded", ...cabecalhos }, body: new URLSearchParams({ usuario: "chefe", senha: SENHA_ADMIN }) });
  assert.doesNotMatch((await entrar()).headers.get("set-cookie"), /Secure/);
  assert.match((await entrar({ "X-Forwarded-Proto": "https" })).headers.get("set-cookie"), /; Secure$/);
});

test("encher a lista de tentativas com logins falsos não zera o bloqueio de quem errou a senha", () => {
  const agora = Date.now();
  const mapa = new Map([["alvo", { n: 4, ate: 0, em: agora }], ["bloqueado", { n: 0, ate: agora + 60_000, em: agora - 3_600_000 }], ["velho", { n: 1, ate: 0, em: agora - 3_600_000 }]]);
  for (let i = 0; i < 20; i++) mapa.set(`falso-${i}`, { n: 1, ate: 0, em: agora - 3_600_000 });
  podar(mapa, (f) => f.ate > agora || agora - f.em < 600_000, 10);
  assert.deepEqual([...mapa.keys()], ["alvo", "bloqueado"]);
  // Passando do limite só com entradas válidas, saem as mais antigas.
  const cheio = new Map(Array.from({ length: 5 }, (_, i) => [`k${i}`, i]));
  podar(cheio, () => true, 3);
  assert.deepEqual([...cheio.keys()], ["k2", "k3", "k4"]);
});

test("todo item do menu aparece na tela de usuários para ser liberado", async () => {
  const { TELAS_DO_SISTEMA, VIEW_PARA_TELA, VIEWS_LIVRES } = await import("../public/js/telas.js");
  const { TELAS } = await import("../server/permissoes.js");
  const telas = TELAS_DO_SISTEMA.map((t) => t.tela);
  const html = readFileSync(join(raiz, "public", "index.html"), "utf8");
  const menu = [...html.matchAll(/<button[^>]*data-view="([\w-]+)"/g)].map((m) => m[1]);
  assert.ok(menu.length >= 10);
  for (const view of menu) {
    if (VIEWS_LIVRES.includes(view)) continue;
    const tela = VIEW_PARA_TELA[view] ?? view;
    assert.ok(telas.includes(tela), `O menu "${view}" não está na lista de telas da tela de usuários (public/js/telas.js).`);
  }
  // O servidor protege exatamente as mesmas telas, e cada uma tem nome e acesso padrão.
  assert.deepEqual(TELAS, telas);
  for (const t of TELAS_DO_SISTEMA) assert.ok(t.nome && ["nenhum", "ver", "editar"].includes(t.padrao), t.tela);
});

test("o Resgate tem acesso próprio; quem não tinha a tela salva fica com o acesso do Histórico", async () => {
  const { permissoesDoUsuario } = await import("../server/permissoes.js");
  assert.equal(permissoesDoUsuario("usuario", JSON.stringify({ historico: "ver" })).resgate, "ver");
  assert.equal(permissoesDoUsuario("usuario", JSON.stringify({ historico: "nenhum" })).resgate, "nenhum");
  assert.equal(permissoesDoUsuario("usuario", JSON.stringify({ historico: "editar", resgate: "nenhum" })).resgate, "nenhum");
  assert.equal(permissoesDoUsuario("usuario", "").resgate, "editar");
  assert.equal(permissoesDoUsuario("admin", JSON.stringify({ resgate: "nenhum" })).resgate, "editar");
});

test("Histórico: a venda leva o cliente para Contratos Vendidos e deixa a cotação como Vendida, uma vez só", async (t) => {
  const { pedir, um, dois } = await doisCorretores(t);
  const c = await (await pedir(um, "/api/cotacoes", "POST", cotacao({ planos: [{ id: "amil-pme-prata-40", nome: "AMIL PRATA 40%", enf: 380.5, apto: 420 }] }))).json();
  assert.equal(c.emContratos, false);
  const venda = { plano: "AMIL PRATA 40%", valor: 420, ativacao: "2026-12-01", nome: "Maria", fone: "(34) 99999-0000", email: "" };
  const lista = async () => (await pedir(um, "/api/cotacoes")).json();
  // Outro corretor não vende a cotação de ninguém, nem descobre que ela existe.
  assert.equal((await pedir(dois, `/api/cotacoes/${c.id}/contrato`, "POST", venda)).status, 404);
  // Sem a data de ativação, nada muda.
  assert.equal((await pedir(um, `/api/cotacoes/${c.id}/contrato`, "POST", { ...venda, ativacao: "" })).status, 400);
  assert.equal((await lista())[0].status, "Enviada");
  const r = await pedir(um, `/api/cotacoes/${c.id}/contrato`, "POST", venda);
  assert.equal(r.status, 201);
  const corpo = await r.json();
  assert.deepEqual([corpo.cotacao.status, corpo.cotacao.emContratos], ["Vendida", true]);
  const contratos = await (await pedir(um, "/api/contratos")).json();
  assert.deepEqual(contratos.map((k) => [k.id, k.nome, k.fone, k.plano, k.valor, k.ativacao]), [[corpo.contratoId, "Maria", "34999990000", "AMIL PRATA 40%", 420, "2026-12-01"]]);
  assert.deepEqual(await (await pedir(dois, "/api/contratos")).json(), []);
  // As outras cotações do mesmo cliente também ficam como em Contratos Vendidos e não geram outro contrato.
  const outra = await (await pedir(um, "/api/cotacoes", "POST", cotacao({ mensagem: "Outra" }))).json();
  assert.equal(outra.emContratos, true);
  assert.equal((await pedir(um, `/api/cotacoes/${outra.id}/contrato`, "POST", venda)).status, 409);
  // Trocar o telefone no contrato não solta o cliente; excluir o contrato libera de novo e a cotação volta para Em Negociação.
  assert.equal((await pedir(um, `/api/contratos/${corpo.contratoId}`, "PUT", { ...venda, fone: "34988887777" })).status, 200);
  assert.ok((await lista()).every((x) => x.emContratos));
  assert.equal((await pedir(um, `/api/contratos/${corpo.contratoId}`, "DELETE")).status, 204);
  assert.ok((await lista()).every((x) => !x.emContratos));
  assert.equal((await lista()).find((x) => x.id === c.id).status, "Em Negociação");
});

test("Histórico: vender pede edição no Histórico e em Contratos Vendidos", async (t) => {
  const { banco, pedir, comum } = await comPermissoes(t, { cotacao: "editar", planos: "ver", documentos: "ver", historico: "editar", aceites: "editar", contratos: "ver" });
  const eu = await (await pedir(comum, "/api/eu")).json();
  const c = banco.salvarCotacao({ ...cotacao(), usuarioId: eu.id }).cotacao;
  const venda = { plano: "PLAM SAÚDE", valor: 2, ativacao: "2026-12-01", nome: "Maria", fone: "34999990000" };
  assert.equal((await pedir(comum, `/api/cotacoes/${c.id}/contrato`, "POST", venda)).status, 403);
  // Só a situação continua podendo ser trocada.
  assert.equal((await pedir(comum, `/api/cotacoes/${c.id}`, "PATCH", { status: "Vendida" })).status, 200);
  assert.equal(banco.listarContratos({ usuarioId: eu.id }).length, 0);
});

test("Histórico: tirar a cotação de Vendida tira de Contratos Vendidos o contrato que ela gerou", async (t) => {
  const { pedir, um } = await doisCorretores(t);
  const c = await (await pedir(um, "/api/cotacoes", "POST", cotacao())).json();
  const venda = { plano: "PLAM SAÚDE", valor: 2, ativacao: "2026-12-01", nome: "Maria", fone: "34999990000" };
  const { contratoId } = await (await pedir(um, `/api/cotacoes/${c.id}/contrato`, "POST", venda)).json();
  const r = await (await pedir(um, `/api/cotacoes/${c.id}`, "PATCH", { status: "Em Negociação" })).json();
  assert.deepEqual([r.status, r.contratoRemovido, r.emContratos], ["Em Negociação", true, false]);
  assert.deepEqual(await (await pedir(um, "/api/contratos")).json(), []);
  assert.equal((await pedir(um, `/api/contratos/${contratoId}`, "DELETE")).status, 404);
  // Vendida de novo abre a venda outra vez; trocar entre outras situações não mexe em nada.
  assert.equal((await pedir(um, `/api/cotacoes/${c.id}/contrato`, "POST", venda)).status, 201);
  // Contrato cadastrado direto na tela (ou vindo do Aceites) fica, mesmo com o mesmo telefone.
  const direto = await (await pedir(um, "/api/contratos", "POST", { ...venda, nome: "Maria (direto)" })).json();
  assert.equal((await (await pedir(um, `/api/cotacoes/${c.id}`, "PATCH", { status: "Negativa" })).json()).contratoRemovido, true);
  assert.deepEqual((await (await pedir(um, "/api/contratos")).json()).map((k) => k.id), [direto.id]);
  assert.equal((await (await pedir(um, `/api/cotacoes/${c.id}`, "PATCH", { status: "Enviada" })).json()).contratoRemovido, false);
});

test("Histórico: sem editar Contratos Vendidos, a cotação vendida não sai de Vendida (o contrato ficaria apagado)", async (t) => {
  const { banco, pedir, comum } = await comPermissoes(t, { cotacao: "editar", planos: "ver", documentos: "ver", historico: "editar", aceites: "editar", contratos: "ver" });
  const eu = await (await pedir(comum, "/api/eu")).json();
  const c = banco.salvarCotacao({ ...cotacao(), usuarioId: eu.id }).cotacao;
  banco.venderCotacao(c.id, { nome: "Maria", fone: "34999990000", email: "", plano: "PLAM SAÚDE", valor: 2, ativacao: "2026-12-01", usuarioId: eu.id });
  const lista = await (await pedir(comum, "/api/cotacoes")).json();
  assert.deepEqual([lista[0].contratoDaVenda, lista[0].emContratos], [true, true]);
  assert.equal((await pedir(comum, `/api/cotacoes/${c.id}`, "PATCH", { status: "Em Negociação" })).status, 403);
  assert.equal(banco.listarContratos({ usuarioId: eu.id }).length, 1);
  assert.equal(banco.obterCotacao(c.id).status, "Vendida");
});

test("desempenho: o Histórico filtra o dono no banco e usa os índices de dono e telefone", async (t) => {
  const { banco, pedir, um, dois } = await doisCorretores(t);
  const indices = banco.db.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all().map((i) => i.name);
  assert.ok(indices.includes("idx_contratos_usuario_fone") && indices.includes("idx_cotacoes_usuario_fone"), indices.join(","));
  const plano = banco.db.prepare(`EXPLAIN QUERY PLAN SELECT 1 FROM contratos k WHERE k.usuario_id = ? AND k.fone = ?`).all("x", "y").map((l) => l.detail).join(" ");
  assert.match(plano, /idx_contratos_usuario_fone/);
  // Excluir um contrato solta as cotações e os aceites dele pelo índice, sem ler as tabelas inteiras.
  for (const tabela of ["cotacoes", "propostas"]) {
    const busca = banco.db.prepare(`EXPLAIN QUERY PLAN UPDATE ${tabela} SET contrato_id = NULL WHERE contrato_id = ?`).all("x").map((l) => l.detail).join(" ");
    assert.match(busca, new RegExp(`idx_${tabela}_contrato`), tabela);
  }
  for (let i = 0; i < 5; i++) await pedir(um, "/api/cotacoes", "POST", cotacao({ fone: `3499999${String(i).padStart(4, "0")}` }));
  await pedir(dois, "/api/cotacoes", "POST", cotacao());
  // Cada login só recebe as próprias, já filtradas no banco.
  assert.equal((await (await pedir(um, "/api/cotacoes")).json()).length, 5);
  assert.equal((await (await pedir(dois, "/api/cotacoes")).json()).length, 1);
});

// Controle: todo login novo tem o nome completo de quem vai usar.
test("usuário novo exige nome completo; a edição troca o nome e não aceita só o primeiro nome", async (t) => {
  const { entrar, pedir } = await subir(t);
  const admin = (await entrar("chefe", SENHA_ADMIN)).cookie;
  for (const nome of [undefined, "", "Maria", "  Maria   ", "Maria 123"]) {
    const r = await pedir(admin, "/api/usuarios", "POST", { nome, login: "maria", email: "m@exemplo.com", senha: "senha-da-maria" });
    assert.equal(r.status, 400, String(nome));
    assert.match((await r.json()).erro, /nome completo/);
  }
  const ok = await pedir(admin, "/api/usuarios", "POST", { nome: "  Maria   Aparecida d'Ávila ", login: "maria", email: "m@exemplo.com", senha: "senha-da-maria" });
  assert.equal(ok.status, 201);
  const criado = await ok.json();
  assert.equal(criado.nome, "Maria Aparecida d'Ávila");
  assert.equal((await pedir(admin, `/api/usuarios/${criado.id}`, "PUT", { nome: "Maria" })).status, 400);
  const editado = await (await pedir(admin, `/api/usuarios/${criado.id}`, "PUT", { nome: "Maria Souza" })).json();
  assert.equal(editado.nome, "Maria Souza");
});

test("usuários online: só o administrador vê, só quem usou o sistema e sem dados de contato", async (t) => {
  const { entrar, pedir } = await subir(t);
  const admin = (await entrar("chefe", SENHA_ADMIN)).cookie;
  for (const [nome, login] of [["Corretor Online", "online1"], ["Corretor Ausente", "ausente1"]]) await pedir(admin, "/api/usuarios", "POST", { nome, login, email: `${login}@exemplo.com`, senha: "senha-do-corretor" });
  const comum = (await entrar("online1", "senha-do-corretor")).cookie;
  await pedir(comum, "/api/status");
  const lista = async () => (await pedir(admin, "/api/usuarios-online")).json();
  const antes = await lista();
  assert.deepEqual(antes.map((u) => [u.login, u.perfil, u.online]).sort(), [["chefe", "admin", true], ["online1", "usuario", true]]);
  assert.deepEqual(Object.keys(antes[0]).sort(), ["id", "login", "minutos", "nome", "online", "perfil"]);
  assert.equal((await pedir(comum, "/api/usuarios-online")).status, 403);
  // Quem sai some da lista na hora.
  await pedir(comum, "/sair", "POST");
  assert.deepEqual((await lista()).map((u) => u.login), ["chefe"]);
  // A busca não liga para acento nem maiúscula, e vale junto com o perfil.
  const todos = [{ nome: "José Lima", login: "jl", perfil: "usuario" }, { nome: "", login: "chefe", perfil: "admin" }];
  assert.deepEqual(filtrarOnline(todos, "todos", "JOSE").map((u) => u.login), ["jl"]);
  assert.deepEqual(filtrarOnline(todos, "admin", "jose"), []);
  assert.deepEqual(filtrarOnline(todos, "admin", "").map((u) => u.login), ["chefe"]);
  // Abaixo dos online ficam os outros, em ordem de nome, e a busca também acha pelo e-mail: é ali que se escolhe o Ver como.
  const cadastro = [{ id: "3", nome: "Zeca", login: "z", email: "zeca@x.com", perfil: "usuario" }, { id: "1", nome: "Ana", login: "a", perfil: "admin" }, { id: "2", nome: "Élio", login: "e", perfil: "usuario" }];
  assert.deepEqual(foraDoSistema(cadastro, [{ id: "1" }]).map((u) => u.id), ["2", "3"]);
  assert.deepEqual(filtrarOnline(cadastro, "todos", "zeca@x").map((u) => u.id), ["3"]);
});

test("o administrador vê quem está online e quando cada um foi visto por último", async (t) => {
  const { banco, entrar, pedir } = await subir(t);
  const admin = (await entrar("chefe", SENHA_ADMIN)).cookie;
  await pedir(admin, "/api/usuarios", "POST", { nome: "Corretor Online", login: "online1", email: "on@exemplo.com", senha: "senha-do-corretor" });
  await pedir(admin, "/api/usuarios", "POST", { nome: "Corretor Ausente", login: "ausente1", email: "aus@exemplo.com", senha: "senha-do-corretor" });
  const comum = (await entrar("online1", "senha-do-corretor")).cookie;
  await pedir(comum, "/api/status");
  const lista = async () => Object.fromEntries((await (await pedir(admin, "/api/usuarios")).json()).map((u) => [u.login, u]));
  let u = await lista();
  assert.equal(u.online1.online, true);
  assert.ok(Date.now() - new Date(u.online1.vistoEm).getTime() < 60_000);
  assert.equal(u.ausente1.online, false);
  assert.equal(u.ausente1.vistoEm, null);
  // Vai para o banco também, para o "visto por último" sobreviver a um reinício.
  assert.ok(banco.obterUsuarioPorLogin("online1").vistoEm);
  // Só o administrador vê a lista.
  assert.equal((await pedir(comum, "/api/usuarios")).status, 403);
  // Quem sai deixa de aparecer online na hora, e fica a hora da saída.
  const sair = await pedir(comum, "/sair", "POST");
  assert.ok([302, 303].includes(sair.status), `saída: ${sair.status}`);
  u = await lista();
  assert.equal(u.online1.online, false);
  assert.ok(u.online1.vistoEm);
});
