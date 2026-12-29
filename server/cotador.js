// O cotador em si: lê o .env, abre o banco, sobe os servidores e abre o navegador. Quem o liga e religa é o index.js.
import { exec } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Banco } from "./db.js";
import { criarBackupAutomatico } from "./backup-automatico.js";
import { iniciarLimpezaDosTemporarios } from "./temporarios.js";
import { CODIGO_REINICIAR, criarSistema } from "./sistema.js";
import { criarApp } from "./app.js";
import { criarResgate } from "./resgate.js";
import { criarRegua } from "./regua.js";
import { criarEnvioDeAvaliacoes } from "./avaliacoes.js";
import { criarEnviadorDeEmail } from "./email.js";
import { criarAvisos } from "./avisos.js";
import { criarAlertas } from "./alertas.js";
import { criarAvisoDeEspera } from "./leads-esperando.js";
import { criarAvisoDeAniversario } from "./aniversarios.js";
import { criarAvisoDeParada } from "./paradas.js";
import { MESES_DO_LEAD } from "../public/js/lead-regras.js";
import { criarAppExterna, criarAppPublica, enderecoDosLinks } from "./publico.js";
import { hojeLocal } from "../public/js/mensalidade.js";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
try {
  process.loadEnvFile(join(raiz, ".env"));
} catch {
  // Sem .env o cotador usa os padrões; só a leitura automática fica indisponível.
}

const porta = Number(process.env.PORT) || 3210;
// Na internet, as propostas abrem sem login e a tela do cotador exige login.
const portaPublica = Number(process.env.PORT_PUBLICA) || 9090;
const hostPublico = process.env.HOST_PUBLICO || "0.0.0.0";
const endereco = `http://localhost:${porta}`;
const abrirNavegador = () => {
  if (process.env.COTADOR_NAO_ABRIR) return;
  exec(`start "" "${endereco}"`);
};

const pastaDados = process.env.COTADOR_PASTA_DADOS || join(raiz, "dados");
mkdirSync(pastaDados, { recursive: true });
const pastaPublica = join(raiz, "public"), pastaUploads = join(pastaDados, "uploads");
const pastaBackups = join(raiz, "backups"), pastaDocumentos = join(pastaDados, "documentos");
// Com os dados em outra pasta (como numa cópia de teste), os backups automáticos ficam junto deles.
const pastaCopias = join(process.env.COTADOR_PASTA_DADOS ? join(pastaDados, "backups") : pastaBackups, "automaticos");
const backup = criarBackupAutomatico({
  caminhoBanco: join(pastaDados, "cotador.db"), pastaImagens: pastaUploads, pastaDocumentos,
  pasta: pastaCopias,
  pastaExtra: (process.env.BACKUP_PASTA_EXTRA || "").trim(),
  pastaAMao: process.env.COTADOR_PASTA_DADOS ? join(pastaDados, "backups") : pastaBackups,
  lerPrazo: () => banco.lerPrazoDosBackups(),
});
backup.antesDeMigrar();
const banco = new Banco(join(pastaDados, "cotador.db"), join(raiz, "dados", "planos.json"), pastaDocumentos);
let estadoLinks = { estado: "conectando", url: null, local: true };
const sistema = criarSistema({
  raiz, pastaDados, pastaCopias,
  fazerBackup: (tipo) => backup.fazer(tipo),
  podeReiniciar: () => process.env.COTADOR_PELO_BAT === "1",
  reiniciar: (antesDeSair) => {
    fecharTudo();
    try {
      antesDeSair?.();
    } catch (e) {
      // O banco de agora continua no lugar: o vigia liga de novo, e o motivo fica no registro.
      console.error("Não consegui trocar o banco pela cópia de antes da atualização:", e.message);
    }
    process.exit(CODIGO_REINICIAR);
  },
});
const enviarEmail = criarEnviadorDeEmail(process.env);
const avisos = criarAvisos({ banco, enviarEmail });
// O resgate é um só para as duas portas: a fila de envio e o intervalo entre as mensagens ficam juntos.
const resgate = criarResgate({ banco, avisos });
const alertas = criarAlertas({ banco, avisos, backup, evolution: resgate.evolution });
const leadsEsperando = criarAvisoDeEspera({ banco, avisos });
const aniversarios = criarAvisoDeAniversario({ banco, avisos });
const paradas = criarAvisoDeParada({ banco, avisos });
const opcoesCotador = {
  sistema,
  backup,
  banco,
  resgate,
  pastaPublica,
  pastaUploads,
  pastaBackups: process.env.COTADOR_PASTA_DADOS ? join(pastaDados, "backups") : pastaBackups,
  exigirLogin: true,
  linkPublico: () => estadoLinks,
};
// Cada porta tem as próprias sessões, e as duas continuam depois de reiniciar.
const app = criarApp({ ...opcoesCotador, sessoesEm: "sessoes" });
// Lembretes das mensalidades: o mesmo WhatsApp do resgate e o e-mail do servidor.
const regua = criarRegua({ banco, evolution: resgate.evolution, enviarEmail });
// Link de avaliação para o cliente no dia em que o plano ativa, pelo WhatsApp de quem vendeu.
const avaliacoes = criarEnvioDeAvaliacoes({ banco, evolution: resgate.evolution, endereco: () => estadoLinks.url ?? "" });

