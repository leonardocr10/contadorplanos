// Servidor das páginas das propostas: entrega só elas e os arquivos que usam. A API, o histórico e o
// backup ficam no outro servidor, então só esta porta deve ser exposta quando houver um domínio.
import express from "express";
import { comprimir } from "./compressao.js";
import { join } from "node:path";
import { propostaTemFone, motivoDesatualizada, opcoesDeAceite, renderizarCartao, renderizarProposta, soMontaCartao } from "./proposta-html.js";
import { cacheDoArquivo, cacheDoEnvio } from "./cache.js";
import { randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { chaveDoFone, mesmoFone, normFone, problemaNoFone } from "../public/js/calculo.js";
import { linkConversaDireta } from "../public/js/mensagem.js";
import { MAX_ARQUIVO, MAX_ARQUIVOS_DO_CLIENTE, MAX_TOTAL_DO_CLIENTE, nomeDoArquivo, tipoDoDocumento } from "./arquivos.js";
import { OUTROS, paginaEntrada, paginaEnvio } from "./documentos-html.js";
import { contadorDeFalhas, enderecoDoPedido, estaNoSistema, podar, redeDoPedido } from "./login.js";
import { criarAvisos } from "./avisos.js";
import { LINK_EXCLUIDO } from "./db.js";
import { espacoLivreEm, faltaEspaco } from "./espaco.js";
import { readFileSync, statSync } from "node:fs";
import { criarCacheMinificado } from "./minificar.js";
import { cabecalhosDeSeguranca, contadorPorJanela, eHttps, limitarPedidos } from "./protecao.js";
import { lerJson } from "./json.js";
import { CAMINHO as CAMINHO_DA_INTEGRACAO, criarIntegracao } from "./integracao.js";
import { AUTORIZACAO, ErroPedido, cidadesDoSite, quemAvaliou, validarAvaliacao, validarPedido } from "./site.js";
import { MODULOS_DA_PAGINA, paginaAvaliar, paginaDoSite, paginaIndisponivel, paginaPrivacidade } from "./site-html.js";
import { hojeLocal } from "../public/js/mensalidade.js";
import { codigoDoLink } from "../public/js/pedido.js";

// Envio de documentos pelo cliente: o acesso dura 30 dias em cada aparelho e vale só para a proposta dele.
const COOKIE_DOCS = "cotador_docs";
const DURACAO_DOCS = 30 * 24 * 60 * 60;

// Pedidos de cotação. No 4G, muita gente sai pelo mesmo endereço: quem passa do normal numa hora não é recusado,
// fica separado na lista para o vendedor conferir. Cada destino (um vendedor ou a fila da equipe) tem a própria conta, e
// um ataque a um link não fecha os outros.
const LIMITES = {
  porEndereco: 10, porDestino: 30, // por hora; daí em diante, vai para conferir
  // Por hora; daí em diante, o pedido só entra na fila normal depois de uma conta simples. Quem não responde não se perde: fica para conferir.
  perguntarPorEndereco: 5, perguntarPorDestino: 10,
  porFone: 5, // por hora, do mesmo WhatsApp para o mesmo destino; daí em diante, vai para conferir (recusar trancaria o dono do número)
  recusarPorEndereco: 100, // por hora; nem uma operadora de celular chega perto disso
  // Pedidos para conferir de cada destino num dia. Cheio, recusa primeiro só o endereço que passou do ritmo dele; quem chega
  // de outro endereço, que pode ser um cliente de verdade no meio de um ataque, continua entrando até o segundo número.
  separadosPorDia: 300,
  separadosNoTotal: 3000,
  visitas: 30, // vezes por hora que um endereço soma na mesma etapa do mesmo link
};
const UMA_HORA = 60 * 60 * 1000;
// Link pausado com o cliente no meio do formulário: por este tempo, o pedido dele ainda é aceito. Quem abre depois vê o aviso.
const FOLGA_DA_PAUSA = UMA_HORA;
const recebePedidos = (post) => !post?.pausado || Date.now() - Date.parse(post.pausadoEm) < FOLGA_DA_PAUSA;

const paginaErro = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Proposta não encontrada</title><body style="font-family:system-ui,sans-serif;padding:32px"><h1>Proposta não encontrada</h1><p>Confira o link ou peça um novo ao seu corretor. Os links de proposta valem 30 dias.</p></body></html>`;

// Sem PUBLIC_URL, o link é local e só abre neste computador.
export function enderecoDosLinks(publicUrl, portaPublica) {
  const url = String(publicUrl ?? "").trim().replace(/\/+$/, "");
  if (/^https?:\/\/[^\s/]+(\/[^\s]*)?$/i.test(url)) return { url, local: false };
  if (url) console.error("PUBLIC_URL inválido no arquivo .env: usando o link local.");
  return { url: `http://127.0.0.1:${portaPublica}`, local: true };
}

