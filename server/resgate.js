// Resgate de clientes: quem cotou há mais dias que o escolhido pelo corretor (padrão: 90) e não fechou recebe, uma vez só, uma mensagem no WhatsApp
// do vendedor que fez a cotação. O envio é automático, pela Evolution API (EVOLUTION_URL e EVOLUTION_API_KEY no .env).
// Para o número não ser bloqueado, as mensagens saem devagar: só em horário comercial, com o intervalo e o limite por dia que cada vendedor escolhe.

import { LIMITE_RESGATE_PADRAO } from "./db.js";
export {
  DIAS_RESGATE_MIN, DIAS_RESGATE_MAX,
  LIMITE_RESGATE_MIN, LIMITE_RESGATE_MAX, INTERVALO_RESGATE_MIN, INTERVALO_RESGATE_MAX,
} from "./db.js";
// Padrão de mensagens por dia de quem ainda não mudou.
export const LIMITE_POR_DIA = LIMITE_RESGATE_PADRAO;
// Horário de Brasília, de segunda a sexta, menos os feriados nacionais e o Carnaval (ver ehFeriado).
export const HORARIO = { inicio: 9, fim: 18 };
const MINUTO = 60_000;
// Falhas seguidas antes de desistir de um cliente.
export const MAX_TENTATIVAS = 3;
const VOLTA = 60_000;
// Deixa os outros pedidos passarem no meio de um trabalho longo.
export const respirar = () => new Promise((ok) => setImmediate(ok));
const DIA = 24 * 60 * 60_000;

// O texto e a troca das variáveis são os mesmos da tela, que mostra o exemplo antes de salvar.
import { MENSAGEM_RESGATE_PADRAO as MENSAGEM_PADRAO, mensagemResgate as montarMensagem } from "../public/js/mensagem.js";
export { MENSAGEM_PADRAO, montarMensagem };

// Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher), em milissegundos UTC: base dos feriados que mudam de data.
function pascoa(ano) {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return Date.UTC(ano, mes - 1, dia);
}

// Feriados nacionais (Leis 662/1949, 6.802/1980 e 14.759/2023), com a Sexta-feira Santa, e a segunda e a terça de
// Carnaval, quando o comércio para no país todo. Feriados estaduais e municipais não entram. Dia em aaaa-mm-dd.
const FERIADOS_FIXOS = ["01-01", "04-21", "05-01", "09-07", "10-12", "11-02", "11-15", "11-20", "12-25"];
export function ehFeriado(dia) {
  if (FERIADOS_FIXOS.includes(dia.slice(5))) return true;
  const p = pascoa(Number(dia.slice(0, 4)));
  return [-48, -47, -2].some((n) => new Date(p + n * DIA).toISOString().slice(0, 10) === dia);
}

// Dia, dia da semana e hora em Brasília, qualquer que seja o fuso do servidor.
export function horaDeEnviar(data) {
  const partes = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit", weekday: "short", hour: "numeric", hourCycle: "h23",
  }).formatToParts(data).map((p) => [p.type, p.value]));
  const hora = Number(partes.hour);
  return !["Sat", "Sun"].includes(partes.weekday) && !ehFeriado(`${partes.year}-${partes.month}-${partes.day}`)
    && hora >= HORARIO.inicio && hora < HORARIO.fim;
}

// Meia-noite de hoje em Brasília (que não tem mais horário de verão): o limite de mensagens por dia zera nessa hora.
export function inicioDoDia(data) {
  const dia = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(data);
  return new Date(`${dia}T00:00:00-03:00`);
}

// Nome da conexão de cada vendedor na Evolution API.
export const instanciaDe = (usuarioId, versao = 0) => `cotador-${String(usuarioId || "local").replace(/[^\w-]/g, "")}${versao > 0 ? `-${versao}` : ""}`;
// O nome da conexão de agora do login (muda quando a Evolution trava na anterior).
export const instanciaDoLogin = (banco, usuarioId) => instanciaDe(usuarioId, banco.versaoWhatsApp?.(usuarioId) ?? 0);
// A Evolution quer o número com o código do país.
export const numeroComPais = (fone) => (fone.length <= 11 ? "55" + fone : fone);

