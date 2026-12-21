// Avisos de cada login: aparecem no sino do alto do menu e, com o e-mail do servidor configurado, vão também por e-mail.
// Um aviso nunca atrapalha o que o gerou: se falhar, só fica no log.
import { atende } from "./permissoes.js";

const primeiro = (nome) => String(nome ?? "").trim().split(/\s+/)[0] || "O cliente";

export function criarAvisos({ banco, enviarEmail = null }) {
  // soNoSino: avisos do dia a dia, que chegam muitos; por e-mail, encheriam a caixa.
  function mandar(usuarioId, { tipo, assunto, texto, alvo = "", soNoSino = false }) {
    try {
      const u = banco.obterUsuario(usuarioId);
      if (!u?.ativo) return;
      banco.criarAviso({ usuarioId, tipo, texto, alvo });
      if (enviarEmail && u.email && !soNoSino) {
        Promise.resolve(enviarEmail({ para: u.email, assunto, texto: `${texto}\n\nAbra o HubSaúde para ver os detalhes.` }))
          .catch((e) => console.error("Avisos: o e-mail não saiu.", e.message));
      }
    } catch (e) {
      console.error("Avisos: não deu para registrar.", e.message);
    }
  }
  const admins = (aviso, menos = "") => { for (const u of banco.listarUsuarios()) if (u.perfil === "admin" && u.id !== menos) mandar(u.id, aviso); };
  // A proposta de antes dos logins não tem dono: ela aparece para os administradores.
  const aoCorretor = (p, aviso) => { const dono = p.dados.corretor?.usuarioId; if (dono) mandar(dono, aviso); else admins(aviso); };
  return {
    mandar,
    admins,
    abriu: (p) => aoCorretor(p, { tipo: "abriu", alvo: p.fone, soNoSino: true, texto: `${primeiro(p.dados.cliente)} abriu a proposta do plano ${p.dados.plano.nome}.` }),
    respondeu: (usuarioId, { cliente, fone, tela }) => mandar(usuarioId, { tipo: tela === "resgate" ? "respondeu" : "respondeu-base", alvo: fone, soNoSino: true, texto: `${primeiro(cliente)} respondeu a mensagem ${tela === "resgate" ? "do Resgate" : "da Base de Clientes"}. Veja a conversa no seu WhatsApp.` }),
    // Pedido de cotação do site: avisa todos que têm a tela, porque a fila é da equipe.
    // O que veio do post de um vendedor é só dele: avisa só ele, também por e-mail.
    pediu: (p) => {
      if (p.dono) return mandar(p.dono, { tipo: "post", alvo: p.id, assunto: "Novo lead do seu post", texto: `${primeiro(p.cliente)} pediu uma cotação pelo link do seu post do Instagram.` });
      for (const u of banco.listarUsuarios()) if (atende(u.permissoes.site, "ver")) mandar(u.id, { tipo: "site", alvo: p.id, soNoSino: true, texto: `${primeiro(p.cliente)} pediu uma cotação pelo site.` });
    },
    aceitou: (p) => aoCorretor(p, { tipo: "aceite", alvo: p.token, assunto: "Proposta aceita", texto: `${primeiro(p.dados.cliente)} aceitou a proposta do plano ${p.dados.plano.nome}.` }),
    concluiu: (p) => aoCorretor(p, { tipo: "documentos", alvo: p.token, assunto: "Documentos enviados", texto: `${primeiro(p.docsNome || p.dados.cliente)} concluiu o envio dos documentos do plano ${p.dados.plano.nome}.` }),
  };
}
