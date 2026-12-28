// Avaliações dos clientes: o link sai no dia em que o plano ativa, o cliente responde uma vez, e só o que o
// administrador publica (e o cliente autorizou) aparece na página do site.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Banco } from "../server/db.js";
import { criarApp } from "../server/app.js";
import { criarAppExterna, criarAppPublica } from "../server/publico.js";
import { gerarHash } from "../server/senhas.js";
import { criarEnvioDeAvaliacoes, mensagemDaAvaliacao } from "../server/avaliacoes.js";
import { quemAvaliou, validarAvaliacao } from "../server/site.js";

const raiz = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
// Segunda-feira, 10h em Brasília: horário comercial.
const SEGUNDA = new Date("2026-12-14T13:00:00Z"), HOJE = "2026-12-14";

function abrir(t) {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-aval-"));
  const banco = new Banco(join(pasta, "c.db"), join(raiz, "dados", "planos.json"));
  banco.db.prepare("UPDATE config SET valor = '2026-12-01' WHERE chave = 'avaliacoesDesde'").run();
  const criar = (login, perfil, permissoes) => banco.criarUsuario({ login, senhaHash: gerarHash("senha-de-teste"), perfil, nome: login, permissoes });
  criar("chefe", "admin");
  criar("vende", "usuario", { site: "editar", contratos: "editar" });
  const id = (login) => banco.listarUsuarios().find((u) => u.login === login).id;
  const contrato = (mudar = {}) => banco.criarContrato({ usuarioId: id("vende"), nome: "maria aparecida da silva", fone: "34999990011", plano: "Plano Bom", valor: 300, ativacao: HOJE, ...mudar });
  return { pasta, banco, id, contrato, fim: () => { banco.fechar(); rmSync(pasta, { recursive: true, force: true }); } };
}

function whatsappFalso({ estado = "open", resposta = { ok: true } } = {}) {
  const enviados = [];
  return { enviados, estado: async () => ({ estado }), enviarTexto: async (instancia, numero, texto) => { enviados.push({ instancia, numero, texto }); return typeof resposta === "function" ? resposta() : resposta; } };
}

test("o nome no site é o primeiro nome, a inicial do sobrenome e a cidade", () => {
  assert.equal(quemAvaliou("maria aparecida da silva", "Uberlândia - MG"), "Maria S., Uberlândia - MG");
  assert.equal(quemAvaliou("JOÃO", ""), "João");
  assert.equal(quemAvaliou("", "Araguari"), "Cliente, Araguari");
  assert.throws(() => validarAvaliacao({ nota: "6" }), /nota de 1 a 5/);
  assert.throws(() => validarAvaliacao({}), /nota de 1 a 5/);
  assert.deepEqual(validarAvaliacao({ nota: "5", texto: " Ótimo \r\n atendimento ", cidade: " Uberlândia ", autoriza: "1" }), { nota: 5, texto: "Ótimo\natendimento", cidade: "Uberlândia", autoriza: true });
  assert.match(mensagemDaAvaliacao({ nome: "MARIA silva", plano: "Plano Bom" }, "https://x.test/avaliar/abc"), /^Olá, Maria! Seu plano Plano Bom começa hoje\.[\s\S]*https:\/\/x\.test\/avaliar\/abc/);
});

test("quem respondeu SAIR não recebe o link, e login desativado não manda", async (t) => {
  const { banco, id, contrato, fim } = abrir(t);
  t.after(fim);
  contrato();
  const outro = contrato({ nome: "Outro", fone: "34999990055" });
  // Pediu para sair com o número escrito sem o nono dígito: é a mesma pessoa.
  banco.marcarSaida(id("vende"), "3499990011");
  assert.deepEqual(banco.contratosParaAvaliar(HOJE).map((c) => c.id), [outro.id]);
  // SAIR ou desativação no meio da rodada, entre um envio e outro.
  const zap = whatsappFalso(), envio = criarEnvioDeAvaliacoes({ banco, evolution: { ...zap, estado: async () => { banco.marcarSaida(id("vende"), "34999990055"); return { estado: "open" }; } }, endereco: () => "https://hub.test", relogio: () => SEGUNDA, hoje: () => HOJE, pausa: 0 });
  assert.deepEqual(await envio.rodada(), { enviados: 0 });
  assert.equal(zap.enviados.length, 0);
  contrato({ nome: "Terceiro", fone: "34999990066" });
  assert.equal(banco.contratosParaAvaliar(HOJE).length, 1);
  banco.alterarAcessoDoUsuario(id("vende"), { ativo: false });
  assert.equal(banco.contratosParaAvaliar(HOJE).length, 0);
});

