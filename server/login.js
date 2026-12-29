// Login da tela do cotador. Os usuários ficam no banco. O .env só cria o primeiro administrador
// e redefine a senha dele quando ela for esquecida.
import express from "express";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import { networkInterfaces } from "node:os";
import { conferirSenhaSemTravar, gerarHash, gerarHashSemTravar } from "./senhas.js";
import { problemaNaSenha } from "./senha-forte.js";
import { esc } from "../public/js/html.js";
import { lerJson } from "./json.js";
import { readFileSync } from "node:fs";

// Limite absoluto de uma sessão, mesmo com uso contínuo.
const DURACAO_SESSAO = 12 * 60 * 60 * 1000;
// Sem nenhuma ação de quem usa (clique, digitação, troca de tela, pesquisa) por 5 horas, a sessão cai.
export const LIMITE_INATIVIDADE = 5 * 60 * 60 * 1000;
// Cada aba aberta dá sinal a cada minuto, mesmo escondida. Sem sinal de nenhuma aba por 30 minutos (abas fechadas
// sem o aviso chegar, navegador travado, celular com o navegador parado), a sessão cai.
export const LIMITE_SEM_ABA = 30 * 60 * 1000;
// Ao fechar uma aba, o navegador avisa o servidor. Se em 20 segundos nenhuma outra aba (nem a mesma página,
// ao recarregar) der sinal, a sessão cai.
export const ESPERA_FECHAMENTO = 20 * 1000;
// Pedidos que a tela faz sozinha (conferências periódicas) vêm com este cabeçalho e não contam como ação de quem usa.
export const CABECALHO_AUTOMATICO = "x-cotador-automatico";
// De quem a tela acha que é a visão aberta: o id da pessoa, ou "-" na própria conta (ver "Ver como outro usuário").
const CABECALHO_VISAO = "x-cotador-visao";
// "Ver como" em somente leitura: além das consultas, só passa o que cuida da sessão e da própria visão, e a imagem da
// proposta, que não grava nada.
const PASSA_NA_LEITURA = /^\/api\/(sessao\/.*|ver-como(\/alteracoes)?|propostas\/previa)$/;
// E isto não muda nem com as alterações liberadas: senha, chave do Muse, logins, backup e o próprio sistema são só da conta de cada um.
const SO_NA_PROPRIA_CONTA = /^\/api\/(eu\/senha|integracao|usuarios|backup|restaurar|sistema)(\/|$)/i;
// Motivos do fim de uma sessão e o aviso de cada um na tela de login. O motivo também vai no endereço
// (/login?motivo=inatividade), para o aviso não se perder; o texto é sempre o daqui.
export const AVISOS_DO_FIM = {
  inatividade: "Sua sessão foi encerrada por inatividade. Faça login novamente para continuar.",
  fechado: "Sua sessão foi encerrada porque o sistema foi fechado. Faça login novamente para continuar.",
  limite: "Sua sessão chegou ao limite de 12 horas. Faça login novamente para continuar.",
  outro: "Este login entrou em outro dispositivo, por isso este acesso foi encerrado. Cada login é de uso individual.",
};
export const AVISO_INATIVIDADE = AVISOS_DO_FIM.inatividade;
const MAX_FALHAS = 5, ESPERA_FALHAS = 60 * 1000;
const DURACAO_RECUPERACAO = 60 * 60 * 1000, INTERVALO_RECUPERACAO = 60 * 1000;
const COOKIE = "cotador_sessao";
// O pedido veio de um navegador com o sistema aberto? Só para a página da proposta não contar o corretor como cliente: não dá acesso a nada.
export const estaNoSistema = (req) => new RegExp(`(?:^|;\\s*)${COOKIE}=[\\w-]+`).test(String(req.headers.cookie || ""));
// O ícone vai dentro da própria página: antes do login só as fontes ficam livres.
const ICONE = `data:image/png;base64,${readFileSync(new URL("../public/img/icone-cotador.png", import.meta.url)).toString("base64")}`;
// O logo do HubSaúde, com o nome do sistema, no alto da tela de entrada.
const LOGO = `data:image/webp;base64,${readFileSync(new URL("../public/img/logo-hubsaude.webp", import.meta.url)).toString("base64")}`;

const resumoDoToken = (token) => createHash("sha256").update(String(token)).digest("hex");
// Com muitas entradas, saem só as que já não valem: limpar tudo zeraria os bloqueios de quem errou a senha.
export function podar(mapa, aindaVale, maximo = 1000) {
  if (mapa.size <= maximo) return;
  for (const [chave, valor] of mapa) if (!aindaVale(valor)) mapa.delete(chave);
  // Se ainda passar do limite, saem as mais antigas (o Map guarda a ordem de entrada).
  for (const chave of mapa.keys()) { if (mapa.size <= maximo) break; mapa.delete(chave); }
}
// Erros de senha, contados de três jeitos:
// - o login em cada endereço: 5 erros e quem errou espera 1 minuto. Errar a senha de outra pessoa trava só o
//   endereço de quem errou, não a conta dela;
// - o endereço, em qualquer login: 20 erros, sem 10 minutos de pausa entre eles, e ele espera 10 minutos (quem tenta
//   vários logins);
// - o login, somando todos os endereços: 30 erros, também sem 10 minutos de pausa, e ele espera 1 minuto (tentativas
//   espalhadas por vários endereços).
// O aparelho em que a pessoa já entrou (ver "aparelho conhecido") tem contagem só dele e ignora as três acima: quem erra
// a senha dela de propósito, de um ou de vários endereços, não a deixa de fora. Nele valem 5 erros (espera 1 minuto) e
// 20 erros (espera 10 minutos).
// O endereço local sem outra indicação (o próprio computador) não tem limite próprio.
const MAX_FALHAS_DO_ENDERECO = 20, ESPERA_ENDERECO = 10 * 60 * 1000;
const MAX_FALHAS_DO_LOGIN = 30, JANELA_FALHAS = 10 * 60 * 1000;
const semPrefixo = (ip) => String(ip ?? "").trim().replace(/^::ffff:(?=\d+\.)/i, "");
// Os endereços desta máquina: só um programa daqui (o proxy do HTTPS, como o Caddy) chega por eles.
let daMaquina = { em: -Infinity, ips: new Set() };
const eDaMaquina = (ip) => {
  if (/^127\./.test(ip) || ip === "::1") return true;
  if (Date.now() - daMaquina.em > 60_000) {
    daMaquina = { em: Date.now(), ips: new Set(Object.values(networkInterfaces()).flat().map((i) => i.address)) };
  }
  return daMaquina.ips.has(ip);
};
// De onde veio o pedido. Atrás de um proxy nesta máquina, todos chegam com o endereço dela, e o verdadeiro vem no
// X-Forwarded-For. Vale só o último da lista, que é o que o proxy viu: os anteriores quem manda o pedido pode inventar.
// De fora da máquina, o cabeçalho é ignorado. "" = o próprio computador.
export const enderecoDoPedido = (req) => {
  const ip = semPrefixo(req.socket?.remoteAddress);
  if (!ip || !eDaMaquina(ip)) return ip;
  const ultimo = semPrefixo(String(req.headers?.["x-forwarded-for"] ?? "").split(",").pop()).replace(/^(\d+(?:\.\d+){3}):\d+$/, "$1");
  return isIP(ultimo) && !eDaMaquina(ultimo) ? ultimo : "";
};

