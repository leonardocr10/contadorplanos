// Dados impossíveis, cadastros repetidos, limites e a prova do aceite.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Banco } from "../server/db.js";
import { criarApp } from "../server/app.js";
import { criarAppPublica } from "../server/publico.js";
import { faltaEspaco } from "../server/espaco.js";
import { problemaNaSenha } from "../server/senha-forte.js";
import { conferirSenhaSemTravar, gerarHash } from "../server/senhas.js";
import { chaveDoFone, mesmoFone, normFone, problemaNoFone } from "../public/js/calculo.js";
import { planejarImportacao } from "../public/js/ler-planilha.js";

const raiz = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const seed = join(raiz, "dados", "planos.json"), SENHA = "senha-do-admin-1";
const vidas = [1, 0, 0, 0, 0, 0, 0, 0, 0, 0];
const ouvir = (app) => new Promise((ok) => { const s = app.listen(0, "127.0.0.1", () => ok(s)); });

async function subir(t, extras = {}) {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-cor-")), banco = new Banco(join(pasta, "c.db"), seed);
  const pastas = { pastaPublica: join(raiz, "public"), pastaUploads: join(pasta, "u") };
  const app = criarApp({ banco, ...pastas, pastaBackups: join(pasta, "b"), env: { LOGIN_USUARIO: "chefe", LOGIN_SENHA: SENHA }, exigirLogin: true, enviarEmail: null, hoje: () => "2026-12-17", linkPublico: () => ({ estado: "ativo", url: "https://exemplo.com" }) });
  const s1 = await ouvir(app), s2 = await ouvir(criarAppPublica({ banco, ...pastas, ...extras }));
  t.after(() => new Promise((fim) => { s1.closeAllConnections(); s2.closeAllConnections(); s1.close(() => s2.close(() => { banco.fechar(); rmSync(pasta, { recursive: true, force: true }); fim(); })); }));
  const base = `http://127.0.0.1:${s1.address().port}`, publico = `http://127.0.0.1:${s2.address().port}`;
  const form = (url, campos, headers = {}) => fetch(url, { method: "POST", redirect: "manual", headers: { "Content-Type": "application/x-www-form-urlencoded", ...headers }, body: new URLSearchParams(campos) });
  const entrar = async (usuario, senha) => (await form(base + "/login", { usuario, senha })).headers.getSetCookie()[0]?.split(";")[0];
  const cookie = await entrar("chefe", SENHA);
  const pedir = async (metodo, rota, json, quem = cookie) => {
    const r = await fetch(base + rota, { method: metodo, headers: { cookie: quem, "Content-Type": "application/json" }, body: json === undefined ? undefined : JSON.stringify(json) });
    return { status: r.status, corpo: await r.json().catch(() => null) };
  };
  const cotacao = (d = {}) => ({ fone: "34999990000", cliente: "Maria Silva", tipo: "PF", vidas, planos: [{ id: "plam-saude-pf", nome: "PLAM SAÚDE" }], mensagem: "Oi", ...d });
  // Cotação com o link da proposta ligado a ela.
  const link = async (plano = "plam-saude-pf", d = {}) => {
    const c = (await pedir("POST", "/api/cotacoes", cotacao(d))).corpo;
    const { links } = (await pedir("POST", "/api/propostas", { planos: [plano], vidas, cliente: c.cliente, fone: c.fone, cotacaoId: c.id })).corpo;
    return { cotacao: c, url: publico + new URL(links[0].url).pathname, token: links[0].url.split("/p/")[1] };
  };
  const aceitar = (url, fone = "34999990000", headers) => form(url + "/aceite", { acomodacao: "Enfermaria", confirmo: "1", fone }, headers);
  return { banco, base, publico, form, entrar, pedir, cotacao, link, aceitar };
}

