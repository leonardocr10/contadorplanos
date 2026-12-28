// Backup automático: uma cópia por dia e outra antes de cada atualização, sem ninguém precisar lembrar.
// Cada cópia é um arquivo só (banco, documentos e imagens), igual ao do botão Fazer backup: volta pelo Restaurar backup.
import { copyFile, rename, rm } from "node:fs/promises";
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, statfsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { VERSAO_DO_BANCO, completarCopia } from "./db.js";
import { completarCopiaSemTravar } from "./completar-copia.js";
import { tamanhoDaPasta } from "./documentos-disco.js";

// A cópia do dia sai na primeira volta depois desta hora; com o cotador fechado de madrugada, sai ao abrir.
export const HORA_DO_BACKUP = 3;
// Ficam as 7 cópias diárias mais novas, a mais nova de cada uma das últimas 5 semanas e 3 de antes de atualizar.
const DIARIOS = 7, SEMANAS = 5, DE_ATUALIZACAO = 3;
const VOLTA = 15 * 60_000, DIA = 86_400_000;
const FOLGA = 100 * 1024 * 1024;
// Só arquivos com estes nomes são apagados: as cópias feitas à mão nunca entram na limpeza.
const NOME = /^cotador-(diario|antes-de-atualizar|antes-de-voltar)-(\d{4})-(\d{2})-(\d{2})_(\d{2})(\d{2})(\d{2})\.db$/;

// Cópias feitas à mão, na pasta backups: as do backup.bat, as de antes de restaurar e as de manutenção.
const A_MAO = /^(cotador-.*\.db|uploads-\d{4}-\d{2}-\d{2}_\d{4})$/;
// Prazos que o administrador pode escolher para elas, em dias. 0 = nunca apagar.
export const PRAZOS_DAS_COPIAS = [0, 7, 15, 30, 60, 90, 180];

const p2 = (n) => String(n).padStart(2, "0");
const diaDe = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const nomeDe = (tipo, d) => `cotador-${tipo}-${diaDe(d)}_${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}.db`;

// As cópias de uma pasta, da mais nova para a mais antiga.
export function listarCopias(pasta) {
  if (!existsSync(pasta)) return [];
  return readdirSync(pasta).flatMap((nome) => {
    const m = NOME.exec(nome);
    return m ? [{ nome, tipo: m[1], dia: `${m[2]}-${m[3]}-${m[4]}`, quando: new Date(+m[2], m[3] - 1, +m[4], +m[5], +m[6], +m[7]) }] : [];
  }).sort((a, b) => b.quando - a.quando);
}

// Quais cópias já podem sair.
export function copiasVencidas(copias) {
  const diarios = copias.filter((c) => c.tipo === "diario"), ficam = new Set(diarios.slice(0, DIARIOS));
  const semanas = new Map();
  for (const c of diarios) {
    const semana = Math.floor(Date.parse(`${c.dia}T00:00:00Z`) / (7 * DIA));
    if (!semanas.has(semana)) semanas.set(semana, c);
  }
  for (const c of [...semanas.values()].slice(0, SEMANAS)) ficam.add(c);
  for (const c of copias.filter((x) => x.tipo !== "diario").slice(0, DE_ATUALIZACAO)) ficam.add(c);
  return copias.filter((c) => !ficam.has(c));
}

export function listarCopiasAMao(pasta) {
  if (!existsSync(pasta)) return [];
  return readdirSync(pasta, { withFileTypes: true }).filter((d) => A_MAO.test(d.name) && (d.name.endsWith(".db") ? d.isFile() : d.isDirectory())).map((d) => {
    const caminho = join(pasta, d.name), s = statSync(caminho);
    const tamanho = d.isFile() ? s.size : readdirSync(caminho, { withFileTypes: true }).reduce((n, f) => n + (f.isFile() ? statSync(join(caminho, f.name)).size : 0), 0);
    // A cópia de um arquivo guarda a data de alteração do original: vale a mais nova entre ela e a de criação.
    return { nome: d.name, caminho, tamanho, quando: Math.max(s.mtimeMs, s.birthtimeMs) };
  });
}

