import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Banco } from "../server/db.js";
import { criarApp } from "../server/app.js";
import { LIMITE_POR_DIA, MAX_TENTATIVAS, criarEvolution, criarResgate, ehFeriado, horaDeEnviar, inicioDoDia, instanciaDe, montarMensagem } from "../server/resgate.js";
import { MENSAGEM_RESGATE_PADRAO } from "../public/js/mensagem.js";

const raiz = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const seed = join(raiz, "dados", "planos.json");
const DIA = 24 * 60 * 60_000;
// Segunda-feira, 16/11/2026, 14h em Brasília (17h UTC).
const SEGUNDA_14H = new Date("2026-11-16T17:00:00Z");

function abrirBanco(t) {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-resgate-"));
  const banco = new Banco(join(pasta, "c.db"), seed);
  t.after(() => { banco.fechar(); rmSync(pasta, { recursive: true, force: true }); });
  return banco;
}

const cotacao = (fone, cliente, extra = {}) => ({
  fone, cliente, tipo: "PF", idades: "35", vidas: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0], over: {}, planos: [{ id: "amil-prata", nome: "AMIL PRATA", enf: 300, apto: 400 }], mensagem: `Cotação de ${cliente}`, ...extra,
});
// Grava a cotação com a data de "dias" atrás.
function cotou(banco, usuarioId, fone, cliente, dias, extra = {}) {
  const { cotacao: c } = banco.salvarCotacao({ ...cotacao(fone, cliente, { mensagem: `${cliente} ${dias}`, ...extra }), usuarioId });
  banco.db.prepare("UPDATE cotacoes SET criado_em = ? WHERE id = ?").run(new Date(SEGUNDA_14H.getTime() - dias * DIA).toISOString(), c.id);
  return c;
}
const AGORA = SEGUNDA_14H.toISOString();

// Evolution de mentira: guarda o que foi enviado e responde como o serviço de verdade.
function evolutionFalsa({ estado = "open", semWhatsApp = [], falhar = false } = {}) {
  const enviadas = [];
  return {
    enviadas,
    estado: async () => ({ estado: typeof estado === "function" ? estado() : estado, numero: "5534999990000" }),
    conectar: async (instancia) => ({ qr: `data:image/png;base64,QR-${instancia}`, codigo: "" }),
    desconectar: async () => {},
    enviarTexto: async (instancia, numero, texto) => {
      if (falhar) return { ok: false, erro: "O serviço de WhatsApp não enviou (erro 500)." };
      if (semWhatsApp.includes(numero)) return { ok: false, semWhatsApp: true, erro: "Este número não tem WhatsApp." };
      enviadas.push({ instancia, numero, texto });
      return { ok: true };
    },
  };
}

test("a mensagem usa o primeiro nome do cliente, o plano e o corretor", () => {
  const texto = montarMensagem("", { cliente: "MARIANA ALVES", plano: "AMIL PRATA", corretor: "Ana Souza" });
  assert.ok(texto.startsWith("Olá, Mariana! Tudo bem? 😊"));
  assert.equal(texto, "Olá, Mariana! Tudo bem? 😊\n\nAqui é Ana Souza, especialista em planos de saúde.\n\nHá algum tempo fizemos uma cotação para você. Gostaria de saber se ainda tem interesse em contratar um plano.\n\nPosso atualizar sua cotação com os valores e condições atuais, buscando a melhor opção para você, sem compromisso!");
  // Quem usar {plano} no próprio texto recebe o plano cotado.
  assert.equal(montarMensagem("Cotação do {plano}", { plano: "AMIL PRATA" }), "Cotação do AMIL PRATA");
  // Sem nome, o cumprimento fica sem a vírgula solta.
  assert.ok(montarMensagem(MENSAGEM_RESGATE_PADRAO, { plano: "X" }).startsWith("Olá! Tudo bem?"));
  assert.equal(montarMensagem("Oi {nome}, da {empresa}: {plano}", { cliente: "joão", empresa: "Corretora Alfa" }), "Oi João, da Corretora Alfa: de saúde");
});

test("o envio só acontece em dia útil (sem feriado nacional nem Carnaval), das 9h às 18h de Brasília", () => {
  assert.equal(horaDeEnviar(new Date("2026-11-16T12:00:00Z")), true); // segunda, 9h
  assert.equal(horaDeEnviar(new Date("2026-11-16T11:59:00Z")), false); // segunda, 8h59
  assert.equal(horaDeEnviar(new Date("2026-11-16T20:59:00Z")), true); // segunda, 17h59
  assert.equal(horaDeEnviar(new Date("2026-11-16T21:00:00Z")), false); // segunda, 18h
  assert.equal(horaDeEnviar(new Date("2026-11-21T15:00:00Z")), false); // sábado
  assert.equal(horaDeEnviar(new Date("2026-11-22T15:00:00Z")), false); // domingo
  // Feriados nacionais e Carnaval, mesmo em dia de semana; o dia segue o horário de Brasília.
  for (const dia of ["2026-12-25", "2026-11-20", "2026-11-02", "2026-04-21", "2026-04-03", "2026-02-16", "2026-02-17", "2027-03-26", "2027-02-09"]) {
    assert.equal(horaDeEnviar(new Date(`${dia}T15:00:00Z`)), false, dia);
  }
  assert.equal(horaDeEnviar(new Date("2026-12-24T15:00:00Z")), true); // véspera de Natal, quinta
  assert.equal(horaDeEnviar(new Date("2026-02-18T15:00:00Z")), true); // quarta de Cinzas
  assert.equal(horaDeEnviar(new Date("2026-04-02T15:00:00Z")), true); // quinta-feira antes da Sexta-feira Santa
  assert.equal(ehFeriado("2025-04-18"), true); // Sexta-feira Santa de 2025 (Páscoa em 20/04)
  assert.equal(ehFeriado("2025-03-04"), true); // terça de Carnaval de 2025
  assert.equal(ehFeriado("2026-06-04"), false); // Corpus Christi é ponto facultativo, fica de fora
});

