// Página do site em que o cliente pede a cotação, em três modelos. O formulário é o mesmo nos três (os campos e as
// conferências ficam em public/site-pagina.js); muda a composição. Nenhum preço ou plano vai para esta página.
import { esc } from "../public/js/html.js";
import { fmtFone, normFone } from "../public/js/calculo.js";

const FONTES = [["Figtree", "300 900", "figtree"], ["Bricolage Grotesque", "200 800", "bricolage-grotesque"]]
  .map(([nome, peso, arq]) => `@font-face{font-family:"${nome}";font-weight:${peso};font-display:swap;src:url(/fonts/${arq}-latin-wght-normal.woff2) format("woff2")}`).join("");

// Operadoras com plano ativo e logotipo no sistema.
const OPERADORAS = [["Unimed", "unimed", /^unimed/i], ["Hapvida", "hapvida", /^hapvida/i], ["Amil", "amil", /^amil/i], ["SulAmérica", "sulamerica", /^sul\s?am[eé]rica/i],
  ["PLAM", "plam", /^plam\b/i], ["Plamedh", "plamedh", /^plamedh/i], ["Aurora Saúde", "aurora", /^aurora/i], ["EVO Saúde", "evo", /^evo\b/i]];
const operadorasDe = (planos) => OPERADORAS.filter(([, , nome]) => planos.some((p) => p.ativo !== false && nome.test(p.nome)));

