// Segurança: todas as rotas da API exigem login; cada tela respeita a permissão; um corretor não vê nem altera
// o que é de outro; rotas do administrador barram o usuário comum; SQL injection e caminhos com ../ não passam.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import http from "node:http";
import { Banco } from "../server/db.js";
import { filtrarPessoas, iniciais } from "../public/js/ver-como.js";
import { criarApp } from "../server/app.js";

const raiz = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const seed = join(raiz, "dados", "planos.json");
const SENHA_ADMIN = "senha-do-admin-1";
const NENHUM = { cotacao: "nenhum", historico: "nenhum", aceites: "nenhum", planos: "nenhum", documentos: "nenhum", contratos: "nenhum", financeiro: "nenhum", resgate: "nenhum", mensagens: "nenhum", assistente: "nenhum" };

// Todas as rotas declaradas em server/app.js, com os parâmetros trocados por valores de exemplo.
const ROTAS = [...readFileSync(join(raiz, "server", "app.js"), "utf8").matchAll(/app\.(get|post|put|patch|delete)\("(\/api\/[^"]+)"/g)]
  .map(([, metodo, rota]) => ({ metodo: metodo.toUpperCase(), rota: rota.replace(/:(\w+)/g, (_, p) => (p === "situacao" ? "aprovado" : `x${p}`)) }));

async function subir(t) {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-seg-"));
  const banco = new Banco(join(pasta, "c.db"), seed);
  const sistema = { versao: async () => ({}), atualizar: async () => ({ atualizado: false }) };
  const app = criarApp({ banco, pastaPublica: join(raiz, "public"), pastaUploads: join(pasta, "u"), pastaBackups: join(pasta, "b"), env: { LOGIN_USUARIO: "chefe", LOGIN_SENHA: SENHA_ADMIN }, exigirLogin: true, sistema, enviarEmail: null });
  const servidor = await new Promise((ok) => { const s = app.listen(0, "127.0.0.1", () => ok(s)); });
  t.after(() => new Promise((fim) => { servidor.closeAllConnections(); servidor.close(() => { banco.fechar(); rmSync(pasta, { recursive: true, force: true }); fim(); }); }));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  const entrar = async (usuario, senha) => {
    const r = await fetch(base + "/login", { method: "POST", redirect: "manual", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ usuario, senha }) });
    return r.headers.get("set-cookie")?.split(";")[0];
  };
  const pedir = (cookie, rota, metodo = "GET", json, extra = {}) => fetch(base + rota, { method: metodo, redirect: "manual", headers: { ...(cookie ? { cookie } : {}), ...(json ? { "Content-Type": "application/json" } : {}), ...extra }, body: json ? JSON.stringify(json) : undefined });
  const admin = await entrar("chefe", SENHA_ADMIN);
  const criar = async (login, permissoes) => {
    const r = await pedir(admin, "/api/usuarios", "POST", { nome: "Corretor de Teste", login, email: `${login}@exemplo.com`, senha: "senha-do-corretor", ...(permissoes ? { permissoes } : {}) });
    assert.equal(r.status, 201, `criar ${login}`);
    return entrar(login, "senha-do-corretor");
  };
  return { banco, base, pedir, admin, criar, pasta };
}

test("segurança: sem login, nenhuma rota da API responde com dados", async (t) => {
  const { pedir } = await subir(t);
  assert.ok(ROTAS.length > 80, `rotas encontradas: ${ROTAS.length}`);
  const abertas = [];
  for (const { metodo, rota } of ROTAS) {
    const r = await pedir(null, rota, metodo, ["GET", "DELETE"].includes(metodo) ? undefined : {});
    if (r.status < 300 && rota !== "/api/status") abertas.push(`${metodo} ${rota} → ${r.status}`);
  }
  assert.deepEqual(abertas, []);
});