// O mesmo endereço, para os limites de pedidos. Quem usa IPv6 recebe uma rede inteira (/64) e troca de endereço à vontade: a
// rede toda conta como um endereço só.
export function redeDoPedido(req) {
  const ip = enderecoDoPedido(req);
  if (isIP(ip) !== 6) return ip;
  const [antes, depois] = ip.split("%")[0].split("::"), a = antes ? antes.split(":") : [], d = depois ? depois.split(":") : [];
  const grupos = depois === undefined ? a : [...a, ...Array(Math.max(0, 8 - a.length - d.length)).fill("0"), ...d];
  return `${grupos.slice(0, 4).map((g) => g.toLowerCase().replace(/^0+(?=.)/, "")).join(":")}::/64`;
}

export function contadorDeFalhas(agora = Date.now) {
  const falhas = new Map();
  const regras = (login, ip, aparelho) => aparelho ? [
    { chave: `l\n${login}\naparelho ${aparelho}`, max: MAX_FALHAS, espera: ESPERA_FALHAS, janela: Infinity },
    { chave: `l\n${login}\naparelho ${aparelho} total`, max: MAX_FALHAS_DO_ENDERECO, espera: ESPERA_ENDERECO, janela: JANELA_FALHAS },
  ] : [
    { chave: `l\n${login}\n${ip}`, max: MAX_FALHAS, espera: ESPERA_FALHAS, janela: Infinity },
    { chave: `t\n${login}`, max: MAX_FALHAS_DO_LOGIN, espera: ESPERA_FALHAS, janela: JANELA_FALHAS },
    ...(ip ? [{ chave: `i\n${ip}`, max: MAX_FALHAS_DO_ENDERECO, espera: ESPERA_ENDERECO, janela: JANELA_FALHAS }] : []),
  ];
  return {
    // Até quando a entrada fica travada (0 = livre). aparelho: o código do aparelho conhecido desse login, se for um.
    travadoAte(login, ip, aparelho = "") {
      const t = agora();
      return Math.max(0, ...regras(login, ip, aparelho).map((r) => falhas.get(r.chave)?.ate ?? 0).filter((ate) => ate > t));
    },
    falhou(login, ip, aparelho = "") {
      const t = agora();
      // Ficam os bloqueados e quem errou nos últimos 10 minutos: encher a lista de logins falsos não zera a contagem de ninguém.
      podar(falhas, (f) => f.ate > t || t - f.em < JANELA_FALHAS, 10_000);
      for (const r of regras(login, ip, aparelho)) {
        const f = falhas.get(r.chave) ?? { n: 0, ate: 0, em: t };
        if (t - f.em >= r.janela) f.n = 0;
        f.n++;
        f.em = t;
        if (f.n >= r.max) { f.ate = t + r.espera; f.n = 0; }
        falhas.set(r.chave, f);
      }
    },
    acertou(login, ip, aparelho = "") {
      // No aparelho conhecido, os erros dos outros endereços continuam contando para eles.
      if (aparelho) return regras(login, ip, aparelho).forEach((r) => falhas.delete(r.chave));
      falhas.delete(`l\n${login}\n${ip}`);
      falhas.delete(`t\n${login}`);
    },
    // Senha nova: os erros com a senha antiga deixam de valer em todos os endereços.
    esquecerLogin(login) {
      for (const chave of falhas.keys()) if (chave.startsWith(`l\n${login}\n`) || chave === `t\n${login}`) falhas.delete(chave);
    },
  };
}

// Pelo HTTPS (direto ou atrás de um proxy), o cookie da sessão só viaja criptografado.
const seguro = (req) => (req.secure || String(req.get("x-forwarded-proto") || "").split(",")[0].trim() === "https" ? "; Secure" : "");

function pagina(aviso = "", podeEntrar = true, sucesso = "") {
  return casca("Entrar no HubSaúde", "Entrar", `<p>Entre com o seu login e senha.</p>
  ${sucesso ? `<div class="aviso ok" role="status">${esc(sucesso)}</div>` : ""}
  ${aviso ? `<div class="aviso" role="alert">${esc(aviso)}</div>` : ""}
  ${podeEntrar ? `<form method="post" action="/login">
    <label>Login<input name="usuario" autocomplete="username" autocapitalize="none" autofocus required></label>
    <label>Senha<input name="senha" type="password" autocomplete="current-password" required></label>
    <button type="submit">Entrar</button>
  </form>
  <a class="link" href="/login/recuperar">Esqueci minha senha</a>` : ""}`);
}