export class ErroWhatsApp extends Error {}

// Envio incerto: o pedido saiu, mas a resposta não chegou (ou veio de erro interno do serviço). O cliente pode já ter
// recebido, então o sistema não manda de novo sozinho.
export const ENVIO_INCERTO = "Não deu para confirmar se a mensagem chegou. Confira na conversa do WhatsApp.";
// Texto do envio incerto enquanto o sistema ainda confere sozinho (ver conferirIncertos).
export const CONFERINDO_ENVIO = "O WhatsApp ainda não confirmou. O sistema confere sozinho em alguns minutos.";
// A Evolution consulta o WhatsApp (até 60 s por consulta) antes de mandar a mensagem: desistir cedo demais deixa em
// dúvida um envio que ainda vai sair.
const ESPERA_DO_ENVIO = 120_000;
// Confere o envio incerto a partir de 3 minutos; depois de 10 sem registro da mensagem, ela não saiu. Só os dos últimos 3 dias.
const CONFERIR_APOS = 3 * MINUTO;
const DESISTIR_APOS = 10 * MINUTO;
const CONFERIR_ATE = 3 * DIA;
// Nestes erros a ligação com o serviço nem abriu: com certeza nada foi enviado.
const NAO_CONECTOU = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "EHOSTUNREACH", "ENETUNREACH", "UND_ERR_CONNECT_TIMEOUT"]);