test("segurança: usuário sem acesso a nenhuma tela não lê nem altera nada; usuário comum não usa rotas do administrador", async (t) => {
  const { pedir, criar } = await subir(t);
  const semAcesso = await criar("semacesso", NENHUM);
  // Livres para qualquer login: os próprios dados, o status e os planos/mensagens que a cotação usa.
  const LIVRES = /^\/api\/(status|eu(\/.*)?|config|planos|mensagens-prontas|avisos|lixeira)$/;
  const passaram = [];
  for (const { metodo, rota } of ROTAS) {
    if (LIVRES.test(rota)) continue;
    const r = await pedir(semAcesso, rota, metodo, ["GET", "DELETE"].includes(metodo) ? undefined : {});
    if (r.status < 300) passaram.push(`${metodo} ${rota} → ${r.status}`);
  }
  assert.deepEqual(passaram, []);
  const comum = await criar("comum");
  for (const rota of ["/api/usuarios", "/api/usuarios-online", "/api/backup", "/api/mensalidades", "/api/registro", "/api/assistente/painel"]) {
    assert.equal((await pedir(comum, rota)).status, 403, rota);
  }
  assert.equal((await pedir(comum, "/api/usuarios", "POST", { nome: "Invasor Teste", login: "invasor", email: "i@exemplo.com", senha: "senha-invasor-1", perfil: "admin" })).status, 403);
  assert.equal((await pedir(comum, "/api/restaurar", "POST")).status, 403);
});

test("segurança: um corretor não vê, não altera e não apaga cotações, contratos e conversas de outro", async (t) => {
  const { pedir, criar } = await subir(t);
  const ana = await criar("ana"), bia = await criar("bia");
  const cot = await (await pedir(ana, "/api/cotacoes", "POST", { fone: "34999990000", cliente: "Cliente da Ana", tipo: "PF", idades: "", vidas: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0], over: {}, planos: [{ id: "plam-saude-pf", nome: "PLAM SAÚDE", enf: 1, apto: 2 }], mensagem: "Olá" })).json();
  const ctr = await (await pedir(ana, "/api/contratos", "POST", { nome: "Cliente da Ana", fone: "34988887777", plano: "PLAM SAÚDE", valor: 300, ativacao: "2026-12-10" })).json();
  assert.ok(cot.id && ctr.id);
  const pdf = Buffer.from("%PDF-1.4\n%%EOF");
  const arq = await (await fetch((await pedir(ana, "/api/status")).url.replace("/api/status", `/api/contratos/${ctr.id}/arquivos`), { method: "POST", headers: { cookie: ana, "Content-Type": "application/pdf", "X-Nome-Arquivo": "rg.pdf" }, body: pdf })).json();
  // Listas da Bia não trazem nada da Ana.
  assert.ok(!JSON.stringify(await (await pedir(bia, "/api/cotacoes")).json()).includes("Cliente da Ana"));
  assert.ok(!JSON.stringify(await (await pedir(bia, "/api/contratos")).json()).includes("Cliente da Ana"));
  // Pelo id, a Bia recebe "não encontrado" em tudo.
  const tentativas = [
    ["PUT", `/api/cotacoes/${cot.id}`, { fone: "34999990000", cliente: "Mudado", tipo: "PF", idades: "", vidas: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0], over: {}, planos: [], mensagem: "x" }],
    ["PATCH", `/api/cotacoes/${cot.id}`, { status: "Negativa" }],
    ["DELETE", `/api/cotacoes/${cot.id}`],
    ["POST", `/api/cotacoes/${cot.id}/contrato`, { nome: "X", fone: "34999990000", plano: "PLAM SAÚDE", valor: 1, ativacao: "2026-12-10" }],
    ["PUT", `/api/contratos/${ctr.id}`, { nome: "Mudado", fone: "34988887777", plano: "PLAM SAÚDE", valor: 1, ativacao: "2026-12-10" }],
    ["PATCH", `/api/contratos/${ctr.id}/contato`, { feito: true }],
    ["DELETE", `/api/contratos/${ctr.id}`],
    ["GET", `/api/contratos/${ctr.id}/arquivos/${arq.id}`],
    ["DELETE", `/api/contratos/${ctr.id}/arquivos/${arq.id}`],
  ];
  for (const [metodo, rota, corpo] of tentativas) {
    const r = await pedir(bia, rota, metodo, corpo);
    assert.ok([403, 404].includes(r.status), `${metodo} ${rota} → ${r.status}`);
  }
  // Os dados da Ana continuam intactos.
  const daAna = await (await pedir(ana, "/api/contratos")).json();
  assert.equal(daAna.find((c) => c.id === ctr.id)?.nome, "Cliente da Ana");
  // Conversa do assistente também é só de quem criou.
  const conversa = (await (await pedir(ana, "/api/assistente/mensagens", "POST", { texto: "contratos deste mês" })).json()).conversaId;
  assert.equal((await pedir(bia, `/api/assistente/conversas/${conversa}`)).status, 404);
  assert.equal((await pedir(bia, "/api/assistente/mensagens", "POST", { texto: "oi", conversaId: conversa })).status, 404);
});

