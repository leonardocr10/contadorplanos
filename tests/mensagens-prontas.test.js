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
    await pedir(admin, "/api/usuarios", "POST", { nome: "Corretor de Teste", login, email: `${login}@exemplo.com`, senha: "senha-do-corretor" });
    const u = (await (await pedir(admin, "/api/usuarios")).json()).find((x) => x.login === login);
    const nenhum = Object.fromEntries(Object.keys(u.permissoes).map((k) => [k, "nenhum"]));
    assert.equal((await pedir(admin, `/api/usuarios/${u.id}`, "PUT", { permissoes: { ...nenhum, ...permissoes } })).status, 200);
    return entrar(login, "senha-do-corretor");
  };
  return { banco, pedir, admin, corretor };
}

test("mensagens prontas: CNPJ agrupa por operadora; adesão fica um plano por linha", async (t) => {
  const { banco, pedir, admin } = await subir(t);
  const lista = await (await pedir(admin, "/api/mensagens-prontas")).json();
  // Cada plano está em um grupo só, e todos começam sem mensagem.
  assert.equal(lista.reduce((n, g) => n + g.planos.length, 0), new Set(banco.planosResumidos().map((p) => `${p.categoria}|${p.nome}`)).size);
  assert.ok(lista.every((g) => g.texto === "" && ["PF", "CNPJ"].includes(g.tipo) && g.id === `${g.tipo}|${g.nome}`));
  // CNPJ: um grupo por operadora, com todos os planos dela (PLAM e PLAMEDH são operadoras diferentes).
  const amil = lista.find((g) => g.id === "CNPJ|AMIL");
  assert.ok(amil.planos.length > 1 && amil.planos.every((n) => n.startsWith("AMIL")));
  assert.ok(lista.find((g) => g.id === "CNPJ|PLAM").planos.every((n) => !n.startsWith("PLAMEDH")));
  // Adesão: cada plano é o seu grupo; os de mesmo nome (entidades diferentes) são um só.
  const pf = lista.filter((g) => g.tipo === "PF");
  assert.ok(pf.every((g) => g.planos.length === 1 && g.planos[0] === g.nome));
  assert.ok(pf.some((g) => g.id === "PF|AMIL OURO") && pf.some((g) => g.id === "PF|AMIL OURO PARCIAL") && !pf.some((g) => g.id === "PF|AMIL"));
  assert.equal(pf.filter((g) => g.nome === "UNIMED BH UNIMAX").length, 1);
});

test("mensagens prontas: a mensagem que estava no grupo de uma operadora de adesão passa para cada plano dela", () => {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-msgpf-"));
  try {
    const arq = join(pasta, "c.db");
    let banco = new Banco(arq, seed);
    banco.db.exec(`INSERT INTO mensagens_prontas VALUES ('', 'PF|HAPVIDA', 'Texto Hapvida', '2026-12-01T10:00:00.000Z');
      INSERT INTO mensagens_prontas VALUES ('ana', 'PF|HAPVIDA', 'Hapvida da Ana', '2026-12-01T10:00:00.000Z');
      INSERT INTO mensagens_prontas VALUES ('ana', 'PF|HAPVIDA PF UBERABA', 'Já era do plano', '2026-12-01T11:00:00.000Z');
      INSERT INTO mensagens_prontas VALUES ('', 'CNPJ|AMIL', 'Amil empresa', '2026-12-01T10:00:00.000Z');
      PRAGMA user_version = 79;`);
    banco.fechar();
    banco = new Banco(arq, seed);
    const hapvida = banco.mensagensProntas("ana").filter((g) => g.tipo === "PF" && g.nome.startsWith("HAPVIDA"));
    assert.ok(hapvida.length > 1);
    assert.ok(hapvida.every((g) => g.padrao === "Texto Hapvida"));
    assert.equal(hapvida.find((g) => g.nome === "HAPVIDA PF UBERABA").texto, "Já era do plano");
    assert.ok(hapvida.filter((g) => g.nome !== "HAPVIDA PF UBERABA").every((g) => g.texto === "Hapvida da Ana"));
    assert.equal(banco.db.prepare("SELECT COUNT(*) AS n FROM mensagens_prontas WHERE grupo = 'PF|HAPVIDA'").get().n, 0);
    assert.equal(banco.mensagensProntas().find((g) => g.id === "CNPJ|AMIL").texto, "Amil empresa");
    banco.fechar();
  } finally {
    rmSync(pasta, { recursive: true, force: true });
  }
});