test("entra no resgate quem cotou há mais de 90 dias e não fechou, uma vez só", (t) => {
  const banco = abrirBanco(t);
  const u = banco.criarUsuario({ login: "ana", senhaHash: "x" });
  cotou(banco, u.id, "34999990001", "Antigo", 120);
  cotou(banco, u.id, "34999990002", "Recente", 30);
  cotou(banco, u.id, "34999990003", "Cotou de novo", 150);
  cotou(banco, u.id, "34999990003", "Cotou de novo", 10, { planos: [{ id: "b", nome: "B", enf: 1, apto: 2 }] });
  cotou(banco, u.id, "34999990004", "Vendido", 200, { status: "Vendida" });
  cotou(banco, u.id, "34999990007", "Negativa", 200, { status: "Negativa" });
  cotou(banco, u.id, "34999990005", "Com contrato", 200);
  const contrato = banco.criarContrato({ nome: "Com contrato", fone: "34999990005", plano: "AMIL PRATA", valor: 300, ativacao: "2026-08-01" });
  banco.db.prepare("UPDATE contratos SET usuario_id = ? WHERE id = ?").run(u.id, contrato.id);
  cotou(banco, "", "34999990006", "Sem dono", 200);
  // O mesmo telefone em outro login é outro resgate, com o WhatsApp de quem cotou.
  const outro = banco.criarUsuario({ login: "joao", senhaHash: "x" });
  cotou(banco, outro.id, "34999990001", "Antigo", 100);

  assert.equal(banco.coletarResgates(AGORA), 2);
  const lista = banco.listarResgates(u.id);
  assert.deepEqual(lista.map((r) => [r.cliente, r.plano, r.status]), [["Antigo", "AMIL PRATA", "pendente"]]);
  assert.equal(banco.listarResgates(outro.id).length, 1);
  // Coletar de novo não repete.
  assert.equal(banco.coletarResgates(AGORA), 0);

  // Quem estava na fila e foi marcado como Negativa sai da fila.
  const c8 = cotou(banco, u.id, "34999990008", "Desistiu", 120);
  banco.coletarResgates(AGORA);
  assert.ok(banco.listarResgates(u.id).some((r) => r.cliente === "Desistiu"));
  banco.mudarStatus(c8.id, "Negativa");
  banco.coletarResgates(AGORA);
  assert.ok(!banco.listarResgates(u.id).some((r) => r.cliente === "Desistiu"));

  // Quem estava na fila e cotou de novo sai da fila.
  cotou(banco, outro.id, "34999990001", "Antigo", 1, { planos: [{ id: "c", nome: "C", enf: 1, apto: 2 }] });
  banco.coletarResgates(AGORA);
  assert.equal(banco.listarResgates(outro.id).length, 0);

  // Depois de enviado, o cliente não recebe outra vez, mesmo que fique mais 90 dias sem cotar.
  banco.marcarResgate(lista[0].id, { status: "enviado", enviadoEm: SEGUNDA_14H.toISOString() });
  cotou(banco, u.id, "34999990001", "Antigo", 95, { planos: [{ id: "d", nome: "D", enf: 1, apto: 2 }] });
  banco.coletarResgates(AGORA);
  assert.deepEqual(banco.listarResgates(u.id).map((r) => r.status), ["enviado"]);

  // Cotação excluída no Histórico: o cliente sai do resgate, esteja na fila, cancelado ou com erro.
  const fila = cotou(banco, u.id, "34999990009", "Excluído na fila", 120);
  const cancelado = cotou(banco, u.id, "34999990010", "Excluído cancelado", 120);
  banco.coletarResgates(AGORA);
  banco.marcarResgate(banco.listarResgates(u.id).find((r) => r.cliente === "Excluído cancelado").id, { status: "cancelado" });
  banco.excluirCotacao(fila.id);
  banco.excluirCotacao(cancelado.id);
  banco.coletarResgates(AGORA);
  assert.deepEqual(banco.listarResgates(u.id).map((r) => r.cliente), ["Antigo"]);
  // O que já foi enviado continua registrado, mesmo sem a cotação.
  for (const c of banco.db.prepare("SELECT id FROM cotacoes WHERE usuario_id = ? AND fone = ?").all(u.id, "34999990001")) banco.excluirCotacao(c.id);
  banco.coletarResgates(AGORA);
  assert.deepEqual(banco.listarResgates(u.id).map((r) => [r.cliente, r.status]), [["Antigo", "enviado"]]);
});

test("quem aceitou a proposta depois da última cotação sai da fila e não vai para a Base de Clientes", (t) => {
  const banco = abrirBanco(t);
  const u = banco.criarUsuario({ login: "ana", senhaHash: "x" });
  const outro = banco.criarUsuario({ login: "joao", senhaHash: "x" });
  const aceitar = (usuarioId, fone, dias) => {
    const token = banco.salvarProposta({ cliente: "X", corretor: { usuarioId }, plano: { nome: "AMIL PRATA" } }, fone);
    banco.db.prepare("UPDATE propostas SET aceito_em = ? WHERE token = ?").run(new Date(SEGUNDA_14H.getTime() - dias * DIA).toISOString(), token);
  };
  cotou(banco, u.id, "34999990001", "Aceitou", 120);
  cotou(banco, u.id, "34999990002", "Aceitou antes", 120);
  cotou(banco, u.id, "34999990003", "Aceitou com outro", 120);
  assert.equal(banco.coletarResgates(AGORA), 3);
  aceitar(u.id, "34999990001", 110);
  aceitar(u.id, "34999990002", 300); // aceitou uma proposta antiga e voltou a cotar depois
  aceitar(outro.id, "34999990003", 110); // o aceite de outro login não conta
  banco.coletarResgates(AGORA);
  const fila = banco.listarResgates(u.id);
  assert.deepEqual(fila.map((r) => r.cliente).sort(), ["Aceitou antes", "Aceitou com outro"]);
  // Recebeu a mensagem e depois aceitou: fica no Resgate, sem data para ir para a base.
  for (const r of fila) banco.marcarResgate(r.id, { status: "enviado", enviadoEm: AGORA });
  aceitar(u.id, "34999990003", 0);
  assert.deepEqual([...banco.previsaoParaBase(u.id).keys()], [fila.find((r) => r.cliente === "Aceitou antes").id]);
});

