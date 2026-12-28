// Fim automático da sessão: ao fechar o navegador ou a aba, depois de 5 horas sem uso e por limite de tempo.
// O relógio do login é falso, para andar horas em milissegundos.
import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Banco } from "../server/db.js";
import { AVISO_INATIVIDADE, CABECALHO_AUTOMATICO, ESPERA_FECHAMENTO, LIMITE_INATIVIDADE, LIMITE_SEM_ABA, criarLogin } from "../server/login.js";

const MIN = 60_000, HORA = 60 * MIN;
const ENV = { LOGIN_USUARIO: "fulano", LOGIN_SENHA: "senha-do-fulano" };

async function subir(t, { sessoesEm = "" } = {}) {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-sessao-"));
  const banco = new Banco(join(pasta, "c.db"));
  const relogio = { agora: Date.now() };
  t.after(() => { banco.fechar(); rmSync(pasta, { recursive: true, force: true }); });
  // reiniciar: outro cotador no mesmo banco, como depois de uma atualização. Só o que foi guardado continua.
  const app = express();
  const abrirLogin = () => criarLogin(ENV, banco, { agora: () => relogio.agora, sessoesEm });
  let login = abrirLogin();
  const reiniciar = () => { login = abrirLogin(); };
  app.use((req, res, next) => login(req, res, next));
  app.get("/api/dados", (_req, res) => res.json({ ok: true }));
  app.post("/api/salvar", (_req, res) => res.json({ ok: true }));
  app.get("/", (_req, res) => res.send("cotador"));
  const base = await new Promise((ok) => {
    const s = app.listen(0, "127.0.0.1", () => {
      t.after(() => new Promise((fim) => { s.closeAllConnections(); s.close(fim); }));
      ok(`http://127.0.0.1:${s.address().port}`);
    });
  });
  const andar = (ms) => { relogio.agora += ms; };
  const entrar = async () => {
    const r = await fetch(base + "/login", { method: "POST", redirect: "manual", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ usuario: "fulano", senha: "senha-do-fulano" }) });
    assert.equal(r.status, 303);
    return { set: r.headers.get("set-cookie"), cookie: r.headers.get("set-cookie").split(";")[0] };
  };
  // Pedido de quem usa a tela (um clique, uma pesquisa) ou, com automatico, da conferência periódica da tela.
  const pedir = (cookie, caminho = "/api/dados", { automatico = false, metodo = "GET" } = {}) =>
    fetch(base + caminho, { method: metodo, redirect: "manual", headers: { cookie, ...(automatico ? { [CABECALHO_AUTOMATICO]: "1" } : {}) } });
  const pulsar = (cookie, ativo) => fetch(base + "/api/sessao/pulso", {
    method: "POST", headers: { cookie, "Content-Type": "application/json", [CABECALHO_AUTOMATICO]: "1" }, body: JSON.stringify({ ativo }),
  });
  const fecharAba = (cookie) => fetch(base + "/api/sessao/fechar", { method: "POST", headers: { cookie } });
  const telaDeLogin = async (cookie) => {
    const r = await fetch(base + "/login", { headers: { cookie } });
    return { html: await r.text(), set: r.headers.get("set-cookie") };
  };
  // O tempo passa com a aba aberta e sem uso: ela dá sinal sozinha (a cada minuto; aqui, a cada 20).
  const abaAberta = async (cookie, ms) => {
    for (let resta = ms; resta > 0; resta -= 20 * MIN) {
      andar(Math.min(resta, 20 * MIN));
      await pulsar(cookie, false);
    }
  };
  return { banco, reiniciar, guardar: () => login.guardarSessoes(), base, andar, abaAberta, entrar, pedir, pulsar, fecharAba, telaDeLogin };
}

