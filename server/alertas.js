// Alertas do servidor: avisa os administradores quando o backup falha, o disco está enchendo ou um WhatsApp cai.
// Cada problema avisa uma vez e, se continuar, de novo a cada 24 horas. O que já foi avisado fica no banco.
import { espacoLivreEm } from "./espaco.js";
import { instanciaDoLogin } from "./resgate.js";

const VOLTA = 5 * 60_000, DIA = 86_400_000, GB = 1024 ** 3;
// Os documentos dos clientes param de entrar com 500 MB livres (espaco.js): o aviso vem bem antes.
export const DISCO_BAIXO = 2 * GB;
// Duas conferências seguidas sem conexão: uma queda de instantes, que volta sozinha, não avisa.
const CONFERENCIAS = 2;

export function criarAlertas({ banco, avisos, backup = null, evolution = null, espacoLivre = () => espacoLivreEm(banco.pastaDocumentos), relogio = () => new Date() }) {
  let rodando = false, timer = null, semServico = 0;
  const faltas = new Map();

  function doServidor(agora) {
    const problemas = new Map();
    const b = backup?.situacao();
    if (b) {
      const parado = b.ultima && agora.getTime() - new Date(b.ultima.quando).getTime() > 2 * DIA;
      if (b.erro) problemas.set("backup", `O backup automático falhou: ${b.erro}.`);
      else if (parado) problemas.set("backup", `O último backup automático é de ${new Date(b.ultima.quando).toLocaleDateString("pt-BR")}.`);
      if (b.erroExtra) problemas.set("backup-extra", `A cópia do backup para a outra pasta falhou: ${b.erroExtra}.`);
      if (b.faltando) problemas.set("backup-faltando", `${b.faltando} documento(s) de clientes ficaram fora do backup.`);
    }
    const livre = espacoLivre();
    if (livre !== null && livre < DISCO_BAIXO) problemas.set("disco", `O disco do servidor está quase cheio: restam ${(livre / GB).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} GB.`);
    return problemas;
  }

  // Só quem estava conectado pode cair; quem desconecta pelo botão sai da lista (ver esquecerConexao).
  async function whatsapps() {
    const servico = new Map();
    if (!evolution) return servico;
    let respondeu = false, falhou = false;
    for (const u of banco.listarUsuarios()) {
      if (!u.ativo) continue;
      let estado;
      try {
        ({ estado } = await evolution.estado(instanciaDoLogin(banco, u.id)));
        respondeu = true;
      } catch {
        falhou = true;
        continue;
      }
      const conectados = new Set(banco.lerValor("alertasConectados", []));
      if (estado === "open") {
        faltas.delete(u.id);
        if (!conectados.has(u.id)) banco.gravarValor("alertasConectados", [...conectados, u.id]);
        continue;
      }
      if (!conectados.has(u.id)) continue;
      faltas.set(u.id, (faltas.get(u.id) ?? 0) + 1);
      if (faltas.get(u.id) < CONFERENCIAS) continue;
      faltas.delete(u.id);
      esquecerConexao(banco, u.id);
      const aviso = { tipo: "whatsapp", assunto: "WhatsApp desconectado" };
      avisos.mandar(u.id, { ...aviso, texto: "O seu WhatsApp desconectou, e as mensagens automáticas pararam. Conecte de novo na tela Resgate." });
      avisos.admins({ ...aviso, texto: `O WhatsApp de ${u.nome || u.login} desconectou, e as mensagens automáticas dessa conta pararam.` }, u.id);
    }
    semServico = falhou && !respondeu ? semServico + 1 : 0;
    if (semServico >= CONFERENCIAS && banco.lerValor("alertasConectados", []).length) servico.set("whatsapp-servico", "O serviço de WhatsApp (Evolution API) não está respondendo, e as mensagens automáticas estão paradas.");
    return servico;
  }

  async function rodada() {
    if (rodando) return;
    rodando = true;
    try {
      const agora = relogio(), problemas = new Map([...doServidor(agora), ...await whatsapps()]);
      const antes = banco.lerValor("alertasAvisados", {}), depois = {};
      for (const [chave, texto] of problemas) {
        const repetir = !antes[chave] || agora.getTime() - new Date(antes[chave]).getTime() >= DIA;
        depois[chave] = repetir ? agora.toISOString() : antes[chave];
        if (repetir) avisos.admins({ tipo: chave.startsWith("backup") ? "backup" : chave === "disco" ? "disco" : "whatsapp", assunto: "Atenção no servidor", texto });
      }
      if (JSON.stringify(antes) !== JSON.stringify(depois)) banco.gravarValor("alertasAvisados", depois);
    } catch (e) {
      console.error("Alertas:", e.message);
    } finally {
      rodando = false;
    }
  }

  return {
    rodada,
    iniciar() {
      if (timer) return;
      timer = setInterval(rodada, VOLTA);
      timer.unref?.();
      setTimeout(rodada, 60_000).unref?.();
    },
  };
}

// Desconectou pelo botão: não é queda.
export function esquecerConexao(banco, usuarioId) {
  const conectados = banco.lerValor("alertasConectados", []);
  if (conectados.includes(usuarioId)) banco.gravarValor("alertasConectados", conectados.filter((id) => id !== usuarioId));
}
