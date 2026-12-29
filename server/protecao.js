// Proteções de HTTP comuns às duas portas: cabeçalhos de segurança, recusa de envios feitos por outros sites
// e limite de pedidos por endereço. São camadas a mais: o login e as permissões continuam valendo em cada rota.
import { podar, redeDoPedido } from "./login.js";

const UM_ANO = 365 * 24 * 60 * 60;
export const eHttps = (req) => req.secure || String(req.get("x-forwarded-proto") || "").split(",")[0].trim() === "https";

// quadros: quem pode abrir a página dentro de uma moldura ("SAMEORIGIN" na tela do cotador, "DENY" nas propostas).
export function cabecalhosDeSeguranca({ quadros = "DENY" } = {}) {
  return (req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (!res.getHeader("X-Frame-Options")) res.setHeader("X-Frame-Options", quadros);
    if (!res.getHeader("Referrer-Policy")) res.setHeader("Referrer-Policy", "same-origin");
    // Nenhuma tela usa câmera, microfone, localização ou pagamento pelo navegador.
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()");
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
    // Pelo HTTPS, o navegador passa a recusar a versão sem criptografia deste endereço por um ano.
    if (eHttps(req)) res.setHeader("Strict-Transport-Security", `max-age=${UM_ANO}`);
    next();
  };
}

// Contra CSRF: além do cookie SameSite=Strict, um envio (POST, PUT, DELETE...) que o navegador marca como vindo de
// outro site é recusado. O navegador é quem preenche o Sec-Fetch-Site; proxies e programas que não o mandam passam.
export function recusarEnviosDeOutrosSites(req, res, next) {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return next();
  if (String(req.get("sec-fetch-site") || "").toLowerCase() !== "cross-site") return next();
  if (req.path.startsWith("/api/")) return res.status(403).json({ erro: "Pedido recusado: ele veio de outro site." });
  res.status(403).type("text").send("Pedido recusado: ele veio de outro site.");
}

// Quantas vezes cada chave (um endereço, um telefone, um link) apareceu na janela de tempo, contando esta. Fica só na memória.
export function contadorPorJanela({ janela, agora = Date.now }) {
  const contagem = new Map();
  return (chave) => {
    const t = agora();
    let c = contagem.get(chave);
    if (!c || t - c.desde >= janela) {
      podar(contagem, (x) => t - x.desde < janela, 50_000);
      c = { desde: t, n: 0 };
      contagem.set(chave, c);
    }
    c.n++;
    return c;
  };
}

// Limite de pedidos por endereço, numa janela de tempo. O próprio computador não tem limite, como no login; atrás de um
// proxy na mesma máquina, conta o endereço que ele informa (ver redeDoPedido). Os limites são folgados: um escritório inteiro pode chegar pelo mesmo endereço.
// de: conta por outra coisa, como o login, no lugar do endereço.
export function limitarPedidos({ max, janela = 60 * 1000, so = () => true, de = redeDoPedido, agora = Date.now }) {
  const contar = contadorPorJanela({ janela, agora });
  return (req, res, next) => {
    const quem = de(req);
    if (!quem || !so(req)) return next();
    const c = contar(quem);
    if (c.n <= max) return next();
    const espera = Math.max(1, Math.ceil((c.desde + janela - agora()) / 1000));
    res.setHeader("Retry-After", String(espera));
    const aviso = "Muitos pedidos seguidos deste endereço. Aguarde um minuto e tente de novo.";
    if (req.path.startsWith("/api/") || req.path.includes("/documentos/") || req.baseUrl.startsWith("/integracao")) return res.status(429).json({ erro: aviso });
    res.status(429).type("text").send(aviso);
  };
}