const servidor = app.listen(porta, "127.0.0.1", (erro) => {
  if (erro) return tratarErroDePorta(erro);
  console.log(`Cotador disponível em ${endereco}`);
  resgate.iniciar();
  iniciarMensalidades();
  backup.iniciar();
  iniciarLimpezaDosTemporarios();
  alertas.iniciar();
  if (resgate.configurado) console.log("Resgate: envio automático pelo WhatsApp ligado (Evolution API).");
  abrirNavegador();
  iniciarLinks();
});

// Mensalidades: cria os meses novos e aplica o bloqueio por atraso ao abrir e de hora em hora,
// mesmo que ninguém abra a tela.
function iniciarMensalidades() {
  const rodar = () => {
    try {
      const { bloqueados, liberados } = banco.processarMensalidades(hojeLocal());
      if (bloqueados.length) console.log(`Mensalidades: ${bloqueados.length} login(s) bloqueado(s) por atraso.`);
      if (liberados.length) console.log(`Mensalidades: ${liberados.length} login(s) liberado(s).`);
    } catch (e) {
      console.error("Mensalidades: não deu para conferir os vencimentos agora.", e.message);
    }
  };
  rodar();
  setInterval(rodar, 60 * 60 * 1000).unref();
  regua.iniciar();
  avaliacoes.iniciar();
  leadsEsperando.iniciar();
  aniversarios.iniciar();
  iniciarValidadeDasPropostas();
}

// Links de proposta valem 30 dias: os não aceitos são excluídos ao abrir e de hora em hora.
function iniciarValidadeDasPropostas() {
  const rodar = () => {
    try {
      const n = banco.apagarPropostasVencidas();
      if (n) console.log(`Propostas: ${n} link(s) com mais de 30 dias excluído(s).`);
    } catch (e) {
      console.error("Propostas: não deu para excluir os links vencidos agora.", e.message);
    }
    // A lixeira guarda 30 dias; o registro de alterações, 1 ano; e os avisos, 60 dias.
    try {
      const n = banco.limparLixeira();
      if (n) console.log(`Lixeira: ${n} item(ns) com mais de 30 dias apagado(s) de vez.`);
      banco.limparRegistroEAvisos();
    } catch (e) {
      console.error("Lixeira: não deu para limpar agora.", e.message);
    }
    try {
      const n = banco.limparLeadsAntigos();
      if (n) console.log(`Leads: ${n} pedido(s) sem movimento há mais de ${MESES_DO_LEAD} meses apagado(s).`);
    } catch (e) {
      console.error("Leads: não deu para apagar os antigos agora.", e.message);
    }
  };
  rodar();
  setInterval(rodar, 60 * 60 * 1000).unref();
}

let servidorPublico = null, cotadorDaInternet = null;
function fecharTudo() {
  app.guardarSessoes();
  cotadorDaInternet?.guardarSessoes();
  servidorPublico?.close();
  servidor.close();
  banco.fechar();
}
function iniciarLinks() {
  const publica = criarAppPublica({ banco, pastaPublica, pastaUploads, avisos, endereco: () => estadoLinks.url ?? "" });
  cotadorDaInternet = criarApp({ ...opcoesCotador, aceitarQualquerHost: true, sessoesEm: "sessoesDaInternet" });
  servidorPublico = criarAppExterna({ publica, cotador: cotadorDaInternet }).listen(portaPublica, hostPublico, (erro) => {
    if (erro) {
      console.error(`A porta ${portaPublica} está ocupada: os links das propostas ficam desligados. Troque PORT_PUBLICA no arquivo .env.`);
      estadoLinks = { estado: "indisponivel", url: null, local: true };
      return;
    }
    estadoLinks = { estado: "ativo", ...enderecoDosLinks(process.env.PUBLIC_URL, portaPublica) };
    console.log(`Cotador e propostas na internet pela porta ${portaPublica}. Links: ${estadoLinks.url}`);
    // Sem endereço na internet (num computador de teste, por exemplo), desligar à noite não é uma parada.
    if (!estadoLinks.local) paradas.iniciar();
  });
}

async function tratarErroDePorta(erro) {
  banco.fechar();
  if (erro.code !== "EADDRINUSE") {
    console.error("Não consegui iniciar o cotador:", erro.message);
    process.exit(1);
  }
  let jaRodando = false;
  try {
    const r = await fetch(`http://127.0.0.1:${porta}/api/status`, { signal: AbortSignal.timeout(2000) });
    // Sem login, o cotador responde "sem_login" em vez da situação.
    const { app, codigo } = await r.json();
    jaRodando = app === "cotador" || codigo === "sem_login";
  } catch {
    // A porta está com outro programa.
  }
  if (jaRodando) {
    console.log(`O cotador já está rodando em ${endereco}. Abrindo no navegador.`);
    abrirNavegador();
    process.exit(0);
  }
  console.error(`A porta ${porta} está ocupada por outro programa. Troque PORT no arquivo .env e tente de novo.`);
  process.exit(1);
}

for (const sinal of ["SIGINT", "SIGTERM", "SIGBREAK", "SIGHUP"]) {
  process.on(sinal, () => {
    fecharTudo();
    process.exit(0);
  });
}
