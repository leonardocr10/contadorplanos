// Scripts e estilo vão para o navegador minificados: sem comentários, sem espaços e com nomes internos curtos.
// Os arquivos do projeto continuam como estão; a versão minificada é feita na memória, uma vez por arquivo.
// Isso deixa as telas mais leves, mas não é proteção: tudo o que é sensível fica no servidor.
// Sem o esbuild instalado, ou com COTADOR_SEM_MINIFICAR=1 (para investigar um erro), vai o arquivo original.
import { createRequire } from "node:module";

let esbuild = null;
try {
  esbuild = createRequire(import.meta.url)("esbuild");
} catch {
  // Dependências ainda não instaladas: o cotador funciona com os arquivos originais.
}

export const minificacaoLigada = () => !!esbuild && process.env.COTADOR_SEM_MINIFICAR !== "1";

// Sem "format": nos módulos, os nomes internos encurtam e os exports ficam; nos scripts comuns (cor-sistema.js,
// menu-lateral.js), os nomes globais ficam como estão. Nenhuma tela depende do nome de uma função.
export function minificar(codigo, tipo) {
  if (!minificacaoLigada()) return codigo;
  try {
    return esbuild.transformSync(codigo, {
      loader: tipo === "css" ? "css" : "js",
      minify: true,
      legalComments: "none",
      sourcemap: false,
      charset: "utf8",
    }).code;
  } catch (e) {
    // Um arquivo que o esbuild não entenda vai como está: a tela não pode parar por causa da minificação.
    console.error(`Minificação: o arquivo ficou sem minificar (${e.message.split("\n")[0]}).`);
    return codigo;
  }
}

// As anotações do HTML são para quem mantém o projeto: não vão para o navegador.
export const semAnotacoes = (html) => (minificacaoLigada()
  ? html.replace(/^[ \t]*<!--[\s\S]*?-->[ \t]*\r?\n/gm, "").replace(/<!--[\s\S]*?-->/g, "")
  : html);

// Para os arquivos entregues direto do disco: minifica uma vez e refaz só quando o arquivo muda.
export function criarCacheMinificado({ lerArquivo, dataDoArquivo }) {
  const prontos = new Map();
  return (caminho, tipo) => {
    const marca = dataDoArquivo(caminho);
    const p = prontos.get(caminho);
    if (p?.marca === marca) return p.codigo;
    const codigo = minificar(lerArquivo(caminho), tipo);
    prontos.set(caminho, { marca, codigo });
    return codigo;
  };
}