test("mensagens prontas: salva por grupo, texto vazio exclui e o grupo sem planos some", async (t) => {
  const { banco, pedir, admin } = await subir(t);

  const r = await pedir(admin, "/api/mensagens-prontas/PF%7CPLAM%20SA%C3%9ADE", "PUT", { texto: "  Olá, {nome}! Bem-vindo ao {plano}.  " });
  assert.equal(r.status, 200);
  const salvo = await r.json();
  assert.equal(salvo.texto, "Olá, {nome}! Bem-vindo ao {plano}.");
  assert.ok(salvo.atualizadoEm);
  assert.equal((await (await pedir(admin, "/api/mensagens-prontas")).json()).find((p) => p.id === "PF|PLAM SAÚDE").texto, salvo.texto);

  assert.equal((await pedir(admin, "/api/mensagens-prontas/nao-existe", "PUT", { texto: "x" })).status, 404);
  assert.equal((await pedir(admin, "/api/mensagens-prontas/PF%7CPLAM%20SA%C3%9ADE", "PUT", { texto: "x".repeat(2001) })).status, 400);
  assert.equal((await pedir(admin, "/api/mensagens-prontas/PF%7CPLAM%20SA%C3%9ADE", "PUT", { texto: 12 })).status, 400);

  // Texto vazio tira a mensagem: o plano volta ao aviso de plano ativo.
  assert.equal((await (await pedir(admin, "/api/mensagens-prontas/PF%7CPLAM%20SA%C3%9ADE", "PUT", { texto: "" })).json()).texto, "");
  assert.equal(banco.db.prepare("SELECT COUNT(*) AS n FROM mensagens_prontas").get().n, 0);

  // A mensagem do grupo fica enquanto ele tiver algum plano; sem nenhum, o grupo sai da lista.
  banco.salvarMensagemPronta("", "PF|AURORA SAÚDE", "Texto da Aurora");
  for (const p of banco.planosResumidos().filter((x) => x.categoria === "PF" && x.nome.startsWith("AURORA"))) banco.excluirPlano(p.id);
  assert.ok(!banco.mensagensProntas().some((g) => g.id === "PF|AURORA SAÚDE"));
  assert.equal((await pedir(admin, "/api/mensagens-prontas/PF%7CAURORA%20SA%C3%9ADE", "PUT", { texto: "x" })).status, 404);
});

test("mensagens prontas: cada login tem as suas, e as do administrador são a padrão de quem não escreveu", async (t) => {
  const { banco, pedir, admin, corretor } = await subir(t);
  const ana = await corretor("corretor-ana", { mensagens: "editar", contratos: "editar" });
  const bia = await corretor("corretor-bia", { mensagens: "editar", contratos: "editar" });
  const doPlano = async (cookie, id = "PF|PLAM SAÚDE") => (await (await pedir(cookie, "/api/mensagens-prontas")).json()).find((p) => p.id === id);

  await pedir(admin, "/api/mensagens-prontas/PF%7CPLAM%20SA%C3%9ADE", "PUT", { texto: "Padrão do administrador" });
  await pedir(ana, "/api/mensagens-prontas/PF%7CPLAM%20SA%C3%9ADE", "PUT", { texto: "Mensagem da Ana" });

  // A Ana vê a dela e a padrão; a Bia, que não escreveu, só a padrão; ninguém vê a do outro corretor.
  assert.deepEqual([(await doPlano(ana)).texto, (await doPlano(ana)).padrao], ["Mensagem da Ana", "Padrão do administrador"]);
  assert.deepEqual([(await doPlano(bia)).texto, (await doPlano(bia)).padrao], ["", "Padrão do administrador"]);
  assert.deepEqual([(await doPlano(admin)).texto, (await doPlano(admin)).padrao], ["Padrão do administrador", ""]);
  assert.ok(!JSON.stringify(await (await pedir(bia, "/api/mensagens-prontas")).json()).includes("Mensagem da Ana"));

  // Excluir a própria só tira a dela: volta a valer a padrão, e a do administrador fica.
  await pedir(ana, "/api/mensagens-prontas/PF%7CPLAM%20SA%C3%9ADE", "PUT", { texto: "" });
  assert.deepEqual([(await doPlano(ana)).texto, (await doPlano(ana)).padrao], ["", "Padrão do administrador"]);
  assert.equal(banco.db.prepare("SELECT COUNT(*) AS n FROM mensagens_prontas").get().n, 1);
});

