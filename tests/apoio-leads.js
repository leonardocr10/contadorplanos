// Apoio dos testes dos leads: um cotador inteiro num banco vazio, com um administrador (chefe) e dois vendedores (ana e bia).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Banco } from "../server/db.js";
import { criarApp } from "../server/app.js";
import { criarAvisos } from "../server/avisos.js";
import { criarAppExterna, criarAppPublica } from "../server/publico.js";
import { gerarHash } from "../server/senhas.js";

export const raiz = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
export const PEDIDO = { tipo: "PF", empresa: "", nascimentos: ["03/05/1990"], cidade: "uberlandia - mg", nome: "Joana Lima", fone: "(34) 99999-0022", aceito: true, site: "" };
const SENHA = gerarHash("senha-de-teste");

// extras: o que mais vai para o criarApp (recebe o banco), como um resgate com a Evolution falsa.
export async function subir(t, limites = {}, extras = () => ({})) {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-leads-")), banco = new Banco(join(pasta, "c.db"), join(raiz, "dados", "planos.json"));
  for (const [login, perfil] of [["chefe", "admin"], ["ana", "usuario"], ["bia", "usuario"]]) banco.criarUsuario({ login, senhaHash: SENHA, perfil, nome: login, permissoes: perfil === "admin" ? undefined : { site: "editar" }, email: `${login}@exemplo.test` });
  banco.gravarSiteNoAr(true);
  const emails = [], avisos = criarAvisos({ banco, enviarEmail: async (m) => { emails.push(m); } });
  const pastaPublica = join(raiz, "public"), pastaUploads = join(pasta, "uploads");
  const cotador = criarApp({ banco, pastaPublica, pastaUploads, pastaBackups: join(pasta, "b"), env: {}, exigirLogin: true, linkPublico: () => ({ estado: "ativo", url: "https://exemplo.test" }), ...extras(banco) });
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
