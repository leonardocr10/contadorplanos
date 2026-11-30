// Assistente (IA): a API do Claude é simulada; o resto (rotas, login, permissões, banco) é o de verdade.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Banco } from "../server/db.js";
import { criarApp } from "../server/app.js";
import { FERRAMENTAS, MODELO_ASSISTENTE } from "../server/assistente.js";
import { markdown } from "../public/js/assistente-texto.js";

const raiz = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const seed = join(raiz, "dados", "planos.json");
const SENHA_ADMIN = "senha-do-admin-1";

// A IA de mentira devolve as respostas da fila, na ordem, e guarda o que recebeu.
function iaFalsa(respostas) {
  const pedidos = [];
  const fila = [...respostas];
  return {
    pedidos,
    cliente: { beta: { messages: { create: async (params) => {
      pedidos.push(structuredClone(params));
      const proxima = fila.shift();
      if (!proxima) return { content: [{ type: "text", text: "Fim." }], stop_reason: "end_turn" };
      return typeof proxima === "function" ? proxima(params) : proxima;
    } } } },
  };
}
const usarFerramenta = (name, input, id = `t${Math.random().toString(36).slice(2)}`) => ({ content: [{ type: "tool_use", id, name, input }], stop_reason: "tool_use" });
const responder = (text) => ({ content: [{ type: "text", text }], stop_reason: "end_turn" });
// O resultado da ferramenta que a IA recebeu no último pedido.
const resultado = (pedido) => JSON.parse(pedido.messages.at(-1).content.find((b) => b.type === "tool_result").content);

async function subir(t, respostas = [], { semIa = false } = {}) {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-ia-"));
  const banco = new Banco(join(pasta, "c.db"), seed);
  const ia = iaFalsa(respostas);
  const env = { LOGIN_USUARIO: "chefe", LOGIN_SENHA: SENHA_ADMIN };
  const app = criarApp({
    banco, pastaPublica: join(raiz, "public"), pastaUploads: join(pasta, "u"), pastaBackups: join(pasta, "b"), env, exigirLogin: true,
    sistema: { versao: async () => ({}), atualizar: async () => ({}) }, ...(semIa ? {} : { clienteClaude: ia.cliente }), hoje: () => "2026-11-30",
  });
  const servidor = await new Promise((ok) => { const s = app.listen(0, "127.0.0.1", () => ok(s)); });
  t.after(() => new Promise((fim) => { servidor.closeAllConnections(); servidor.close(() => { banco.fechar(); rmSync(pasta, { recursive: true, force: true }); fim(); }); }));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  const entrar = async (usuario, senha) => {
    const r = await fetch(base + "/login", { method: "POST", redirect: "manual", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ usuario, senha }) });
    return r.headers.get("set-cookie")?.split(";")[0];
  };
  const pedir = async (cookie, rota, metodo = "GET", json) => {
    const r = await fetch(base + rota, { method: metodo, redirect: "manual", headers: { cookie, ...(json ? { "Content-Type": "application/json" } : {}) }, body: json ? JSON.stringify(json) : undefined });
    return { status: r.status, dados: r.status === 204 ? null : await r.json().catch(() => null) };
  };
  const admin = await entrar("chefe", SENHA_ADMIN);
  const criarUsuario = async (login, permissoes) => {
    await pedir(admin, "/api/usuarios", "POST", { login, email: `${login}@exemplo.com`, senha: "senha-do-corretor", permissoes });
    return entrar(login, "senha-do-corretor");
  };
  const perguntar = (cookie, texto, conversaId) => pedir(cookie, "/api/assistente/mensagens", "POST", { texto, conversaId });
  return { banco, ia, pedir, admin, criarUsuario, perguntar };
}

const cotacao = (extra = {}) => ({ fone: "34999990000", cliente: "Maria", tipo: "PF", idades: "", vidas: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0], over: {}, planos: [{ id: "plam-saude-pf", nome: "PLAM SAÚDE", enf: 1, apto: 2 }], mensagem: "Olá", ...extra });
const contrato = (extra = {}) => ({ nome: "João", fone: "34988887777", email: "joao@exemplo.com", plano: "PLAM SAÚDE", valor: 350, ativacao: "2026-11-10", ...extra });

