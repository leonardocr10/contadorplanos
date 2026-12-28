// Chamado pelo voltar-versao.bat, para quando a versão nova nem abre: volta o cotador para a versão de antes da última
// atualização. Usa só o server/voltar-versao.js, que não depende do resto do sistema.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline/promises";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { bancoServe, gravarAtualizacao, lerAtualizacao, prepararCopia, trocarBanco } from "../server/voltar-versao.js";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
try { process.loadEnvFile(join(raiz, ".env")); } catch { /* sem .env, valem as pastas e a porta padrão */ }
const outra = process.env.COTADOR_PASTA_DADOS, pastaDados = outra || join(raiz, "dados"), backups = outra ? join(outra, "backups") : join(raiz, "backups");
const caminhoBanco = join(pastaDados, "cotador.db"), preparado = `${caminhoBanco}.anterior`;
const git = (...args) => execFileSync("git", ["-C", raiz, ...args], { encoding: "utf8" }).trim();
const parar = (texto) => { console.log(`\n${texto}`); process.exit(1); };
const dia = (iso) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

const livre = await new Promise((ok) => {
  const s = createServer().once("error", () => ok(false)).once("listening", () => s.close(() => ok(true)));
  s.listen(Number(process.env.PORT) || 3210, "127.0.0.1");
});
if (!livre) parar("O cotador está aberto. Feche a janela dele antes de voltar a versão.");
const r = lerAtualizacao(pastaDados);
if (!r || git("rev-parse", "HEAD") !== r.para) parar("Não há uma versão anterior para voltar. Só a última atualização, feita pelo botão Atualizar agora, pode ser desfeita.");
const dadosVoltam = !bancoServe(caminhoBanco, r.banco);
console.log(`Atualizado em ${dia(r.quando)}. A versão anterior é de ${dia(git("log", "-1", "--format=%cI", r.de))}.`);
console.log(dadosVoltam
  ? `\nATENÇÃO: a versão anterior não abre os dados de agora. Eles também voltam para como estavam em ${dia(r.quando)}:\no que foi cadastrado depois sai do sistema. Uma cópia dos dados de agora fica na pasta backups.`
  : "\nOs dados não mudam. Uma cópia deles fica na pasta backups.");
const pergunta = createInterface({ input: process.stdin, output: process.stdout });
const resposta = (await pergunta.question("\nVoltar para a versão anterior? Digite SIM e tecle Enter: ")).trim().toUpperCase();
pergunta.close();
if (resposta !== "SIM") parar("Nada foi alterado.");

try {
  if (dadosVoltam) prepararCopia(join(backups, "automaticos", r.copia || "sem-copia"), preparado);
  mkdirSync(backups, { recursive: true });
  const p2 = (n) => String(n).padStart(2, "0"), d = new Date();
  const copia = join(backups, `cotador-antes-de-voltar-${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}_${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}.db`);
  const db = new DatabaseSync(caminhoBanco);
  try { db.prepare("VACUUM INTO ?").run(copia); } finally { db.close(); }
  console.log(`\nCópia dos dados de agora: ${copia}`);
  git("reset", "--keep", r.de);
  if (dadosVoltam) trocarBanco(preparado, caminhoBanco);
  gravarAtualizacao(pastaDados, null);
} catch (e) {
  parar(`Não consegui voltar a versão: ${e.message}`);
}
console.log("\nPronto. Abra o iniciar.bat. Só clique em Atualizar agora quando a correção estiver no ar.");
