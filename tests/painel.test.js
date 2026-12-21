// Início, Relatórios e Kanban: as contas (puras), a data da última mudança de situação e o retorno das mensagens
// automáticas, sempre só com os dados do próprio login.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Banco } from "../server/db.js";
import { criarApp } from "../server/app.js";
import { permissoesDoUsuario } from "../server/permissoes.js";
import { S, VIEWS, abreView } from "../public/js/estado.js";
import {
  aceitesEsperando, comissaoDoMes, comissoesPorMes, cotacoesDoMesAnterior, diasEntre, etapasDoKanban, numerosDoMes, operadorasDoMes, paraContatar, proximasAtivacoes, resumoDosLeads, retornoDoMes, somarMes,
} from "../public/js/painel-dados.js";

const raiz = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const agora = new Date(2026, 11, 17, 10, 0);
const em = (dia, mes = 12, hora = 12) => new Date(2026, mes - 1, dia, hora).toISOString();
const cot = (id, fone, criadoEm, status, extra = {}) => ({ id, fone, cliente: `Cliente ${id}`, criadoEm, status, vidas: [1, 0, 2], planos: [{ nome: "AMIL PRATA", enf: 500, apto: 700 }], ...extra });
const agrupar = (lista) => [...Map.groupBy(lista, (h) => h.fone)].map(([chave, l]) => ({ chave, lista: l }));
const aceite = (token, fone, aceitoEm, extra = {}) => ({ token, fone, cliente: `Cliente ${token}`, plano: "PLAMEDH", valor: 640, aceitoEm, docsEnviadosEm: null, docsConcluidoEm: null, propostaEnviadaEm: null, arquivos: [], emContratos: false, ...extra });
const contrato = (id, fone, ativacao, criadoEm, extra = {}) => ({ id, fone, nome: `Cliente ${id}`, plano: "UNIMED PLENO", valor: 1000, ativacao, criadoEm, contatoEm: null, ...extra });

test("datas: os dias contam pelo calendário e o mês vira o ano", () => {
  assert.equal(diasEntre(em(16, 12, 23), agora), 1);
  assert.equal(diasEntre("2026-12-17", agora), 0);
  assert.equal(diasEntre("2026-11-30", agora), 17);
  assert.equal(somarMes("2026-01", -1), "2025-12");
});

test("Início: contato do plano ativado e aceites esperando", () => {
  const contratos = [contrato("a", "1", "2026-12-17", em(1)), contrato("b", "2", "2026-12-10", em(1)), contrato("c", "3", "2026-12-10", em(1), { contatoEm: em(11) }), contrato("d", "4", "2026-12-20", em(1))];
  assert.deepEqual(paraContatar(contratos, agora).map((c) => c.id), ["b", "a"]);
  assert.deepEqual(proximasAtivacoes(contratos, agora).map((c) => c.id), ["d"]);
  const aceites = [aceite("novo", "5", em(16)), aceite("pronto", "6", em(10), { docsConcluidoEm: em(17, 12, 8) }), aceite("pedido", "7", em(10), { docsEnviadosEm: em(11) }), aceite("feito", "8", em(9), { docsConcluidoEm: em(10), propostaEnviadaEm: em(11) })];
  assert.deepEqual(aceitesEsperando(aceites).map((x) => `${x.a.token}:${x.passo}`), ["pronto:recebidos", "novo:pedir"]);
});

test("Relatórios: números do mês, mês anterior até o mesmo dia, comissões e operadoras", () => {
  const cotacoes = [cot("1", "1", em(3), "Vendida"), cot("2", "2", em(4), "Enviada"), cot("3", "2", em(2), "Negativa"), cot("4", "3", em(10, 11), "Enviada"), cot("5", "4", em(25, 11), "Enviada")];
  const contratos = [contrato("a", "1", "2027-01-05", em(5)), contrato("b", "9", "2026-12-01", em(20, 11), { plano: "AMIL OURO" })];
  const n = numerosDoMes({ cotacoes, grupos: agrupar(cotacoes), contratos }, "2026-12");
  // Três cotações de dois clientes; a venda conta pelo cadastro do contrato, e não pela ativação.
  assert.deepEqual([n.cotacoes, n.clientes, n.vendas, n.mensalidades], [3, 2, 1, 1000]);
  assert.deepEqual(n.situacoes.map((s) => s.qtd), [1, 0, 1, 0]);
  assert.deepEqual(cotacoesDoMesAnterior(cotacoes, "2026-12", agora), { mes: "2026-11", dia: 17, qtd: 1 });
  assert.deepEqual(cotacoesDoMesAnterior(cotacoes, "2026-11", agora), { mes: "2026-10", dia: null, qtd: 0 });
  const comissoes = [{ regra: {}, itens: [{ data: "2026-12-05", valor: 100.1, pago: true }, { data: "2026-12-20", valor: 200.2 }, { data: "2027-01-05", valor: 50 }] }, { regra: null, itens: [] }];
  assert.deepEqual(comissaoDoMes(comissoes, "2026-12"), { aReceber: 200.2, recebida: 100.1, semRegra: 1 });
  assert.deepEqual(comissoesPorMes(comissoes, "2027-01").map((m) => m.mes), ["2026-08", "2026-09", "2026-10", "2026-11", "2026-12", "2027-01"]);
  assert.deepEqual(operadorasDoMes(contratos, "2026-12"), [{ nome: "UNIMED", qtd: 1 }]);
  const muitas = ["A", "B", "C", "D", "E", "F"].map((p, i) => contrato(p, p, "2026-12-01", em(2), { plano: `${p} PLANO` }));
  assert.deepEqual(operadorasDoMes(muitas, "2026-12").at(-1), { nome: "Outras", qtd: 2 });
  // Retorno das mensagens do mês: quem vendeu ou recusou também cotou; a porcentagem é sobre as enviadas.
  const envios = [["vendido", 2], ["negativa", 3], ["sem_retorno", 4], ["atendimento", 5], ["cotou", 28]].map(([resultado, d], i) => ({ resultado, enviadoEm: em(d, i === 4 ? 11 : 12) }));
  assert.deepEqual(retornoDoMes(envios, "2026-12"), { enviadas: 4, cotaram: 2, venderam: 1, pctCotaram: 50, pctVenderam: 25 });
  assert.deepEqual(retornoDoMes([], "2026-12"), { enviadas: 0, cotaram: 0, venderam: 0, pctCotaram: 0, pctVenderam: 0 });
});