test("reiniciar o cotador não derruba quem está usando, e os prazos continuam contando", async (t) => {
  const { banco, reiniciar, guardar, andar, abaAberta, entrar, pedir, base, telaDeLogin } = await subir(t, { sessoesEm: "sessoes" });
  const { cookie } = await entrar(), codigo = cookie.split("=")[1];
  reiniciar();
  assert.equal((await pedir(cookie)).status, 200);
  // O banco não guarda o código do cookie nem o hash da senha.
  const guardado = JSON.stringify(banco.lerValor("sessoes", null));
  assert.ok(guardado.length > 100 && !guardado.includes(codigo) && !guardado.includes(banco.lerHashDaSenha(banco.listarUsuarios()[0].id)));
  // Quem saiu não volta.
  await fetch(base + "/sair", { method: "POST", redirect: "manual", headers: { cookie } });
  reiniciar();
  assert.equal((await pedir(cookie)).status, 401);
  // Uma hora parado não conta como aba fechada, mas conta nas 5 horas sem uso.
  const outro = (await entrar()).cookie;
  await abaAberta(outro, 3 * HORA);
  guardar();
  andar(HORA);
  reiniciar();
  assert.equal((await pedir(outro, "/api/dados", { automatico: true })).status, 200);
  guardar();
  andar(HORA);
  reiniciar();
  assert.equal((await pedir(outro)).status, 401);
  assert.ok((await telaDeLogin(outro)).html.includes(AVISO_INATIVIDADE));
  // Senha trocada ou login desativado com o cotador parado: a sessão guardada não vale.
  const terceiro = (await entrar()).cookie, u = banco.listarUsuarios()[0];
  banco.alterarSenhaDoUsuario(u.id, "hash-de-outra-senha");
  reiniciar();
  assert.equal((await pedir(terceiro)).status, 401);
});

test("sem o nome para guardar, as sessões ficam só na memória", async (t) => {
  const { reiniciar, entrar, pedir } = await subir(t);
  const { cookie } = await entrar();
  reiniciar();
  assert.equal((await pedir(cookie)).status, 401);
});

test("o cookie é de sessão: sem Max-Age nem Expires, o navegador o apaga ao fechar", async (t) => {
  const { entrar } = await subir(t);
  // O outro cookie da entrada, o do aparelho conhecido, dura meses e não abre a sessão.
  const set = (await entrar()).set.split(", cotador_aparelho=")[0];
  assert.match(set, /HttpOnly/);
  assert.match(set, /SameSite=Strict/);
  assert.doesNotMatch(set, /Max-Age/i);
  assert.doesNotMatch(set, /Expires/i);
});

test("5 horas sem uso encerram a sessão no servidor, mesmo com a tela aberta conferindo sozinha", async (t) => {
  const { andar, entrar, pedir, pulsar, telaDeLogin } = await subir(t);
  const { cookie } = await entrar();
  // A tela aberta: conferências a cada 5 s (aqui, a cada 10 min) e o pulso de cada minuto, sem uso.
  for (let passado = 0; passado < LIMITE_INATIVIDADE - 10 * MIN; passado += 10 * MIN) {
    andar(10 * MIN);
    assert.equal((await pedir(cookie, "/api/dados", { automatico: true })).status, 200);
    assert.equal((await pulsar(cookie, false)).status, 200);
  }
  // Faltando poucos minutos, o pulso informa quanto resta (para a tela avisar antes).
  const { restanteMs } = await (await pulsar(cookie, false)).json();
  assert.equal(restanteMs, 10 * MIN);
  andar(10 * MIN);
  // Venceu: API, tela e pulso recusam.
  const api = await pedir(cookie, "/api/dados", { automatico: true });
  assert.equal(api.status, 401);
  assert.equal((await api.json()).motivo, "inatividade");
  assert.equal((await pedir(cookie, "/api/salvar", { metodo: "POST" })).status, 401);
  const tela = await pedir(cookie, "/");
  assert.equal(tela.status, 303);
  assert.equal(tela.headers.get("location"), "/login?motivo=inatividade");
  assert.equal((await pulsar(cookie, true)).status, 401);
  // A tela de login explica o motivo e apaga o cookie.
  const login = await telaDeLogin(cookie);
  assert.ok(login.html.includes(AVISO_INATIVIDADE), "mensagem de inatividade");
  assert.match(login.set, /cotador_sessao=;.*Max-Age=0/);
  // O token não volta a valer, nem com uso.
  assert.equal((await pedir(cookie)).status, 401);
});

test("quem usa o sistema por mais de 5 horas não é desconectado", async (t) => {
  const { abaAberta, entrar, pedir, pulsar } = await subir(t);
  const { cookie } = await entrar();
  // Quase 7 horas de uso: cliques que vão ao servidor e uso só na tela (campos, troca de telas), informado pelo pulso.
  for (let h = 0; h < 4; h++) {
    await abaAberta(cookie, 50 * MIN);
    assert.equal((await pedir(cookie, "/api/salvar", { metodo: "POST" })).status, 200);
    await abaAberta(cookie, 50 * MIN);
    const r = await pulsar(cookie, true);
    assert.equal(r.status, 200);
    assert.equal((await r.json()).restanteMs, LIMITE_INATIVIDADE);
  }
  assert.equal((await pedir(cookie)).status, 200);
});

