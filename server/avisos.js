// Avisos de cada login: aparecem no sino do alto do menu e, com o e-mail do servidor configurado, vão também por e-mail.
// Um aviso nunca atrapalha o que o gerou: se falhar, só fica no log.
import { FILA_DA_EQUIPE, FILA_DO_ADMIN } from "./db.js";
import { atende } from "./permissoes.js";
import { textoDosAnos } from "../public/js/aniversario.js";
import { HORAS_PARA_O_ADMIN, MINUTOS_DE_ESPERA } from "../public/js/lead-regras.js";

// Só letras: o nome é o cliente quem digita, e um link nele não pode chegar clicável no e-mail do vendedor.
const primeiro = (nome) => (String(nome ?? "").trim().split(/\s+/)[0].match(/^[\p{L}\p{M}'’-]+/u)?.[0] ?? "").slice(0, 30) || "O cliente";
const UMA_HORA = 60 * 60_000;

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
  // Quem atende um pedido: o vendedor ou, nas filas de Leads Site, os administradores ou quem edita a tela.
  const aQuemAtende = (quem, aviso) => {
    if (quem === FILA_DO_ADMIN) admins(aviso);
    else if (quem === FILA_DA_EQUIPE) { for (const u of banco.listarUsuarios()) if (atende(u.permissoes.site, "editar")) mandar(u.id, aviso); }
    else mandar(quem, aviso);
  };
  const telaDosLeads = (quem) => ([FILA_DO_ADMIN, FILA_DA_EQUIPE].includes(quem) ? { tipo: "site", tela: "Leads Site" } : { tipo: "post", tela: "Leads Instagram" });
  // A proposta de antes dos logins não tem dono: ela aparece para os administradores.
  const aoCorretor = (p, aviso) => { const dono = p.dados.corretor?.usuarioId; if (dono) mandar(dono, aviso); else admins(aviso); };
  return {
    mandar,
    admins,
    abriu: (p) => aoCorretor(p, { tipo: "abriu", alvo: p.fone, soNoSino: true, texto: `${primeiro(p.dados.cliente)} abriu a proposta do plano ${p.dados.plano.nome}.` }),
    respondeu: (usuarioId, { cliente, fone, tela }) => mandar(usuarioId, { tipo: tela === "resgate" ? "respondeu" : "respondeu-base", alvo: fone, soNoSino: true, texto: `${primeiro(cliente)} respondeu a mensagem ${tela === "resgate" ? "do Resgate" : "da Base de Clientes"}. Veja a conversa no seu WhatsApp.` }),
    // Pedido de cotação do site: avisa todos que têm a tela, porque a fila é da equipe.
    // O do link de um vendedor sem acesso (ou já excluído) avisa os administradores: é na lista deles que o lead entra.
    // O que veio do post de um vendedor é só dele: avisa só ele, também por e-mail. Quem pede de novo avisa só no sino, e os
    // pedidos separados para conferir geram um aviso por hora, sem e-mail.
    pediu: (p) => {
      if (!p.avisar) return;
      const novo = p.avisar === "novo", conferir = p.avisar === "suspeito", alvo = conferir ? "conferir" : p.id;
      const paraQuem = p.dono ? [p.dono] : banco.listarUsuarios().filter((u) => (p.postId ? u.perfil === "admin" : atende(u.permissoes.site, "ver"))).map((u) => u.id);
      const tipo = p.dono ? "post" : "site", onde = p.dono ? (p.repassado ? "por um link do Instagram que o administrador repassou para você" : "pelo link do seu post do Instagram") : !p.postId ? "pelo site" : p.vendedor ? `pelo link do Instagram de ${p.vendedor}, que não está atendendo` : "por um link do Instagram que não existe mais";
      const texto = conferir ? `Chegaram pedidos fora do normal ${onde}. Eles ficaram separados para você conferir.` : `${primeiro(p.cliente)} pediu ${novo ? "uma cotação" : "cotação de novo"} ${onde}.`;
      for (const id of paraQuem) {
        if (conferir && banco.avisouDesde(id, tipo, alvo, new Date(Date.now() - UMA_HORA).toISOString())) continue;
        mandar(id, { tipo, alvo, texto, assunto: "Novo lead do seu post", soNoSino: !p.dono || !novo });
      }
    },
    esperando: (quem, leads) => aQuemAtende(quem, { tipo: telaDosLeads(quem).tipo, alvo: leads[0].id, assunto: "Lead esperando atendimento",
      texto: `${leads.length === 1 ? `${primeiro(leads[0].cliente)} espera` : `${leads.length} leads esperam`} atendimento há mais de ${MINUTOS_DE_ESPERA} minutos em ${telaDosLeads(quem).tela}.` }),
    // Leads que os vendedores não atenderam em um dia: só quantos são de cada um, sem nenhum dado de cliente (LGPD).
    parados: (vendedores) => {
      const total = vendedores.reduce((s, v) => s + v.n, 0), partes = vendedores.slice(0, 5).map((v) => `${v.nome} (${v.n})`), resto = vendedores.length - partes.length;
      if (resto) partes.push(`mais ${resto} ${resto === 1 ? "vendedor" : "vendedores"}`);
      const nomes = partes.length > 1 ? `${partes.slice(0, -1).join(", ")} e ${partes.at(-1)}` : partes[0];
      admins({ tipo: "post", alvo: "resumo", assunto: "Leads parados", texto: `${total === 1 ? "1 lead do Instagram espera" : `${total} leads do Instagram esperam`} atendimento há mais de ${HORAS_PARA_O_ADMIN} horas: ${nomes}.` });
    },
    // Os separados podem ter um cliente de verdade no meio: enquanto ninguém confere, o aviso volta (ver leads-esperando.js).
    separados: (quem, n) => aQuemAtende(quem, { tipo: telaDosLeads(quem).tipo, alvo: "conferir", assunto: "Pedidos separados para conferir",
      texto: `${n === 1 ? "1 pedido separado espera" : `${n} pedidos separados esperam`} você conferir em ${telaDosLeads(quem).tela}. Pode ter cliente de verdade no meio.` }),
    // contratos [{ id, nome, plano, dia, anos }], do aniversário mais próximo ao mais distante. Com mais de um, o clique mostra todos.
    aniversario: (usuarioId, contratos) => {
      const [c] = contratos, dia = (x) => x.dia.slice(5).split("-").reverse().join("/"), um = contratos.length === 1;
      const partes = contratos.slice(0, 5).map((x) => `${primeiro(x.nome)} (${dia(x)})`), resto = contratos.length - partes.length;
      if (resto) partes.push(`mais ${resto}`);
      mandar(usuarioId, { tipo: "aniversario", alvo: um ? c.id : "todos", assunto: "Aniversário de contrato",
        texto: `${um ? `O contrato de ${primeiro(c.nome)}, do plano ${c.plano}, faz ${textoDosAnos(c.anos)} em ${dia(c)}` : `${contratos.length} contratos fazem aniversário nos próximos 30 dias: ${partes.slice(0, -1).join(", ")} e ${partes.at(-1)}`}. O reajuste costuma chegar nessa época: fale com o cliente antes.` });
    },
    aceitou: (p) => aoCorretor(p, { tipo: "aceite", alvo: p.token, assunto: "Proposta aceita", texto: `${primeiro(p.dados.cliente)} aceitou a proposta do plano ${p.dados.plano.nome}.` }),
    concluiu: (p) => aoCorretor(p, { tipo: "documentos", alvo: p.token, assunto: "Documentos enviados", texto: `${primeiro(p.docsNome || p.dados.cliente)} concluiu o envio dos documentos do plano ${p.dados.plano.nome}.` }),
  };
}