test("mensagens prontas: as antigas, de uma por plano, viram a padrão do grupo do plano (a mais recente)", () => {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-msgmig-"));
  try {
    const arq = join(pasta, "c.db");
    let banco = new Banco(arq, seed);
    const amil = banco.planosResumidos().filter((p) => p.categoria === "CNPJ" && p.nome.startsWith("AMIL")).slice(0, 2).map((p) => p.id);
    // Volta a tabela para o formato antigo, uma mensagem por plano, e o banco para a versão dele.
    banco.db.exec(`DROP TABLE mensagens_prontas;
      CREATE TABLE mensagens_prontas (plano_id TEXT PRIMARY KEY, texto TEXT NOT NULL, atualizado_em TEXT NOT NULL);
      INSERT INTO mensagens_prontas VALUES ('plam-saude-pf', 'Texto antigo', '2026-12-01T10:00:00.000Z');
      INSERT INTO mensagens_prontas VALUES ('${amil[0]}', 'Amil mais nova', '2026-12-01T12:00:00.000Z');
      INSERT INTO mensagens_prontas VALUES ('${amil[1]}', 'Amil mais velha', '2026-12-01T09:00:00.000Z');
      INSERT INTO mensagens_prontas VALUES ('plano-apagado', 'Some', '2026-12-01T09:00:00.000Z');
      PRAGMA user_version = 77;`);
    banco.fechar();
    banco = new Banco(arq, seed);
    assert.deepEqual(banco.db.prepare("SELECT usuario_id, grupo, texto FROM mensagens_prontas ORDER BY grupo").all().map((m) => ({ ...m })), [
      { usuario_id: "", grupo: "CNPJ|AMIL", texto: "Amil mais nova" },
      { usuario_id: "", grupo: "PF|PLAM SAÚDE", texto: "Texto antigo" },
    ]);
    assert.equal(banco.mensagensProntas("um-corretor").find((p) => p.id === "PF|PLAM SAÚDE").padrao, "Texto antigo");
    banco.fechar();
  } finally {
    rmSync(pasta, { recursive: true, force: true });
  }
});

test("mensagens prontas: quem vê a tela ou os contratos lê; só com Editar altera", async (t) => {
  const { pedir, corretor } = await subir(t);
  const soVe = await corretor("corretor-ve", { mensagens: "ver" });
  assert.equal((await pedir(soVe, "/api/mensagens-prontas")).status, 200);
  assert.equal((await pedir(soVe, "/api/mensagens-prontas/PF%7CPLAM%20SA%C3%9ADE", "PUT", { texto: "x" })).status, 403);

  // Contratos vendidos usa as mensagens no WhatsApp, mesmo sem acesso à tela delas.
  const contratos = await corretor("corretor-contratos", { contratos: "editar" });
  assert.equal((await pedir(contratos, "/api/mensagens-prontas")).status, 200);
  assert.equal((await pedir(contratos, "/api/mensagens-prontas/PF%7CPLAM%20SA%C3%9ADE", "PUT", { texto: "x" })).status, 403);

  const nada = await corretor("corretor-nada", { cotacao: "editar" });
  assert.equal((await pedir(nada, "/api/mensagens-prontas")).status, 403);

  const edita = await corretor("corretor-edita", { mensagens: "editar" });
  assert.equal((await pedir(edita, "/api/mensagens-prontas/PF%7CPLAM%20SA%C3%9ADE", "PUT", { texto: "Olá" })).status, 200);
});

