// Assistente sem IA externa: os pedidos em português passam pelo interpretador local, com as rotas, o login,
// as permissões e o banco de verdade.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Banco } from "../server/db.js";
import { criarApp } from "../server/app.js";
import { periodoDoTexto, secoesDoManual, textoDoManual } from "../server/assistente.js";
import { TEMAS, temaDoPedido } from "../server/assistente-conhecimento.js";
import { markdown } from "../public/js/assistente-texto.js";

const raiz = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const seed = join(raiz, "dados", "planos.json");
const SENHA_ADMIN = "senha-do-admin-1";

async function subir(t) {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-assist-"));
  const banco = new Banco(join(pasta, "c.db"), seed);
  const app = criarApp({
    banco, pastaPublica: join(raiz, "public"), pastaUploads: join(pasta, "u"), pastaBackups: join(pasta, "b"), env: { LOGIN_USUARIO: "chefe", LOGIN_SENHA: SENHA_ADMIN }, exigirLogin: true,
    sistema: { versao: async () => ({}), atualizar: async () => ({}) }, hoje: () => "2026-11-30",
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
    await pedir(admin, "/api/usuarios", "POST", { nome: "Corretor de Teste", login, email: `${login}@exemplo.com`, senha: "senha-do-corretor", permissoes });
    return entrar(login, "senha-do-corretor");
  };
  // Pergunta e devolve o texto da última resposta, a conversa e os itens.
  const perguntar = async (cookie, texto, conversaId) => {
    const r = await pedir(cookie, "/api/assistente/mensagens", "POST", { texto, conversaId });
    const itens = r.dados?.itens ?? [];
    return { ...r, resposta: itens.filter((i) => i.tipo === "assistente").at(-1)?.texto ?? "", acao: itens.filter((i) => i.tipo === "acao").at(-1)?.acao, itens };
  };
  return { banco, pedir, admin, criarUsuario, perguntar };
}

const cotacao = (extra = {}) => ({ fone: "34999990000", cliente: "Maria", tipo: "PF", idades: "", vidas: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0], over: {}, planos: [{ id: "plam-saude-pf", nome: "PLAM SAÚDE", enf: 1, apto: 2 }], mensagem: "Olá", ...extra });
const contrato = (extra = {}) => ({ nome: "João Silva", fone: "34988887777", email: "joao@exemplo.com", plano: "PLAM SAÚDE", valor: 350, ativacao: "2026-11-10", ...extra });

