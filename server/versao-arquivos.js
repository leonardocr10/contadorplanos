// Abertura rápida da tela: os scripts e o estilo vão com a versão dos arquivos no endereço (js/app.js?v=...). Com a
// versão, o navegador guarda cada um de vez e abre a tela sem conferir dezenas de arquivos com o servidor, o que
// pela internet custa uma ida e volta por arquivo. Quando uma atualização muda qualquer arquivo, a versão muda, a
// tela (sempre conferida) passa a pedir os endereços novos, e a atualização vale na hora, como antes.
// Sem a versão no endereço (pedidos antigos ou de outras páginas), tudo continua como era: sempre conferido.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { minificar, semAnotacoes } from "./minificar.js";

const ANO = 365 * 24 * 60 * 60;
const PASTAS = ["js", "css"];
// Os imports de um módulo para outro (./x.js e ../x.js), que levam a mesma versão.
const IMPORT = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(["'])(\.\.?\/[\w./-]+\.js)\2/g;
// Scripts e estilo pedidos pela tela.
const NA_TELA = /(\b(?:src|href)=")((?:js|css)\/[\w-]+\.(?:js|css))(")/g;

export const versionarImports = (codigo, versao) => codigo.replace(IMPORT, (_, antes, aspas, caminho) => `${antes}${aspas}${caminho}?v=${versao}${aspas}`);
export const versionarTela = (html, versao) => html.replace(NA_TELA, (_, antes, caminho, depois) => `${antes}${caminho}?v=${versao}${depois}`);

export function criarVersaoDosArquivos(pastaPublica, { agora = () => Date.now() } = {}) {
  let assinatura = "", versao = "", conferidoEm = -Infinity;
  const prontos = new Map();
  const arquivos = () => [
    "index.html",
    ...PASTAS.flatMap((p) => readdirSync(join(pastaPublica, p)).filter((n) => /\.(js|css)$/.test(n)).sort().map((n) => `${p}/${n}`)),
  ];
  // A versão vem do conteúdo: depois de uma atualização que não mudou nada, continua a mesma. Os arquivos são
  // conferidos no máximo a cada 2 segundos (só a data e o tamanho; o conteúdo, só quando algo mudou).
  function atual() {
    if (agora() - conferidoEm < 2000) return versao;
    conferidoEm = agora();
    const lista = arquivos();
    const nova = lista.map((a) => { const s = statSync(join(pastaPublica, a)); return `${a}:${s.size}:${s.mtimeMs}`; }).join("|");
    if (nova !== assinatura) {
      const hash = createHash("sha256");
      for (const a of lista) hash.update(a).update("\0").update(readFileSync(join(pastaPublica, a))).update("\0");
      assinatura = nova;
      versao = hash.digest("base64url").slice(0, 12);
      prontos.clear();
    }
    return versao;
  }
  const pronto = (chave, montar) => {
    if (!prontos.has(chave)) prontos.set(chave, montar());
    return prontos.get(chave);
  };

  return function versaoDosArquivos(req, res, next) {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    let v;
    try {
      v = atual();
    } catch {
      return next();
    }
    if (req.path === "/" || req.path === "/index.html") {
      res.setHeader("Cache-Control", "private, no-cache");
      return res.type("html").send(pronto("index.html", () => versionarTela(semAnotacoes(readFileSync(join(pastaPublica, "index.html"), "utf8")), v)));
    }
    const m = /^\/(js|css)\/([\w-]+\.(js|css))$/.exec(req.path);
    if (!m) return next();
    // Minificado uma vez por versão (ver minificar.js); a versão entra nos imports depois.
    const minificado = () => minificar(readFileSync(join(pastaPublica, m[1], m[2]), "utf8"), m[3]);
    // Versão de outra época (tela aberta antes de uma atualização) ou sem versão: vai sempre conferido.
    const comVersao = req.query.v === v;
    let corpo;
    try {
      corpo = comVersao
        ? pronto(`${m[1]}/${m[2]}`, () => (m[3] === "js" ? versionarImports(minificado(), v) : minificado()))
        : pronto(`sem-versao:${m[1]}/${m[2]}`, minificado);
    } catch {
      return next();
    }
    res.setHeader("Cache-Control", comVersao ? `private, max-age=${ANO}, immutable` : "private, no-cache");
    res.type(m[3] === "js" ? "text/javascript" : "css").send(corpo);
  };
}
