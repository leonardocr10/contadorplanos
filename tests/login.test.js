import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Banco } from "../server/db.js";
import { contadorDeFalhas, criarLogin, enderecoDoPedido } from "../server/login.js";
import { gerarHash } from "../server/senhas.js";

function subir(t, env, preparar, comArquivos = false) {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-login-"));
  const banco = new Banco(join(pasta, "c.db"));
  preparar?.(banco);
  t.after(() => { banco.fechar(); rmSync(pasta, { recursive: true, force: true }); });
  const app = express();
  app.use(criarLogin(env, banco));
  app.get("/api/segredo", (_req, res) => res.json({ ok: true }));
  app.get("/", (_req, res) => res.send("cotador"));
  if (comArquivos) app.use(express.static(new URL("../public", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")));
  return new Promise((ok) => {
    const s = app.listen(0, "127.0.0.1", () => {
      t.after(() => new Promise((fim) => { s.closeAllConnections(); s.close(fim); }));
      ok(`http://127.0.0.1:${s.address().port}`);
    });
  });
}
const entrar = (base, usuario, senha) => fetch(base + "/login", { method: "POST", redirect: "manual", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ usuario, senha }) });
const ENV = { LOGIN_USUARIO: "fulano", LOGIN_SENHA: "1234" };

test("sem login a API e a tela ficam bloqueadas", async (t) => {
  const base = await subir(t, ENV);
  assert.equal((await fetch(base + "/api/segredo")).status, 401);
  const r = await fetch(base + "/", { redirect: "manual" });
  assert.equal(r.status, 303);
  assert.equal(r.headers.get("location"), "/login");
});

test("o ícone e o manifesto da tela de início abrem sem login; o resto das imagens, não", async (t) => {
  const base = await subir(t, ENV, undefined, true);
  for (const rota of ["/manifest.webmanifest", "/img/apple-touch-icon.png", "/img/icone-app-192.png", "/img/icone-app-512.png", "/img/icone-app-maskable-512.png"]) {
    assert.equal((await fetch(base + rota)).status, 200, rota);
  }
  assert.equal((await fetch(base + "/img/logo-plam.png")).status, 401);
  // A tela de login também aponta o ícone, porque é nela que muita gente adiciona à tela de início.
  const tela = await (await fetch(base + "/login")).text();
  assert.match(tela, /rel="apple-touch-icon" href="\/img\/apple-touch-icon.png"/);
  assert.match(tela, /rel="manifest" href="\/manifest.webmanifest"/);
});

test("senha certa abre e sair encerra a sessão", async (t) => {
  const base = await subir(t, ENV);
  const r = await entrar(base, "fulano", "1234");
  assert.equal(r.status, 303);
  const set = r.headers.get("set-cookie");
  assert.match(set, /HttpOnly/);
  assert.match(set, /SameSite=Strict/);
  const cookie = set.split(";")[0];
  assert.equal((await fetch(base + "/api/segredo", { headers: { cookie } })).status, 200);
  await fetch(base + "/sair", { method: "POST", redirect: "manual", headers: { cookie } });
  assert.equal((await fetch(base + "/api/segredo", { headers: { cookie } })).status, 401);
});

test("senha errada não entra e 5 erros bloqueiam até a senha certa", async (t) => {
  const base = await subir(t, ENV);
  for (let i = 0; i < 5; i++) assert.equal((await entrar(base, "fulano", "errada")).status, 401);
  assert.equal((await entrar(base, "fulano", "1234")).status, 429);
});

test("errar a própria senha não bloqueia os outros usuários", async (t) => {
  const base = await subir(t, ENV, (b) => b.criarUsuario({ login: "beltrano", senhaHash: gerarHash("senha-do-beltrano") }));
  for (let i = 0; i < 5; i++) await entrar(base, "beltrano", "errada");
  assert.equal((await entrar(base, "beltrano", "senha-do-beltrano")).status, 429);
  assert.equal((await entrar(base, "fulano", "1234")).status, 401);
});

test("sem usuário e senha no .env ninguém entra", async (t) => {
  const base = await subir(t, {});
  assert.equal((await entrar(base, "", "")).status, 503);
  assert.equal((await fetch(base + "/api/segredo")).status, 401);
  assert.ok((await (await fetch(base + "/login")).text()).includes("LOGIN_USUARIO"));
});

test("errar a senha de outra pessoa trava o endereço de quem errou, não a conta dela", () => {
  let agora = 1_000_000;
  const f = contadorDeFalhas(() => agora);
  const ATACANTE = "203.0.113.9", DONA = "198.51.100.7";
  for (let i = 0; i < 5; i++) f.falhou("maria", ATACANTE);
  assert.ok(f.travadoAte("maria", ATACANTE) > agora, "quem errou 5 vezes espera");
  assert.equal(f.travadoAte("maria", DONA), 0, "a dona da conta, de outro endereço, entra");
  agora += 60_000;
  assert.equal(f.travadoAte("maria", ATACANTE), 0, "depois de 1 minuto, libera");

  // Um endereço que tenta muitos logins espera 10 minutos, em qualquer login, mesmo sem travar nenhum deles.
  const g = contadorDeFalhas(() => agora);
  for (let i = 0; i < 20; i++) g.falhou(`login${i}`, ATACANTE);
  assert.equal(g.travadoAte("outro", ATACANTE) - agora, 10 * 60_000);
  assert.equal(g.travadoAte("outro", DONA), 0);

  // Somando todos os endereços, 30 erros no mesmo login travam a conta por 1 minuto.
  const h = contadorDeFalhas(() => agora);
  for (let i = 0; i < 30; i++) h.falhou("maria", `203.0.113.${i}`);
  assert.equal(h.travadoAte("maria", DONA) - agora, 60_000);
  // Erros espaçados por 10 minutos ou mais não somam no endereço nem no total.
  const k = contadorDeFalhas(() => agora);
  for (let i = 0; i < 25; i++) { k.falhou(`x${i}`, ATACANTE); agora += 10 * 60_000; }
  assert.equal(k.travadoAte("y", ATACANTE), 0);

  // Acertar a senha zera a contagem do login; a senha nova zera em todos os endereços.
  const m = contadorDeFalhas(() => agora);
  for (let i = 0; i < 4; i++) m.falhou("maria", DONA);
  m.acertou("maria", DONA);
  m.falhou("maria", DONA);
  assert.equal(m.travadoAte("maria", DONA), 0);
  for (let i = 0; i < 5; i++) m.falhou("maria", ATACANTE);
  m.esquecerLogin("maria");
  assert.equal(m.travadoAte("maria", ATACANTE), 0);
});

test("o endereço local (o próprio computador ou um proxy na mesma máquina) não tem limite próprio", () => {
  for (const ip of ["127.0.0.1", "::1", "::ffff:127.0.0.1"]) assert.equal(enderecoDoPedido({ socket: { remoteAddress: ip } }), "", ip);
  assert.equal(enderecoDoPedido({ socket: { remoteAddress: "203.0.113.9" } }), "203.0.113.9");
  const f = contadorDeFalhas();
  for (let i = 0; i < 40; i++) f.falhou(`login${i}`, "");
  assert.equal(f.travadoAte("outro", ""), 0, "um proxy local não trava a entrada de todos");
});
