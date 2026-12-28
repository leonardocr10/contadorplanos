// Página do site em que o cliente pede a cotação: uma pergunta por vez num cartão, com a apresentação ao lado (os campos
// e as conferências ficam em public/site-pagina.js). Nenhum preço ou plano vai para esta página.
import { esc } from "../public/js/html.js";
import { fmtFone, normFone } from "../public/js/calculo.js";
import { linkConversaDireta } from "../public/js/mensagem.js";
import { MESES_DO_LEAD } from "../public/js/lead-regras.js";
import { AUTORIZACAO } from "./site.js";

// Quem chama pelo WhatsApp a partir da página já chega com esta mensagem escrita. O link abre a conversa direto,
// como no resto do sistema: no computador, o WhatsApp Web; no celular, o aplicativo.
export const MENSAGEM_DO_SITE = "Olá! Vim pelo site do HubSaúde e tenho interesse em contratar um plano de saúde.";
const linkDoZap = (fone, agente) => linkConversaDireta(fone, MENSAGEM_DO_SITE, agente);

const FONTES = [["Figtree", "300 900", "figtree"], ["Bricolage Grotesque", "200 800", "bricolage-grotesque"]]
  .map(([nome, peso, arq]) => `@font-face{font-family:"${nome}";font-weight:${peso};font-display:swap;src:url(/fonts/${arq}-latin-wght-normal.woff2) format("woff2")}`).join("");

// Operadoras com plano ativo e logotipo no sistema. As marcadas com true aparecem mesmo sem plano cadastrado.
const OPERADORAS = [["Unimed", "unimed", /^unimed/i], ["Hapvida", "hapvida", /^hapvida/i], ["Amil", "amil", /^amil/i], ["SulAmérica", "sulamerica", /^sul\s?am[eé]rica/i], ["Bradesco Saúde", "bradesco", /^bradesco/i, true],
  ["PLAM", "plam", /^plam\b/i], ["Plamedh", "plamedh", /^plamedh/i], ["Aurora Saúde", "aurora", /^aurora/i], ["EVO Saúde", "evo", /^evo\b/i]];
const operadorasDe = (planos) => OPERADORAS.filter(([, , nome, sempre]) => sempre || planos.some((p) => p.ativo !== false && nome.test(p.nome)));