test("quem cota de novo e continua na fila passa a ter os dados da última cotação", (t) => {
  const banco = abrirBanco(t);
  const u = banco.criarUsuario({ login: "ana", senhaHash: "x" });
  banco.gravarConfigResgate(u.id, { dias: 1 });
  cotou(banco, u.id, "34999990001", "Maria", 40);
  banco.coletarResgates(AGORA);
  const [antes] = banco.listarResgates(u.id);
  cotou(banco, u.id, "34999990001", "Maria Alves", 5, { planos: [{ id: "b", nome: "PLANO NOVO", enf: 1, apto: 2 }] });
  assert.equal(banco.coletarResgates(AGORA), 0);
  const [depois] = banco.listarResgates(u.id);
  assert.deepEqual([depois.id, depois.cliente, depois.plano], [antes.id, "Maria Alves", "PLANO NOVO"]);
  assert.ok(depois.cotacaoEm > antes.cotacaoEm);
});

test("cada corretor escolhe os dias sem cotar; mudar os dias refaz a fila", (t) => {
  const banco = abrirBanco(t);
  const ana = banco.criarUsuario({ login: "ana", senhaHash: "x" });
  const joao = banco.criarUsuario({ login: "joao", senhaHash: "x" });
  cotou(banco, ana.id, "34999990001", "Cliente 40 dias", 40);
  cotou(banco, ana.id, "34999990002", "Cliente 100 dias", 100);
  cotou(banco, joao.id, "34999990003", "Cliente 40 dias", 40);
  assert.equal(banco.lerConfigResgate(ana.id).dias, 90);
  banco.gravarConfigResgate(ana.id, { dias: 30 });
  // Os outros campos ficam como estavam.
  assert.deepEqual(banco.lerConfigResgate(ana.id), { ativo: true, mensagem: "", dias: 30, limite: 30, intervaloMin: 2, intervaloMax: 5, baseDias: 30, avisarSair: false });
  banco.coletarResgates(AGORA);
  assert.deepEqual(banco.listarResgates(ana.id).map((r) => r.cliente), ["Cliente 40 dias", "Cliente 100 dias"]);
  // O João continua nos 90 dias.
  assert.equal(banco.listarResgates(joao.id).length, 0);
  // Ao aumentar os dias, quem ainda não chegou no novo limite sai da fila (o que já foi enviado fica).
  banco.gravarConfigResgate(ana.id, { dias: 60 });
  banco.coletarResgates(AGORA);
  assert.deepEqual(banco.listarResgates(ana.id).map((r) => r.cliente), ["Cliente 100 dias"]);
  // Com 0 dias, quem acabou de cotar entra na hora (serve para testar o envio).
  cotou(banco, ana.id, "34999990004", "Cliente de hoje", 0.01);
  banco.gravarConfigResgate(ana.id, { dias: 0 });
  banco.coletarResgates(AGORA);
  assert.ok(banco.listarResgates(ana.id).some((r) => r.cliente === "Cliente de hoje"));
});

test("a rodada envia uma mensagem por vendedor conectado, no horário, com intervalo e limite por dia", async (t) => {
  const banco = abrirBanco(t);
  const ana = banco.criarUsuario({ login: "ana", senhaHash: "x", nome: "Ana Souza" });
  const joao = banco.criarUsuario({ login: "joao", senhaHash: "x" });
  const carla = banco.criarUsuario({ login: "carla", senhaHash: "x" });
  cotou(banco, ana.id, "34999990001", "Mariana Alves", 200);
  cotou(banco, ana.id, "34999990002", "Carlos Pereira", 100);
  cotou(banco, joao.id, "34999990003", "Juliana Costa", 100);
  cotou(banco, carla.id, "34999990004", "Paulo Lima", 100);
  banco.gravarConfigResgate(carla.id, { ativo: false });
  let agora = SEGUNDA_14H;
  const evolution = evolutionFalsa({ estado: () => "open" });
  // João não conectou o WhatsApp.
  evolution.estado = async (instancia) => ({ estado: instancia === instanciaDe(joao.id) ? "close" : "open", numero: "" });
  const resgate = criarResgate({ banco, evolution, relogio: () => agora, sorteio: () => 0 });

  await resgate.rodada();
  // Só a Ana envia, e começa por quem espera há mais tempo.
  assert.deepEqual(evolution.enviadas.map((e) => [e.instancia, e.numero]), [[instanciaDe(ana.id), "5534999990001"]]);
  assert.ok(evolution.enviadas[0].texto.startsWith("Olá, Mariana!"));
  const mariana = banco.listarResgates(ana.id).find((r) => r.cliente === "Mariana Alves");
  assert.equal(mariana.status, "enviado");
  assert.equal(mariana.enviadoEm, SEGUNDA_14H.toISOString());
  assert.equal(mariana.mensagem, evolution.enviadas[0].texto);

  // Um minuto depois ainda é cedo; passado o intervalo, sai a próxima.
  agora = new Date(SEGUNDA_14H.getTime() + 60_000);
  await resgate.rodada();
  assert.equal(evolution.enviadas.length, 1);
  agora = new Date(SEGUNDA_14H.getTime() + 3 * 60_000);
  await resgate.rodada();
  assert.equal(evolution.enviadas.length, 2);

  // Fora do horário nada sai.
  cotou(banco, ana.id, "34999990009", "Fora do horário", 100);
  agora = new Date("2026-11-21T15:00:00Z");
  await resgate.rodada();
  assert.equal(evolution.enviadas.length, 2);

  // O limite vale para os envios do mesmo dia.
  agora = new Date(SEGUNDA_14H.getTime() + DIA - 60 * 60_000);
  banco.db.prepare("UPDATE resgates SET enviado_em = ? WHERE status = 'enviado'").run(new Date(agora.getTime() - 60_000).toISOString());
  for (let i = 0; i < LIMITE_POR_DIA - 2; i++) {
    banco.db.prepare("INSERT INTO resgates (id, usuario_id, fone, cotacao_em, status, criado_em, enviado_em) VALUES (?, ?, ?, ?, 'enviado', ?, ?)")
      .run(`r-lim-${i}`, ana.id, `3400000${String(i).padStart(4, "0")}`, "2026-01-01", "2026-01-01", agora.toISOString());
  }
  await resgate.rodada();
  assert.equal(evolution.enviadas.length, 2);
  assert.equal(banco.listarResgates(carla.id)[0].status, "pendente");
});

