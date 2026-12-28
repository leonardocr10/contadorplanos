// Aniversário de contrato: o vendedor é avisado até 30 dias antes, uma vez por ano, só dos contratos dele.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { aniversarioDoContrato } from "../public/js/aniversario.js";
import { criarAvisoDeAniversario } from "../server/aniversarios.js";
import { criarAvisos } from "../server/avisos.js";
import { Banco } from "../server/db.js";

test("aniversário: de hoje até 30 dias, a partir de 1 ano, com virada de ano e 29 de fevereiro", () => {
  const ver = (ativacao, hoje) => aniversarioDoContrato(ativacao, hoje);
  assert.deepEqual(ver("2025-12-28", "2026-12-28"), { dia: "2026-12-28", anos: 1 });
  assert.deepEqual(ver("2024-01-27", "2026-12-28"), { dia: "2027-01-27", anos: 3 });
  assert.equal(ver("2024-01-28", "2026-12-28"), null); // 31 dias
  assert.equal(ver("2025-12-27", "2026-12-28"), null); // foi ontem
  assert.equal(ver("2026-12-28", "2026-12-28"), null); // ativou hoje
  assert.equal(ver("2027-01-10", "2026-12-28"), null); // ainda nem ativou
  assert.deepEqual(ver("2024-02-29", "2027-02-10"), { dia: "2027-02-28", anos: 3 });
  assert.deepEqual(ver("2024-02-29", "2028-02-10"), { dia: "2028-02-29", anos: 4 });
  for (const ruim of ["", null, "28/12/2025", undefined]) assert.equal(ver(ruim, "2026-12-28"), null);
});

function abrir(t) {
  const pasta = mkdtempSync(join(tmpdir(), "cotador-ani-")), banco = new Banco(join(pasta, "c.db"));
  t.after(() => { banco.fechar(); rmSync(pasta, { recursive: true, force: true }); });
  const usuario = (login, extra = {}) => banco.criarUsuario({ login, senhaHash: "x", perfil: "usuario", nome: login, email: `${login}@teste.com`, ...extra }).id;
  const ids = { chefe: usuario("chefe", { perfil: "admin" }), ana: usuario("ana"), bia: usuario("bia"), sem: usuario("sem", { permissoes: { contratos: "nenhum" } }) };
  const contrato = (quem, nome, ativacao) => banco.criarContrato({ usuarioId: ids[quem], nome, fone: "34999990000", plano: "PLAM", valor: 300, ativacao });
  const relogio = { dia: "2026-12-28", hora: "15" }, emails = [];
  const aviso = criarAvisoDeAniversario({ banco, avisos: criarAvisos({ banco, enviarEmail: async (m) => { emails.push(m); } }), hoje: () => relogio.dia, relogio: () => new Date(`${relogio.dia}T${relogio.hora}:00:00Z`) });
  return { banco, ids, contrato, relogio, emails, rodada: aviso.rodada, avisos: (quem) => banco.listarAvisos(ids[quem]).itens };
}

test("cada vendedor recebe um aviso só com os contratos dele, uma vez por ano", (t) => {
  const { banco, ids, contrato, relogio, emails, rodada, avisos } = abrir(t);
  const maria = contrato("ana", "Maria Silva", "2025-01-14");
  contrato("bia", "João Souza", "2024-01-20"); contrato("bia", "Rita Lima", "2025-12-30"); contrato("bia", "Longe", "2025-06-01");
  contrato("sem", "Sem Tela", "2025-01-02");
  // De madrugada ninguém é avisado.
  relogio.hora = "05";
  rodada();
  assert.equal(avisos("ana").length, 0);
  relogio.hora = "15";
  rodada();
  assert.deepEqual(avisos("ana").map((a) => [a.tipo, a.alvo, a.texto]), [["aniversario", maria.id, "O contrato de Maria, do plano PLAM, faz 2 anos em 14/01. O reajuste costuma chegar nessa época: fale com o cliente antes."]]);
  assert.deepEqual(avisos("bia").map((a) => [a.alvo, a.texto.split(". ")[0]]), [["todos", "2 contratos fazem aniversário nos próximos 30 dias: Rita (30/12) e João (20/01)"]]);
  assert.deepEqual([avisos("chefe").length, avisos("sem").length, emails.length], [0, 0, 2]);
  // De novo no mesmo dia ou nos seguintes: nada. Contrato novo na janela: só ele.
  rodada();
  relogio.dia = "2027-01-05";
  contrato("ana", "Pedro Reis", "2026-01-30");
  rodada();
  assert.deepEqual(avisos("ana").map((a) => a.texto.slice(0, 20)), ["O contrato de Pedro,", "O contrato de Maria,"]);
  // No ano seguinte, avisa outra vez; o que passou sai da memória sozinho.
  relogio.dia = "2027-03-10";
  rodada();
  assert.deepEqual(banco.lerValor("aniversariosAvisados"), {});
  relogio.dia = "2027-12-28";
  rodada();
  assert.match(avisos("ana")[0].texto, /2 contratos|Maria/);
  // Quem estava sem acesso e voltou dentro do prazo também fica sabendo.
  banco.alterarAcessoDoUsuario(ids.sem, { permissoes: { contratos: "ver" } });
  rodada();
  assert.equal(avisos("sem").length, 1);
});