const svg = (d, tam = 22) => `<svg viewBox="0 0 24 24" width="${tam}" height="${tam}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const MARCA = `<span class="marca"><img src="/img/icone-app-192.png" alt="" width="38" height="38">HubSaúde</span>`;

/* ---------- campos, iguais nos três modelos ---------- */
const erro = (campo) => `<p class="erro" id="e-${campo}" data-erro="${campo}" role="alert" hidden></p>`;
const opcao = (nome, valor, titulo, texto = "") => `<label class="op"><input type="radio" name="${nome}" value="${valor}"><span><b>${titulo}</b>${texto ? `<small>${texto}</small>` : ""}</span></label>`;

const PARTES = [
  ["Para quem é o plano?", `
    <div class="ops" role="radiogroup" aria-label="Para quem é o plano">${opcao("tipo", "PF", "Para mim ou minha família", "Contratação no CPF")}${opcao("tipo", "CNPJ", "Para minha empresa", "Contratação no CNPJ, inclusive MEI")}</div>${erro("tipo")}
    <div data-so="CNPJ" hidden><p class="rotulo" id="r-empresa">Qual é o tipo da empresa?</p>
    <div class="ops" role="radiogroup" aria-labelledby="r-empresa">${opcao("empresa", "mei", "MEI")}${opcao("empresa", "empresa", "Outra empresa", "LTDA, SA e outras")}</div>${erro("empresa")}</div>`],
  ["Quem vai entrar no plano?", `
    <p class="ajuda">A idade de cada pessoa define o valor. Inclua você, se também for usar.</p>
    <div id="pessoas"></div>${erro("nascimentos")}
    <button type="button" class="mais" id="mais-pessoa">${svg('<path d="M12 5v14M5 12h14"/>', 18)}Incluir outra pessoa</button>`],
  ["Em que cidade vão usar?", `
    <label class="rotulo" for="cidade">Cidade</label>
    <input id="cidade" name="cidade" type="text" list="cidades" maxlength="120" autocomplete="off" placeholder="Comece a digitar o nome" aria-describedby="e-cidade">${erro("cidade")}`],
  ["Como prefere o plano?", `
    <p class="rotulo" id="r-quarto">Quarto em caso de internação</p>
    <div class="ops tres" role="radiogroup" aria-labelledby="r-quarto">${opcao("acomodacao", "enfermaria", "Enfermaria", "Quarto compartilhado")}${opcao("acomodacao", "apartamento", "Apartamento", "Quarto só seu")}${opcao("acomodacao", "tanto", "Tanto faz", "Quero comparar")}</div>${erro("acomodacao")}
    <div data-so="PF"><label class="rotulo" for="profissao">Profissão <i>opcional</i></label>
    <input id="profissao" name="profissao" type="text" maxlength="100" autocomplete="off" placeholder="Ex.: professora" aria-describedby="a-profissao">
    <p class="ajuda" id="a-profissao">Alguns planos são só para certas profissões.</p></div>
    <label class="rotulo" for="preferencia">Hospital ou operadora que você quer <i>opcional</i></label>
    <input id="preferencia" name="preferencia" type="text" maxlength="300" autocomplete="off" placeholder="Ex.: hospital perto de casa">`],
  ["Para onde enviamos?", `
    <label class="rotulo" for="nome">Seu nome</label>
    <input id="nome" name="nome" type="text" maxlength="120" autocomplete="name" aria-describedby="e-nome">${erro("nome")}
    <label class="rotulo" for="fone">Seu WhatsApp</label>
    <input id="fone" name="fone" type="tel" autocomplete="tel-national" placeholder="(34) 99999-0000" aria-describedby="e-fone">${erro("fone")}
    <label class="aceito"><input type="checkbox" id="aceito" name="aceito"><span>Autorizo o HubSaúde a usar estes dados para montar a cotação e falar comigo pelo WhatsApp.</span></label>${erro("aceito")}
    <label class="isca" aria-hidden="true">Site<input name="site" type="text" tabindex="-1" autocomplete="off"></label>`],
];
const partes = (titulo = "h2") => PARTES.map(([nome, html], i) => `<section class="parte" data-parte="${i}"><${titulo} class="pergunta" tabindex="-1">${nome}</${titulo}>${html}</section>`).join("");
const geral = `<p class="erro" data-erro="" role="alert" hidden></p>`;
const pronto = `<div class="pronto" id="pronto" tabindex="-1" hidden>${svg('<circle cx="12" cy="12" r="10"/><path d="m7.5 12.3 3 3 6-6.3"/>', 56)}<h2>Pedido recebido<span id="pronto-nome"></span></h2><p>Nossa equipe vai montar as opções e chamar você no WhatsApp <b id="pronto-fone"></b> com os valores.</p><button type="button" class="mais" id="novo-pedido">Fazer outro pedido</button></div>`;

/* ---------- base comum ---------- */
const BASE = `${FONTES}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%;scroll-behavior:smooth}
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
.previa{padding:9px 16px;background:#ffe08a;color:#3b2c00;font-size:15px;text-align:center}
@media (prefers-reduced-motion:reduce){*{transition:none!important;scroll-behavior:auto!important}}`;

/* ---------- a empresa: as mesmas informações nos três modelos, nas cores de cada um ---------- */
// O texto e os contatos vêm da tela Cotações do Site; contato em branco não aparece.
export const SOBRE_PADRAO = "Ajudamos pessoas, famílias e empresas a escolher o plano de saúde. Comparamos as operadoras que atendem a sua cidade e explicamos valores, rede e carências antes de você decidir.";
const ESTILO_SECOES = `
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

const menu = `<nav class="menu" aria-label="Página"><a href="#quem-somos">Quem somos</a><a href="#como">Como funciona</a><a href="#contato">Contato</a><a class="enviar" href="#formulario">Pedir cotação</a></nav>`;
const logos = (operadoras) => (operadoras.length ? `<div class="logos"><h3>Operadoras que cotamos</h3><ul>${operadoras.map(([nome, arq]) => `<li><img src="/img/logo-${arq}.png" alt="${esc(nome)}" loading="lazy"></li>`).join("")}</ul></div>` : "");

function contatos(e) {
  const fone = normFone(e.fone ?? ""), insta = String(e.instagram ?? "").replace(/^@/, "");
  return [
    ["WhatsApp", fone && `<a href="https://wa.me/55${fone}" target="_blank" rel="noopener">${esc(fmtFone(fone))}</a>`],
    ["E-mail", e.email && `<a href="mailto:${esc(e.email)}">${esc(e.email)}</a>`],
    ["Instagram", insta && `<a href="https://www.instagram.com/${encodeURIComponent(insta)}" target="_blank" rel="noopener">@${esc(insta)}</a>`],
    ["Endereço", esc(e.endereco ?? "")], ["Atendimento", esc(e.horario ?? "")],
  ].filter(([, v]) => v);
}

function secoes({ operadoras, cidades, empresa }) {
  const lista = contatos(empresa), n = operadoras.length;
  return `<div class="claro">
<section class="faixa" id="quem-somos"><div class="larg sobre"><div><h2>Quem somos</h2></div><div>${(empresa.sobre || SOBRE_PADRAO).split(/\n+/).map((p) => `<p>${esc(p)}</p>`).join("")}</div>
${n && cidades.length ? `<p class="hoje">Hoje cotamos ${n} ${n === 1 ? "operadora" : "operadoras"}, com planos em ${cidades.length} ${cidades.length === 1 ? "cidade" : "cidades"}.</p>` : "<span></span>"}${logos(operadoras)}</div></section>
<section class="faixa"><div class="larg"><h2>Para quem fazemos cotação</h2><ul class="perfis"><li><h3>Você</h3><p>Plano individual ou por adesão, pela sua profissão ou entidade de classe.</p></li><li><h3>Sua família</h3><p>Titular e dependentes no mesmo pedido, com o valor certo para cada idade.</p></li><li><h3>Sua empresa</h3><p>Planos pelo CNPJ para sócios, funcionários e dependentes, inclusive para MEI.</p></li></ul></div></section>
<section class="faixa como" id="como"><div class="larg"><h2>Como funciona</h2><ol><li><h3>Você preenche o pedido</h3><p>Datas de nascimento, cidade e o tipo de quarto. É o que define o plano e o valor.</p></li><li><h3>A equipe compara</h3><p>Buscamos os planos vendidos na sua cidade para as idades que você informou.</p></li><li><h3>Você recebe no WhatsApp</h3><p>As opções chegam com valores, rede e carências, e você tira as dúvidas na conversa.</p></li></ol></div></section>
<section class="faixa"><div class="larg duvidas"><h2>Dúvidas comuns</h2><div>
<details><summary>Por que o valor não aparece aqui?</summary><p>O valor muda com a idade de cada pessoa, a cidade e o tipo de contratação. A equipe confere tudo e manda o valor certo pelo WhatsApp.</p></details>
<details><summary>Pedir a cotação me obriga a contratar?</summary><p>Não. Você recebe as opções e decide com calma.</p></details>
<details><summary>Sou MEI. Posso contratar pelo CNPJ?</summary><p>Alguns planos aceitam MEI. Escolha “Para minha empresa” e depois “MEI”, e a equipe mostra os que servem para você.</p></details>
<details><summary>Para que vocês usam os meus dados?</summary><p>Só para montar a cotação e falar com você sobre ela.</p></details></div></div></section>
<section class="faixa contato" id="contato"><div class="larg"><div><h2>${lista.length ? "Fale com a gente" : "Peça sua cotação"}</h2><p>${lista.length ? "Prefere conversar antes? Chame a equipe por um destes canais." : "Preencha o pedido, e a equipe chama você no WhatsApp."}</p><a class="enviar" href="#formulario">Pedir cotação</a></div>${lista.length ? `<dl>${lista.map(([t, v]) => `<div><dt>${t}</dt><dd>${v}</dd></div>`).join("")}</dl>` : ""}</div></section>
<footer class="fim"><div class="larg">${MARCA}${empresa.registro ? `<p>${esc(empresa.registro)}</p>` : ""}</div></footer></div>`;
}

/* ---------- modelo 1: uma pergunta por vez; o anel do logotipo se fecha a cada resposta ---------- */
const CORES_DO_ANEL = ["#8fd14f", "#8fd14f", "#2cc7b0", "#2cc7b0", "#5b9bff"];
const pontoDoAnel = (graus) => [Math.cos, Math.sin].map((f) => (120 + 92 * f((graus - 90) * Math.PI / 180)).toFixed(1)).join(" ");
const ARCOS = PARTES.map((_, i) => `<path data-arco="${i}" d="M${pontoDoAnel(i * 72 + 9)}A92 92 0 0 1 ${pontoDoAnel(i * 72 + 63)}" style="--c:${CORES_DO_ANEL[i]}"/>`).join("");
const modelo1 = (d) => ({
  titulo: "Cotação de plano de saúde",
  estilo: `:root{--fundo:#0b2a6f;--tinta:#fff;--suave:#b9c8ee;--linha:#4c69b4;--campo:#143686;--marcado:#1b469f;--cor:#9be05a;--foco:#fff;--erro:#ffc2b8;--acao:#9be05a;--acao-tinta:#0c2350;--raio:12px;--realce:#8fd14f;--escuro:#0b2a6f;--palido:#eef3fd}
.abre{min-height:94vh;min-height:94dvh;display:flex;flex-direction:column;background:var(--fundo)}.claro{--cor:#1b469f}
.topo{display:flex;justify-content:space-between;align-items:center;gap:16px;padding:20px clamp(20px,5vw,64px)}.palco h1{margin-bottom:18px;font-size:18px;font-weight:600;color:var(--cor)}
.palco{flex:1;display:grid;grid-template-columns:minmax(0,600px) minmax(0,380px);gap:clamp(32px,7vw,120px);justify-content:center;align-items:center;padding:20px clamp(20px,5vw,64px) 56px}
h2{font-family:"Bricolage Grotesque",sans-serif}.palco h2{font-size:clamp(32px,4.6vw,52px);font-weight:700;line-height:1.06;letter-spacing:-.025em}.parte h2{margin-bottom:22px}.parte h2+.ajuda{margin:-8px 0 18px}
input[type=text],input[type=tel]{min-height:58px;font-size:19px}
.passos{display:flex;gap:12px;align-items:center;margin-top:32px}.voltar{min-height:56px;padding:12px 18px;border:0;border-radius:var(--raio);background:none;color:var(--suave);font-weight:650}
.anel{position:relative}.anel svg{display:block;width:100%;height:auto}.anel path{fill:none;stroke:#27458f;stroke-width:26;stroke-linecap:round;transition:stroke .35s}.anel path.feito{stroke:var(--c)}
.anel p{position:absolute;inset:0;display:grid;place-content:center;text-align:center;font:700 clamp(17px,2vw,22px)/1.25 "Bricolage Grotesque",sans-serif}.anel p b{display:block;font-size:2.6em;line-height:1}
@media (max-width:860px){.palco{grid-template-columns:minmax(0,600px);align-content:start;gap:22px;padding-top:4px}.anel{order:-1;width:104px}.anel p{font-size:14px;line-height:1.1}.anel p b{font-size:26px}}`,
  corpo: `<div class="abre" id="formulario"><header class="topo">${MARCA}${menu}</header>
<main class="palco"><div><h1>Plano de saúde: responda 5 perguntas e receba os valores no WhatsApp</h1><form id="pedido" novalidate data-modo="passos">${partes()}${geral}
<div class="passos"><button class="enviar" type="submit">Continuar</button><button class="voltar" type="button" id="voltar" hidden>Voltar</button></div></form>${pronto}</div>
<div class="anel"><svg viewBox="0 0 240 240" aria-hidden="true">${ARCOS}</svg><p id="passo" aria-live="polite"><b>1</b> de ${PARTES.length}</p></div></main></div>${secoes(d)}`,
});

/* ---------- modelo 2: página completa, com o formulário no alto ---------- */
const modelo2 = (d) => ({
  titulo: "Plano de saúde para você, sua família ou sua empresa",
  estilo: `:root{--fundo:#fff;--tinta:#0d2b27;--suave:#54706b;--linha:#bdd0cb;--campo:#fff;--marcado:#e9f6f1;--cor:#0b6b52;--foco:#7ac7b0;--erro:#b3261e;--acao:#0b6b52;--acao-tinta:#fff;--raio:9px;--realce:#8fd14f;--escuro:#0b3b30;--palido:#eef7f3}
.topo{display:flex;justify-content:space-between;align-items:center;gap:14px;padding-top:18px;padding-bottom:18px}
.hero{background:linear-gradient(#e4f3ee 0 0) top/100% 560px no-repeat}.hero .duas{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,520px);gap:clamp(28px,5vw,72px);align-items:start;padding-top:36px;padding-bottom:24px}
h1{font-size:clamp(36px,5vw,58px);line-height:1.04;font-weight:800;letter-spacing:-.03em}.chamada{margin-top:18px;max-width:34em;font-size:19px}.apresenta .ligar{display:inline-block;margin-top:22px;color:var(--cor);font-weight:650;text-underline-offset:5px}
.ficha{background:#fff;border:1px solid #cfe0db;border-radius:16px;padding:clamp(20px,3vw,32px);box-shadow:0 18px 40px -24px #0b3b3080;scroll-margin-top:16px}
.ficha form>h2{font-size:26px;font-weight:800;letter-spacing:-.02em;line-height:1.15}.ficha h3{font-size:18px;font-weight:750;margin-top:28px}.ficha h3+.ajuda{margin-top:4px}.ficha h3+.ops{margin-top:10px}.ficha h3+.rotulo{margin-top:8px}.ficha .enviar{width:100%;margin-top:24px}
.pronto h2{font-size:28px;font-weight:800;line-height:1.15}
@media (min-width:901px){.apresenta{position:sticky;top:36px}}
@media (max-width:900px){.hero .duas{grid-template-columns:minmax(0,1fr);padding-top:18px}}`,
  corpo: `<div class="hero"><header class="larg topo">${MARCA}${menu}</header>
<main class="larg duas"><div class="apresenta"><h1>Plano de saúde para você, sua família ou sua empresa</h1><p class="chamada">Conte quem vai entrar no plano e em que cidade. Nossa equipe compara as operadoras e manda as opções, com os valores, pelo seu WhatsApp.</p><a class="ligar" href="#quem-somos">Conheça a empresa</a></div>
<div class="ficha" id="formulario"><form id="pedido" novalidate><h2>Peça sua cotação</h2>${partes("h3")}${geral}<button class="enviar" type="submit">Enviar pedido</button></form>${pronto}</div></main></div>${secoes(d)}`,
});

/* ---------- modelo 3: o pedido se preenche ao lado enquanto a pessoa responde ---------- */
const LINHAS = [["tipo", "Plano"], ["pessoas", "Pessoas"], ["cidade", "Cidade"], ["quarto", "Quarto"], ["nome", "Nome"], ["fone", "WhatsApp"]];
const modelo3 = (d) => ({
  titulo: "Monte seu pedido de cotação de plano de saúde",
  estilo: `:root{--fundo:#f2f7e9;--tinta:#12332f;--suave:#55706a;--linha:#b9cbb0;--campo:#fff;--marcado:#e0f4ee;--cor:#087a6c;--foco:#12332f;--erro:#b3261e;--acao:#087a6c;--acao-tinta:#fff;--raio:14px;--realce:#a9d94a;--escuro:#0a4f47;--palido:#f2f7e9}
h1,h2{font-family:"Bricolage Grotesque",sans-serif}.mesa{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,430px);grid-template-areas:"topo topo" "cab nota" "form nota";grid-template-rows:auto auto 1fr;gap:0 clamp(32px,6vw,96px);max-width:1200px;margin:0 auto;padding:26px clamp(18px,4vw,44px) 72px}
.topo{grid-area:topo;display:flex;justify-content:space-between;align-items:center;gap:14px;margin-bottom:44px}.cab{grid-area:cab}.cab h1{font-size:clamp(38px,5.4vw,66px);line-height:1;font-weight:750;letter-spacing:-.035em}.cab p{margin-top:16px;max-width:36em;font-size:19px;color:var(--suave)}
.meio{grid-area:form;min-width:0}.parte{padding:34px 0;border-top:2px solid #d3e0c6}.parte:first-child{margin-top:36px}.parte h2{font-size:27px;font-weight:700;letter-spacing:-.02em;line-height:1.15}.parte h2+.ajuda{margin-top:6px}
.nota{grid-area:nota;position:sticky;top:24px;align-self:start;background:#0a4f47;color:#fff;border-radius:22px;padding:28px 28px 26px}
.nota h2{font-size:24px;font-weight:700;line-height:1.15}.nota dl{margin:18px 0 0}.nota dl div{display:grid;grid-template-columns:92px minmax(0,1fr);gap:12px;padding:11px 0;border-bottom:1.5px dashed #3d7d73}.nota dt{color:#a9d3ca;font-size:15px}.nota dd{margin:0;font-weight:650;min-height:1.5em;overflow-wrap:anywhere}
.nota .valor{margin-top:18px;font-size:15px;color:#cfe8e2}.nota .enviar{width:100%;margin-top:18px;background:#c5ec6f;color:#12332f}.nota .erro{color:#ffd0c8}.nota :focus-visible{outline-color:#fff}
.pronto{margin-top:36px;padding:34px;background:#fff;border-radius:22px}.pronto h2{font-size:32px;line-height:1.1}
@media (max-width:900px){.mesa{grid-template-columns:minmax(0,1fr);grid-template-areas:"topo" "cab" "form" "nota";grid-template-rows:none;padding-bottom:40px}.nota{position:static}.topo{margin-bottom:28px}.parte{padding:28px 0}.parte:first-child{margin-top:26px}}`,
  corpo: `<main class="mesa" id="formulario"><header class="topo">${MARCA}${menu}</header><div class="cab"><h1>Monte seu pedido. A gente compara os planos.</h1><p>Conte quem vai usar o plano. As opções e os valores chegam pelo WhatsApp.</p></div>
<div class="meio"><form id="pedido" novalidate data-modo="nota">${partes()}</form>${pronto}</div>
<aside class="nota" id="nota" aria-label="Seu pedido"><h2>Seu pedido</h2><dl>${LINHAS.map(([id, nome]) => `<div><dt>${nome}</dt><dd data-nota="${id}"></dd></div>`).join("")}</dl><p class="valor">Os valores chegam pelo WhatsApp, depois que a equipe comparar os planos.</p>${geral}<button class="enviar" type="submit" form="pedido">Enviar pedido</button></aside></main>${secoes(d)}`,
});

const MODELOS = { 1: modelo1, 2: modelo2, 3: modelo3 };

export function paginaDoSite(modelo, { cidades, planos, empresa = {}, previa = false, endereco = "" }) {
  const m = MODELOS[modelo]({ cidades, empresa, operadoras: operadorasDe(planos) });
  const descricao = "Informe quem vai entrar no plano e receba as opções e os valores pelo WhatsApp.";
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(m.titulo)} | HubSaúde</title>
<meta name="description" content="${descricao}">${previa ? '<meta name="robots" content="noindex, nofollow">' : ""}<meta name="color-scheme" content="light"><link rel="icon" type="image/png" href="/img/icone-cotador.png">
<meta property="og:title" content="${esc(m.titulo)}"><meta property="og:description" content="${descricao}"><meta property="og:image" content="${esc(endereco)}/img/previa-hubsaude.jpg">
<style>${BASE}${ESTILO_SECOES}${m.estilo}</style><script type="module" src="/cotacao/pagina.js"></script></head>
<body data-modelo="${modelo}"${previa ? ' data-previa="1"' : ""}>${previa ? `<p class="previa"><b>Prévia do modelo ${modelo}.</b> Pode preencher à vontade: nada é enviado.</p>` : ""}
<noscript><p class="previa">Para pedir a cotação, ative o JavaScript do navegador.</p></noscript>${m.corpo}
<datalist id="cidades">${cidades.map((c) => `<option value="${esc(c.rotulo)}">`).join("")}</datalist></body></html>`;
}

export const paginaForaDoAr = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Página fora do ar</title><body style="font-family:system-ui,sans-serif;padding:32px"><h1>Esta página não está no ar</h1><p>Se você já fala com o seu corretor, peça a cotação a ele pelo WhatsApp.</p></body></html>`;