test("o dia do limite começa à meia-noite de Brasília", () => {
  assert.equal(inicioDoDia(new Date("2026-12-17T02:59:59Z")).toISOString(), "2026-12-16T03:00:00.000Z");
  assert.equal(inicioDoDia(new Date("2026-12-17T03:00:00Z")).toISOString(), "2026-12-17T03:00:00.000Z");
});

test("cada vendedor escolhe quantas mensagens por dia e o intervalo entre elas", async (t) => {
  const banco = abrirBanco(t);
  const ana = banco.criarUsuario({ login: "ana", senhaHash: "x" });
  for (let i = 1; i <= 5; i++) cotou(banco, ana.id, `3499999000${i}`, `Cliente ${i}`, 100 + i);
  banco.gravarConfigResgate(ana.id, { limite: 2, intervaloMin: 10, intervaloMax: 20 });
  let agora = SEGUNDA_14H;
  const evolution = evolutionFalsa();
  // Sorteio no meio: a espera fica em 15 minutos.
  const resgate = criarResgate({ banco, evolution, relogio: () => agora, sorteio: () => 0.5 });
  const em = async (minutos) => { agora = new Date(SEGUNDA_14H.getTime() + minutos * 60_000); await resgate.rodada(); return evolution.enviadas.length; };

  assert.equal(await em(0), 1);
  assert.equal(await em(14), 1);
  assert.equal(await em(15), 2);
  // Chegou ao limite de 2 no dia: mesmo depois do intervalo, nada sai.
  assert.equal(await em(40), 2);
  // Subindo o limite e encurtando o intervalo, vale já na próxima volta.
  banco.gravarConfigResgate(ana.id, { limite: 5, intervaloMin: 1, intervaloMax: 1 });
  assert.equal(await em(41), 3);
  assert.equal(await em(41.5), 3);
  assert.equal(await em(42), 4);
  // Os envios do fim da tarde não ocupam o limite da manhã seguinte.
  banco.gravarConfigResgate(ana.id, { limite: 4 });
  assert.equal(await em(50), 4);
  assert.equal(await em(19 * 60), 5);
});

test("número sem WhatsApp para na hora; outras falhas tentam de novo até o limite", async (t) => {
  const banco = abrirBanco(t);
  const ana = banco.criarUsuario({ login: "ana", senhaHash: "x" });
  cotou(banco, ana.id, "34999990001", "Sem Zap", 200);
  let agora = SEGUNDA_14H;
  const resgate = criarResgate({ banco, evolution: evolutionFalsa({ semWhatsApp: ["5534999990001"] }), relogio: () => agora, sorteio: () => 0 });
  await resgate.rodada();
  const [r] = banco.listarResgates(ana.id);
  assert.equal(r.status, "erro");
  assert.equal(r.erro, "Este número não tem WhatsApp.");

  const banco2 = abrirBanco(t);
  const bia = banco2.criarUsuario({ login: "bia", senhaHash: "x" });
  cotou(banco2, bia.id, "34999990002", "Instável", 200);
  const resgate2 = criarResgate({ banco: banco2, evolution: evolutionFalsa({ falhar: true }), relogio: () => agora, sorteio: () => 0 });
  resgate2.coletar();
  for (let i = 0; i < MAX_TENTATIVAS; i++) {
    assert.equal(banco2.listarResgates(bia.id)[0].status, "pendente");
    await resgate2.rodada();
    agora = new Date(agora.getTime() + 10 * 60_000);
  }
  const falhou = banco2.listarResgates(bia.id)[0];
  assert.equal(falhou.status, "erro");
  assert.equal(falhou.tentativas, MAX_TENTATIVAS);
});

test("a Evolution recebe a chave no cabeçalho e o número com o código do país", async () => {
  assert.equal(criarEvolution({}), null);
  const pedidos = [];
  const respostas = {
    "GET /instance/connectionState/cotador-u1": [200, { instance: { instanceName: "cotador-u1", state: "open" } }],
    "GET /instance/fetchInstances?instanceName=cotador-u1": [200, [{ ownerJid: "5534999990000@s.whatsapp.net" }]],
    "GET /instance/connectionState/cotador-u2": [404, { message: "não existe" }],
    "GET /instance/connect/cotador-u2": [404, {}],
    "POST /instance/create": [201, { qrcode: { base64: "data:image/png;base64,AAA", pairingCode: "XYZ" } }],
    "POST /message/sendText/cotador-u1": [400, { response: { message: [{ exists: false, number: "5534999990001" }] } }],
  };
  const buscar = async (url, opcoes) => {
    const rota = `${opcoes.method} ${url.replace("http://evo:8080", "")}`;
    pedidos.push({ rota, chave: opcoes.headers.apikey, corpo: opcoes.body && JSON.parse(opcoes.body) });
    const [status, corpo] = respostas[rota] ?? [500, {}];
    return new Response(JSON.stringify(corpo), { status });
  };
  const evo = criarEvolution({ EVOLUTION_URL: "http://evo:8080/", EVOLUTION_API_KEY: "chave-de-teste" }, buscar);
  assert.deepEqual(await evo.estado("cotador-u1"), { estado: "open", numero: "5534999990000" });
  assert.deepEqual(await evo.estado("cotador-u2"), { estado: "inexistente", numero: "" });
  assert.deepEqual(await evo.conectar("cotador-u2"), { qr: "data:image/png;base64,AAA", codigo: "XYZ" });
  assert.deepEqual(pedidos.at(-1).corpo, { instanceName: "cotador-u2", integration: "WHATSAPP-BAILEYS", qrcode: true });
  const r = await evo.enviarTexto("cotador-u1", "5534999990001", "Oi");
  assert.deepEqual(r, { ok: false, semWhatsApp: true, erro: "Este número não tem WhatsApp." });
  assert.deepEqual(pedidos.at(-1).corpo, { number: "5534999990001", text: "Oi" });
  assert.ok(pedidos.every((p) => p.chave === "chave-de-teste"));
});