test("sem a chave da API, o assistente avisa como configurar", async (t) => {
  const { pedir, admin, perguntar } = await subir(t, [], { semIa: true });
  assert.deepEqual((await pedir(admin, "/api/assistente/status")).dados, { disponivel: false, podeAgir: true });
  const r = await perguntar(admin, "Oi");
  assert.equal(r.status, 503);
  assert.match(r.dados.erro, /ANTHROPIC_API_KEY/);
});

test("a pergunta vai à IA com o manual, o usuário e as ferramentas; a consulta usa os dados reais de cada login", async (t) => {
  const { ia, pedir, admin, criarUsuario, perguntar } = await subir(t, [usarFerramenta("buscar_cotacoes", {}), responder("Você tem **1** cotação.")]);
  const ana = await criarUsuario("ana");
  await pedir(admin, "/api/cotacoes", "POST", cotacao({ cliente: "Cliente do admin", fone: "34911112222" }));
  await pedir(ana, "/api/cotacoes", "POST", cotacao({ cliente: "Cliente da Ana" }));
  const r = await perguntar(ana, "Quais são as minhas cotações?");
  assert.equal(r.status, 200);
  const [primeiro, segundo] = ia.pedidos;
  assert.equal(primeiro.model, MODELO_ASSISTENTE);
  assert.equal(primeiro.fallbacks, "default");
  assert.deepEqual(primeiro.output_config, { effort: "medium" });
  assert.equal(primeiro.tools.length, FERRAMENTAS.length);
  assert.ok(primeiro.system[0].text.includes("<manual>") && primeiro.system[0].text.includes("Nova Cotação"));
  assert.deepEqual(primeiro.system[0].cache_control, { type: "ephemeral" });
  assert.match(primeiro.system[1].text, /Usuário: ana \(usuário\)\. Hoje é 30\/11\/2026\./);
  // A Ana vê só a cotação dela: a do administrador não chega à IA.
  const cotacoes = resultado(segundo);
  assert.equal(cotacoes.total, 1);
  assert.equal(cotacoes.itens[0].cliente, "Cliente da Ana");
  // O raciocínio e as chamadas voltam inteiros: a conversa é só acrescentada.
  assert.equal(primeiro.messages.length, 1);
  assert.equal(segundo.messages[1].role, "assistant");
  assert.deepEqual(segundo.messages[1].content.map((b) => [b.type, b.name]), [["tool_use", "buscar_cotacoes"]]);
  assert.deepEqual(r.dados.itens.map((i) => i.tipo), ["usuario", "consulta", "assistente"]);
  assert.equal(r.dados.itens[1].texto, "Histórico de cotações");
  // A conversa fica guardada para o próprio login, e só para ele.
  const conversas = (await pedir(ana, "/api/assistente/conversas")).dados;
  assert.equal(conversas.length, 1);
  assert.equal(conversas[0].titulo, "Quais são as minhas cotações?");
  assert.equal((await pedir(admin, `/api/assistente/conversas/${r.dados.conversaId}`)).status, 404);
  assert.equal((await pedir(ana, `/api/assistente/conversas/${r.dados.conversaId}`)).dados.itens.length, 3);
});