test("Início: leads do site esperando atendimento, o mais novo primeiro, e o resultado do mês", () => {
  const agora = new Date(2026, 11, 21, 10);
  const lead = (id, situacao, dia, mes = 12) => ({ id, situacao, criadoEm: new Date(2026, mes - 1, dia, 9).toISOString() });
  const r = resumoDosLeads([lead("a", "novo", 5), lead("b", "novo", 20), lead("c", "cotado", 10), lead("d", "vendido", 11), lead("e", "novo", 28, 11), lead("f", "atendimento", 2)], agora);
  assert.deepEqual(r.novos.map((p) => p.id), ["b", "a", "e"]);
  assert.deepEqual({ ...r, novos: undefined }, { novos: undefined, recebidos: 5, cotados: 2, vendidos: 1, pctCotados: 40, pctVendidos: 20 });
  assert.deepEqual(resumoDosLeads([], agora), { novos: [], recebidos: 0, cotados: 0, vendidos: 0, pctCotados: 0, pctVendidos: 0 });
});

test("Kanban: cada cliente uma vez, na etapa mais adiantada, com o mais parado primeiro", () => {
  const cotacoes = [
    cot("e1", "1", em(16), "Enviada"), cot("e2", "2", em(9), "Enviada"), cot("neg", "3", em(9), "Em Negociação"), cot("fora", "4", em(9), "Negativa"),
    cot("ace", "5", em(9), "Enviada"), cot("ven", "6", em(9), "Vendida", { emContratos: true }), cot("sem", "7", em(9), "Vendida", { emContratos: false }), cot("velha", "8", em(1, 10), "Enviada"),
    cot("desistiu", "12", em(9), "Negativa"), cot("voltou", "9", em(15), "Enviada", { emContratos: true }),
  ];
  const aceites = [aceite("ace", "5", em(16)), aceite("doc", "11", em(8), { docsConcluidoEm: em(9) }), aceite("jaVendido", "6", em(8)), aceite("desistiu", "12", em(8))];
  const contratos = [contrato("ven", "6", "2026-12-30", em(10)), contrato("falar", "10", "2026-09-01", em(1, 8)), contrato("antigo", "9", "2026-08-01", em(1, 8), { contatoEm: em(2, 8) })];
  const ids = (dias) => Object.fromEntries(Object.entries(etapasDoKanban({ grupos: agrupar(cotacoes), aceites, contratos }, agora, dias)).map(([k, l]) => [k, l.map((c) => c.cotacaoId ?? c.id)]));
  // "voltou" comprou em agosto e cotou de novo agora: vale a cotação nova.
  assert.deepEqual(ids(30), { enviada: ["e2", "voltou", "e1"], negociacao: ["neg"], aceitou: ["ace"], documentos: ["doc"], vendida: ["falar", "sem", "ven"] });
  assert.deepEqual(ids(0).enviada, ["velha", "e2", "voltou", "e1"]);
  const k = etapasDoKanban({ grupos: agrupar(cotacoes), aceites, contratos }, agora);
  const cartao = (id) => Object.values(k).flat().find((c) => (c.cotacaoId ?? c.id) === id);
  assert.deepEqual([cartao("e2").texto, cartao("e2").alerta, cartao("e2").plano, cartao("e2").valor], ["Sem retorno há 8 dias", true, "AMIL PRATA, 3 pessoas", { valor: 500, aPartir: true }]);
  assert.deepEqual([cartao("e1").texto, cartao("e1").alerta], ["Enviada ontem", false]);
  assert.equal(cartao("sem").texto, "Falta cadastrar o contrato");
  assert.equal(cartao("falar").texto, "Falar hoje: ativou 01/09");
  assert.equal(cartao("ven").texto, "Ativa em 30/12");
});