test("pela API, cada login vê só o próprio resgate, ajusta a mensagem e conecta o próprio WhatsApp", async (t) => {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-resgate-api-"));
  const banco = new Banco(join(pasta, "c.db"), seed);
  const evolution = evolutionFalsa({ estado: "close" });
  const resgate = criarResgate({ banco, evolution, relogio: () => new Date() });
  const sistema = { versao: async () => ({}), atualizar: async () => ({}) };
  const env = { LOGIN_USUARIO: "chefe", LOGIN_SENHA: "senha-do-admin-1" };
  const app = criarApp({ banco, pastaPublica: join(raiz, "public"), pastaUploads: join(pasta, "u"), pastaBackups: join(pasta, "b"), env, exigirLogin: true, sistema, resgate, enviarEmail: null });
  const servidor = await new Promise((ok) => { const s = app.listen(0, "127.0.0.1", () => ok(s)); });
  t.after(() => new Promise((fim) => { servidor.closeAllConnections(); servidor.close(() => { banco.fechar(); rmSync(pasta, { recursive: true, force: true }); fim(); }); }));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  const entrar = async (usuario, senha) => (await fetch(base + "/login", { method: "POST", redirect: "manual", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ usuario, senha }) })).headers.get("set-cookie").split(";")[0];
  const pedir = async (cookie, rota, metodo = "GET", json) => {
    const r = await fetch(base + rota, { method: metodo, redirect: "manual", headers: { cookie, ...(json ? { "Content-Type": "application/json" } : {}) }, body: json ? JSON.stringify(json) : undefined });
    return { status: r.status, corpo: await r.json().catch(() => null) };
  };
  const admin = await entrar("chefe", "senha-do-admin-1");
  await pedir(admin, "/api/usuarios", "POST", { nome: "Corretor de Teste", login: "corretor1", email: "c@exemplo.com", senha: "senha-do-corretor" });
  const corretor = await entrar("corretor1", "senha-do-corretor");
  const idDe = async (cookie) => (await pedir(cookie, "/api/eu")).corpo.id;
  const idCorretor = await idDe(corretor);
  const antiga = new Date(Date.now() - 100 * DIA).toISOString();
  const { cotacao: c } = banco.salvarCotacao({ ...cotacao("34999990001", "Mariana Alves"), usuarioId: idCorretor });
  banco.db.prepare("UPDATE cotacoes SET criado_em = ? WHERE id = ?").run(antiga, c.id);

  const meu = await pedir(corretor, "/api/resgate");
  assert.equal(meu.status, 200);
  assert.equal(meu.corpo.configurado, true);
  assert.equal(meu.corpo.ativo, true);
  assert.equal(meu.corpo.mensagem, "");
  assert.equal(meu.corpo.dias, 90);
  assert.deepEqual([meu.corpo.regras.diasMin, meu.corpo.regras.diasMax], [0, 730]);
  assert.deepEqual([meu.corpo.limite, meu.corpo.intervaloMin, meu.corpo.intervaloMax], [30, 2, 5]);
  assert.deepEqual([meu.corpo.regras.limiteMin, meu.corpo.regras.limiteMax, meu.corpo.regras.intervaloMin, meu.corpo.regras.intervaloMax], [1, 200, 1, 120]);
  assert.equal(meu.corpo.mensagemPadrao, MENSAGEM_RESGATE_PADRAO);
  assert.deepEqual(meu.corpo.itens.map((r) => [r.cliente, r.status]), [["Mariana Alves", "pendente"]]);
  assert.equal(meu.corpo.itens[0].usuarioId, undefined);
  // O administrador não vê o resgate dos outros, nem mexe nele.
  assert.deepEqual((await pedir(admin, "/api/resgate")).corpo.itens, []);
  const id = meu.corpo.itens[0].id;
  assert.equal((await pedir(admin, `/api/resgate/${id}`, "PATCH", { acao: "cancelar" })).status, 404);

  assert.equal((await pedir(corretor, `/api/resgate/${id}`, "PATCH", { acao: "reenviar" })).status, 400);
  for (const acao of ["constructor", "__proto__", "toString", null]) assert.equal((await pedir(corretor, `/api/resgate/${id}`, "PATCH", { acao })).status, 400);
  assert.equal((await pedir(corretor, `/api/resgate/${id}`, "PATCH", { acao: "cancelar" })).corpo.status, "cancelado");
  assert.equal((await pedir(corretor, `/api/resgate/${id}`, "PATCH", { acao: "reenviar" })).corpo.status, "pendente");
  // A conferir: o vendedor confirma que chegou ou devolve para a fila.
  assert.equal((await pedir(corretor, `/api/resgate/${id}`, "PATCH", { acao: "confirmar" })).status, 400);
  banco.marcarResgate(id, { status: "incerto", enviadoEm: AGORA });
  const confirmado = (await pedir(corretor, `/api/resgate/${id}`, "PATCH", { acao: "confirmar" })).corpo;
  assert.deepEqual([confirmado.status, confirmado.enviadoEm], ["enviado", AGORA]);
  banco.marcarResgate(id, { status: "incerto", enviadoEm: AGORA });
  assert.equal((await pedir(corretor, `/api/resgate/${id}`, "PATCH", { acao: "reenviar" })).corpo.status, "pendente");

  const cfg = await pedir(corretor, "/api/resgate/config", "PUT", { ativo: false, mensagem: "Oi {nome}!" });
  assert.deepEqual(cfg.corpo, { ativo: false, mensagem: "Oi {nome}!", dias: 90, limite: 30, intervaloMin: 2, intervaloMax: 5, baseDias: 30, avisarSair: false });
  for (const dias of [-1, 731, 2.5, "30"]) assert.equal((await pedir(corretor, "/api/resgate/config", "PUT", { dias })).status, 400);
  // Com 200 dias, a Mariana (100 dias sem cotar) sai da fila na hora; voltando a 90, ela volta.
  assert.equal((await pedir(corretor, "/api/resgate/config", "PUT", { dias: 200 })).corpo.dias, 200);
  assert.deepEqual(banco.listarResgates(idCorretor), []);
  await pedir(corretor, "/api/resgate/config", "PUT", { dias: 90 });
  assert.equal(banco.listarResgates(idCorretor).length, 1);
  assert.equal((await pedir(corretor, "/api/resgate/config", "PUT", { ativo: "sim" })).status, 400);
  assert.equal((await pedir(corretor, "/api/resgate/config", "PUT", { mensagem: "x".repeat(1001) })).status, 400);
  // Mensagens por dia e intervalo, em minutos: inteiros dentro da faixa, com o mínimo até o máximo.
  for (const baseDias of [-1, 366, 1.5, "30"]) assert.equal((await pedir(corretor, "/api/resgate/config", "PUT", { baseDias })).status, 400);
  for (const limite of [0, 201, 1.5, "30"]) assert.equal((await pedir(corretor, "/api/resgate/config", "PUT", { limite })).status, 400);
  for (const intervaloMin of [0, 121, 2.5]) assert.equal((await pedir(corretor, "/api/resgate/config", "PUT", { intervaloMin })).status, 400);
  assert.equal((await pedir(corretor, "/api/resgate/config", "PUT", { intervaloMin: 6 })).status, 400);
  assert.equal((await pedir(corretor, "/api/resgate/config", "PUT", { intervaloMin: 10, intervaloMax: 8 })).status, 400);
  const ritmo = (await pedir(corretor, "/api/resgate/config", "PUT", { limite: 50, intervaloMin: 4, intervaloMax: 10 })).corpo;
  assert.deepEqual([ritmo.limite, ritmo.intervaloMin, ritmo.intervaloMax, ritmo.dias], [50, 4, 10, 90]);
  assert.deepEqual((await pedir(corretor, "/api/resgate")).corpo.limite, 50);

  assert.deepEqual((await pedir(corretor, "/api/resgate/whatsapp")).corpo, { configurado: true, estado: "close", numero: "5534999990000" });
  assert.equal((await pedir(corretor, "/api/resgate/whatsapp/conectar", "POST")).corpo.qr, `data:image/png;base64,QR-${instanciaDe(idCorretor)}`);
  assert.equal((await pedir(corretor, "/api/resgate/whatsapp/desconectar", "POST")).status, 200);
  assert.equal(banco.versaoWhatsApp(idCorretor), 0);
  // A Evolution travou na conexão: o login passa para uma nova, e o QR Code seguinte é dela.
  evolution.desconectar = async () => ({ travada: true });
  assert.equal((await pedir(corretor, "/api/resgate/whatsapp/desconectar", "POST")).status, 200);
  assert.equal((await pedir(corretor, "/api/resgate/whatsapp/conectar", "POST")).corpo.qr, `data:image/png;base64,QR-${instanciaDe(idCorretor, 1)}`);
  // Na tela, a conferência também troca a conexão travada, e ela aparece como nunca conectada.
  evolution.estado = async () => ({ estado: "close", numero: "", travada: true });
  assert.deepEqual((await pedir(corretor, "/api/resgate/whatsapp")).corpo, { configurado: true, estado: "inexistente", numero: "" });
  assert.equal(banco.versaoWhatsApp(idCorretor), 2);
  assert.equal(instanciaDe(idCorretor, 2), `${instanciaDe(idCorretor)}-2`);
  assert.equal((await pedir("", "/api/resgate")).status === 200, false);
});