// Porta da internet: as propostas abrem sem login; todo o resto vai para a tela do cotador, que exige login.
export function criarAppExterna({ publica, cotador }) {
  const app = express();
  app.disable("x-powered-by");
  // Limite por endereço na porta da internet (ver protecao.js): folgado para o uso normal, curto para robôs.
  // Abrir a tela faz uns 70 pedidos: cabem 40 pessoas do mesmo escritório recarregando juntas, depois de uma atualização.
  app.use(limitarPedidos({ max: 3000 }));
  app.use(limitarPedidos({ max: 240, so: (req) => req.method !== "GET" && req.method !== "HEAD" }));
  // A raiz é a página do site; o painel fica em /painel.
  const daProposta = /^\/($|p\/|saude$|cotacao(?:\/|$)|avaliar\/|privacidade$|integracao\/|proposta-pagina\.js$|documentos-pagina\.js$|filtro-select\.js$|fonts\/|img\/|uploads\/(?!foto-))/;
  app.use((req, res, next) => {
    if (daProposta.test(req.path)) return publica(req, res, next);
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    cotador(req, res, next);
  });
  return app;
}

// endereco: devolve o endereço público dos links (PUBLIC_URL), usado na imagem do cartão do WhatsApp.
// espacoLivre: quantos bytes sobram no disco dos documentos (trocado nos testes).
export function criarAppPublica({ banco, pastaPublica, pastaUploads, endereco = () => "", espacoLivre = () => espacoLivreEm(banco.pastaDocumentos), maxTotal = MAX_TOTAL_DO_CLIENTE, limites = {}, avisos = criarAvisos({ banco }) }) {
  const max = { ...LIMITES, ...limites };
  const app = express();
  app.disable("x-powered-by");
  app.use(comprimir());
  app.use((_req, res, next) => {
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self'; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
    next();
  });
  app.use(cabecalhosDeSeguranca({ quadros: "DENY" }));

  const scriptMinificado = criarCacheMinificado({ lerArquivo: (a) => readFileSync(a, "utf8"), dataDoArquivo: (a) => statSync(a).mtimeMs });
  // Links novos: 8 letras e números e "-Operadora" ou "-Operadora.Plano". Os de antes: o nome antes do código,
  // ou 22 caracteres sorteados.
  const buscar = (token) => (/^(?:[A-Za-z0-9]{8}-[A-Za-z0-9]{1,20}(?:\.[A-Za-z0-9]{1,20})?|[A-Za-z0-9]{1,30}-[A-Za-z0-9]{8}|[\w-]{20,})$/.test(token) ? banco.obterProposta(token) : null);

  // Telefone atual do corretor que fez a proposta. As propostas de antes dos logins usam o telefone geral.
  const foneDoCorretor = (proposta) => {
    const c = proposta.dados.corretor, dono = c?.usuarioId ? banco.obterUsuario(c.usuarioId) : null;
    return dono?.fone || (c?.usuarioId ? c.fone : banco.lerConfig().fone);
  };

  const desatualizada = (proposta) => (proposta.aceitoEm ? "" : motivoDesatualizada(proposta.dados, banco.planosDaProposta(proposta.dados)));

  app.get("/p/:token", (req, res) => {
    const proposta = buscar(req.params.token);
    if (!proposta) return res.status(404).type("html").send(paginaErro);
    res.setHeader("Cache-Control", "no-store");
    if (soMontaCartao(req.get("user-agent"))) return res.type("html").send(renderizarCartao(proposta.dados, endereco()));
    const foneCorretor = foneDoCorretor(proposta);
    res.type("html").send(renderizarProposta(proposta.dados, { token: proposta.token, aceite: proposta, foneCorretor, agente: req.get("user-agent"), desatualizada: desatualizada(proposta) }, { endereco: endereco() }));
  });

  // A página avisa que está aberta no navegador: robôs e a prévia do WhatsApp só leem o endereço e não contam. Quem está com
  // o sistema aberto no mesmo navegador é o corretor conferindo o link.
  app.post("/p/:token/aberta", (req, res) => {
    res.status(204).end();
    if (estaNoSistema(req)) return;
    const proposta = buscar(req.params.token);
    if (proposta && banco.verProposta(proposta.token)) avisos.abriu(proposta);
  });

  // O aceite só acontece por POST: quem apenas abre o link, como a prévia do WhatsApp, não aceita nada.
  app.post("/p/:token/aceite", express.urlencoded({ extended: false, limit: "4kb" }), (req, res) => {
    const proposta = buscar(req.params.token);
    if (!proposta) return res.status(404).type("html").send(paginaErro);
    // O preço pode ter mudado com a página já aberta: a conferência vale na hora do aceite.
    const motivo = desatualizada(proposta);
    if (motivo) {
      res.setHeader("Cache-Control", "no-store");
      return res.status(409).type("html").send(renderizarProposta(proposta.dados, {
        token: proposta.token, aceite: proposta, foneCorretor: foneDoCorretor(proposta), agente: req.get("user-agent"), desatualizada: motivo,
      }, { endereco: endereco() }));
    }
    const opcao = opcoesDeAceite(proposta.dados).find((o) => o.nome === req.body?.acomodacao);
    if (opcao && req.body?.confirmo === "1" && !proposta.aceitoEm) {
      // O telefone tem de ser o da proposta, com o mesmo limite de erros da entrada dos documentos.
      const digitado = String(req.body?.fone ?? "").slice(0, 30), fone = normFone(digitado), ip = enderecoDoPedido(req);
      const recusar = (status, erro) => {
        res.setHeader("Cache-Control", "no-store");
        res.status(status).type("html").send(renderizarProposta(proposta.dados, {
          token: proposta.token, aceite: proposta, foneCorretor: foneDoCorretor(proposta), agente: req.get("user-agent"),
          tentativa: { erro, fone: digitado, acomodacao: opcao.nome },
        }, { endereco: endereco() }));
      };
      if (tentativas.travadoAte(proposta.token, ip)) return recusar(429, AVISO_TENTATIVAS);
      if (fone.length < 10 || fone.length > 11) return recusar(400, "Informe o telefone com DDD, como (34) 99999-0000.");
      if (propostaTemFone(proposta)) {
        if (!mesmoFone(fone, normFone(proposta.fone))) {
          tentativas.falhou(proposta.token, ip);
          return recusar(401, "Este número não confere com o da proposta. Use o WhatsApp em que você recebeu a proposta ou fale com o seu corretor.");
        }
        tentativas.acertou(proposta.token, ip);
      } else if (problemaNoFone(fone)) return recusar(400, problemaNoFone(fone));
      const aceita = banco.aceitarProposta(proposta.token, opcao.nome, opcao.valor, { fone, ip, agente: req.get("user-agent") });
      if (aceita?.aceitoEm) avisos.aceitou(aceita);
    }
    res.redirect(303, `/p/${proposta.token}`);
  });
  // Recarregar a página do aviso de telefone volta para a proposta.
  app.get("/p/:token/aceite", (req, res) => res.redirect(303, `/p/${encodeURIComponent(req.params.token)}`));

  /* ---------- envio de documentos pelo cliente ---------- */
  // As mesmas regras do login (ver contadorDeFalhas), com a proposta no lugar do usuário: quem erra trava o próprio
  // endereço, e não o cliente que tem o número certo.
  const tentativas = contadorDeFalhas();
  const AVISO_TENTATIVAS = "Muitas tentativas. Aguarde um minuto e tente de novo.";
  const semMemoria = (res) => res.setHeader("Cache-Control", "no-store");
  const aceita = (req) => { const p = buscar(req.params.token); return p?.aceitoEm ? p : null; };
  const cookieDe = (req) => String(req.headers.cookie || "").match(new RegExp(`(?:^|;\\s*)${COOKIE_DOCS}=([\\w-]+)`))?.[1] ?? "";
  const entrou = (req, proposta) => {
    const a = Buffer.from(cookieDe(req)), b = Buffer.from(proposta.docsChave ?? "");
    return b.length > 0 && a.length === b.length && timingSafeEqual(a, b);
  };
  // Pelo HTTPS, o cookie nunca vai numa conexão sem criptografia.
  const cookie = (req, token, valor, duracao) => `${COOKIE_DOCS}=${valor}; Path=/p/${token}/documentos; HttpOnly; SameSite=Lax; Max-Age=${duracao}${eHttps(req) ? "; Secure" : ""}`;

  // O que a página mostra: cada documento do plano com o que já chegou, sem o conteúdo dos arquivos.
  const estado = (proposta) => {
    const nomes = banco.documentosDaProposta(proposta.dados), arquivos = banco.arquivosDaProposta(proposta.token);
    const paraTela = (a) => ({ id: a.id, nome: a.nome, tamanho: a.tamanho });
    return {
      documentos: nomes.map((nome) => ({ nome, arquivos: arquivos.filter((a) => a.documento === nome).map(paraTela) })),
      // Fora da lista ficam os extras e o que foi enviado para um documento que o plano deixou de pedir.
      outros: { nome: OUTROS, arquivos: arquivos.filter((a) => !nomes.includes(a.documento)).map(paraTela) },
      concluidoEm: proposta.docsConcluidoEm,
      // Para o formulário de conclusão: o nome e o e-mail já informados, ou o nome da proposta.
      contato: { nome: proposta.docsNome || proposta.dados.cliente || "", fone: proposta.docsFone || proposta.fone, email: proposta.docsEmail },
      limite: MAX_ARQUIVO,
    };
  };

  app.get("/p/:token/documentos", (req, res) => {
    const proposta = buscar(req.params.token);
    if (!proposta) return res.status(404).type("html").send(paginaErro);
    semMemoria(res);
    if (!proposta.aceitoEm) return res.redirect(303, `/p/${proposta.token}`);
    if (!entrou(req, proposta)) return res.type("html").send(paginaEntrada(proposta, tentativas.travadoAte(proposta.token, enderecoDoPedido(req)) ? { erro: AVISO_TENTATIVAS, bloqueado: true } : {}));
    const fone = normFone(foneDoCorretor(proposta) ?? "");
    const whatsapp = fone.length >= 10 ? linkConversaDireta(fone, `Olá! Estou enviando os documentos do plano ${proposta.dados.plano.nome}.`, req.get("user-agent")) : "";
    res.type("html").send(paginaEnvio(proposta, { whatsapp }));
  });

  app.post("/p/:token/documentos/entrar", express.urlencoded({ extended: false, limit: "4kb" }), (req, res) => {
    const proposta = aceita(req);
    if (!proposta) return res.status(404).type("html").send(paginaErro);
    semMemoria(res);
    const digitado = String(req.body?.fone ?? "").slice(0, 30), fone = normFone(digitado), ip = enderecoDoPedido(req);
    if (tentativas.travadoAte(proposta.token, ip)) return res.status(429).type("html").send(paginaEntrada(proposta, { erro: AVISO_TENTATIVAS, bloqueado: true }));
    if (fone.length < 10 || fone.length > 11) return res.status(400).type("html").send(paginaEntrada(proposta, { erro: "Informe o telefone com DDD, como (34) 99999-0000.", fone: digitado }));
    const esperado = proposta.fone || proposta.docsFone;
    if (esperado && !mesmoFone(fone, esperado)) {
      tentativas.falhou(proposta.token, ip);
      return res.status(401).type("html").send(paginaEntrada(proposta, { erro: "Este número não confere com o da proposta. Use o WhatsApp em que você recebeu a proposta ou fale com o seu corretor.", fone: digitado }));
    }
    if (!esperado) banco.definirFoneDosDocumentos(proposta.token, fone);
    tentativas.acertou(proposta.token, ip);
    res.setHeader("Set-Cookie", cookie(req, proposta.token, banco.chaveDosDocumentos(proposta.token), DURACAO_DOCS));
    res.redirect(303, `/p/${proposta.token}/documentos`);
  });

  app.post("/p/:token/documentos/sair", (req, res) => {
    const proposta = buscar(req.params.token);
    if (!proposta) return res.status(404).type("html").send(paginaErro);
    // Só quem estava dentro encerra o acesso: quem tem apenas o link não tira o cliente da página.
    if (entrou(req, proposta)) banco.trocarChaveDosDocumentos(proposta.token);
    res.setHeader("Set-Cookie", cookie(req, proposta.token, "", 0));
    res.redirect(303, `/p/${proposta.token}/documentos`);
  });

  // Daqui para baixo, só com o telefone conferido.
  const comAcesso = (req, res, next) => {
    semMemoria(res);
    const proposta = aceita(req);
    if (!proposta || !entrou(req, proposta)) return res.status(401).json({ erro: "Informe o seu telefone para continuar.", codigo: "sem_acesso" });
    req.proposta = proposta;
    next();
  };

  app.get("/p/:token/documentos/estado", comAcesso, (req, res) => res.json(estado(req.proposta)));

  // Um arquivo por envio: o documento a que pertence e o nome vêm nos cabeçalhos.
  app.post("/p/:token/documentos/arquivos", comAcesso, express.raw({ type: () => true, limit: MAX_ARQUIVO }), (req, res) => {
    const { proposta } = req;
    let documento = "";
    try { documento = decodeURIComponent(String(req.get("X-Documento") || "")); } catch { /* cai na conferência abaixo */ }
    if (documento !== OUTROS && !banco.documentosDaProposta(proposta.dados).includes(documento)) return res.status(400).json({ erro: "Este documento não faz parte da lista. Atualize a página e tente de novo." });
    const tipo = tipoDoDocumento(req.body);
    if (!tipo) return res.status(400).json({ erro: "Envie uma foto (JPG, PNG ou WebP) ou um arquivo PDF." });
    const enviados = banco.arquivosDaProposta(proposta.token);
    if (enviados.length >= MAX_ARQUIVOS_DO_CLIENTE || enviados.reduce((s, a) => s + a.tamanho, req.body.length) > maxTotal) return res.status(400).json({ erro: "Você chegou ao limite de arquivos. Fale com o seu corretor." });
    if (faltaEspaco(espacoLivre(), req.body.length)) return res.status(507).json({ erro: "Não deu para guardar o arquivo agora. Fale com o seu corretor." });
    banco.guardarArquivoDaProposta(proposta.token, { documento, nome: nomeDoArquivo(req, tipo), tipo, dados: req.body });
    res.status(201).json(estado(proposta));
  });

  app.delete("/p/:token/documentos/arquivos/:arquivo", comAcesso, (req, res) => {
    if (!banco.excluirArquivoDaProposta(req.proposta.token, req.params.arquivo)) return res.status(404).json({ erro: "Arquivo não encontrado." });
    res.json(estado(req.proposta));
  });

  // O cliente avisa o corretor que terminou; pode reabrir para trocar ou acrescentar algum arquivo.
  // Concluir pede o nome e o e-mail; o telefone é o do acesso, já conferido.
  app.post("/p/:token/documentos/concluir", comAcesso, lerJson("2kb"), (req, res) => {
    const { proposta } = req;
    if (req.body?.concluido === false) return res.json(estado(banco.concluirDocumentos(proposta.token, false)));
    const nome = String(req.body?.nome ?? "").replace(/\s+/g, " ").trim();
    if (nome.length < 2 || nome.length > 200) return res.status(400).json({ erro: "Informe o seu nome completo.", campo: "nome" });
    if (/[<>]/.test(nome)) return res.status(400).json({ erro: "O nome não pode ter os sinais < e >.", campo: "nome" });
    const email = String(req.body?.email ?? "").trim().toLowerCase();
    if (email.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ erro: "Informe um e-mail válido, como nome@exemplo.com.", campo: "email" });
    const concluida = banco.concluirDocumentos(proposta.token, true, { nome, email, fone: proposta.docsFone ? "" : proposta.fone });
    // Clicar duas vezes em concluir avisa uma vez só.
    if (!proposta.docsConcluidoEm) avisos.concluiu(concluida);
    res.json(estado(concluida));
  });

  /* ---------- página do site: o cliente pede a cotação ---------- */
  const mostrarSite = (req, res, { previa = false, soFormulario = false, para = "" } = {}) => {
    const planos = banco.listarPlanos();
    res.setHeader("Cache-Control", "no-store");
    const avaliacoes = banco.avaliacoesDoSite().map((a) => ({ nota: a.nota, texto: a.texto, quem: quemAvaliou(a.nome, a.cidade) }));
    res.type("html").send(paginaDoSite({ previa, soFormulario, para, cidades: cidadesDoSite(planos), planos, avaliacoes, empresa: banco.lerEmpresaDoSite(), endereco: endereco(), agente: req.get("user-agent") ?? "" }));
  };
  // A página do site fica na raiz do endereço. Só ela aparece nos buscadores; as prévias e as propostas, não.
  // Fora do ar, a raiz leva ao painel (o login da equipe), e os links do Instagram avisam o cliente que voltam em breve.
  const indisponivel = (req, res, motivo) => {
    res.setHeader("Cache-Control", "no-store");
    res.type("html").send(paginaIndisponivel({ motivo, empresa: banco.lerEmpresaDoSite(), agente: req.get("user-agent") ?? "" }));
  };
  app.get("/", (req, res) => {
    // Vale o primeiro código que vier, em ?p= ou ?P=, mesmo com um ponto, uma barra ou um espaço colado no fim.
    const doPost = codigoDoLink([req.query.p ?? req.query.P].flat()[0]);
    if (!banco.siteNoAr()) return doPost ? indisponivel(req, res.status(503), "fora") : res.redirect(302, "/painel");
    // Link de post do Instagram: abre só o formulário, fora dos buscadores, mesmo que o post já tenha sido excluído.
    if (doPost) {
      const post = banco.postPorCodigo(doPost);
      return post?.pausado ? indisponivel(req, res, "pausado") : mostrarSite(req, res, { soFormulario: true, para: post?.formulario });
    }
    res.removeHeader("X-Robots-Tag");
    mostrarSite(req, res);
  });
  // Cidades com plano, para a página sugerir enquanto o cliente digita. Só os nomes, sem plano nem preço.
  app.get("/cotacao/cidades", (_req, res) => {
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.json(cidadesDoSite(banco.listarPlanos()).map((c) => c.rotulo));
  });
  // Endereço de antes: quem guardou ou divulgou o link /cotacao cai na página nova.
  app.get("/cotacao", (_req, res) => res.redirect(301, "/"));
  // Prévia para a equipe ver a página antes de pôr no ar (fora dos buscadores). As prévias de cada modelo, de antes,
  // levam a ela.
  app.get("/cotacao/previa", (req, res) => mostrarSite(req, res, { previa: true }));
  app.get("/cotacao/modelo/:n", (_req, res) => res.redirect(301, "/cotacao/previa"));
  // A página do link avisa que abriu e que a pessoa começou a preencher, uma vez por aparelho (quem lembra é o navegador
  // dela). Robôs só leem o endereço e não chegam aqui. Quem está com o sistema aberto no navegador conta como qualquer pessoa.
  // A resposta diz se este aparelho entra na conta (o que não entrou aqui entra se a pessoa enviar o pedido). Ela é a mesma
  // para um link que não existe: ninguém descobre por ela os links ou os nomes dos vendedores.
  // A última parte do formulário (parte4) é o próprio envio: só conta em /cotacao/pedir.
  const ETAPAS = ["abriu", "comecou", "parte0", "parte1", "parte2", "parte3"];
  const visitasDoEndereco = contadorPorJanela({ janela: UMA_HORA });
  app.post("/cotacao/visita", lerJson("1kb"), (req, res) => {
    const { etapa } = req.body ?? {}, codigo = codigoDoLink(req.body?.post), ip = redeDoPedido(req);
    const vale = !!codigo && ETAPAS.includes(etapa) && banco.siteNoAr() && !soMontaCartao(req.get("user-agent"))
      && (!ip || visitasDoEndereco(`${ip} ${codigo} ${etapa}`).n <= max.visitas);
    const post = vale ? banco.postPorCodigo(codigo) : null;
    if (post && recebePedidos(post)) banco.contarNoPost(post.id, etapa);
    res.json({ contou: vale });
  });
  // Pico de pedidos: a pergunta de cada um espera a resposta por 15 minutos, em até 3 tentativas. Só na memória: se o cotador
  // reiniciar no meio, o pedido continua separado para a equipe conferir.
  const perguntas = new Map(), ESPERA_DA_RESPOSTA = 15 * 60 * 1000, TENTATIVAS = 3;
  const perguntar = ({ id, em }, erros = 0) => {
    const a = randomInt(2, 10), b = randomInt(2, 10), conferir = randomBytes(12).toString("base64url");
    podar(perguntas, (p) => p.expira > Date.now(), 5000);
    perguntas.set(conferir, { id, em, certa: a + b, erros, expira: Date.now() + ESPERA_DA_RESPOSTA });
    return { conferir, pergunta: `Quanto é ${a} + ${b}?` };
  };
  app.post("/cotacao/conferir", lerJson("1kb"), (req, res) => {
    const codigo = String(req.body?.conferir ?? ""), p = perguntas.get(codigo);
    perguntas.delete(codigo);
    // A pergunta venceu ou já foi respondida: o pedido está guardado, e o cliente não precisa fazer mais nada.
    if (!p || p.expira <= Date.now()) return res.json({ ok: true });
    if (String(req.body.resposta ?? "").trim() !== String(p.certa)) {
      if (p.erros + 1 >= TENTATIVAS) return res.json({ ok: true });
      return res.status(400).json({ erro: "Não é esse o resultado. Tente com esta outra conta.", ...perguntar(p, p.erros + 1) });
    }
    if (banco.confirmarPedidoDoSite(p.id, p.em)) avisos.pediu({ ...banco.obterPedidoDoSite(p.id), avisar: "novo" });
    res.json({ ok: true });
  });
  const pedidosDoEndereco = contadorPorJanela({ janela: UMA_HORA }), pedidosDoDestino = contadorPorJanela({ janela: UMA_HORA }), pedidosDoFone = contadorPorJanela({ janela: UMA_HORA });
  app.post("/cotacao/pedir", limitarPedidos({ max: max.recusarPorEndereco, janela: UMA_HORA }), lerJson("8kb"), (req, res) => {
    if (!banco.siteNoAr()) return res.status(404).json({ erro: "Os pedidos pelo site estão fechados no momento." });
    let pedido;
    try {
      pedido = validarPedido(req.body, { cidades: cidadesDoSite(banco.listarPlanos()), hoje: hojeLocal() });
    } catch (e) {
      if (!(e instanceof ErroPedido)) throw e;
      return res.status(400).json({ erro: e.message, campo: e.campo });
    }
    // Veio pelo link de um post: o pedido é do vendedor do post, mesmo que ele já tenha excluído o link. Vendedor sem acesso ou
    // link que não existe: vai para o administrador, em Leads Site.
    const doLink = codigoDoLink(req.body.post), post = doLink ? banco.postPorCodigo(doLink) : null;
    if (!recebePedidos(post)) return res.status(409).json({ erro: "Este formulário não está recebendo pedidos no momento." });
    // Os links que não existem têm a própria conta: quem inventa códigos não atrapalha os clientes da página do site.
    const destino = post?.usuarioId ?? (doLink ? LINK_EXCLUIDO.id : ""), ip = redeDoPedido(req);
    // As contas andam sempre, mesmo quando a primeira já passou do limite.
    const doEndereco = ip ? pedidosDoEndereco(ip).n : 0, doDestino = pedidosDoDestino(destino).n, doFone = pedidosDoFone(`${destino} ${chaveDoFone(pedido.fone)}`).n;
    // Campo escondido da página: quem preenche é robô ou, às vezes, o preenchimento automático do navegador do cliente. O pedido
    // não se perde: fica separado para conferir.
    const isca = !!req.body.site, suspeito = isca || doEndereco > max.porEndereco || doDestino > max.porDestino || doFone > max.porFone;
    const cabem = isca || doEndereco > max.porEndereco ? max.separadosPorDia : max.separadosNoTotal;
    if (suspeito && banco.contarSuspeitos(destino, new Date(Date.now() - 24 * UMA_HORA).toISOString()) >= cabem) {
      // O robô recebe a resposta de sempre.
      if (isca) return res.status(201).json({ ok: true });
      return res.status(429).json({ erro: "Recebemos muitos pedidos por este link agora. Tente de novo mais tarde." });
    }
    const pico = !suspeito && (doEndereco > max.perguntarPorEndereco || doDestino > max.perguntarPorDestino);
    const novo = banco.criarPedidoDoSite(pedido, new Date(), post ?? (doLink ? LINK_EXCLUIDO : null), { suspeito: suspeito || pico, autorizacao: AUTORIZACAO });
    // Quem já era lead da equipe não precisa confirmar nada.
    if (pico && novo?.suspeito) return res.status(201).json({ ok: true, ...perguntar(novo) });
    if (novo) avisos.pediu(novo);
    // Quem envia o pedido abriu e preencheu: conta o que este aparelho ainda não tinha contado, mesmo sendo da equipe.
    if (novo && !novo.suspeito && !suspeito && post && Array.isArray(req.body.contar)) for (const etapa of [...ETAPAS, "parte4"]) if (req.body.contar.includes(etapa)) banco.contarNoPost(post.id, etapa);
    res.status(201).json({ ok: true });
  });

  // Para um serviço de fora conferir se o sistema está no ar (Configurações > Atualizar sistema explica como). Só diz sim ou não.
  app.get("/saude", (_req, res) => {
    let bem = false;
    try { bem = !!banco.db.prepare("SELECT 1 FROM config LIMIT 1").all(); } catch { /* o banco não respondeu */ }
    res.setHeader("Cache-Control", "no-store");
    res.status(bem ? 200 : 503).type("text").send(bem ? "ok" : "fora do ar");
  });

  // API de leitura para um assistente de fora: só com a chave gerada em Configurações > Muse IA.
  app.use(CAMINHO_DA_INTEGRACAO, criarIntegracao({ banco }));

  /* ---------- privacidade e avaliação do cliente ---------- */
  app.get("/privacidade", (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.type("html").send(paginaPrivacidade(banco.lerEmpresaDoSite(), req.get("user-agent") ?? ""));
  });
  // O link chega ao cliente pelo WhatsApp no dia em que o plano ativa. Uma resposta por link.
  const paginaDaAvaliacao = (res, token, extra = {}) => {
    res.setHeader("Cache-Control", "no-store");
    const a = banco.avaliacaoPorToken(token);
    if (!a) return res.status(404).type("html").send(paginaAvaliar({ estado: "invalida" }));
    res.type("html").send(paginaAvaliar({ estado: a.respondidoEm ? "respondida" : "form", nome: a.nome, plano: a.plano, ...extra }));
  };
  app.get("/avaliar/:token", (req, res) => paginaDaAvaliacao(res, req.params.token));
  app.post("/avaliar/:token", limitarPedidos({ max: 20, janela: 60 * 60 * 1000 }), express.urlencoded({ extended: false, limit: "4kb" }), (req, res) => {
    let resposta;
    try {
      resposta = validarAvaliacao(req.body);
    } catch (e) {
      if (!(e instanceof ErroPedido)) throw e;
      return paginaDaAvaliacao(res.status(400), req.params.token, { erro: e.message, valores: req.body });
    }
    const r = banco.responderAvaliacao(req.params.token, resposta);
    if (r === "invalida") return res.status(404).type("html").send(paginaAvaliar({ estado: "invalida" }));
    res.setHeader("Cache-Control", "no-store");
    res.type("html").send(paginaAvaliar({ estado: r === "ok" ? "obrigado" : "respondida" }));
  });

  // Minificados como os da tela do cotador (ver minificar.js); o ETag faz o navegador reaproveitar o que já tem.
  const enviar = (arquivo) => (_req, res) => {
    res.setHeader("Cache-Control", "public, no-cache");
    res.type("text/javascript").send(scriptMinificado(arquivo, "js"));
  };
  app.get("/cotacao/pagina.js", enviar(join(pastaPublica, "site-pagina.js")));
  for (const modulo of MODULOS_DA_PAGINA) app.get(`/cotacao/${modulo}.js`, enviar(join(pastaPublica, "js", `${modulo}.js`)));
  app.get("/proposta-pagina.js", enviar(join(pastaPublica, "proposta-pagina.js")));
  app.get("/filtro-select.js", enviar(join(pastaPublica, "js", "filtro-select.js")));
  app.get("/documentos-pagina.js", enviar(join(pastaPublica, "documentos-pagina.js")));

  const estaticos = { index: false, dotfiles: "deny", setHeaders: (res, caminho) => cacheDoArquivo(res, caminho, { privado: false }) };
  app.use("/fonts", express.static(join(pastaPublica, "fonts"), estaticos));
  app.use("/img", express.static(join(pastaPublica, "img"), estaticos));
  // As fotos dos usuários são do sistema: só as imagens dos planos abrem sem login. Vale para qualquer forma do
  // caminho que chegue ao mesmo arquivo ("//foto-", "/%5cfoto-" no Windows); caminho que nem decodifica fica fora.
  const eFoto = (caminho) => {
    try {
      return /(^|[\\/])foto-/i.test(decodeURIComponent(caminho));
    } catch {
      return true;
    }
  };
  app.use("/uploads", (req, res, next) => (eFoto(req.path) ? res.status(404).end() : next()), express.static(pastaUploads, { ...estaticos, setHeaders: cacheDoEnvio({ privado: false }) }));

  app.use((_req, res) => res.status(404).type("html").send(paginaErro));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, _next) => {
    // O envio de documentos conversa em JSON: o erro precisa chegar legível à página.
    if (/^\/p\/[\w.-]+\/documentos\//.test(req.path)) {
      if (err.type === "entity.too.large") return res.status(413).json({ erro: "Este arquivo passa de 20 MB. Envie uma foto ou um PDF menor." });
      if (err.status >= 400 && err.status < 500) return res.status(err.status).json({ erro: "O envio não chegou inteiro. Tente de novo." });
      console.error(err);
      return res.status(500).json({ erro: "Não deu para concluir agora. Tente de novo em instantes." });
    }
    if (req.path === "/cotacao/pedir" || req.path === "/cotacao/visita") {
      if (!(err.status >= 400 && err.status < 500)) console.error(err);
      return res.status(err.status >= 400 && err.status < 500 ? err.status : 500).json({ erro: "Não deu para enviar agora. Tente de novo em instantes." });
    }
    if (err.status >= 400 && err.status < 500) return res.status(err.status).type("html").send(paginaErro);
    console.error(err);
    res.status(500).type("html").send(paginaErro);
  });
  return app;
}