const svg = (d, tam = 22) => `<svg viewBox="0 0 24 24" width="${tam}" height="${tam}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const MARCA = `<span class="marca"><img src="/img/icone-app-192.png" alt="" width="38" height="38">HubSaúde</span>`;

/* ---------- campos do pedido ---------- */
const erro = (campo) => `<p class="erro" id="e-${campo}" data-erro="${campo}" role="alert" hidden></p>`;
const opcao = (nome, valor, titulo, texto = "") => `<label class="op"><input type="radio" name="${nome}" value="${valor}"><span><b>${titulo}</b>${texto ? `<small>${texto}</small>` : ""}</span></label>`;

// Sugestões de cidade e o aviso de que as respostas foram guardadas, nas duas páginas (a do site e a do link do Instagram).
const ESTILO_FORMULARIO = ".cidades{list-style:none;margin:8px 0 0;padding:5px;border:1.5px solid var(--linha);border-radius:var(--raio,11px);background:var(--campo,#fff)}.cidades li{padding:10px 11px;border-radius:8px;cursor:pointer;line-height:1.4}.cidades li:hover,.cidades li[aria-selected=true]{background:var(--marcado,#e9f7f2)}.cidades li[aria-selected=true]{box-shadow:inset 0 0 0 2px var(--cor)}.retomada{display:flex;flex-wrap:wrap;gap:0 14px;align-items:center;margin-bottom:14px;color:var(--suave);font-size:15px}.retomada button{min-height:44px;padding:0;border:0;background:none;color:var(--cor);font-weight:650;text-decoration:underline;text-underline-offset:3px}";
const RETOMADA = '<p class="retomada" id="retomada" role="status" hidden><span>Continuamos de onde você parou.</span><button type="button" id="recomecar">Começar de novo</button></p>';
// Vai para dentro da caixa marcada (site-pagina.js). O teclado é o de letras: o CNPJ novo pode ter letras.
const CAMPO_CNPJ = `<span class="campo-cnpj" id="campo-cnpj" hidden><input class="cnpj" id="cnpj" name="cnpj" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="CNPJ (opcional)" aria-label="CNPJ da empresa, opcional" aria-describedby="e-cnpj"></span>`;
const ESTILO_CNPJ = ".op:has(.cnpj){flex-wrap:wrap}.op:has(.cnpj)>span:not(.campo-cnpj){flex:1 1 0;min-width:0}.campo-cnpj{flex:0 0 100%}.op input.cnpj{width:100%;height:auto;min-height:46px;margin:0;padding:8px 12px;font-size:16px}.op input.cnpj:focus-visible{outline:3px solid var(--foco,#459d8f);outline-offset:1px}.op:has(.cnpj:focus-visible){outline:none}";
const opcoesDeEmpresa = (nome) => `<div class="ops" role="radiogroup" ${nome}>${opcao("empresa", "mei", "MEI")}${opcao("empresa", "empresa", "Outra empresa", "LTDA, SA e outras")}</div>${CAMPO_CNPJ}${erro("empresa")}${erro("cnpj")}`;

// A primeira pessoa já vem na página, para dar para digitar antes de o script chegar. As outras são cópias dela (site-pagina.js).
const PESSOA = `<div class="pessoa"><label class="rotulo" for="nasc-1"><span class="quem">Data de nascimento</span><span class="idade" aria-live="polite"></span></label><input id="nasc-1" type="text" inputmode="numeric" placeholder="dd/mm/aaaa" autocomplete="off" aria-describedby="e-nascimentos"><button type="button" class="tirar" hidden>${svg('<path d="m6 6 12 12M18 6 6 18"/>', 20)}</button></div>`;

const montarPartes = (t) => [
  ["Para quem é o plano?", `
    <div class="ops" role="radiogroup" aria-label="Para quem é o plano">${opcao("tipo", "PF", "Para mim ou minha família", "Contratação no CPF")}${opcao("tipo", "CNPJ", "Para minha empresa", t.cnpj)}</div>${erro("tipo")}
    <div data-so="CNPJ" hidden><p class="rotulo" id="r-empresa">Qual é o tipo da empresa?</p>
    ${opcoesDeEmpresa('aria-labelledby="r-empresa"')}</div>`],
  ["Quem vai entrar no plano?", `
    <p class="ajuda">${t.idades}</p>
    <div id="pessoas">${PESSOA}</div>${erro("nascimentos")}
    <button type="button" class="mais" id="mais-pessoa">${svg('<path d="M12 5v14M5 12h14"/>', 18)}Incluir outra pessoa</button>`],
  [t.cidade, `
    <label class="rotulo" for="cidade">Cidade</label>
    <input id="cidade" name="cidade" type="text" maxlength="120" autocomplete="off" placeholder="${t.digite}" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="cidades" aria-describedby="e-cidade">
    <ul class="cidades" id="cidades" role="listbox" aria-label="Cidades sugeridas" hidden></ul>${erro("cidade")}`],
  [t.plano, `
    <div data-so="PF"><label class="rotulo" for="profissao">Profissão <i>opcional</i></label>
    <input id="profissao" name="profissao" type="text" maxlength="100" autocomplete="off" placeholder="Ex.: professora" aria-describedby="a-profissao">
    <p class="ajuda" id="a-profissao">Alguns planos são só para certas profissões.</p></div>
    <label class="rotulo" for="preferencia">${t.preferencia} <i>opcional</i></label>
    <input id="preferencia" name="preferencia" type="text" maxlength="300" autocomplete="off" placeholder="Ex.: hospital perto de casa">`],
  [t.contato, `
    <label class="rotulo" for="nome">Seu nome</label>
    <input id="nome" name="nome" type="text" maxlength="120" autocomplete="name"${t.exemplo ? ` placeholder="${t.exemplo}"` : ""} aria-describedby="e-nome">${erro("nome")}
    <label class="rotulo" for="fone">Seu WhatsApp</label>
    <input id="fone" name="fone" type="tel" autocomplete="tel-national" placeholder="(34) 99999-0000" aria-describedby="e-fone">${erro("fone")}
    <label class="aceito"><input type="checkbox" id="aceito" name="aceito"><span>${AUTORIZACAO} <a href="/privacidade" target="_blank" rel="noopener">Como usamos seus dados</a></span></label>${erro("aceito")}
    <label class="isca" aria-hidden="true">Não preencha<input name="nao-preencha" type="text" tabindex="-1" autocomplete="off"></label>`],
];
const PARTES = montarPartes({ cnpj: "CNPJ, inclusive MEI", idades: "Informe a data de nascimento de cada pessoa.", cidade: "Em qual cidade?", digite: "Digite sua cidade", plano: "Preferências do plano",
  preferencia: "Hospital ou operadora de preferência", contato: "Informe seu nome e WhatsApp", exemplo: "Nome completo" });
// Link feito para um tipo só: a pergunta "Para quem é o plano?" sai (pessoa física) ou vira o tipo da empresa (CNPJ).
// data-parte guarda o lugar da parte no pedido completo, que é como a página sabe o que conferir em cada uma.
const partesPara = (para) => {
  const todas = PARTES.map(([nome, html], i) => ({ nome, html, i }));
  if (para === "PF") return todas.slice(1);
  if (para === "CNPJ") return [{ nome: "Qual é o tipo da empresa?", html: opcoesDeEmpresa('aria-label="Tipo da empresa"'), i: 0 }, ...todas.slice(1)];
  return todas;
};
// O script da página conta com o campo do CNPJ: sem a pergunta da empresa, ele vai escondido.
const tipoFixo = (para) => (para === "PF" || para === "CNPJ" ? `<input type="radio" name="tipo" value="${para}" checked hidden>${para === "PF" ? CAMPO_CNPJ : ""}` : "");
const partes = (lista) => lista.map(({ nome, html, i }, n) => `<section class="parte" data-parte="${i}"${n ? " hidden" : ""}><h2 class="pergunta" tabindex="-1">${nome}</h2>${html}</section>`).join("");
// Internet lenta: as perguntas aparecem antes de o script chegar. Até lá, o botão não envia: pelo navegador, o nome e o WhatsApp
// iriam para o endereço da página, e o código do vendedor se perderia. Passado 1 segundo, ele diz que está carregando; depois
// de 8, aparece como tentar de novo (o link vazio recarrega o mesmo endereço, com o código). É tudo por CSS, porque sem o
// script não há quem avise. Quando ele chega, tira os dois.
const BOTAO = '<button class="enviar" type="submit" disabled><span>Continuar</span><span>Carregando…</span></button>';
const DEMORA = '<p class="demora" id="demora">A internet está lenta, ou a página não carregou inteira. <a href="">Tentar de novo</a></p>';
const ESTILO_CARGA = "@keyframes surge{from{visibility:hidden;max-height:0;margin-top:0}}@keyframes some{to{visibility:hidden}}.enviar{position:relative}.enviar span:first-child{animation:some 0s 1s both}.enviar span+span{position:absolute;inset:0;display:grid;place-content:center;animation:surge 0s 1s both}.demora{max-height:9em;margin-top:16px;overflow:hidden;color:var(--suave);font-size:15px;animation:surge 0s 8s both}.demora a{display:inline-block;padding:6px 0;color:var(--cor);font-weight:650;text-underline-offset:3px}";
// Os arquivos que o script da página usa, pedidos junto com ele: sem isto, só seriam pedidos depois de ele chegar.
export const MODULOS_DA_PAGINA = ["calculo", "cnpj", "fone", "nascimento", "pedido"];
const geral = `<p class="erro" data-erro="" role="alert" hidden></p>`;
const pronto = `<div class="pronto" id="pronto" tabindex="-1" hidden>${svg('<circle cx="12" cy="12" r="10"/><path d="m7.5 12.3 3 3 6-6.3"/>', 56)}<h2>Pedido recebido<span id="pronto-nome"></span></h2><p>Nossa equipe vai montar as opções e chamar você no WhatsApp <b id="pronto-fone"></b> com os valores.</p><button type="button" class="mais" id="novo-pedido">Fazer outro pedido</button></div>`;

// Só aparece num pico de pedidos (ver publico.js). O pedido já está guardado: a resposta o põe na fila normal.
const conferir = `<form class="conferir" id="conferir" novalidate hidden><h2 class="pergunta">Falta só uma confirmação</h2><p class="ajuda">Recebemos muitos pedidos agora. Responda a esta conta para confirmar o seu.</p><label class="rotulo" for="conta" id="conta-pergunta"></label><input id="conta" type="text" inputmode="numeric" maxlength="3" autocomplete="off" aria-describedby="e-conta">${erro("conta")}<div class="passos"><button class="enviar" type="submit" disabled>Confirmar pedido</button></div></form>`;

const PREVIA = ".previa{padding:9px 16px;background:#ffe08a;color:#3b2c00;font-size:15px;text-align:center}";

/* ---------- a empresa ---------- */
// O texto e os contatos vêm da tela Leads Site; contato em branco não aparece.
export const SOBRE_PADRAO = "Ajudamos pessoas, famílias e empresas a escolher o plano de saúde. Comparamos as operadoras que atendem a sua cidade e explicamos valores, rede e carências antes de você decidir.";
const ESTILO_SECOES = `
.aceito a,.duvidas a{color:var(--cor);font-weight:650;text-underline-offset:3px}
.fim a{color:var(--suave);font-size:15px;text-underline-offset:3px}
.prazo{display:flex;align-items:center;gap:8px;margin-top:16px;padding-top:14px;border-top:1px solid var(--linha);color:var(--suave);font-size:14.5px}.prazo svg{flex:none;color:var(--cor)}
.avaliacoes{background:var(--palido)}.faixa+.avaliacoes{padding-top:clamp(56px,8vw,104px)}.faixa.avaliacoes+.faixa{padding-top:clamp(56px,8vw,104px)}
.aval-topo{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:end;gap:12px 32px}.aval-media{display:flex;align-items:center;gap:10px;font-size:16px;color:var(--suave)}.aval-media b{color:var(--tinta);font-size:20px}
.estrelas{display:inline-flex;gap:2px;color:#d5dcd9}.estrelas .cheia{color:#f2a900}.estrelas i{display:flex}
.aval-lista{list-style:none;margin:32px 0 0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:18px}
.aval-lista li{display:flex;flex-direction:column;gap:12px;padding:22px;border-radius:18px;background:#fff;box-shadow:0 10px 30px -22px #0b3b3066}
.aval-lista blockquote{margin:0;font-size:16.5px;line-height:1.55}.aval-quem{margin-top:auto;font-weight:650;color:var(--suave);font-size:15px}
.zap-fixo{position:fixed;right:20px;bottom:20px;z-index:20;display:grid;place-items:center;width:58px;height:58px;border-radius:50%;background:#1fa855;color:#fff;box-shadow:0 12px 28px -10px #0b3b30aa;transition:bottom .2s}
.zap-fixo:hover{background:#178a45}.zap-fixo:focus-visible{outline:3px solid #0b3b30;outline-offset:3px}
.barra-pedir{position:fixed;left:0;right:0;bottom:0;z-index:19;padding:10px 16px calc(10px + env(safe-area-inset-bottom));background:#fffffff2;border-top:1px solid var(--linha);box-shadow:0 -10px 24px -18px #0b3b3066}
.barra-pedir .enviar{display:flex;width:100%;min-height:50px}
body.com-barra .zap-fixo{bottom:86px}body.com-barra{padding-bottom:72px}
@media (min-width:761px){.barra-pedir{display:none!important}body.com-barra{padding-bottom:0}body.com-barra .zap-fixo{bottom:20px}}
@media (max-width:760px){.zap-fixo{right:14px;bottom:14px;width:54px;height:54px}}
.menu a.painel[href]{display:inline-flex;align-items:center;gap:7px}
@media (max-width:900px){.menu a.painel[href]{width:44px;height:44px;justify-content:center;border:1px solid currentColor;border-radius:12px;opacity:.85}.menu a.painel[href] span{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}}
.menu .enviar{white-space:nowrap}
@media (max-width:440px){header .menu{gap:10px}.menu a.painel[href]{width:40px;height:40px;flex:none}}
.larg{max-width:1180px;margin:0 auto;padding:0 clamp(18px,4vw,40px)}
.menu{display:flex;align-items:center;gap:clamp(16px,2.6vw,34px)}.menu a:not(.enviar){color:inherit;font-weight:600;font-size:16px;text-decoration:none}.menu a:not(.enviar):hover{text-decoration:underline;text-underline-offset:5px}
a.enviar{text-decoration:none}.menu .enviar{min-height:46px;padding:9px 20px;font-size:16px}
.claro{--tinta:#12292b;--suave:#566a6c;--linha:#d5dfdf;background:#fff;color:var(--tinta)}
.faixa{padding:clamp(56px,8vw,104px) 0;scroll-margin-top:8px}.faixa+.faixa{padding-top:0}.faixa h2{font-size:clamp(30px,3.7vw,44px);font-weight:750;letter-spacing:-.028em;line-height:1.08}
.sobre{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:36px clamp(32px,6vw,90px);align-items:start}.sobre p{font-size:20px;line-height:1.55}.sobre p+p{margin-top:14px}.sobre .hoje{color:var(--suave);font-size:17px}
.logos h3{font-size:16px;font-weight:650;color:var(--suave)}.logos ul{list-style:none;margin:20px 0 0;padding:0;display:flex;flex-wrap:wrap;gap:24px 38px;align-items:center}.logos img{height:34px;width:auto}
.perfis{list-style:none;margin:36px 0 0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,250px),1fr));gap:28px clamp(24px,4vw,52px)}.perfis li{border-top:3px solid var(--realce);padding-top:18px}.perfis h3{font-size:21px;font-weight:700;letter-spacing:-.01em}.perfis p{margin-top:6px;color:var(--suave)}
.como{background:var(--escuro);color:#fff}.faixa+.como,.como+.faixa{padding-top:clamp(56px,8vw,104px)}.como ol{list-style:none;counter-reset:p;margin:36px 0 0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,250px),1fr));gap:32px}.como li{counter-increment:p}.como li::before{content:counter(p);display:block;font-size:52px;font-weight:800;line-height:1;color:var(--realce)}.como h3{margin-top:12px;font-size:21px}.como p{margin-top:6px;opacity:.82}
.duvidas{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.6fr);gap:28px 60px}.duvidas details{border-top:1px solid var(--linha);padding:4px 0}.duvidas details:last-child{border-bottom:1px solid var(--linha)}.duvidas summary{padding:16px 0;font-weight:700;font-size:18px;cursor:pointer}.duvidas details p{padding:0 0 18px;max-width:60ch;color:var(--suave)}
.contato{background:var(--palido)}.faixa+.contato{padding-top:clamp(56px,8vw,104px)}.contato .larg{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.1fr);gap:32px 60px;align-items:start}.contato .enviar{margin-top:22px}.contato p{margin-top:12px;font-size:18px;color:var(--suave)}
.contato dl{margin:0}.contato dl div{display:grid;grid-template-columns:120px minmax(0,1fr);gap:14px;padding:14px 0;border-bottom:1px solid var(--linha)}.contato dt{color:var(--suave)}.contato dd{margin:0;font-weight:650;overflow-wrap:anywhere}.contato dd a{color:inherit;text-underline-offset:4px}
.fim{padding:26px 0}.fim .larg{display:flex;flex-wrap:wrap;gap:10px 24px;justify-content:space-between;align-items:center}.fim p{font-size:15px;color:var(--suave)}
@media (max-width:900px){.sobre,.duvidas,.contato .larg{grid-template-columns:minmax(0,1fr)}.menu a:not(.enviar){display:none}.logos img{height:28px}.logos ul{gap:18px 26px}}
@media (max-width:420px){.contato dl div{grid-template-columns:minmax(0,1fr);gap:2px}}`;

const menu = `<nav class="menu" aria-label="Página"><a href="#quem-somos">Quem somos</a><a href="#como">Como funciona</a><a href="#contato">Contato</a><a class="painel" href="/painel" title="Área do corretor"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg><span>Área do corretor</span></a><a class="enviar" href="#formulario">Pedir cotação</a></nav>`;
// A logo da Bradesco é mais alta que larga: ganha um pouco de altura para ficar do tamanho das outras.
const itensDeLogo = (operadoras) => operadoras.map(([nome, arq]) => `<li><img src="/img/logo-${arq}.png" alt="${esc(nome)}" loading="lazy"${arq === "bradesco" ? " style=\"transform:scale(1.45)\"" : ""}></li>`).join("");

function contatos(e, agente = "") {
  const fone = normFone(e.fone ?? ""), insta = String(e.instagram ?? "").replace(/^@/, "");
  return [
    ["WhatsApp", fone && `<a href="${esc(linkDoZap(fone, agente))}" target="_blank" rel="noopener">${esc(fmtFone(fone))}</a>`],
    ["E-mail", e.email && `<a href="mailto:${esc(e.email)}">${esc(e.email)}</a>`],
    ["Instagram", insta && `<a href="https://www.instagram.com/${encodeURIComponent(insta)}" target="_blank" rel="noopener">@${esc(insta)}</a>`],
    ["Endereço", esc(e.endereco ?? "")], ["Atendimento", esc(e.horario ?? "")],
  ].filter(([, v]) => v);
}

/* ---------- avaliações dos clientes ---------- */
// Só as que o administrador publicou e que o cliente autorizou mostrar, com primeiro nome, inicial e cidade.
const ESTRELA = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="m12 2.8 2.8 5.8 6.3.9-4.6 4.4 1.1 6.3L12 17.2l-5.6 3 1.1-6.3-4.6-4.4 6.3-.9z"/></svg>';
export const estrelas = (nota) => `<span class="estrelas" role="img" aria-label="Nota ${nota} de 5">${[1, 2, 3, 4, 5].map((i) => `<i${i <= nota ? ' class="cheia"' : ""}>${ESTRELA}</i>`).join("")}</span>`;
function secaoDeAvaliacoes(lista) {
  if (!lista.length) return "";
  const media = lista.reduce((s, a) => s + a.nota, 0) / lista.length;
  const mediaTexto = media.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return `<section class="faixa avaliacoes" id="avaliacoes"><div class="larg"><div class="aval-topo"><h2>O que dizem nossos clientes</h2><p class="aval-media">${estrelas(Math.round(media))}<span><b>${mediaTexto}</b> de 5, em ${lista.length} ${lista.length === 1 ? "avaliação" : "avaliações"}</span></p></div>
<ul class="aval-lista">${lista.slice(0, 6).map((a) => `<li>${estrelas(a.nota)}${a.texto ? `<blockquote>${esc(a.texto)}</blockquote>` : ""}<p class="aval-quem">${esc(a.quem)}</p></li>`).join("")}</ul></div></section>`;
}

// Os logotipos ficam na faixa logo abaixo do pedido; aqui só a frase de quantas operadoras e cidades.
function secoes({ operadoras, cidades, empresa, avaliacoes = [], agente = "" }) {
  const lista = contatos(empresa, agente), n = operadoras.length;
  const hoje = n && cidades.length ? `<p class="hoje">Hoje cotamos ${n} ${n === 1 ? "operadora" : "operadoras"}, com planos em ${cidades.length} ${cidades.length === 1 ? "cidade" : "cidades"}.</p>` : "";
  return `<div class="claro">
<section class="faixa" id="quem-somos"><div class="larg sobre"><div><h2>Quem somos</h2></div><div>${(empresa.sobre || SOBRE_PADRAO).split(/\n+/).map((p) => `<p>${esc(p)}</p>`).join("")}${hoje}</div></div></section>
<section class="faixa"><div class="larg"><h2>Para quem fazemos cotação</h2><ul class="perfis"><li><h3>Você</h3><p>Plano individual ou por adesão, pela sua profissão ou entidade de classe.</p></li><li><h3>Sua família</h3><p>Titular e dependentes no mesmo pedido, com o valor certo para cada idade.</p></li><li><h3>Sua empresa</h3><p>Planos pelo CNPJ para sócios, funcionários e dependentes, inclusive para MEI.</p></li></ul></div></section>
<section class="faixa como" id="como"><div class="larg"><h2>Como funciona</h2><ol><li><h3>Você preenche o pedido</h3><p>Datas de nascimento e cidade. É o que define o plano e o valor.</p></li><li><h3>A equipe compara</h3><p>Buscamos os planos vendidos na sua cidade para as idades que você informou.</p></li><li><h3>Você recebe no WhatsApp</h3><p>As opções chegam com valores, rede e carências, e você tira as dúvidas na conversa.</p></li></ol></div></section>
${secaoDeAvaliacoes(avaliacoes)}
<section class="faixa"><div class="larg duvidas"><h2>Dúvidas comuns</h2><div>
<details><summary>Por que o valor não aparece aqui?</summary><p>O valor muda com a idade de cada pessoa, a cidade e o tipo de contratação. A equipe confere tudo e manda o valor certo pelo WhatsApp.</p></details>
<details><summary>Pedir a cotação me obriga a contratar?</summary><p>Não. Você recebe as opções e decide com calma.</p></details>
<details><summary>Sou MEI. Posso contratar pelo CNPJ?</summary><p>Alguns planos aceitam MEI. Escolha “Para minha empresa” e depois “MEI”, e a equipe mostra os que servem para você.</p></details>
<details><summary>O que é carência?</summary><p>É o tempo, contado da data em que o plano começa, até você poder usar alguns serviços. A lei põe um limite: até 24 horas para urgência e emergência, até 300 dias para parto e até 180 dias para os demais casos. Muitos planos têm prazos menores, e a equipe mostra os de cada um.</p></details>
<details><summary>O que é coparticipação?</summary><p>É quando, além da mensalidade, você paga uma parte do valor de consultas e exames, só quando usa. A mensalidade costuma ser menor. A equipe mostra quanto é em cada plano.</p></details>
<details><summary>Já tenho plano. Preciso cumprir carência de novo?</summary><p>Nem sempre. Pela portabilidade de carências, quem cumpre as regras da ANS (como o tempo mínimo no plano atual) pode trocar sem cumprir de novo. Conte no pedido que já tem plano, e a equipe confere com você.</p></details>
<details><summary>Por que o valor muda com a idade?</summary><p>O preço do plano é dividido em faixas de idade definidas pela ANS. Ao mudar de faixa, o valor muda. A última faixa começa aos 59 anos; depois disso, não há mais aumento por idade.</p></details>
<details><summary>Para que vocês usam os meus dados?</summary><p>Só para montar a cotação e falar com você sobre ela. Veja a <a href="/privacidade">política de privacidade</a>.</p></details></div></div></section>
<section class="faixa contato" id="contato"><div class="larg"><div><h2>${lista.length ? "Fale com a gente" : "Peça sua cotação"}</h2><p>${lista.length ? "Prefere conversar antes? Chame a equipe por um destes canais." : "Preencha o pedido, e a equipe chama você no WhatsApp."}</p><a class="enviar" href="#formulario">Pedir cotação</a></div>${lista.length ? `<dl>${lista.map(([t, v]) => `<div><dt>${t}</dt><dd>${v}</dd></div>`).join("")}</dl>` : ""}</div></section>
<footer class="fim"><div class="larg">${MARCA}${empresa.registro ? `<p>${esc(empresa.registro)}</p>` : ""}<a href="/privacidade">Privacidade</a></div></footer></div>`;
}

/* ---------- a página, a partir do arquivo que o dono do cotador mandou ---------- */
const ESTILO = `:root{--ink:#18342e;--muted:#5b706b;--teal:#087d6b;--deep:#12443b;--line:#dbe5e1;--canvas:#f7faf8;--white:#fff;--selected:#e9f7f2;--radius:16px;--danger:#b3261e}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%;scroll-behavior:smooth}body{margin:0;color:var(--ink);background:var(--canvas);font-family:Figtree,system-ui,sans-serif;font-size:16px;line-height:1.5}h1,h2,p,ul{margin:0}h1,h2{line-height:1.11;letter-spacing:-.035em}h1{font-weight:780}h2{font-weight:720}button,input{font:inherit;color:inherit}button,a,input,summary{touch-action:manipulation}button{cursor:pointer}a{color:inherit}img{max-width:100%;display:block}[hidden]{display:none!important}
:focus-visible{outline:3px solid #459d8f;outline-offset:3px}.pergunta:focus,.pronto:focus{outline:none}header.site-header{display:flex;justify-content:space-between;align-items:center;gap:24px;max-width:1224px;margin:auto;padding:22px 36px}.marca{display:inline-flex;align-items:center;gap:10px;font-size:23px;font-weight:770;letter-spacing:-.045em;text-decoration:none}.marca img{width:40px;height:40px;object-fit:contain;border-radius:9px}.quote-card{min-width:0;scroll-margin-top:18px}.parte{min-width:0}.pergunta{font-size:25px;margin-bottom:12px}.pergunta+.ajuda{margin-top:-3px}.rotulo{display:block;font-size:14px;font-weight:650;margin:16px 0 7px}.rotulo i{font-weight:400;font-style:normal;color:var(--muted)}.ajuda{color:var(--muted);font-size:14px;line-height:1.5}input+.ajuda{margin-top:6px}input[type=text],input[type=tel]{width:100%;height:49px;padding:10px 13px;border:1px solid #cddbd6;border-radius:11px;background:#fff;outline-offset:2px;min-width:0}input::placeholder{color:#85938f}input[aria-invalid=true]{border-color:var(--danger)}.ops{display:grid;grid-template-columns:1fr;gap:10px;margin-top:16px}.rotulo+.ops{margin-top:8px}.op{display:flex;gap:12px;align-items:center;position:relative;padding:15px 15px;border:1px solid #cddbd6;border-radius:13px;background:#fff;cursor:pointer;transition:border-color .16s ease,background .16s ease;min-width:0}.op input{margin:0;flex:none;width:18px;height:18px;accent-color:var(--teal)}.op b{display:block;font-weight:680;line-height:1.35;font-size:15px}.op small{display:block;color:var(--muted);font-size:13px;margin-top:3px;line-height:1.35}.op:hover{border-color:#83bdae}.op:has(:checked){border-color:var(--teal);background:var(--selected);box-shadow:inset 0 0 0 1px var(--teal)}.op:has(:focus-visible){outline:3px solid #459d8f;outline-offset:2px}.op input:focus-visible{outline:none}.pessoa{display:grid;grid-template-columns:minmax(0,1fr) 49px;gap:0 8px;align-items:end;margin-top:12px}.pessoa .rotulo{grid-column:1/-1;display:flex;justify-content:space-between;gap:10px;margin:0 0 7px}.pessoa:has(.tirar[hidden]) input{grid-column:1/-1}.idade{color:var(--teal);font-weight:650}.idade.ruim{color:var(--danger)}.tirar{width:49px;height:49px;display:grid;place-items:center;border:1px solid var(--line);border-radius:11px;background:white;color:var(--muted)}.mais,.voltar{display:inline-flex;align-items:center;justify-content:center;gap:8px;border:0;background:none;color:var(--teal);font-weight:700;padding:10px 0;min-height:42px;font-size:14px}.mais:hover,.voltar:hover{text-decoration:underline;text-underline-offset:3px}.mais{margin-top:8px}.mais svg{width:17px;height:17px}.aceito{display:flex;align-items:flex-start;gap:10px;margin-top:18px;font-size:13px;line-height:1.45;color:var(--muted);cursor:pointer}.aceito input{width:18px;height:18px;margin:2px 0 0;accent-color:var(--teal);flex:none}.isca{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}.erro{font-weight:650;font-size:13px;margin-top:7px;color:var(--danger)}.enviar{border:none;background:var(--teal);color:white;padding:13px 22px;min-height:50px;border-radius:11px;font-size:16px;font-weight:720;display:flex;align-items:center;justify-content:center;transition:background .15s ease;width:100%}.enviar:hover{background:#086b5d}.enviar:disabled{opacity:.6;cursor:wait}.passos{display:flex;flex-direction:column;align-items:center;gap:5px;margin-top:24px}.passos .voltar{min-height:35px}.passos .voltar::before{content:"←";font-size:17px}.progress-top{display:flex;justify-content:space-between;gap:12px;align-items:center;color:var(--muted);font-size:13px;font-weight:600;margin-bottom:10px}.progress-top b{color:var(--teal)}.progress{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:5px;margin-bottom:28px}.progress span{height:5px;border-radius:8px;background:linear-gradient(var(--teal),var(--teal)) left/var(--cheio,0%) 100% no-repeat #e1eae6;transition:background-size .3s ease}.pronto{padding:30px 0}.pronto>svg{color:var(--teal);width:44px;height:44px}.pronto h2{margin:16px 0 10px}.pronto p{color:var(--muted)}.pronto b{overflow-wrap:anywhere}.trust{display:flex;flex-wrap:wrap;gap:12px 20px;align-items:center;color:var(--muted);font-size:14px;font-weight:600}.trust span{display:flex;align-items:center;gap:7px}.trust span:before{content:"✓";display:grid;place-items:center;width:19px;height:19px;border-radius:50%;color:var(--teal);background:var(--selected);font-size:12px;font-weight:800}.logos p{font-size:13px;color:var(--muted);font-weight:600;text-align:center;margin-bottom:15px}.logos ul{list-style:none;padding:0;display:flex;justify-content:center;flex-wrap:wrap;align-items:center;gap:16px 30px}.logos img{height:29px;width:auto;max-width:115px;object-fit:contain;mix-blend-mode:multiply}.logos{padding:25px 0}
@media(max-width:760px){header.site-header{padding:16px 20px}.marca{font-size:21px}.marca img{width:35px;height:35px}.pergunta{font-size:23px}.progress{margin-bottom:23px}.logos{padding:23px 15px}.logos ul{gap:15px 24px}.logos img{height:23px;max-width:91px}.trust{font-size:13px;gap:10px}.op{padding:14px 12px}}
@media(prefers-reduced-motion:reduce){*{scroll-behavior:auto!important;transition:none!important}}
body{background:#f6faf7}.main{max-width:1160px;margin:30px auto 0;padding:28px 0 43px;display:grid;grid-template-columns:1fr minmax(420px, .95fr);gap:68px;align-items:center}.hero{padding:25px 0 30px 16px}.hero h1{font-size:clamp(43px,5.3vw,72px);line-height:1.02;font-family:"Bricolage Grotesque",Figtree,sans-serif;letter-spacing:-.047em;max-width:590px}.hero h1 em{font-style:normal;color:var(--teal)}.hero>p{font-size:19px;max-width:420px;margin:22px 0 25px;color:var(--muted)}.hero-rule{width:46px;height:4px;background:#9ed8bd;border-radius:20px;margin-bottom:26px}.quote-card{background:white;border:1px solid #dce9e2;border-radius:25px;box-shadow:0 18px 65px rgba(23,74,55,.08);padding:32px;min-height:348px}.quote-title{font-size:14px;font-weight:700;margin-bottom:21px;color:var(--teal)}.logo-band{max-width:1160px;margin:0 auto;border-top:1px solid #dbe5e1}.op{min-height:76px}.ops.tres .op{min-height:66px}.quote-card .passos{margin-top:22px}
@media(max-width:1225px){.main{padding-left:36px;padding-right:36px;gap:42px}.hero{padding-left:0}.logo-band{margin-inline:36px}}
@media(max-width:760px){.main{margin:4px 0 0;padding:16px 20px 25px;grid-template-columns:1fr;gap:25px}.hero{padding:0}.hero-rule{display:none}.hero h1{font-size:41px;max-width:500px}.hero>p{font-size:16px;margin:12px 0 15px}.quote-card{padding:23px 19px;border-radius:19px;min-height:0}.quote-title{margin-bottom:15px}.logo-band{margin:0 20px}.op{min-height:65px}}
:root{--tinta:var(--ink);--suave:var(--muted);--linha:var(--line);--cor:var(--teal);--realce:#9ed8bd;--escuro:var(--deep);--palido:#e9f5ef}h3{margin:0}h1,h2,h3{text-wrap:balance}
.claro{--tinta:var(--ink);--suave:var(--muted);--linha:var(--line)}.faixa{padding:clamp(52px,7vw,88px) 0}.faixa h2{font-family:"Bricolage Grotesque",Figtree,sans-serif}.claro>.faixa:first-child{border-top:0}
.larg,header.site-header{max-width:1232px;padding-inline:36px}.hero{padding-left:0}.menu .enviar,.contato .enviar{display:inline-flex;width:auto}.site-header .menu .enviar{min-height:44px;font-size:15px}.site-header .menu a:not(.enviar){font-size:15px}.logo-band .logos ul{margin:0}
.conversar{display:inline-block;margin-top:22px;color:var(--teal);font-weight:650;text-underline-offset:4px}.fim .marca{font-size:18px}.fim .marca img{width:30px;height:30px}
#pronto-fone{white-space:nowrap}
@media(min-width:761px) and (max-width:900px){.main{grid-template-columns:minmax(0,1fr) minmax(0,1.1fr);gap:28px}.quote-card{padding:26px 22px}}
@media(max-width:760px){.larg,header.site-header{padding-inline:20px}.trust{margin-bottom:0}.conversar{margin-top:14px}}`;
/* ---------- link do Instagram: só o pedido, no modelo "passo a passo" (fundo azul e anel de progresso) ---------- */
const ESTILO_LINK = `*{box-sizing:border-box}html{-webkit-text-size-adjust:100%;scroll-behavior:smooth}
body{margin:0;font:400 17px/1.5 Figtree,system-ui,sans-serif;color:var(--tinta);background:var(--fundo)}
h1,h2,h3,p{margin:0}h1,h2,h3{text-wrap:balance}img{display:block;max-width:100%}[hidden]{display:none!important}
button,input{font:inherit;color:inherit}button{cursor:pointer}
.marca{display:inline-flex;align-items:center;gap:10px;font-weight:800;font-size:20px;letter-spacing:-.01em}.marca img{border-radius:10px}
.parte{min-width:0}.pergunta:focus,.pronto:focus{outline:none}
.rotulo{display:block;margin:20px 0 7px;font-weight:650;font-size:15.5px}.rotulo i{font-style:normal;font-weight:400;color:var(--suave)}
.ajuda{color:var(--suave);font-size:15px}input+.ajuda{margin-top:6px}
input[type=text],input[type=tel]{width:100%;min-height:52px;padding:10px 14px;border:1.5px solid var(--linha);border-radius:var(--raio);background:var(--campo);font-size:17px}
input::placeholder{color:var(--suave);opacity:.85}
input:focus-visible,button:focus-visible,a:focus-visible,summary:focus-visible{outline:3px solid var(--foco);outline-offset:2px}
input[aria-invalid=true]{border-color:var(--erro)}
.ops{display:grid;gap:10px;grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr));margin-top:14px}.rotulo+.ops{margin-top:0}.ops.tres{grid-template-columns:repeat(auto-fit,minmax(min(100%,150px),1fr))}
.op{position:relative;display:flex;gap:11px;align-items:flex-start;padding:14px;border:1.5px solid var(--linha);border-radius:var(--raio);background:var(--campo);cursor:pointer}
.op input{flex:none;width:20px;height:20px;margin:2px 0 0;accent-color:var(--cor)}.op b{display:block;font-weight:650;line-height:1.35}.op small{display:block;font-size:14px;line-height:1.35;color:var(--suave)}
.op:has(:checked){border-color:var(--cor);background:var(--marcado);box-shadow:inset 0 0 0 1px var(--cor)}.op:has(:focus-visible){outline:3px solid var(--foco);outline-offset:2px}.op input:focus-visible{outline:none}
.pessoa{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:0 10px;align-items:end;margin-top:14px}.pessoa .rotulo{grid-column:1/-1;margin:0 0 7px;display:flex;justify-content:space-between;gap:10px}.pessoa:has(.tirar[hidden]) input{grid-column:1/-1}
.idade{font-weight:650;color:var(--cor)}.idade.ruim{color:var(--erro)}
.tirar{width:52px;height:52px;border:1.5px solid var(--linha);border-radius:var(--raio);background:none;display:grid;place-items:center;color:var(--suave)}
.mais{display:inline-flex;align-items:center;gap:8px;min-height:46px;margin-top:14px;padding:8px 16px;border:1.5px solid var(--cor);border-radius:var(--raio);background:none;color:var(--cor);font-weight:650}
.aceito{display:flex;gap:11px;align-items:flex-start;margin-top:22px;font-size:15px;cursor:pointer}.aceito input{flex:none;width:22px;height:22px;margin:0;accent-color:var(--cor)}
.erro{margin-top:8px;color:var(--erro);font-weight:600;font-size:15px}
.enviar{display:inline-flex;align-items:center;justify-content:center;min-height:56px;padding:12px 28px;border:0;border-radius:var(--raio);background:var(--acao);color:var(--acao-tinta);font-weight:750;font-size:18px}.enviar:hover{filter:brightness(1.06)}.enviar:disabled{opacity:.6;cursor:wait}
.isca{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}
.pronto svg{color:var(--cor)}.pronto h2{margin-top:14px}.pronto p{margin-top:10px}#pronto-fone{white-space:nowrap}
@media (prefers-reduced-motion:reduce){*{transition:none!important;scroll-behavior:auto!important}}
:root{--fundo:#0b2a6f;--tinta:#fff;--suave:#b9c8ee;--linha:#4c69b4;--campo:#143686;--marcado:#1b469f;--cor:#9be05a;--foco:#fff;--erro:#ffc2b8;--acao:#9be05a;--acao-tinta:#0c2350;--raio:12px;--realce:#8fd14f;--escuro:#0b2a6f;--palido:#eef3fd}
.abre{min-height:100vh;min-height:100dvh;display:flex;flex-direction:column;background:var(--fundo)}
.topo{display:flex;justify-content:space-between;align-items:center;gap:16px;padding:20px clamp(20px,5vw,64px)}.palco h1{margin-bottom:18px;font-size:18px;font-weight:600;color:var(--cor)}
.palco{flex:1;display:grid;grid-template-columns:minmax(0,600px) minmax(0,380px);gap:clamp(32px,7vw,120px);justify-content:center;align-items:center;padding:20px clamp(20px,5vw,64px) 56px}
h2{font-family:"Bricolage Grotesque",sans-serif}.palco h2{font-size:clamp(32px,4.6vw,52px);font-weight:700;line-height:1.06;letter-spacing:-.025em}.parte h2{margin-bottom:22px}.parte h2+.ajuda{margin:-8px 0 18px}.conferir h2+.ajuda{margin:14px 0 18px}
input[type=text],input[type=tel]{min-height:58px;font-size:19px}
.passos{display:flex;gap:12px;align-items:center;margin-top:32px}.voltar{min-height:56px;padding:12px 18px;border:0;border-radius:var(--raio);background:none;color:var(--suave);font-weight:650}
.anel{position:relative}.anel svg{display:block;width:100%;height:auto}.anel path{fill:none;stroke:#27458f;stroke-width:26;stroke-linecap:round}.anel path[data-arco]{stroke:var(--c);stroke-dasharray:0 200;opacity:0;transition:stroke-dasharray .35s,opacity .2s}
.anel p{position:absolute;inset:0;display:grid;place-content:center;text-align:center;font:700 clamp(17px,2vw,22px)/1.25 "Bricolage Grotesque",sans-serif}.anel p b{display:block;font-size:2.6em;line-height:1}
@media (max-width:860px){.palco{grid-template-columns:104px minmax(0,478px);align-content:start;gap:24px 18px;padding-top:4px}.palco>div:first-child{display:contents}.palco>div:first-child>*{grid-column:1/-1}.palco>div:first-child>h1{grid-area:1/2;margin:0;line-height:1.35}.palco .anel{grid-area:1/1;width:104px}.palco .prazo,.palco .fechar{margin-top:0}.anel p{font-size:14px;line-height:1.1}.anel p b{font-size:26px}}
.aceito a{color:inherit}.fechar{margin-top:20px;font-weight:650}.prazo{display:flex;align-items:center;gap:8px;margin-top:24px;color:var(--suave);font-size:15px}.prazo svg{flex:none}
.recado{flex:1;display:grid;align-content:center;justify-items:start;gap:18px;width:min(100%,680px);margin:0 auto;padding:20px clamp(20px,5vw,64px) 96px}.recado h1{font:700 clamp(32px,4.6vw,48px)/1.08 "Bricolage Grotesque",sans-serif;letter-spacing:-.025em}.recado p{font-size:19px;color:var(--suave)}.recado .enviar{margin-top:8px;text-decoration:none}`;
// Um arco por parte do pedido, com o mesmo espaço entre eles: o fundo e, por cima, o que enche conforme as respostas.
const CORES_DO_ANEL = ["#8fd14f", "#8fd14f", "#2cc7b0", "#2cc7b0"], ULTIMA_COR = "#5b9bff";
const anel = (total) => {
  const ponto = (graus) => { const r = (graus * Math.PI) / 180; return `${(120 + 92 * Math.sin(r)).toFixed(1)} ${(120 - 92 * Math.cos(r)).toFixed(1)}`; };
  const arcos = Array.from({ length: total }, (_, i) => `M${ponto((360 / total) * i + 9)}A92 92 0 0 1 ${ponto((360 / total) * (i + 1) - 9)}`);
  return `<div class="anel"><svg viewBox="0 0 240 240" aria-hidden="true">${arcos.map((d) => `<path d="${d}"/>`).join("")}${arcos.map((d, i) => `<path data-arco="${i}" pathLength="100" d="${d}" style="--c:${i === total - 1 ? ULTIMA_COR : CORES_DO_ANEL[i]}"/>`).join("")}</svg><p id="passo" aria-live="polite"><b>1</b> de ${total}</p></div>`;
};
const RELOGIO = '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>';
const BALAO = '<path d="M20.5 11.7a8.5 8.5 0 0 1-12.6 7.5L3.5 20.5l1.3-4.3a8.5 8.5 0 1 1 15.7-4.5Z"/><path d="M9 8.6c.2-.4.6-.5.9-.4l.9 2c.1.3 0 .6-.2.8l-.5.5c.5 1 1.4 1.9 2.5 2.5l.5-.5c.2-.2.5-.3.8-.2l2 .9c.2.3.1.7-.3.9-1.4.9-3.3.4-5-1.2-1.7-1.6-2.4-3.6-1.6-5.3Z"/>';
const montarPagina = (d) => {
  const fone = normFone(d.empresa.fone ?? ""), prazo = String(d.empresa.prazo ?? "").trim();
  const lista = partesPara(d.para);
  const pedido = `<form id="pedido" novalidate data-modo="passos" data-enviar="Solicitar cotação">${RETOMADA}${tipoFixo(d.para)}${partes(lista)}${geral}<div class="passos">${BOTAO}<button class="voltar" type="button" id="voltar" hidden>Voltar</button></div>${DEMORA}</form>${conferir}${pronto}${prazo ? `<p class="prazo">${svg(RELOGIO, 18)}<span>${esc(prazo)}</span></p>` : ""}`;
  const cartao = `<div id="formulario" class="quote-card"><div class="progress-top"><span>Seu pedido</span><span id="passo" aria-live="polite"><b>1</b> de ${lista.length}</span></div><div class="progress" aria-hidden="true">${lista.map(() => "<span></span>").join("")}</div>
${pedido}</div>`;
  const titulo = "Seu plano de saúde, sem complicação";
  // Link de post do Instagram: só a marca e o pedido, sem o resto da página.
  if (d.soFormulario) return { titulo, estilo: ESTILO_LINK, corpo: `<div class="abre" id="formulario"><header class="topo">${MARCA.replace(/^<a /, "<span ").replace(/ href="[^"]*"/, "").replace(/<\/a>$/, "</span>")}</header>
<main class="palco"><div><h1>Plano de saúde: responda ${lista.length} perguntas e receba os valores no WhatsApp</h1>${pedido}<p class="fechar" id="fechar" role="status" hidden></p></div>
${anel(lista.length)}</main></div>` };
  return {
    titulo, estilo: ESTILO,
    corpo: `<header class="site-header">${MARCA}${menu}</header>
<main class="main"><div class="hero"><div class="hero-rule"></div><h1>Seu plano de saúde, <em>sem complicação.</em></h1><p>Encontre opções para você, sua família ou sua empresa. Responda algumas perguntas e receba sua cotação pelo WhatsApp.</p><div class="trust"><span>Sem compromisso</span><span>Receba pelo WhatsApp</span></div>${fone ? `<a class="conversar" href="${esc(linkDoZap(fone, d.agente))}" target="_blank" rel="noopener">Prefere conversar? Chame no WhatsApp</a>` : ""}</div>
${cartao}</main>
${d.operadoras.length ? `<section class="logo-band" aria-label="Operadoras"><div class="logos"><p>Conheça as operadoras que cotamos</p><ul>${itensDeLogo(d.operadoras)}</ul></div></section>` : ""}${secoes(d)}
${fone ? `<a class="zap-fixo" href="${esc(linkDoZap(fone, d.agente))}" target="_blank" rel="noopener" aria-label="Conversar no WhatsApp" title="Conversar no WhatsApp">${svg(BALAO, 28)}</a>` : ""}
<div class="barra-pedir" id="barra-pedir" hidden><a class="enviar" href="#formulario">Pedir cotação</a></div>`,
  };
};

export function paginaDoSite({ cidades, planos, empresa = {}, avaliacoes = [], previa = false, soFormulario = false, para = "", endereco = "", agente = "" }) {
  const m = montarPagina({ soFormulario, para, cidades, empresa, avaliacoes, agente, operadoras: operadorasDe(planos) });
  const descricao = "Informe quem vai entrar no plano e receba as opções e os valores pelo WhatsApp.";
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(m.titulo)} | HubSaúde</title>
<meta name="description" content="${descricao}">${previa || soFormulario ? '<meta name="robots" content="noindex, nofollow">' : ""}<meta name="color-scheme" content="light"><link rel="icon" type="image/png" href="/img/icone-cotador.png">
<meta property="og:title" content="${esc(m.titulo)}"><meta property="og:description" content="${descricao}"><meta property="og:image" content="${esc(endereco)}/img/previa-hubsaude.jpg">
<style>${FONTES}${PREVIA}${soFormulario ? "" : ESTILO_SECOES}${m.estilo}${ESTILO_CNPJ}${ESTILO_FORMULARIO}${ESTILO_CARGA}</style><script type="module" src="/cotacao/pagina.js"></script>${MODULOS_DA_PAGINA.map((m) => `<link rel="modulepreload" href="/cotacao/${m}.js">`).join("")}</head>
<body${previa ? ' data-previa="1"' : ""}>${previa ? `<p class="previa"><b>Prévia da página.</b> Pode preencher à vontade: nada é enviado.</p>` : ""}
<noscript><p class="previa">Para pedir a cotação, ative o JavaScript do navegador.</p></noscript>${m.corpo}</body></html>`;
}

// O que o cliente vê ao abrir um link do Instagram que não está recebendo pedidos: "fora" (a página inteira está fora do
// ar) ou "pausado" (só este link).
const INDISPONIVEL = {
  fora: ["Voltamos em breve", "O formulário de cotação está fora do ar por um momento. Tente de novo mais tarde."],
  pausado: ["Este formulário está pausado", "No momento, não estamos recebendo pedidos por este link."],
};
export function paginaIndisponivel({ motivo, empresa = {}, agente = "" }) {
  const [titulo, texto] = INDISPONIVEL[motivo], fone = normFone(empresa.fone ?? "");
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${titulo} | HubSaúde</title>
<meta name="robots" content="noindex, nofollow"><meta name="color-scheme" content="light"><link rel="icon" type="image/png" href="/img/icone-cotador.png"><style>${FONTES}${ESTILO_LINK}</style></head>
<body><div class="abre"><header class="topo">${MARCA}</header><main class="recado"><h1>${titulo}</h1><p>${texto}${fone ? " Se preferir, chame a nossa equipe." : ""}</p>${fone ? `<a class="enviar" href="${esc(linkDoZap(fone, agente))}" target="_blank" rel="noopener">Chamar no WhatsApp</a>` : ""}</main></div></body></html>`;
}

/* ---------- páginas simples: privacidade e avaliação ---------- */
const ESTILO_SIMPLES = `${FONTES}
*{box-sizing:border-box}body{margin:0;background:#f6faf7;color:#18342e;font:400 16.5px/1.6 Figtree,system-ui,sans-serif}
h1,h2{font-family:"Bricolage Grotesque",Figtree,sans-serif;letter-spacing:-.02em;line-height:1.15;margin:0}p,ul{margin:0}
header{max-width:760px;margin:0 auto;padding:22px 24px}.marca{display:inline-flex;align-items:center;gap:10px;font:750 22px/1 "Bricolage Grotesque",Figtree,sans-serif;color:#18342e;text-decoration:none}.marca img{border-radius:10px}
main{max-width:760px;margin:0 auto 48px;padding:32px clamp(20px,5vw,40px);background:#fff;border:1px solid #dbe5e1;border-radius:22px}
main h1{font-size:clamp(28px,5vw,38px)}main h2{font-size:20px;margin-top:28px}main p,main ul{margin-top:10px}main li+li{margin-top:6px}
a{color:#087d6b;font-weight:650;text-underline-offset:3px}.suave{color:#5b706b}
:focus-visible{outline:3px solid #459d8f;outline-offset:3px}
@media(max-width:600px){main{margin:0 12px 32px;border-radius:18px}header{padding:16px 20px}}`;
const simples = (titulo, corpo, estilo = "") => `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(titulo)} | HubSaúde</title>
<meta name="robots" content="noindex, nofollow"><meta name="color-scheme" content="light"><link rel="icon" type="image/png" href="/img/icone-cotador.png"><style>${ESTILO_SIMPLES}${estilo}</style></head>
<body><header><a class="marca" href="/"><img src="/img/icone-app-192.png" alt="" width="36" height="36">HubSaúde</a></header><main>${corpo}</main></body></html>`;

export function paginaPrivacidade(empresa = {}, agente = "") {
  const lista = contatos(empresa, agente).filter(([t]) => t === "WhatsApp" || t === "E-mail");
  const falar = lista.length ? lista.map(([t, v]) => `${t}: ${v}`).join(" · ") : "pelo WhatsApp que conversou com você";
  return simples("Privacidade", `<h1>Como usamos os seus dados</h1>
<p class="suave">Seguimos a Lei Geral de Proteção de Dados (LGPD). Aqui está, em poucas palavras, o que guardamos e para quê.</p>
<h2>O que guardamos</h2>
<ul><li><b>No pedido de cotação:</b> seu nome, o WhatsApp, a data de nascimento de cada pessoa, a cidade, o tipo de contratação e, se você informar, o CNPJ da empresa, a profissão e a preferência de hospital ou operadora. Guardamos também a data e o texto da autorização que você marcou.</li>
<li><b>Ao abrir um link do Instagram:</b> somamos mais uma abertura e até qual pergunta o formulário foi respondido. É só um número, sem ligação com você. Para o seu aparelho não contar duas vezes, a anotação de que ele já abriu o link fica guardada nele mesmo.</li>
<li><b>No seu aparelho, enquanto você preenche:</b> as respostas ficam guardadas no próprio navegador, para você continuar se a página fechar. Elas saem quando o pedido é enviado ou depois de 24 horas, e só chegam até nós se você enviar.</li>
<li><b>Na avaliação, se você avaliar:</b> a nota, o comentário e a cidade.</li></ul>
<h2>Para que usamos</h2>
<ul><li>Montar a cotação e falar com você pelo WhatsApp sobre ela.</li>
<li>Se você contratar, preparar a proposta com a operadora escolhida.</li>
<li>Mostrar a sua avaliação no site, só se você autorizar, com o primeiro nome, a inicial do sobrenome e a cidade.</li></ul>
<h2>Quem vê o seu pedido</h2>
<p>O pedido feito por esta página vai para a equipe do HubSaúde. O pedido feito pelo link de um vendedor, como os do Instagram, vai para esse vendedor. Se ele deixar de atender, o pedido passa para a administração ou para outro vendedor do HubSaúde.</p>
<h2>Por quanto tempo guardamos</h2>
<p>O pedido de cotação é apagado depois de ${MESES_DO_LEAD} meses sem contato entre nós. Se você contratar um plano, os dados do contrato ficam guardados enquanto forem necessários para atender você e cumprir a lei.</p>
<p>Não vendemos seus dados e não usamos para outra finalidade. A página não mostra preço e não coleta dados de pagamento.</p>
<h2>Seus direitos</h2>
<p>Você pode pedir para ver, corrigir ou apagar seus dados, e retirar a autorização de mostrar sua avaliação, a qualquer momento: ${falar}.</p>
${empresa.registro ? `<p class="suave">${esc(empresa.registro)}</p>` : ""}
<p><a href="/">Voltar para a página</a></p>`);
}

const ESTILO_AVALIAR = `
form{margin-top:22px}fieldset{border:0;margin:0;padding:0}legend{font-weight:650;margin-bottom:8px}
.notas{display:inline-flex;flex-direction:row-reverse;gap:4px}.notas input{position:absolute;opacity:0;width:1px;height:1px}
.notas label{cursor:pointer;color:#d5dcd9;padding:2px}.notas label svg{display:block;width:44px;height:44px}
.notas input:checked~label,.notas label:hover,.notas label:hover~label{color:#f2a900}
.notas input:focus-visible+label{outline:3px solid #459d8f;outline-offset:2px;border-radius:8px}
.so-leitor{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
label.campo{display:block;margin-top:20px;font-weight:650}label.campo i{font-style:normal;font-weight:400;color:#5b706b}
textarea,input[type=text]{display:block;width:100%;margin-top:6px;padding:12px 14px;border:1.5px solid #dbe5e1;border-radius:12px;font:inherit;color:inherit;background:#fff}
textarea{min-height:120px;resize:vertical}
.aceito{display:flex;gap:10px;align-items:flex-start;margin-top:20px;cursor:pointer}.aceito input{flex:none;width:20px;height:20px;margin:3px 0 0;accent-color:#087d6b}
button{margin-top:24px;min-height:52px;padding:12px 28px;border:0;border-radius:12px;background:#087d6b;color:#fff;font:inherit;font-weight:750;cursor:pointer}button:hover{background:#06695a}
.erro{margin-top:16px;padding:10px 14px;border-radius:10px;background:#fdeceb;color:#8f1f1a;font-weight:600}
.feito{display:flex;flex-direction:column;align-items:flex-start;gap:12px}.feito svg{color:#087d6b}`;

// estado: "form", "obrigado", "respondida" ou "invalida".
export function paginaAvaliar({ estado, nome = "", plano = "", erro = "", valores = {} }) {
  const cru = String(nome).trim().split(/\s+/)[0] || "";
  const primeiro = cru ? cru.charAt(0).toLocaleUpperCase("pt-BR") + cru.slice(1).toLocaleLowerCase("pt-BR") : "";
  if (estado === "invalida") return simples("Avaliação", `<h1>Este link não vale mais</h1><p>O link de avaliação venceu ou não existe. Se quiser falar com a gente, <a href="/">abra a nossa página</a>.</p>`);
  if (estado === "respondida" || estado === "obrigado") {
    return simples("Avaliação", `<div class="feito">${svg('<circle cx="12" cy="12" r="10"/><path d="m7.5 12.3 3 3 6-6.3"/>', 52)}<h1>${estado === "obrigado" ? "Obrigado pela avaliação!" : "Você já avaliou"}</h1>
<p>${estado === "obrigado" ? "Sua opinião ajuda a gente a atender cada vez melhor." : "Recebemos a sua avaliação. Obrigado!"}</p><p><a href="/">Conhecer a nossa página</a></p></div>`, ESTILO_AVALIAR);
  }
  const nota = Number(valores.nota) || 0;
  return simples("Avalie o nosso atendimento", `<h1>${primeiro ? `${esc(primeiro)}, como foi o nosso atendimento?` : "Como foi o nosso atendimento?"}</h1>
<p class="suave">${plano ? `Sobre a contratação do ${esc(plano)}. ` : ""}Leva menos de um minuto.</p>
${erro ? `<p class="erro" role="alert">${esc(erro)}</p>` : ""}
<form method="post" novalidate>
<fieldset><legend>Sua nota</legend><div class="notas">${[5, 4, 3, 2, 1].map((n) => `<input type="radio" name="nota" id="nota-${n}" value="${n}"${n === nota ? " checked" : ""}${n === 5 ? " required" : ""}><label for="nota-${n}" title="${n} de 5">${ESTRELA.replace('width="20" height="20"', "")}<span class="so-leitor">${n} ${n === 1 ? "estrela" : "estrelas"}</span></label>`).join("")}</div></fieldset>
<label class="campo" for="texto">Conte como foi <i>opcional</i></label><textarea id="texto" name="texto" maxlength="600">${esc(valores.texto ?? "")}</textarea>
<label class="campo" for="cidade">Sua cidade <i>opcional</i></label><input id="cidade" name="cidade" type="text" maxlength="80" autocomplete="address-level2" value="${esc(valores.cidade ?? "")}">
<label class="aceito"><input type="checkbox" name="autoriza" value="1"${valores.autoriza ? " checked" : ""}><span>Pode mostrar minha avaliação na página do HubSaúde, com meu primeiro nome, a inicial do sobrenome e a cidade.</span></label>
<button type="submit">Enviar avaliação</button>
</form><p class="suave" style="margin-top:18px">Veja <a href="/privacidade">como usamos seus dados</a>.</p>`, ESTILO_AVALIAR);
}