test("segurança: SQL injection, caminhos com ../ e Host falso não passam", async (t) => {
  const { pedir, admin, base, pasta } = await subir(t);
  writeFileSync(join(pasta, "segredo.txt"), "não pode sair");
  const ataques = ["' OR '1'='1", "1; DROP TABLE contratos;--", "\" OR 1=1 --", "%' UNION SELECT senha_hash FROM usuarios --"];
  for (const a of ataques) {
    for (const rota of [`/api/contratos/${encodeURIComponent(a)}`, `/api/cotacoes/${encodeURIComponent(a)}`, `/api/planos/${encodeURIComponent(a)}`]) {
      const r = await pedir(admin, rota, "DELETE");
      assert.ok([400, 404].includes(r.status), `${rota} → ${r.status}`);
    }
    const resp = await (await pedir(admin, "/api/assistente/mensagens", "POST", { texto: `contratos de ${a}` })).json();
    const respostas = resp.itens.filter((i) => i.tipo === "assistente").map((i) => i.texto).join("\n");
    assert.ok(respostas && !/scrypt|\$2[aby]\$|[0-9a-f]{64}/.test(respostas), "o assistente não devolve hash de senha");
  }
  // O banco continua inteiro depois dos ataques.
  assert.equal((await pedir(admin, "/api/contratos")).status, 200);
  for (const caminho of ["/uploads/..%2fsegredo.txt", "/uploads/..%2f..%2fc.db", "/uploads/%2e%2e/segredo.txt", "/..%2fpackage.json", "/api/contratos/x/arquivos/..%2f..%2fc.db"]) {
    const r = await fetch(base + caminho, { headers: { cookie: admin }, redirect: "manual" });
    const corpo = await r.text();
    assert.ok(r.status >= 400 && !corpo.includes("não pode sair") && !corpo.includes("SQLite format"), `${caminho} → ${r.status}`);
  }
  // Host de fora: o servidor interno só atende localhost.
  // (o fetch não deixa trocar o Host; o http.request deixa)
  const { port } = new URL(base);
  const status = await new Promise((ok, erro) => http.get({ host: "127.0.0.1", port, path: "/api/status", headers: { cookie: admin, Host: "atacante.example" } }, (r) => { r.resume(); ok(r.statusCode); }).on("error", erro));
  assert.equal(status, 403);
});

test("segurança: login bloqueia depois de várias senhas erradas e o cookie da sessão é protegido", async (t) => {
  const { base } = await subir(t);
  const tentar = (senha) => fetch(base + "/login", { method: "POST", redirect: "manual", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ usuario: "chefe", senha }) });
  let ultimo;
  for (let i = 0; i < 12; i++) ultimo = await tentar("errada-" + i);
  assert.equal(ultimo.status, 429, "muitas tentativas bloqueiam o login");
  assert.equal((await tentar(SENHA_ADMIN)).status, 429, "nem a senha certa entra durante o bloqueio");
  const pasta = mkdtempSync(join(tmpdir(), "cotador-seg2-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const { base: base2 } = await subir(t);
  const ok = await fetch(base2 + "/login", { method: "POST", redirect: "manual", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ usuario: "chefe", senha: SENHA_ADMIN }) });
  const cookie = ok.headers.get("set-cookie");
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
});