test("o assistente funciona sem chave da API e não usa IA externa", async (t) => {
  const codigo = readFileSync(join(raiz, "server", "assistente.js"), "utf8");
  assert.ok(!codigo.includes("@anthropic-ai/sdk") && !/fetch\(/.test(codigo), "o assistente não chama nada fora do cotador");
  const { pedir, admin, perguntar } = await subir(t);
  assert.deepEqual((await pedir(admin, "/api/assistente/status")).dados, { disponivel: true, podeAgir: true });
  const r = await perguntar(admin, "Oi");
  assert.equal(r.status, 200);
  assert.match(r.resposta, /^Olá, chefe! Com o seu acesso, eu consulto cotações, contratos, aceites e planos e preços/);
});

test("consultas em português usam os dados reais de cada login", async (t) => {
  const { pedir, admin, criarUsuario, perguntar } = await subir(t);
  const ana = await criarUsuario("ana");
  await pedir(admin, "/api/cotacoes", "POST", cotacao({ cliente: "Cliente do admin", fone: "34911112222" }));
  await pedir(ana, "/api/cotacoes", "POST", cotacao({ cliente: "Cliente da Ana" }));
  await pedir(ana, "/api/contratos", "POST", contrato({ ativacao: "2026-11-20" }));
  await pedir(ana, "/api/contratos", "POST", contrato({ nome: "Pedro Souza", fone: "34977776666", ativacao: "2027-01-05" }));

  const cot = await perguntar(ana, "Quais são as minhas cotações?");
  assert.match(cot.resposta, /Encontrei \*\*1 cotação\*\*/);
  assert.ok(cot.resposta.includes("Cliente da Ana") && !cot.resposta.includes("Cliente do admin"));
  assert.deepEqual(cot.itens.map((i) => i.tipo), ["usuario", "consulta", "assistente"]);
  assert.equal(cot.itens[1].texto, "Histórico de cotações");

  const mes = await perguntar(ana, "Contratos que ativam este mês", cot.dados.conversaId);
  assert.match(mes.resposta, /Encontrei \*\*1 contrato\*\* com ativação neste mês, somando \*\*R\$ 350,00\*\*/);
  assert.ok(mes.resposta.includes("João Silva") && !mes.resposta.includes("Pedro Souza"));
  const pendente = await perguntar(ana, "contratos com contato pendente");
  assert.match(pendente.resposta, /Encontrei \*\*1 contrato\*\* com contato pendente/);
  assert.ok(pendente.resposta.includes("João Silva") && !pendente.resposta.includes("Pedro Souza"), "o que ainda vai ativar não está pendente");

  const negociacao = await perguntar(ana, "cotações em negociação");
  assert.match(negociacao.resposta, /Não encontrei cotações na situação Em Negociação/);

  // A conversa fica guardada para o próprio login, e só para ele.
  const conversas = (await pedir(ana, "/api/assistente/conversas")).dados;
  assert.equal(conversas.length, 3);
  assert.equal((await pedir(admin, `/api/assistente/conversas/${cot.dados.conversaId}`)).status, 404);
  assert.equal((await pedir(ana, `/api/assistente/conversas/${cot.dados.conversaId}`)).dados.itens.length, 6);
});

test("preço, detalhes e lista de planos", async (t) => {
  const { admin, perguntar } = await subir(t);
  const preco = await perguntar(admin, "Quanto custa o Sulamérica Executivo R1 PME 12 meses para 5, 6 e 7 anos?");
  assert.ok(preco.resposta.includes("SULAMÉRICA EXECUTIVO R1 PME 12 MESES"), preco.resposta);
  assert.ok(preco.resposta.includes("R$ 2.124,09") && preco.resposta.includes("Total com IOF") && preco.resposta.includes("R$ 2.174,64"));
  // Sem idades, pede as idades e entende a resposta seguinte.
  const semIdades = await perguntar(admin, "preço do Plam Saúde");
  assert.match(semIdades.resposta, /diga as idades/);
  const idades = await perguntar(admin, "35, 32 e 7", semIdades.dados.conversaId);
  assert.match(idades.resposta, /PLAM SAÚDE\*\* para 3 pessoas \(35, 32, 7 anos\)/);
  // Data de nascimento vale como a idade de hoje (30/11/2026): 03/05/1990 → 36 anos; 30/11/2008 faz 18 hoje.
  const porData = await perguntar(admin, "preço do Plam Saúde para 03/05/1990 e 30/11/2008");
  assert.match(porData.resposta, /PLAM SAÚDE\*\* para 2 pessoas \(36, 18 anos\)/);
  // Só a data com "idade": responde a idade de hoje, sem corrigir "idade" nem procurar cotações.
  const idade = await perguntar(admin, "idade 02/09/1983");
  assert.match(idade.resposta, /^Nascido em \*\*02\/09\/1983\*\*: \*\*43 anos\*\* hoje, faixa etária \*\*39 a 43\*\*\. Faz 44 em 02\/09\/2027\.$/);
  const duas = await perguntar(admin, "quantos anos tem quem nasceu em 15/12/2010 e 31/02/2000?");
  assert.match(duas.resposta, /15 anos\*\* hoje, faixa etária \*\*0 a 18\*\*\. Faz 16 em 15\/12\/2026[\s\S]*31\/02\/2000\*\*: essa data não existe/);
  // A quantidade de pessoas não entra como idade (antes, "2 pessoas" virava alguém de 2 anos).
  const contadas = await perguntar(admin, "quanto custa plam saúde para 2 pessoas de 20 e 25");
  assert.match(contadas.resposta, /PLAM SAÚDE\*\* para 2 pessoas \(20, 25 anos\)/);
  const comFilhos = await perguntar(admin, "preço do plam saúde para o casal de 40 e 38 com 2 filhos de 5 e 8");
  assert.match(comFilhos.resposta, /para 4 pessoas \(40, 38, 5, 8 anos\)/);
  const carencias = await perguntar(admin, "carências do Plam Saúde");
  assert.match(carencias.resposta, /\*\*Carências\*\*/);
  assert.ok(carencias.resposta.includes("| Procedimento | Período |"));
  const lista = await perguntar(admin, "planos CNPJ da Amil");
  assert.ok(lista.resposta.includes("AMIL PRATA 30%") && !lista.resposta.includes("SULAMÉRICA"));
});

test("relatório e auditoria", async (t) => {
  const { banco, pedir, admin, perguntar } = await subir(t);
  await pedir(admin, "/api/contratos", "POST", contrato({ email: "" }));
  await pedir(admin, "/api/contratos", "POST", contrato({ nome: "João de novo", plano: "PLANO QUE NÃO EXISTE", valor: 20 }));
  const cot = (await pedir(admin, "/api/cotacoes", "POST", cotacao())).dados;
  // A cotação fica no mês do "hoje" do teste, seja qual for a data do relógio.
  banco.db.prepare("UPDATE cotacoes SET criado_em = ? WHERE id = ?").run("2026-11-15T12:00:00.000Z", cot.id);
  const rel = await perguntar(admin, "resumo dos contratos");
  assert.match(rel.resposta, /Contratos: \*\*2\*\*/);
  assert.match(rel.resposta, /Valor mensal: \*\*R\$ 370,00\*\*/);
  const relCot = await perguntar(admin, "relatório das cotações deste mês");
  assert.match(relCot.resposta, /Cotações: \*\*1\*\*/);
  const aud = await perguntar(admin, "audite meus contratos");
  for (const tipo of ["Sem e-mail do cliente", "Plano que não está no cadastro de planos", "Mesmo telefone em mais de um contrato", "Valor fora do padrão", "Plano já ativo e contato com o cliente não registrado"]) {
    assert.ok(aud.resposta.includes(tipo), tipo);
  }
  assert.deepEqual(aud.itens.filter((i) => i.tipo === "consulta").map((i) => i.texto), ["Auditoria de contratos"]);
  const geral = await perguntar(admin, "auditoria geral");
  assert.ok(geral.resposta.includes("**Cotações**") && geral.resposta.includes("**Planos**"));
});

test("dúvidas de uso têm resposta curta e em passos, não o texto do manual", async (t) => {
  const { admin, perguntar } = await subir(t);
  const r = await perguntar(admin, "Como cadastro um contrato?");
  assert.match(r.resposta, /^Para cadastrar um contrato:/);
  assert.match(r.resposta, /1\. Abra \*\*Contratos Vendidos\*\*/);
  assert.ok(!r.resposta.includes("Do manual"));
  assert.ok(r.resposta.length < 900, "resposta curta");
  assert.match((await perguntar(admin, "quero cadastrar um contrato")).resposta, /^Para cadastrar um contrato:/);
  assert.match((await perguntar(admin, "como funciona o resgate?")).resposta, /chama de volta/);
  assert.match((await perguntar(admin, "não consigo mexer nas faixas")).resposta, /só liberam depois do \*\*nome\*\*/);
  assert.match((await perguntar(admin, "o que significa compulsória?")).resposta, /\*\*Compulsório\*\*/);
  // "quantas" não vira relatório quando a dúvida é do resgate.
  assert.match((await perguntar(admin, "quantas mensagens o resgate manda por dia?")).resposta, /Mensagens por dia/);
  // Sem resposta pronta: só as frases que tratam do pedido, sem mandar ler o manual.
  const fila = await perguntar(admin, "como funciona a fila?");
  assert.match(fila.resposta, /^Sobre isso \(Histórico e Resgate > Resgate\):/);
  assert.ok(!/manual/i.test(fila.resposta));
  assert.ok(fila.resposta.split("\n").filter((l) => l.startsWith("- ")).length <= 3);
  const nada = await perguntar(admin, "como faço um bolo de cenoura?");
  assert.match(nada.resposta, /^Ainda não sei responder isso[\s\S]*Escolha uma opção/);
  // Listas e ações continuam como antes.
  assert.match((await perguntar(admin, "contratos com contato pendente")).resposta, /contato pendente/);
});

test("resposta com dados termina com o caminho na tela em uma linha, e \"como vejo?\" dá o passo a passo do assunto anterior", async (t) => {
  const { pedir, admin, perguntar } = await subir(t);
  const c = (await pedir(admin, "/api/cotacoes", "POST", cotacao())).dados;
  await pedir(admin, `/api/cotacoes/${c.id}`, "PATCH", { status: "Em Negociação" });
  const lista = await perguntar(admin, "ver o historico de cotações q estão em negociação");
  assert.match(lista.resposta, /\n\n\*\*Na tela:\*\* abra \*\*Histórico\*\* no menu → clique no card \*\*Em Negociação\*\*, no topo\.$/);
  const comoVejo = await perguntar(admin, "como vejo?", lista.dados.conversaId);
  assert.match(comoVejo.resposta, /^Para ver no sistema:\n\n1\. Abra \*\*Histórico\*\*/);
  assert.match(comoVejo.resposta, /card \*\*Em Negociação\*\*/);
  assert.match((await perguntar(admin, "onde vejo os contratos com contato pendente?")).resposta, /Contratos Vendidos[\s\S]*card \*\*Entrar em contato\*\*/);
  // A tela de planos se chama Tabelas de Valores; o nome antigo continua levando para ela.
  assert.match((await perguntar(admin, "onde vejo as tabelas de valores?")).resposta, /^Para ver no sistema:\n\n1\. Abra \*\*Tabelas de Valores\*\* no menu/);
  assert.match((await perguntar(admin, "onde vejo planos e valores?")).resposta, /Abra \*\*Tabelas de Valores\*\* no menu/);
  assert.match((await perguntar(admin, "como vejo?")).resposta, /^Ver o quê\?/); // conversa nova, sem assunto
  // "plano que foi vendido" é contrato, não o cadastro de planos; e a dica de perguntar pelo nome funciona.
  const ativacao = await perguntar(admin, "como saber a data de ativação de um plano q foi vendido");
  assert.match(ativacao.resposta, /Abra \*\*Contratos Vendidos\*\*[\s\S]*coluna \*\*Ativação\*\*/);
  assert.match(ativacao.resposta, /"contrato da Maria"/);
  await pedir(admin, "/api/contratos", "POST", contrato());
  const doJoao = await perguntar(admin, "contrato do João");
  assert.ok(doJoao.resposta.includes("10/11/2026"), "mostra a data de ativação");
});

test("cada dúvida comum cai no tema certo", () => {
  const casos = {
    "como faco uma cotacao": "nova-cotacao",
    "como conecto o whatsapp": "conectar-whatsapp",
    "como peco os documentos ao cliente": "pedir-documentos",
    "o plano da amil nao aparece na cotacao": "plano-nao-aparece",
    "o cliente aceitou mas nao aparece em aceites": "aceite-nao-aparece",
    "como marco uma venda": "vender",
    "como cadastro uma regra de pagamento": "regras-pagamento",
    "como restringir o acesso de um usuario": "permissoes",
    "o que acontece ao excluir um aceite": "excluir",
    "como mudo a cor do sistema": "cor-tema",
    "esqueci minha senha": "esqueci-senha",
    "como funciona o kanban": "kanban",
    "como vejo as cotacoes do site": "site",
    "onde ficam os pedidos do site": "site",
    "como uso o funil": "kanban",
    "o que aparece na tela inicial": "inicio",
    "para que serve a tela relatorios": "relatorios",
    "como funciona o sistema": "visao-geral",
    "como faco um estudo de troca de plano": "estudo-troca",
    "como comparo o plano atual do cliente com o novo": "estudo-troca",
    "como funciona o comparativo": "comparativo",
    "o que e iof": "termo-iof",
  };
  for (const [pedido, id] of Object.entries(casos)) assert.equal(temaDoPedido(pedido)?.id, id, pedido);
  assert.equal(temaDoPedido("como faco um bolo de cenoura"), null);
  // O que é só do administrador não é assunto do assistente.
  for (const p of ["como faco backup", "como restauro um backup", "como crio um usuario", "como desativo um usuario", "como cobro a mensalidade dos corretores", "como desligo o bloqueio por atraso", "como atualizo o sistema", "quem esta online", "como vejo o sistema como outro usuario", "quem alterou o contrato"]) assert.equal(temaDoPedido(p), null, p);
  for (const tema of TEMAS) assert.ok(!/administrador(?!a)|backup|Configurações > (Usuários|Mensalidades|Registro|Ver como|Assistente|Atualizar)/i.test(tema.resposta), `${tema.id}: fala do administrador`);
  for (const tema of TEMAS) assert.ok(tema.resposta.length < 1100, `${tema.id}: resposta curta`);
  assert.equal(new Set(TEMAS.map((x) => x.id)).size, TEMAS.length, "ids únicos");
});

test("ação só acontece quando o usuário confirma, pela rota de sempre, e fica registrada", async (t) => {
  const { banco, pedir, admin, criarUsuario, perguntar } = await subir(t);
  const ana = await criarUsuario("ana");
  const c = (await pedir(ana, "/api/cotacoes", "POST", cotacao())).dados;
  const r = await perguntar(ana, "coloca a cotação da Maria em negociação");
  assert.equal(r.acao.situacao, "pendente");
  assert.match(r.acao.resumo, /Maria .* de Enviada para Em Negociação/);
  assert.equal(banco.obterCotacao(c.id).status, "Enviada");
  // Outro login não confirma a ação da Ana.
  assert.equal((await pedir(admin, `/api/assistente/acoes/${r.acao.id}/confirmar`, "POST", {})).status, 404);
  const { requisicao } = (await pedir(ana, `/api/assistente/acoes/${r.acao.id}/confirmar`, "POST", {})).dados;
  assert.deepEqual(requisicao, { metodo: "PATCH", url: `/api/cotacoes/${c.id}`, corpo: { status: "Em Negociação" } });
  assert.equal((await pedir(ana, `/api/assistente/acoes/${r.acao.id}/confirmar`, "POST", {})).status, 409);
  // A tela faz a mudança pela rota de sempre e conta como terminou.
  assert.equal((await pedir(ana, requisicao.url, requisicao.metodo, requisicao.corpo)).status, 200);
  assert.equal((await pedir(ana, `/api/assistente/acoes/${r.acao.id}/resultado`, "POST", { ok: true })).dados.situacao, "concluida");
  assert.equal(banco.obterCotacao(c.id).status, "Em Negociação");
  const conversa = (await pedir(ana, `/api/assistente/conversas/${r.dados.conversaId}`)).dados;
  assert.equal(conversa.itens.find((i) => i.tipo === "acao").acao.situacao, "concluida");
  assert.match(conversa.itens.at(-1).texto, /^Feito: Mudar a situação/);
  const tipos = (await pedir(ana, "/api/assistente/registro")).dados.map((l) => l.tipo);
  for (const tipo of ["pergunta", "consulta", "acao_proposta", "acao_confirmada", "acao_concluida"]) assert.ok(tipos.includes(tipo), tipo);
  // Vendida não é proposta: a venda pede os dados do contrato.
  assert.match((await perguntar(ana, "marca a cotação da Maria como vendida")).resposta, /botão \*\*Vender\*\* no Histórico/);
});

test("com vários registros com o mesmo nome, o assistente pergunta qual e entende o número", async (t) => {
  const { banco, pedir, admin, perguntar } = await subir(t);
  await pedir(admin, "/api/contratos", "POST", contrato());
  const k2 = (await pedir(admin, "/api/contratos", "POST", contrato({ nome: "João Pereira", fone: "34966665555", plano: "AMIL OURO", ativacao: "2026-12-01" }))).dados;
  const r = await perguntar(admin, "marca o contato do João como feito");
  assert.match(r.resposta, /Encontrei 2 contratos\. Qual deles\?/);
  assert.equal(r.acao, undefined);
  const numero = /(\d)\. João Pereira/.exec(r.resposta)[1];
  const escolha = await perguntar(admin, numero, r.dados.conversaId);
  assert.match(escolha.acao.resumo, /Marcar o contato com João Pereira \(AMIL OURO/);
  // Cancelar não muda nada.
  assert.equal((await pedir(admin, `/api/assistente/acoes/${escolha.acao.id}/cancelar`, "POST", {})).dados.situacao, "cancelada");
  assert.equal(banco.obterContrato(k2.id).contatoEm, null);
});

test("correção de contrato passa pela validação da tela antes de ser proposta", async (t) => {
  const { pedir, admin, perguntar } = await subir(t);
  await pedir(admin, "/api/contratos", "POST", contrato());
  const invalido = await perguntar(admin, "troca o e-mail do contrato do João para isso-nao-e-email");
  assert.match(invalido.resposta, /Não dá para fazer essa correção/);
  assert.equal(invalido.acao, undefined);
  const email = await perguntar(admin, "troca o e-mail do contrato do João para novo@exemplo.com");
  assert.match(email.acao.resumo, /e-mail de joao@exemplo.com para novo@exemplo.com/);
  const valor = await perguntar(admin, "corrige o valor do contrato do João para 412,50");
  assert.match(valor.acao.resumo, /valor de R\$ 350,00 para R\$ 412,50/);
  const milhar = await perguntar(admin, "corrige o valor do contrato do João para 1.500");
  assert.match(milhar.acao.resumo, /valor de R\$ 350,00 para R\$ 1\.500,00/);
  const { requisicao } = (await pedir(admin, `/api/assistente/acoes/${valor.acao.id}/confirmar`, "POST", {})).dados;
  assert.equal(requisicao.metodo, "PUT");
  assert.deepEqual(requisicao.corpo, { nome: "João Silva", fone: "34988887777", email: "joao@exemplo.com", plano: "PLAM SAÚDE", valor: 412.5, ativacao: "2026-11-10" });
  const data = await perguntar(admin, "altera a ativação do contrato do João para 15/12/2026");
  assert.match(data.acao.resumo, /ativação de 10\/11\/2026 para 15\/12\/2026/);
});

test("permissões: sem a tela, o assistente não mostra os dados; só com Alterar ele propõe ações", async (t) => {
  const { pedir, criarUsuario, perguntar } = await subir(t);
  const semContratos = await criarUsuario("bia", { contratos: "nenhum" });
  assert.match((await perguntar(semContratos, "meus contratos")).resposta, /não tem acesso à tela \*\*Contratos Vendidos\*\*/);
  const semPlanos = await criarUsuario("caio", { cotacao: "nenhum", planos: "nenhum", documentos: "nenhum", contratos: "nenhum", financeiro: "nenhum" });
  assert.match((await perguntar(semPlanos, "planos da Amil")).resposta, /não tem acesso à tela \*\*Tabelas de Valores\*\*/);
  const soConsulta = await criarUsuario("eva", { assistente: "ver" });
  await pedir(soConsulta, "/api/cotacoes", "POST", cotacao());
  assert.match((await perguntar(soConsulta, "coloca a cotação da Maria em negociação")).resposta, /não tem permissão para o assistente fazer alterações/);
  assert.equal((await pedir(soConsulta, "/api/assistente/status")).dados.podeAgir, false);
  const semAssistente = await criarUsuario("davi", { assistente: "nenhum" });
  for (const [rota, metodo] of [["/api/assistente/status", "GET"], ["/api/assistente/conversas", "GET"], ["/api/assistente/mensagens", "POST"], ["/api/assistente/registro", "GET"]]) {
    assert.equal((await pedir(semAssistente, rota, metodo, metodo === "POST" ? { texto: "oi" } : undefined)).status, 403, rota);
  }
});

test("conversa apagada some, e pergunta grande demais é recusada", async (t) => {
  const { pedir, admin, perguntar } = await subir(t);
  const r = await perguntar(admin, "Oi");
  assert.equal((await pedir(admin, `/api/assistente/conversas/${r.dados.conversaId}`, "DELETE")).status, 204);
  assert.equal((await pedir(admin, "/api/assistente/conversas")).dados.length, 0);
  assert.equal((await perguntar(admin, "x".repeat(2001))).status, 400);
  assert.equal((await perguntar(admin, "   ")).status, 400);
});

test("períodos e manual: as peças do interpretador", () => {
  assert.deepEqual(periodoDoTexto("contratos deste mes", "2026-11-30"), { de: "2026-11-01", ate: "2026-11-30", nome: "neste mês" });
  assert.deepEqual(periodoDoTexto("cotacoes do mes passado", "2026-01-15"), { de: "2025-12-01", ate: "2025-12-31", nome: "no mês passado" });
  assert.deepEqual(periodoDoTexto("ativacoes em dezembro", "2026-11-30"), { de: "2026-12-01", ate: "2026-12-31", nome: "em dezembro de 2026" });
  assert.deepEqual(periodoDoTexto("de 01/11/2026 a 15/11/2026", "2026-11-30"), { de: "2026-11-01", ate: "2026-11-15", nome: "de 01/11/2026 a 15/11/2026" });
  assert.equal(periodoDoTexto("meus contratos", "2026-11-30"), null);
  const secoes = secoesDoManual(textoDoManual(join(raiz, "public", "manual.html")));
  assert.ok(secoes.length >= 15);
  assert.ok(secoes.some((s) => s.titulo === "Contratos Vendidos › Cadastrar um contrato"));
});

test("o texto do assistente vira HTML seguro: tabela, negrito e listas, sem tags nem scripts", () => {
  const html = markdown("Olá **Ana** <script>alert(1)</script>\n\n| Cliente | Valor |\n|---|---|\n| <b>Maria</b> | R$ 1.234,56 |\n\n- um\n- dois");
  assert.ok(html.includes("<b>Ana</b>"));
  assert.ok(html.includes("&lt;script&gt;") && !html.includes("<script>"));
  assert.ok(html.includes("<th>Cliente</th>") && html.includes("<td>&lt;b&gt;Maria&lt;/b&gt;</td>") && html.includes("<td>R$ 1.234,56</td>"));
  assert.ok(html.includes("<ul><li>um</li><li>dois</li></ul>"));
});

test("filtros das listas: plano citado, sem e-mail, IOF, vendas do mês e preço só com a operadora", async (t) => {
  const { pedir, admin, perguntar } = await subir(t);
  await pedir(admin, "/api/contratos", "POST", contrato({ email: "", ativacao: "2026-11-05" }));
  await pedir(admin, "/api/contratos", "POST", contrato({ nome: "Pedro Souza", fone: "34977776666", plano: "AMIL OURO", ativacao: "2026-11-25" }));
  const doPlano = await perguntar(admin, "contratos do plano Amil Ouro");
  assert.match(doPlano.resposta, /1 contrato\*\* do plano AMIL OURO/);
  assert.ok(doPlano.resposta.includes("Pedro Souza") && !doPlano.resposta.includes("João Silva"));
  const semEmail = await perguntar(admin, "tem algum contrato sem email?");
  assert.match(semEmail.resposta, /1 contrato\*\* sem e-mail/);
  assert.match((await perguntar(admin, "quantas vendas fiz este mês?")).resposta, /Resumo dos contratos neste mês[\s\S]*Contratos: \*\*2\*\*/);
  const iof = await perguntar(admin, "quais planos tem IOF?");
  assert.match(iof.resposta, /84 planos/);
  const uberaba = await perguntar(admin, "planos vendidos em Uberaba");
  assert.equal(uberaba.itens.find((i) => i.tipo === "consulta").texto, "Tabelas de Valores");
  const operadora = await perguntar(admin, "preço do amil");
  assert.match(operadora.resposta, /^Qual plano da Amil\?/);
});

test("erros de digitação: corrige palavras-chave e não mexe em nomes de clientes", async (t) => {
  const { pedir, admin, perguntar } = await subir(t);
  await pedir(admin, "/api/contratos", "POST", contrato({ nome: "Marian Costa", ativacao: "2026-11-20" }));
  const r = await perguntar(admin, "contartos com contato pendnete");
  assert.match(r.resposta, /^Corrigi a digitação: contartos → \*\*contratos\*\*, pendnete → \*\*pendente\*\*\./);
  assert.match(r.resposta, /1 contrato\*\* com contato pendente/);
  // "Marian" é nome de cliente: fica como está e acha o contrato.
  const doNome = await perguntar(admin, "contrato da Marian");
  assert.ok(!doNome.resposta.startsWith("Corrigi"), "não corrige o nome");
  assert.match(doNome.resposta, /Marian Costa/);
  assert.match((await perguntar(admin, "cotaçoes em negociasao")).resposta, /negociasao → \*\*negociação\*\*/);
});

test("memória da conversa: continua os filtros, guarda as idades e usa o cliente citado antes", async (t) => {
  const { pedir, admin, perguntar } = await subir(t);
  await pedir(admin, "/api/cotacoes", "POST", cotacao());
  await pedir(admin, "/api/contratos", "POST", contrato({ ativacao: "2026-11-20" }));
  await pedir(admin, "/api/contratos", "POST", contrato({ nome: "Ana Lima", fone: "34955554444", ativacao: "2026-10-03" }));
  // "e de outubro?" troca só o período; "e os contratos?" troca a entidade e mantém o período.
  const nov = await perguntar(admin, "contratos deste mês");
  const conversaId = nov.dados.conversaId;
  assert.match(nov.resposta, /1 contrato\*\* com ativação neste mês/);
  const out = await perguntar(admin, "e de outubro?", conversaId);
  assert.match(out.resposta, /1 contrato\*\* com ativação em outubro de 2026/);
  assert.ok(out.resposta.includes("Ana Lima"));
  // Idades ditas uma vez valem para o próximo plano.
  const p1 = await perguntar(admin, "preço do Plam Saúde para 35, 32 e 7 anos", conversaId);
  assert.match(p1.resposta, /PLAM SAÚDE\*\* para 3 pessoas/);
  const p2 = await perguntar(admin, "e no Plamedh?", conversaId);
  assert.match(p2.resposta, /Usei as idades que você já passou \(35, 32, 7 anos\)/);
  assert.match(p2.resposta, /PLAMEDH\*\* para 3 pessoas/);
  const p3 = await perguntar(admin, "e para 40 anos?", conversaId);
  assert.match(p3.resposta, /PLAMEDH\*\* para 1 pessoa \(40 anos\)/);
  // Preço sem plano: pergunta qual e não pede as idades de novo.
  const semPlano = await perguntar(admin, "quanto custa para 30 e 28 anos?");
  assert.match(semPlano.resposta, /^Para 2 pessoas \(30, 28 anos\), qual operadora ou plano\?/);
  const escolhido = await perguntar(admin, "Plamedh", semPlano.dados.conversaId);
  assert.match(escolhido.resposta, /PLAMEDH\*\* para 2 pessoas \(30, 28 anos\)/);
  // "coloca ela em negociação": a cliente da lista anterior.
  const lista = await perguntar(admin, "cotações da Maria");
  const acao = await perguntar(admin, "coloca ela em negociação", lista.dados.conversaId);
  assert.match(acao.acao.resumo, /Maria .* de Enviada para Em Negociação/);
});

test("perguntas de volta, limites claros e saudação pelo nome", async (t) => {
  const { admin, perguntar } = await subir(t);
  assert.match((await perguntar(admin, "mostra")).resposta, /^O que você quer ver\?/);
  assert.match((await perguntar(admin, "envia a proposta para a Maria no whatsapp")).resposta, /^Eu não envio mensagens nem propostas/);
  assert.match((await perguntar(admin, "cria um contrato para o João")).resposta, /^Eu não crio registros[\s\S]*Contratos Vendidos/);
  assert.match((await perguntar(admin, "quem sou eu?")).resposta, /Você está como \*\*chefe\*\*\. Comigo/);
  // "Não entendi" não repete a mesma lista: na segunda vez é curto, na terceira avisa que registrou.
  const a = await perguntar(admin, "xpto zzz");
  assert.match(a.resposta, /^Não entendi esse pedido\. Escolha uma das opções abaixo/);
  const b = await perguntar(admin, "blablabla qwerty", a.dados.conversaId);
  assert.match(b.resposta, /^Ainda não entendi/);
  const c = await perguntar(admin, "asdf ghjk", a.dados.conversaId);
  assert.match(c.resposta, /registrei a pergunta para melhorar/);
});

test("aprendizado: lacunas e avaliações vão para o painel; só a resposta aprovada é usada", async (t) => {
  const { pedir, admin, criarUsuario, perguntar } = await subir(t);
  const ana = await criarUsuario("ana");
  // Pergunta sem resposta vira lacuna (repetida soma vezes).
  await perguntar(ana, "como funciona a portabilidade de carências?");
  await perguntar(ana, "como funciona a portabilidade de carências");
  assert.equal((await pedir(ana, "/api/assistente/painel")).status, 403, "painel é só do administrador");
  let painel = (await pedir(admin, "/api/assistente/painel")).dados;
  const lacuna = painel.lacunas.find((l) => /portabilidade/.test(l.pergunta));
  assert.equal(lacuna.vezes, 2);
  assert.ok(painel.indicadores.perguntas >= 2 && painel.indicadores.semResposta >= 2);
  // 👎 com o que faltou.
  const r = await perguntar(ana, "como cadastro um contrato?");
  const resposta = r.itens.find((i) => i.tipo === "assistente");
  const av = await pedir(ana, "/api/assistente/avaliacoes", "POST", { conversaId: r.dados.conversaId, indice: resposta.indice, nota: -1, comentario: "Faltou dizer onde fica o valor" });
  assert.equal(av.status, 200);
  assert.equal(av.dados.itens.find((i) => i.indice === resposta.indice).nota, -1);
  painel = (await pedir(admin, "/api/assistente/painel")).dados;
  assert.equal(painel.avaliacoes[0].comentario, "Faltou dizer onde fica o valor");
  assert.equal(painel.indicadores.naoUteis, 1);
  // O administrador escreve a resposta: pendente não é usada; aprovada é, e a lacuna sai da lista.
  const novo = (await pedir(admin, "/api/assistente/conhecimento", "POST", { perguntas: "como funciona a portabilidade de carências\nonde atualizo os preços no reajuste", resposta: "Na portabilidade, o cliente aproveita as carências já cumpridas: peça a **carta de permanência** da operadora anterior.", lacunaId: lacuna.id })).dados;
  assert.equal(novo.situacao, "pendente");
  assert.doesNotMatch((await perguntar(ana, "como funciona a portabilidade de carências?")).resposta, /carta de permanência/);
  const teste = (await pedir(admin, "/api/assistente/conhecimento-teste", "POST", { texto: "portabilidade de carências, como funciona?", exemplos: ["como funciona a portabilidade de carências"] })).dados;
  assert.equal(teste.achou, true);
  await pedir(admin, `/api/assistente/conhecimento/${novo.id}/aprovar`, "POST", {});
  const aprendida = await perguntar(ana, "como funciona a portabilidade de carências?");
  assert.match(aprendida.resposta, /carta de permanência/);
  assert.equal(aprendida.itens.filter((i) => i.tipo === "consulta").at(-1).texto, "Base de conhecimento");
  painel = (await pedir(admin, "/api/assistente/painel")).dados;
  assert.ok(!painel.lacunas.some((l) => l.id === lacuna.id), "lacuna respondida sai da lista");
  const k = painel.conhecimento.find((x) => x.id === novo.id);
  assert.equal(k.situacao, "aprovado");
  assert.equal(k.usos, 1);
  // Editar volta para revisão.
  await pedir(admin, `/api/assistente/conhecimento/${novo.id}`, "PUT", { perguntas: k.perguntas, resposta: "Outro texto." });
  assert.equal((await pedir(admin, "/api/assistente/painel")).dados.conhecimento.find((x) => x.id === novo.id).situacao, "pendente");
});

// Perguntas que os usuários fizeram de verdade e que o assistente errava (avaliadas com nota negativa).
test("perguntas reais: planos vendidos são contratos, sim ou não, períodos, abreviações e listas curtas", async (t) => {
  const { pedir, admin, perguntar } = await subir(t);
  await pedir(admin, "/api/contratos", "POST", contrato({ ativacao: "2026-12-10" }));
  await pedir(admin, "/api/contratos", "POST", contrato({ nome: "Pedro Lima", fone: "34977776666", ativacao: "2026-11-10" }));

  const ativar = await perguntar(admin, "Tenho planos para ativar em dezembro?");
  assert.match(ativar.resposta, /^\*\*Sim\.\*\* Encontrei \*\*1 contrato\*\* com ativação em dezembro de 2026, aguardando ativação/);
  assert.ok(ativar.resposta.includes("| Aguardando ativação |"), "a situação é a da tela");
  assert.equal(ativar.itens[1].texto, "Contratos Vendidos", "consulta os contratos, não o cadastro de planos");
  // Outras formas de perguntar o mesmo: só o que ainda vai ativar, nunca o que já ativou (Pedro Lima).
  for (const p of ["qual contrato ainda aguarda ativação?", "quais contratos aguardam ativação", "contratos esperando ativação", "quais ainda não foram ativados?", "contratos pendentes de ativação"]) {
    const r = (await perguntar(admin, p)).resposta;
    assert.match(r, /\*\*1 contrato\*\* aguardando ativação[\s\S]*João Silva/, p);
    assert.ok(!r.includes("Pedro Lima"), p);
  }
  assert.match((await perguntar(admin, "Tenho planos vendidos com data de ativação em janeiro?")).resposta, /^\*\*Não\.\*\* Não encontrei contratos com ativação em janeiro/);
  assert.match((await perguntar(admin, "tem algum contato pendente?")).resposta, /^\*\*Sim\.\*\* Encontrei \*\*1 contrato\*\* com contato pendente[\s\S]*Pedro Lima \|/);
  assert.match((await perguntar(admin, "quais clientes ativam semana que vem?")).resposta, /com ativação na próxima semana[\s\S]*João Silva/);
  assert.match((await perguntar(admin, "quanto vendi este mês?")).resposta, /^\*\*Resumo dos contratos neste mês\*\*\n\n- Contratos: \*\*1\*\*/, "vendi não é corrigido para venda");
  assert.match((await perguntar(admin, "q contratos ativam hj")).resposta, /^Não encontrei contratos com ativação hoje\.$/);

  assert.match((await perguntar(admin, "m explique o sistema")).resposta, /^O cotador acompanha a venda do começo ao fim/);
  assert.match((await perguntar(admin, "me ajude a fzaer uma cotação")).resposta, /^Corrigi a digitação: fzaer → \*\*fazer\*\*\.\n\nPara fazer uma cotação/);
  assert.match((await perguntar(admin, "ver o historico dos planos")).resposta, /^Você quer ver os \*\*planos vendidos\*\* \(Contratos Vendidos\) ou as \*\*cotações enviadas\*\*/);

  // Lista de planos objetiva: o resumo por operadora, ou os nomes da operadora citada. "Vendidos em" uma cidade é o cadastro.
  const cidade = await perguntar(admin, "planos vendidos em uberlandia");
  assert.match(cidade.resposta, /^\*\*\d+ planos ativos\*\*, de \d+ operadoras:\n\n\| Operadora \| PF \| CNPJ \|/);
  assert.equal(cidade.itens[1].texto, "Tabelas de Valores");
  assert.match((await perguntar(admin, "planos da amil")).resposta, /^\*\*\d+ planos ativos\*\* da Amil:\n\n\*\*Pessoa física \(\d+\)\*\*: AMIL /);
});

// Cotação de uma operadora: calcula todos os planos dela; adesão até 2 vidas, a partir de 3 pergunta adesão ou CNPJ.
test("cotação da operadora: tabela de preços, adesão ou CNPJ pelas vidas, escolha pelo número", async (t) => {
  const { admin, perguntar } = await subir(t);
  const sula = await perguntar(admin, "Preço do Sulamerica para duas vidas 18 e 45");
  assert.match(sula.resposta, /^\*\*SulAmérica · adesão\*\* para 2 pessoas \(18, 45 anos\), total por mês/);
  assert.match(sula.resposta, /\| 1 \| SULAMÉRICA DIRETO NACIONAL \(ANAPROLIE/);
  assert.match((await perguntar(admin, "2", sula.dados.conversaId)).resposta, /\*\*SULAMÉRICA DIRETO NACIONAL\*\* para 2 pessoas \(18, 45 anos\)/);

  const amil = await perguntar(admin, "quero uma cotação do plano amil para uma pessoa de 30 anos");
  assert.match(amil.resposta, /^\*\*Amil · adesão\*\* para 1 pessoa \(30 anos\)/, "cotação não é a lista do Histórico");
  assert.ok(!amil.itens.some((i) => i.texto === "Histórico de cotações"));

  const tres = await perguntar(admin, "cotação da amil para 35, 32 e 7 anos");
  assert.match(tres.resposta, /A cotação é \*\*adesão\*\* \(pessoa física\) ou \*\*CNPJ\*\*\?/);
  assert.match((await perguntar(admin, "cnpj", tres.dados.conversaId)).resposta, /^\*\*Amil · CNPJ\*\* para 3 pessoas/);
  assert.match((await perguntar(admin, "e na unimed?", tres.dados.conversaId)).resposta, /^\*\*Unimed · CNPJ\*\* para 3 pessoas/);
  assert.match((await perguntar(admin, "preço da amil cnpj para 30 anos")).resposta, /^Os planos CNPJ da Amil são a partir de \d+ vidas/);
  assert.match((await perguntar(admin, "cotações deste mês")).resposta, /cotaç/);
});

// Conversa: carência de uma operadora sem o plano → pergunta qual; a resposta curta (com erro de digitação) ou o número escolhe.
test("conversa: carência da operadora pergunta o plano e entende a resposta curta", async (t) => {
  const { admin, perguntar } = await subir(t);
  const pergunta = await perguntar(admin, "qual carencia do plano hapvida pf?");
  assert.match(pergunta.resposta, /^Qual plano da Hapvida pessoa física\? Responda com o número ou parte do nome\.\n\n1\. HAPVIDA/);
  const id = pergunta.dados.conversaId;
  const dois = await perguntar(admin, "uebrlandia", id);
  assert.match(dois.resposta, /^2 planos batem com "uebrlandia"\. Qual deles\?[\s\S]*1\. HAPVIDA PF UBERLÂNDIA\n2\. HAPVIDA PF UBERLÂNDIA PARCIAL/);
  const carencia = await perguntar(admin, "1", id);
  assert.match(carencia.resposta, /^\*\*HAPVIDA PF UBERLÂNDIA\*\* \(pessoa física\)[\s\S]*\*\*Carências\*\*/);
  // Depois da lista de planos da operadora, o nome de um deles abre o plano.
  const lista = await perguntar(admin, "planos da hapvida");
  assert.match((await perguntar(admin, "nosso plano uberaba parcial", lista.dados.conversaId)).resposta, /^(\*\*HAPVIDA NOSSO PLANO UBERABA PARCIAL\*\*|\d planos batem)/);
});

// Conversa guiada: cada resposta traz as opções (botões) do próximo passo; o botão mostra o rótulo e envia o pedido.
test("conversa guiada: menu, cotação passo a passo com botões e não entendi com opções", async (t) => {
  const { admin, perguntar, pedir } = await subir(t);
  const botoes = (r) => r.itens.filter((i) => i.tipo === "assistente").at(-1)?.opcoes ?? [];
  const oi = await perguntar(admin, "oi");
  assert.deepEqual(botoes(oi).slice(0, 2).map((o) => o.rotulo), ["Fazer uma cotação", "Ver planos"]);
  const id = oi.dados.conversaId;
  const operadora = await perguntar(admin, "quero fazer uma cotação", id);
  assert.match(operadora.resposta, /^Vamos cotar\. De qual operadora\?/);
  assert.ok(botoes(operadora).some((o) => o.rotulo === "Amil"));
  assert.match((await perguntar(admin, "Amil", id)).resposta, /^Para cotar na \*\*Amil\*\*, diga as idades/);
  const tipo = await perguntar(admin, "35, 32 e 7", id);
  assert.deepEqual(botoes(tipo).map((o) => o.rotulo), ["Adesão", "CNPJ", "Menu"]);
  const tabela = await perguntar(admin, "adesão", id);
  assert.match(tabela.resposta, /^\*\*Amil · adesão\*\* para 3 pessoas/);
  assert.equal(botoes(tabela)[0].texto, "1", "os planos da tabela viram botões");
  // O botão clicado aparece com o rótulo, e o pedido é o número.
  const r = await pedir(admin, "/api/assistente/mensagens", "POST", { conversaId: id, texto: "1", exibir: botoes(tabela)[0].rotulo });
  const itens = r.dados.itens;
  assert.equal(itens.filter((i) => i.tipo === "usuario").at(-1).texto, botoes(tabela)[0].rotulo);
  assert.ok(botoes({ itens }).some((o) => o.rotulo === "Carências"));
  assert.match((await perguntar(admin, "carências", id)).resposta, /\*\*Carências\*\*/, "carências do plano anterior");
  // CNPJ só a partir de 3 vidas: com 1 pessoa, vai direto para adesão.
  assert.match((await perguntar(admin, "cotação da hapvida para 30 anos")).resposta, /^\*\*Hapvida · adesão\*\* para 1 pessoa/);
  const nada = await perguntar(admin, "xpto zzz");
  assert.ok(botoes(nada).some((o) => o.rotulo === "Fazer uma cotação"), "não entendeu: mostra o menu");
  assert.ok(!/manual/i.test(nada.resposta));
});

test("o assistente explica a Base de Clientes, sem tomar as dúvidas do Resgate", async (t) => {
  const { admin, perguntar } = await subir(t);
  const casos = [
    ["o que é a base de clientes?", /você cadastra seus clientes e o sistema manda/],
    ["como funciona a base de clientes?", /você cadastra seus clientes e o sistema manda/],
    ["como uso a base de clientes", /você cadastra seus clientes e o sistema manda/],
    ["como cadastro um cliente na base?", /você cadastra seus clientes e o sistema manda/],
    ["como mando mensagem automática para meus clientes?", /você cadastra seus clientes e o sistema manda/],
    ["não aparece a base de clientes", /o seu login está sem acesso a ele/],
    ["como importo uma planilha de clientes?", /^Para importar uma planilha/],
    ["importar planilha", /^Para importar uma planilha/],
    ["posso subir um excel com meus clientes?", /^Para importar uma planilha/],
    ["o que significa sem retorno?", /\*\*Sem retorno\*\*: recebeu e não cotou/],
    ["qual a condição do resultado na base de clientes?", /\*\*Sem retorno\*\*: recebeu e não cotou/],
    ["o que é em atendimento na base de clientes?", /\*\*Em atendimento\*\*: já tinha/],
    ["quantos clientes da base de clientes cotaram?", /\*\*Cotou\*\*/],
    ["quantas mensagens por dia na base de clientes?", /\*\*Repetir após \(meses\)\*\*/],
    ["onde ficam as regras de envio?", /\*\*Repetir após \(meses\)\*\*/],
    ["o cliente não quer mais receber mensagem", /\*\*Não enviar mais\*\*/],
    ["como envio de novo para todos?", /\*\*Enviar de novo para todos\*\*/],
    ["importo a minha carteira de clientes como?", /^Para importar uma planilha/],
    ["o que é conferir envio?", /O sistema confere sozinho/],
    // As dúvidas das outras telas continuam com as respostas delas.
    ["como funciona o resgate?", /chama de volta/],
    ["quantas mensagens o resgate manda por dia?", /Dias sem nova cotação/],
    ["quantas mensagens por dia?", /Dias sem nova cotação/],
    ["como importo os preços da planilha para o plano?", /Colar da planilha/],
    ["como colo a planilha de preços?", /Colar da planilha/],
    ["qual o texto do resgate?", /O texto do resgate fica/],
    ["como conecto meu whatsapp?", /Conectar meu WhatsApp/],
    ["como faço uma mensagem pronta do plano?", /Mensagens Prontas/],
    ["como cadastro um contrato?", /^Para cadastrar um contrato:/],
  ];
  const errados = [];
  for (const [pergunta, espera] of casos) {
    const { resposta } = await perguntar(admin, pergunta);
    if (!espera.test(resposta)) errados.push(`${pergunta} → ${resposta.slice(0, 110)}`);
  }
  assert.deepEqual(errados, []);
});

test("o aviso do link com preço antigo é explicado, e mudar a situação ou consultar planos continua igual", () => {
  for (const q of ["o cliente diz que a proposta nao pode mais ser aceita", "os valores deste plano mudaram", "mudei o preco do plano, o link ainda vale?", "o link esta desatualizado"]) assert.equal(temaDoPedido(q)?.id, "proposta-desatualizada", q);
  for (const q of ["copiar link da proposta", "quais os valores do plano amil prata", "mudar a cotacao da maria para vendida"]) assert.notEqual(temaDoPedido(q)?.id, "proposta-desatualizada", q);
});