// "SAIR" e variações, sozinhas na mensagem: uma conversa que só cita a palavra não conta.
const PEDIDOS_PARA_SAIR = new Set(["sair", "quero sair", "parar", "pare", "stop", "descadastrar", "nao quero receber", "nao quero receber mais", "nao quero receber mensagens", "nao quero receber mais mensagens", "nao quero mais receber mensagens"]);
export const pediuParaSair = (texto) => PEDIDOS_PARA_SAIR.has(String(texto ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim());
// Frase do fim da mensagem, quando o corretor liga a opção. Não repete o que ele já escreveu.
const SEM_CONTEUDO = new Set(["protocolMessage", "senderKeyDistributionMessage", "messageContextInfo"]);

export const FRASE_SAIR = "Para não receber mais mensagens, responda SAIR.";
export const comAvisoDeSaida = (texto, avisar) => (avisar && !/\bSAIR\b/.test(texto) ? `${texto}\n\n${FRASE_SAIR}` : texto);

// Conversa com a Evolution API. Sem EVOLUTION_URL ou EVOLUTION_API_KEY, devolve null e nada é enviado.
export function criarEvolution(env, buscar = fetch, esperar = (ms) => new Promise((ok) => setTimeout(ok, ms))) {
  const url = (env.EVOLUTION_URL || "").trim().replace(/\/+$/, "");
  const chave = (env.EVOLUTION_API_KEY || "").trim();
  if (!url || !chave) return null;
  const pedir = async (metodo, rota, corpo, espera = 20_000) => {
    let r;
    try {
      r = await buscar(url + rota, {
        method: metodo,
        headers: { apikey: chave, ...(corpo ? { "Content-Type": "application/json" } : {}) },
        body: corpo ? JSON.stringify(corpo) : undefined,
        signal: AbortSignal.timeout(espera),
      });
    } catch (e) {
      const erro = new ErroWhatsApp("Não consegui falar com o serviço de WhatsApp (Evolution API). Confira se ele está ligado.");
      erro.naoConectou = NAO_CONECTOU.has(e?.cause?.code ?? e?.code);
      throw erro;
    }
    return { ok: r.ok, status: r.status, dados: await r.json().catch(() => null) };
  };
  // O motivo que a Evolution der (ex.: "Connection Closed") vai junto, para saber o que aconteceu.
  const motivo = (r) => {
    const m = r.dados?.response?.message ?? r.dados?.message ?? r.dados?.error ?? "";
    const texto = (Array.isArray(m) ? m.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join("; ") : typeof m === "string" ? m : JSON.stringify(m)).trim();
    return texto ? `: ${texto.slice(0, 150)}` : "";
  };
  const falha = (r) => new ErroWhatsApp(`O serviço de WhatsApp recusou o pedido (erro ${r.status}${motivo(r)}).`);
  const estadoDe = async (instancia) => {
    const r = await pedir("GET", `/instance/connectionState/${instancia}`);
    if (r.status === 404) return "inexistente";
    return r.ok ? r.dados?.instance?.state ?? r.dados?.state ?? "close" : null;
  };
  const ligacaoCaiu = (r) => /connection closed/i.test(JSON.stringify(r.dados ?? ""));
  // Quando a ligação com o WhatsApp cai sem a Evolution perceber (ex.: o número foi desligado pelo celular com o
  // computador fora do ar), a Evolution 2.3 continua dizendo "open", e tudo que fala com o WhatsApp falha com
  // "Connection Closed". Reiniciar a ligação faz o estado real aparecer: sem o aparelho, vira "close"; se o aparelho
  // continua ligado, volta a "open" e funciona. Devolve o estado depois do reinício.
  const reiniciar = async (instancia) => {
    await pedir("POST", `/instance/restart/${instancia}`);
    let estado = null;
    for (let i = 0; i < 8; i++) {
      estado = await estadoDe(instancia);
      // Logo depois do pedido, "open" ainda pode ser o estado antigo: só vale da segunda consulta em diante.
      if (estado === "close" || estado === "inexistente" || (estado === "open" && i > 0)) break;
      await esperar(1500);
    }
    return estado;
  };
  // Confere se a ligação está viva com uma consulta ao WhatsApp. O número não existe de propósito: os que existem
  // a Evolution responde do cache, sem perguntar ao WhatsApp.
  const ligacaoViva = async (instancia) => !ligacaoCaiu(await pedir("POST", `/chat/whatsappNumbers/${instancia}`, { numbers: ["5500000000000"] }));
  return {
    // "open" = conectado; "close" ou "connecting" = desconectado; "inexistente" = o vendedor nunca conectou.
    // conferir: além do que a Evolution diz, confere a ligação (só na tela, para não perguntar ao WhatsApp a cada minuto).
    // travada: true quando nem o reinício destrava (a Evolution segue dizendo "open" com a ligação caída): essa
    // conexão não serve mais, e quem chamou passa a usar outra.
    async estado(instancia, { conferir = false } = {}) {
      const r = await pedir("GET", `/instance/connectionState/${instancia}`);
      if (r.status === 404) return { estado: "inexistente", numero: "" };
      if (!r.ok) throw falha(r);
      let estado = r.dados?.instance?.state ?? r.dados?.state ?? "close";
      if (estado === "open" && conferir && !(await ligacaoViva(instancia))) {
        estado = (await reiniciar(instancia)) ?? "close";
        if (estado === "open" && !(await ligacaoViva(instancia))) return { estado: "close", numero: "", travada: true };
      }
      let numero = "";
      if (estado === "open") {
        const i = await pedir("GET", `/instance/fetchInstances?instanceName=${encodeURIComponent(instancia)}`);
        const dados = Array.isArray(i.dados) ? i.dados[0] : i.dados;
        numero = String(dados?.ownerJid ?? dados?.instance?.owner ?? "").split("@")[0].replace(/\D/g, "");
      }
      return { estado, numero };
    },
    // Devolve o QR Code (imagem em base64) para o vendedor ler no celular. Cria a conexão na primeira vez.
    async conectar(instancia) {
      let r = await pedir("GET", `/instance/connect/${instancia}`);
      if (r.status === 404) {
        r = await pedir("POST", "/instance/create", { instanceName: instancia, integration: "WHATSAPP-BAILEYS", qrcode: true });
        if (!r.ok) throw falha(r);
        return { qr: r.dados?.qrcode?.base64 ?? "", codigo: r.dados?.qrcode?.pairingCode ?? "" };
      }
      if (!r.ok) throw falha(r);
      return { qr: r.dados?.base64 ?? "", codigo: r.dados?.pairingCode ?? "" };
    },
    // Com a ligação caída, o logout falha com "Connection Closed" (a remoção também, porque faz logout antes): depois
    // do reinício, sem o aparelho o número já está desconectado; se reconectar, o logout volta a funcionar.
    // Depois, apagar a conexão (conectar() cria outra com um QR Code novo). Se a Evolution travou de vez nela (tudo
    // falha com "Connection Closed"), devolve { travada: true }: quem chamou passa a usar outra conexão.
    async desconectar(instancia) {
      const sair = () => pedir("DELETE", `/instance/logout/${instancia}`);
      const saiu = (x) => x.ok || x.status === 404 || x.status === 400;
      const r = await sair();
      if (saiu(r)) return;
      const depois = await reiniciar(instancia);
      if (depois === "close" || depois === "inexistente") return;
      const r2 = await sair();
      if (saiu(r2)) return;
      const apagar = await pedir("DELETE", `/instance/delete/${instancia}`);
      if (apagar.ok || apagar.status === 404) return;
      // Se mesmo assim o número já não está conectado, o pedido deu certo.
      const estado = await estadoDe(instancia);
      if (estado && estado !== "open") return;
      if ([r, r2, apagar].some(ligacaoCaiu)) return { travada: true };
      throw falha(r);
    },
    // Devolve { ok }, ou a falha: semWhatsApp (não adianta tentar), incerto (pode ter chegado) ou nenhum dos dois (não saiu).
    async enviarTexto(instancia, numero, texto) {
      let r;
      try {
        r = await pedir("POST", `/message/sendText/${instancia}`, { number: numero, text: texto }, ESPERA_DO_ENVIO);
      } catch (e) {
        return e.naoConectou ? { ok: false, semWhatsApp: false, erro: e.message } : { ok: false, semWhatsApp: false, incerto: true, erro: ENVIO_INCERTO };
      }
      if (r.ok) return { ok: true };
      // Ligação caída: o reinício mostra o estado real (desligado do celular, a fila para até conectar de novo).
      if (ligacaoCaiu(r)) {
        await reiniciar(instancia).catch(() => {});
        return { ok: false, semWhatsApp: false, erro: "A ligação com o WhatsApp caiu. Confira a conexão na tela Resgate." };
      }
      // "Timed Out" é o WhatsApp sem responder às consultas que a Evolution faz antes de mandar: a mensagem não saiu.
      if ([r.dados?.response?.message].flat().some((m) => /^(Error: )?Timed Out$/.test(m))) return { ok: false, semWhatsApp: false, erro: "O WhatsApp demorou para responder, e a mensagem não saiu." };
      // Número sem WhatsApp: a Evolution responde 400 com "exists": false.
      const resposta = JSON.stringify(r.dados ?? "");
      if ((r.status >= 500 && r.status !== 503) || r.status === 408 || /time[d\s_-]*out/i.test(resposta)) return { ok: false, semWhatsApp: false, incerto: true, erro: ENVIO_INCERTO };
      const semWhatsApp = /"exists"\s*:\s*false/.test(resposta);
      return { ok: false, semWhatsApp, erro: semWhatsApp ? "Este número não tem WhatsApp." : `O serviço de WhatsApp não enviou (erro ${r.status}).` };
    },
    // Um envio sem confirmação saiu? Procura a mensagem entre as que a Evolution registrou na hora do envio.
    // true = saiu; false = não há registro; null = não dá para saber (a Evolution não guarda as mensagens).
    async mensagemSaiu(instancia, numero, texto, enviadoEm) {
      const hora = new Date(enviadoEm).getTime();
      const registradas = async (de, ate, offset) => {
        const r = await pedir("POST", `/chat/findMessages/${instancia}`, {
          where: { key: { fromMe: true }, messageTimestamp: { gte: new Date(de).toISOString(), lte: new Date(ate).toISOString() } }, offset, page: 1,
        });
        if (!r.ok || !Array.isArray(r.dados?.messages?.records)) throw falha(r);
        return r.dados.messages.records;
      };
      const iguais = (await registradas(hora - MINUTO, hora + DESISTIR_APOS, 200))
        .filter((m) => String(m.message?.conversation ?? m.message?.extendedTextMessage?.text ?? "").trim() === texto.trim());
      // O WhatsApp pode tirar o nono dígito do número: compara os 8 últimos e o DDD.
      const mesmo = (jid) => { const n = String(jid ?? "").split("@")[0].split(":")[0]; return n.slice(-8) === numero.slice(-8) && n.slice(0, 4) === numero.slice(0, 4); };
      if (iguais.some((m) => mesmo(m.key?.remoteJid) || mesmo(m.key?.remoteJidAlt))) return true;
      // Conversa identificada por um código do WhatsApp (@lid), sem o número: pode ser deste cliente.
      if (iguais.some((m) => /@lid$/.test(m.key?.remoteJid ?? "") && !m.key?.remoteJidAlt)) return null;
      // "Não há registro" só vale se a Evolution vinha guardando as mensagens deste número.
      return (await registradas(hora - 7 * DIA, hora - MINUTO, 1)).length ? false : null;
    },
    // Mensagens recebidas entre as duas datas, fora as de grupo: { id, em, texto, fones }. Em fones, o número do cliente
    // com DDD; fica vazio quando o WhatsApp só informa um código (@lid). conteudo: false nos registros internos do WhatsApp
    // (mensagem apagada, troca de chaves), que não são uma resposta; áudio, foto e figurinha são.
    async recebidas(instancia, de, ate) {
      const saida = [];
      for (let page = 1; page <= 20; page++) {
        const r = await pedir("POST", `/chat/findMessages/${instancia}`, {
          where: { key: { fromMe: false }, messageTimestamp: { gte: new Date(de).toISOString(), lte: new Date(ate).toISOString() } }, offset: 200, page,
        });
        const lidas = r.dados?.messages?.records;
        if (!r.ok || !Array.isArray(lidas)) throw falha(r);
        for (const m of lidas) {
          const jids = [m.key?.remoteJid, m.key?.remoteJidAlt, m.key?.senderPn].filter(Boolean).map(String);
          // O filtro acima pode ser ignorado pela Evolution: as enviadas saem aqui.
          if (!m.key || m.key.fromMe || jids.some((j) => /@(g\.us|broadcast|newsletter)$/.test(j))) continue;
          const fones = jids.filter((j) => /@(s\.whatsapp\.net|c\.us)$/.test(j)).map((j) => j.split("@")[0].split(":")[0]).filter((n) => /^55\d{10,11}$/.test(n)).map((n) => n.slice(2));
          saida.push({ id: String(m.key.id ?? m.id ?? ""), em: new Date(Number(m.messageTimestamp) * 1000 || ate).toISOString(), texto: String(m.message?.conversation ?? m.message?.extendedTextMessage?.text ?? ""), fones, conteudo: Object.keys(m.message ?? {}).some((k) => !SEM_CONTEUDO.has(k)) });
        }
        if (lidas.length < 200) break;
      }
      return saida;
    },
  };
}

// Junta a lista do resgate e envia as mensagens, as do resgate e as da Base de Clientes (mesmo WhatsApp, cada fila com a sua configuração). iniciar() liga a rodada de cada minuto (só no cotador.js).
export function criarResgate({ banco, env = process.env, evolution = criarEvolution(env), avisos = null, relogio = () => new Date(), sorteio = Math.random }) {
  // Último envio de cada vendedor e o sorteio da espera seguinte (0 = intervalo mínimo, 1 = máximo).
  // A espera é calculada com a configuração de agora: mudar o intervalo vale já para a próxima mensagem.
  const ultimo = new Map();
  const podeEnviar = (u, cfg, agora) => {
    const anterior = ultimo.get(u.id);
    if (!anterior) return true;
    const espera = cfg.intervaloMin + anterior.sorteio * (cfg.intervaloMax - cfg.intervaloMin);
    return agora.getTime() >= anterior.em + Math.round(espera * MINUTO);
  };
  let rodando = false, timer = null;

  // Refaz a fila do Resgate e passa para a Base de Clientes quem foi contatado e não comprou (só de quem tem a tela da base).
  const coletarDe = (usuarioId, aceites) => {
    const agora = relogio().toISOString(), novos = banco.coletarResgates(agora, { usuarioId, aceites }), u = banco.obterUsuario(usuarioId);
    if (u?.ativo && BASE.liberada(u)) banco.levarResgatesParaBase(u.id, agora, aceites);
    return novos;
  };
  // Com usuarioId, só a lista desse login (ao abrir a tela dele); sem, a de todos.
  const coletar = (usuarioId = "") => {
    const aceites = banco.ultimosAceites();
    let novos = 0;
    for (const id of usuarioId ? [usuarioId] : banco.loginsDoResgate()) novos += coletarDe(id, aceites);
    banco.aplicarSaidas();
    return novos;
  };
  // O mesmo em partes, para quem está nas outras telas não esperar: um login por vez, com os outros pedidos no meio.
  // Devolve os aceites já lidos, para a tela não ler de novo.
  const coletarAosPoucos = async (usuarioId = "") => {
    const aceites = banco.ultimosAceites();
    await respirar();
    for (const id of usuarioId ? [usuarioId] : banco.loginsDoResgate()) {
      coletarDe(id, aceites);
      await respirar();
    }
    banco.aplicarSaidas();
    return aceites;
  };

  // As duas filas que saem pelo WhatsApp de cada login.
  const RESGATE = {
    // Quem não tem acesso ao Resgate não vê a fila, então nada sai pelo WhatsApp dele.
    liberada: (u) => u.permissoes?.resgate !== "nenhum",
    config: (u) => banco.lerConfigResgate(u.id),
    proximo: (u) => banco.proximoResgate(u.id),
    enviados: (u, desde) => banco.contarResgatesEnviados(u.id, desde),
    obter: (id) => banco.obterResgate(id),
    marcar: (id, dados) => banco.marcarResgate(id, dados),
    incertos: (u, de, ate) => banco.enviosIncertos("resgates", u.id, de, ate),
  };
  // A Base de Clientes não tem texto padrão: sem mensagem escrita, nada sai. Quem perde o acesso à tela para de enviar.
  const BASE = {
    liberada: (u) => u.permissoes?.clientes !== "nenhum",
    config: (u) => { const c = banco.lerConfigBaseClientes(u.id); return { ...c, ativo: c.ativo && !!c.mensagem.trim() }; },
    proximo: (u) => banco.proximoBaseCliente(u.id, relogio()),
    enviados: (u, desde) => banco.contarBaseClientesEnviados(u.id, desde),
    obter: (id) => banco.obterBaseCliente(id),
    marcar: (id, dados) => banco.marcarBaseCliente(id, dados),
    incertos: (u, de, ate) => banco.enviosIncertos("base_clientes", u.id, de, ate),
  };
  // Com as duas filas cheias, elas se revezam: começa pela que não enviou por último.
  const filasDe = (u) => (ultimo.get(u.id)?.fila === RESGATE ? [BASE, RESGATE] : [RESGATE, BASE]);

  async function enviar(fila, r, usuario, cfg) {
    const texto = comAvisoDeSaida(montarMensagem(cfg.mensagem, { cliente: r.cliente, plano: r.plano, corretor: usuario.nome || usuario.login, empresa: usuario.empresa }), cfg.avisarSair);
    // Sai da fila antes de enviar: se o sistema parar no meio do envio, a mensagem fica para conferir e não sai outra vez.
    fila.marcar(r.id, { status: "incerto", enviadoEm: relogio().toISOString(), erro: CONFERINDO_ENVIO, mensagem: texto });
    let res;
    try {
      res = await evolution.enviarTexto(instanciaDoLogin(banco, usuario.id), numeroComPais(r.fone), texto);
    } catch {
      res = { ok: false, incerto: true };
    }
    if (res.incerto) return fila.obter(r.id);
    if (res.ok) return fila.marcar(r.id, { status: "enviado", enviadoEm: relogio().toISOString(), erro: "", mensagem: texto });
    const tentativas = r.tentativas + 1;
    // Não saiu: volta a data do envio anterior (na Base de Clientes, o mesmo cliente pode receber mais de uma mensagem).
    return fila.marcar(r.id, { status: res.semWhatsApp || tentativas >= MAX_TENTATIVAS ? "erro" : "pendente", enviadoEm: r.enviadoEm ?? null, tentativas, erro: res.erro || "Falha no envio.", mensagem: r.mensagem ?? "" });
  }

  // Envios sem confirmação: se a Evolution registrou a mensagem, fica como enviada; se não registrou, volta para a fila
  // uma vez. Na segunda, ou quando não dá para saber, fica para o vendedor conferir na conversa.
  const conferidos = new Map();
  async function conferirIncertos(agora) {
    if (!evolution?.mensagemSaiu) return;
    const antes = (ms) => new Date(agora.getTime() - ms).toISOString();
    for (const u of banco.listarUsuarios()) {
      if (!u.ativo) continue;
      for (const fila of [RESGATE, BASE]) {
        if (!fila.liberada(u)) continue;
        for (const r of fila.incertos(u, antes(CONFERIR_ATE), antes(CONFERIR_APOS))) {
          const passou = agora.getTime() - new Date(r.enviadoEm).getTime() >= DESISTIR_APOS;
          const chave = `${r.id} ${r.enviadoEm}`;
          // Sem resposta clara, pergunta de novo de hora em hora.
          if (agora.getTime() < (conferidos.get(chave) ?? 0)) continue;
          let saiu;
          try {
            saiu = await evolution.mensagemSaiu(instanciaDoLogin(banco, u.id), numeroComPais(r.fone), r.mensagem, r.enviadoEm);
          } catch {
            break; // Evolution fora do ar: tenta na próxima volta.
          }
          // O vendedor pode ter resolvido na tela enquanto a consulta era feita.
          const atual = fila.obter(r.id);
          if (atual?.status !== "incerto" || atual.enviadoEm !== r.enviadoEm) continue;
          if (saiu) fila.marcar(r.id, { status: "enviado", enviadoEm: r.enviadoEm, erro: "" });
          else if (passou && saiu === false && r.tentativas < 1) fila.marcar(r.id, { status: "pendente", enviadoEm: null, tentativas: r.tentativas + 1, erro: "A mensagem não saiu." });
          else if (passou) {
            conferidos.set(chave, agora.getTime() + 60 * MINUTO);
            fila.marcar(r.id, { status: "incerto", enviadoEm: r.enviadoEm, erro: ENVIO_INCERTO });
          }
        }
      }
    }
  }

  // Quem respondeu SAIR a uma mensagem automática não recebe mais nenhuma deste login. Qualquer outra resposta vira um
  // aviso, um por mensagem enviada. Só as respostas de quem já recebeu contam; a conversa em si não é guardada.
  const respostasVistas = new Set();
  async function lerRespostas(agora) {
    if (!evolution?.recebidas) return;
    for (const u of banco.listarUsuarios()) {
      if (!u.ativo || !banco.enviouAutomaticas(u.id)) continue;
      const desde = new Date(Math.max(agora.getTime() - 3 * DIA, new Date(banco.lidasAte(u.id) ?? 0).getTime() - 2 * MINUTO));
      let lidas;
      try {
        lidas = await evolution.recebidas(instanciaDoLogin(banco, u.id), desde, agora);
      } catch {
        continue; // Evolution fora do ar ou login sem conexão: lê na próxima volta, desde onde parou.
      }
      for (const m of lidas) {
        const chave = `${u.id} ${m.id}`;
        if (!pediuParaSair(m.texto)) {
          if (m.conteudo === false) continue;
          for (const fone of m.fones) {
            const quem = banco.anotarResposta(u.id, fone, m.em);
            if (quem) avisos?.respondeu(u.id, quem);
          }
          continue;
        }
        if (m.id && respostasVistas.has(chave)) continue;
        respostasVistas.add(chave);
        if (!m.fones.length) {
          avisos?.mandar(u.id, { tipo: "saiu", assunto: "Pedido para não receber mensagens", texto: "Um cliente respondeu SAIR, mas o WhatsApp não informou o número. Veja a conversa no celular e tire o cliente da fila." });
          continue;
        }
        for (const fone of m.fones) {
          const quem = banco.recebeuAutomatica(u.id, fone, m.em);
          if (quem && banco.marcarSaida(u.id, fone, m.em)) {
            avisos?.mandar(u.id, { tipo: "saiu", assunto: "Pedido para não receber mensagens", texto: `${String(quem.cliente).trim().split(/\s+/)[0] || "Um cliente"} pediu para não receber mais mensagens e saiu das filas.` });
          }
        }
      }
      banco.marcarLidasAte(u.id, agora.toISOString());
    }
  }

  // Uma volta: confere os envios sem confirmação, lê as respostas dos clientes, atualiza a lista e, no horário, envia no máximo uma mensagem por vendedor.
  async function rodada() {
    if (rodando) return;
    rodando = true;
    try {
      await coletarAosPoucos();
      const agora = relogio();
      await conferirIncertos(agora);
      await lerRespostas(agora);
      if (!evolution || !horaDeEnviar(agora)) return;
      for (const u of banco.listarUsuarios()) {
        if (!u.ativo) continue;
        let escolhida = null;
        for (const fila of filasDe(u)) {
          if (!fila.liberada(u)) continue;
          const cfg = fila.config(u);
          if (!cfg.ativo || !podeEnviar(u, cfg, agora)) continue;
          const r = fila.proximo(u);
          if (!r || fila.enviados(u, inicioDoDia(agora).toISOString()) >= cfg.limite) continue;
          escolhida = { fila, r, cfg };
          break;
        }
        if (!escolhida) continue;
        let estado;
        try {
          ({ estado } = await evolution.estado(instanciaDoLogin(banco, u.id)));
        } catch {
          continue;
        }
        if (estado !== "open") continue;
        await enviar(escolhida.fila, escolhida.r, u, escolhida.cfg);
        ultimo.set(u.id, { fila: escolhida.fila, em: agora.getTime(), sorteio: sorteio() });
      }
    } catch (e) {
      console.error("Resgate:", e.message);
    } finally {
      rodando = false;
    }
  }

  return {
    configurado: !!evolution,
    evolution,
    coletar,
    coletarAosPoucos,
    rodada,
    iniciar() {
      if (timer) return;
      timer = setInterval(rodada, VOLTA);
      timer.unref?.();
      setTimeout(rodada, 15_000).unref?.();
    },
    parar() {
      clearInterval(timer);
      timer = null;
    },
  };
}