test("segurança: a tela só roda os scripts dos próprios arquivos (CSP) e nada a abre dentro de outro site", async (t) => {
  const { base, admin } = await subir(t);
  for (const [rota, cookie] of [["/login", null], ["/", admin], ["/manual.html", admin], ["/api/status", admin]]) {
    const r = await fetch(base + rota, { headers: cookie ? { cookie } : {}, redirect: "manual" });
    const csp = r.headers.get("content-security-policy") ?? "";
    assert.match(csp, /script-src 'self'/, rota);
    assert.doesNotMatch(csp, /'unsafe-inline'|'unsafe-eval'/, rota);
    assert.match(csp, /frame-ancestors 'self'/, rota);
    assert.equal(r.headers.get("x-content-type-options"), "nosniff", rota);
  }
  // Com a CSP, script dentro do HTML não roda: as telas não podem depender de <script> sem src nem de onclick="...".
  const telas = ["index.html", "manual.html"].map((f) => readFileSync(join(raiz, "public", f), "utf8"));
  for (const html of telas) {
    assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)[^>]*>/i);
    assert.doesNotMatch(html, /\son[a-z]+\s*=\s*["']/i);
  }
  // A página da proposta é montada num quadro só para medir a altura: sem permissão para rodar scripts.
  assert.match(readFileSync(join(raiz, "public", "js", "imagem-proposta.js"), "utf8"), /setAttribute\("sandbox", "allow-same-origin"\)/);
});