function limpar(pasta) {
  // Cópia interrompida no meio (o cotador foi fechado): o pedaço que ficou não serve.
  for (const n of readdirSync(pasta)) if (n.endsWith(".db.parcial") && NOME.test(n.slice(0, -8))) rmSync(join(pasta, n), { force: true });
  for (const c of copiasVencidas(listarCopias(pasta))) rmSync(join(pasta, c.nome), { force: true });
}

// pastaExtra (BACKUP_PASTA_EXTRA no .env): outra pasta que recebe as mesmas cópias, como um HD externo, uma pasta
// de rede ou a pasta sincronizada de um serviço de nuvem, para não perder tudo se este computador estragar.
export function criarBackupAutomatico({ caminhoBanco, pastaImagens, pastaDocumentos, pasta, pastaExtra = "", pastaAMao = "", lerPrazo = () => 0, relogio = () => new Date() }) {
  let erro = "", erroExtra = "", timer = null, copiandoExtra = null, faltando = 0, fila = Promise.resolve(), andamento = 0;
  const pastas = { pastaImagens, pastaDocumentos };

  // O nome definitivo só aparece depois de conferida: uma cópia pela metade nunca parece boa.
  function comecar(tipo) {
    mkdirSync(pasta, { recursive: true });
    const nome = nomeDe(tipo, relogio()), final = join(pasta, nome), parcial = `${final}.parcial`;
    const disco = statfsSync(pasta);
    if (disco.bavail * disco.bsize < statSync(caminhoBanco).size + tamanhoDaPasta(pastaDocumentos) + tamanhoDaPasta(pastaImagens) + FOLGA) throw new Error("não há espaço no disco para o backup");
    try {
      rmSync(parcial, { force: true });
      const origem = new DatabaseSync(caminhoBanco);
      try {
        origem.prepare("VACUUM INTO ?").run(parcial);
      } finally {
        origem.close();
      }
    } catch (e) {
      rmSync(parcial, { force: true });
      throw e;
    }
    return { nome, parcial, final };
  }

  async function copiarParaExtra(nome) {
    const parcial = join(pastaExtra, `${nome}.parcial`);
    try {
      // A pasta não é criada: se o HD externo estiver desligado, o aviso precisa aparecer.
      if (!existsSync(pastaExtra)) throw new Error("a pasta não foi encontrada");
      await copyFile(join(pasta, nome), parcial);
      await rename(parcial, join(pastaExtra, nome));
      limpar(pastaExtra);
      erroExtra = "";
    } catch (e) {
      await rm(parcial, { force: true }).catch(() => {});
      erroExtra = e.message;
      console.error(`Backup: não consegui copiar para ${pastaExtra}.`, e.message);
    }
  }

  function terminar({ nome, parcial, final }, r) {
    renameSync(parcial, final);
    erro = "";
    faltando = r.faltando;
    if (faltando) console.error(`Backup: ${faltando} documento(s) não estão na pasta ${pastaDocumentos} e ficaram de fora da cópia.`);
    try { limpar(pasta); } catch (e) { console.error("Backup: não consegui apagar as cópias antigas.", e.message); }
    if (pastaExtra) copiandoExtra = (copiandoExtra ?? Promise.resolve()).then(() => copiarParaExtra(nome));
    console.log(`Backup automático salvo: ${join(pasta, nome)}`);
    return nome;
  }

  function falhou(e, copia) {
    if (copia) rmSync(copia.parcial, { force: true });
    erro = e.message;
    console.error("Backup automático: não deu certo.", e.message);
    return e;
  }

  // Faz a cópia sem parar o cotador e devolve o nome dela; se não der, lança o erro (que também aparece na tela Backup).
  // Uma de cada vez: a segunda espera a primeira.
  function fazer(tipo) {
    andamento++;
    const vez = fila.then(async () => {
      let copia;
      try {
        copia = comecar(tipo);
        return terminar(copia, await completarCopiaSemTravar(copia.parcial, pastas));
      } catch (e) {
        throw falhou(e, copia);
      } finally {
        andamento--;
      }
    });
    fila = vez.catch(() => {});
    return vez;
  }

  // Ao abrir, antes de atender alguém: aqui pode esperar.
  function fazerAgora(tipo) {
    let copia;
    try {
      copia = comecar(tipo);
      return terminar(copia, completarCopia(copia.parcial, pastas));
    } catch (e) {
      throw falhou(e, copia);
    }
  }

  const passaramDe = (dias) => (dias > 0 ? listarCopiasAMao(pastaAMao).filter((c) => relogio().getTime() - c.quando > dias * DIA) : []);

  // Apaga de vez as cópias à mão que passaram do prazo. Sem nenhuma cópia automática guardada, não apaga nada.
  function limparAMao() {
    if (!pastaAMao || !listarCopias(pasta).length) return 0;
    let n = 0;
    for (const c of passaramDe(lerPrazo())) {
      try {
        rmSync(c.caminho, { recursive: true, force: true });
        n++;
      } catch (e) {
        console.error(`Backup: não consegui apagar ${c.nome}.`, e.message);
      }
    }
    if (n) console.log(`Backup: ${n} cópia(s) antiga(s) apagada(s), com mais de ${lerPrazo()} dias.`);
    return n;
  }

  async function doDia() {
    const agora = relogio();
    if (andamento) return null;
    if (agora.getHours() < HORA_DO_BACKUP) return null;
    if (listarCopias(pasta).some((c) => c.tipo === "diario" && c.dia === diaDe(agora))) return null;
    try {
      const nome = await fazer("diario");
      limparAMao();
      return nome;
    } catch {
      return null; // tenta de novo na próxima volta
    }
  }

  return {
    fazer,
    doDia,
    limparAMao,
    extraPronta: () => copiandoExtra ?? Promise.resolve(),
    // Ao abrir, antes de tocar no banco: se a versão nova vai mudar a estrutura dele, guarda uma cópia de como estava.
    // Vale também para quem atualizou por fora da tela (git pull). Sem conseguir copiar, o cotador abre e avisa.
    antesDeMigrar() {
      if (!existsSync(caminhoBanco)) return null;
      const db = new DatabaseSync(caminhoBanco);
      let versao;
      try {
        versao = db.prepare("PRAGMA user_version").get().user_version;
      } finally {
        db.close();
      }
      if (versao === 0 || versao >= VERSAO_DO_BANCO) return null;
      try {
        return fazerAgora("antes-de-atualizar");
      } catch {
        return null;
      }
    },
    situacao() {
      const copias = listarCopias(pasta), ultima = copias[0];
      const aMao = pastaAMao ? listarCopiasAMao(pastaAMao) : [];
      const soma = (l) => ({ quantas: l.length, tamanho: l.reduce((n, c) => n + c.tamanho, 0) });
      return {
        pasta, quantas: copias.length, erro, faltando, pastaExtra, erroExtra,
        aMao: {
          pasta: pastaAMao, ...soma(aMao), prazo: lerPrazo(),
          maisAntiga: aMao.length ? new Date(Math.min(...aMao.map((c) => c.quando))).toISOString() : null,
          // Quanto sai agora com cada prazo, para a tela mostrar antes de confirmar.
          porPrazo: PRAZOS_DAS_COPIAS.map((dias) => ({ dias, ...soma(passaramDe(dias)) })),
        },
        ultima: ultima ? { quando: ultima.quando.toISOString(), tamanho: statSync(join(pasta, ultima.nome)).size } : null,
      };
    },
    iniciar() {
      if (timer) return;
      timer = setInterval(doDia, VOLTA);
      timer.unref?.();
      setTimeout(doDia, 30_000).unref?.();
    },
  };
}