test("sem a Evolution configurada, a lista é montada mas o WhatsApp avisa que falta configurar", async (t) => {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-resgate-sem-"));
  const banco = new Banco(join(pasta, "c.db"), seed);
  const app = criarApp({ banco, pastaPublica: join(raiz, "public"), pastaUploads: join(pasta, "u"), pastaBackups: join(pasta, "b"), env: {}, enviarEmail: null });
  const servidor = await new Promise((ok) => { const s = app.listen(0, "127.0.0.1", () => ok(s)); });
  t.after(() => new Promise((fim) => { servidor.closeAllConnections(); servidor.close(() => { banco.fechar(); rmSync(pasta, { recursive: true, force: true }); fim(); }); }));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  const r = await (await fetch(base + "/api/resgate")).json();
  assert.equal(r.configurado, false);
  assert.deepEqual(await (await fetch(base + "/api/resgate/whatsapp")).json(), { configurado: false, estado: "inexistente", numero: "" });
  const conectar = await fetch(base + "/api/resgate/whatsapp/conectar", { method: "POST" });
  assert.equal(conectar.status, 400);
});

test("desconectar: com a ligação caída (Connection Closed), reinicia a conexão; o estado real decide", async () => {
  // respostas: rota -> lista de [status, corpo], uma por chamada (a última se repete).
  const montar = (respostas) => {
    const pedidos = [], vezes = {};
    const buscar = async (url, opcoes) => {
      const rota = `${opcoes.method} ${url.replace("http://evo:8080", "")}`;
      pedidos.push(rota);
      const lista = respostas[rota] ?? [[500, {}]];
      const i = Math.min(vezes[rota] = (vezes[rota] ?? -1) + 1, lista.length - 1);
      const [status, corpo] = lista[i];
      return new Response(JSON.stringify(corpo), { status });
    };
    return { pedidos, evo: criarEvolution({ EVOLUTION_URL: "http://evo:8080", EVOLUTION_API_KEY: "chave-de-teste" }, buscar, async () => {}) };
  };
  const caiu = [500, { response: { message: ["Error: Connection Closed"] } }];
  const estado = (s) => [200, { instance: { instanceName: "cotador-u1", state: s } }];
  // Logout normal: só ele.
  let { pedidos, evo } = montar({ "DELETE /instance/logout/cotador-u1": [[200, { status: "SUCCESS" }]] });
  await evo.desconectar("cotador-u1");
  assert.deepEqual(pedidos, ["DELETE /instance/logout/cotador-u1"]);
  // Ligação caída e aparelho desligado do número: depois do reinício, o estado vira "close" e pronto.
  ({ pedidos, evo } = montar({
    "DELETE /instance/logout/cotador-u1": [caiu],
    "POST /instance/restart/cotador-u1": [[200, {}]],
    "GET /instance/connectionState/cotador-u1": [estado("connecting"), estado("close")],
  }));
  await evo.desconectar("cotador-u1");
  assert.deepEqual(pedidos, ["DELETE /instance/logout/cotador-u1", "POST /instance/restart/cotador-u1", "GET /instance/connectionState/cotador-u1", "GET /instance/connectionState/cotador-u1"]);
  // O reinício reconecta: o logout seguinte funciona.
  ({ pedidos, evo } = montar({
    "DELETE /instance/logout/cotador-u1": [caiu, [200, { status: "SUCCESS" }]],
    "POST /instance/restart/cotador-u1": [[200, {}]],
    "GET /instance/connectionState/cotador-u1": [estado("connecting"), estado("open")],
  }));
  await evo.desconectar("cotador-u1");
  assert.equal(pedidos.at(-1), "DELETE /instance/logout/cotador-u1");
  // Continua dizendo "open" e tudo falha com "Connection Closed": a Evolution travou nesta conexão.
  ({ evo } = montar({
    "DELETE /instance/logout/cotador-u1": [caiu],
    "DELETE /instance/delete/cotador-u1": [[400, { response: { message: ["Error: Connection Closed"] } }]],
    "GET /instance/connectionState/cotador-u1": [estado("open")],
  }));
  assert.deepEqual(await evo.desconectar("cotador-u1"), { travada: true });
  // Outro erro qualquer: aparece com o motivo da Evolution.
  ({ evo } = montar({
    "DELETE /instance/logout/cotador-u1": [[500, { response: { message: ["Error: algo deu errado"] } }]],
    "GET /instance/connectionState/cotador-u1": [estado("open")],
  }));
  await assert.rejects(evo.desconectar("cotador-u1"), { message: "O serviço de WhatsApp recusou o pedido (erro 500: Error: algo deu errado)." });
});