test("telefone: DDD que existe, celular com 9 e fixo de 2 a 5", () => {
  for (const f of ["34999990000", "11912345678", "3432101234", "3499990000"]) assert.equal(problemaNoFone(f), "", f);
  for (const f of ["", "349999", "00000000000", "20999990000", "34899990000", "3410101234", "99999999999", "2222222222", "349999900001"]) assert.notEqual(problemaNoFone(f), "", f);
  assert.equal(chaveDoFone("34999990000"), chaveDoFone("3499990000"));
  assert.ok(mesmoFone("34999990000", "3499990000") && !mesmoFone("34999990000", "11999990000"));
  for (const v of [null, {}, { toString: null }, [1], true]) assert.equal(normFone(v), "");
});

test("senha fácil de adivinhar não entra; frase e senha misturada entram", () => {
  for (const s of ["12345678", "senha123", "Senha@2024", "qwerty123", "P@ssw0rd", "S3nh4123", "31121990", "aaaaaaaa", "abcabcabc", "curta"]) assert.notEqual(problemaNaSenha(s, "ana"), "", s);
  assert.match(problemaNaSenha("ana.paula1", "ana.paula"), /login/);
  for (const s of ["cavalo azul 72", "Lua82vento", "senha-do-corretor", "Ruggieri#88x"]) assert.equal(problemaNaSenha(s, "ana"), "", s);
});

test("palpites de senha enviados juntos: só os permitidos são conferidos", async (t) => {
  const { form, base } = await subir(t);
  const r = await Promise.all(Array.from({ length: 15 }, (_, i) => form(base + "/login", { usuario: "chefe", senha: `palpite-${i}` })));
  assert.ok(r.filter((x) => x.status === 401).length <= 5);
  assert.equal((await form(base + "/login", { usuario: "chefe", senha: SENHA })).status, 429);
});

test("conferência de senha sem travar: mesmo resultado, e quem perdeu a vez não é calculado", async () => {
  const hash = gerarHash("lua82vento");
  assert.deepEqual([await conferirSenhaSemTravar("lua82vento", hash), await conferirSenhaSemTravar("outra", hash), await conferirSenhaSemTravar("x", ""), await conferirSenhaSemTravar("lua82vento", hash, () => false)], [true, false, false, null]);
});

test("trocar a senha: senha fraca é recusada e 5 erros esperam 1 minuto", async (t) => {
  const { pedir } = await subir(t);
  const trocar = async (atual, nova = "cavalo azul 72") => pedir("PUT", "/api/eu/senha", { atual, nova });
  assert.match((await trocar(SENHA, "12345678")).corpo.erro, /fácil de adivinhar/);
  for (let i = 0; i < 5; i++) assert.equal((await trocar("errada")).status, 400);
  assert.equal((await trocar(SENHA)).status, 429);
  for (const senha of ["12345678", "carlos2024"]) assert.equal((await pedir("POST", "/api/usuarios", { nome: "Carlos Lima", login: "carlos", email: "c@exemplo.com", senha })).status, 400, senha);
});

