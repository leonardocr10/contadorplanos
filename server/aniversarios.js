// Aniversário de contrato: até 30 dias antes, quem fez a venda recebe um aviso no sino e por e-mail, para falar do reajuste
// antes de o cliente reclamar. Cada contrato avisa uma vez por ano, e vários juntos viram um aviso só.
import { aniversarioDoContrato } from "../public/js/aniversario.js";
import { hojeLocal } from "../public/js/mensalidade.js";
import { noHorarioDosLeads } from "./leads-esperando.js";
import { atende } from "./permissoes.js";

const UMA_HORA = 60 * 60_000;

export function criarAvisoDeAniversario({ banco, avisos, relogio = () => new Date(), hoje = () => hojeLocal() }) {
  let timer = null;

  function rodada() {
    // À noite ninguém é avisado: sai às 8h.
    if (!noHorarioDosLeads(relogio())) return;
    try {
      const dia = hoje(), antes = banco.lerValor("aniversariosAvisados", {}), depois = {}, porVendedor = new Map(), vendedores = new Map();
      for (const c of banco.ativacoesDosContratos()) {
        const a = aniversarioDoContrato(c.ativacao, dia);
        if (!a) continue;
        if (!vendedores.has(c.usuarioId)) vendedores.set(c.usuarioId, banco.obterUsuario(c.usuarioId));
        const u = vendedores.get(c.usuarioId);
        // Só quem vendeu fica sabendo (LGPD). Se ele voltar a ter acesso dentro do prazo, recebe o aviso.
        if (!u?.ativo || !atende(u.permissoes.contratos, "ver")) continue;
        depois[c.id] = a.dia;
        if (antes[c.id] !== a.dia) porVendedor.set(u.id, [...(porVendedor.get(u.id) ?? []), { ...c, ...a }]);
      }
      // Marca antes de avisar: na dúvida, ninguém recebe duas vezes. Quem já passou do dia sai da lista sozinho.
      if (JSON.stringify(antes) !== JSON.stringify(depois)) banco.gravarValor("aniversariosAvisados", depois);
      for (const [id, contratos] of porVendedor) avisos.aniversario(id, contratos.sort((a, b) => a.dia.localeCompare(b.dia)));
    } catch (e) {
      console.error("Aniversário dos contratos:", e.message);
    }
  }

  return {
    rodada,
    iniciar() {
      if (timer) return;
      rodada();
      timer = setInterval(rodada, UMA_HORA);
      timer.unref?.();
    },
  };
}