test("na tela, a ligação é conferida: número desligado pelo celular aparece desconectado; envio com a ligação caída reinicia", async () => {
  const montar = (respostas) => {
    const pedidos = [], vezes = {};
    const buscar = async (url, opcoes) => {
      const rota = `${opcoes.method} ${url.replace("http://evo:8080", "")}`;
      pedidos.push(rota);
      const lista = respostas[rota] ?? [[500, {}]];
      const i = Math.min(vezes[rota] = (vezes[rota] ?? -1) + 1, lista.length - 1);
      return new Response(JSON.stringify(lista[i][1]), { status: lista[i][0] });
    };
    return { pedidos, evo: criarEvolution({ EVOLUTION_URL: "http://evo:8080", EVOLUTION_API_KEY: "chave-de-teste" }, buscar, async () => {}) };
  };
  const caiu = [500, { response: { message: ["Error: Connection Closed"] } }];
  const estado = (s) => [200, { instance: { instanceName: "cotador-u1", state: s } }];
  const dono = [200, [{ ownerJid: "5534999990000@s.whatsapp.net" }]];
  // A Evolution diz "open", mas a ligação caiu e o aparelho saiu: depois do reinício, desconectado.
  let { pedidos, evo } = montar({
    "GET /instance/connectionState/cotador-u1": [estado("open"), estado("connecting"), estado("close")],
    "POST /chat/whatsappNumbers/cotador-u1": [caiu],
    "POST /instance/restart/cotador-u1": [[200, {}]],
  });
  assert.deepEqual(await evo.estado("cotador-u1", { conferir: true }), { estado: "close", numero: "" });
  assert.ok(pedidos.includes("POST /instance/restart/cotador-u1"));
  // Nem o reinício destrava: segue "open" com a ligação caída.
  ({ evo } = montar({
    "GET /instance/connectionState/cotador-u1": [estado("open")],
    "POST /chat/whatsappNumbers/cotador-u1": [caiu],
    "POST /instance/restart/cotador-u1": [[200, {}]],
  }));
  assert.deepEqual(await evo.estado("cotador-u1", { conferir: true }), { estado: "close", numero: "", travada: true });
  // Ligação viva: continua conectado, sem reinício.
  ({ pedidos, evo } = montar({
    "GET /instance/connectionState/cotador-u1": [estado("open")],
    "POST /chat/whatsappNumbers/cotador-u1": [[200, [{ exists: false, number: "5500000000000" }]]],
    "GET /instance/fetchInstances?instanceName=cotador-u1": [dono],
  }));
  assert.deepEqual(await evo.estado("cotador-u1", { conferir: true }), { estado: "open", numero: "5534999990000" });
  assert.ok(!pedidos.includes("POST /instance/restart/cotador-u1"));
  // Sem conferir (a rodada de cada minuto), não pergunta ao WhatsApp.
  ({ pedidos, evo } = montar({ "GET /instance/connectionState/cotador-u1": [estado("open")], "GET /instance/fetchInstances?instanceName=cotador-u1": [dono] }));
  await evo.estado("cotador-u1");
  assert.ok(!pedidos.some((p) => p.includes("whatsappNumbers")));
  // Envio com a ligação caída: reinicia e avisa.
  ({ pedidos, evo } = montar({
    "POST /message/sendText/cotador-u1": [caiu],
    "POST /instance/restart/cotador-u1": [[200, {}]],
    "GET /instance/connectionState/cotador-u1": [estado("close")],
  }));
  const r = await evo.enviarTexto("cotador-u1", "5534999990001", "Oi");
  assert.deepEqual(r, { ok: false, semWhatsApp: false, erro: "A ligação com o WhatsApp caiu. Confira a conexão na tela Resgate." });
  assert.ok(pedidos.includes("POST /instance/restart/cotador-u1"));
});