test("ver como outro usuário: só o administrador, em somente leitura, com registro e sem mexer na conta dos outros", async (t) => {
  const { banco, base, pedir, admin, criar } = await subir(t);
  const ana = await criar("ana"), bia = await criar("bia", { ...NENHUM, historico: "ver" });
  const daAna = banco.obterUsuarioPorLogin("ana").id, daBia = banco.obterUsuarioPorLogin("bia").id, doChefe = banco.obterUsuarioPorLogin("chefe").id;
  const { cotacao } = banco.salvarCotacao({ usuarioId: daAna, fone: "34991110001", cliente: "Maria", tipo: "PF", idades: "30", vidas: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0], over: {}, planos: [{ id: "x", nome: "AMIL PRATA", enf: 500 }], mensagem: "Oi" });
  const eu = async (cookie) => (await pedir(cookie, "/api/eu")).json();
  const cotacoes = async (cookie) => (await (await pedir(cookie, "/api/cotacoes?resumo=1")).json()).length;

  // O usuário comum não usa, e o administrador não escolhe a si mesmo nem quem não existe.
  assert.equal((await pedir(ana, "/api/ver-como", "POST", { usuarioId: daBia })).status, 403);
  assert.equal((await eu(ana)).login, "ana");
  assert.equal((await pedir(admin, "/api/ver-como", "POST", { usuarioId: doChefe })).status, 400);
  assert.equal((await pedir(admin, "/api/ver-como", "POST", { usuarioId: "nada" })).status, 404);
  assert.equal((await pedir(admin, "/api/ver-como/alteracoes", "POST", { liberado: true })).status, 409);

  assert.equal(await cotacoes(admin), 0);
  assert.equal((await pedir(admin, "/api/ver-como", "POST", { usuarioId: daAna })).status, 204);
  const visto = await eu(admin);
  assert.deepEqual([visto.login, visto.perfil, visto.verComo.liberado, visto.permissoes.assistente], ["ana", "usuario", false, "nenhum"]);
  assert.equal(await cotacoes(admin), 1);
  // Valem as permissões dela: nada de rotas do administrador.
  assert.equal((await pedir(admin, "/api/usuarios")).status, 403);
  // Somente leitura: nenhuma rota que grava passa, a não ser a imagem da proposta, que não grava nada.
  const passaram = [];
  for (const { metodo, rota } of ROTAS.filter((r) => r.metodo !== "GET" && r.rota !== "/api/propostas/previa")) {
    const r = await pedir(admin, rota, metodo, metodo === "DELETE" ? undefined : {});
    if (r.status !== 403) passaram.push(`${metodo} ${rota} → ${r.status}`);
  }
  assert.deepEqual(passaram, []);
  assert.equal((await pedir(admin, `/API/Cotacoes/${cotacao.id}`, "DELETE")).status, 403);
  assert.equal(banco.obterCotacao(cotacao.id).cliente, "Maria");

  // Com as alterações liberadas, grava na conta dela; senha e logins continuam fechados, escritos de qualquer jeito.
  assert.equal((await pedir(admin, "/api/ver-como/alteracoes", "POST", { liberado: true })).status, 200);
  assert.equal((await pedir(admin, `/api/cotacoes/${cotacao.id}`, "PATCH", { status: "Em Negociação" })).status, 200);
  assert.equal(banco.obterCotacao(cotacao.id).status, "Em Negociação");
  for (const rota of ["/api/eu/senha", "/API/EU/Senha", "/api/eu/senha/"]) assert.equal((await pedir(admin, rota, "PUT", { atual: "senha-do-corretor", nova: "outra-senha-123" })).status, 403, rota);

  // A pessoa não é desconectada, e ver como ela não a deixa online nem muda o último acesso.
  assert.equal((await eu(ana)).verComo, undefined);
  const vistoDaBia = banco.obterUsuario(daBia).vistoEm;
  await pedir(admin, "/api/ver-como", "POST", { usuarioId: daBia });
  assert.deepEqual([(await eu(admin)).login, (await eu(admin)).verComo.liberado], ["bia", false]);
  assert.equal((await pedir(admin, "/api/contratos")).status, 403);
  assert.equal(banco.obterUsuario(daBia).vistoEm, vistoDaBia);

  // Uma aba que ficou na visão anterior não lê nem grava na conta errada.
  const deOutraAba = (visao) => fetch(`${base}/api/cotacoes`, { headers: { cookie: admin, "X-Cotador-Visao": visao } });
  assert.deepEqual([(await deOutraAba("-")).status, (await deOutraAba(daAna)).status, (await deOutraAba(daBia)).status], [409, 409, 200]);

  assert.equal((await pedir(admin, "/api/ver-como", "DELETE")).status, 204);
  assert.deepEqual([(await eu(admin)).login, (await eu(admin)).verComo], ["chefe", undefined]);
  assert.deepEqual(banco.db.prepare("SELECT admin_nome, usuario_id, acao FROM ver_como_log ORDER BY id").all().map((l) => [l.admin_nome, l.usuario_id, l.acao]),
    [["chefe", daAna, "entrou"], ["chefe", daAna, "liberou"], ["chefe", daBia, "entrou"], ["chefe", daBia, "voltou"]]);

  // Quem deixa de ser administrador volta para a própria conta no mesmo instante.
  await pedir(admin, "/api/ver-como", "POST", { usuarioId: daAna });
  banco.alterarAcessoDoUsuario(doChefe, { perfil: "usuario", ativo: true });
  assert.equal((await eu(admin)).login, "chefe");
  assert.equal((await pedir(admin, "/api/ver-como", "POST", { usuarioId: daAna })).status, 403);
});

test("ver como: a lista não traz o próprio login e busca por nome, login ou e-mail", () => {
  const todos = [{ id: "1", nome: "Rui Admin", login: "rui", email: "r@x.com", perfil: "admin" }, { id: "2", nome: "Zélia Souza", login: "ze", email: "zelia@x.com", perfil: "usuario" }, { id: "3", nome: "", login: "bruno", email: null, perfil: "usuario" }];
  const ids = (f) => filtrarPessoas(todos, { eu: "1", ...f }).map((u) => u.id);
  assert.deepEqual(ids({}), ["3", "2"]);
  assert.deepEqual(ids({ busca: "ZELIA@" }), ["2"]);
  assert.deepEqual(ids({ perfil: "admin" }), []);
  assert.deepEqual([iniciais(todos[1]), iniciais(todos[2])], ["ZS", "B"]);
});