function paginaRecuperar(aviso = "", sucesso = "", disponivel = true) {
  return casca("Recuperar senha", "Recuperar senha", `<p>Informe o e-mail cadastrado para receber o link de uma nova senha.</p>
  ${sucesso ? `<div class="aviso ok" role="status">${esc(sucesso)}</div>` : ""}
  ${aviso ? `<div class="aviso" role="alert">${esc(aviso)}</div>` : ""}
  ${disponivel && !sucesso ? `<form method="post" action="/login/recuperar">
    <label>E-mail<input name="email" type="email" autocomplete="email" autocapitalize="none" autofocus required></label>
    <button type="submit">Enviar link</button>
  </form>` : ""}
  <a class="link" href="/login">Voltar para o login</a>`);
}

function paginaRedefinir(token, aviso = "") {
  return casca("Nova senha", "Nova senha", `<p>Escolha a nova senha, com 8 caracteres ou mais. Não use sequências, datas nem o seu login.</p>
  ${aviso ? `<div class="aviso" role="alert">${esc(aviso)}</div>` : ""}
  <form method="post" action="/login/redefinir">
    <input type="hidden" name="token" value="${esc(token)}">
    <label>Nova senha<input name="senha" type="password" autocomplete="new-password" minlength="8" autofocus required></label>
    <label>Repita a nova senha<input name="repete" type="password" autocomplete="new-password" minlength="8" required></label>
    <button type="submit">Salvar nova senha</button>
  </form>
  <a class="link" href="/login">Voltar para o login</a>`);
}

// Botão de mostrar a senha: sem ele a tela funciona igual.
const SCRIPT_SENHA = `document.querySelectorAll('input[type="password"]').forEach((campo) => {
  const caixa = document.createElement("span"); caixa.className = "campo";
  campo.replaceWith(caixa); caixa.append(campo);
  const botao = document.createElement("button"); botao.type = "button"; botao.className = "ver";
  botao.innerHTML = '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.8"/></svg>';
  const rotulo = () => { const t = campo.type === "password" ? "Mostrar a senha" : "Esconder a senha"; botao.setAttribute("aria-label", t); botao.title = t; };
  botao.onclick = () => { campo.type = campo.type === "password" ? "text" : "password"; rotulo(); campo.focus(); };
  rotulo(); caixa.append(botao);
});`;

const LIVRES_SEM_LOGIN = new Set(["/manifest.webmanifest", "/img/apple-touch-icon.png", "/img/icone-app-192.png", "/img/icone-app-512.png", "/img/icone-app-maskable-512.png"]);