test("o link sai uma vez, no dia da ativação, pelo WhatsApp de quem vendeu", async (t) => {
  const { banco, id, contrato, fim } = abrir(t);
  t.after(fim);
  contrato();
  contrato({ nome: "Futuro", ativacao: "2026-12-20" });
  contrato({ nome: "Antigo", ativacao: "2026-12-02" }); // mais de 7 dias atrás
  contrato({ nome: "Antes da mudança", ativacao: "2026-11-30", fone: "34999990022" });
  const zap = whatsappFalso();
  const envio = criarEnvioDeAvaliacoes({ banco, evolution: zap, endereco: () => "https://hub.test/", relogio: () => SEGUNDA, hoje: () => HOJE, pausa: 0 });
  assert.deepEqual(await envio.rodada(), { enviados: 1 });
  assert.equal(zap.enviados.length, 1);
  assert.equal(zap.enviados[0].numero, "5534999990011");
  assert.ok(zap.enviados[0].instancia.includes(id("vende")));
  assert.match(zap.enviados[0].texto, /https:\/\/hub\.test\/avaliar\/[\w-]{20,}/);
  // Não manda de novo.
  assert.deepEqual(await envio.rodada(), { enviados: 0 });
  // Fim de semana, envio desligado ou WhatsApp desconectado: nada sai.
  contrato({ nome: "Outra", fone: "34999990033" });
  const sabado = criarEnvioDeAvaliacoes({ banco, evolution: zap, endereco: () => "https://hub.test", relogio: () => new Date("2026-12-19T13:00:00Z"), hoje: () => HOJE, pausa: 0 });
  assert.deepEqual(await sabado.rodada(), { enviados: 0 });
  const desligado = criarEnvioDeAvaliacoes({ banco, evolution: whatsappFalso({ estado: "close" }), endereco: () => "https://hub.test", relogio: () => SEGUNDA, hoje: () => HOJE, pausa: 0 });
  assert.deepEqual(await desligado.rodada(), { enviados: 0 });
  banco.gravarAvaliacoesLigado(false);
  assert.deepEqual(await envio.rodada(), { enviados: 0 });
  banco.gravarAvaliacoesLigado(true);
  // Falha passageira: tenta de novo na volta seguinte. Envio incerto: não repete.
  let vez = 0;
  const instavel = criarEnvioDeAvaliacoes({ banco, evolution: whatsappFalso({ resposta: () => (vez++ ? { ok: true } : { ok: false, erro: "fora do ar" }) }), endereco: () => "https://hub.test", relogio: () => SEGUNDA, hoje: () => HOJE, pausa: 0 });
  assert.deepEqual(await instavel.rodada(), { enviados: 0 });
  assert.deepEqual(await instavel.rodada(), { enviados: 1 });
  contrato({ nome: "Incerta", fone: "34999990044" });
  const incerto = criarEnvioDeAvaliacoes({ banco, evolution: whatsappFalso({ resposta: { ok: false, incerto: true } }), endereco: () => "https://hub.test", relogio: () => SEGUNDA, hoje: () => HOJE, pausa: 0 });
  await incerto.rodada();
  assert.deepEqual(await envio.rodada(), { enviados: 0 });
  assert.equal(banco.listarAvaliacoes().enviadas, 3);
});

