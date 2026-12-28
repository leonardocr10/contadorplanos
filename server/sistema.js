// Atualização pelo próprio cotador: baixa a versão nova do GitHub e reinicia. Também volta para a versão de antes da última
// atualização, uma vez: os dados só voltam junto se a versão de antes não conseguir abrir o banco de agora.
// Os comandos são fixos: nada do que vem da tela entra neles.
import { execFile, execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { bancoServe, gravarAtualizacao, lerAtualizacao, prepararCopia, trocarBanco, versaoDoArquivo } from "./voltar-versao.js";

export const CODIGO_REINICIAR = 75;

// Erro com uma mensagem que a tela pode mostrar.
export class ErroDoSistema extends Error {}

// fazerBackup(tipo) devolve o nome da cópia, guardada em pastaCopias. reiniciar(antesDeSair): antesDeSair roda com o banco já fechado.
export function criarSistema({ raiz, reiniciar, podeReiniciar, rodarGit, fazerBackup = () => {}, pastaDados = "", pastaCopias = "" }) {
  const caminhoBanco = join(pastaDados, "cotador.db");
  const git = rodarGit ?? ((...args) => new Promise((ok, erro) => {
    execFile("git", ["-C", raiz, ...args], { timeout: 120_000, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never" } }, (e, stdout, stderr) => {
      if (e) erro(new Error(String(stderr || e.message).trim()));
      else ok(String(stdout).trim());
    });
  }));
  const commitAtual = () => git("rev-parse", "HEAD");
  const descrever = async (...qual) => {
    const [commit, data] = (await git("log", "-1", "--format=%h|%cI", ...qual)).split("|");
    return { commit, data };
  };
  let emAndamento = false;
  // Sem a cópia de segurança, nada muda.
  const guardarDados = async (tipo, oQue) => {
    try {
      return await fazerBackup(tipo);
    } catch (e) {
      throw new ErroDoSistema(`Não ${oQue}: o backup de segurança falhou (${e.message}).`);
    }
  };
  // A versão para a qual dá para voltar, ou null: só a de antes da última atualização feita pela tela, e se ninguém mexeu
  // no código depois dela.
  const anterior = async () => {
    const r = pastaDados ? lerAtualizacao(pastaDados) : null;
    if (!r || await commitAtual() !== r.para) return null;
    return { ...r, ...await descrever(r.de), dadosVoltam: !bancoServe(caminhoBanco, r.banco) };
  };

  return {
    async versao() {
      // Sem conseguir ler a anterior, a tela ainda mostra a de agora.
      const volta = await anterior().catch(() => null);
      return { ...await descrever(), anterior: volta && { commit: volta.commit, data: volta.data, atualizadoEm: volta.quando, dadosVoltam: volta.dadosVoltam } };
    },
    async voltar() {
      if (emAndamento) return { ocupado: true };
      emAndamento = true;
      try {
        const r = await anterior();
        if (!r) throw new ErroDoSistema("Não há uma versão anterior para voltar.");
        const reiniciando = podeReiniciar();
        if (r.dadosVoltam && !reiniciando) throw new ErroDoSistema("Para voltar esta versão, abra o cotador pelo iniciar.bat.");
        // Prepara a cópia antes do backup de segurança: ele apaga as mais antigas, e esta poderia ser uma delas.
        const preparado = `${caminhoBanco}.anterior`;
        try {
          if (r.dadosVoltam) {
            try {
              prepararCopia(join(pastaCopias, r.copia || "sem-copia"), preparado);
            } catch (e) {
              throw new ErroDoSistema(`Não voltei a versão: ${e.message}.`);
            }
          }
          await guardarDados("antes-de-voltar", "voltei a versão");
          // --keep: um arquivo alterado à mão no servidor faz o git recusar, em vez de perder a alteração.
          await git("reset", "--keep", r.de);
        } catch (e) {
          rmSync(preparado, { force: true });
          throw e;
        }
        gravarAtualizacao(pastaDados, null);
        const trocar = () => {
          try {
            trocarBanco(preparado, caminhoBanco);
          } catch (e) {
            // A versão de antes não abriria o banco de agora: o código volta para a de agora, e nada muda.
            execFileSync("git", ["-C", raiz, "reset", "--keep", r.para]);
            gravarAtualizacao(pastaDados, r);
            rmSync(preparado, { force: true });
            throw e;
          }
        };
        if (reiniciando) setTimeout(() => reiniciar(r.dadosVoltam ? trocar : undefined), 500);
        return { voltou: true, reiniciando };
      } finally {
        emAndamento = false;
      }
    },
    async atualizar() {
      if (emAndamento) return { ocupado: true };
      emAndamento = true;
      try {
        const antes = await commitAtual();
        await git("fetch", "--quiet");
        if (await git("rev-list", "--count", "HEAD..@{u}") === "0") return { atualizado: false };
        const copia = await guardarDados("antes-de-atualizar", "atualizei");
        await git("pull", "--ff-only");
        const depois = await commitAtual();
        if (antes === depois) return { atualizado: false };
        try {
          if (pastaDados) gravarAtualizacao(pastaDados, { de: antes, para: depois, quando: new Date().toISOString(), copia, banco: versaoDoArquivo(caminhoBanco) });
        } catch (e) {
          // A atualização vale mesmo assim; só o botão de voltar não aparece.
          console.error("Atualização: não deu para anotar a versão anterior.", e.message);
        }
        const reiniciando = podeReiniciar();
        // Espera a resposta chegar à tela antes de encerrar.
        if (reiniciando) setTimeout(reiniciar, 500);
        return { atualizado: true, reiniciando };
      } finally {
        emAndamento = false;
      }
    },
  };
}