test("envio sem confirmação não é repetido; falha certa volta para a fila", async (t) => {
  const enviar = async (buscar) => criarEvolution({ EVOLUTION_URL: "http://evo", EVOLUTION_API_KEY: "k" }, buscar, async () => {}).enviarTexto("i", "5534999990001", "Oi");
  const responde = (status, corpo) => async () => new Response(JSON.stringify(corpo), { status });
  const quebra = (erro) => async () => { throw erro; };
  // Pode ter chegado: tempo esgotado, ligação cortada no meio, erro interno do serviço ou o tempo do próprio WhatsApp.
  for (const buscar of [quebra(new DOMException("t", "TimeoutError")), quebra(new TypeError("fetch failed", { cause: { code: "ECONNRESET" } })), responde(500, {}), responde(504, {}), responde(400, { message: "Timed Out" })]) {
    const r = await enviar(buscar);
    assert.deepEqual([r.ok, r.incerto], [false, true]);
  }
  // O WhatsApp não respondeu às consultas que a Evolution faz antes de mandar (os dois formatos dela): não saiu.
  for (const [status, message] of [[400, ["Error: Timed Out"]], [500, "Timed Out"]]) {
    const r = await enviar(responde(status, { status, response: { message } }));
    assert.deepEqual([r.ok, r.incerto, r.semWhatsApp], [false, undefined, false]);
  }
  // Com certeza não saiu.
  for (const buscar of [quebra(new TypeError("fetch failed", { cause: { code: "ECONNREFUSED" } })), responde(401, {}), responde(503, {}), responde(400, { message: [{ exists: false }] })]) {
    assert.ok(!(await enviar(buscar)).incerto);
  }

  const banco = abrirBanco(t);
  const ana = banco.criarUsuario({ login: "ana", senhaHash: "x" });
  cotou(banco, ana.id, "34999990001", "Maria", 200);
  let agora = SEGUNDA_14H, saiu = 0, noEnvio = "";
  const evolution = { ...evolutionFalsa(), enviarTexto: async () => { saiu++; noEnvio = banco.listarResgates(ana.id)[0].status; return { ok: false, incerto: true, erro: "x" }; } };
  const resgate = criarResgate({ banco, evolution, relogio: () => agora, sorteio: () => 0 });
  for (let i = 0; i < 5; i++) { await resgate.rodada(); agora = new Date(agora.getTime() + 10 * 60_000); }
  const [r] = banco.listarResgates(ana.id);
  assert.deepEqual([saiu, noEnvio, r.status, r.tentativas], [1, "incerto", "incerto", 0]);
  assert.ok(r.mensagem && r.enviadoEm);
  // Conta no limite do dia e continua na lista mesmo sem a cotação.
  assert.equal(banco.contarResgatesEnviados(ana.id, SEGUNDA_14H.toISOString()), 1);
  banco.db.exec("DELETE FROM cotacoes");
  resgate.coletar();
  assert.equal(banco.listarResgates(ana.id).length, 1);
});

test("a Evolution diz se a mensagem sem confirmação saiu", async () => {
  const enviadoEm = SEGUNDA_14H.toISOString(), pedidos = [];
  const perguntar = (naHora, antes = [{}]) => criarEvolution({ EVOLUTION_URL: "http://evo", EVOLUTION_API_KEY: "k" }, async (url, o) => {
    const corpo = JSON.parse(o.body);
    pedidos.push([url, corpo]);
    return new Response(JSON.stringify({ messages: { records: corpo.offset === 1 ? antes : naHora } }), { status: 200 });
  }).mensagemSaiu("cotador-u1", "5534999990001", "Oi, Maria!", enviadoEm);
  const msg = (remoteJid, conversation = "Oi, Maria!", extra = {}) => ({ key: { fromMe: true, remoteJid, ...extra }, message: { conversation } });
  assert.equal(await perguntar([msg("5534999990001@s.whatsapp.net")]), true);
  assert.deepEqual(pedidos[0], ["http://evo/chat/findMessages/cotador-u1", { where: { key: { fromMe: true }, messageTimestamp: { gte: "2026-11-16T16:59:00.000Z", lte: "2026-11-16T17:10:00.000Z" } }, offset: 200, page: 1 }]);
  // Sem o nono dígito, e com o número no campo alternativo.
  assert.equal(await perguntar([msg("553499990001@s.whatsapp.net")]), true);
  assert.equal(await perguntar([msg("123@lid", "Oi, Maria!", { remoteJidAlt: "5534999990001@s.whatsapp.net" })]), true);
  // Outro cliente, outro texto ou nada: não saiu.
  for (const naHora of [[msg("5534999990002@s.whatsapp.net")], [msg("5534999990001@s.whatsapp.net", "Outra conversa")], []]) assert.equal(await perguntar(naHora), false);
  // Não dá para saber: conversa sem o número, ou a Evolution não vinha guardando as mensagens.
  assert.equal(await perguntar([msg("123@lid")]), null);
  assert.equal(await perguntar([], []), null);
});
