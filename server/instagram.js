// Instagram profissional pela API oficial da Meta (Instagram API com login do Instagram).
// Cada login conecta as contas dele (comercial ou de criador de conteúdo) e publica a arte de um post como story.
// Limites da própria Meta: story publicado pelo sistema não leva adesivo de link nem legenda; imagem só JPEG (até 8 MB);
// vídeo MP4 ou MOV de 3 a 60 segundos. A Meta busca a arte por um endereço público (ver /instagram/arte/:chave).
// O token de cada conta fica no banco cifrado com uma chave tirada do segredo do aplicativo: sem o .env, ninguém o usa.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

export const ESCOPOS_INSTAGRAM = ["instagram_business_basic", "instagram_business_content_publish"];
export const MAX_IMAGEM_DO_STORY = 8 * 1024 * 1024;
const DIA = 24 * 60 * 60 * 1000;
// Renova quando faltam menos de 20 dias (o token vale 60, e a Meta só renova depois de 24 horas).
const RENOVAR_ANTES = 20 * DIA;
// A Meta pede para olhar o andamento uma vez por minuto, por até 5 minutos; o vídeo pode demorar um pouco mais.
const ESPERAS = [5_000, 60_000, 60_000, 60_000, 60_000, 60_000, 60_000, 60_000];
const VALIDADE_DA_ARTE = 60 * 60 * 1000;

export class ErroInstagram extends Error {}

// Mensagem da Meta em português, quando é um caso conhecido; senão, a dela.
function explicar(erro) {
  const e = erro?.error ?? erro ?? {};
  const codigo = Number(e.code), sub = Number(e.error_subcode);
  if (codigo === 190) return "O acesso a esta conta venceu ou foi retirado. Conecte a conta de novo.";
  if (codigo === 4 || codigo === 9 || codigo === 32 || sub === 2207042) return "A conta chegou ao limite de publicações do Instagram nas últimas 24 horas. Tente mais tarde.";
  if (codigo === 10 || codigo === 200) return "A conta não deu permissão para publicar. Conecte a conta de novo e aceite a permissão de publicar conteúdo.";
  if (sub === 2207026) return "O Instagram recusou o vídeo: ele precisa ter de 3 a 60 segundos, em MP4 ou MOV.";
  if (sub === 2207004 || sub === 2207005) return "O Instagram não conseguiu baixar a arte. Confira se o link da internet do sistema está funcionando.";
  const texto = e.error_user_msg || e.message || "";
  return texto ? `O Instagram recusou: ${texto}` : "O Instagram não respondeu como esperado. Tente de novo em alguns minutos.";
}