test("cotação com dados absurdos é recusada; a antiga, com telefone errado, continua editável", async (t) => {
  const { pedir, cotacao, banco } = await subir(t);
  const salvar = async (d) => (await pedir("POST", "/api/cotacoes", cotacao(d))).status;
  for (const d of [{ fone: "00000000000" }, { planos: Array(51).fill({ id: "x", nome: "x" }) }, { planos: [{ id: "x", nome: "x", enf: 1e15 }] }, { vidas: [1e9, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, { vidas: null }, { over: { x: { enf: "abc" } } }, { mensagem: "x".repeat(100_001) }]) {
    assert.equal(await salvar(d), 400, JSON.stringify(d).slice(0, 80));
  }
  const ok = (await pedir("POST", "/api/cotacoes", cotacao({ over: { "plam-saude-pf": { enf: 10, entidade: "X", lixo: "y".repeat(5000) } } }))).corpo;
  assert.deepEqual(ok.over, { "plam-saude-pf": { enf: 10, entidade: "X" } });
  // Gravada antes desta regra.
  banco.db.prepare("UPDATE cotacoes SET fone = '00999990000' WHERE id = ?").run(ok.id);
  assert.equal((await pedir("PUT", `/api/cotacoes/${ok.id}`, cotacao({ fone: "00999990000", cliente: "Maria S." }))).status, 200);
  assert.equal(await salvar({ fone: "00999990000", mensagem: "outra" }), 201);
});

test("proposta exige telefone do cliente e ao menos uma vida", async (t) => {
  const { pedir } = await subir(t);
  const criar = async (d) => (await pedir("POST", "/api/propostas", { planos: ["plam-saude-pf"], vidas, cliente: "Maria", fone: "34999990000", ...d })).status;
  for (const d of [{ fone: "" }, { fone: "12345" }, { fone: "00000000000" }, { vidas: Array(10).fill(0) }, { vidas: [99999, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, { planos: null }]) assert.equal(await criar(d), 400, JSON.stringify(d));
  assert.equal(await criar({}), 201);
  // A imagem da cotação continua saindo sem telefone: nada fica salvo.
  assert.equal((await pedir("POST", "/api/propostas/previa", { planos: ["plam-saude-pf"], vidas })).status, 200);
});

test("aceite guarda a prova, passa a cotação para Em Negociação e avisa do outro plano aceito", async (t) => {
  const { link, aceitar, pedir, banco } = await subir(t);
  const a = await link(), b = await link("plamedh-kids-pf", { mensagem: "Outro plano" }), c = await link("plam-saude-pf", { fone: "34988887777", cliente: "Outro" });
  assert.equal((await aceitar(a.url, "3499990000", { "User-Agent": "Aparelho X", "X-Forwarded-For": "203.0.113.9" })).status, 303);
  assert.equal(banco.obterCotacao(a.cotacao.id).status, "Em Negociação");
  assert.equal(banco.obterCotacao(c.cotacao.id).status, "Enviada");
  const aceites = async () => (await pedir("GET", "/api/aceites")).corpo;
  let [x] = await aceites();
  assert.deepEqual([x.prova.fone, x.prova.ip, x.prova.agente, x.prova.intacta, x.outrosAceites], ["3499990000", "203.0.113.9", "Aparelho X", true, []]);
  assert.match(x.prova.resumo, /^[0-9a-f]{64}$/);
  // Quem mexesse na proposta guardada apareceria aqui.
  banco.db.prepare("UPDATE propostas SET dados = replace(dados, 'Maria Silva', 'Maria Souza') WHERE token = ?").run(a.token);
  [x] = await aceites();
  assert.equal(x.prova.intacta, false);
  // Cotação que o corretor já mudou fica como está.
  banco.mudarStatus(b.cotacao.id, "Negativa");
  await aceitar(b.url);
  await aceitar(c.url, "34988887777");
  assert.equal(banco.obterCotacao(b.cotacao.id).status, "Negativa");
  const lista = await aceites(), de = (t) => lista.find((i) => i.token === t);
  assert.equal(de(b.token).outrosAceites[0].plano, de(a.token).plano);
  assert.equal(de(a.token).outrosAceites.length, 1);
  assert.equal(de(c.token).outrosAceites.length, 0);
});

test("quem erra o telefone trava o próprio endereço, e não o cliente", async (t) => {
  const { link, aceitar } = await subir(t);
  const { url } = await link(), de = (ip) => ({ "X-Forwarded-For": ip });
  for (let i = 0; i < 5; i++) assert.equal((await aceitar(url, "34988881111", de("203.0.113.9"))).status, 401);
  assert.equal((await aceitar(url, "34999990000", de("203.0.113.9"))).status, 429);
  assert.equal((await aceitar(url, "34999990000", de("198.51.100.7"))).status, 303);
});

test("documentos: o total por proposta tem limite e nada entra com o disco quase cheio", async (t) => {
  const disco = { livre: 10 * 1024 ** 3 };
  const { link, aceitar, form } = await subir(t, { maxTotal: 3000, espacoLivre: () => disco.livre });
  const { url } = await link();
  await aceitar(url);
  const cookie = (await form(url + "/documentos/entrar", { fone: "34999990000" })).headers.get("set-cookie").split(";")[0];
  const enviar = async () => (await fetch(url + "/documentos/arquivos", { method: "POST", headers: { cookie, "X-Documento": encodeURIComponent("Outros documentos"), "X-Nome-Arquivo": "a.pdf" }, body: Buffer.concat([Buffer.from("%PDF-1.4"), Buffer.alloc(1400)]) })).status;
  disco.livre = 100 * 1024 * 1024;
  assert.equal(await enviar(), 507);
  disco.livre = 10 * 1024 ** 3;
  assert.deepEqual([await enviar(), await enviar(), await enviar()], [201, 201, 400]);
  assert.ok(!faltaEspaco(null, 10), "sem saber o espaço, não impede");
});

test("contrato: datas e valores fora da faixa são recusados, e o repetido pede confirmação", async (t) => {
  const { pedir, banco } = await subir(t);
  const c = { nome: "José Lima", fone: "34999990000", plano: "AMIL", valor: 500, ativacao: "2026-12-20" };
  const salvar = (d) => pedir("POST", "/api/contratos", { ...c, ...d });
  for (const d of [{ ativacao: "0001-01-01" }, { ativacao: "9999-12-31" }, { ativacao: "2206-12-20" }, { valor: 1e15 }, { valor: 0.001 }, { fone: "00000000000" }]) assert.equal((await salvar(d)).status, 400, JSON.stringify(d));
  const { corpo: novo } = await salvar({});
  const repetido = await salvar({ nome: "JOSE LIMA", fone: "3499990000" });
  assert.deepEqual([repetido.status, repetido.corpo.codigo], [409, "contrato_repetido"]);
  assert.equal((await salvar({ confirmarRepetido: true })).status, 201);
  for (const d of [{ nome: "Ana Lima" }, { plano: "UNIMED" }, { ativacao: "2027-01-20" }]) assert.equal((await salvar(d)).status, 201, JSON.stringify(d));
  // O que já estava gravado fora da faixa não impede corrigir o resto.
  banco.db.prepare("UPDATE contratos SET ativacao = '1999-01-01', valor = 0.5, fone = '00999990000' WHERE id = ?").run(novo.id);
  assert.equal((await pedir("PUT", `/api/contratos/${novo.id}`, { ...c, nome: "José L.", fone: "00999990000", valor: 0.5, ativacao: "1999-01-01" })).status, 200);
});

test("cobrança: o primeiro mês fica a até 12 meses de hoje, e o já gravado continua valendo", async (t) => {
  const { pedir, banco } = await subir(t);
  const u = (await pedir("POST", "/api/usuarios", { nome: "Carla Dias", login: "carla", email: "carla@exemplo.com", senha: "cavalo azul 72" })).corpo;
  const gravar = async (inicio, valor = 50) => (await pedir("PUT", `/api/mensalidades/corretores/${u.id}/assinatura`, { valor, dia: 10, inicio })).status;
  for (const m of ["2006-12", "2025-11", "2028-01", "0001-01"]) assert.equal(await gravar(m), 400, m);
  assert.equal(await gravar("2025-12"), 200);
  banco.db.prepare("UPDATE assinaturas SET inicio = '2024-01' WHERE usuario_id = ?").run(u.id);
  assert.equal(await gravar("2024-01", 60), 200);
});

test("Base de Clientes: com e sem o nono dígito é o mesmo cliente, no cadastro, na planilha e no resultado", async (t) => {
  const { pedir, banco, cotacao } = await subir(t);
  const novo = (cliente, fone) => pedir("POST", "/api/clientes", { cliente, fone });
  const a = (await novo("Rita Alves", "3499990000")).corpo;
  assert.match((await novo("Rita", "34999990000")).corpo.erro, /já está na base, no nome de Rita Alves/);
  assert.equal((await novo("Zero", "00000000000")).status, 400);
  // Completar o número do próprio cliente vale.
  assert.equal((await pedir("PUT", `/api/clientes/${a.id}`, { cliente: "Rita Alves", fone: "34999990000" })).status, 200);
  assert.deepEqual((await pedir("POST", "/api/clientes/importar", { clientes: [{ cliente: "Rita Alves", fone: "3499990000" }, { cliente: "Beto Reis", fone: "3498887777" }, { cliente: "Beto Reis", fone: "34998887777" }] })).corpo, { novos: 1, atualizados: 0 });
  const itens = async () => (await pedir("GET", "/api/clientes")).corpo.itens;
  assert.deepEqual((await itens()).map((c) => c.fone).sort(), ["34998887777", "34999990000"]);
  // Duplicados de antes desta regra: a planilha não falha nem troca um pelo outro.
  const dois = [{ id: "1", cliente: "Eva", fone: "3491112222" }, { id: "2", cliente: "Eva", fone: "34991112222" }];
  assert.deepEqual(planejarImportacao(dois, [{ cliente: "Eva", fone: "34991112222" }]), { novos: [], nomes: [], fones: [], iguais: 1 });
  // Mensagem enviada para um formato, cotação feita no outro.
  banco.marcarBaseCliente(a.id, { status: "enviado", enviadoEm: new Date(Date.now() - 60_000).toISOString() });
  await pedir("POST", "/api/cotacoes", cotacao({ fone: "3499990000" }));
  assert.notEqual((await itens()).find((c) => c.id === a.id).resultado.tipo, "sem_retorno");
});

test("registro do Ver como: só o administrador lê", async (t) => {
  const { pedir, entrar } = await subir(t);
  const u = (await pedir("POST", "/api/usuarios", { nome: "Carla Dias", login: "carla", email: "carla@exemplo.com", senha: "cavalo azul 72" })).corpo;
  await pedir("POST", "/api/ver-como", { usuarioId: u.id });
  assert.equal((await pedir("GET", "/api/ver-como/registro")).status, 403, "na visão de outra pessoa");
  await pedir("DELETE", "/api/ver-como");
  assert.deepEqual((await pedir("GET", "/api/ver-como/registro")).corpo.map((l) => [l.admin, l.usuario, l.acao]), [["chefe", "Carla Dias", "voltou"], ["chefe", "Carla Dias", "entrou"]]);
  assert.equal((await pedir("GET", "/api/ver-como/registro", undefined, await entrar("carla", "cavalo azul 72"))).status, 403);
});

test("pedido malformado recebe 400, e não erro do cotador", async (t) => {
  const { pedir, base, publico } = await subir(t);
  const malucos = [null, [], [null], "texto", 5, {}, { planos: [null], vidas: [null] }, { planos: {}, vidas: {}, over: [null], opts: null }, { clientes: [null] }, { cliente: { a: 1 }, fone: { toString: null }, nome: [1], valor: "x" }];
  const rotas = [["POST", "/api/cotacoes"], ["POST", "/api/propostas"], ["POST", "/api/propostas/previa"], ["POST", "/api/propostas/comparativo"], ["POST", "/api/contratos"], ["POST", "/api/clientes"], ["POST", "/api/clientes/importar"], ["PUT", "/api/clientes/config"], ["PUT", "/api/resgate/config"], ["POST", "/api/planos"], ["POST", "/api/usuarios"], ["POST", "/api/documentos"], ["POST", "/api/financeiro/corretoras"]];
  for (const [metodo, rota] of rotas) for (const corpo of malucos) {
    const r = await pedir(metodo, rota, corpo);
    assert.ok(r.status < 500, `${metodo} ${rota} ${JSON.stringify(corpo)} → ${r.status}`);
  }
  const cookie = { cookie: (await fetch(base + "/login", { method: "POST", redirect: "manual", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ usuario: "chefe", senha: SENHA }) })).headers.getSetCookie()[0].split(";")[0] };
  assert.equal((await fetch(base + "/api/cotacoes/%E0%A4%A", { headers: cookie })).status, 400);
  assert.equal((await fetch(publico + "/p/%E0%A4%A")).status, 400);
  assert.equal((await fetch(base + "/api/cotacoes", { method: "POST", headers: { ...cookie, "Content-Type": "application/json; charset=xyz" }, body: "{}" })).status, 415);
});