function casca(titulo, chamada, corpo) {
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${esc(titulo)}</title>
<link rel="icon" type="image/png" href="${ICONE}">
<link rel="apple-touch-icon" href="/img/apple-touch-icon.png">
<link rel="manifest" href="/manifest.webmanifest">
<meta name="apple-mobile-web-app-title" content="HubSaúde">
<meta name="theme-color" content="#0b5a45">
<style>
@font-face{font-family:Figtree;font-weight:300 900;font-display:swap;src:url(/fonts/figtree-latin-wght-normal.woff2) format("woff2")}
@font-face{font-family:"Bricolage Grotesque";font-weight:200 800;font-display:swap;src:url(/fonts/bricolage-grotesque-latin-wght-normal.woff2) format("woff2")}
*{box-sizing:border-box}
:root{--bg:#f5f6f8;--surface:#fff;--ink:#111827;--muted:#5f6878;--line:#e5e7eb;--line-forte:#d5dae1;--accent:#0f9d4f;--pine:#0b5a45;--soft:#e2f4e9;color-scheme:light}
@media (prefers-color-scheme:dark){:root{--bg:#0d1014;--surface:#171b21;--ink:#eef1f4;--muted:#a9b2bd;--line:#2d343d;--line-forte:#3b434e;--accent:#27c06c;--pine:#7fd8ad;--soft:#15372a;color-scheme:dark}}
body{margin:0;min-height:100vh;background:var(--surface);color:var(--ink);font-family:Figtree,system-ui,sans-serif;-webkit-font-smoothing:antialiased}
.tela{display:grid;grid-template-columns:clamp(400px,34vw,580px) minmax(0,1fr);min-height:100vh}
.lado{position:relative;display:flex;flex-direction:column;justify-content:space-between;gap:32px;padding:40px clamp(28px,5vw,72px);overflow:hidden;background:linear-gradient(155deg,#0b5a45 0%,#0d6b51 55%,#0f9d4f 130%);color:#fff}
.lado::after{content:"";position:absolute;right:-140px;bottom:-140px;width:420px;height:420px;border-radius:50%;border:70px solid rgba(255,255,255,.06);pointer-events:none}
.voltar{display:inline-flex;align-items:center;gap:8px;font-size:14px;font-weight:650;color:#fff;opacity:.92;text-decoration:none}
.voltar:hover{opacity:1;text-decoration:underline;text-underline-offset:3px}
.lado h1{margin:0 0 10px;font-family:"Bricolage Grotesque",Figtree,sans-serif;font-size:clamp(30px,3.4vw,46px);line-height:1.05;font-weight:750;letter-spacing:-.025em}
.lado p{margin:0;max-width:440px;font-size:16px;line-height:1.55;color:rgba(255,255,255,.86)}
.lado ul{list-style:none;margin:26px 0 0;padding:0;display:grid;gap:12px}
.lado li{display:flex;align-items:center;gap:10px;font-size:15px;font-weight:600}
.lado li span{display:grid;place-items:center;width:28px;height:28px;border-radius:50%;background:rgba(255,255,255,.14);flex:none}
.lado small{position:relative;z-index:1;font-size:13px;color:rgba(255,255,255,.7)}
.forma{display:flex;align-items:center;justify-content:center;padding:40px 24px;background:var(--surface)}
.caixa{width:100%;max-width:380px}
.marca{display:flex;justify-content:center;margin:0 0 22px}
.marca img{display:block;width:190px;max-width:60%;height:auto}
@media (prefers-color-scheme:dark){.marca img{box-sizing:content-box;padding:12px 16px;border-radius:14px;background:#fff}}
h2{margin:0;font-family:"Bricolage Grotesque",Figtree,sans-serif;font-size:30px;font-weight:750;letter-spacing:-.025em;text-align:center}
.caixa>p{margin:6px 0 26px;font-size:15px;line-height:1.5;color:var(--muted);text-align:center}
label{display:block;margin-bottom:16px;font-size:13px;font-weight:650}
.campo{position:relative;display:block}
input{display:block;width:100%;min-height:46px;margin-top:6px;padding:0 13px;border:1px solid var(--line-forte);border-radius:11px;background:var(--surface);color:var(--ink);font:inherit;font-size:15px;transition:border-color .15s,box-shadow .15s}
.campo input{padding-right:46px}
input:hover{border-color:color-mix(in srgb,var(--ink) 30%,var(--line-forte))}
input:focus-visible{outline:none;border-color:var(--accent);box-shadow:0 0 0 4px color-mix(in srgb,var(--accent) 20%,transparent)}
.ver{position:absolute;right:5px;top:calc(50% + 3px);transform:translateY(-50%);display:grid;place-items:center;width:36px;height:36px;padding:0;border:0;border-radius:8px;background:none;color:var(--muted);cursor:pointer}
.ver:hover{background:var(--soft);color:var(--pine)}
.ver:focus-visible{outline:3px solid color-mix(in srgb,var(--accent) 45%,transparent);outline-offset:1px}
button[type=submit]{display:block;width:100%;min-height:46px;margin-top:6px;border:0;border-radius:11px;background:var(--accent);color:#fff;font:inherit;font-size:15.5px;font-weight:750;cursor:pointer;box-shadow:0 1px 2px color-mix(in srgb,var(--accent) 35%,transparent),inset 0 1px 0 rgba(255,255,255,.14);transition:filter .15s}
button[type=submit]:hover{filter:brightness(.93)}
button[type=submit]:focus-visible{outline:none;box-shadow:0 0 0 4px color-mix(in srgb,var(--accent) 25%,transparent)}
.aviso{margin:0 0 16px;padding:10px 12px;border:1px solid #f5c2c0;border-radius:10px;background:#fdeceb;color:#8f1f1a;font-size:13.5px}
.aviso.ok{border-color:#b7e4c7;background:#e2f4e9;color:#0b5a45}
.link{display:block;margin-top:22px;text-align:center;font-size:13.5px;font-weight:650;color:var(--pine);text-decoration:none}
.link:hover{text-decoration:underline;text-underline-offset:3px}
.voltar:focus-visible,.link:focus-visible{outline:3px solid color-mix(in srgb,var(--accent) 45%,transparent);outline-offset:2px;border-radius:4px}
@media (max-width:900px){.tela{grid-template-columns:1fr;grid-template-rows:auto 1fr}.lado{gap:18px;padding:22px 20px 26px}.lado ul,.lado small,.lado::after{display:none}.lado h1{font-size:28px;margin-top:4px}.lado p{font-size:14.5px}.forma{align-items:flex-start;padding:28px 20px 40px}.marca img{width:150px}h2{font-size:27px}}
</style>
</head>
<body>
<div class="tela">
<section class="lado">
  <div>
    <a class="voltar" href="/"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5M11 18l-6-6 6-6"/></svg>Voltar para o site</a>
    <div style="margin-top:clamp(18px,6vh,64px)">
      <h1>Área do corretor</h1>
      <p>Monte a cotação, envie a proposta pelo WhatsApp e acompanhe cada cliente num lugar só.</p>
      <ul>
        <li><span><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 4.5 4.5L19 7"/></svg></span>Cotação pronta em poucos cliques</li>
        <li><span><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 4.5 4.5L19 7"/></svg></span>Aceites, contratos e comissões em dia</li>
      </ul>
    </div>
  </div>
  <small>HubSaúde · cotação de planos de saúde</small>
</section>
<main class="forma"><div class="caixa">
  <div class="marca"><img src="${LOGO}" alt="HubSaúde: cotação de planos de saúde" width="440" height="391"></div>
  <h2>${esc(chamada)}</h2>
  ${corpo}
</div></main>
</div>
<script src="/login/senha.js" defer></script>
</body>
</html>`;
}

// sessoesEm: com um nome, as sessões abertas ficam guardadas no banco e continuam valendo depois de reiniciar o cotador.
export function criarLogin(env, banco, { enviarEmail = null, urlBase = () => null, agora = Date.now, sessoesEm = "" } = {}) {
  const usuarioEnv = () => (env.LOGIN_USUARIO || "").trim();
  const senhaEnv = () => (env.LOGIN_SENHA || "").trim();
  const sessoes = new Map(), falhas = contadorDeFalhas();
  // Sessões encerradas pelo servidor (o mesmo login entrou em outro lugar, inatividade, sistema fechado):
  // a tela de login explica o motivo a quem caiu, uma vez só.
  const encerradas = new Map();
  // Login que não existe também passa pelo scrypt, para o tempo de resposta não revelar quem existe.
  const HASH_FALSO = gerarHash(randomBytes(16));

  // O primeiro administrador vem do .env e herda os dados que já estavam em "Meus dados".
  const garantirAdmin = () => {
    if (banco.contarUsuarios() > 0) return true;
    if (!usuarioEnv() || !senhaEnv()) return false;
    banco.criarUsuario({ login: usuarioEnv(), senhaHash: gerarHash(senhaEnv()), perfil: "admin", ...banco.lerConfig() });
    return true;
  };

  // Para quem esqueceu a senha: LOGIN_REDEFINIR_SENHA=1 grava a senha do .env ao iniciar o cotador.
  if (env.LOGIN_REDEFINIR_SENHA === "1" && usuarioEnv() && senhaEnv() && garantirAdmin()) {
    const u = banco.obterUsuarioPorLogin(usuarioEnv());
    if (u) {
      banco.alterarSenhaDoUsuario(u.id, gerarHash(senhaEnv()));
      banco.alterarAcessoDoUsuario(u.id, { perfil: "admin", ativo: true });
    } else {
      banco.criarUsuario({ login: usuarioEnv(), senhaHash: gerarHash(senhaEnv()), perfil: "admin" });
    }
  }

  // A chave de cada sessão é o resumo do código do cookie: nem a memória nem o banco guardam o código.
  const tokenDe = (req) => {
    const codigo = String(req.headers.cookie || "").match(new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]+)`))?.[1];
    return codigo ? resumoDoToken(codigo) : null;
  };

  // Por que uma sessão deixou de valer, ou null se ainda vale. Tudo é decidido aqui, no servidor: a tela só
  // avisa antes e leva ao login depois.
  const motivoDoFim = (sessao) => {
    const t = agora();
    if (sessao.expira <= t) return "limite";
    if (t - sessao.ultimaAcao >= LIMITE_INATIVIDADE) return "inatividade";
    if (sessao.fechandoEm && t - sessao.fechandoEm >= ESPERA_FECHAMENTO) return "fechado";
    if (t - sessao.ultimoSinal >= LIMITE_SEM_ABA) return "fechado";
    return null;
  };
  const encerrar = (token, motivo) => {
    sessoes.delete(token);
    guardarSessoes();
    if (!motivo) return;
    const t = agora();
    podar(encerradas, (e) => e.ate > t, 10_000);
    encerradas.set(token, { motivo, ate: t + DURACAO_SESSAO });
  };
  // Entradas e saídas vão para o banco na hora; o último uso, no máximo uma vez por minuto e ao fechar o cotador. Da senha
  // vai só um resumo do hash, para a sessão cair se ela mudar. "Ver como" não volta: o administrador recomeça na conta dele.
  let mudou = false;
  function guardarSessoes() {
    if (!sessoesEm) return;
    try {
      banco.gravarValor(sessoesEm, [...sessoes].map(([chave, s]) => ({ chave, usuarioId: s.usuarioId, expira: s.expira, marca: resumoDoToken(s.marca), ultimaAcao: s.ultimaAcao, fechando: !!s.fechandoEm })));
      mudou = false;
    } catch {
      // Sem gravar agora, a próxima volta tenta de novo; quem está usando não percebe.
      mudou = true;
    }
  }
  // Os prazos continuam contando com o cotador parado, menos o do sinal das abas: elas não tinham com quem falar.
  function lerSessoesGuardadas() {
    const t = agora(), lista = banco.lerValor(sessoesEm, []);
    for (const s of Array.isArray(lista) ? lista : []) {
      const usuario = banco.obterUsuario(s.usuarioId), marca = usuario?.ativo ? banco.lerHashDaSenha(usuario.id) : "";
      if (!marca || resumoDoToken(marca) !== s.marca) continue;
      const sessao = { usuarioId: usuario.id, expira: s.expira, marca, ultimaAcao: s.ultimaAcao, ultimoSinal: t, fechandoEm: s.fechando ? t : 0 }, motivo = motivoDoFim(sessao);
      if (motivo) encerradas.set(s.chave, { motivo, ate: t + DURACAO_SESSAO });
      else sessoes.set(s.chave, sessao);
    }
  }
  if (sessoesEm) {
    lerSessoesGuardadas();
    setInterval(() => { if (mudou) guardarSessoes(); }, 60_000).unref();
  }
  // A sessão cai se o usuário for excluído ou desativado, se a senha dele mudar, se passar o limite de 12 horas,
  // se ficar 5 horas sem uso ou se o sistema for fechado.
  const sessaoDe = (req) => {
    const token = tokenDe(req);
    const sessao = token && sessoes.get(token);
    if (!sessao) {
      // Sessão já encerrada pelo servidor: o motivo segue para a tela de login.
      req.fimDaSessao = (token && encerradas.get(token)?.motivo) || null;
      return null;
    }
    const usuario = banco.obterUsuario(sessao.usuarioId);
    if (!usuario?.ativo || banco.lerHashDaSenha(usuario.id) !== sessao.marca) {
      encerrar(token);
      return null;
    }
    const motivo = motivoDoFim(sessao);
    if (motivo) {
      encerrar(token, motivo);
      req.fimDaSessao = motivo;
      return null;
    }
    return { token, usuario, sessao };
  };
  // Qualquer pedido com a sessão prova que uma aba está aberta; só os que não vêm marcados como automáticos
  // contam como ação de quem usa e adiam o fim por inatividade.
  const tocar = (sessao, acao) => {
    const t = agora();
    sessao.ultimoSinal = t;
    sessao.fechandoEm = 0;
    if (acao) sessao.ultimaAcao = t;
    mudou = true;
  };
  // "Ver como outro usuário": a sessão continua do administrador, e só os pedidos dela passam a valer com os dados e as
  // permissões da pessoa. Se ele deixar de ser administrador ou a pessoa for excluída, a visão acaba. O assistente fica
  // de fora: as conversas são pessoais, e ele também executa ações.
  const visaoDe = ({ usuario, sessao }) => {
    if (!sessao.verComo) return null;
    const alvo = usuario.perfil === "admin" ? banco.obterUsuario(sessao.verComo.usuarioId) : null;
    if (!alvo) {
      sessao.verComo = null;
      return null;
    }
    return { ...alvo, permissoes: { ...alvo.permissoes, assistente: "nenhum" }, verComo: { por: usuario.nome || usuario.login, liberado: sessao.verComo.liberado } };
  };
  // Aparelho conhecido: quem entra com a senha certa leva um código assinado com o resumo da própria senha. Ele não abre
  // nada: só diz que este navegador já entrou neste login, para os erros de outras pessoas não o travarem. Trocar a senha
  // invalida todos. Dura 180 dias e se renova a cada entrada.
  const COOKIE_APARELHO = "cotador_aparelho", DURACAO_APARELHO = 180 * 24 * 60 * 60;
  const assinar = (usuarioId, codigo, hash) => createHmac("sha256", hash).update(`aparelho\n${usuarioId}\n${codigo}`).digest("base64url");
  const aparelhoConhecido = (req, usuarioId, hash) => {
    const [, codigo, assinatura] = String(req.headers.cookie || "").match(new RegExp(`(?:^|;\\s*)${COOKIE_APARELHO}=([\\w-]{16})\\.([\\w-]{43})(?:;|$)`)) ?? [];
    return codigo && timingSafeEqual(Buffer.from(assinatura), Buffer.from(assinar(usuarioId, codigo, hash))) ? codigo : "";
  };
  const cookieDoAparelho = (req, usuarioId, hash, codigo) =>
    `${COOKIE_APARELHO}=${codigo}.${assinar(usuarioId, codigo, hash)}; Path=/login; HttpOnly; SameSite=Strict; Max-Age=${DURACAO_APARELHO}${seguro(req)}`;
  const apagarCookie = (req, res) => res.setHeader("Set-Cookie", `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${seguro(req)}`);
  // Última atividade de cada login: qualquer pedido com a sessão conta (com a tela aberta e à vista, o navegador
  // conversa com o servidor a cada 5 segundos). Fica na memória e vai para o banco no máximo uma vez por minuto,
  // para o "Visto por último" continuar depois de reiniciar o cotador.
  const atividade = new Map();
  const registrarAtividade = (usuarioId) => {
    const agora = Date.now(), a = atividade.get(usuarioId) ?? { gravadoEm: 0 };
    a.em = agora;
    if (agora - a.gravadoEm >= 60_000) {
      a.gravadoEm = agora;
      try {
        banco.marcarVisto(usuarioId, new Date(agora).toISOString());
      } catch {
        // Sem gravar agora, a próxima volta tenta de novo; a memória já tem a hora certa.
        a.gravadoEm = 0;
      }
    }
    atividade.set(usuarioId, a);
  };
  const AVISO_CONFIG = "O login não está configurado. Preencha LOGIN_USUARIO e LOGIN_SENHA no arquivo .env e reinicie o cotador.";

  // As tentativas contam por login e endereço (ver contadorDeFalhas): errar a própria senha não bloqueia os outros usuários.
  const avisoDeEspera = (ate) => {
    const minutos = Math.ceil((ate - Date.now()) / 60_000);
    return `Muitas tentativas. Aguarde ${minutos <= 1 ? "um minuto" : `${minutos} minutos`} e tente de novo.`;
  };

  const rotas = express.Router();
  rotas.get("/login/senha.js", (_req, res) => res.type("js").set("Cache-Control", "no-cache").send(SCRIPT_SENHA));
  rotas.get("/login", (req, res) => {
    if (sessaoDe(req)) return res.redirect(303, "/painel");
    res.setHeader("Cache-Control", "no-store");
    if (!garantirAdmin()) return res.type("html").send(pagina(AVISO_CONFIG, false));
    // O aviso aparece uma vez só, para quem caiu; o cookie que o servidor encerrou sai do navegador.
    const token = tokenDe(req);
    const fim = token && encerradas.get(token);
    if (fim) {
      encerradas.delete(token);
      apagarCookie(req, res);
    }
    const motivo = fim?.motivo ?? String(req.query?.motivo ?? "");
    res.type("html").send(pagina(Object.hasOwn(AVISOS_DO_FIM, motivo) ? AVISOS_DO_FIM[motivo] : ""));
  });

  rotas.post("/login", express.urlencoded({ extended: false, limit: "4kb" }), async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (!garantirAdmin()) return res.status(503).type("html").send(pagina(AVISO_CONFIG, false));
    const login = String(req.body?.usuario ?? "").trim().toLowerCase();
    const ip = enderecoDoPedido(req);
    let usuario = banco.obterUsuarioPorLogin(login);
    const hash = (usuario && banco.lerHashDaSenha(usuario.id)) || HASH_FALSO;
    const aparelho = usuario ? aparelhoConhecido(req, usuario.id, hash) : "";
    const livre = () => !falhas.travadoAte(login, ip, aparelho);
    const esperar = () => res.status(429).type("html").send(pagina(avisoDeEspera(falhas.travadoAte(login, ip, aparelho))));
    if (!livre()) return esperar();
    let senhaCerta;
    try {
      senhaCerta = await conferirSenhaSemTravar(req.body?.senha ?? "", hash, livre);
    } catch (e) {
      if (e.status !== 503) throw e;
      return res.status(503).type("html").send(pagina(e.message));
    }
    // Vários palpites enviados juntos: depois do último erro permitido, nem a senha certa entra até o fim da espera.
    if (!livre()) return esperar();
    // O usuário pode ter sido desativado, excluído ou trocado de senha durante o cálculo.
    if (usuario) usuario = banco.obterUsuario(usuario.id);
    if (usuario && banco.lerHashDaSenha(usuario.id) !== hash) senhaCerta = false;
    if (!usuario || !senhaCerta || !usuario.ativo) {
      falhas.falhou(login, ip, aparelho);
      return res.status(401).type("html").send(pagina("Login ou senha incorretos."));
    }
    falhas.acertou(login, ip, aparelho);
    // Sessões vencidas saem da memória a cada login, para não se acumularem com o servidor ligado por meses.
    const t = agora();
    for (const [tk, s] of sessoes) if (motivoDoFim(s)) sessoes.delete(tk);
    for (const [tk, e] of encerradas) if (e.ate < t) encerradas.delete(tk);
    // Cada login é de uma pessoa só: entrar de novo derruba o acesso anterior do mesmo usuário.
    for (const [tk, s] of sessoes) {
      if (s.usuarioId !== usuario.id) continue;
      sessoes.delete(tk);
      encerradas.set(tk, { motivo: "outro", ate: s.expira });
    }
    const token = randomBytes(32).toString("base64url");
    sessoes.set(resumoDoToken(token), { usuarioId: usuario.id, expira: t + DURACAO_SESSAO, marca: hash, ultimaAcao: t, ultimoSinal: t, fechandoEm: 0 });
    guardarSessoes();
    // Cookie de sessão (sem Max-Age nem Expires): o navegador o apaga ao ser fechado. Se o navegador o guardar
    // (ao restaurar as abas, por exemplo), o servidor já terá encerrado a sessão por falta de sinal das abas.
    res.setHeader("Set-Cookie", [
      `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict${seguro(req)}`,
      cookieDoAparelho(req, usuario.id, hash, aparelho || randomBytes(12).toString("base64url")),
    ]);
    res.redirect(303, "/painel");
  });

  /* ---------- recuperação de senha ---------- */
  // A resposta é sempre a mesma, para a tela não revelar quais e-mails estão cadastrados.
  const AVISO_ENVIADO = "Se este e-mail estiver cadastrado, enviamos um link para criar uma nova senha. Ele vale por 1 hora.";
  const AVISO_SEM_EMAIL = "A recuperação por e-mail ainda não foi configurada. Peça ao administrador para redefinir a sua senha.";
  const AVISO_LINK_INVALIDO = "Este link é inválido ou já venceu. Peça um novo.";
  const ultimosPedidos = new Map();
  const semMemoria = (res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
  };
  const podeEnviar = () => !!enviarEmail && !!urlBase();

  // Limita os pedidos por e-mail (um por minuto) e por origem (alguns a cada 10 minutos),
  // para o formulário não virar um disparador de mensagens.
  const pedidoRepetido = (chave) => {
    const agora = Date.now();
    podar(ultimosPedidos, (t) => agora - t < INTERVALO_RECUPERACAO);
    const repetido = agora - (ultimosPedidos.get(chave) ?? 0) < INTERVALO_RECUPERACAO;
    if (!repetido) ultimosPedidos.set(chave, agora);
    return repetido;
  };
  const MAX_PEDIDOS_POR_ORIGEM = 5, JANELA_ORIGEM = 10 * 60 * 1000;
  const pedidosPorOrigem = new Map();
  const origemPassouDoLimite = (origem) => {
    const agora = Date.now();
    podar(pedidosPorOrigem, (lista) => lista.some((t) => agora - t < JANELA_ORIGEM));
    const recentes = (pedidosPorOrigem.get(origem) ?? []).filter((t) => agora - t < JANELA_ORIGEM);
    recentes.push(agora);
    pedidosPorOrigem.set(origem, recentes);
    return recentes.length > MAX_PEDIDOS_POR_ORIGEM;
  };

  rotas.get("/login/recuperar", (_req, res) => {
    semMemoria(res);
    res.type("html").send(podeEnviar() ? paginaRecuperar() : paginaRecuperar(AVISO_SEM_EMAIL, "", false));
  });

  rotas.post("/login/recuperar", express.urlencoded({ extended: false, limit: "4kb" }), (req, res) => {
    semMemoria(res);
    if (!podeEnviar()) return res.status(503).type("html").send(paginaRecuperar(AVISO_SEM_EMAIL, "", false));
    const email = String(req.body?.email ?? "").trim().toLowerCase();
    // A resposta continua a mesma: quem passa do limite só deixa de receber o e-mail.
    const repetido = origemPassouDoLimite(enderecoDoPedido(req)) || pedidoRepetido(`email:${email}`);
    const usuario = !repetido ? banco.obterUsuarioPorEmail(email) : null;
    if (usuario?.ativo) {
      const token = randomBytes(32).toString("base64url");
      banco.criarRecuperacaoDeSenha(usuario.id, resumoDoToken(token), Date.now() + DURACAO_RECUPERACAO);
      const link = `${urlBase()}/login/redefinir?token=${token}`;
      const saudacao = usuario.nome ? `Olá, ${usuario.nome}!` : "Olá!";
      // Sem esperar o envio: o tempo de resposta também não pode revelar quem está cadastrado.
      Promise.resolve(enviarEmail({
        para: usuario.email,
        assunto: "Cotador de Planos: criar uma nova senha",
        texto: `${saudacao}\n\nRecebemos um pedido para criar uma nova senha do login ${usuario.login}.\nAbra este link em até 1 hora:\n\n${link}\n\nSe não foi você, ignore este e-mail: a sua senha continua a mesma.`,
      })).catch((e) => console.error("Não consegui enviar o e-mail de recuperação de senha:", e.message));
    }
    res.type("html").send(paginaRecuperar("", AVISO_ENVIADO));
  });

  rotas.get("/login/redefinir", (req, res) => {
    semMemoria(res);
    const token = String(req.query?.token ?? "");
    if (!banco.lerRecuperacaoDeSenha(resumoDoToken(token))) return res.status(400).type("html").send(paginaRecuperar(AVISO_LINK_INVALIDO, "", podeEnviar()));
    res.type("html").send(paginaRedefinir(token));
  });

  rotas.post("/login/redefinir", express.urlencoded({ extended: false, limit: "4kb" }), async (req, res) => {
    semMemoria(res);
    const token = String(req.body?.token ?? ""), senha = String(req.body?.senha ?? "");
    const usuarioId = banco.lerRecuperacaoDeSenha(resumoDoToken(token));
    const usuario = usuarioId ? banco.obterUsuario(usuarioId) : null;
    if (!usuario?.ativo) return res.status(400).type("html").send(paginaRecuperar(AVISO_LINK_INVALIDO, "", podeEnviar()));
    const fraca = problemaNaSenha(senha, usuario.login);
    if (fraca) return res.status(400).type("html").send(paginaRedefinir(token, fraca));
    if (senha !== req.body?.repete) return res.status(400).type("html").send(paginaRedefinir(token, "A nova senha e a repetição estão diferentes."));
    const hash = await gerarHashSemTravar(senha);
    // O mesmo link enviado duas vezes: só o primeiro vale.
    if (banco.lerRecuperacaoDeSenha(resumoDoToken(token)) !== usuario.id) return res.status(400).type("html").send(paginaRecuperar(AVISO_LINK_INVALIDO, "", podeEnviar()));
    banco.alterarSenhaDoUsuario(usuario.id, hash);
    banco.apagarRecuperacoesDeSenha(usuario.id);
    falhas.esquecerLogin(usuario.login.toLowerCase());
    res.type("html").send(pagina("", true, "Senha alterada. Entre com a nova senha."));
  });

  rotas.post("/sair", (req, res) => {
    const token = tokenDe(req);
    // Quem sai deixa de aparecer online na hora; o "Visto por último" fica com a hora da saída.
    const quem = token && sessoes.get(token)?.usuarioId;
    if (quem && atividade.has(quem)) {
      try {
        banco.marcarVisto(quem, new Date().toISOString());
      } catch {
        // Fica a última hora gravada.
      }
      atividade.delete(quem);
    }
    if (token) encerrar(token);
    apagarCookie(req, res);
    res.redirect(303, "/login");
  });

  // Tudo o que vem depois daqui exige login; só as fontes da tela de login ficam livres.
  rotas.use((req, res, next) => {
    const sessao = sessaoDe(req);
    if (sessao) {
      req.usuario = sessao.usuario;
      req.contaReal = sessao.usuario;
      const alvo = visaoDe(sessao);
      if (alvo) req.usuario = alvo;
      // Outra aba que ficou aberta antes da troca de visão: nada é lido nem gravado na conta errada, e ela recarrega.
      const daTela = req.get(CABECALHO_VISAO);
      if (daTela && daTela !== (alvo?.id ?? "-")) return res.status(409).json({ erro: "A visão mudou em outra aba. A página vai recarregar.", codigo: "visao_mudou" });
      if (alvo && !["GET", "HEAD"].includes(req.method)) {
        if (SO_NA_PROPRIA_CONTA.test(req.path)) return res.status(403).json({ erro: "Volte para a sua conta para fazer isso.", codigo: "somente_leitura" });
        if (!alvo.verComo.liberado && !PASSA_NA_LEITURA.test(req.path)) return res.status(403).json({ erro: "Somente leitura: você está vendo como outra pessoa. Para alterar, use Liberar alterações na barra do topo.", codigo: "somente_leitura" });
      }
      req.tokenDaSessao = sessao.token;
      req.sessao = sessao.sessao;
      // O pulso e o aviso de fechamento cuidam da sessão nas próprias rotas, logo abaixo.
      if (!req.path.startsWith("/api/sessao/")) {
        tocar(sessao.sessao, !req.get(CABECALHO_AUTOMATICO));
        registrarAtividade(sessao.usuario.id);
      }
      return next();
    }
    // O ícone e o manifesto da tela de início: o celular os busca sem o cookie do login.
    if (req.path.startsWith("/fonts/") || LIVRES_SEM_LOGIN.has(req.path)) return next();
    const motivo = req.fimDaSessao;
    if (req.path.startsWith("/api/")) return res.status(401).json({ erro: motivo ? AVISOS_DO_FIM[motivo] : "Entre com o seu login para continuar.", codigo: "sem_login", ...(motivo ? { motivo } : {}) });
    if (req.method === "GET" && (req.path === "/" || req.path === "/painel" || req.path.endsWith(".html"))) return res.redirect(303, motivo ? `/login?motivo=${motivo}` : "/login");
    res.status(401).type("text").send("Entre com o seu login para continuar.");
  });
  // Pulso de cada aba aberta, a cada minuto: diz se houve uso da tela desde o último e recebe quanto falta
  // para o fim por inatividade (para a tela avisar antes).
  const estadoDaSessao = (s) => ({ restanteMs: Math.max(0, Math.min(s.ultimaAcao + LIMITE_INATIVIDADE, s.expira) - agora()), limiteMs: LIMITE_INATIVIDADE });
  rotas.post("/api/sessao/pulso", lerJson("1kb"), (req, res) => {
    const ativo = req.body?.ativo === true;
    tocar(req.sessao, ativo);
    if (ativo) registrarAtividade(req.contaReal.id);
    res.setHeader("Cache-Control", "no-store");
    res.json(estadoDaSessao(req.sessao));
  });
  // A aba avisa que fechou (ou recarregou). A sessão segue se, em 20 segundos, alguma aba der sinal.
  rotas.post("/api/sessao/fechar", (req, res) => {
    req.sessao.fechandoEm = agora();
    mudou = true;
    res.status(204).end();
  });
  // Ver como outro usuário: só o administrador, e começa sempre em somente leitura. Cada passo fica registrado.
  const soAdministrador = (req, res, next) => (req.contaReal.perfil === "admin" ? next() : res.status(403).json({ erro: "Só o administrador pode fazer isso." }));
  rotas.post("/api/ver-como", soAdministrador, lerJson("1kb"), (req, res) => {
    const alvo = banco.obterUsuario(String(req.body?.usuarioId ?? ""));
    if (!alvo) return res.status(404).json({ erro: "Usuário não encontrado." });
    if (alvo.id === req.contaReal.id) return res.status(400).json({ erro: "Você já está na sua conta." });
    req.sessao.verComo = { usuarioId: alvo.id, liberado: false };
    banco.registrarVisao(req.contaReal, alvo, "entrou");
    res.status(204).end();
  });
  rotas.post("/api/ver-como/alteracoes", soAdministrador, lerJson("1kb"), (req, res) => {
    if (!req.usuario.verComo) return res.status(409).json({ erro: "Você não está vendo como outra pessoa." });
    const liberado = req.body?.liberado === true;
    if (liberado !== req.sessao.verComo.liberado) banco.registrarVisao(req.contaReal, req.usuario, liberado ? "liberou" : "bloqueou");
    req.sessao.verComo.liberado = liberado;
    res.json({ ...req.usuario.verComo, liberado });
  });
  rotas.delete("/api/ver-como", soAdministrador, (req, res) => {
    if (req.usuario.verComo) banco.registrarVisao(req.contaReal, req.usuario, "voltou");
    req.sessao.verComo = null;
    res.status(204).end();
  });
  // Quem troca a própria senha continua conectado neste navegador; as outras sessões dele caem.
  // Hora (em ms) do último pedido do login desde que o cotador abriu, ou null.
  rotas.ultimaAtividade = (usuarioId) => atividade.get(usuarioId)?.em ?? null;
  rotas.manterSessao = (token, hash) => {
    const sessao = sessoes.get(token);
    if (sessao) sessao.marca = hash;
    guardarSessoes();
  };
  rotas.guardarSessoes = guardarSessoes;
  return rotas;
}