test("as ferramentas respeitam as permissões de cada tela, e sem acesso ao assistente as rotas fecham", async (t) => {
  const { ia, pedir, criarUsuario, perguntar } = await subir(t, [
    usarFerramenta("buscar_contratos", {}), responder("Sem acesso."),
    usarFerramenta("buscar_planos", {}), responder("Sem acesso."),
  ]);
  const semContratos = await criarUsuario("bia", { contratos: "nenhum" });
  await perguntar(semContratos, "Meus contratos?");
  assert.equal(resultado(ia.pedidos[1]).erro, "sem_permissao");
  assert.equal(ia.pedidos[1].messages.at(-1).content[0].is_error, true);
  // Sem nenhuma tela com planos, a lista de planos também fica fechada (como /api/planos).
  const semPlanos = await criarUsuario("caio", { cotacao: "nenhum", planos: "nenhum", documentos: "nenhum", contratos: "nenhum", financeiro: "nenhum" });
  await perguntar(semPlanos, "Planos?");
  assert.equal(resultado(ia.pedidos[3]).erro, "sem_permissao");
  const semAssistente = await criarUsuario("davi", { assistente: "nenhum" });
  for (const [rota, metodo] of [["/api/assistente/status", "GET"], ["/api/assistente/conversas", "GET"], ["/api/assistente/mensagens", "POST"], ["/api/assistente/registro", "GET"]]) {
    assert.equal((await pedir(semAssistente, rota, metodo, metodo === "POST" ? { texto: "oi" } : undefined)).status, 403, rota);
  }
});

test("ação proposta só acontece quando o usuário confirma, pela rota de sempre; depois a IA fica sabendo", async (t) => {
  const { banco, ia, pedir, admin, criarUsuario, perguntar } = await subir(t);
  const ana = await criarUsuario("ana");
  const c = (await pedir(ana, "/api/cotacoes", "POST", cotacao())).dados;
  ia.pedidos.length = 0;
  const fila = [usarFerramenta("propor_mudar_situacao_cotacao", { cotacao_id: c.id, situacao: "Em Negociação" }, "p1"), responder("Confirme no botão.")];
  ia.cliente.beta.messages.create = async (params) => { ia.pedidos.push(structuredClone(params)); return fila.shift() ?? responder("Ok."); };
  const r = await perguntar(ana, "Coloca a cotação da Maria em negociação");
  const acao = r.dados.itens.find((i) => i.tipo === "acao").acao;
  assert.equal(acao.situacao, "pendente");
  assert.match(acao.resumo, /de Enviada para Em Negociação/);
  // Nada mudou ainda.
  assert.equal(banco.obterCotacao(c.id).status, "Enviada");
  assert.equal(resultado(ia.pedidos[1]).situacao, "aguardando_confirmacao");
  // Outro login não confirma a ação da Ana.
  assert.equal((await pedir(admin, `/api/assistente/acoes/${acao.id}/confirmar`, "POST", {})).status, 404);
  const { requisicao } = (await pedir(ana, `/api/assistente/acoes/${acao.id}/confirmar`, "POST", {})).dados;
  assert.deepEqual(requisicao, { metodo: "PATCH", url: `/api/cotacoes/${c.id}`, corpo: { status: "Em Negociação" } });
  assert.equal((await pedir(ana, `/api/assistente/acoes/${acao.id}/confirmar`, "POST", {})).status, 409);
  // A tela faz a mudança pela rota de sempre e conta como terminou.
  assert.equal((await pedir(ana, requisicao.url, requisicao.metodo, requisicao.corpo)).status, 200);
  assert.equal((await pedir(ana, `/api/assistente/acoes/${acao.id}/resultado`, "POST", { ok: true })).dados.situacao, "concluida");
  assert.equal(banco.obterCotacao(c.id).status, "Em Negociação");
  // Na próxima pergunta, a IA recebe o registro do sistema.
  await perguntar(ana, "E agora?", r.dados.conversaId);
  const ultima = ia.pedidos.at(-1).messages.at(-1).content;
  assert.match(ultima[0].text, /^\[Registro do sistema\] O usuário confirmou e o sistema concluiu: Mudar a situação/);
  assert.equal(ultima[1].text, "E agora?");
  // Tudo fica registrado.
  const tipos = (await pedir(ana, "/api/assistente/registro")).dados.map((l) => l.tipo);
  for (const tipo of ["pergunta", "acao_proposta", "acao_confirmada", "acao_concluida"]) assert.ok(tipos.includes(tipo), tipo);
});