test("mensagens prontas: sem escolher, todo usuário escreve as suas", async () => {
  const { permissoesDoUsuario } = await import("../server/permissoes.js");
  assert.equal(permissoesDoUsuario("usuario", "{}").mensagens, "editar");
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

test("ordem do menu: Mensagens Prontas depois de Tabelas de Valores e Documentos, antes de Configurações", () => {
  const html = readFileSync(join(raiz, "public", "index.html"), "utf8");
  const menu = [...html.matchAll(/<button[^>]*data-(?:view|tela)="([\w-]+)"/g)].map((m) => m[1]);
  assert.deepEqual(menu, ["inicio", "site", "posts", "cotacao", "estudo", "historico", "aceites", "contratos", "financeiro", "regras", "comissoes", "resgate", "clientes", "planos", "documentos", "mensagens", "kanban", "configuracoes"]);
  assert.ok(html.includes('id="v-mensagens"'));
});

test("mensagens prontas: imagem da mensagem, sem o nome do cliente, nas cores do plano e com passos em cartões", async (t) => {
  const { pedir, admin, corretor } = await subir(t);
  const texto = [
    "Olá, {nome}! Tudo bem? 😊",
    "Seu plano {plano} já está ativo!",
    "",
    "📱 Como acessar sua carteirinha digital:",
    "1. Baixe o aplicativo.",
    "2. Faça o *cadastro*.",
    "",
    "💡 Pelo aplicativo você consulta a rede.",
    "",
    "{corretor}",
    "{empresa} · {telefone}",
  ].join("\n");
  const r = await pedir(admin, `/api/mensagens-prontas/${encodeURIComponent("PF|AMIL OURO")}/imagem`, "POST", { texto });
  assert.equal(r.status, 200);
  const { html } = await r.json();
  assert.ok(html.includes("<h1>AMIL OURO</h1>") && html.includes("logo-amil") && html.includes("--accent:"));
  assert.ok(html.includes("Olá! Tudo bem?") && !html.includes("{nome}") && html.includes("Seu plano AMIL OURO já está ativo!"));
  // A lista numerada vira cartões, com a linha de antes como título; a linha com emoji vira destaque.
  assert.ok(html.includes("<h2>Como acessar sua carteirinha digital</h2>"));
  assert.equal(html.match(/class="msg-passo"/g).length, 2);
  assert.ok(html.includes("Faça o <b>cadastro</b>.") && html.includes('class="msg-destaque"'));
  assert.ok(!html.includes("<script"));
  // Em Contratos vendidos vai a mensagem do painel, já com o nome do cliente: ele fica na imagem.
  const doContrato = await (await pedir(admin, `/api/mensagens-prontas/${encodeURIComponent("PF|AMIL OURO")}/imagem`, "POST", { texto: "Olá, Ivo! Tudo bem?" })).json();
  assert.ok(doContrato.html.includes("Olá, Ivo! Tudo bem?"));
  // CNPJ: a imagem leva o nome da operadora, porque a mensagem vale para todos os planos dela.
  const cnpj = await (await pedir(admin, `/api/mensagens-prontas/${encodeURIComponent("CNPJ|AMIL")}/imagem`, "POST", { texto: "Seu plano {plano} está ativo." })).json();
  assert.ok(cnpj.html.includes("<h1>AMIL</h1>") && cnpj.html.includes("Seu plano AMIL está ativo."));
  // Grupo que não existe, texto vazio; quem só vê Contratos vendidos gera (a imagem também está no WhatsApp de lá),
  // quem não vê nenhuma das duas telas, não.
  assert.equal((await pedir(admin, `/api/mensagens-prontas/${encodeURIComponent("PF|NADA")}/imagem`, "POST", { texto })).status, 404);
  assert.equal((await pedir(admin, `/api/mensagens-prontas/${encodeURIComponent("PF|AMIL OURO")}/imagem`, "POST", { texto: "  " })).status, 400);
  const soContratos = await corretor("socontratos", { mensagens: "nenhum", contratos: "ver" });
  assert.equal((await pedir(soContratos, `/api/mensagens-prontas/${encodeURIComponent("PF|AMIL OURO")}/imagem`, "POST", { texto })).status, 200);
  const semTela = await corretor("semtela", { mensagens: "nenhum", contratos: "nenhum" });
  assert.equal((await pedir(semTela, `/api/mensagens-prontas/${encodeURIComponent("PF|AMIL OURO")}/imagem`, "POST", { texto })).status, 403);
});

test("imagem da mensagem: títulos viram seções e nada fica solto (link, dados de acesso e parágrafos em cartões)", async () => {
  const { renderizarMensagem } = await import("../server/proposta-html.js");
  const texto = [
    "Olá Ivo, tudo bem?",
    "",
    "O plano de saúde entra em vigência hoje:",
    "",
    "Gentileza baixar o aplicativo e fazer o cadastro.",
    "",
    "Atenção 🚨",
    "",
    "Os boletos saem no portal pelo link abaixo.",
    "",
    "https://exemplo.com.br/portal?x=%2F1",
    "",
    "Passo a Passo portal:",
    "",
    "Tipo de acesso: Beneficiário",
    "Usuário: CPF",
    "Senha: CPF",
    "",
    "Diego Araújo",
    "Corretora · 34999990000",
  ].join("\n");
  const html = renderizarMensagem({ plano: { nome: "HAPVIDA NOSSO PLANO" }, titulo: "HAPVIDA NOSSO PLANO", texto, corretor: { nome: "Diego Araújo" } });
  const corpo = html.slice(html.indexOf('<div class="msg-corpo">'));
  assert.ok(corpo.includes('<p class="msg-intro">Olá Ivo, tudo bem?</p>'));
  for (const t of ["O plano de saúde entra em vigência hoje", "Atenção", "Passo a Passo portal"]) assert.ok(corpo.includes(`<h2>${t}</h2>`), t);
  assert.equal(corpo.match(/class="msg-sec"/g).length, 3);
  assert.ok(corpo.includes('<div class="msg-caixa"><p>Gentileza baixar o aplicativo e fazer o cadastro.</p></div>'));
  assert.ok(corpo.includes('class="msg-url">https://exemplo.com.br/portal?x=%2F1</span>'));
  assert.ok(corpo.includes("<small>Usuário</small><b>CPF</b>") && corpo.includes("<small>Tipo de acesso</small><b>Beneficiário</b>"));
  assert.equal(corpo.match(/class="msg-dado"/g).length, 3);
  assert.ok(corpo.includes("Seu consultor") && corpo.includes('msg-assina-nome">Diego Araújo'));
  // Fora da abertura, nenhum parágrafo fica sem cartão.
  assert.equal(corpo.match(/<p[ >]/g).length, 1 + corpo.match(/class="msg-caixa"/g).length);
});

test("mensagem pronta sem nome do cliente não deixa espaço antes da pontuação", () => {
  assert.equal(preencherMensagemPronta("Olá {nome} ! Tudo bem?", { cliente: "" }), "Olá! Tudo bem?");
  assert.equal(preencherMensagemPronta("Olá {nome}, tudo bem?", { cliente: "" }), "Olá, tudo bem?");
  assert.equal(preencherMensagemPronta("Olá {nome} ! Tudo bem?", { cliente: "Ivo Teodoro" }), "Olá Ivo ! Tudo bem?");
});

test("imagem da mensagem que começa direto na lista: o item 1 é um cartão como os outros", async () => {
  const { renderizarMensagem } = await import("../server/proposta-html.js");
  const corpo = (texto) => renderizarMensagem({ plano: { nome: "SULAMÉRICA" }, titulo: "SULAMÉRICA", texto }).split('<div class="msg-corpo">')[1];
  const numeros = (h) => [...h.matchAll(/msg-num">(\d+)</g)].map((m) => m[1]);
  let h = corpo("1. BAIXE O APP\n\nProcure na loja.\n\n2. ABRA O APLICATIVO\n\nToque em entrar.");
  assert.deepEqual(numeros(h), ["1", "2"]);
  assert.ok(!h.includes("msg-intro"));
  // Saudação colada na lista: ela continua como abertura, e todos os itens viram cartões.
  h = corpo("Olá, Maria!\n1. Baixe o app\n2. Entre com o CPF");
  assert.match(h, /msg-intro">Olá, Maria!<\/p>/);
  assert.deepEqual(numeros(h), ["1", "2"]);
  assert.match(corpo("Olá, Maria!\n\nTudo bem?"), /msg-intro">Olá, Maria!<\/p><div class="msg-caixa">/);
  assert.ok(!corpo("").includes("msg-intro"));
});