export function criarInstagram({ banco, env = process.env, linkPublico = () => ({ estado: "indisponivel", url: null }), avisos = null,
  buscar = (...a) => globalThis.fetch(...a), agendar = (fn, ms) => setTimeout(fn, ms).unref?.(), agora = () => Date.now() } = {}) {
  const appId = String(env.INSTAGRAM_APP_ID ?? "").trim(), segredo = String(env.INSTAGRAM_APP_SECRET ?? "").trim();
  const versao = String(env.INSTAGRAM_API_VERSAO ?? "").trim() || "v27.0";
  const GRAPH = "https://graph.instagram.com", configurado = !!(appId && segredo);
  const chave = createHash("sha256").update(`cotador-instagram|${segredo}`).digest();
  // Artes à espera da Meta: chave do endereço -> { dados, tipo, ate }. Ficam só na memória, por até 1 hora.
  const artes = new Map();

  const cifrar = (texto) => {
    const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", chave, iv);
    const dados = Buffer.concat([c.update(texto, "utf8"), c.final()]);
    return [iv, c.getAuthTag(), dados].map((b) => b.toString("base64url")).join(".");
  };
  const decifrar = (guardado) => {
    try {
      const [iv, tag, dados] = String(guardado).split(".").map((p) => Buffer.from(p, "base64url"));
      const d = createDecipheriv("aes-256-gcm", chave, iv);
      d.setAuthTag(tag);
      return Buffer.concat([d.update(dados), d.final()]).toString("utf8");
    } catch {
      return null;
    }
  };

  const endereco = () => {
    const { estado, url } = linkPublico();
    return estado === "ativo" && url ? String(url).replace(/\/$/, "") : "";
  };
  const enderecoDeRetorno = () => (endereco() ? `${endereco()}/instagram/retorno` : "");
  // A Meta só aceita endereço com HTTPS, e precisa alcançar o sistema pela internet.
  const pronto = () => configurado && endereco().startsWith("https://");

  async function chamar(url, { metodo = "GET", campos = null } = {}) {
    let r;
    try {
      r = await buscar(url, metodo === "GET" ? {} : { method: metodo, headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(campos).toString() });
    } catch {
      throw new ErroInstagram("Não consegui falar com o Instagram. Confira a internet do servidor e tente de novo.");
    }
    const corpo = await r.json().catch(() => null);
    if (!r.ok || corpo?.error) throw new ErroInstagram(explicar(corpo));
    return corpo ?? {};
  }
  const consulta = (caminho, params) => `${GRAPH}/${caminho}?${new URLSearchParams(params)}`;

  function situacao() {
    return {
      configurado, pronto: pronto(), enderecoDeRetorno: enderecoDeRetorno(),
      motivo: !configurado ? "O administrador ainda não colocou o código e o segredo do aplicativo da Meta (INSTAGRAM_APP_ID e INSTAGRAM_APP_SECRET) no arquivo .env do servidor."
        : !endereco() ? "O link da internet do sistema não está ligado: a Meta precisa alcançar o sistema para conectar a conta e buscar a arte."
          : !endereco().startsWith("https://") ? "O link da internet do sistema precisa ser HTTPS para a Meta aceitar." : "",
    };
  }

  // Endereço da tela de autorização do Instagram, com o código de segurança desta tentativa.
  function enderecoDeAutorizacao(usuarioId) {
    if (!pronto()) throw new ErroInstagram(situacao().motivo);
    const estado = banco.criarConexaoInstagram(usuarioId);
    return `https://www.instagram.com/oauth/authorize?${new URLSearchParams({ client_id: appId, redirect_uri: enderecoDeRetorno(), response_type: "code", scope: ESCOPOS_INSTAGRAM.join(","), state: estado })}`;
  }

  // Volta da tela do Instagram: troca o código pelo token de 60 dias e guarda a conta de quem começou a conexão.
  async function concluirConexao({ code, state, error }) {
    const usuarioId = banco.usarConexaoInstagram(state);
    if (!usuarioId) throw new ErroInstagram("Este pedido de conexão venceu ou já foi usado. Volte ao cotador e clique em Conectar conta de novo.");
    if (error) throw new ErroInstagram("A conexão foi cancelada no Instagram. Nada foi alterado.");
    if (!code) throw new ErroInstagram("O Instagram não mandou a autorização. Tente de novo.");
    const curto = await chamar("https://api.instagram.com/oauth/access_token", { metodo: "POST", campos: {
      client_id: appId, client_secret: segredo, grant_type: "authorization_code", redirect_uri: enderecoDeRetorno(), code: String(code).replace(/#_$/, ""),
    } });
    const dadosCurto = Array.isArray(curto.data) ? curto.data[0] : curto;
    const permissoes = String(dadosCurto?.permissions ?? "");
    if (permissoes && !permissoes.includes("instagram_business_content_publish")) {
      throw new ErroInstagram("A permissão de publicar conteúdo não foi aceita. Conecte de novo e deixe essa permissão marcada.");
    }
    const longo = await chamar(consulta("access_token", { grant_type: "ig_exchange_token", client_secret: segredo, access_token: dadosCurto.access_token }));
    const eu = await chamar(consulta(`${versao}/me`, { fields: "user_id,username,account_type", access_token: longo.access_token }));
    const dadosEu = Array.isArray(eu.data) ? eu.data[0] : eu;
    const conta = banco.gravarContaInstagram(usuarioId, {
      igId: String(dadosEu.user_id ?? dadosEu.id ?? dadosCurto.user_id), username: String(dadosEu.username ?? ""), tipo: String(dadosEu.account_type ?? ""),
      token: cifrar(longo.access_token), expiraEm: new Date(agora() + (Number(longo.expires_in) || 60 * 24 * 3600) * 1000).toISOString(),
    });
    return conta;
  }

  // Token da conta para usar agora: renova antes, se estiver perto de vencer.
  async function tokenDa(conta) {
    const token = decifrar(conta.token);
    if (!token) throw new ErroInstagram(`Não deu para usar o acesso de @${conta.username} (o segredo do aplicativo mudou?). Conecte a conta de novo.`);
    if (Date.parse(conta.expiraEm) <= agora()) throw new ErroInstagram(`O acesso a @${conta.username} venceu. Conecte a conta de novo.`);
    if (Date.parse(conta.expiraEm) - agora() < RENOVAR_ANTES && agora() - Date.parse(conta.renovadoEm) > DIA) {
      try {
        const novo = await chamar(consulta("refresh_access_token", { grant_type: "ig_refresh_token", access_token: token }));
        banco.renovarTokenInstagram(conta.id, cifrar(novo.access_token), new Date(agora() + (Number(novo.expires_in) || 60 * 24 * 3600) * 1000).toISOString());
        return novo.access_token;
      } catch (e) {
        console.error(`Instagram: não deu para renovar o acesso de @${conta.username}.`, e.message);
      }
    }
    return token;
  }

  // Renova sozinho, de tempos em tempos, as contas perto de vencer (mesmo que ninguém publique).
  async function renovarContas() {
    if (!configurado) return;
    for (const conta of banco.listarContasInstagram()) {
      if (Date.parse(conta.expiraEm) > agora() && Date.parse(conta.expiraEm) - agora() < RENOVAR_ANTES) await tokenDa(conta).catch(() => {});
    }
  }

  /* ---------- publicar o story ---------- */
  function guardarArte(dados, tipo) {
    for (const [k, a] of artes) if (a.ate < agora()) artes.delete(k);
    const chaveDaArte = randomBytes(24).toString("base64url");
    artes.set(chaveDaArte, { dados, tipo, ate: agora() + VALIDADE_DA_ARTE });
    return chaveDaArte;
  }
  const arte = (chaveDaArte) => {
    const a = artes.get(String(chaveDaArte));
    return a && a.ate >= agora() ? a : null;
  };

  const terminar = (pub, mudar) => {
    const final = banco.alterarPublicacaoInstagram(pub.id, mudar);
    if (pub.chaveDaArte) artes.delete(pub.chaveDaArte);
    if (avisos && final) {
      const texto = final.situacao === "publicado" ? `O story foi publicado em @${final.username}.` : `O story não foi publicado em @${final.username}. ${final.erro}`;
      avisos.mandar(final.usuarioId, { tipo: "story", alvo: final.postId, soNoSino: true, texto });
    }
    return final;
  };

  // Confere o andamento na Meta até poder publicar. Cada volta é agendada: a tela não fica esperando.
  async function acompanhar(pub) {
    const atual = banco.obterPublicacaoInstagram(pub.id);
    if (!atual || !["enviando", "processando"].includes(atual.situacao)) return;
    const conta = banco.obterContaInstagram(atual.contaId);
    try {
      if (!conta) throw new ErroInstagram("A conta foi desconectada antes de o story sair.");
      const token = await tokenDa(conta);
      const { status_code: estado } = await chamar(consulta(`${versao}/${atual.containerId}`, { fields: "status_code", access_token: token }));
      if (estado === "FINISHED") {
        const feito = await chamar(`${GRAPH}/${versao}/${conta.igId}/media_publish`, { metodo: "POST", campos: { creation_id: atual.containerId, access_token: token } });
        return terminar(pub, { situacao: "publicado", mediaId: String(feito.id ?? ""), publicadoEm: new Date(agora()).toISOString(), erro: "" });
      }
      if (estado === "PUBLISHED") return terminar(pub, { situacao: "publicado", publicadoEm: new Date(agora()).toISOString(), erro: "" });
      if (estado === "ERROR" || estado === "EXPIRED") throw new ErroInstagram("O Instagram não conseguiu preparar a arte. Confira o formato (imagem JPG, ou vídeo MP4/MOV de 3 a 60 segundos) e tente de novo.");
      const tentativas = atual.tentativas + 1;
      if (tentativas >= ESPERAS.length) throw new ErroInstagram("O Instagram demorou demais para preparar a arte. Tente de novo.");
      banco.alterarPublicacaoInstagram(pub.id, { tentativas });
      agendar(() => acompanhar(pub), ESPERAS[tentativas]);
    } catch (e) {
      if (!(e instanceof ErroInstagram)) console.error("Instagram: falha ao acompanhar a publicação.", e);
      terminar(pub, { situacao: "erro", erro: e instanceof ErroInstagram ? e.message : "Erro inesperado ao publicar. Tente de novo." });
    }
  }

  // Começa a publicação e devolve na hora; o resto segue sozinho e termina com um aviso no sino.
  async function publicarStory({ usuarioId, postId, conta, dados, tipo }) {
    if (!pronto()) throw new ErroInstagram(situacao().motivo);
    const video = tipo.startsWith("video/");
    if (!video && tipo !== "image/jpeg") throw new ErroInstagram("O Instagram só aceita imagem JPG no story.");
    if (!video && dados.length > MAX_IMAGEM_DO_STORY) throw new ErroInstagram("A imagem passa de 8 MB, o limite do Instagram para story.");
    const pub = { ...banco.criarPublicacaoInstagram({ postId, conta, usuarioId }) };
    pub.chaveDaArte = guardarArte(dados, tipo);
    const urlDaArte = `${endereco()}/instagram/arte/${pub.chaveDaArte}${video ? ".mp4" : ".jpg"}`;
    try {
      const token = await tokenDa(conta);
      const criado = await chamar(`${GRAPH}/${versao}/${conta.igId}/media`, { metodo: "POST", campos: {
        media_type: "STORIES", [video ? "video_url" : "image_url"]: urlDaArte, access_token: token,
      } });
      banco.alterarPublicacaoInstagram(pub.id, { situacao: "processando", containerId: String(criado.id ?? "") });
      agendar(() => acompanhar(pub), ESPERAS[0]);
      return banco.obterPublicacaoInstagram(pub.id);
    } catch (e) {
      return terminar(pub, { situacao: "erro", erro: e instanceof ErroInstagram ? e.message : "Erro inesperado ao publicar. Tente de novo." });
    }
  }

  // Ao ligar o sistema: o que ficou no meio volta a ser acompanhado; o que nem chegou à Meta (a arte ficava na memória) falha.
  function iniciar() {
    for (const pub of banco.publicacoesInstagramPendentes()) {
      if (pub.containerId) agendar(() => acompanhar(pub), ESPERAS[0]);
      else terminar(pub, { situacao: "erro", erro: "O sistema reiniciou antes de enviar a arte ao Instagram. Publique de novo." });
    }
    if (!configurado) return;
    renovarContas();
    setInterval(() => renovarContas(), 6 * 60 * 60 * 1000).unref();
  }

  return { configurado, situacao, enderecoDeAutorizacao, concluirConexao, publicarStory, arte, iniciar, renovarContas, acompanhar };
}