test("ação cancelada e proposta sem permissão", async (t) => {
  const { banco, ia, pedir, criarUsuario, perguntar } = await subir(t);
  const soConsulta = await criarUsuario("eva", { assistente: "ver" });
  const k = (await pedir(soConsulta, "/api/contratos", "POST", contrato())).dados;
  const fila = [
    usarFerramenta("propor_marcar_contato_contrato", { contrato_id: k.id, feito: true }), responder("Não posso."),
  ];
  ia.cliente.beta.messages.create = async (params) => { ia.pedidos.push(structuredClone(params)); return fila.shift() ?? responder("Ok."); };
  await perguntar(soConsulta, "Marca o contato do João");
  assert.equal(resultado(ia.pedidos.at(-1)).erro, "sem_permissao");
  assert.equal((await pedir(soConsulta, "/api/assistente/status")).dados.podeAgir, false);
  // Com permissão: propõe e o usuário cancela.
  const ana = await criarUsuario("ana");
  const k2 = (await pedir(ana, "/api/contratos", "POST", contrato())).dados;
  fila.push(usarFerramenta("propor_marcar_contato_contrato", { contrato_id: k2.id, feito: true }), responder("Confirme."));
  const r = await perguntar(ana, "Marca o contato do João");
  const acao = r.dados.itens.find((i) => i.tipo === "acao").acao;
  assert.equal((await pedir(ana, `/api/assistente/acoes/${acao.id}/cancelar`, "POST", {})).dados.situacao, "cancelada");
  assert.equal((await pedir(ana, `/api/assistente/acoes/${acao.id}/confirmar`, "POST", {})).status, 409);
  assert.equal(banco.obterContrato(k2.id).contatoEm, null);
  // A Ana não propõe nada no contrato de outro login.
  fila.push(usarFerramenta("propor_marcar_contato_contrato", { contrato_id: k.id, feito: true }), responder("Não achei."));
  await perguntar(ana, "Marca o contato do contrato da Eva", r.dados.conversaId);
  assert.equal(resultado(ia.pedidos.at(-1)).erro, "nao_encontrado");
});

test("correção de contrato passa pela validação da tela antes de ser proposta", async (t) => {
  const { ia, pedir, admin, perguntar } = await subir(t);
  const k = (await pedir(admin, "/api/contratos", "POST", contrato())).dados;
  const fila = [
    usarFerramenta("propor_atualizar_contrato", { contrato_id: k.id, email: "isso-nao-e-email" }), responder("E-mail inválido."),
    usarFerramenta("propor_atualizar_contrato", { contrato_id: k.id, valor: 412.5, email: "novo@exemplo.com" }), responder("Confirme."),
  ];
  ia.cliente.beta.messages.create = async (params) => { ia.pedidos.push(structuredClone(params)); return fila.shift() ?? responder("Ok."); };
  await perguntar(admin, "Troca o e-mail do João");
  assert.equal(resultado(ia.pedidos.at(-1)).erro, "entrada_invalida");
  const r = await perguntar(admin, "Troca o valor e o e-mail do João");
  const acao = r.dados.itens.find((i) => i.tipo === "acao").acao;
  assert.match(acao.resumo, /e-mail de joao@exemplo.com para novo@exemplo.com; valor de R\$ 350,00 para R\$ 412,50/);
  const { requisicao } = (await pedir(admin, `/api/assistente/acoes/${acao.id}/confirmar`, "POST", {})).dados;
  assert.equal(requisicao.metodo, "PUT");
  assert.deepEqual(requisicao.corpo, { nome: "João", fone: "34988887777", email: "novo@exemplo.com", plano: "PLAM SAÚDE", valor: 412.5, ativacao: "2026-11-10" });
});