test("permissões: Início para todos, já com os resultados do mês, e Kanban igual ao Histórico", () => {
  const p = permissoesDoUsuario("usuario", "");
  assert.deepEqual([p.inicio, p.kanban], ["ver", "editar"]);
  assert.equal(permissoesDoUsuario("usuario", JSON.stringify({ historico: "nenhum" })).kanban, "nenhum");
  // A liberação antiga, só dos Relatórios, é ignorada: quem tem o Início vê tudo.
  assert.ok(!("relatorios" in permissoesDoUsuario("usuario", JSON.stringify({ relatorios: "ver" }))));
  // O administrador também abre no Início.
  S.eu = { perfil: "admin", permissoes: permissoesDoUsuario("admin", "") };
  assert.equal(VIEWS.find(abreView), "inicio");
  S.eu = { perfil: "usuario", permissoes: p };
  assert.deepEqual([abreView("inicio"), abreView("kanban")], [true, true]);
  // Os Relatórios ficam dentro do Início: não são mais uma tela.
  assert.ok(!VIEWS.includes("relatorios"));
  S.eu = null;
});

test("servidor: guarda quando a situação mudou e conta o retorno das mensagens só do próprio login", async (t) => {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-painel-"));
  const banco = new Banco(join(pasta, "c.db"), join(raiz, "dados", "planos.json"));
  const app = criarApp({ banco, pastaPublica: join(raiz, "public"), pastaUploads: join(pasta, "u"), pastaBackups: join(pasta, "b"), env: { LOGIN_USUARIO: "chefe", LOGIN_SENHA: "senha-do-admin-1" }, exigirLogin: true });
  const servidor = await new Promise((ok) => { const s = app.listen(0, "127.0.0.1", () => ok(s)); });
  t.after(() => new Promise((fim) => { servidor.closeAllConnections(); servidor.close(() => { banco.fechar(); rmSync(pasta, { recursive: true, force: true }); fim(); }); }));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  const entrar = async (usuario, senha) => (await fetch(base + "/login", { method: "POST", redirect: "manual", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ usuario, senha }) })).headers.get("set-cookie")?.split(";")[0];
  const pedir = async (cookie, rota, metodo = "GET", json) => { const r = await fetch(base + rota, { method: metodo, headers: { cookie, ...(json ? { "Content-Type": "application/json" } : {}) }, body: json ? JSON.stringify(json) : undefined }); return { status: r.status, dados: await r.json().catch(() => null) }; };
  const admin = await entrar("chefe", "senha-do-admin-1");
  const { dados: novo } = await pedir(admin, "/api/usuarios", "POST", { nome: "Corretor de Teste", login: "corretor", email: "corretor@exemplo.com", senha: "senha-do-corretor", permissoes: {} });
  const corretor = await entrar("corretor", "senha-do-corretor");

  const { cotacao: c } = banco.salvarCotacao({ usuarioId: novo.id, fone: "34991110001", cliente: "Maria", tipo: "PF", idades: "30", vidas: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0], over: {}, planos: [{ id: "x", nome: "AMIL PRATA", enf: 500 }], mensagem: "Oi" });
  assert.equal(c.statusEm, null);
  await pedir(corretor, `/api/cotacoes/${c.id}`, "PATCH", { status: "Em Negociação" });
  const { dados: lista } = await pedir(corretor, "/api/cotacoes?resumo=1");
  assert.ok(lista[0].statusEm >= c.criadoEm);
  // Escolher a mesma situação não conta como novidade.
  await pedir(corretor, `/api/cotacoes/${c.id}`, "PATCH", { status: "Em Negociação" });
  assert.equal(banco.obterCotacao(c.id).statusEm, lista[0].statusEm);

  // A mensagem do Resgate saiu hoje, antes da cotação; a Base de Clientes este login não vê.
  const antes = new Date(Date.parse(c.criadoEm) - 1000).toISOString();
  banco.db.prepare("INSERT INTO resgates (id, usuario_id, fone, cliente, plano, cotacao_em, status, criado_em, enviado_em) VALUES ('r1', ?, '34991110001', 'Maria', 'X', ?, 'enviado', ?, ?)").run(novo.id, antes, antes, antes);
  const r = (await pedir(corretor, "/api/mensagens-automaticas")).dados;
  assert.equal(r.clientes, null);
  assert.deepEqual(r.resgate.envios, [{ enviadoEm: antes, resultado: "cotou" }]);
  assert.ok(r.resgate.limite > 0);
  // O administrador não recebe nada do outro login.
  const doAdmin = (await pedir(admin, "/api/mensagens-automaticas")).dados;
  assert.deepEqual([doAdmin.resgate.envios, doAdmin.clientes.envios], [[], []]);
});