test("o cliente responde uma vez, e só o publicado com autorização aparece no site", async (t) => {
  const { banco, contrato, fim } = abrir(t);
  const pastaPublica = join(raiz, "public");
  const cotador = criarApp({ banco, pastaPublica, pastaUploads: join(banco.pastaDocumentos ?? tmpdir(), "u"), pastaBackups: join(tmpdir(), "b-aval"), env: {}, exigirLogin: true, linkPublico: () => ({ estado: "ativo", url: "https://hub.test" }) });
  const s = criarAppExterna({ publica: criarAppPublica({ banco, pastaPublica, pastaUploads: join(tmpdir(), "u-aval") }), cotador }).listen(0, "127.0.0.1");
  await new Promise((r) => s.once("listening", r));
  t.after(() => new Promise((ok) => { s.closeAllConnections(); s.close(() => { fim(); ok(); }); }));
  const base = `http://127.0.0.1:${s.address().port}`;
  const form = (caminho, dados) => fetch(base + caminho, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(dados) });
  const entrar = async (login) => {
    const r = await fetch(`${base}/login`, { method: "POST", redirect: "manual", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ usuario: login, login, senha: "senha-de-teste" }) });
    return r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  };
  const api = (caminho, cookie, metodo = "GET", json) => fetch(base + caminho, { method: metodo, headers: { cookie, ...(json ? { "Content-Type": "application/json" } : {}) }, body: json ? JSON.stringify(json) : undefined });

  const c1 = contrato(), c2 = contrato({ nome: "Pedro Alves", fone: "34999990055" });
  const { token: t1 } = banco.criarAvaliacao({ ...c1, usuarioId: c1.usuarioId });
  const { token: t2 } = banco.criarAvaliacao({ ...c2, usuarioId: c2.usuarioId });
  // Link que não existe.
  assert.equal((await fetch(`${base}/avaliar/nada`)).status, 404);
  const pagina = await fetch(`${base}/avaliar/${t1}`).then((r) => r.text());
  assert.match(pagina, /Maria, como foi o nosso atendimento\?/);
  // Sem nota, volta com o aviso e mantém o que foi digitado.
  const semNota = await form(`/avaliar/${t1}`, { texto: "Muito bom" });
  assert.equal(semNota.status, 400);
  assert.match(await semNota.text(), /Escolha uma nota[\s\S]*Muito bom/);
  assert.match(await form(`/avaliar/${t1}`, { nota: "5", texto: "Atendimento <b>ótimo</b>", cidade: "Uberlândia - MG", autoriza: "1" }).then((r) => r.text()), /Obrigado pela avaliação/);
  assert.match(await form(`/avaliar/${t1}`, { nota: "1" }).then((r) => r.text()), /Você já avaliou/);
  await form(`/avaliar/${t2}`, { nota: "4", texto: "Bom" }); // não autorizou mostrar
  // O site só mostra depois de publicar.
  banco.gravarSiteNoAr(true);
  assert.ok(!(await fetch(`${base}/`).then((r) => r.text())).includes("O que dizem nossos clientes"));
  const chefe = await entrar("chefe"), vende = await entrar("vende");
  assert.equal((await api("/api/site/avaliacoes", vende)).status, 403);
  const { lista } = await api("/api/site/avaliacoes", chefe).then((r) => r.json());
  assert.equal(lista.length, 2);
  const maria = lista.find((a) => a.nota === 5), pedro = lista.find((a) => a.nota === 4);
  assert.equal(maria.quem, "Maria S., Uberlândia - MG");
  assert.ok(!("fone" in maria) && !("nome" in maria));
  assert.equal((await api(`/api/site/avaliacoes/${pedro.id}`, chefe, "PUT", { situacao: "publicada" })).status, 409);
  assert.equal((await api(`/api/site/avaliacoes/${maria.id}`, chefe, "PUT", { situacao: "publicada" })).status, 200);
  const site = await fetch(`${base}/`).then((r) => r.text());
  assert.match(site, /O que dizem nossos clientes[\s\S]*Atendimento &lt;b&gt;ótimo&lt;\/b&gt;[\s\S]*Maria S\., Uberlândia - MG/);
  assert.ok(!site.includes("Bom</blockquote>") && !site.includes("Silva"));
  // Tirar do site.
  assert.equal((await api(`/api/site/avaliacoes/${maria.id}`, chefe, "PUT", { situacao: "oculta" })).status, 200);
  assert.ok(!(await fetch(`${base}/`).then((r) => r.text())).includes("O que dizem nossos clientes"));
  // Privacidade abre para todos.
  assert.match(await fetch(`${base}/privacidade`).then((r) => r.text()), /Como usamos os seus dados/);
});

test("o WhatsApp da página abre a conversa direto, com a mensagem de quem veio do site", async () => {
  const { paginaDoSite, MENSAGEM_DO_SITE } = await import("../server/site-html.js");
  const texto = encodeURIComponent(MENSAGEM_DO_SITE);
  const pagina = (agente) => paginaDoSite({ cidades: [], planos: [], empresa: { fone: "34999990000" }, agente });
  const computador = pagina("Mozilla/5.0 (Windows NT 10.0; Win64; x64)");
  assert.equal(computador.split(`https://web.whatsapp.com/send?phone=5534999990000&amp;text=${texto}`).length - 1, 3);
  assert.ok(!computador.includes("wa.me"));
  const celular = pagina("Mozilla/5.0 (Linux; Android 14)");
  assert.equal(celular.split(`https://api.whatsapp.com/send/?phone=5534999990000&amp;text=${texto}`).length - 1, 3);
});