test("auditoria, relatório e cálculo de preço usam os dados do sistema", async (t) => {
  const { ia, pedir, admin, perguntar } = await subir(t);
  await pedir(admin, "/api/contratos", "POST", contrato({ email: "" }));
  await pedir(admin, "/api/contratos", "POST", contrato({ nome: "João de novo", plano: "PLANO QUE NÃO EXISTE", valor: 20 }));
  const fila = [
    usarFerramenta("auditar", { area: "contratos" }), responder("Feito."),
    usarFerramenta("relatorio", { tipo: "contratos" }), responder("Feito."),
    usarFerramenta("calcular_preco", { plano_id: "sulamerica-pme-executivo-r1-pme-12m", idades: [5, 6, 7] }), responder("Feito."),
  ];
  ia.cliente.beta.messages.create = async (params) => { ia.pedidos.push(structuredClone(params)); return fila.shift() ?? responder("Ok."); };
  await perguntar(admin, "Audite meus contratos");
  const auditoria = resultado(ia.pedidos.at(-1)).contratos;
  assert.equal(auditoria.registrosAnalisados, 2);
  const tipos = auditoria.problemas.map((p) => p.tipo);
  for (const t2 of ["Sem e-mail do cliente", "Plano que não está no cadastro de planos", "Mesmo telefone em mais de um contrato", "Valor fora do padrão (até R$ 50,00 ou acima de R$ 50.000,00)", "Plano já ativo e contato com o cliente não registrado"]) {
    assert.ok(tipos.includes(t2), t2);
  }
  await perguntar(admin, "Relatório de contratos");
  const rel = resultado(ia.pedidos.at(-1));
  assert.equal(rel.total, 2);
  assert.equal(rel.valorMensalTotal, 370);
  await perguntar(admin, "Preço");
  const preco = resultado(ia.pedidos.at(-1));
  assert.equal(preco.totalApartamento, 2124.09);
  assert.deepEqual(preco.iof, { percentual: "2,38%", enfermaria: null, apartamento: { valor: 50.55, total: 2174.64 } });
});

test("a IA tem um limite de consultas por pergunta e responde com o que já tem", async (t) => {
  const { ia, admin, perguntar } = await subir(t);
  ia.cliente.beta.messages.create = async (params) => {
    ia.pedidos.push(structuredClone(params));
    return params.tool_choice?.type === "none" ? responder("Resumo final.") : usarFerramenta("buscar_planos", { texto: "amil" });
  };
  const r = await perguntar(admin, "Procura tudo");
  assert.equal(ia.pedidos.length, 8);
  assert.deepEqual(ia.pedidos.at(-1).tool_choice, { type: "none" });
  assert.equal(r.dados.itens.at(-1).texto, "Resumo final.");
});

test("erro da API não perde a conversa, e conversa apagada some", async (t) => {
  const { ia, pedir, admin, perguntar } = await subir(t);
  ia.cliente.beta.messages.create = async () => { throw new Error("falhou"); };
  const r = await perguntar(admin, "Oi");
  assert.equal(r.status, 500);
  const [conversa] = (await pedir(admin, "/api/assistente/conversas")).dados;
  assert.equal(conversa.titulo, "Oi");
  ia.cliente.beta.messages.create = async () => responder("Olá!");
  const r2 = await perguntar(admin, "Oi de novo", conversa.id);
  assert.deepEqual(r2.dados.itens.map((i) => i.texto), ["Oi", "Oi de novo", "Olá!"]);
  assert.equal((await pedir(admin, `/api/assistente/conversas/${conversa.id}`, "DELETE")).status, 204);
  assert.equal((await pedir(admin, "/api/assistente/conversas")).dados.length, 0);
  assert.equal((await perguntar(admin, "x".repeat(4001))).status, 400);
});

test("o texto da IA vira HTML seguro: tabela, negrito e listas, sem tags nem scripts", () => {
  const html = markdown("Olá **Ana** <script>alert(1)</script>\n\n| Cliente | Valor |\n|---|---|\n| <b>Maria</b> | R$ 1.234,56 |\n\n- um\n- dois");
  assert.ok(html.includes("<b>Ana</b>"));
  assert.ok(html.includes("&lt;script&gt;") && !html.includes("<script>"));
  assert.ok(html.includes("<th>Cliente</th>") && html.includes("<td>&lt;b&gt;Maria&lt;/b&gt;</td>") && html.includes("<td>R$ 1.234,56</td>"));
  assert.ok(html.includes("<ul><li>um</li><li>dois</li></ul>"));
});
