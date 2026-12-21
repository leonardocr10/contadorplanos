// Página do site em que o cliente pede a cotação: uma pergunta por vez num cartão, com a apresentação ao lado (os campos
// e as conferências ficam em public/site-pagina.js). Nenhum preço ou plano vai para esta página.
import { esc } from "../public/js/html.js";
import { fmtFone, normFone } from "../public/js/calculo.js";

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

const montarPartes = (t) => [
  ["Para quem é o plano?", `
    <div class="ops" role="radiogroup" aria-label="Para quem é o plano">${opcao("tipo", "PF", "Para mim ou minha família", "Contratação no CPF")}${opcao("tipo", "CNPJ", "Para minha empresa", t.cnpj)}</div>${erro("tipo")}
    <div data-so="CNPJ" hidden><p class="rotulo" id="r-empresa">Qual é o tipo da empresa?</p>
    <div class="ops" role="radiogroup" aria-labelledby="r-empresa">${opcao("empresa", "mei", "MEI")}${opcao("empresa", "empresa", "Outra empresa", "LTDA, SA e outras")}</div>${erro("empresa")}</div>`],
  ["Quem vai entrar no plano?", `
    <p class="ajuda">${t.idades}</p>
    <div id="pessoas"></div>${erro("nascimentos")}
    <button type="button" class="mais" id="mais-pessoa">${svg('<path d="M12 5v14M5 12h14"/>', 18)}Incluir outra pessoa</button>`],
  [t.cidade, `
    <label class="rotulo" for="cidade">Cidade</label>
    <input id="cidade" name="cidade" type="text" maxlength="120" autocomplete="off" placeholder="${t.digite}" aria-describedby="e-cidade">${erro("cidade")}`],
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
    <label class="aceito"><input type="checkbox" id="aceito" name="aceito"><span>Autorizo o HubSaúde a usar estes dados para montar a cotação e falar comigo pelo WhatsApp.</span></label>${erro("aceito")}
    <label class="isca" aria-hidden="true">Site<input name="site" type="text" tabindex="-1" autocomplete="off"></label>`],
];
const PARTES = montarPartes({ cnpj: "CNPJ, inclusive MEI", idades: "Informe a data de nascimento de cada pessoa.", cidade: "Em qual cidade?", digite: "Digite sua cidade", plano: "Preferências do plano",
  preferencia: "Hospital ou operadora de preferência", contato: "Onde enviamos a cotação?", exemplo: "Nome completo" });
const partes = (titulo = "h2", lista = PARTES) => lista.map(([nome, html], i) => `<section class="parte" data-parte="${i}"><${titulo} class="pergunta" tabindex="-1">${nome}</${titulo}>${html}</section>`).join("");
const geral = `<p class="erro" data-erro="" role="alert" hidden></p>`;
const pronto = `<div class="pronto" id="pronto" tabindex="-1" hidden>${svg('<circle cx="12" cy="12" r="10"/><path d="m7.5 12.3 3 3 6-6.3"/>', 56)}<h2>Pedido recebido<span id="pronto-nome"></span></h2><p>Nossa equipe vai montar as opções e chamar você no WhatsApp <b id="pronto-fone"></b> com os valores.</p><button type="button" class="mais" id="novo-pedido">Fazer outro pedido</button></div>`;

const PREVIA = ".previa{padding:9px 16px;background:#ffe08a;color:#3b2c00;font-size:15px;text-align:center}";

/* ---------- a empresa ---------- */
// O texto e os contatos vêm da tela Leads Site; contato em branco não aparece.
export const SOBRE_PADRAO = "Ajudamos pessoas, famílias e empresas a escolher o plano de saúde. Comparamos as operadoras que atendem a sua cidade e explicamos valores, rede e carências antes de você decidir.";
const ESTILO_SECOES = `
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

function contatos(e) {
  const fone = normFone(e.fone ?? ""), insta = String(e.instagram ?? "").replace(/^@/, "");
  return [
    ["WhatsApp", fone && `<a href="https://wa.me/55${fone}" target="_blank" rel="noopener">${esc(fmtFone(fone))}</a>`],
    ["E-mail", e.email && `<a href="mailto:${esc(e.email)}">${esc(e.email)}</a>`],
    ["Instagram", insta && `<a href="https://www.instagram.com/${encodeURIComponent(insta)}" target="_blank" rel="noopener">@${esc(insta)}</a>`],
    ["Endereço", esc(e.endereco ?? "")], ["Atendimento", esc(e.horario ?? "")],
  ].filter(([, v]) => v);
}

// Os logotipos ficam na faixa logo abaixo do pedido; aqui só a frase de quantas operadoras e cidades.
function secoes({ operadoras, cidades, empresa }) {
  const lista = contatos(empresa), n = operadoras.length;
  const hoje = n && cidades.length ? `<p class="hoje">Hoje cotamos ${n} ${n === 1 ? "operadora" : "operadoras"}, com planos em ${cidades.length} ${cidades.length === 1 ? "cidade" : "cidades"}.</p>` : "";
  return `<div class="claro">
<section class="faixa" id="quem-somos"><div class="larg sobre"><div><h2>Quem somos</h2></div><div>${(empresa.sobre || SOBRE_PADRAO).split(/\n+/).map((p) => `<p>${esc(p)}</p>`).join("")}${hoje}</div></div></section>
<section class="faixa"><div class="larg"><h2>Para quem fazemos cotação</h2><ul class="perfis"><li><h3>Você</h3><p>Plano individual ou por adesão, pela sua profissão ou entidade de classe.</p></li><li><h3>Sua família</h3><p>Titular e dependentes no mesmo pedido, com o valor certo para cada idade.</p></li><li><h3>Sua empresa</h3><p>Planos pelo CNPJ para sócios, funcionários e dependentes, inclusive para MEI.</p></li></ul></div></section>
<section class="faixa como" id="como"><div class="larg"><h2>Como funciona</h2><ol><li><h3>Você preenche o pedido</h3><p>Datas de nascimento e cidade. É o que define o plano e o valor.</p></li><li><h3>A equipe compara</h3><p>Buscamos os planos vendidos na sua cidade para as idades que você informou.</p></li><li><h3>Você recebe no WhatsApp</h3><p>As opções chegam com valores, rede e carências, e você tira as dúvidas na conversa.</p></li></ol></div></section>
<section class="faixa"><div class="larg duvidas"><h2>Dúvidas comuns</h2><div>
<details><summary>Por que o valor não aparece aqui?</summary><p>O valor muda com a idade de cada pessoa, a cidade e o tipo de contratação. A equipe confere tudo e manda o valor certo pelo WhatsApp.</p></details>
<details><summary>Pedir a cotação me obriga a contratar?</summary><p>Não. Você recebe as opções e decide com calma.</p></details>
<details><summary>Sou MEI. Posso contratar pelo CNPJ?</summary><p>Alguns planos aceitam MEI. Escolha “Para minha empresa” e depois “MEI”, e a equipe mostra os que servem para você.</p></details>
<details><summary>Para que vocês usam os meus dados?</summary><p>Só para montar a cotação e falar com você sobre ela.</p></details></div></div></section>
<section class="faixa contato" id="contato"><div class="larg"><div><h2>${lista.length ? "Fale com a gente" : "Peça sua cotação"}</h2><p>${lista.length ? "Prefere conversar antes? Chame a equipe por um destes canais." : "Preencha o pedido, e a equipe chama você no WhatsApp."}</p><a class="enviar" href="#formulario">Pedir cotação</a></div>${lista.length ? `<dl>${lista.map(([t, v]) => `<div><dt>${t}</dt><dd>${v}</dd></div>`).join("")}</dl>` : ""}</div></section>
<footer class="fim"><div class="larg">${MARCA}${empresa.registro ? `<p>${esc(empresa.registro)}</p>` : ""}</div></footer></div>`;
}

/* ---------- a página, a partir do arquivo que o dono do cotador mandou ---------- */
const ESTILO = `:root{--ink:#18342e;--muted:#5b706b;--teal:#087d6b;--deep:#12443b;--line:#dbe5e1;--canvas:#f7faf8;--white:#fff;--selected:#e9f7f2;--radius:16px;--danger:#b3261e}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%;scroll-behavior:smooth}body{margin:0;color:var(--ink);background:var(--canvas);font-family:Figtree,system-ui,sans-serif;font-size:16px;line-height:1.5}h1,h2,p,ul{margin:0}h1,h2{line-height:1.11;letter-spacing:-.035em}h1{font-weight:780}h2{font-weight:720}button,input{font:inherit;color:inherit}button,a,input,summary{touch-action:manipulation}button{cursor:pointer}a{color:inherit}img{max-width:100%;display:block}[hidden]{display:none!important}
:focus-visible{outline:3px solid #459d8f;outline-offset:3px}.pergunta:focus,.pronto:focus{outline:none}header.site-header{display:flex;justify-content:space-between;align-items:center;gap:24px;max-width:1224px;margin:auto;padding:22px 36px}.marca{display:inline-flex;align-items:center;gap:10px;font-size:23px;font-weight:770;letter-spacing:-.045em;text-decoration:none}.marca img{width:40px;height:40px;object-fit:contain;border-radius:9px}.quote-card{min-width:0;scroll-margin-top:18px}.parte{min-width:0}.pergunta{font-size:25px;margin-bottom:12px}.pergunta+.ajuda{margin-top:-3px}.rotulo{display:block;font-size:14px;font-weight:650;margin:16px 0 7px}.rotulo i{font-weight:400;font-style:normal;color:var(--muted)}.ajuda{color:var(--muted);font-size:14px;line-height:1.5}input+.ajuda{margin-top:6px}input[type=text],input[type=tel]{width:100%;height:49px;padding:10px 13px;border:1px solid #cddbd6;border-radius:11px;background:#fff;outline-offset:2px;min-width:0}input::placeholder{color:#85938f}input[aria-invalid=true]{border-color:var(--danger)}.ops{display:grid;grid-template-columns:1fr;gap:10px;margin-top:16px}.rotulo+.ops{margin-top:8px}.op{display:flex;gap:12px;align-items:center;position:relative;padding:15px 15px;border:1px solid #cddbd6;border-radius:13px;background:#fff;cursor:pointer;transition:border-color .16s ease,background .16s ease;min-width:0}.op input{margin:0;flex:none;width:18px;height:18px;accent-color:var(--teal)}.op b{display:block;font-weight:680;line-height:1.35;font-size:15px}.op small{display:block;color:var(--muted);font-size:13px;margin-top:3px;line-height:1.35}.op:hover{border-color:#83bdae}.op:has(:checked){border-color:var(--teal);background:var(--selected);box-shadow:inset 0 0 0 1px var(--teal)}.op:has(:focus-visible){outline:3px solid #459d8f;outline-offset:2px}.op input:focus-visible{outline:none}.pessoa{display:grid;grid-template-columns:minmax(0,1fr) 49px;gap:0 8px;align-items:end;margin-top:12px}.pessoa .rotulo{grid-column:1/-1;display:flex;justify-content:space-between;gap:10px;margin:0 0 7px}.pessoa:has(.tirar[hidden]) input{grid-column:1/-1}.idade{color:var(--teal);font-weight:650}.idade.ruim{color:var(--danger)}.tirar{width:49px;height:49px;display:grid;place-items:center;border:1px solid var(--line);border-radius:11px;background:white;color:var(--muted)}.mais,.voltar{display:inline-flex;align-items:center;justify-content:center;gap:8px;border:0;background:none;color:var(--teal);font-weight:700;padding:10px 0;min-height:42px;font-size:14px}.mais:hover,.voltar:hover{text-decoration:underline;text-underline-offset:3px}.mais{margin-top:8px}.mais svg{width:17px;height:17px}.aceito{display:flex;align-items:flex-start;gap:10px;margin-top:18px;font-size:13px;line-height:1.45;color:var(--muted);cursor:pointer}.aceito input{width:18px;height:18px;margin:2px 0 0;accent-color:var(--teal);flex:none}.isca{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}.erro{font-weight:650;font-size:13px;margin-top:7px;color:var(--danger)}.enviar{border:none;background:var(--teal);color:white;padding:13px 22px;min-height:50px;border-radius:11px;font-size:16px;font-weight:720;display:flex;align-items:center;justify-content:center;transition:background .15s ease;width:100%}.enviar:hover{background:#086b5d}.enviar:disabled{opacity:.6;cursor:wait}.passos{display:flex;flex-direction:column;align-items:center;gap:5px;margin-top:24px}.passos .voltar{min-height:35px}.passos .voltar::before{content:"←";font-size:17px}.progress-top{display:flex;justify-content:space-between;gap:12px;align-items:center;color:var(--muted);font-size:13px;font-weight:600;margin-bottom:10px}.progress-top b{color:var(--teal)}.progress{display:grid;grid-template-columns:repeat(5,1fr);gap:5px;margin-bottom:28px}.progress span{height:5px;border-radius:8px;background:#e1eae6}.progress .feito{background:var(--teal)}.pronto{padding:30px 0}.pronto>svg{color:var(--teal);width:44px;height:44px}.pronto h2{margin:16px 0 10px}.pronto p{color:var(--muted)}.pronto b{overflow-wrap:anywhere}.trust{display:flex;flex-wrap:wrap;gap:12px 20px;align-items:center;color:var(--muted);font-size:14px;font-weight:600}.trust span{display:flex;align-items:center;gap:7px}.trust span:before{content:"✓";display:grid;place-items:center;width:19px;height:19px;border-radius:50%;color:var(--teal);background:var(--selected);font-size:12px;font-weight:800}.logos p{font-size:13px;color:var(--muted);font-weight:600;text-align:center;margin-bottom:15px}.logos ul{list-style:none;padding:0;display:flex;justify-content:center;flex-wrap:wrap;align-items:center;gap:16px 30px}.logos img{height:29px;width:auto;max-width:115px;object-fit:contain;mix-blend-mode:multiply}.logos{padding:25px 0}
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
const montarPagina = (d) => {
  const fone = normFone(d.empresa.fone ?? "");
  return {
    titulo: "Seu plano de saúde, sem complicação", estilo: ESTILO,
    corpo: `<header class="site-header">${MARCA}${menu}</header>
<main class="main"><div class="hero"><div class="hero-rule"></div><h1>Seu plano de saúde, <em>sem complicação.</em></h1><p>Encontre opções para você, sua família ou sua empresa. Responda algumas perguntas e receba sua cotação pelo WhatsApp.</p><div class="trust"><span>Sem compromisso</span><span>Receba pelo WhatsApp</span></div>${fone ? `<a class="conversar" href="https://wa.me/55${fone}" target="_blank" rel="noopener">Prefere conversar? Chame no WhatsApp</a>` : ""}</div>
<div id="formulario" class="quote-card"><div class="progress-top"><span>Seu pedido</span><span id="passo" aria-live="polite"><b>1</b> de ${PARTES.length}</span></div><div class="progress" aria-hidden="true">${PARTES.map((_, i) => `<span data-arco="${i}"></span>`).join("")}</div>
<form id="pedido" novalidate data-modo="passos" data-enviar="Solicitar cotação">${partes("h2")}${geral}<div class="passos"><button class="enviar" type="submit">Continuar</button><button class="voltar" type="button" id="voltar" hidden>Voltar</button></div></form>${pronto}</div></main>
${d.operadoras.length ? `<section class="logo-band" aria-label="Operadoras"><div class="logos"><p>Conheça as operadoras que cotamos</p><ul>${itensDeLogo(d.operadoras)}</ul></div></section>` : ""}${secoes(d)}`,
  };
};

export function paginaDoSite({ cidades, planos, empresa = {}, previa = false, endereco = "" }) {
  const m = montarPagina({ cidades, empresa, operadoras: operadorasDe(planos) });
  const descricao = "Informe quem vai entrar no plano e receba as opções e os valores pelo WhatsApp.";
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(m.titulo)} | HubSaúde</title>
<meta name="description" content="${descricao}">${previa ? '<meta name="robots" content="noindex, nofollow">' : ""}<meta name="color-scheme" content="light"><link rel="icon" type="image/png" href="/img/icone-cotador.png">
<meta property="og:title" content="${esc(m.titulo)}"><meta property="og:description" content="${descricao}"><meta property="og:image" content="${esc(endereco)}/img/previa-hubsaude.jpg">
<style>${FONTES}${PREVIA}${ESTILO_SECOES}${m.estilo}</style><script type="module" src="/cotacao/pagina.js"></script></head>
<body${previa ? ' data-previa="1"' : ""}>${previa ? `<p class="previa"><b>Prévia da página.</b> Pode preencher à vontade: nada é enviado.</p>` : ""}
<noscript><p class="previa">Para pedir a cotação, ative o JavaScript do navegador.</p></noscript>${m.corpo}</body></html>`;
}