test("só o uso renova: pulsos sem uso não adiam o fim por inatividade", async (t) => {
  const { abaAberta, entrar, pulsar } = await subir(t);
  const { cookie } = await entrar();
  await abaAberta(cookie, 4 * HORA);
  assert.equal((await (await pulsar(cookie, false)).json()).restanteMs, 1 * HORA);
  await abaAberta(cookie, 30 * MIN);
  assert.equal((await (await pulsar(cookie, true)).json()).restanteMs, LIMITE_INATIVIDADE);
});

test("fechar a aba encerra a sessão; recarregar a página, não", async (t) => {
  const { andar, entrar, pedir, fecharAba, telaDeLogin } = await subir(t);
  const { cookie } = await entrar();
  // Recarregar: a página avisa que fechou e a nova pede a tela logo em seguida.
  assert.equal((await fecharAba(cookie)).status, 204);
  andar(1000);
  assert.equal((await pedir(cookie, "/")).status, 200);
  andar(ESPERA_FECHAMENTO + 5000);
  assert.equal((await pedir(cookie)).status, 200);
  // Fechar de verdade: ninguém mais dá sinal.
  await fecharAba(cookie);
  andar(ESPERA_FECHAMENTO);
  assert.equal((await pedir(cookie)).status, 401);
  assert.match((await telaDeLogin(cookie)).html, /o sistema foi fechado/);
});

test("com várias abas, fechar uma não derruba as outras", async (t) => {
  const { andar, entrar, pedir, pulsar, fecharAba } = await subir(t);
  const { cookie } = await entrar();
  await fecharAba(cookie);
  // A outra aba recebe o aviso pelo BroadcastChannel e dá sinal em 3 s.
  andar(3000);
  assert.equal((await pulsar(cookie, false)).status, 200);
  andar(5 * MIN);
  assert.equal((await pedir(cookie)).status, 200);
});

test("navegador fechado sem aviso (ou cookie restaurado): sem sinal de nenhuma aba, a sessão cai", async (t) => {
  const { andar, entrar, pedir, pulsar } = await subir(t);
  const { cookie } = await entrar();
  // Uma aba escondida continua dando sinal a cada minuto.
  for (let i = 0; i < 60; i++) { andar(MIN); assert.equal((await pulsar(cookie, false)).status, 200); }
  andar(LIMITE_SEM_ABA);
  assert.equal((await pedir(cookie)).status, 401);
});

test("depois do fim, um novo login abre uma sessão nova e o token antigo continua recusado", async (t) => {
  const { andar, entrar, pedir } = await subir(t);
  const antigo = (await entrar()).cookie;
  andar(LIMITE_INATIVIDADE);
  assert.equal((await pedir(antigo)).status, 401);
  const novo = (await entrar()).cookie;
  assert.notEqual(novo, antigo);
  assert.equal((await pedir(novo)).status, 200);
  assert.equal((await pedir(antigo)).status, 401);
});

test("o limite absoluto de 12 horas vale mesmo com uso contínuo", async (t) => {
  const { abaAberta, entrar, pedir } = await subir(t);
  const { cookie } = await entrar();
  for (let h = 0; h < 11; h++) { await abaAberta(cookie, HORA); assert.equal((await pedir(cookie)).status, 200); }
  await abaAberta(cookie, HORA);
  assert.equal((await pedir(cookie)).status, 401);
});

test("o aviso do motivo também vem pelo endereço, só com os textos do próprio servidor", async (t) => {
  const { base } = await subir(t);
  assert.ok((await (await fetch(base + "/login?motivo=inatividade")).text()).includes(AVISO_INATIVIDADE));
  const estranho = await (await fetch(base + "/login?motivo=%3Cscript%3E")).text();
  assert.doesNotMatch(estranho, /<script>|class="aviso"/);
});

test("o pulso e o aviso de fechamento exigem sessão válida", async (t) => {
  const { pulsar, fecharAba } = await subir(t);
  assert.equal((await pulsar("cotador_sessao=falso", true)).status, 401);
  assert.equal((await fecharAba("cotador_sessao=falso")).status, 401);
});
