// Banco local em node:sqlite: migrações versionadas, seed e acesso a planos, cotações e configuração.
import { DatabaseSync } from "node:sqlite";
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { chaveDoFone, completarCarencias, fmtFone, linhaDoPlano, mesmoFone, redeDaCidade } from "../public/js/calculo.js";
import { TABELAS_DE_DOCUMENTOS, apagarDoDisco, documentosNoDisco, gravarNoDisco, guardarDocumentosNaCopia, lerDoDisco, nomeNoDisco } from "./documentos-disco.js";
import { permissoesDoUsuario } from "./permissoes.js";
import { comRecibos, soOsPagos } from "../public/js/comissao.js";
import { competenciasDevidas, somarDias, vencimentoDe } from "../public/js/mensalidade.js";
import { BASE_DIAS_PADRAO, PRAZO_RESULTADO_PADRAO, REPETIR_MESES_PADRAO, RESGATE_MESES_PADRAO, entraNaFilaEm, naoRecebe, proximaMensagem, resultadoDoCliente } from "./resultado-clientes.js";
import { planejarImportacao } from "../public/js/ler-planilha.js";
import { grupoDaMensagem, operadoraDoPlano } from "../public/js/mensagem.js";
import { DIAS_DA_LIXEIRA } from "../public/js/lixeira-dias.js";
import { HORARIO_DOS_LEADS, MESES_DO_LEAD, mesmosDados } from "../public/js/lead-regras.js";

export const STATUS = ["Enviada", "Em Negociação", "Vendida", "Negativa"];
// Dias sem cotar até o cliente entrar no resgate: o padrão e o intervalo que o corretor pode escolher.
export const DIAS_RESGATE_PADRAO = 90;
// 0 coloca na fila na hora qualquer cliente que cotou e não fechou (útil para testar o envio).
export const DIAS_RESGATE_MIN = 0;
export const DIAS_RESGATE_MAX = 730;
// Ritmo do envio de cada vendedor: mensagens por dia e minutos de espera entre uma e outra (sorteado entre o mínimo e o máximo).
export const LIMITE_RESGATE_PADRAO = 30;
export const LIMITE_RESGATE_MIN = 1;
export const LIMITE_RESGATE_MAX = 200;
export const INTERVALO_RESGATE_PADRAO = { min: 2, max: 5 };
export const INTERVALO_RESGATE_MIN = 1;
export const INTERVALO_RESGATE_MAX = 120;

// chaveDoFone (calculo.js) para as consultas: o mesmo WhatsApp, com ou sem o nono dígito.
const CHAVE_DO_FONE = "(CASE WHEN length(fone) >= 10 THEN substr(fone, 1, 2) || substr(fone, -8) ELSE fone END)";

// Voltar a versão do cotador sem voltar os dados (ver voltar-versao.js): a versão de antes abre um banco mais novo quando as
// migrações seguintes só acrescentaram (tabela, índice ou coluna com valor padrão). Migração que apaga, renomeia ou muda o
// sentido do que já existia: pôr aqui a versão do banco que ela cria.
const ULTIMA_MUDANCA_SEM_VOLTA = 124;

const MIGRACOES = [
  `CREATE TABLE planos (
     id TEXT PRIMARY KEY,
     nome TEXT NOT NULL,
     subtitulo TEXT NOT NULL DEFAULT '',
     categoria TEXT NOT NULL CHECK (categoria IN ('PF','CNPJ')),
     ordem INTEGER NOT NULL DEFAULT 0,
     ativo INTEGER NOT NULL DEFAULT 1,
     faixas_enf TEXT,
     faixas_apto TEXT,
     enfermaria REAL,
     apartamento REAL,
     taxa REAL,
     odonto INTEGER NOT NULL DEFAULT 0,
     fidelidade INTEGER NOT NULL DEFAULT 0,
     cidade TEXT NOT NULL DEFAULT '',
     rede TEXT NOT NULL DEFAULT '',
     extras TEXT NOT NULL DEFAULT '',
     mostrar_extras INTEGER NOT NULL DEFAULT 0,
     descricao TEXT NOT NULL DEFAULT '',
     copart_texto TEXT NOT NULL DEFAULT '',
     copart_tabela TEXT NOT NULL DEFAULT '',
     copart_nota TEXT NOT NULL DEFAULT '',
     carencia_tabela TEXT NOT NULL DEFAULT '',
     carencia_nota TEXT NOT NULL DEFAULT '',
     img_copart TEXT NOT NULL DEFAULT '',
     img_carencia TEXT NOT NULL DEFAULT '',
     cor_primaria TEXT NOT NULL DEFAULT '',
     cor_escura TEXT NOT NULL DEFAULT '',
     atualizado_em TEXT NOT NULL
   );
   CREATE TABLE cotacoes (
     id TEXT PRIMARY KEY,
     fone TEXT NOT NULL,
     cliente TEXT NOT NULL DEFAULT '',
     criado_em TEXT NOT NULL,
     tipo TEXT NOT NULL,
     idades TEXT NOT NULL DEFAULT '',
     vidas TEXT NOT NULL,
     overrides TEXT NOT NULL DEFAULT '{}',
     planos TEXT NOT NULL,
     mensagem TEXT NOT NULL DEFAULT '',
     status TEXT NOT NULL DEFAULT 'Enviada'
   );
   CREATE INDEX idx_cotacoes_fone ON cotacoes (fone);
   CREATE TABLE config (
     chave TEXT PRIMARY KEY,
     valor TEXT NOT NULL DEFAULT ''
   );`,
  `CREATE TABLE propostas (
     token TEXT PRIMARY KEY,
     chave TEXT NOT NULL UNIQUE,
     dados TEXT NOT NULL,
     criado_em TEXT NOT NULL
   );`,
  `ALTER TABLE propostas ADD COLUMN fone TEXT NOT NULL DEFAULT '';
   ALTER TABLE propostas ADD COLUMN aceito_em TEXT;
   ALTER TABLE propostas ADD COLUMN acomodacao TEXT;
   ALTER TABLE propostas ADD COLUMN valor REAL;
   ALTER TABLE propostas ADD COLUMN docs_enviados_em TEXT;
   CREATE INDEX idx_propostas_aceito ON propostas (aceito_em);`,
  (db) => {
    db.exec(`CREATE TABLE documentos (
       id INTEGER PRIMARY KEY AUTOINCREMENT,
       nome TEXT NOT NULL UNIQUE COLLATE NOCASE
     );
     CREATE TABLE documentos_planos (
       documento_id INTEGER NOT NULL,
       plano_id TEXT NOT NULL,
       PRIMARY KEY (documento_id, plano_id)
     );`);
    // Converte as listas antigas de pessoa física e CNPJ, ativando cada documento nos planos do tipo.
    for (const [chave, categoria] of [["docsPf", "PF"], ["docsCnpj", "CNPJ"]]) {
      const valor = db.prepare("SELECT valor FROM config WHERE chave = ?").get(chave)?.valor ?? "";
      const planos = db.prepare("SELECT id FROM planos WHERE categoria = ?").all(categoria);
      for (const nome of valor.split("\n").map((x) => x.trim()).filter(Boolean)) {
        db.prepare("INSERT OR IGNORE INTO documentos (nome) VALUES (?)").run(nome);
        const { id } = db.prepare("SELECT id FROM documentos WHERE nome = ?").get(nome);
        for (const p of planos) db.prepare("INSERT OR IGNORE INTO documentos_planos (documento_id, plano_id) VALUES (?, ?)").run(id, p.id);
      }
    }
    db.exec("DELETE FROM config WHERE chave IN ('docsPf', 'docsCnpj')");
  },
  (db) => {
    const existe = db.prepare("PRAGMA table_info(planos)").all().some((c) => c.name === "mostrar_observacao");
    if (!existe) db.exec("ALTER TABLE planos ADD COLUMN mostrar_observacao INTEGER NOT NULL DEFAULT 0");
  },
  (db) => {
    const existe = db.prepare("PRAGMA table_info(planos)").all().some((c) => c.name === "faixas_modelo");
    if (!existe) db.exec("ALTER TABLE planos ADD COLUMN faixas_modelo TEXT NOT NULL DEFAULT ''");
  },
  // Sem mudança na estrutura: marca a chegada do PLAM TOTAL (ver PLANOS_NOVOS).
  () => {},
  "UPDATE planos SET fidelidade = 1 WHERE categoria = 'CNPJ'",
  "UPDATE cotacoes SET status = CASE status WHEN 'Em negociação' THEN 'Em Negociação' WHEN 'Fechou' THEN 'Vendida' WHEN 'Perdida' THEN 'Negativa' ELSE status END",
  (db) => {
    const colunas = db.prepare("PRAGMA table_info(planos)").all().map((c) => c.name);
    for (const c of ["faixas_enf_familia", "faixas_apto_familia"]) if (!colunas.includes(c)) db.exec(`ALTER TABLE planos ADD COLUMN ${c} TEXT`);
  },
  // Sem mudança na estrutura: marca os novos textos de coparticipação (ver atualizarTextosCoparticipacao).
  () => {},
  (db) => {
    const existe = db.prepare("PRAGMA table_info(planos)").all().some((c) => c.name === "area_comercializacao");
    if (!existe) db.exec("ALTER TABLE planos ADD COLUMN area_comercializacao TEXT NOT NULL DEFAULT ''");
  },
  // Sem mudança na estrutura: corrige a área e marca a rede por cidade (ver atualizarRedePorCidade).
  "UPDATE planos SET area_comercializacao = REPLACE(area_comercializacao, 'Timóteo Tiradentes', 'Timóteo, Tiradentes')",
  // Sem mudança na estrutura: marca a chegada da Aurora (ver PLANOS_NOVOS).
  () => {},
  (db) => {
    const colunas = db.prepare("PRAGMA table_info(cotacoes)").all().map((c) => c.name);
    for (const c of ["uf", "municipio"]) if (!colunas.includes(c)) db.exec(`ALTER TABLE cotacoes ADD COLUMN ${c} TEXT NOT NULL DEFAULT ''`);
  },
  (db) => {
    const atualizar = db.prepare("UPDATE planos SET carencia_tabela = ? WHERE id = ?");
    for (const p of db.prepare("SELECT id, carencia_tabela FROM planos").all()) {
      const completa = completarCarencias(p.carencia_tabela);
      if (completa !== p.carencia_tabela.trim()) atualizar.run(completa, p.id);
    }
  },
  `CREATE TABLE IF NOT EXISTS usuarios (
     id TEXT PRIMARY KEY,
     login TEXT NOT NULL UNIQUE COLLATE NOCASE,
     senha_hash TEXT NOT NULL,
     perfil TEXT NOT NULL CHECK (perfil IN ('admin','usuario')),
     nome TEXT NOT NULL DEFAULT '',
     fone TEXT NOT NULL DEFAULT '',
     empresa TEXT NOT NULL DEFAULT '',
     ativo INTEGER NOT NULL DEFAULT 1,
     criado_em TEXT NOT NULL
   );`,
  // Sem dono ('') são as cotações de antes dos logins: só o administrador as vê.
  (db) => {
    const existe = db.prepare("PRAGMA table_info(cotacoes)").all().some((c) => c.name === "usuario_id");
    if (!existe) db.exec("ALTER TABLE cotacoes ADD COLUMN usuario_id TEXT NOT NULL DEFAULT ''");
  },
  (db) => {
    const existe = db.prepare("PRAGMA table_info(usuarios)").all().some((c) => c.name === "email");
    if (!existe) db.exec("ALTER TABLE usuarios ADD COLUMN email TEXT NOT NULL DEFAULT ''");
    const temPermissoes = db.prepare("PRAGMA table_info(usuarios)").all().some((c) => c.name === "permissoes");
    if (!temPermissoes) db.exec("ALTER TABLE usuarios ADD COLUMN permissoes TEXT NOT NULL DEFAULT ''");
    db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_usuarios_email ON usuarios (email COLLATE NOCASE) WHERE email <> '';
      CREATE TABLE IF NOT EXISTS recuperacoes_senha (
        token_hash TEXT PRIMARY KEY,
        usuario_id TEXT NOT NULL,
        expira_em INTEGER NOT NULL
      );`);
  },
  (db) => {
    const existe = db.prepare("PRAGMA table_info(usuarios)").all().some((c) => c.name === "foto");
    if (!existe) db.exec("ALTER TABLE usuarios ADD COLUMN foto TEXT NOT NULL DEFAULT ''");
  },
  // Cada documento passa a ser de pessoa física ou de CNPJ, e o nome só se repete entre tipos diferentes.
  (db) => {
    db.exec(`CREATE TABLE documentos_tipo (
       id INTEGER PRIMARY KEY AUTOINCREMENT,
       nome TEXT NOT NULL COLLATE NOCASE,
       tipo TEXT NOT NULL CHECK (tipo IN ('PF','CNPJ')),
       UNIQUE (nome, tipo)
     );
     INSERT INTO documentos_tipo (id, nome, tipo) SELECT id, nome, 'PF' FROM documentos;
     DROP TABLE documentos;
     ALTER TABLE documentos_tipo RENAME TO documentos;`);
    // Ativo nos dois tipos, o documento vira dois: o de pessoa física e uma cópia para CNPJ.
    const ativosEm = (id, categoria) => db.prepare(
      "SELECT COUNT(*) AS n FROM documentos_planos v JOIN planos p ON p.id = v.plano_id WHERE v.documento_id = ? AND p.categoria = ?",
    ).get(id, categoria).n;
    for (const d of db.prepare("SELECT id, nome FROM documentos ORDER BY id").all()) {
      if (!ativosEm(d.id, "CNPJ")) continue;
      if (!ativosEm(d.id, "PF")) { db.prepare("UPDATE documentos SET tipo = 'CNPJ' WHERE id = ?").run(d.id); continue; }
      const copia = Number(db.prepare("INSERT INTO documentos (nome, tipo) VALUES (?, 'CNPJ')").run(d.nome).lastInsertRowid);
      db.prepare("UPDATE documentos_planos SET documento_id = ? WHERE documento_id = ? AND plano_id IN (SELECT id FROM planos WHERE categoria = 'CNPJ')").run(copia, d.id);
    }
  },
  // Sem mudança na estrutura: marca a chegada da Hapvida (ver PLANOS_NOVOS).
  () => {},
  // Rede credenciada e taxa associativa da Hapvida; o que já foi cadastrado à mão fica como está.
  "UPDATE planos SET taxa = 10 WHERE id IN ('hapvida-nosso-plano-total', 'hapvida-nosso-plano-parcial') AND taxa IS NULL; UPDATE planos SET rede = 'Hospital e Maternidade Madrecor' || char(10) || 'Clínica e Diagnóstico Uberlândia' || char(10) || 'Clínica Marechal Deodoro' WHERE id IN ('hapvida-nosso-plano-total', 'hapvida-nosso-plano-parcial') AND rede = ''",
  // O nome da administradora sai do subtítulo dos planos da Hapvida.
  "UPDATE planos SET subtitulo = REPLACE(subtitulo, ' (Affix)', '') WHERE id IN ('hapvida-nosso-plano-total', 'hapvida-nosso-plano-parcial')",
  // Sem mudança na estrutura: marca a chegada dos planos PME da Unimed (ver PLANOS_NOVOS).
  () => {},
  // Planos de empresa com mínimo de vidas e preço que muda com o tamanho do grupo (ver tabelaPorVidas).
  (db) => {
    const colunas = db.prepare("PRAGMA table_info(planos)").all().map((c) => c.name);
    if (!colunas.includes("vidas_minimas")) db.exec("ALTER TABLE planos ADD COLUMN vidas_minimas INTEGER");
    if (!colunas.includes("tabelas_por_vidas")) db.exec("ALTER TABLE planos ADD COLUMN tabelas_por_vidas TEXT");
  },
  // Sem mudança na estrutura: as carências da Amil PME passam a ser as do plano adesão (ver atualizarCarenciasAmilPme).
  () => {},
  // Sem mudança na estrutura: benefícios exclusivos nos planos Amil PME (ver atualizarBeneficiosAmilPme).
  () => {},
  // Unimed PME: contratação a partir de 2 vidas.
  "UPDATE planos SET vidas_minimas = 2 WHERE id IN ('unimed-pleno-on-pme', 'unimed-udiplan-on-pme', 'unimed-pontual-on-pme', 'unimed-uniplan-on-pme') AND vidas_minimas IS NULL; UPDATE planos SET subtitulo = REPLACE(subtitulo, '(3 a 99 vidas)', '(2 a 99 vidas)'), descricao = REPLACE(descricao, 'Empresarial PME de 3 a 99 vidas', 'Empresarial PME de 2 a 99 vidas') WHERE id IN ('unimed-pleno-on-pme', 'unimed-udiplan-on-pme', 'unimed-pontual-on-pme', 'unimed-uniplan-on-pme')",
  // Área de comercialização dos planos Amil CNPJ na ordem da tabela da Amil; área editada à mão fica como está.
  "UPDATE planos SET area_comercializacao = 'MG: Araguari, Belo Horizonte, Belo Vale, Betim, Bocaiúva, Bonfim, Brumadinho, Cachoeira de Minas, Caeté, Confins, Congonhas, Conselheiro Lafaiete, Contagem, Cristiano Otoni, Esmeraldas, Espírito Santo do Dourado, Florestal, Ibirité, Igarapé, Indianópolis, Itabirito, Itaverava, Jaboticatubas, Janaúba, Juatuba, Juiz de Fora, Lagoa Santa, Mariana, Mário Campos, Mateus Leme, Matozinhos, Moeda, Monte Alegre de Minas, Montes Claros, Nova Lima, Nova União, Ouro Branco, Ouro Preto, Pedro Leopoldo, Pouso Alegre, Prata, Queluzito, Raposos, Ribeirão das Neves, Rio Acima, Rio Manso, Sabará, Santa Luzia, Santana dos Montes, São Joaquim de Bicas, São José da Lapa, Sarzedo, Taquaraçu de Minas, Tupaciguara, Uberaba, Uberlândia, Vespasiano' WHERE id LIKE 'amil-pme-%' AND area_comercializacao = 'MG: Araguari, Belo Horizonte, Belo Vale, Betim, Bonfim, Brumadinho, Cachoeira de Minas, Caeté, Confins, Congonhas, Conselheiro Lafaiete, Contagem, Cristiano Otoni, Esmeraldas, Espírito Santo do Dourado, Florestal, Ibirité, Igarapé, Indianópolis, Itabirito, Itaverava, Jaboticatubas, Juatuba, Juiz de Fora, Lagoa Santa, Mariana, Mário Campos, Mateus Leme, Matozinhos, Moeda, Monte Alegre de Minas, Montes Claros, Nova Lima, Nova União, Ouro Branco, Ouro Preto, Pedro Leopoldo, Pouso Alegre, Prata, Queluzito, Raposos, Ribeirão das Neves, Rio Acima, Rio Manso, Sabará, Santa Luzia, Santana dos Montes, São Joaquim de Bicas, São José da Lapa, Sarzedo, Taquaraçu de Minas, Tupaciguara, Uberaba, Uberlândia, Vespasiano, Janaúba, Bocaiúva'",
  // Sem mudança na estrutura: marca a chegada dos planos PME da Hapvida (ver PLANOS_NOVOS).
  () => {},
  // Sem mudança na estrutura: tabelas promocionais da Hapvida PME, com Uberaba (ver atualizarHapvidaPme).
  () => {},
  // Sem mudança na estrutura: marca a chegada do Hapvida pessoa física de Uberaba (ver PLANOS_NOVOS).
  () => {},
  // Sem mudança na estrutura: Hapvida PME volta à cotação de 1 a 99 vidas, com Uberaba (ver atualizarHapvidaPme).
  () => {},
  // Sem mudança na estrutura: Hapvida PME de Uberlândia com a tabela nova, taxa de R$ 20,00 e odonto novo (ver atualizarHapvidaPme).
  () => {},
  // Sem mudança na estrutura: carências da Unimed PME com as colunas PRC 10, 20 e 50 (ver atualizarCarenciasUnimedPme).
  () => {},
  // Sem mudança na estrutura: rede da Unimed PME com hospitais e laboratórios de cada plano (ver atualizarRedeUnimedPme).
  () => {},
  // Documentos passam a ser de cada cartão de plano: os que valiam para todo o tipo ficam em todos os planos dele.
  `DELETE FROM documentos_planos;
   INSERT INTO documentos_planos (documento_id, plano_id) SELECT d.id, p.id FROM documentos d JOIN planos p ON p.categoria = d.tipo;`,
  // Documentos dos planos CNPJ: a Unimed PME com a lista da Unimed e os demais com a lista empresarial. Troca a lista anterior.
  (db) => trocarDocumentosCnpj(db, { unimed: true }),
  // Lista empresarial com os nomes mais curtos (sem "cópia"); a Unimed PME fica com a lista dela.
  (db) => trocarDocumentosCnpj(db, { unimed: false }),
  // Contratos vendidos: cliente, plano, valor e a data de ativação, quando o corretor deve entrar em contato.
  `CREATE TABLE IF NOT EXISTS contratos (
     id TEXT PRIMARY KEY,
     usuario_id TEXT NOT NULL DEFAULT '',
     nome TEXT NOT NULL,
     fone TEXT NOT NULL,
     plano TEXT NOT NULL,
     valor REAL NOT NULL,
     ativacao TEXT NOT NULL,
     contato_em TEXT,
     criado_em TEXT NOT NULL
   );`,
  // Documentos que o cliente enviou, guardados no próprio banco: entram no backup e nunca ficam num link público.
  `CREATE TABLE IF NOT EXISTS contratos_arquivos (
     id TEXT PRIMARY KEY,
     contrato_id TEXT NOT NULL,
     nome TEXT NOT NULL,
     tipo TEXT NOT NULL,
     tamanho INTEGER NOT NULL,
     dados BLOB NOT NULL,
     criado_em TEXT NOT NULL
   );
   CREATE INDEX IF NOT EXISTS contratos_arquivos_contrato ON contratos_arquivos (contrato_id);`,
  // Documento que tenha ficado sem contrato é apagado.
  "DELETE FROM contratos_arquivos WHERE contrato_id NOT IN (SELECT id FROM contratos)",
  // Sem mudança na estrutura: carta de permanência em todos os planos (ver incluirCartaDePermanencia).
  () => {},
  // Envio de documentos pelo cliente que aceitou a proposta: ele entra com o telefone e envia aos poucos.
  // Os arquivos ficam no banco, como os dos contratos: entram no backup e nunca num link público.
  (db) => {
    const colunas = db.prepare("PRAGMA table_info(propostas)").all().map((c) => c.name);
    const novas = { docs_fone: "TEXT NOT NULL DEFAULT ''", docs_chave: "TEXT", docs_concluido_em: "TEXT" };
    for (const [nome, tipo] of Object.entries(novas)) if (!colunas.includes(nome)) db.exec(`ALTER TABLE propostas ADD COLUMN ${nome} ${tipo}`);
    db.exec(`CREATE TABLE IF NOT EXISTS propostas_arquivos (
     id TEXT PRIMARY KEY,
     token TEXT NOT NULL,
     documento TEXT NOT NULL,
     nome TEXT NOT NULL,
     tipo TEXT NOT NULL,
     tamanho INTEGER NOT NULL,
     dados BLOB NOT NULL,
     criado_em TEXT NOT NULL
   );
   CREATE INDEX IF NOT EXISTS propostas_arquivos_token ON propostas_arquivos (token);`);
  },
  // Ao concluir o envio dos documentos, o cliente confirma o nome e informa o e-mail.
  (db) => {
    const colunas = db.prepare("PRAGMA table_info(propostas)").all().map((c) => c.name);
    for (const nome of ["docs_nome", "docs_email"]) if (!colunas.includes(nome)) db.exec(`ALTER TABLE propostas ADD COLUMN ${nome} TEXT NOT NULL DEFAULT ''`);
  },
  // Quando o corretor avisou o cliente, pelo WhatsApp, que a proposta para assinar foi enviada ao e-mail.
  (db) => {
    if (!db.prepare("PRAGMA table_info(propostas)").all().some((c) => c.name === "proposta_enviada_em")) db.exec("ALTER TABLE propostas ADD COLUMN proposta_enviada_em TEXT");
  },
  // E-mail do cliente no contrato vendido (opcional).
  (db) => {
    if (!db.prepare("PRAGMA table_info(contratos)").all().some((c) => c.name === "email")) db.exec("ALTER TABLE contratos ADD COLUMN email TEXT NOT NULL DEFAULT ''");
  },
  // Contrato vendido criado a partir do aceite, quando o corretor avisa que a proposta foi enviada.
  (db) => {
    if (!db.prepare("PRAGMA table_info(propostas)").all().some((c) => c.name === "contrato_id")) db.exec("ALTER TABLE propostas ADD COLUMN contrato_id TEXT");
  },
  // Financeiro: corretoras com as regras de comissão, e a regra e o valor da adesão de cada contrato vendido.
  (db) => {
    db.exec(`CREATE TABLE IF NOT EXISTS comissao_corretoras (
       id TEXT PRIMARY KEY,
       nome TEXT NOT NULL COLLATE NOCASE UNIQUE,
       criado_em TEXT NOT NULL
     );
     CREATE TABLE IF NOT EXISTS comissao_regras (
       id TEXT PRIMARY KEY,
       corretora_id TEXT NOT NULL,
       nome TEXT NOT NULL,
       segmento TEXT NOT NULL,
       angariacao REAL NOT NULL DEFAULT 0,
       parcelas TEXT NOT NULL DEFAULT '[]',
       observacao TEXT NOT NULL DEFAULT '',
       ordem INTEGER NOT NULL DEFAULT 0,
       criado_em TEXT NOT NULL
     );
     CREATE INDEX IF NOT EXISTS comissao_regras_corretora ON comissao_regras (corretora_id);`);
    const colunas = db.prepare("PRAGMA table_info(contratos)").all().map((c) => c.name);
    if (!colunas.includes("regra_id")) db.exec("ALTER TABLE contratos ADD COLUMN regra_id TEXT");
    if (!colunas.includes("adesao")) db.exec("ALTER TABLE contratos ADD COLUMN adesao REAL");
  },
  // Regras de comissão passaram a ser só de Pessoa física e PME, de um plano cadastrado (PF ou CNPJ).
  // As regras antigas, das tabelas importadas, saem; os contratos que as usavam ficam sem regra.
  (db) => {
    const antigas = `SELECT r.id FROM comissao_regras r WHERE NOT EXISTS (
       SELECT 1 FROM planos p WHERE p.nome = r.nome AND p.categoria = CASE r.segmento WHEN 'PF' THEN 'PF' WHEN 'PME' THEN 'CNPJ' END)`;
    db.exec(`UPDATE contratos SET regra_id = NULL WHERE regra_id IN (${antigas});
     DELETE FROM comissao_regras WHERE id IN (${antigas});`);
  },
  // Cada login tem as próprias corretoras (e as regras delas). O nome só se repete entre logins diferentes.
  // As que já existiam ficam sem dono até um administrador abrir o Financeiro (ver assumirCorretorasSemDono).
  (db) => {
    const colunas = db.prepare("PRAGMA table_info(comissao_corretoras)").all().map((c) => c.name);
    if (colunas.includes("usuario_id")) return;
    db.exec(`CREATE TABLE comissao_corretoras_nova (
       id TEXT PRIMARY KEY,
       usuario_id TEXT NOT NULL DEFAULT '',
       nome TEXT NOT NULL COLLATE NOCASE,
       criado_em TEXT NOT NULL,
       UNIQUE (usuario_id, nome)
     );
     INSERT INTO comissao_corretoras_nova (id, usuario_id, nome, criado_em) SELECT id, '', nome, criado_em FROM comissao_corretoras;
     DROP TABLE comissao_corretoras;
     ALTER TABLE comissao_corretoras_nova RENAME TO comissao_corretoras;`);
  },
  // Ajustes da comissão de cada contrato: percentual e data prevista de cada pagamento, por cima da regra.
  (db) => {
    const colunas = db.prepare("PRAGMA table_info(contratos)").all().map((c) => c.name);
    if (!colunas.includes("comissao_ajustes")) db.exec("ALTER TABLE contratos ADD COLUMN comissao_ajustes TEXT NOT NULL DEFAULT ''");
  },
  // O valor da adesão deixou de ser usado na comissão: a coluna sai.
  (db) => {
    if (db.prepare("PRAGMA table_info(contratos)").all().some((c) => c.name === "adesao")) db.exec("ALTER TABLE contratos DROP COLUMN adesao");
  },
  // Resgate: o cliente que cotou há mais de 90 dias recebe uma mensagem automática, uma vez só (um por usuário e telefone).
  `CREATE TABLE IF NOT EXISTS resgates (
     id TEXT PRIMARY KEY,
     usuario_id TEXT NOT NULL,
     fone TEXT NOT NULL,
     cliente TEXT NOT NULL DEFAULT '',
     plano TEXT NOT NULL DEFAULT '',
     cotacao_em TEXT NOT NULL,
     status TEXT NOT NULL DEFAULT 'pendente',
     criado_em TEXT NOT NULL,
     enviado_em TEXT,
     tentativas INTEGER NOT NULL DEFAULT 0,
     erro TEXT NOT NULL DEFAULT '',
     mensagem TEXT NOT NULL DEFAULT '',
     UNIQUE (usuario_id, fone)
   );
   CREATE TABLE IF NOT EXISTS resgate_config (
     usuario_id TEXT PRIMARY KEY,
     ativo INTEGER NOT NULL DEFAULT 1,
     mensagem TEXT NOT NULL DEFAULT ''
   );`,
  // Cada corretor escolhe depois de quantos dias sem cotar o cliente entra no resgate.
  (db) => {
    if (!db.prepare("PRAGMA table_info(resgate_config)").all().some((c) => c.name === "dias")) {
      db.exec(`ALTER TABLE resgate_config ADD COLUMN dias INTEGER NOT NULL DEFAULT ${DIAS_RESGATE_PADRAO}`);
    }
  },
  // Cada vendedor escolhe quantas mensagens saem por dia e quantos minutos esperar entre uma e outra.
  (db) => {
    const colunas = db.prepare("PRAGMA table_info(resgate_config)").all().map((c) => c.name);
    const novas = { limite_dia: LIMITE_RESGATE_PADRAO, intervalo_min: INTERVALO_RESGATE_PADRAO.min, intervalo_max: INTERVALO_RESGATE_PADRAO.max };
    for (const [nome, padrao] of Object.entries(novas)) {
      if (!colunas.includes(nome)) db.exec(`ALTER TABLE resgate_config ADD COLUMN ${nome} INTEGER NOT NULL DEFAULT ${padrao}`);
    }
  },
  // Mensalidade de uso do sistema: a assinatura de cada corretor e cada mês cobrado (controle manual do pagamento).
  // "bloqueado" marca quem foi desativado pelo atraso: só esses voltam sozinhos quando o atraso é pago.
  `CREATE TABLE IF NOT EXISTS assinaturas (
     usuario_id TEXT PRIMARY KEY,
     valor REAL NOT NULL,
     dia INTEGER NOT NULL,
     inicio TEXT NOT NULL,
     ativa INTEGER NOT NULL DEFAULT 1,
     observacao TEXT NOT NULL DEFAULT '',
     bloqueado INTEGER NOT NULL DEFAULT 0,
     criado_em TEXT NOT NULL
   );
   CREATE TABLE IF NOT EXISTS mensalidades (
     id TEXT PRIMARY KEY,
     usuario_id TEXT NOT NULL,
     competencia TEXT NOT NULL,
     vencimento TEXT NOT NULL,
     valor REAL NOT NULL,
     pago_em TEXT,
     forma TEXT NOT NULL DEFAULT '',
     observacao TEXT NOT NULL DEFAULT '',
     dispensada INTEGER NOT NULL DEFAULT 0,
     criado_em TEXT NOT NULL,
     UNIQUE (usuario_id, competencia)
   );
   CREATE TABLE IF NOT EXISTS mensalidade_config (
     id INTEGER PRIMARY KEY CHECK (id = 1),
     dias_bloqueio INTEGER NOT NULL DEFAULT 0
   );`,
  // Registro de alterações das mensalidades: quem mudou a cobrança ou um pagamento, e quando.
  `CREATE TABLE IF NOT EXISTS mensalidade_log (
     id TEXT PRIMARY KEY,
     usuario_id TEXT NOT NULL,
     em TEXT NOT NULL,
     autor TEXT NOT NULL DEFAULT '',
     descricao TEXT NOT NULL
   );
   CREATE INDEX IF NOT EXISTS idx_mensalidade_log_usuario ON mensalidade_log (usuario_id, em);`,
  // Régua de cobrança: lembretes automáticos antes, no dia e depois do vencimento, por WhatsApp e e-mail.
  // Começa sem canal ligado: nada sai até o administrador escolher. Cada lembrete sai uma vez só por mês e canal.
  (db) => {
    const colunas = db.prepare("PRAGMA table_info(mensalidade_config)").all().map((c) => c.name);
    const novas = {
      lembrete_antes: "INTEGER NOT NULL DEFAULT 5", lembrete_dia: "INTEGER NOT NULL DEFAULT 1", lembrete_depois: "INTEGER NOT NULL DEFAULT 3",
      canal_whatsapp: "INTEGER NOT NULL DEFAULT 0", canal_email: "INTEGER NOT NULL DEFAULT 0",
      como_pagar: "TEXT NOT NULL DEFAULT ''", whatsapp_de: "TEXT NOT NULL DEFAULT ''",
    };
    for (const [nome, tipo] of Object.entries(novas)) {
      if (!colunas.includes(nome)) db.exec(`ALTER TABLE mensalidade_config ADD COLUMN ${nome} ${tipo}`);
    }
    db.exec(`CREATE TABLE IF NOT EXISTS mensalidade_lembretes (
       mensalidade_id TEXT NOT NULL,
       etapa TEXT NOT NULL,
       canal TEXT NOT NULL,
       enviado_em TEXT NOT NULL,
       PRIMARY KEY (mensalidade_id, etapa, canal)
     )`);
  },
  // Sem mudança na estrutura: marca a chegada da Amil PME Interior MG 1, coparticipação 30% (ver PLANOS_NOVOS).
  () => {},
  // Venda pelo Histórico: a cotação guarda o contrato que ela gerou em Contratos Vendidos.
  (db) => {
    if (!db.prepare("PRAGMA table_info(cotacoes)").all().some((c) => c.name === "contrato_id")) db.exec("ALTER TABLE cotacoes ADD COLUMN contrato_id TEXT");
  },
  // Sem mudança na estrutura: rede da Amil Interior MG 1 só com as 7 cidades dela (ver atualizarRedeAmilInterior).
  () => {},
  // Desempenho: o Histórico e o Resgate procuram contrato e cotação pelo dono e telefone; sem índice, cada cotação
  // percorria a tabela inteira de contratos.
  `CREATE INDEX IF NOT EXISTS idx_contratos_usuario_fone ON contratos (usuario_id, fone);
   CREATE INDEX IF NOT EXISTS idx_cotacoes_usuario_fone ON cotacoes (usuario_id, fone);`,
  // Pessoa física por adesão: a administradora do plano e as entidades que o titular pode usar (uma por linha,
  // "SIGLA – público"). A cotação filtra os planos por elas (ver preencherAdministradoras).
  (db) => {
    const colunas = db.prepare("PRAGMA table_info(planos)").all().map((c) => c.name);
    for (const c of ["administradora", "entidades"]) if (!colunas.includes(c)) db.exec(`ALTER TABLE planos ADD COLUMN ${c} TEXT NOT NULL DEFAULT ''`);
  },
  // Sem mudança na estrutura: entidades ASPROLI e AAFP nos planos Amil por adesão (ver preencherEntidadesAmil).
  () => {},
  // Sem mudança na estrutura: marca a chegada dos planos Unimed BH por adesão da Qualicorp (ver PLANOS_NOVOS).
  () => {},
  // Sem mudança na estrutura: SulAmérica por adesão com as 24 entidades do guia de MG, o Clássico 100 e a tabela 001
  // da ANAPROLIE (ver PLANOS_NOVOS e atualizarEntidadesSulamerica).
  () => {},
  // Sem mudança na estrutura: Hapvida individual (PF) de Uberlândia e Uberaba (ver PLANOS_NOVOS).
  () => {},
  // Unicor é a administradora, não faz parte do nome do plano: "HAPVIDA NOSSO PLANO UNICOR" vira "HAPVIDA NOSSO PLANO" e
  // passa a ser uma opção de administradora no mesmo cartão.
  "UPDATE planos SET nome = TRIM(REPLACE(REPLACE(nome, ' UNICOR', ''), '  ', ' ')) WHERE nome LIKE '%UNICOR%'",
  // Nosso Plano por adesão (Uberlândia e Uberaba): a administradora é a Unicor, com as entidades ASPROFI, CAEEPP e Mais
  // Comerciários; a descrição troca só os trechos da Affix e da entidade única, se ainda estiverem lá.
  "UPDATE planos SET administradora = 'Unicor', entidades = 'ASPROFI' || char(10) || 'CAEEPP – Estudantes' || char(10) || 'Mais Comerciários', descricao = REPLACE(REPLACE(REPLACE(REPLACE(descricao, '(Affix Administradora de Benefícios)', '(Unicor)'), 'O titular precisa ter vínculo com uma entidade: FNEL (estudantes, R$ 10,00/mês), UNIPRO (profissionais liberais, R$ 5,00/mês), ASCOSERVI (comércio, indústria e serviços, R$ 10,00/mês), FADESP (advogados, bacharéis e estagiários de Direito, R$ 7,00/mês) ou ANSP (servidores públicos, R$ 10,00/mês).', 'O titular precisa ter vínculo com uma entidade: ASPROFI, CAEEPP (estudantes) ou Mais Comerciários.'), '(Unicor, entidade CAEEPP)', '(Unicor)'), 'Titular: estudante com vínculo à entidade (', 'O titular precisa ter vínculo com uma entidade: ASPROFI, CAEEPP ou Mais Comerciários. Na CAEEPP, o titular é estudante (') WHERE id IN ('hapvida-nosso-plano-total', 'hapvida-nosso-plano-parcial', 'hapvida-nosso-plano-uberaba-total', 'hapvida-nosso-plano-uberaba-parcial')",
  // Meses de fidelidade do plano (vazio = 12 meses) e chegada da SulAmérica PME da tabela MG-TM, que tem planos de
  // 12 e de 24 meses (ver PLANOS_NOVOS).
  (db) => {
    const colunas = db.prepare("PRAGMA table_info(planos)").all().map((c) => c.name);
    if (!colunas.includes("fidelidade_meses")) db.exec("ALTER TABLE planos ADD COLUMN fidelidade_meses INTEGER");
  },
  // IOF do plano, em percentual sobre a mensalidade: a cotação mostra o valor do IOF e o total com IOF.
  // A SulAmérica PME cobra 2,38%; plano em que o IOF já foi editado fica como está.
  (db) => {
    const colunas = db.prepare("PRAGMA table_info(planos)").all().map((c) => c.name);
    if (!colunas.includes("iof")) db.exec("ALTER TABLE planos ADD COLUMN iof REAL");
    db.exec("UPDATE planos SET iof = 2.38 WHERE id LIKE 'sulamerica-pme-%' AND iof IS NULL");
  },
  // Assistente: as conversas de cada login (a conversa inteira com a IA, como a API devolveu), as ações que a IA
  // propõe e que só acontecem quando o usuário confirma na tela, e o registro de tudo o que o assistente consultou
  // ou fez (ver server/assistente.js).
  `CREATE TABLE IF NOT EXISTS assistente_conversas (
     id TEXT PRIMARY KEY,
     usuario_id TEXT NOT NULL DEFAULT '',
     titulo TEXT NOT NULL DEFAULT '',
     mensagens TEXT NOT NULL DEFAULT '[]',
     notas TEXT NOT NULL DEFAULT '[]',
     criada_em TEXT NOT NULL,
     atualizada_em TEXT NOT NULL
   );
   CREATE INDEX IF NOT EXISTS assistente_conversas_dono ON assistente_conversas (usuario_id, atualizada_em);
   CREATE TABLE IF NOT EXISTS assistente_acoes (
     id TEXT PRIMARY KEY,
     usuario_id TEXT NOT NULL DEFAULT '',
     conversa_id TEXT NOT NULL,
     tipo TEXT NOT NULL,
     resumo TEXT NOT NULL,
     requisicao TEXT NOT NULL,
     situacao TEXT NOT NULL DEFAULT 'pendente',
     resultado TEXT NOT NULL DEFAULT '',
     criada_em TEXT NOT NULL,
     resolvida_em TEXT
   );
   CREATE INDEX IF NOT EXISTS assistente_acoes_conversa ON assistente_acoes (conversa_id);
   CREATE TABLE IF NOT EXISTS assistente_registro (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     usuario_id TEXT NOT NULL DEFAULT '',
     conversa_id TEXT NOT NULL DEFAULT '',
     em TEXT NOT NULL,
     tipo TEXT NOT NULL,
     detalhe TEXT NOT NULL DEFAULT ''
   );
   CREATE INDEX IF NOT EXISTS assistente_registro_dono ON assistente_registro (usuario_id, em);`,
  // Assistente que aprende: perguntas que ele não soube responder (lacunas, agrupadas pelo texto), a avaliação
  // de cada resposta (útil ou não, com o que faltou) e a base de conhecimento que o administrador escreve,
  // revisa e aprova. Só o conhecimento aprovado entra nas respostas.
  `CREATE TABLE IF NOT EXISTS assistente_lacunas (
     id TEXT PRIMARY KEY,
     chave TEXT NOT NULL UNIQUE,
     pergunta TEXT NOT NULL,
     tipo TEXT NOT NULL DEFAULT 'sem_resposta',
     vezes INTEGER NOT NULL DEFAULT 1,
     usuario_id TEXT NOT NULL DEFAULT '',
     situacao TEXT NOT NULL DEFAULT 'aberta',
     primeira_em TEXT NOT NULL,
     ultima_em TEXT NOT NULL
   );
   CREATE TABLE IF NOT EXISTS assistente_avaliacoes (
     id TEXT PRIMARY KEY,
     usuario_id TEXT NOT NULL DEFAULT '',
     conversa_id TEXT NOT NULL,
     indice INTEGER NOT NULL,
     pergunta TEXT NOT NULL DEFAULT '',
     resposta TEXT NOT NULL DEFAULT '',
     nota INTEGER NOT NULL,
     comentario TEXT NOT NULL DEFAULT '',
     situacao TEXT NOT NULL DEFAULT 'aberta',
     em TEXT NOT NULL,
     UNIQUE (usuario_id, conversa_id, indice)
   );
   CREATE TABLE IF NOT EXISTS assistente_conhecimento (
     id TEXT PRIMARY KEY,
     perguntas TEXT NOT NULL,
     resposta TEXT NOT NULL,
     situacao TEXT NOT NULL DEFAULT 'pendente',
     origem TEXT NOT NULL DEFAULT '',
     criado_por TEXT NOT NULL DEFAULT '',
     criado_em TEXT NOT NULL,
     atualizado_em TEXT NOT NULL,
     aprovado_por TEXT NOT NULL DEFAULT '',
     aprovado_em TEXT,
     usos INTEGER NOT NULL DEFAULT 0
   );`,
  // Reajuste de 10% do PLAM TOTAL empresarial (tabela UniCor de novembro de 2026). Só troca os preços que ainda são os
  // da tabela anterior: o que já foi atualizado à mão fica como está.
  (db) => {
    const antes = { enf: [131.73, 170.35, 190.81, 213.71, 240.57, 271.21, 339.01, 406.82, 553.99, 785.05], apto: [174.49, 209.37, 240.79, 276.87, 318.4, 366.19, 427.35, 555.55, 750.04, 1045.57] };
    const depois = { enf: [144.9, 187.39, 209.9, 235.08, 264.63, 298.33, 372.92, 447.5, 609.39, 863.55], apto: [191.94, 230.3, 264.87, 304.56, 350.24, 402.81, 470.08, 611.11, 825.05, 1150.12] };
    const igual = (texto, lista) => { try { return JSON.stringify(JSON.parse(texto)) === JSON.stringify(lista); } catch { return false; } };
    const p = db.prepare("SELECT faixas_enf, faixas_apto FROM planos WHERE id = 'plam-total-cnpj'").get();
    if (!p) return;
    const enf = igual(p.faixas_enf, antes.enf) ? JSON.stringify(depois.enf) : p.faixas_enf;
    const apto = igual(p.faixas_apto, antes.apto) ? JSON.stringify(depois.apto) : p.faixas_apto;
    if (enf === p.faixas_enf && apto === p.faixas_apto) return;
    db.prepare("UPDATE planos SET faixas_enf = ?, faixas_apto = ?, atualizado_em = ? WHERE id = 'plam-total-cnpj'").run(enf, apto, new Date().toISOString());
  },
  // Mensagens prontas: o texto do WhatsApp de cada plano vendido, usado na tela Contratos vendidos.
  `CREATE TABLE IF NOT EXISTS mensagens_prontas (
     plano_id TEXT PRIMARY KEY,
     texto TEXT NOT NULL,
     atualizado_em TEXT NOT NULL
   );`,
  // Mensagens prontas de cada login: a de usuario_id vazio é a padrão, do administrador, e vale para quem não
  // escreveu a sua. As que já existiam viram a padrão.
  (db) => {
    if (db.prepare("PRAGMA table_info(mensagens_prontas)").all().some((c) => c.name === "usuario_id")) return;
    db.exec(`CREATE TABLE mensagens_prontas_nova (
       usuario_id TEXT NOT NULL DEFAULT '',
       plano_id TEXT NOT NULL,
       texto TEXT NOT NULL,
       atualizado_em TEXT NOT NULL,
       PRIMARY KEY (usuario_id, plano_id)
     );
     INSERT INTO mensagens_prontas_nova (usuario_id, plano_id, texto, atualizado_em) SELECT '', plano_id, texto, atualizado_em FROM mensagens_prontas;
     DROP TABLE mensagens_prontas;
     ALTER TABLE mensagens_prontas_nova RENAME TO mensagens_prontas;`);
  },
  // Mensagens prontas por grupo (CNPJ: a operadora; adesão: o nome do plano), não mais pelo id do plano. Se o mesmo
  // login escreveu para vários planos do grupo, fica a mais recente.
  (db) => {
    if (db.prepare("PRAGMA table_info(mensagens_prontas)").all().some((c) => c.name === "grupo")) return;
    const planos = new Map(db.prepare("SELECT id, nome, categoria FROM planos").all().map((p) => [p.id, p]));
    const ficam = new Map();
    for (const m of db.prepare("SELECT usuario_id, plano_id, texto, atualizado_em FROM mensagens_prontas ORDER BY atualizado_em").all()) {
      const p = planos.get(m.plano_id);
      if (!p) continue;
      const grupo = grupoDaMensagem(p).id;
      ficam.set(`${m.usuario_id}|${grupo}`, { ...m, grupo });
    }
    db.exec(`DROP TABLE mensagens_prontas;
      CREATE TABLE mensagens_prontas (
        usuario_id TEXT NOT NULL DEFAULT '',
        grupo TEXT NOT NULL,
        texto TEXT NOT NULL,
        atualizado_em TEXT NOT NULL,
        PRIMARY KEY (usuario_id, grupo)
      );`);
    const inserir = db.prepare("INSERT INTO mensagens_prontas (usuario_id, grupo, texto, atualizado_em) VALUES (?, ?, ?, ?)");
    for (const m of ficam.values()) inserir.run(m.usuario_id, m.grupo, m.texto, m.atualizado_em);
  },
  // Os planos de adesão deixam de se agrupar por operadora (cada um tem a sua administradora): a mensagem que estava
  // no grupo da operadora (ex.: "PF|HAPVIDA") passa para cada plano de adesão dela, sem trocar a que o plano já tiver.
  (db) => {
    const porOperadora = new Map(), nomes = new Set();
    for (const p of db.prepare("SELECT nome, categoria FROM planos WHERE categoria = 'PF'").all()) {
      const id = grupoDaMensagem(p).id, op = `PF|${operadoraDoPlano(p.nome)}`;
      nomes.add(id);
      if (!porOperadora.has(op)) porOperadora.set(op, new Set());
      porOperadora.get(op).add(id);
    }
    const tirar = db.prepare("DELETE FROM mensagens_prontas WHERE usuario_id = ? AND grupo = ?");
    const inserir = db.prepare("INSERT INTO mensagens_prontas (usuario_id, grupo, texto, atualizado_em) VALUES (?, ?, ?, ?) ON CONFLICT (usuario_id, grupo) DO NOTHING");
    for (const m of db.prepare("SELECT usuario_id, grupo, texto, atualizado_em FROM mensagens_prontas WHERE grupo LIKE 'PF|%'").all()) {
      // Já é de um plano (ex.: "PF|PLAMEDH", que é nome de plano e de operadora) ou de uma operadora sem plano: fica.
      if (nomes.has(m.grupo) || !porOperadora.has(m.grupo)) continue;
      tirar.run(m.usuario_id, m.grupo);
      for (const id of porOperadora.get(m.grupo)) inserir.run(m.usuario_id, id, m.texto, m.atualizado_em);
    }
  },
  // Excluir um contrato procura as cotações e os aceites ligados a ele, e o Histórico confere o contrato de cada venda:
  // com o índice, a busca deixa de ler as tabelas inteiras.
  `CREATE INDEX IF NOT EXISTS idx_cotacoes_contrato ON cotacoes (contrato_id);
   CREATE INDEX IF NOT EXISTS idx_propostas_contrato ON propostas (contrato_id);`,
  // Conexão de WhatsApp (Evolution) de cada login: quando a Evolution trava numa conexão, o cotador passa a usar outra
  // (versão seguinte), e o vendedor conecta de novo pelo QR Code.
  `CREATE TABLE IF NOT EXISTS whatsapp_conexoes (
     usuario_id TEXT PRIMARY KEY,
     versao INTEGER NOT NULL DEFAULT 0
   );`,
  // Quando cada login usou o sistema pela última vez (o "Visto por último" da tela de usuários).
  (db) => {
    if (!db.prepare("PRAGMA table_info(usuarios)").all().some((c) => c.name === "visto_em")) db.exec("ALTER TABLE usuarios ADD COLUMN visto_em TEXT");
  },
  // Amil PME Interior MG 1 com coparticipação 40% e parcial (tabela impressa em 10/12/2026; ver PLANOS_NOVOS): abre
  // espaço na ordem para os 16 planos novos, que ficam ao lado dos 30% de cada produto, como nos planos Amil da capital.
  // Banco que já tem os planos novos (ou ainda não tem planos) fica como está.
  (db) => {
    if (!db.prepare("SELECT 1 FROM planos WHERE id = 'amil-pme-interior-mg1-prata-30'").get()) return;
    if (db.prepare("SELECT 1 FROM planos WHERE id = 'amil-pme-interior-mg1-prata-40'").get()) return;
    db.exec("UPDATE planos SET ordem = ordem + 8 WHERE ordem >= 300");
    const ordem = db.prepare("UPDATE planos SET ordem = ? WHERE id = ?");
    for (const [i, prod] of ["prata", "ouro", "platinum-r1", "platinum-r2"].entries()) {
      ordem.run(284 + 6 * i, `amil-pme-interior-mg1-${prod}-30`);
      ordem.run(285 + 6 * i, `amil-pme-interior-mg1-${prod}-30-mei`);
    }
  },
  // Sem mudança na estrutura: marca a chegada da EVO Saúde Uberaba por adesão, da Unicor (ver PLANOS_NOVOS).
  () => {},
  // De qual cotação do histórico saiu cada link de proposta: ao excluir a cotação, os links dela saem juntos.
  // O mesmo link pode servir a duas cotações iguais; ele só sai quando nenhuma das duas existir mais.
  `CREATE TABLE IF NOT EXISTS propostas_cotacoes (
     token TEXT NOT NULL,
     cotacao_id TEXT NOT NULL,
     PRIMARY KEY (token, cotacao_id)
   );
   CREATE INDEX IF NOT EXISTS idx_propostas_cotacoes_cotacao ON propostas_cotacoes (cotacao_id);`,
  // "Hospital de Clínicas do Triângulo" passa a se chamar "Hospital do Triângulo" na rede dos planos.
  // Mensagens e propostas já enviadas ficam como foram mandadas.
  "UPDATE planos SET rede = REPLACE(rede, 'Hospital de Clínicas do Triângulo', 'Hospital do Triângulo') WHERE rede LIKE '%Hospital de Clínicas do Triângulo%'",
  // Comissão já marcada como paga passa a guardar os valores de quando foi paga: as que existem ficam com os de hoje.
  (db) => {
    const gravar = db.prepare("UPDATE contratos SET comissao_ajustes = ? WHERE id = ?");
    for (const l of db.prepare("SELECT * FROM contratos WHERE comissao_ajustes LIKE '%\"pago\":true%'").all()) {
      const r = db.prepare("SELECT r.*, c.nome AS corretora FROM comissao_regras r JOIN comissao_corretoras c ON c.id = r.corretora_id WHERE r.id = ?").get(l.regra_id ?? "");
      if (!r) continue;
      const ajustes = comRecibos({ valor: l.valor, ativacao: l.ativacao, ajustes: JSON.parse(l.comissao_ajustes) }, { ...linhaParaRegra(r), corretora: r.corretora });
      gravar.run(Object.keys(ajustes).length ? JSON.stringify(ajustes) : "", l.id);
    }
  },
  // Os documentos dos clientes saem do banco para a pasta dados\documentos (ver tirarDocumentosDoBanco). A fila guarda
  // o que já foi excluído e ainda falta apagar do disco: se o cotador cair no meio, termina ao abrir.
  (db) => {
    for (const tabela of ["contratos_arquivos", "propostas_arquivos"]) {
      if (!db.prepare(`PRAGMA table_info(${tabela})`).all().some((c) => c.name === "arquivo")) db.exec(`ALTER TABLE ${tabela} ADD COLUMN arquivo TEXT NOT NULL DEFAULT ''`);
    }
    db.exec("CREATE TABLE IF NOT EXISTS documentos_a_apagar (arquivo TEXT PRIMARY KEY)");
  },
  // Sem mudança na estrutura: marca a chegada do Nosso Plano de Uberlândia pela Affix (ver PLANOS_NOVOS).
  () => {},
  // Unimed por adesão da Allcare (tabela de 10/11/2025): as entidades, que faltavam no cadastro. As regras delas vão para
  // a observação só onde ela não aparece para o cliente. Entidades já informadas ficam como estão.
  (db) => preencherEntidades(db, "Allcare", ["unimed-pleno-on-pf", "unimed-udiplan-on-pf"], ENTIDADES_ALLCARE, REGRAS_ALLCARE),
  // Aurora (Quali) e Plamedh (Union) por adesão: as entidades das tabelas, do mesmo jeito.
  (db) => {
    preencherEntidades(db, "Quali", ["aurora-saude-pf"], ENTIDADES_AURORA, REGRAS_AURORA);
    preencherEntidades(db, "Union", ["plamedh-pf", "plamedh-kids-pf"], ENTIDADES_PLAMEDH, REGRAS_PLAMEDH);
  },
  // PLAM Saúde por adesão (Unicor, tabela de março/2026): as entidades, do mesmo jeito.
  (db) => preencherEntidades(db, "Unicor", ["plam-saude-pf"], ENTIDADES_PLAM, REGRAS_PLAM),
  // Toda entidade diz de quem é: faltava na ASPROFI e na Mais Comerciários (Nosso Plano da Unicor), e a AMB Magistrados
  // só trazia o nome da associação. Troca só a linha que está como veio; o que foi editado à mão fica.
  (db) => {
    const trocar = db.prepare("UPDATE planos SET entidades = TRIM(REPLACE(char(10) || entidades || char(10), char(10) || ? || char(10), char(10) || ? || char(10)), char(10)) WHERE categoria = 'PF' AND entidades <> ''");
    trocar.run("ASPROFI", "ASPROFI – Profissionais liberais");
    trocar.run("Mais Comerciários", "Mais Comerciários – Comércio e serviços");
    trocar.run("AMB Magistrados – Associação dos Magistrados Brasileiros", "AMB Magistrados – Magistrados (Associação dos Magistrados Brasileiros)");
  },
  // Nosso Plano de Uberlândia pela Unicor: a taxa e a coparticipação ainda eram as da tabela da Affix. Os preços são
  // iguais. Só troca os valores que estão como vieram; os cadastros da Affix ficam como estão.
  (db) => {
    const ids = "id IN ('hapvida-nosso-plano-total', 'hapvida-nosso-plano-parcial') AND administradora = 'Unicor'";
    db.exec(`UPDATE planos SET taxa = 7 WHERE ${ids} AND taxa = 10`);
    const trocar = db.prepare(`UPDATE planos SET copart_texto = REPLACE(copart_texto, ?1, ?2), copart_tabela = REPLACE(copart_tabela, ?1, ?2) WHERE ${ids}`);
    for (const [affix, unicor] of [["43,63", "27,83"], ["61,82", "47,77"], ["51,52", "50,14"], ["125,93", "125,36"], ["78,87", "86,36"], ["42,47", "26,58"]]) trocar.run(`R$ ${affix}`, `R$ ${unicor}`);
  },
  // Base de Clientes (só administradores): nome e telefone cadastrados à mão, que recebem a mensagem automática pelo
  // WhatsApp. Começa com o envio desligado: nada sai até o administrador escrever a mensagem e ligar.
  `CREATE TABLE IF NOT EXISTS base_clientes (
     id TEXT PRIMARY KEY,
     usuario_id TEXT NOT NULL,
     fone TEXT NOT NULL,
     nome TEXT NOT NULL,
     status TEXT NOT NULL DEFAULT 'pendente',
     criado_em TEXT NOT NULL,
     enviado_em TEXT,
     tentativas INTEGER NOT NULL DEFAULT 0,
     erro TEXT NOT NULL DEFAULT '',
     mensagem TEXT NOT NULL DEFAULT '',
     UNIQUE (usuario_id, fone)
   );
   CREATE TABLE IF NOT EXISTS base_clientes_config (
     usuario_id TEXT PRIMARY KEY,
     ativo INTEGER NOT NULL DEFAULT 0,
     mensagem TEXT NOT NULL DEFAULT '',
     limite_dia INTEGER NOT NULL,
     intervalo_min INTEGER NOT NULL,
     intervalo_max INTEGER NOT NULL
   );`,
  // Base de Clientes: cotação marcada à mão (feita com outro telefone).
  (db) => {
    if (!db.prepare("PRAGMA table_info(base_clientes)").all().some((c) => c.name === "cotou_em")) db.exec("ALTER TABLE base_clientes ADD COLUMN cotou_em TEXT");
  },
  // Base de Clientes: de quantos em quantos meses a mensagem se repete para quem está sem retorno (0 = não repete).
  (db) => {
    if (!db.prepare("PRAGMA table_info(base_clientes_config)").all().some((c) => c.name === "repetir_meses")) db.exec("ALTER TABLE base_clientes_config ADD COLUMN repetir_meses INTEGER NOT NULL DEFAULT 6");
  },
  // Base de Clientes: em até quantos dias depois da mensagem a cotação conta como resultado dela.
  (db) => {
    if (!db.prepare("PRAGMA table_info(base_clientes_config)").all().some((c) => c.name === "prazo_dias")) db.exec("ALTER TABLE base_clientes_config ADD COLUMN prazo_dias INTEGER NOT NULL DEFAULT 30");
  },
  // Do Resgate para a Base de Clientes: quem foi contatado e não comprou sai do Resgate depois de tantos dias (base_dias) e
  // espera tantos meses na base (resgate_meses) até entrar na fila. base_em = quando saiu; resgate_em = quando chegou.
  (db) => {
    const novas = [["resgates", "base_em", "TEXT"], ["resgate_config", "base_dias", "INTEGER NOT NULL DEFAULT 30"],
      ["base_clientes", "resgate_em", "TEXT"], ["base_clientes_config", "resgate_meses", "INTEGER NOT NULL DEFAULT 3"]];
    for (const [tabela, coluna, tipo] of novas) {
      if (!db.prepare(`PRAGMA table_info(${tabela})`).all().some((c) => c.name === coluna)) db.exec(`ALTER TABLE ${tabela} ADD COLUMN ${coluna} ${tipo}`);
    }
  },
  // Quando a situação da cotação mudou pela última vez (Início e Kanban: "parada há tantos dias"). O gatilho vale
  // para qualquer caminho que mude a situação; nas cotações antigas fica vazio, e conta a data da cotação.
  (db) => {
    if (!db.prepare("PRAGMA table_info(cotacoes)").all().some((c) => c.name === "status_em")) db.exec("ALTER TABLE cotacoes ADD COLUMN status_em TEXT");
    db.exec(`CREATE TRIGGER IF NOT EXISTS cotacoes_status_em AFTER UPDATE OF status ON cotacoes WHEN NEW.status IS NOT OLD.status
      BEGIN UPDATE cotacoes SET status_em = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = NEW.id; END`);
  },
  // "Ver como outro usuário": quem viu como quem, quando liberou alterações e quando voltou. Os nomes ficam guardados
  // para o registro continuar claro depois que um login é excluído.
  `CREATE TABLE IF NOT EXISTS ver_como_log (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     em TEXT NOT NULL,
     admin_id TEXT NOT NULL,
     admin_nome TEXT NOT NULL,
     usuario_id TEXT NOT NULL,
     usuario_nome TEXT NOT NULL,
     acao TEXT NOT NULL
   );`,
  // Prova do aceite: telefone informado, endereço de internet, aparelho e o resumo (SHA-256) da proposta aceita.
  (db) => {
    const tem = new Set(db.prepare("PRAGMA table_info(propostas)").all().map((c) => c.name));
    for (const c of ["aceite_fone", "aceite_ip", "aceite_agente", "aceite_resumo"]) if (!tem.has(c)) db.exec(`ALTER TABLE propostas ADD COLUMN ${c} TEXT NOT NULL DEFAULT ''`);
  },
  // Lixeira (cotações, aceites e contratos excluídos voltam por 30 dias), registro de quem excluiu ou alterou, avisos de
  // cada login e quem pediu para não receber mensagens. "dados" da lixeira guarda as linhas excluídas, por tabela.
  (db) => {
    db.exec(`CREATE TABLE IF NOT EXISTS lixeira (
       id TEXT PRIMARY KEY, usuario_id TEXT NOT NULL, tipo TEXT NOT NULL, titulo TEXT NOT NULL, detalhe TEXT NOT NULL DEFAULT '',
       dados TEXT NOT NULL, autor TEXT NOT NULL DEFAULT '', em TEXT NOT NULL
     );
     CREATE INDEX IF NOT EXISTS idx_lixeira_dono ON lixeira (usuario_id, em);
     CREATE TABLE IF NOT EXISTS lixeira_arquivos (
       id TEXT PRIMARY KEY, lixeira_id TEXT NOT NULL, documento TEXT NOT NULL DEFAULT '', nome TEXT NOT NULL, tipo TEXT NOT NULL,
       tamanho INTEGER NOT NULL, dados BLOB NOT NULL, arquivo TEXT NOT NULL DEFAULT '', criado_em TEXT NOT NULL
     );
     CREATE INDEX IF NOT EXISTS idx_lixeira_arquivos ON lixeira_arquivos (lixeira_id);
     CREATE TABLE IF NOT EXISTS registro_alteracoes (
       id INTEGER PRIMARY KEY AUTOINCREMENT, em TEXT NOT NULL, autor_id TEXT NOT NULL, autor TEXT NOT NULL, conta TEXT NOT NULL DEFAULT '',
       acao TEXT NOT NULL, item TEXT NOT NULL, detalhe TEXT NOT NULL DEFAULT ''
     );
     CREATE TABLE IF NOT EXISTS avisos (
       id INTEGER PRIMARY KEY AUTOINCREMENT, usuario_id TEXT NOT NULL, em TEXT NOT NULL, tipo TEXT NOT NULL, texto TEXT NOT NULL,
       alvo TEXT NOT NULL DEFAULT '', lido_em TEXT
     );
     CREATE INDEX IF NOT EXISTS idx_avisos_dono ON avisos (usuario_id, id);
     CREATE TABLE IF NOT EXISTS nao_receber (
       usuario_id TEXT NOT NULL, chave TEXT NOT NULL, fone TEXT NOT NULL, em TEXT NOT NULL, PRIMARY KEY (usuario_id, chave)
     );`);
    const novas = [["whatsapp_conexoes", "lidas_ate", "TEXT"], ["resgate_config", "avisar_sair", "INTEGER NOT NULL DEFAULT 0"], ["base_clientes_config", "avisar_sair", "INTEGER NOT NULL DEFAULT 0"]];
    for (const [tabela, coluna, tipo] of novas) {
      if (!db.prepare(`PRAGMA table_info(${tabela})`).all().some((c) => c.name === coluna)) db.exec(`ALTER TABLE ${tabela} ADD COLUMN ${coluna} ${tipo}`);
    }
  },
  // Unimed PME (tabela de venda 2027): o preço passa a depender do número de vidas (2 a 10, 11 a 29, 30 a 79 e 80 a 99) e
  // muda a regra de dependentes e agregados. Só troca o preço que ainda é o da tabela anterior; texto editado à mão fica,
  // com a regra nova no fim. A regra não vai na proposta: plano com a observação ligada fica sem ela.
  (db) => {
    const igual = (texto, lista) => { try { return JSON.stringify(JSON.parse(texto)) === JSON.stringify(lista); } catch { return false; } };
    const precos = db.prepare("UPDATE planos SET faixas_enf = ?, faixas_apto = ?, tabelas_por_vidas = ?, atualizado_em = ? WHERE id = ?");
    const texto = db.prepare("UPDATE planos SET descricao = ? WHERE id = ?");
    for (const [id, t] of Object.entries(UNIMED_PME_2027)) {
      const p = db.prepare("SELECT faixas_enf, faixas_apto, tabelas_por_vidas, descricao, mostrar_observacao FROM planos WHERE id = ?").get(id);
      if (!p) continue;
      if (igual(p.faixas_enf, t.antes[0]) && igual(p.faixas_apto, t.antes[1]) && !p.tabelas_por_vidas) {
        precos.run(JSON.stringify(t.faixasEnf), JSON.stringify(t.faixasApto), JSON.stringify(t.tabelasPorVidas), new Date().toISOString(), id);
      }
      if (p.mostrar_observacao || p.descricao.includes(DEPENDENTES_UNIMED_PME)) continue;
      texto.run(p.descricao.includes(DEPENDENTES_ANTIGOS_UNIMED_PME) ? p.descricao.replace(DEPENDENTES_ANTIGOS_UNIMED_PME, DEPENDENTES_UNIMED_PME) : [p.descricao.trim(), DEPENDENTES_UNIMED_PME].filter(Boolean).join("\n\n"), id);
    }
  },
  // Avisos de que o cliente abriu a proposta (última vez em que ela foi vista) e de que respondeu uma mensagem automática.
  (db) => {
    for (const [tabela, coluna] of [["propostas", "vista_em"], ["resgates", "respondeu_em"], ["base_clientes", "respondeu_em"]]) {
      if (!db.prepare(`PRAGMA table_info(${tabela})`).all().some((c) => c.name === coluna)) db.exec(`ALTER TABLE ${tabela} ADD COLUMN ${coluna} TEXT`);
    }
  },
  // Cotações pedidas pelo cliente na página do site: uma fila só, da equipe.
  `CREATE TABLE IF NOT EXISTS pedidos_site (
     id TEXT PRIMARY KEY, criado_em TEXT NOT NULL, cliente TEXT NOT NULL, fone TEXT NOT NULL, tipo TEXT NOT NULL, empresa TEXT NOT NULL DEFAULT '',
     uf TEXT NOT NULL DEFAULT '', municipio TEXT NOT NULL DEFAULT '', nascimentos TEXT NOT NULL, acomodacao TEXT NOT NULL DEFAULT '',
     profissao TEXT NOT NULL DEFAULT '', preferencia TEXT NOT NULL DEFAULT '', atendido_por TEXT NOT NULL DEFAULT '', atendido_em TEXT
   );
   CREATE INDEX IF NOT EXISTS idx_pedidos_site ON pedidos_site (criado_em);`,
  // Plano de pessoa física não cota só menores de 18 anos: precisa de alguém de 19 anos ou mais. Ficam de fora o PLAM,
  // o PLAMEDH KIDS (só para criança) e os da Hapvida. Vai pelo nome, para valer também nos planos cadastrados à mão.
  (db) => {
    if (!db.prepare("PRAGMA table_info(planos)").all().some((c) => c.name === "exige_adulto")) db.exec("ALTER TABLE planos ADD COLUMN exige_adulto INTEGER NOT NULL DEFAULT 0");
    db.exec(`UPDATE planos SET exige_adulto = 1 WHERE categoria = 'PF'
      AND NOT (upper(trim(nome)) = 'PLAM' OR upper(trim(nome)) LIKE 'PLAM %' OR upper(trim(nome)) LIKE 'PLAMEDH KIDS%' OR upper(trim(nome)) LIKE 'HAPVIDA%')`);
  },
  // Avaliações dos clientes: o link vai pelo WhatsApp de quem vendeu, no dia em que o plano ativa. Vale só para os
  // contratos que ativam a partir do dia desta mudança (guardado em avaliacoesDesde): quem comprou antes não recebe
  // mensagem de repente. envio: enviando, enviado, incerto ou falhou. situacao: nova (respondida, esperando o
  // administrador), publicada ou oculta.
  (db) => {
    db.exec(`CREATE TABLE IF NOT EXISTS avaliacoes (
       id TEXT PRIMARY KEY, token TEXT NOT NULL UNIQUE, contrato_id TEXT NOT NULL UNIQUE, usuario_id TEXT NOT NULL DEFAULT '',
       nome TEXT NOT NULL, fone TEXT NOT NULL, plano TEXT NOT NULL DEFAULT '', criado_em TEXT NOT NULL, envio TEXT NOT NULL DEFAULT 'enviando',
       nota INTEGER, texto TEXT NOT NULL DEFAULT '', cidade TEXT NOT NULL DEFAULT '', autoriza INTEGER NOT NULL DEFAULT 0, respondido_em TEXT,
       situacao TEXT NOT NULL DEFAULT 'nova', revisado_em TEXT
     );
     CREATE INDEX IF NOT EXISTS idx_avaliacoes_resposta ON avaliacoes (respondido_em);`);
    const d = new Date(), dois = (n) => String(n).padStart(2, "0");
    db.prepare("INSERT OR IGNORE INTO config (chave, valor) VALUES ('avaliacoesDesde', ?)").run(`${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`);
  },
  // Posts do Instagram: o link de cada post leva o código dele. O pedido feito por esse link é
  // do vendedor (dono), não da fila da equipe. A linha com bio = 1 é o link fixo do vendedor, para a bio do Instagram,
  // As colunas legenda, nome, tipo, tamanho, dados e arquivo são da época em que a arte era enviada: não se usam mais.
  (db) => {
    db.exec(`CREATE TABLE IF NOT EXISTS posts_instagram (
       id TEXT PRIMARY KEY, codigo TEXT NOT NULL UNIQUE, usuario_id TEXT NOT NULL, criado_em TEXT NOT NULL, bio INTEGER NOT NULL DEFAULT 0,
       titulo TEXT NOT NULL DEFAULT '', legenda TEXT NOT NULL DEFAULT '', nome TEXT NOT NULL DEFAULT '', tipo TEXT NOT NULL DEFAULT '',
       tamanho INTEGER NOT NULL DEFAULT 0, dados BLOB NOT NULL DEFAULT x'', arquivo TEXT NOT NULL DEFAULT '', visitas INTEGER NOT NULL DEFAULT 0
     );
     CREATE INDEX IF NOT EXISTS idx_posts_instagram_usuario ON posts_instagram (usuario_id, criado_em);`);
    const colunas = db.prepare("PRAGMA table_info(pedidos_site)").all().map((c) => c.name);
    if (!colunas.includes("post_id")) db.exec("ALTER TABLE pedidos_site ADD COLUMN post_id TEXT NOT NULL DEFAULT ''");
    if (!colunas.includes("dono")) db.exec("ALTER TABLE pedidos_site ADD COLUMN dono TEXT NOT NULL DEFAULT ''");
  },
  // Lugar da integração com o Instagram, que foi retirada: quem já passou por aqui mantém a contagem das versões.
  () => {},
  (db) => db.exec("DROP TABLE IF EXISTS instagram_contas; DROP TABLE IF EXISTS instagram_conexoes; DROP TABLE IF EXISTS instagram_publicacoes;"),
  // Link da bio com o nome do vendedor (/?p=diego-araujo). O código sorteado de antes continua valendo.
  (db) => {
    if (!db.prepare("PRAGMA table_info(posts_instagram)").all().some((c) => c.name === "apelido")) db.exec("ALTER TABLE posts_instagram ADD COLUMN apelido TEXT NOT NULL DEFAULT ''");
  },
  // Comissão vitalícia: o percentual mensal da regra e a data em que o contrato foi cancelado, que encerra os pagamentos.
  (db) => {
    if (!db.prepare("PRAGMA table_info(comissao_regras)").all().some((c) => c.name === "vitalicio")) db.exec("ALTER TABLE comissao_regras ADD COLUMN vitalicio REAL NOT NULL DEFAULT 0");
    if (!db.prepare("PRAGMA table_info(contratos)").all().some((c) => c.name === "comissao_fim")) db.exec("ALTER TABLE contratos ADD COLUMN comissao_fim TEXT");
  },
  // Para quem é o formulário que o link abre: PF, CNPJ ou vazio (pergunta ao cliente, como nos links de antes).
  (db) => {
    if (!db.prepare("PRAGMA table_info(posts_instagram)").all().some((c) => c.name === "formulario")) db.exec("ALTER TABLE posts_instagram ADD COLUMN formulario TEXT NOT NULL DEFAULT ''");
  },
  // CNPJ que o cliente informa, se quiser, no pedido de cotação de empresa.
  (db) => {
    if (!db.prepare("PRAGMA table_info(pedidos_site)").all().some((c) => c.name === "cnpj")) db.exec("ALTER TABLE pedidos_site ADD COLUMN cnpj TEXT NOT NULL DEFAULT ''");
  },
  // Links do Instagram: aparelhos que abriram o formulário de verdade e os que começaram a preencher. A coluna visitas,
  // de antes, contava toda abertura (repetições, robôs e a equipe): fica guardada, só para consulta.
  (db) => {
    const colunas = db.prepare("PRAGMA table_info(posts_instagram)").all().map((c) => c.name);
    if (!colunas.includes("abriram")) db.exec("ALTER TABLE posts_instagram ADD COLUMN abriram INTEGER NOT NULL DEFAULT 0");
    if (!colunas.includes("comecaram")) db.exec("ALTER TABLE posts_instagram ADD COLUMN comecaram INTEGER NOT NULL DEFAULT 0");
  },
  // Quem mandou um pedido abriu e preencheu o formulário: os leads de antes da contagem nova entram nela.
  (db) => db.exec(`UPDATE posts_instagram SET comecaram = MAX(comecaram, (SELECT COUNT(*) FROM pedidos_site p WHERE p.post_id = posts_instagram.id));
    UPDATE posts_instagram SET abriram = MAX(abriram, comecaram);`),
  // Leads: pedido repetido junta num só (repeticoes, com os dados de antes em anteriores), os que chegam fora do ritmo
  // normal ficam separados (suspeito), a autorização do cliente fica guardada, e o vendedor anota e marca o que perdeu.
  // Links: pausa, em qual pergunta as pessoas param (parte0 a parte4, na ordem do formulário completo) e o que já saiu pelo prazo (leads_antigos).
  (db) => {
    const incluir = (tabela, colunas) => {
      const tem = new Set(db.prepare(`PRAGMA table_info(${tabela})`).all().map((c) => c.name));
      const novas = colunas.filter(([c]) => !tem.has(c));
      for (const [c, tipo] of novas) db.exec(`ALTER TABLE ${tabela} ADD COLUMN ${c} ${tipo}`);
      return novas.length > 0;
    };
    const N = "INTEGER NOT NULL DEFAULT 0", T = "TEXT NOT NULL DEFAULT ''";
    const novos = incluir("pedidos_site", [["repeticoes", N], ["repetido_em", "TEXT"], ["anteriores", T], ["suspeito", N], ["autorizado_em", "TEXT"], ["autorizacao", T],
      ["nota", T], ["nota_em", "TEXT"], ["perdido_em", "TEXT"], ["motivo_perda", T], ["espera_avisada", "TEXT"]]);
    // Os leads de antes não geram o aviso de espera de uma vez só.
    if (novos) db.exec("UPDATE pedidos_site SET espera_avisada = criado_em");
    if (incluir("posts_instagram", [["pausado_em", "TEXT"], ["parte0", N], ["parte1", N], ["parte2", N], ["parte3", N], ["parte4", N], ["sem_parte", N], ["leads_antigos", N], ["vendas_antigas", N]])) {
      // Quem enviou respondeu tudo. De quem parou antes desta contagem existir não se sabe a pergunta: fica em sem_parte.
      const leads = "(SELECT COUNT(*) FROM pedidos_site p WHERE p.post_id = posts_instagram.id)";
      db.exec(`UPDATE posts_instagram SET parte0 = ${leads}, parte1 = ${leads}, parte2 = ${leads}, parte3 = ${leads}, parte4 = ${leads}, sem_parte = MAX(0, comecaram - ${leads})`);
    }
    db.exec(`CREATE INDEX IF NOT EXISTS idx_pedidos_site_dono ON pedidos_site (dono, criado_em);
      CREATE INDEX IF NOT EXISTS idx_pedidos_site_post ON pedidos_site (post_id);
      CREATE INDEX IF NOT EXISTS idx_pedidos_site_fone ON pedidos_site (dono, fone);`);
  },
  // Leads: de qual pedido são os dados à mostra (dados_em), pedido repetido que ninguém abriu ainda (rever) e desde quando o
  // lead espera, quando não é desde que chegou (espera_desde). Link excluído fica guardado: o que chega por ele ainda é do vendedor.
  (db) => {
    const incluir = (tabela, coluna, tipo) => {
      if (!db.prepare(`PRAGMA table_info(${tabela})`).all().some((c) => c.name === coluna)) db.exec(`ALTER TABLE ${tabela} ADD COLUMN ${coluna} ${tipo}`);
    };
    incluir("pedidos_site", "dados_em", "TEXT");
    incluir("pedidos_site", "rever", "INTEGER NOT NULL DEFAULT 0");
    incluir("pedidos_site", "espera_desde", "TEXT");
    incluir("posts_instagram", "excluido_em", "TEXT");
    // O aviso de espera passa a valer para Leads Site: os pedidos de antes não avisam todos de uma vez.
    db.exec("UPDATE pedidos_site SET espera_avisada = criado_em WHERE espera_avisada IS NULL AND suspeito = 0 AND (dono = '' OR dono NOT IN (SELECT id FROM usuarios WHERE ativo = 1))");
  },
  // Leads: de qual link veio o que já não está com o dono do link (veio_de), por quais vendedores passou (repassado_de), quando
  // teve o primeiro atendimento (respondido_em), a última vez que alguém mexeu (mexido_em) e se o administrador já soube que
  // está parado (parado_avisado). Links: a contagem de cada mês (posts_mes) e as vendas que outra pessoa fechou (vendas_fora).
  (db) => {
    const incluir = (tabela, coluna, tipo) => {
      if (!db.prepare(`PRAGMA table_info(${tabela})`).all().some((c) => c.name === coluna)) db.exec(`ALTER TABLE ${tabela} ADD COLUMN ${coluna} ${tipo}`);
    };
    const N = "INTEGER NOT NULL DEFAULT 0", T = "TEXT NOT NULL DEFAULT ''";
    for (const [coluna, tipo] of [["veio_de", T], ["repassado_de", T], ["respondido_em", "TEXT"], ["mexido_em", "TEXT"], ["parado_avisado", N]]) incluir("pedidos_site", coluna, tipo);
    incluir("posts_instagram", "vendas_fora", N);
    db.exec(`CREATE TABLE IF NOT EXISTS posts_mes (post_id TEXT NOT NULL, mes TEXT NOT NULL, abriram ${N}, comecaram ${N}, leads ${N}, vendas ${N}, PRIMARY KEY (post_id, mes)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS apelidos_usados (apelido TEXT PRIMARY KEY) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS idx_cotacoes_chave ON cotacoes (${CHAVE_DO_FONE});
      CREATE INDEX IF NOT EXISTS idx_pedidos_site_chave ON pedidos_site (${CHAVE_DO_FONE});
      CREATE INDEX IF NOT EXISTS idx_pedidos_site_veio_de ON pedidos_site (veio_de);`);
    db.prepare("INSERT OR IGNORE INTO config (chave, valor) VALUES ('linksPorMesDesde', ?)").run(JSON.stringify(new Date().toISOString()));
    // Link só de pessoa física não faz a primeira pergunta: quem começou já passou dela. Assim, trocar o link para PF e CNPJ
    // não faz parecer que essas pessoas pararam nela.
    db.exec(`UPDATE posts_instagram SET parte0 = MAX(parte0, comecaram - sem_parte) WHERE formulario = 'PF';
      UPDATE posts_instagram SET parte0 = MAX(parte0, parte1, parte2, parte3, parte4);`);
    // O pedido repetido passa a avisar depois de 30 minutos: os de antes não avisam todos de uma vez.
    db.prepare("UPDATE pedidos_site SET espera_avisada = ? WHERE rever = 1").run(new Date().toISOString());
  },
  // Links: as vendas que outra pessoa fechou, também por mês, porque o vendedor agora vê o resultado dele de cada mês.
  // zap_em, e zap_para na mudança seguinte, eram do aviso de lead no WhatsApp, que saiu do sistema.
  (db) => {
    const incluir = (tabela, coluna, tipo) => {
      if (!db.prepare(`PRAGMA table_info(${tabela})`).all().some((c) => c.name === coluna)) db.exec(`ALTER TABLE ${tabela} ADD COLUMN ${coluna} ${tipo}`);
    };
    incluir("pedidos_site", "zap_em", "TEXT");
    incluir("posts_mes", "vendas_fora", "INTEGER NOT NULL DEFAULT 0");
  },
  (db) => {
    if (!db.prepare("PRAGMA table_info(pedidos_site)").all().some((c) => c.name === "zap_para")) db.exec("ALTER TABLE pedidos_site ADD COLUMN zap_para TEXT");
  },
  // O aviso de lead no WhatsApp saiu do sistema: vão embora as marcas dos pedidos e as escolhas de cada login.
  (db) => {
    for (const c of ["zap_em", "zap_para"]) if (db.prepare("PRAGMA table_info(pedidos_site)").all().some((x) => x.name === c)) db.exec(`ALTER TABLE pedidos_site DROP COLUMN ${c}`);
    db.exec("DELETE FROM config WHERE chave IN ('avisoZap', 'avisoZapSite', 'avisoZapDesligou', 'avisoZapSemNumero')");
  },
  // Muse IA: uma chave por login. A que valia para o sistema todo passa para o administrador que a gerou (ou para o mais antigo).
  // Não conta como mudança sem volta: sem a chave antiga, a versão de antes só mostra o Muse desligado.
  (db) => {
    db.exec("CREATE TABLE IF NOT EXISTS integracao_chaves (usuario_id TEXT PRIMARY KEY, hash TEXT NOT NULL UNIQUE, final TEXT NOT NULL, criada_em TEXT NOT NULL, ultimo_acesso TEXT)");
    const ler = (chave) => JSON.parse(db.prepare("SELECT valor FROM config WHERE chave = ?").get(chave)?.valor ?? "null");
    const antiga = ler("integracao"), dono = antiga && db.prepare(`SELECT id FROM usuarios WHERE perfil = 'admin' AND ativo = 1
      ORDER BY id = (SELECT autor_id FROM registro_alteracoes WHERE item = 'Muse IA' AND detalhe = 'gerou uma chave de acesso' ORDER BY id DESC LIMIT 1) DESC, criado_em LIMIT 1`).get()?.id;
    if (dono) db.prepare("INSERT OR IGNORE INTO integracao_chaves (usuario_id, hash, final, criada_em, ultimo_acesso) VALUES (?, ?, ?, ?, ?)").run(dono, antiga.hash, antiga.final, antiga.criadaEm, ler("integracaoUso"));
    db.exec("DELETE FROM config WHERE chave IN ('integracao', 'integracaoUso')");
  },
];

// Unimed PME, tabela de venda 2027: o preço anterior (antes) e o novo, por número de vidas.
const DEPENDENTES_ANTIGOS_UNIMED_PME = "Dependentes: cônjuge ou companheiro(a) até 69 anos; filhos, enteados e netos até 30 anos.";
const DEPENDENTES_UNIMED_PME = "Dependentes: cônjuge e filhos até 30 anos incompletos. Agregados, só com 12 meses de plano anterior na SulAmérica, Bradesco, Amil ou demais Unimeds: netos até 17 anos, 11 meses e 29 dias; pai, mãe e irmãos até 64 anos, 11 meses e 29 dias.";
const UNIMED_PME_2027 = {
  "unimed-pleno-on-pme": { antes: [[182.41,217.92,249.92,286.92,329.7,379.15,436.32,578.8,769.23,1023.73],[230.88,276.55,317.71,365.29,420.29,483.89,557.41,740.64,985.52,1312.81]], ...{"faixasEnf":[195.78,206.76,235.84,269.28,307.73,366.7,455.15,565.7,731.55,983.07],"faixasApto":[250.64,264.92,302.72,346.19,396.18,472.84,587.83,731.54,947.15,1274.12],"tabelasPorVidas":[{"aPartirDe":11,"faixasEnf":[181.84,191.98,218.85,249.74,285.27,339.74,421.45,523.59,676.8,909.15],"faixasApto":[232.52,245.7,280.64,320.79,366.98,437.79,544.02,678.8,875.97,1178.03]},{"aPartirDe":30,"faixasEnf":[178.36,188.29,214.6,244.86,279.65,333,413.03,513.06,663.11,890.67],"faixasApto":[228,240.91,275.11,314.45,359.68,429.03,533.07,663.11,858.17,1154]},{"aPartirDe":80,"ate":99,"faixasEnf":[174.88,184.6,210.36,239.98,274.03,326.26,404.61,502.53,649.42,872.19],"faixasApto":[223.47,236.11,269.6,308.1,352.37,420.27,522.12,649.42,840.38,1129.98]}]} },
  "unimed-udiplan-on-pme": { antes: [[224.61,268.95,308.92,355.13,408.55,470.31,541.71,719.66,957.48,1275.33],[288.46,346.2,398.22,458.37,527.91,608.3,701.24,932.87,1242.44,1656.17]], ...{"faixasEnf":[232.38,245.55,280.45,320.58,366.73,437.5,543.64,676.33,875.36,1177.22],"faixasApto":[298.23,315.34,360.71,412.88,472.87,564.87,702.87,875.36,1134.1,1526.52],"tabelasPorVidas":[{"aPartirDe":11,"faixasEnf":[215.66,227.83,260.07,297.14,339.77,405.15,503.21,625.78,809.65,1088.51],"faixasApto":[276.49,292.3,334.21,382.4,437.83,522.82,650.3,809.65,1048.68,1411.19]},{"aPartirDe":30,"faixasEnf":[211.48,223.39,254.97,291.28,333.03,397.06,493.1,613.15,793.22,1066.34],"faixasApto":[271.05,286.54,327.59,374.78,429.07,512.31,637.15,793.22,1027.32,1382.36]},{"aPartirDe":80,"ate":99,"faixasEnf":[207.3,218.96,249.87,285.42,326.29,388.97,482.99,600.51,776.79,1044.16],"faixasApto":[265.62,280.78,320.96,367.16,420.31,501.79,624.01,776.79,1005.96,1353.53]}]} },
  "unimed-pontual-on-pme": { antes: [[267.56,320.9,368.98,424.56,488.82,563.12,649.01,863.06,1149.13,1531.47],[344.41,413.87,476.45,548.8,632.45,729.17,840.98,1119.62,1492.04,1989.76]], ...{"faixasEnf":[276.28,292.08,333.96,382.12,437.5,522.42,649.8,809.02,1047.86,1410.1],"faixasApto":[355.31,375.84,430.29,492.9,564.9,675.29,840.9,1047.9,1358.39,1829.32],"tabelasPorVidas":[{"aPartirDe":11,"faixasEnf":[256.21,270.81,309.5,353.99,405.15,483.6,601.27,748.36,969.01,1303.65],"faixasApto":[329.22,348.19,398.48,456.33,522.84,624.82,777.81,969.04,1255.88,1690.92]},{"aPartirDe":30,"faixasEnf":[251.2,265.5,303.38,346.96,397.06,473.9,589.14,733.2,949.3,1277.04],"faixasApto":[322.7,341.28,390.53,447.18,512.32,612.21,762.04,949.32,1230.25,1656.32]},{"aPartirDe":80,"ate":99,"faixasEnf":[246.18,260.18,297.27,339.93,388.97,464.19,577.01,718.04,929.58,1250.42],"faixasApto":[316.17,334.36,382.58,438.04,501.81,599.59,746.27,929.61,1204.62,1621.73]}]} },
  "unimed-uniplan-on-pme": { antes: [[288.27,345.96,397.95,458.06,527.55,607.88,700.76,932.22,1241.57,1655.02],[370.41,445.32,512.83,590.85,681.07,785.37,905.95,1206.46,1608.1,2144.88]], ...{"faixasEnf":[320.17,338.61,387.47,443.65,508.26,607.34,755.94,941.7,1220.34,1642.94],"faixasApto":[412.34,436.3,499.82,572.85,656.84,785.63,978.82,1220.3,1582.51,2131.87],"tabelasPorVidas":[{"aPartirDe":11,"faixasEnf":[296.76,313.79,358.93,410.83,470.52,562.05,699.33,870.93,1128.34,1518.75],"faixasApto":[381.91,404.04,462.72,530.19,607.78,726.75,905.22,1128.3,1462.92,1970.43]},{"aPartirDe":30,"faixasEnf":[290.91,307.59,351.79,402.63,461.08,550.72,685.18,853.24,1105.34,1487.7],"faixasApto":[374.3,395.98,453.44,519.53,595.52,712.03,886.82,1105.31,1433.03,1930.07]},{"aPartirDe":80,"ate":99,"faixasEnf":[285.06,301.39,344.66,394.42,451.65,539.4,671.02,835.55,1082.34,1456.65],"faixasApto":[366.69,387.91,444.17,508.86,583.25,697.31,868.43,1082.31,1403.13,1889.71]}]} },
};

// Entidades que faltavam num plano por adesão. Só entra no cadastro que está sem entidade e com a mesma administradora.
function preencherEntidades(db, administradora, ids, entidades, regras) {
  const gravar = db.prepare("UPDATE planos SET entidades = ?, descricao = CASE WHEN mostrar_observacao = 0 THEN TRIM(descricao || ' ' || ?) ELSE descricao END WHERE id = ? AND administradora = ? AND entidades = ''");
  for (const id of ids) gravar.run(entidades, regras, id, administradora);
}

// PLAM Saúde pessoa física por adesão (Unicor): entidades do titular e as regras de cada uma.
const ENTIDADES_PLAM = "ABEEPP – Estudantes a partir de 6 meses\nABIGRAF – Trabalhadores das indústrias e comércios gráficos\nASPROFI – Profissionais liberais e empresários\nCESP – Servidores públicos\nMais Comerciários – Comércio e serviços\nSINESCONTÁBIL/MG – Contadores e técnicos em contabilidade";
const REGRAS_PLAM = "O titular precisa ter vínculo com uma entidade. ABEEPP: estudante da educação infantil (a partir de 6 meses, com os pais como responsáveis) ao superior, curso técnico ou pré-vestibular; comprova com declaração da instituição dos últimos 60 dias, carteirinha válida ou último boleto. ABIGRAF: contracheque ou, para microempresário, cartão CNPJ MEI e certificado. ASPROFI: profissional liberal com diploma, certificado de conclusão ou carteira profissional válida; empresário com cartão CNPJ e contrato social, requerimento de empresário ou certificado MEI. CESP: contracheque atual ou cartão de associado. Mais Comerciários: contracheque atual ou contrato de trabalho. SINESCONTÁBIL/MG: carteira profissional com CRC ativo. Taxa de filiação de R$ 7,00 por mês por titular em todas. Dependentes: cônjuge ou companheiro(a), filhos e enteados; como agregados, só irmãos. Vigência nos dias 01, 10 ou 20, com vencimento do boleto nos dias 10, 10 e 20. Reajuste anual em abril.";

// Aurora (Quali) e Plamedh (Union), pessoa física por adesão: entidades do titular e as regras de cada uma.
const ENTIDADES_AURORA = "CAPLA – Profissionais liberais com curso superior\nASSEMES – Servidores públicos ativos\nCAEEPP – Estudantes a partir de 14 anos\nCAVA – Autônomos\nCAEBS – Funcionários e sócios de empresas do comércio e serviços\nCASDOM – Empregados domésticos, diaristas, cuidadores e babás";
const REGRAS_AURORA = "Comprovação por entidade. CAPLA: diploma do curso superior ou declaração de conclusão. ASSEMES: contracheque. CAEEPP: escola pública, declaração; escola particular, declaração ou um dos últimos 3 boletos pagos. CAVA: carteira profissional ou registro de vendedor ambulante, certidão de regularidade no cadastro municipal, alvará de licença ou autorização municipal e PIS/PASEP/NIT. CAEBS: contracheque ou contrato social. CASDOM: contribuição individual do INSS, contrato de trabalho ou contracheque. Taxa associativa de R$ 12,00 por mês em todas. Dependentes: cônjuge ou companheiro(a); filhos e enteados solteiros até 23 anos; filhos inválidos de qualquer idade; tutelados, curatelados e menores sob guarda até 20 anos. Titular estudante de até 17 anos pode incluir pai e mãe de até 64 anos.";
const ENTIDADES_PLAMEDH = "ANEC – Empregados do comércio\nANE BRASIL – Estudantes a partir de 5 anos\nINDED – Trabalhadores domésticos, cuidadores e babás\nINAPROF – Professores";
const REGRAS_PLAMEDH = "O titular precisa ter vínculo com uma entidade. ANEC: registrado em empresa do comércio (óticas, concessionárias, atacadistas, farmácias, supermercados, contabilidades, lojas de shopping e varejistas). ANE BRASIL: estudante do ensino fundamental, médio ou superior, a partir de 5 anos, com declaração de matrícula. INDED: empregados domésticos, cuidadores de idosos, babás e outros. INAPROF: professores de instituições públicas ou privadas. ANEC, INDED e INAPROF comprovam com um destes: carteira de trabalho, ficha de registro, contracheque ou contrato de trabalho. Taxa associativa de R$ 15,00 por mês. Vigência nos dias 10, 15, 20 ou 25, com vencimento nos dias 05, 10, 15 ou 20. Reajuste em janeiro de 2027.";

// Unimed pessoa física por adesão (Allcare): entidades do titular e as regras de cada uma.
const ENTIDADES_ALLCARE = "ANCEPLA – Profissionais liberais com registro ativo\nUNASFEM – Servidores públicos ativos (municipais, estaduais e federais)\nSAEMG – Administradores com CRA ativo";
const REGRAS_ALLCARE = "O titular precisa ter vínculo com uma entidade. ANCEPLA: administrador, advogado, agrônomo, arquiteto, assistente social, bibliotecário, biólogo, biomédico, contador, corretor de seguros e de imóveis, economista, educador físico, enfermeiro e técnico de enfermagem, engenheiro, estatístico, físico, farmacêutico, fisioterapeuta, terapeuta ocupacional, fonoaudiólogo, geógrafo, geólogo, médico, médico veterinário, nutricionista, odontólogo, psicólogo, químico, representante comercial, técnico em radiologia e técnico contabilista; comprova com a declaração atual de filiação, o diploma e o número do registro ativo no conselho, ou com a identidade profissional. UNASFEM: servidor público ativo; comprova com a filiação e o holerite de menos de 60 dias, a carteira funcional ativa ou a nomeação no Diário Oficial (recém-empossado: termo de posse de até 30 dias). SAEMG: administrador associado; comprova com a filiação, o diploma e o CRA ativo. Taxa associativa de R$ 4,00 na ANCEPLA e na UNASFEM; a tabela não informa a da SAEMG. Adesão de 01 a 15: vigência e vencimento no dia 01 do mês seguinte; de 16 a 31: no dia 15 do mês seguinte. Reajuste anual em setembro.";

// Troca os documentos dos planos CNPJ pela lista empresarial; com unimed, a Unimed PME recebe a lista dela.
function trocarDocumentosCnpj(db, { unimed }) {
  const todos = db.prepare("SELECT id FROM planos WHERE categoria = 'CNPJ'").all().map((p) => p.id);
  const outros = todos.filter((id) => !UNIMED_PME.includes(id)), daUnimed = unimed ? todos.filter((id) => UNIMED_PME.includes(id)) : [];
  const trocar = [...outros, ...daUnimed];
  if (!trocar.length) return;
  db.prepare(`DELETE FROM documentos_planos WHERE plano_id IN (${trocar.map(() => "?").join(",")})`).run(...trocar);
  // Some antes o que não sobrou em nenhum plano: a lista nova é criada na ordem certa.
  db.exec("DELETE FROM documentos WHERE id NOT IN (SELECT documento_id FROM documentos_planos)");
  const ligar = db.prepare("INSERT OR IGNORE INTO documentos_planos (documento_id, plano_id) VALUES (?, ?)");
  const documento = (nome) => db.prepare("SELECT id FROM documentos WHERE nome = ? AND tipo = 'CNPJ'").get(nome)?.id
    ?? Number(db.prepare("INSERT INTO documentos (nome, tipo) VALUES (?, 'CNPJ')").run(nome).lastInsertRowid);
  for (const [lista, planos] of [[DOCUMENTOS_CNPJ, outros], [DOCUMENTOS_UNIMED_PME, daUnimed]]) {
    if (!planos.length) continue;
    for (const nome of lista) { const id = documento(nome); for (const plano of planos) ligar.run(id, plano); }
  }
  db.exec("DELETE FROM documentos WHERE id NOT IN (SELECT documento_id FROM documentos_planos)");
}

const VERSAO_TEXTOS_COPARTICIPACAO = 11;
const VERSAO_AREA_COMERCIALIZACAO = 12;
const VERSAO_REDE_POR_CIDADE = 13;
const VERSAO_CARENCIAS_AMIL_PME = 27;
const VERSAO_BENEFICIOS_AMIL_PME = 28;
const VERSAO_HAPVIDA_PME = 35;
const VERSAO_CARENCIAS_UNIMED_PME = 36;
const VERSAO_REDE_UNIMED_PME = 37;
const VERSAO_REDE_AMIL_INTERIOR = 63;
const VERSAO_ADMINISTRADORAS = 65;
const VERSAO_ENTIDADES_AMIL = 66;
const VERSAO_ENTIDADES_SULAMERICA = 68;
const SULAMERICA_TABELA_002 = ["sulamerica-direto-nacional", "sulamerica-especial-100-rc", "sulamerica-especial-100-r1", "sulamerica-executivo-pleno"];
// Amil pessoa física por adesão (Supermed): entidades do titular.
const AMIL_ADESAO = ["amil-prata-mg1-total", "amil-prata-mg1-parcial", "amil-ouro-total", "amil-ouro-parcial", "amil-platinum-r1-total", "amil-platinum-r1-parcial", "amil-platinum-r2-total", "amil-platinum-r2-parcial"];
const ENTIDADES_AMIL_ADESAO = "ASPROLI – Profissionais liberais\nAAFP – Servidores públicos";
const VERSAO_CARTA_DE_PERMANENCIA = 44;
// Relação de documentos do plano empresarial/PJ: da empresa, depois do titular e dos dependentes.
const DOCUMENTOS_CNPJ = [
  "CARTÃO CNPJ",
  "CONTRATO SOCIAL DA EMPRESA OU CCMEI",
  "DOCUMENTAÇÃO DOS RESPONSÁVEIS DA EMPRESA (CPF E RG OU CNH)",
  "COMPROVANTE DE ENDEREÇO DOS RESPONSÁVEIS",
  "E-MAIL E TELEFONES DE CONTATO DA EMPRESA",
  "CPF E RG OU CNH DO TITULAR E DEPENDENTES",
  "E-MAIL E TELEFONES DE CONTATO DO TITULAR E DEPENDENTES",
];
const UNIMED_PME = ["unimed-pleno-on-pme", "unimed-udiplan-on-pme", "unimed-pontual-on-pme", "unimed-uniplan-on-pme"];
// Documentação comprobatória da Unimed PME, na ordem da lista: empresa, titulares e dependentes.
const DOCUMENTOS_UNIMED_PME = [
  "Cartão CNPJ",
  "Contrato Social registrado no órgão competente ou requerimento de empresário, registrado na junta comercial",
  "Última alteração contratual (se houver)",
  "Cópia do RG/CNH do responsável pela assinatura do contrato",
  "Inscrição Municipal ou Alvará de Funcionamento",
  "DCTFweb com demonstrativo CLT e recibo de transmissão",
  "Relatório S2200 e E-social completo",
  "RG/CNH dos titulares",
  "Comprovante de endereço atualizado (sócio ou administrador)",
  "Cartão Nacional do SUS dos titulares",
  "RG/CNH dos dependentes (cônjuge e filhos/enteados)",
  "Cartão Nacional do SUS dos dependentes",
  "Certidão de Casamento ou União Estável",
  "Certidão de Escolaridade (filhos/enteados de 19 a 23 anos e 11 meses)",
];
// Rede que a Unimed PME tinha antes da tabela de rede: outra rede foi editada à mão.
const REDE_ANTIGA_UNIMED_PME = { "unimed-pleno-on-pme": "Hospital Santa Clara\nHospital Santa Marta\nHospital UMC\nHospital Orthomed", "unimed-udiplan-on-pme": "Hospital Santa Genoveva\nHospital Santa Marta\nHospital Santa Clara\nHospital UMC\nOrthomed Center", "unimed-pontual-on-pme": "", "unimed-uniplan-on-pme": "" };
// Tabela de carências que a Unimed PME tinha só com a coluna PRC 10: outra tabela foi editada à mão.
const CARENCIA_ANTIGA_UNIMED_PME = ["Procedimentos | PRC 10 – contratual", "Pronto Socorro | 24 horas", "Consulta Eletiva | 24 horas", "Exames de Rotina | 24 horas", "Exames Básicos | 60 dias", "Exames Intermediário | 90 dias", "Exames Avançados | 180 dias", "Exames Especializado | 180 dias", "Internações | 180 dias", "Parto | 300 dias", "Terapias | 180 dias", "CPT | 720 dias"].join("\n");
// Primeira faixa das tabelas que a Hapvida PME já teve: plano com outro valor foi editado à mão.
const HAPVIDA_PME_ANTIGA = { "hapvida-nosso-plano-pme-total": [170.72, 114.32], "hapvida-nosso-plano-pme-parcial": [252.94, 168.22], "hapvida-nosso-plano-pme-uberaba-total": [174.44, 120.59], "hapvida-nosso-plano-pme-uberaba-parcial": [255.75, 158.93] };
// Prazos da lei que os planos Amil PME tiveram até a tabela da Amil chegar.
const CARENCIA_PROVISORIA_AMIL_PME = "Cobertura | Prazo máximo (Lei 9.656/98)";

// Planos lançados depois que o banco já existia: entram uma única vez, ao atualizar.
// Unimed BH por adesão da Qualicorp: 16 guias de entidade, cada um com as suas tabelas (Unimax, Unipart Flex,
// Unifácil Flex, Unipart Flex Regional e Pleno Copart).
const UNIMED_BH_ADESAO = ["unimed-bh-unimax-abracem", "unimed-bh-unifacil-flex-abracem", "unimed-bh-unipart-flex-abracem", "unimed-bh-unifacil-flex-abracem-002", "unimed-bh-unipart-flex-regional-abracem-002", "unimed-bh-unimax-afae", "unimed-bh-unipart-flex-afae", "unimed-bh-unipart-flex-2-afae", "unimed-bh-pleno-copart-afae", "unimed-bh-unifacil-flex-anaprolie", "unimed-bh-unipart-flex-regional-anaprolie", "unimed-bh-unimax-anfip-mg", "unimed-bh-unifacil-flex-anfip-mg", "unimed-bh-unipart-flex-anfip-mg", "unimed-bh-unifacil-flex-ascaf-mg", "unimed-bh-unimax-ascaf-mg", "unimed-bh-unipart-flex-ascaf-mg", "unimed-bh-unimax-cra-mg", "unimed-bh-unifacil-flex-cra-mg", "unimed-bh-unipart-flex-cra-mg", "unimed-bh-pleno-copart-cra-mg", "unimed-bh-unimax-crefito-4", "unimed-bh-unifacil-flex-crefito-4", "unimed-bh-unipart-flex-crefito-4", "unimed-bh-unimax-crefono-6", "unimed-bh-unifacil-flex-crefono-6", "unimed-bh-unipart-flex-crefono-6", "unimed-bh-unimax-crmv-mg", "unimed-bh-unipart-flex-crmv-mg", "unimed-bh-unimax-crn-9-mg", "unimed-bh-unipart-flex-crn-9-mg", "unimed-bh-unimax-crp-mg", "unimed-bh-unipart-flex-crp-mg", "unimed-bh-unimax-saae-mg", "unimed-bh-unipart-flex-saae-mg", "unimed-bh-unimax-senge-mg", "unimed-bh-unifacil-flex-senge-mg", "unimed-bh-unipart-flex-senge-mg", "unimed-bh-unifacil-flex-sindireceita", "unimed-bh-unipart-flex-sindireceita", "unimed-bh-unimax-sinpro-mg", "unimed-bh-unifacil-flex-sinpro-mg", "unimed-bh-unipart-flex-sinpro-mg"];
const SULAMERICA_PME = ["direto-nacional", "especial-rc", "especial-100-r1", "executivo-r1", "executivo-r2", "executivo-r3", "prestige"]
  .flatMap((p) => ["pme", "flex", "mei"].flatMap((m) => ["", "-30"].flatMap((c) => [12, 24].map((f) => `sulamerica-pme-${p}-${m}${c}-${f}m`))));
const PLANOS_NOVOS = [{ id: "plamedh-basic-pme", versao: 6 }, { id: "plam-total-cnpj", versao: 7 }, ...["sulamerica-direto-nacional", "sulamerica-especial-100-rc", "sulamerica-especial-100-r1", "sulamerica-executivo-pleno"].map((id) => ({ id, versao: 10 })), { id: "aurora-saude-pf", versao: 14 }, ...["hapvida-nosso-plano-total", "hapvida-nosso-plano-parcial"].map((id) => ({ id, versao: 22 })), ...["unimed-pleno-on-pme", "unimed-udiplan-on-pme", "unimed-pontual-on-pme", "unimed-uniplan-on-pme"].map((id) => ({ id, versao: 25 })), ...["amil-pme-prata-30", "amil-pme-prata-30-mei", "amil-pme-prata-40", "amil-pme-prata-40-mei", "amil-pme-prata-parcial", "amil-pme-prata-parcial-mei", "amil-pme-ouro-30", "amil-pme-ouro-30-mei", "amil-pme-ouro-40", "amil-pme-ouro-40-mei", "amil-pme-ouro-parcial", "amil-pme-ouro-parcial-mei", "amil-pme-platinum-r1-30", "amil-pme-platinum-r1-30-mei", "amil-pme-platinum-r1-40", "amil-pme-platinum-r1-40-mei", "amil-pme-platinum-r1-parcial", "amil-pme-platinum-r1-parcial-mei", "amil-pme-platinum-r2-30", "amil-pme-platinum-r2-30-mei", "amil-pme-platinum-r2-40", "amil-pme-platinum-r2-40-mei", "amil-pme-platinum-r2-parcial", "amil-pme-platinum-r2-parcial-mei"].map((id) => ({ id, versao: 26 })), ...["hapvida-nosso-plano-pme-total", "hapvida-nosso-plano-pme-parcial"].map((id) => ({ id, versao: 31 })), ...["hapvida-nosso-plano-pme-uberaba-total", "hapvida-nosso-plano-pme-uberaba-parcial"].map((id) => ({ id, versao: 32 })), ...["hapvida-nosso-plano-uberaba-total", "hapvida-nosso-plano-uberaba-parcial"].map((id) => ({ id, versao: 34 })),
  // Amil PME com a tabela do Interior MG 1: entra ao lado dos planos Amil atuais, com os documentos do plano de mesma linha.
  ...["prata-30", "prata-30-mei", "ouro-30", "ouro-30-mei", "platinum-r1-30", "platinum-r1-30-mei", "platinum-r2-30", "platinum-r2-30-mei"]
    .map((s) => ({ id: `amil-pme-interior-mg1-${s}`, versao: 61, documentosDe: `amil-pme-${s}` })),
  // Unimed BH por adesão (Qualicorp): uma tabela por produto e entidade, com os documentos da SulAmérica por adesão.
  ...UNIMED_BH_ADESAO.map((id) => ({ id, versao: 67, documentosDe: "sulamerica-direto-nacional" })),
  // SulAmérica por adesão: Clássico 100 e a tabela 001 da ANAPROLIE.
  ...["sulamerica-classico-100", "sulamerica-direto-nacional-anaprolie-001", "sulamerica-especial-100-rc-anaprolie-001", "sulamerica-especial-100-r1-anaprolie-001", "sulamerica-executivo-pleno-anaprolie-001", "sulamerica-classico-100-anaprolie-001"].map((id) => ({ id, versao: 68, documentosDe: "sulamerica-direto-nacional" })),
  // Hapvida individual (PF) de Uberlândia e Uberaba.
  ...["hapvida-pf-uberlandia-total", "hapvida-pf-uberlandia-parcial", "hapvida-pf-uberaba-total", "hapvida-pf-uberaba-parcial"].map((id) => ({ id, versao: 69, documentosDe: "hapvida-nosso-plano-total" })),
  // SulAmérica PME (tabela MG-TM): 7 produtos em PME, Flex e MEI, com e sem coparticipação, 12 e 24 meses.
  ...SULAMERICA_PME.map((id) => ({ id, versao: 72, documentosDe: "amil-pme-prata-30" })),
  // Amil PME Interior MG 1 com coparticipação 40% e parcial: os documentos do plano Interior 30% do mesmo produto.
  ...["prata", "ouro", "platinum-r1", "platinum-r2"].flatMap((prod) => ["40", "parcial"].flatMap((c) => ["", "-mei"].map((s) =>
    ({ id: `amil-pme-interior-mg1-${prod}-${c}${s}`, versao: 84, documentosDe: `amil-pme-interior-mg1-${prod}-30${s}` })))),
  // EVO Saúde Uberaba por adesão (Unicor, tabela de outubro de 2026): os documentos do Nosso Plano Uberaba, também da Unicor.
  { id: "evo-saude-uberaba", versao: 85, documentosDe: "hapvida-nosso-plano-uberaba-total" },
  // Nosso Plano de Uberlândia pela Affix: os preços são os da Unicor, no mesmo cartão. Um cadastro por taxa associativa
  // (FNEL, ASCOSERVI e ANSP R$ 10,00; UNIPRO R$ 5,00; FADESP R$ 7,00).
  ...["total", "parcial"].flatMap((c) => ["", "-unipro", "-fadesp"].map((s) => ({ id: `hapvida-nosso-plano-affix-${c}${s}`, versao: 90, documentosDe: `hapvida-nosso-plano-${c}` })))];

export const VERSAO_DO_BANCO = MIGRACOES.length;

function migrar(db) {
  const versao = db.prepare("PRAGMA user_version").get().user_version;
  if (versao > MIGRACOES.length) {
    // Voltaram a versão do cotador: o banco mais novo serve se, de lá para cá, só ganhou coisas novas.
    const desde = JSON.parse(db.prepare("SELECT valor FROM config WHERE chave = 'bancoServeDesde'").get()?.valor ?? "null");
    if (Number.isInteger(desde) && desde <= MIGRACOES.length) return;
    throw new Error("Este banco foi criado por uma versão mais nova do cotador.");
  }
  for (let v = versao; v < MIGRACOES.length; v++) {
    db.exec("BEGIN");
    try {
      if (typeof MIGRACOES[v] === "function") MIGRACOES[v](db);
      else db.exec(MIGRACOES[v]);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  db.prepare("INSERT INTO config (chave, valor) VALUES ('bancoServeDesde', ?) ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor WHERE valor <> excluded.valor").run(String(ULTIMA_MUDANCA_SEM_VOLTA));
}

const COLUNAS_PLANO = {
  nome: "nome", subtitulo: "subtitulo", categoria: "categoria", ordem: "ordem",
  enfermaria: "enfermaria", apartamento: "apartamento", taxa: "taxa", cidade: "cidade", rede: "rede", extras: "extras",
  descricao: "descricao", copartTexto: "copart_texto", copartTabela: "copart_tabela", copartNota: "copart_nota",
  carenciaTabela: "carencia_tabela", carenciaNota: "carencia_nota", imgCopart: "img_copart", imgCarencia: "img_carencia",
  corPrimaria: "cor_primaria", corEscura: "cor_escura", faixasModelo: "faixas_modelo", areaComercializacao: "area_comercializacao",
  vidasMinimas: "vidas_minimas", administradora: "administradora", entidades: "entidades", fidelidadeMeses: "fidelidade_meses", iof: "iof",
};
const COLUNAS_BOOL = { ativo: "ativo", odonto: "odonto", fidelidade: "fidelidade", mostrarExtras: "mostrar_extras", mostrarObservacao: "mostrar_observacao", exigeAdulto: "exige_adulto" };
const COLUNAS_JSON = { faixasEnf: "faixas_enf", faixasApto: "faixas_apto", faixasEnfFamilia: "faixas_enf_familia", faixasAptoFamilia: "faixas_apto_familia", tabelasPorVidas: "tabelas_por_vidas" };

function planoParaLinha(p) {
  const l = {};
  for (const [k, c] of Object.entries(COLUNAS_PLANO)) {
    l[c] = p[k] ?? (["enfermaria", "apartamento", "taxa", "vidasMinimas", "fidelidadeMeses", "iof"].includes(k) ? null : k === "ordem" ? 0 : "");
  }
  for (const [k, c] of Object.entries(COLUNAS_BOOL)) l[c] = (k === "ativo" ? p[k] !== false : !!p[k]) ? 1 : 0;
  for (const [k, c] of Object.entries(COLUNAS_JSON)) l[c] = Array.isArray(p[k]) ? JSON.stringify(p[k]) : null;
  return l;
}

function linhaParaPlano(l) {
  const p = { id: l.id, atualizadoEm: l.atualizado_em };
  for (const [k, c] of Object.entries(COLUNAS_PLANO)) p[k] = l[c];
  for (const [k, c] of Object.entries(COLUNAS_BOOL)) p[k] = !!l[c];
  for (const [k, c] of Object.entries(COLUNAS_JSON)) p[k] = l[c] ? JSON.parse(l[c]) : null;
  return p;
}

function linhaParaCotacao(l) {
  return {
    id: l.id, fone: l.fone, cliente: l.cliente, criadoEm: l.criado_em, usuarioId: l.usuario_id, tipo: l.tipo, uf: l.uf, municipio: l.municipio, idades: l.idades,
    vidas: JSON.parse(l.vidas), planos: JSON.parse(l.planos), status: l.status, statusEm: l.status_em ?? null,
    // Na lista do Histórico (resumo), a mensagem e os valores digitados ficam de fora.
    ...(l.mensagem === undefined ? {} : { over: JSON.parse(l.overrides), mensagem: l.mensagem }),
    emContratos: !!l.em_contratos, contratoDaVenda: !!l.da_venda,
  };
}

// O cliente (dono e telefone) já está em Contratos Vendidos: um contrato com o mesmo telefone, ou o contrato que
// uma cotação dele gerou, mesmo que o telefone tenha sido trocado depois no contrato.
const semAcento = (t) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

const diaEmTexto = (iso) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

// CHAVE_DO_FONE com o apelido da tabela na consulta: chaveDe("p") usa p.fone.
const chaveDe = (tabela) => CHAVE_DO_FONE.replaceAll("fone", `${tabela}.fone`);
const EM_CONTRATOS = `EXISTS (SELECT 1 FROM contratos k WHERE k.usuario_id = c.usuario_id AND (k.fone = c.fone
  OR k.id IN (SELECT o.contrato_id FROM cotacoes o WHERE o.usuario_id = c.usuario_id AND o.fone = c.fone AND o.contrato_id IS NOT NULL)))`;
// O contrato que esta cotação gerou pelo Histórico ainda está em Contratos Vendidos.
const DA_VENDA = "EXISTS (SELECT 1 FROM contratos k WHERE k.id = c.contrato_id)";

function linhaParaAssinatura(l) {
  return { usuarioId: l.usuario_id, valor: l.valor, dia: l.dia, inicio: l.inicio, ativa: !!l.ativa, observacao: l.observacao, bloqueado: !!l.bloqueado };
}

function linhaParaMensalidade(l) {
  return { id: l.id, usuarioId: l.usuario_id, competencia: l.competencia, vencimento: l.vencimento, valor: l.valor, pagoEm: l.pago_em ?? null, forma: l.forma, observacao: l.observacao, dispensada: !!l.dispensada };
}

// Código do link da proposta: 8 letras e números sorteados, que ninguém adivinha (62^8, mais de 200 trilhões de
// combinações), e o nome curto do plano, para o cliente reconhecer: a primeira palavra (a operadora) e, quando a
// operadora tem planos diferentes cadastrados, também a segunda. Ex.: "7K3mQ2xa-Evo", "7K3mQ2xa-Amil.Prata".
// Os links de antes (só o
// código longo, ou o nome antes do código) continuam valendo.
const LETRAS_DO_CODIGO = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const palavrasDoNome = (nome) => String(nome ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").match(/[A-Za-z0-9]+/g) ?? [];
const comMaiuscula = (p) => (p[0].toUpperCase() + p.slice(1).toLowerCase()).slice(0, 20);
export function nomeNoLink(nome, planosCadastrados = []) {
  const [primeira, segunda] = palavrasDoNome(nome);
  if (!primeira) return "Proposta";
  // A segunda palavra entra quando outro plano da mesma operadora tem uma segunda palavra diferente
  // (AMIL PRATA e AMIL OURO viram Amil.Prata e Amil.Ouro; EVO SAÚDE, sozinha, fica Evo).
  const mesma = (p) => p.toLowerCase();
  const segundas = new Set(planosCadastrados.map(palavrasDoNome).filter(([a]) => a && mesma(a) === mesma(primeira)).map(([, b]) => mesma(b ?? "")));
  segundas.add(mesma(segunda ?? ""));
  return segunda && segundas.size > 1 ? `${comMaiuscula(primeira)}.${comMaiuscula(segunda)}` : comMaiuscula(primeira);
}
function codigoCurto(tamanho = 8) {
  let codigo = "";
  while (codigo.length < tamanho) {
    // 248 é o maior múltiplo de 62 abaixo de 256: assim todas as letras têm a mesma chance.
    for (const b of randomBytes(tamanho * 2)) if (b < 248 && codigo.length < tamanho) codigo += LETRAS_DO_CODIGO[b % 62];
  }
  return codigo;
}

// O link da proposta vale 30 dias. Depois disso, a proposta que o cliente não aceitou é excluída: ninguém aceita
// uma cotação velha, com preços que podem ter mudado. As aceitas ficam (estão em Aceites e nos contratos).
export const VALIDADE_DA_PROPOSTA_DIAS = 30;
const HORAS_DA_VISITA = 12;
// Conversa que começa muito depois da mensagem automática já não é resposta a ela.
const DIAS_DA_RESPOSTA = 15;
const limiteDaValidade = (agora = new Date()) => new Date(agora.getTime() - VALIDADE_DA_PROPOSTA_DIAS * 86_400_000).toISOString();

function linhaParaUsuario(l) {
  return { id: l.id, login: l.login, email: l.email, perfil: l.perfil, permissoes: permissoesDoUsuario(l.perfil, l.permissoes), nome: l.nome, fone: l.fone, empresa: l.empresa, foto: l.foto, ativo: !!l.ativo, criadoEm: l.criado_em, vistoEm: l.visto_em ?? null };
}

// Identifica o conteúdo exato da proposta: qualquer mudança nela dá outro resumo.
const resumoDaProposta = (dados) => createHash("sha256").update(dados).digest("hex");

function linhaParaProposta(l) {
  return {
    token: l.token, dados: JSON.parse(l.dados), fone: l.fone, criadoEm: l.criado_em,
    aceitoEm: l.aceito_em, acomodacao: l.acomodacao, valor: l.valor, docsEnviadosEm: l.docs_enviados_em,
    docsFone: l.docs_fone, docsChave: l.docs_chave, docsConcluidoEm: l.docs_concluido_em,
    docsNome: l.docs_nome ?? "", docsEmail: l.docs_email ?? "", propostaEnviadaEm: l.proposta_enviada_em ?? null, contratoId: l.contrato_id ?? null,
    prova: l.aceite_resumo ? { fone: l.aceite_fone, ip: l.aceite_ip, agente: l.aceite_agente, resumo: l.aceite_resumo, intacta: l.aceite_resumo === resumoDaProposta(l.dados) } : null,
  };
}

function linhaParaResgate(l) {
  return {
    id: l.id, usuarioId: l.usuario_id, fone: l.fone, cliente: l.cliente, plano: l.plano, cotacaoEm: l.cotacao_em, status: l.status,
    criadoEm: l.criado_em, enviadoEm: l.enviado_em, tentativas: l.tentativas, erro: l.erro, mensagem: l.mensagem,
  };
}

function linhaParaBaseCliente(l) {
  return {
    id: l.id, usuarioId: l.usuario_id, fone: l.fone, cliente: l.nome, status: l.status, criadoEm: l.criado_em,
    enviadoEm: l.enviado_em, tentativas: l.tentativas, erro: l.erro, mensagem: l.mensagem, cotouEm: l.cotou_em, resgateEm: l.resgate_em,
  };
}

function linhaParaRegra(l) {
  let parcelas = [];
  try { parcelas = JSON.parse(l.parcelas); } catch { /* lista inválida fica vazia */ }
  return { id: l.id, corretoraId: l.corretora_id, nome: l.nome, segmento: l.segmento, angariacao: l.angariacao, parcelas: Array.isArray(parcelas) ? parcelas : [], vitalicio: l.vitalicio ?? 0, observacao: l.observacao ?? "" };
}

function conhecimentoDaLinha(l) {
  return {
    id: l.id, perguntas: l.perguntas, resposta: l.resposta, situacao: l.situacao, origem: l.origem, criadoPor: l.criado_por,
    criadoEm: l.criado_em, atualizadoEm: l.atualizado_em, aprovadoPor: l.aprovado_por, aprovadoEm: l.aprovado_em, usos: l.usos,
  };
}

function linhaParaContrato(l) {
  return {
    id: l.id, usuarioId: l.usuario_id, nome: l.nome, fone: l.fone, email: l.email ?? "", plano: l.plano, valor: l.valor,
    regraId: l.regra_id ?? null, ajustes: l.comissao_ajustes ? JSON.parse(l.comissao_ajustes) : {}, comissaoFim: l.comissao_fim ?? null,
    ativacao: l.ativacao, contatoEm: l.contato_em, criadoEm: l.criado_em,
  };
}

const slug = (s) =>
  String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "plano";

// Pedido do site já vendido: alguma cotação do mesmo telefone, feita depois do pedido, está como Vendida (p = pedidos_site).
// No lead de um vendedor só valem as cotações dele: a venda de outro login não aparece (LGPD).
// O lead perdido cujo cliente voltou não vira venda junto: ela é do pedido novo dele.
const PEDIDO_VENDIDO = `EXISTS (SELECT 1 FROM cotacoes v WHERE ${chaveDe("v")} = ${chaveDe("p")} AND v.status = 'Vendida' AND v.criado_em >= p.criado_em AND (p.dono = '' OR v.usuario_id = p.dono)
  AND (p.perdido_em IS NULL OR NOT EXISTS (SELECT 1 FROM pedidos_site n WHERE n.dono = p.dono AND ${chaveDe("n")} = ${chaveDe("p")} AND n.tipo = p.tipo AND n.criado_em > p.criado_em AND n.criado_em <= v.criado_em)))`;
// Quem atende já salvou uma cotação para este WhatsApp depois do pedido: o vendedor (dono) ou, em Leads Site, quem ficou com ele.
const PEDIDO_COTADO = `EXISTS (SELECT 1 FROM cotacoes v WHERE ${chaveDe("v")} = ${chaveDe("p")} AND v.usuario_id = COALESCE(NULLIF(p.dono, ''), NULLIF(p.atendido_por, '')) AND v.criado_em >= p.criado_em)`;
// Lead que ninguém atendeu ainda: nem abriu, nem marcou como perdido, nem cotou direto pela Nova Cotação.
const LEAD_SEM_ATENDIMENTO = `(p.atendido_em IS NULL AND p.perdido_em IS NULL AND NOT ${PEDIDO_COTADO})`;
// O vendedor (dono) consegue atender os leads dele: login ativo e com o menu Leads Instagram para editar (só ver não atende).
// É a regra de permissoesDoUsuario escrita em SQL: administrador pode tudo, e quem não tem o acesso salvo fica com o padrão (editar).
const VENDEDOR_ATENDE = `EXISTS (SELECT 1 FROM usuarios d WHERE d.id = p.dono AND d.ativo = 1
  AND (d.perfil = 'admin' OR (CASE WHEN json_valid(d.permissoes) THEN COALESCE(json_extract(d.permissoes, '$.posts'), '') ELSE '' END) NOT IN ('nenhum', 'ver')))`;
// Pedido da fila de Leads Site: sem dono, ou que um vendedor que não atende mais (desativado, sem o menu ou só com visualização)
// deixou sem atendimento: o lead não se perde. O que ele já atendeu continua dele, até o administrador repassar a outro.
const PEDIDO_NA_FILA = `(p.dono = '' OR (NOT ${VENDEDOR_ATENDE} AND ${LEAD_SEM_ATENDIMENTO}))`;
// Dentro da fila, o que veio de um link do Instagram é só do administrador; o que veio da página do site é da equipe.
const PEDIDO_DO_ADMIN = `(p.post_id <> '' AND ${PEDIDO_NA_FILA})`;
const PEDIDO_DA_EQUIPE = "(p.dono = '' AND p.post_id = '')";
const aFila = (admin) => (admin ? PEDIDO_NA_FILA : PEDIDO_DA_EQUIPE);
// Leads que a chave do Muse de um login lê: os mesmos que ele vê em Leads Site (a fila da equipe) e em Leads Instagram (os dele).
// Com equipe, a chave é de um administrador e lê todos.
const LEADS_DO_LEITOR = ({ equipe, id, site, instagram }) => {
  if (equipe) return ["1 = 1", []];
  const partes = [site ? PEDIDO_DA_EQUIPE : "", instagram ? `(p.dono = ? AND NOT ${PEDIDO_NA_FILA})` : ""].filter(Boolean);
  return [partes.length ? `(${partes.join(" OR ")})` : "1 = 0", instagram ? [id] : []];
};
// Quem atende o pedido: o vendedor (o id dele) ou uma das duas filas.
export const FILA_DO_ADMIN = "admin", FILA_DA_EQUIPE = "equipe";
const QUEM_ATENDE = `(CASE WHEN ${PEDIDO_DA_EQUIPE} THEN '${FILA_DA_EQUIPE}' WHEN ${PEDIDO_NA_FILA} THEN '${FILA_DO_ADMIN}' ELSE p.dono END)`;
// Lead que ainda pode virar venda.
const LEAD_EM_ABERTO = `(p.suspeito = 0 AND p.perdido_em IS NULL AND NOT ${PEDIDO_VENDIDO})`;
// O que o número do menu conta: ninguém atendeu, ou o cliente pediu de novo e ninguém abriu.
const LEAD_PEDE_ATENCAO = `(${LEAD_EM_ABERTO} AND (p.rever = 1 OR ${LEAD_SEM_ATENDIMENTO}))`;
// Mês do pedido no horário de Brasília ("2026-12").
const mesDoPedido = (em) => new Date(Date.parse(em) - 3 * 60 * 60_000).toISOString().slice(0, 7);
const MES_DO_PEDIDO = "strftime('%Y-%m', p.criado_em, '-3 hours')";
// Segundos de atendimento (HORARIO_DOS_LEADS, em Brasília) desde 1970 até a data. A espera de um lead é a diferença entre duas
// datas: o que chega às 23h30 e é atendido às 8h05 esperou 5 minutos.
const DIA_DE_LEADS = (HORARIO_DOS_LEADS.fim - HORARIO_DOS_LEADS.inicio) * 3600;
const segundosDeAtendimento = (em) => `((unixepoch(${em}) - 10800) / 86400 * ${DIA_DE_LEADS} + MIN(${DIA_DE_LEADS}, MAX(0, (unixepoch(${em}) - 10800) % 86400 - ${HORARIO_DOS_LEADS.inicio * 3600})))`;
const ESPERA_DO_LEAD = `MAX(0, ${segundosDeAtendimento("p.respondido_em")} - ${segundosDeAtendimento("COALESCE(p.espera_desde, p.criado_em)")})`;
// Os leads que um link (po) trouxe: os que estão com o dono dele e os que passaram para outra pessoa atender.
// O + faz a busca ir pelo link, e não por todos os leads do vendedor a cada link dele.
const DO_DONO_DO_LINK = "(p.post_id = po.id AND +p.dono = po.usuario_id AND p.suspeito = 0)";
const DO_LINK = "((p.post_id = po.id AND +p.dono = po.usuario_id OR p.veio_de = po.id) AND p.suspeito = 0)";
// Link que não existe (inventado, ou de um vendedor que foi excluído): o pedido ainda é de um link do Instagram.
export const LINK_EXCLUIDO = { id: "excluido", usuarioId: "" };
// No lugar do link, no lead que o administrador passou de um vendedor para outro.
const REPASSADO = "repassado";
// O que o cliente informa no pedido, na ordem das colunas.
const CAMPOS_DO_PEDIDO = ["cliente", "fone", "tipo", "empresa", "uf", "municipio", "nascimentos", "acomodacao", "profissao", "preferencia", "cnpj"];
const DIAS_PARA_JUNTAR = 30, MAX_ANTERIORES = 10;
// Um lead guarda todos os pedidos do mesmo WhatsApp: os dados à mostra ficam nas colunas, e os outros pedidos em "anteriores".
const outrosPedidos = (l) => (l.anteriores ? JSON.parse(l.anteriores) : []);
const simplificar = (v) => semAcento(String(v ?? "")).replace(/\s+/g, " ").trim();
const pedidoAMostra = (l) => ({ em: l.dados_em ?? l.repetido_em ?? l.criado_em, ...Object.fromEntries([...CAMPOS_DO_PEDIDO, "autorizacao"].map((x) => [x, l[x]])), ...(l.suspeito ? { suspeito: 1 } : {}) });
// Do mais antigo ao mais novo. Passando do limite, saem antes os suspeitos do meio; o primeiro e o último sempre ficam.
function guardarPedidos(pedidos) {
  const lista = [...pedidos].sort((a, b) => a.em.localeCompare(b.em));
  while (lista.length > MAX_ANTERIORES) lista.splice(Math.max(1, lista.findIndex((a, n) => n > 0 && n < lista.length - 1 && a.suspeito)), 1);
  return JSON.stringify(lista);
}
// Código do link do post: curto, fácil de digitar, sem letras que se confundem (0/o, 1/l/i).
const LETRAS_DO_POST = "abcdefghjkmnpqrstuvwxyz23456789";

export class Banco {
  constructor(caminho, caminhoSeed, pastaDocumentos = join(dirname(caminho), "documentos")) {
    this.caminho = caminho;
    this.pastaDocumentos = pastaDocumentos;
    this.caminhoSeed = caminhoSeed;
    this.abrir();
  }

  // Num backup restaurado, a versão de antes é a do backup: a cópia já chega migrada, mas os planos novos e as
  // correções de dados das versões seguintes ainda precisam entrar.
  abrir(versaoDoBackup) {
    this.listaDePlanos = null;
    // Com o arquivo ocupado por outro programa (antivírus, cópia de segurança), espera até 5 segundos em vez de dar erro.
    this.db = new DatabaseSync(this.caminho, { timeout: 5000 });
    // O que é apagado (como os documentos dos clientes) é sobrescrito com zeros, e o espaço volta para o disco:
    // com o auto_vacuum incremental, o arquivo do banco encolhe depois de cada exclusão.
    this.db.exec("PRAGMA secure_delete = ON");
    if (this.db.prepare("PRAGMA auto_vacuum").get().auto_vacuum !== 2) this.db.exec("PRAGMA auto_vacuum = INCREMENTAL; VACUUM");
    const versaoAntes = versaoDoBackup ?? this.db.prepare("PRAGMA user_version").get().user_version;
    try {
      migrar(this.db);
    } catch (e) {
      // Sem fechar, o arquivo ficaria preso e nem daria para trocá-lo pela cópia.
      this.db.close();
      throw e;
    }
    this.semear();
    this.incluirPlanosNovos(versaoAntes);
    this.atualizarTextosCoparticipacao(versaoAntes);
    this.preencherAreaComercializacao(versaoAntes);
    this.atualizarRedePorCidade(versaoAntes);
    this.atualizarCarenciasAmilPme(versaoAntes);
    this.atualizarBeneficiosAmilPme(versaoAntes);
    this.atualizarHapvidaPme(versaoAntes);
    this.atualizarCarenciasUnimedPme(versaoAntes);
    this.atualizarRedeUnimedPme(versaoAntes);
    this.atualizarRedeAmilInterior(versaoAntes);
    this.incluirCartaDePermanencia(versaoAntes);
    this.preencherAdministradoras(versaoAntes);
    this.preencherEntidadesAmil(versaoAntes);
    this.atualizarEntidadesSulamerica(versaoAntes);
    this.apagarDocumentosExcluidos();
    this.tirarDocumentosDoBanco();
  }

  // Passa para arquivos os documentos que ainda estão dentro do banco (versões antigas e backups restaurados). Um de
  // cada vez, e só sai do banco depois de estar no disco: se faltar espaço ou o computador cair, nada se perde.
  tirarDocumentosDoBanco() {
    let n = 0;
    try {
      for (const tabela of TABELAS_DE_DOCUMENTOS) {
        const ler = this.db.prepare(`SELECT dados FROM ${tabela} WHERE id = ?`), tirar = this.db.prepare(`UPDATE ${tabela} SET arquivo = ?, dados = x'' WHERE id = ?`);
        for (const { id } of this.db.prepare(`SELECT id FROM ${tabela} WHERE arquivo = '' AND length(dados) > 0`).all()) {
          const nome = nomeNoDisco(tabela, id), dados = Buffer.from(ler.get(id).dados);
          gravarNoDisco(this.pastaDocumentos, nome, dados);
          if (!lerDoDisco(this.pastaDocumentos, nome)?.equals(dados)) throw new Error("o arquivo gravado não confere");
          tirar.run(nome, id);
          n++;
        }
      }
    } catch (e) {
      console.error("Documentos: não consegui passar todos para a pasta documentos; os que faltam continuam no banco.", e.message);
    }
    if (n) this.liberarEspaco();
    return n;
  }

  lerDocumento(l) {
    if (!l) return null;
    const dados = l.arquivo ? lerDoDisco(this.pastaDocumentos, l.arquivo) : Buffer.from(l.dados);
    if (dados?.length) return { nome: l.nome, tipo: l.tipo, dados };
    console.error(`Documentos: o arquivo de "${l.arquivo}" não está na pasta ${this.pastaDocumentos}.`);
    return null;
  }

  // Grava o arquivo e depois a linha; sem a linha, o arquivo não fica.
  gravarDocumento(tabela, id, dados, inserir) {
    const nome = nomeNoDisco(tabela, id);
    gravarNoDisco(this.pastaDocumentos, nome, dados);
    try {
      inserir(nome);
    } catch (e) {
      apagarDoDisco(this.pastaDocumentos, nome);
      throw e;
    }
  }

  // Exclui as linhas e deixa os arquivos na fila, tudo na mesma transação de quem chama (ou numa só instrução por vez).
  excluirDocumentos(tabela, onde, ...args) {
    this.db.prepare(`INSERT OR IGNORE INTO documentos_a_apagar (arquivo) SELECT arquivo FROM ${tabela} WHERE ${onde} AND arquivo <> ''`).run(...args);
    return this.db.prepare(`DELETE FROM ${tabela} WHERE ${onde}`).run(...args).changes > 0;
  }

  // Apaga do disco o que está na fila. O aceite e o contrato dele dividem o mesmo arquivo: só sai quando ninguém mais usa.
  // O que não der para apagar agora (aberto em outro programa, por exemplo) fica na fila para a próxima vez.
  apagarDocumentosExcluidos() {
    const tirar = this.db.prepare("DELETE FROM documentos_a_apagar WHERE arquivo = ?");
    const emUso = this.db.prepare(`SELECT 1 FROM (${TABELAS_DE_DOCUMENTOS.map((t) => `SELECT arquivo FROM ${t}`).join(" UNION ALL ")}) WHERE arquivo = ? LIMIT 1`);
    for (const { arquivo } of this.db.prepare("SELECT arquivo FROM documentos_a_apagar").all()) {
      try {
        if (!emUso.get(arquivo)) apagarDoDisco(this.pastaDocumentos, arquivo);
        tirar.run(arquivo);
      } catch (e) {
        console.error("Documentos: não consegui apagar um arquivo excluído; tento de novo depois.", e.message);
      }
    }
  }

  // Depois de restaurar um backup: os documentos dos dados anteriores, que já estão na cópia de segurança, saem do disco.
  apagarDocumentosSemDono() {
    const usados = new Set(TABELAS_DE_DOCUMENTOS.flatMap((t) => this.db.prepare(`SELECT arquivo FROM ${t} WHERE arquivo <> ''`).all().map((l) => l.arquivo)));
    const por = this.db.prepare("INSERT OR IGNORE INTO documentos_a_apagar (arquivo) VALUES (?)");
    for (const nome of documentosNoDisco(this.pastaDocumentos)) if (!usados.has(nome)) por.run(nome);
    this.apagarDocumentosExcluidos();
  }

  // SulAmérica por adesão: a tabela que já existia é a da ANAPROLIE 002 e das 24 entidades do guia de MG, com o mesmo
  // preço. Troca só a entidade que veio da versão 65 (ANAPROLIE sozinha); o que foi editado à mão fica.
  atualizarEntidadesSulamerica(versaoAntes) {
    if (versaoAntes === 0 || versaoAntes >= VERSAO_ENTIDADES_SULAMERICA) return;
    if (!this.caminhoSeed || !existsSync(this.caminhoSeed)) return;
    const planos = JSON.parse(readFileSync(this.caminhoSeed, "utf8"));
    const trocar = this.db.prepare("UPDATE planos SET entidades = ?, descricao = CASE WHEN descricao = '' THEN ? ELSE descricao END WHERE id = ? AND entidades IN ('', 'ANAPROLIE – Profissionais liberais')");
    for (const id of SULAMERICA_TABELA_002) {
      const p = planos.find((x) => x.id === id);
      if (p) trocar.run(p.entidades, p.descricao ?? "", id);
    }
  }

  // Amil por adesão: ASPROLI (profissionais liberais) e AAFP (servidores públicos de MG). Só onde está vazio.
  preencherEntidadesAmil(versaoAntes) {
    if (versaoAntes === 0 || versaoAntes >= VERSAO_ENTIDADES_AMIL) return;
    const ent = this.db.prepare("UPDATE planos SET entidades = ? WHERE id = ? AND entidades = ''");
    for (const id of AMIL_ADESAO) ent.run(ENTIDADES_AMIL_ADESAO, id);
  }

  // Administradora e entidades que estavam só no texto da observação dos planos cadastrados.
  // Só preenche o que está vazio: o que a pessoa já informou fica como está.
  preencherAdministradoras(versaoAntes) {
    if (versaoAntes === 0 || versaoAntes >= VERSAO_ADMINISTRADORAS) return;
    if (!this.caminhoSeed || !existsSync(this.caminhoSeed)) return;
    const administradora = this.db.prepare("UPDATE planos SET administradora = ? WHERE id = ? AND administradora = ''");
    const entidades = this.db.prepare("UPDATE planos SET entidades = ? WHERE id = ? AND entidades = ''");
    for (const p of JSON.parse(readFileSync(this.caminhoSeed, "utf8"))) {
      administradora.run(p.administradora ?? "", p.id);
      entidades.run(p.entidades ?? "", p.id);
    }
  }

  // A carta de permanência passa a ser pedida em todos os planos, de pessoa física e de CNPJ.
  incluirCartaDePermanencia(versaoAntes) {
    if (versaoAntes === 0 || versaoAntes >= VERSAO_CARTA_DE_PERMANENCIA) return;
    for (const tipo of ["PF", "CNPJ"]) {
      const nome = "CARTA DE PERMANÊNCIA";
      const id = this.documentoComNome(nome, tipo) ?? this.criarDocumento(nome, tipo).id;
      this.db.prepare("INSERT OR IGNORE INTO documentos_planos (documento_id, plano_id) SELECT ?, id FROM planos WHERE categoria = ?").run(id, tipo);
    }
  }

  // Os planos das tabelas anteriores passam para a tabela atual; plano com valores editados à mão fica como está.
  atualizarHapvidaPme(versaoAntes) {
    if (versaoAntes === 0 || versaoAntes >= VERSAO_HAPVIDA_PME) return;
    if (!this.caminhoSeed || !existsSync(this.caminhoSeed)) return;
    const planos = JSON.parse(readFileSync(this.caminhoSeed, "utf8"));
    for (const [id, primeiras] of Object.entries(HAPVIDA_PME_ANTIGA)) {
      const atual = this.obterPlano(id);
      const novo = planos.find((p) => p.id === id);
      if (atual && novo && primeiras.includes(atual.faixasEnf?.[0])) this.gravarPlano(id, novo);
    }
  }

  // Só os benefícios que vieram com o plano (vazio ou só o reembolso): o que foi editado à mão fica.
  atualizarBeneficiosAmilPme(versaoAntes) {
    if (versaoAntes === 0 || versaoAntes >= VERSAO_BENEFICIOS_AMIL_PME) return;
    if (!this.caminhoSeed || !existsSync(this.caminhoSeed)) return;
    const atualizar = this.db.prepare("UPDATE planos SET extras = ?, mostrar_extras = 1 WHERE id = ? AND (extras = '' OR (extras LIKE '💳 Reembolso%' AND instr(extras, char(10)) = 0))");
    for (const p of JSON.parse(readFileSync(this.caminhoSeed, "utf8"))) {
      if (p.id.startsWith("amil-pme-")) atualizar.run(p.extras, p.id);
    }
  }

  // Troca só a tabela provisória: carência editada à mão fica como está.
  atualizarCarenciasAmilPme(versaoAntes) {
    if (versaoAntes === 0 || versaoAntes >= VERSAO_CARENCIAS_AMIL_PME) return;
    if (!this.caminhoSeed || !existsSync(this.caminhoSeed)) return;
    const atualizar = this.db.prepare("UPDATE planos SET carencia_tabela = ?, carencia_nota = ? WHERE id = ? AND carencia_tabela LIKE ?");
    for (const p of JSON.parse(readFileSync(this.caminhoSeed, "utf8"))) {
      if (p.id.startsWith("amil-pme-")) atualizar.run(p.carenciaTabela, p.carenciaNota ?? "", p.id, `${CARENCIA_PROVISORIA_AMIL_PME}%`);
    }
  }

  // Troca só a tabela antiga: carência editada à mão fica como está.
  atualizarCarenciasUnimedPme(versaoAntes) {
    if (versaoAntes === 0 || versaoAntes >= VERSAO_CARENCIAS_UNIMED_PME) return;
    if (!this.caminhoSeed || !existsSync(this.caminhoSeed)) return;
    const atualizar = this.db.prepare("UPDATE planos SET carencia_tabela = ?, carencia_nota = ? WHERE id = ? AND carencia_tabela = ?");
    for (const p of JSON.parse(readFileSync(this.caminhoSeed, "utf8"))) {
      if (/^unimed-.*-pme$/.test(p.id)) atualizar.run(p.carenciaTabela, p.carenciaNota ?? "", p.id, CARENCIA_ANTIGA_UNIMED_PME);
    }
  }

  // Troca só a rede antiga: rede editada à mão fica como está.
  atualizarRedeUnimedPme(versaoAntes) {
    if (versaoAntes === 0 || versaoAntes >= VERSAO_REDE_UNIMED_PME) return;
    if (!this.caminhoSeed || !existsSync(this.caminhoSeed)) return;
    const atualizar = this.db.prepare("UPDATE planos SET rede = ? WHERE id = ? AND rede = ?");
    for (const p of JSON.parse(readFileSync(this.caminhoSeed, "utf8"))) {
      if (p.id in REDE_ANTIGA_UNIMED_PME) atualizar.run(p.rede ?? "", p.id, REDE_ANTIGA_UNIMED_PME[p.id]);
    }
  }

  // A Amil Interior MG 1 entrou com a rede inteira do plano de mesma linha: com só 7 cidades na área, a rede de
  // Uberlândia levava os prestadores das outras cidades. Troca só a rede copiada; rede editada à mão fica como está.
  atualizarRedeAmilInterior(versaoAntes) {
    if (versaoAntes === 0 || versaoAntes >= VERSAO_REDE_AMIL_INTERIOR) return;
    if (!this.caminhoSeed || !existsSync(this.caminhoSeed)) return;
    const atualizar = this.db.prepare("UPDATE planos SET rede = ? WHERE id = ? AND rede = (SELECT rede FROM planos WHERE id = ?)");
    for (const p of JSON.parse(readFileSync(this.caminhoSeed, "utf8"))) {
      if (p.id.startsWith("amil-pme-interior-mg1-")) atualizar.run(p.rede ?? "", p.id, p.id.replace("interior-mg1-", ""));
    }
  }

  fechar() {
    this.db.close();
  }

  incluirPlanosNovos(versaoAntes) {
    const novos = PLANOS_NOVOS.filter((n) => versaoAntes > 0 && versaoAntes < n.versao);
    if (!novos.length || !this.caminhoSeed || !existsSync(this.caminhoSeed)) return;
    const planos = JSON.parse(readFileSync(this.caminhoSeed, "utf8"));
    const copiarDocumentos = this.db.prepare("INSERT OR IGNORE INTO documentos_planos (documento_id, plano_id) SELECT documento_id, ? FROM documentos_planos WHERE plano_id = ?");
    for (const { id, documentosDe } of novos) {
      const p = planos.find((x) => x.id === id);
      if (!p || this.obterPlano(id)) continue;
      this.gravarPlano(id, p);
      if (documentosDe) copiarDocumentos.run(id, documentosDe);
    }
  }

  // O texto cita os valores da tabela: plano com a tabela editada fica como está, para não mostrar valor antigo.
  atualizarTextosCoparticipacao(versaoAntes) {
    if (versaoAntes === 0 || versaoAntes >= VERSAO_TEXTOS_COPARTICIPACAO) return;
    if (!this.caminhoSeed || !existsSync(this.caminhoSeed)) return;
    const atualizar = this.db.prepare("UPDATE planos SET copart_texto = ? WHERE id = ? AND TRIM(copart_tabela) = ?");
    for (const p of JSON.parse(readFileSync(this.caminhoSeed, "utf8"))) {
      atualizar.run(p.copartTexto ?? "", p.id, (p.copartTabela ?? "").trim());
    }
  }

  // Só preenche o que está vazio. Planos criados pela pessoa ficam sem área até ela informar.
  preencherAreaComercializacao(versaoAntes) {
    if (versaoAntes === 0 || versaoAntes >= VERSAO_AREA_COMERCIALIZACAO) return;
    if (!this.caminhoSeed || !existsSync(this.caminhoSeed)) return;
    const atualizar = this.db.prepare("UPDATE planos SET area_comercializacao = ? WHERE id = ? AND area_comercializacao = ''");
    for (const p of JSON.parse(readFileSync(this.caminhoSeed, "utf8"))) atualizar.run(p.areaComercializacao ?? "", p.id);
  }

  // Só troca a rede que continua igual à antiga, que era só a da cidade do plano. Rede editada fica como está.
  atualizarRedePorCidade(versaoAntes) {
    if (versaoAntes === 0 || versaoAntes >= VERSAO_REDE_POR_CIDADE) return;
    if (!this.caminhoSeed || !existsSync(this.caminhoSeed)) return;
    const atualizar = this.db.prepare("UPDATE planos SET rede = ? WHERE id = ? AND TRIM(rede) = ?");
    for (const p of JSON.parse(readFileSync(this.caminhoSeed, "utf8"))) {
      const antiga = redeDaCidade(p, p.cidade).join("\n");
      if (p.id.startsWith("sulamerica-") && antiga && antiga !== p.rede) atualizar.run(p.rede, p.id, antiga);
    }
  }

  semear() {
    if (!this.caminhoSeed || !existsSync(this.caminhoSeed)) return;
    if (this.db.prepare("SELECT COUNT(*) AS n FROM planos").get().n > 0) return;
    const planos = JSON.parse(readFileSync(this.caminhoSeed, "utf8"));
    this.db.exec("BEGIN");
    try {
      for (const p of planos) this.gravarPlano(p.id, p);
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  /* ---------- planos ---------- */
  listarPlanos() {
    return this.db.prepare("SELECT * FROM planos ORDER BY ordem, nome").all().map(linhaParaPlano);
  }

  // A lista inteira já em JSON (cerca de 1,5 MB), para não montar de novo a cada pedido. Fora de abrir(), toda
  // escrita em planos passa por gravarPlano ou excluirPlano, que descartam a lista guardada.
  planosEmJson() {
    if (!this.listaDePlanos) {
      const json = JSON.stringify(this.listarPlanos());
      this.listaDePlanos = { json, etag: `W/"${createHash("sha1").update(json).digest("base64url")}"` };
    }
    return this.listaDePlanos;
  }

  obterPlano(id) {
    const l = this.db.prepare("SELECT * FROM planos WHERE id = ?").get(id);
    return l ? linhaParaPlano(l) : null;
  }

  gravarPlano(id, dados) {
    this.listaDePlanos = null;
    const l = { id, ...planoParaLinha(dados), atualizado_em: new Date().toISOString() };
    const cols = Object.keys(l);
    const update = cols.filter((c) => c !== "id").map((c) => `${c} = excluded.${c}`).join(", ");
    this.db
      .prepare(`INSERT INTO planos (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")}) ON CONFLICT (id) DO UPDATE SET ${update}`)
      .run(...cols.map((c) => l[c]));
    return this.obterPlano(id);
  }

  criarPlano(dados) {
    const base = slug(dados.nome);
    let id = base;
    for (let n = 2; this.obterPlano(id); n++) id = `${base}-${n}`;
    return this.gravarPlano(id, dados);
  }

  excluirPlano(id) {
    this.listaDePlanos = null;
    this.db.prepare("DELETE FROM documentos_planos WHERE plano_id = ?").run(id);
    return this.db.prepare("DELETE FROM planos WHERE id = ?").run(id).changes > 0;
  }

  /* ---------- mensagens prontas ---------- */
  // Os grupos (CNPJ: a operadora; adesão: cada plano), na ordem de Tabelas de valores, com os seus planos, a mensagem do login
  // (vazia se não tiver) e a padrão do administrador (usuario_id vazio), que vale para quem não escreveu a sua.
  // Para o administrador, as duas são a mesma. Grupo sem nenhum plano some da lista.
  mensagensProntas(usuarioId = "") {
    const doDono = (dono) => new Map(this.db.prepare("SELECT grupo, texto, atualizado_em FROM mensagens_prontas WHERE usuario_id = ?").all(dono).map((m) => [m.grupo, m]));
    const minhas = doDono(usuarioId), padrao = usuarioId ? doDono("") : new Map();
    const grupos = new Map();
    for (const p of this.planosResumidos()) {
      const g = grupoDaMensagem(p);
      if (!grupos.has(g.id)) {
        grupos.set(g.id, {
          id: g.id, nome: g.nome, tipo: g.tipo, planos: [],
          texto: minhas.get(g.id)?.texto ?? "", atualizadoEm: minhas.get(g.id)?.atualizado_em ?? null,
          padrao: padrao.get(g.id)?.texto ?? "",
        });
      }
      const nomes = grupos.get(g.id).planos;
      if (!nomes.includes(p.nome)) nomes.push(p.nome);
    }
    return [...grupos.values()];
  }

  // Texto vazio apaga a mensagem do login: o grupo volta para a padrão (ou para o aviso de plano ativo).
  salvarMensagemPronta(usuarioId, grupo, texto) {
    if (!texto) this.db.prepare("DELETE FROM mensagens_prontas WHERE usuario_id = ? AND grupo = ?").run(usuarioId, grupo);
    else this.db.prepare(`INSERT INTO mensagens_prontas (usuario_id, grupo, texto, atualizado_em) VALUES (?, ?, ?, ?)
      ON CONFLICT (usuario_id, grupo) DO UPDATE SET texto = excluded.texto, atualizado_em = excluded.atualizado_em`).run(usuarioId, grupo, texto, new Date().toISOString());
    return this.mensagensProntas(usuarioId).find((m) => m.id === grupo) ?? null;
  }

  /* ---------- documentos ---------- */
  obterDocumento(id) {
    return this.db.prepare("SELECT id, nome, tipo FROM documentos WHERE id = ?").get(id) ?? null;
  }

  documentoComNome(nome, tipo) {
    return this.db.prepare("SELECT id FROM documentos WHERE nome = ? AND tipo = ?").get(nome, tipo)?.id ?? null;
  }

  criarDocumento(nome, tipo) {
    const id = Number(this.db.prepare("INSERT INTO documentos (nome, tipo) VALUES (?, ?)").run(nome, tipo).lastInsertRowid);
    return this.obterDocumento(id);
  }

  renomearDocumento(id, nome) {
    this.db.prepare("UPDATE documentos SET nome = ? WHERE id = ?").run(nome, id);
    return this.obterDocumento(id);
  }

  /* Documentos por cartão: cada documento fica ligado aos planos do cartão (como na Nova cotação, ex.: UNIMED,
     AMIL PRATA MG I). O cartão pede os documentos ligados a qualquer plano dele, então uma opção nova do
     cartão já entra pedindo os mesmos documentos. */
  // Só id, nome e tipo, na ordem de Tabelas de valores: o cartão sai do nome, sem ler o plano inteiro.
  planosResumidos() {
    return this.db.prepare("SELECT id, nome, categoria FROM planos ORDER BY ordem, nome").all();
  }

  planosDoCartao(tipo, cartao) {
    return this.planosResumidos().filter((p) => p.categoria === tipo && linhaDoPlano(p) === cartao).map((p) => p.id);
  }

  // Planos que a ação alcança: uma opção do cartão (ex.: AMIL OURO 30% MEI) ou, sem ela, o cartão inteiro.
  escopoDoCartao(tipo, cartao, plano = "") {
    const ids = this.planosDoCartao(tipo, cartao);
    return plano ? ids.filter((id) => id === plano) : ids;
  }

  // Documentos do cartão, cada um com as opções (ids dos planos) em que está.
  documentosDoCartao(tipo, cartao) {
    const ids = this.planosDoCartao(tipo, cartao);
    if (!ids.length) return [];
    const docs = new Map();
    for (const l of this.db
      .prepare(`SELECT d.id, d.nome, v.plano_id FROM documentos d JOIN documentos_planos v ON v.documento_id = d.id
        WHERE d.tipo = ? AND v.plano_id IN (${ids.map(() => "?").join(",")}) ORDER BY d.id`)
      .all(tipo, ...ids)) {
      if (!docs.has(l.id)) docs.set(l.id, { id: l.id, nome: l.nome, planos: [] });
      docs.get(l.id).planos.push(l.plano_id);
    }
    // As opções seguem a ordem do cartão.
    for (const d of docs.values()) d.planos.sort((a, b) => ids.indexOf(a) - ids.indexOf(b));
    return [...docs.values()];
  }

  // Tudo com duas consultas: os planos e as ligações de todos os documentos.
  cartoesDeDocumentos() {
    const cartoes = new Map(), cartaoDoPlano = new Map();
    for (const [ordem, p] of this.planosResumidos().entries()) {
      const nome = linhaDoPlano(p), chave = `${p.categoria}|${nome}`;
      if (!cartoes.has(chave)) cartoes.set(chave, { tipo: p.categoria, nome, planos: [], documentos: [] });
      cartoes.get(chave).planos.push({ id: p.id, nome: p.nome, ordem });
      cartaoDoPlano.set(p.id, cartoes.get(chave));
    }
    const docs = new Map();
    for (const l of this.db.prepare("SELECT d.id, d.nome, d.tipo, v.plano_id FROM documentos d JOIN documentos_planos v ON v.documento_id = d.id ORDER BY d.id").all()) {
      const c = cartaoDoPlano.get(l.plano_id);
      if (!c || c.tipo !== l.tipo) continue;
      const chave = `${c.tipo}|${c.nome}|${l.id}`;
      if (!docs.has(chave)) { docs.set(chave, { id: l.id, nome: l.nome, planos: [] }); c.documentos.push(docs.get(chave)); }
      docs.get(chave).planos.push(l.plano_id);
    }
    for (const c of cartoes.values()) {
      const ordem = c.planos.map((p) => p.id);
      for (const d of c.documentos) d.planos.sort((a, b) => ordem.indexOf(a) - ordem.indexOf(b));
    }
    return [...cartoes.values()].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  }

  // Liga o documento (pelo nome, sem diferença de maiúsculas) aos planos do cartão, ou só à opção escolhida.
  adicionarDocumentoAoCartao(tipo, cartao, nome, plano = "") {
    const id = this.documentoComNome(nome, tipo) ?? this.criarDocumento(nome, tipo).id;
    const ligar = this.db.prepare("INSERT OR IGNORE INTO documentos_planos (documento_id, plano_id) VALUES (?, ?)");
    for (const planoId of this.escopoDoCartao(tipo, cartao, plano)) ligar.run(id, planoId);
    return this.obterDocumento(id);
  }

  // Tira o documento só deste cartão (ou da opção); documento que não sobra em nenhum plano é apagado.
  tirarDocumentoDoCartao(id, tipo, cartao, plano = "") {
    const ids = this.escopoDoCartao(tipo, cartao, plano);
    if (!ids.length) return false;
    const r = this.db.prepare(`DELETE FROM documentos_planos WHERE documento_id = ? AND plano_id IN (${ids.map(() => "?").join(",")})`).run(id, ...ids);
    this.apagarDocumentosSemPlano();
    return r.changes > 0;
  }

  // Renomear no cartão (ou na opção) troca o documento só ali: os outros continuam com o nome antigo.
  renomearDocumentoNoCartao(id, tipo, cartao, nome, plano = "") {
    const outro = this.documentoComNome(nome, tipo);
    if (outro === id) return this.renomearDocumento(id, nome);
    // Documento só destes planos, com nome livre: muda no lugar e mantém o id.
    const ids = this.escopoDoCartao(tipo, cartao, plano);
    const fora = this.db
      .prepare(`SELECT COUNT(*) AS n FROM documentos_planos WHERE documento_id = ? AND plano_id NOT IN (${ids.map(() => "?").join(",")})`)
      .get(id, ...ids).n;
    if (outro == null && !fora) return this.renomearDocumento(id, nome);
    const ligados = this.db.prepare("SELECT plano_id FROM documentos_planos WHERE documento_id = ?").all(id).map((l) => l.plano_id);
    const alvo = ids.filter((p) => ligados.includes(p));
    this.tirarDocumentoDoCartao(id, tipo, cartao, plano);
    const novo = this.documentoComNome(nome, tipo) ?? this.criarDocumento(nome, tipo).id;
    const ligar = this.db.prepare("INSERT OR IGNORE INTO documentos_planos (documento_id, plano_id) VALUES (?, ?)");
    for (const p of alvo) ligar.run(novo, p);
    return this.obterDocumento(novo);
  }

  apagarDocumentosSemPlano() {
    this.db.exec("DELETE FROM documentos WHERE id NOT IN (SELECT documento_id FROM documentos_planos)");
  }

  // Documentos de uma opção. Opção nova, ainda sem documentos, pede os que todas as outras opções do cartão pedem.
  documentosDoPlano(planoId) {
    const p = this.obterPlano(planoId);
    if (!p) return [];
    const docs = this.documentosDoCartao(p.categoria, linhaDoPlano(p));
    const proprios = docs.filter((d) => d.planos.includes(p.id));
    if (proprios.length) return proprios.map((d) => d.nome);
    const outros = new Set(docs.flatMap((d) => d.planos));
    return outros.size ? docs.filter((d) => [...outros].every((o) => d.planos.includes(o))).map((d) => d.nome) : [];
  }

  // Links criados antes dos documentos por plano guardam só o nome do plano.
  // Os planos de hoje que correspondem ao da proposta: o mesmo cadastro ou, se ele foi excluído e cadastrado de novo, os
  // de mesmo nome e cidade. Vazio = o plano não existe mais. As propostas antigas não guardavam o id nem a cidade.
  planosDaProposta({ plano }) {
    const atual = plano.id && this.obterPlano(plano.id);
    if (atual) return [atual];
    return this.db.prepare("SELECT id FROM planos WHERE nome = ?").all(plano.nome).map((l) => this.obterPlano(l.id))
      .filter((p) => plano.cidade === undefined || (p.cidade ?? "") === (plano.cidade ?? ""));
  }

  documentosDaProposta(dados) {
    const id = dados.plano.id ?? this.db.prepare("SELECT id FROM planos WHERE nome = ?").get(dados.plano.nome)?.id;
    return id ? this.documentosDoPlano(id) : [];
  }

  /* ---------- cotações ---------- */
  // Sem usuarioId, lista as cotações de todos. Com resumo, vem sem a mensagem e sem os valores digitados, que são
  // quase todo o peso da lista: a tela busca esses dois só na cotação que for aberta.
  listarCotacoes({ fone = "", q = "", status = "", usuarioId, resumo = false, limite = 0 } = {}) {
    const where = [], args = [];
    if (usuarioId !== undefined) { where.push("c.usuario_id = ?"); args.push(usuarioId); }
    if (fone) { where.push("c.fone = ?"); args.push(fone); }
    if (status) { where.push("c.status = ?"); args.push(status); }
    const colunas = resumo ? "c.id, c.fone, c.cliente, c.criado_em, c.usuario_id, c.tipo, c.uf, c.municipio, c.idades, c.vidas, c.planos, c.status, c.status_em" : "c.*";
    const sql = `SELECT ${colunas}, ${EM_CONTRATOS} AS em_contratos, ${DA_VENDA} AS da_venda FROM cotacoes c ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY c.criado_em DESC, c.id DESC${limite > 0 ? ` LIMIT ${Number(limite)}` : ""}`;
    let lista = this.db.prepare(sql).all(...args).map(linhaParaCotacao);
    const busca = semAcento(q.trim());
    if (busca) {
      const digitos = busca.replace(/\D/g, "");
      // LOWER do SQLite não trata acentos, então a busca por nome fica no JS.
      lista = lista.filter((c) => (digitos.length >= 3 && c.fone.includes(digitos)) || semAcento(c.cliente).includes(busca));
    }
    return lista;
  }

  obterCotacao(id) {
    const l = this.db.prepare(`SELECT c.*, ${EM_CONTRATOS} AS em_contratos, ${DA_VENDA} AS da_venda FROM cotacoes c WHERE c.id = ?`).get(id);
    return l ? linhaParaCotacao(l) : null;
  }

  // Devolve a última cotação do número em vez de duplicar se nada mudou. Além da mensagem, compara vidas
  // e valores: a legenda padrão não cita valores, então cotações diferentes podem ter a mesma legenda.
  salvarCotacao(c) {
    const ultima = this.listarCotacoes({ fone: c.fone, usuarioId: c.usuarioId ?? "", limite: 1 })[0];
    if (
      ultima && ultima.fone === c.fone && ultima.mensagem === c.mensagem && ultima.tipo === c.tipo && ultima.municipio === (c.municipio ?? "") &&
      JSON.stringify(ultima.vidas) === JSON.stringify(c.vidas) && JSON.stringify(ultima.planos) === JSON.stringify(c.planos)
    ) {
      this.cotouOLead(c);
      return { cotacao: ultima, duplicada: true };
    }
    const id = "c" + randomUUID();
    this.db
      .prepare("INSERT INTO cotacoes (id, usuario_id, fone, cliente, criado_em, tipo, uf, municipio, idades, vidas, overrides, planos, mensagem, status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .run(id, c.usuarioId ?? "", c.fone, c.cliente, new Date().toISOString(), c.tipo, c.uf ?? "", c.municipio ?? "", c.idades, JSON.stringify(c.vidas), JSON.stringify(c.over), JSON.stringify(c.planos), c.mensagem, c.status ?? "Enviada");
    this.cotouOLead(c);
    return { cotacao: this.obterCotacao(id), duplicada: false };
  }

  // A cotação em andamento: a data e a situação ficam como estão.
  atualizarCotacao(id, c) {
    const antes = this.db.prepare("SELECT usuario_id, fone FROM cotacoes WHERE id = ?").get(id);
    const r = this.db
      .prepare("UPDATE cotacoes SET fone = ?, cliente = ?, tipo = ?, uf = ?, municipio = ?, idades = ?, vidas = ?, overrides = ?, planos = ?, mensagem = ? WHERE id = ?")
      .run(c.fone, c.cliente, c.tipo, c.uf ?? "", c.municipio ?? "", c.idades, JSON.stringify(c.vidas), JSON.stringify(c.over), JSON.stringify(c.planos), c.mensagem, id);
    if (antes && antes.fone !== c.fone) this.cotouOLead({ ...c, usuarioId: antes.usuario_id });
    return r.changes > 0 ? this.obterCotacao(id) : null;
  }

  // Venda pelo Histórico: o contrato entra em Contratos Vendidos e a cotação fica como Vendida, as duas coisas juntas.
  venderCotacao(id, contrato) {
    this.db.exec("BEGIN");
    try {
      const novo = this.criarContrato(contrato);
      this.db.prepare("UPDATE cotacoes SET status = 'Vendida', contrato_id = ? WHERE id = ?").run(novo.id, id);
      this.db.exec("COMMIT");
      return { contrato: novo, cotacao: this.obterCotacao(id) };
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  // Saindo de Vendida, o contrato que a cotação gerou pelo Histórico sai de Contratos Vendidos (com os documentos dele).
  // Contratos de outra origem (Aceites ou cadastro direto) ficam.
  mudarStatus(id, status, autor = "") {
    const antes = this.db.prepare("SELECT contrato_id FROM cotacoes WHERE id = ?").get(id);
    if (!antes) return null;
    let contratoRemovido = false;
    if (status !== "Vendida" && antes.contrato_id) {
      contratoRemovido = this.excluirContrato(antes.contrato_id, autor);
      this.db.prepare("UPDATE cotacoes SET contrato_id = NULL WHERE id = ?").run(id);
    }
    this.db.prepare("UPDATE cotacoes SET status = ? WHERE id = ?").run(status, id);
    return { ...this.obterCotacao(id), contratoRemovido };
  }

  jaCotou(usuarioId, fone) {
    return !!this.db.prepare("SELECT 1 FROM cotacoes WHERE usuario_id = ? AND fone = ? LIMIT 1").get(usuarioId, fone);
  }

  // Contrato do mesmo login para o mesmo cliente (nome e telefone), com o mesmo plano e a mesma ativação.
  contratoIgual({ usuarioId, nome, fone, plano, ativacao }) {
    return this.db.prepare("SELECT nome, fone FROM contratos WHERE usuario_id = ? AND plano = ? AND ativacao = ?").all(usuarioId, plano, ativacao)
      .some((c) => mesmoFone(c.fone, fone) && semAcento(c.nome.trim()) === semAcento(nome.trim()));
  }

  ligarPropostaACotacao(token, cotacaoId) {
    this.db.prepare("INSERT OR IGNORE INTO propostas_cotacoes (token, cotacao_id) VALUES (?, ?)").run(token, cotacaoId);
  }

  // A cotação sai do histórico com os links de proposta que só ela usava. Ficam os links que o cliente já
  // aceitou (estão em Aceites, com os documentos, e podem estar num contrato) e os que outra cotação usa.
  // Links de antes da ligação com a cotação: saem os do mesmo cliente (telefone), corretor e plano, quando
  // nenhuma outra cotação desse cliente e corretor tem o plano.
  // Tudo o que sai vai para a lixeira, de onde volta em até 30 dias.
  excluirCotacao(id, autor = "") {
    const c = this.db.prepare("SELECT * FROM cotacoes WHERE id = ?").get(id);
    if (!c) return false;
    this.db.exec("BEGIN");
    try {
      const ligacoes = this.db.prepare("SELECT * FROM propostas_cotacoes WHERE cotacao_id = ?").all(id);
      // Quem estava cancelado no Resgate sai da lista junto com a última cotação, e volta cancelado com ela.
      const resgates = this.db.prepare("SELECT * FROM resgates WHERE usuario_id = ? AND fone = ? AND status IN ('cancelado', 'erro')").all(c.usuario_id, c.fone);
      this.db.prepare("DELETE FROM cotacoes WHERE id = ?").run(id);
      const ligados = this.db.prepare("SELECT token FROM propostas_cotacoes WHERE cotacao_id = ?").all(id).map((l) => l.token);
      this.db.prepare("DELETE FROM propostas_cotacoes WHERE cotacao_id = ?").run(id);
      const aindaUsado = this.db.prepare("SELECT 1 FROM propostas_cotacoes WHERE token = ?");
      const sair = ligados.filter((t) => !aindaUsado.get(t));
      const planosDe = (json) => { try { return JSON.parse(json).map((p) => p.id); } catch { return []; } };
      const planosDaCotacao = new Set(planosDe(c.planos));
      const outros = new Set(this.db.prepare("SELECT planos FROM cotacoes WHERE fone = ? AND usuario_id = ?").all(c.fone, c.usuario_id).flatMap((l) => planosDe(l.planos)));
      const antigos = this.db.prepare("SELECT token, dados FROM propostas WHERE fone = ? AND token NOT IN (SELECT token FROM propostas_cotacoes)").all(c.fone);
      for (const p of antigos) {
        let d;
        try { d = JSON.parse(p.dados); } catch { continue; }
        const plano = d?.plano?.id;
        if (plano && planosDaCotacao.has(plano) && !outros.has(plano) && (d.corretor?.usuarioId ?? "") === c.usuario_id) sair.push(p.token);
      }
      const ler = this.db.prepare("SELECT * FROM propostas WHERE token = ? AND aceito_em IS NULL AND contrato_id IS NULL"), apagar = this.db.prepare("DELETE FROM propostas WHERE token = ?");
      const propostas = [...new Set(sair)].map((t) => ler.get(t)).filter(Boolean);
      for (const p of propostas) apagar.run(p.token);
      let nomes = [];
      try { nomes = JSON.parse(c.planos).map((p) => p.nome).filter(Boolean); } catch { /* lista inválida fica sem os nomes */ }
      this.porNaLixeira({
        usuarioId: c.usuario_id, tipo: "cotacao", titulo: c.cliente || "Sem nome", autor,
        detalhe: `${diaEmTexto(c.criado_em)} · ${nomes.slice(0, 3).join(", ")}${nomes.length > 3 ? ` e mais ${nomes.length - 3}` : ""}`,
        dados: { cotacoes: [c], propostas, propostas_cotacoes: ligacoes, resgates },
      });
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
    return true;
  }

  /* ---------- lixeira ---------- */
  // Guarda as linhas excluídas. Quem chama já está numa transação, e apaga as linhas das tabelas de origem.
  porNaLixeira({ usuarioId = "", tipo, titulo, detalhe = "", dados, autor = "", agora = new Date() }) {
    const id = "x" + randomUUID();
    this.db.prepare("INSERT INTO lixeira (id, usuario_id, tipo, titulo, detalhe, dados, autor, em) VALUES (?,?,?,?,?,?,?,?)")
      .run(id, usuarioId, tipo, titulo, detalhe, JSON.stringify(dados), autor, agora.toISOString());
    return id;
  }

  // O que o login excluiu, do mais novo ao mais antigo, com a data em que sai de vez. donos: um ou mais logins. O pedido de
  // Leads Site é da fila dele (FILA_DA_EQUIPE ou FILA_DO_ADMIN), e quem vê a fila restaura.
  listarLixeira(donos) {
    const arquivos = new Map(this.db.prepare("SELECT lixeira_id, COUNT(*) AS n FROM lixeira_arquivos GROUP BY lixeira_id").all().map((l) => [l.lixeira_id, l.n]));
    const where = donos ? `WHERE usuario_id IN (${donos.map(() => "?").join(",")})` : "";
    return this.db.prepare(`SELECT id, usuario_id, tipo, titulo, detalhe, autor, em FROM lixeira ${where} ORDER BY em DESC, rowid DESC`).all(...(donos ?? [])).map((l) => ({
      id: l.id, usuarioId: l.usuario_id, tipo: l.tipo, titulo: l.titulo, detalhe: l.detalhe, autor: l.autor, em: l.em, arquivos: arquivos.get(l.id) ?? 0,
      apagaEm: new Date(new Date(l.em).getTime() + DIAS_DA_LIXEIRA * 86_400_000).toISOString(),
    }));
  }

  // Devolve a linha à tabela dela, só com as colunas que existem hoje (a lixeira pode ser de uma versão anterior).
  devolverLinha(tabela, linha) {
    const colunas = this.db.prepare(`PRAGMA table_info(${tabela})`).all().map((c) => c.name).filter((c) => linha[c] !== undefined);
    return this.db.prepare(`INSERT OR IGNORE INTO ${tabela} (${colunas.join(", ")}) VALUES (${colunas.map(() => "?").join(", ")})`).run(...colunas.map((c) => linha[c])).changes > 0;
  }

  // Põe de volta o que estava na lixeira, com os documentos e as ligações que ainda fazem sentido.
  restaurarDaLixeira(id) {
    const l = this.db.prepare("SELECT * FROM lixeira WHERE id = ?").get(id);
    if (!l) return null;
    let juntou = false;
    const d = JSON.parse(l.dados), existe = (tabela, coluna, valor) => !!valor && !!this.db.prepare(`SELECT 1 FROM ${tabela} WHERE ${coluna} = ?`).get(valor);
    if (l.tipo === "contrato") {
      const c = d.contratos[0];
      if (this.contratoIgual({ usuarioId: c.usuario_id, nome: c.nome, fone: c.fone, plano: c.plano, ativacao: c.ativacao })) throw new ErroLixeira(`${c.nome} já tem outro contrato de ${c.plano} com a mesma data de ativação.`);
    }
    this.db.exec("BEGIN");
    try {
      // A mesma proposta pode ter sido refeita depois, com outro link: a que volta ganha uma chave própria.
      const devolverProposta = (p) => this.devolverLinha("propostas", {
        ...p, chave: existe("propostas", "chave", p.chave) ? `${p.chave}-${p.token}` : p.chave, contrato_id: existe("contratos", "id", p.contrato_id) ? p.contrato_id : null,
      });
      if (l.tipo === "cotacao") {
        for (const c of d.cotacoes) {
          const semContrato = c.contrato_id && !existe("contratos", "id", c.contrato_id);
          this.devolverLinha("cotacoes", semContrato ? { ...c, contrato_id: null, status: c.status === "Vendida" ? "Em Negociação" : c.status } : c);
        }
        for (const p of d.propostas) devolverProposta(p);
        for (const r of d.resgates) this.devolverLinha("resgates", r);
      } else if (l.tipo === "lead" || l.tipo === "pedido") {
        const p = d.pedidos[0];
        this.devolverLinha("pedidos_site", p);
        if (d.conta) this.tirarDaConta(d.conta);
        // O cliente pediu de novo enquanto o lead estava na Lixeira: os dois viram um.
        const igual = this.outroAberto(p.id);
        if (igual) this.juntarLeads(igual, p.id, { comNota: true });
        juntou = !!igual;
      } else if (l.tipo === "aceite") {
        for (const p of d.propostas) devolverProposta(p);
        this.db.prepare(`INSERT INTO propostas_arquivos (id, token, documento, nome, tipo, tamanho, dados, arquivo, criado_em)
          SELECT id, ?, documento, nome, tipo, tamanho, dados, arquivo, criado_em FROM lixeira_arquivos WHERE lixeira_id = ? ORDER BY rowid`).run(d.propostas[0].token, id);
      } else {
        const c = d.contratos[0], regra = c.regra_id && !existe("comissao_regras", "id", c.regra_id);
        // A regra de comissão saiu enquanto isso: fica só o que já foi pago, como nos outros contratos dela.
        const pagos = regra ? soOsPagos(c.comissao_ajustes ? JSON.parse(c.comissao_ajustes) : {}) : null;
        this.devolverLinha("contratos", regra ? { ...c, regra_id: null, comissao_ajustes: Object.keys(pagos).length ? JSON.stringify(pagos) : "" } : c);
        this.db.prepare(`INSERT INTO contratos_arquivos (id, contrato_id, nome, tipo, tamanho, dados, arquivo, criado_em)
          SELECT id, ?, nome, tipo, tamanho, dados, arquivo, criado_em FROM lixeira_arquivos WHERE lixeira_id = ? ORDER BY rowid`).run(c.id, id);
        for (const x of d.vendidas) this.db.prepare("UPDATE cotacoes SET status = 'Vendida', contrato_id = ? WHERE id = ? AND contrato_id IS NULL").run(c.id, x);
        for (const t of d.aceites) this.db.prepare("UPDATE propostas SET contrato_id = ? WHERE token = ? AND contrato_id IS NULL").run(c.id, t);
      }
      for (const x of d.propostas_cotacoes ?? []) if (existe("propostas", "token", x.token) && existe("cotacoes", "id", x.cotacao_id)) this.devolverLinha("propostas_cotacoes", x);
      this.db.prepare("DELETE FROM lixeira_arquivos WHERE lixeira_id = ?").run(id);
      this.db.prepare("DELETE FROM lixeira WHERE id = ?").run(id);
      this.db.exec("COMMIT");
    } catch (e) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK");
      throw e;
    }
    return { tipo: l.tipo, titulo: l.titulo, juntou };
  }

  // Apaga de vez: as linhas e os documentos.
  apagarDaLixeira(id) {
    this.db.exec("BEGIN");
    let apagou = false;
    try {
      this.excluirDocumentos("lixeira_arquivos", "lixeira_id = ?", id);
      apagou = this.db.prepare("DELETE FROM lixeira WHERE id = ?").run(id).changes > 0;
      this.db.exec("COMMIT");
    } catch (e) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK");
      throw e;
    }
    if (apagou) this.liberarEspaco();
    return apagou;
  }

  limparLixeira(agora = new Date()) {
    const antes = new Date(agora.getTime() - DIAS_DA_LIXEIRA * 86_400_000).toISOString();
    return this.db.prepare("SELECT id FROM lixeira WHERE em < ?").all(antes).filter((l) => this.apagarDaLixeira(l.id)).length;
  }

  /* ---------- registro de alterações ---------- */
  // Quem excluiu ou alterou cada coisa. conta: de quem são os dados, quando outra pessoa mexeu neles (Ver como).
  registrar({ autorId = "", autor, conta = "", acao, item, detalhe = "" }, em = new Date().toISOString()) {
    this.db.prepare("INSERT INTO registro_alteracoes (em, autor_id, autor, conta, acao, item, detalhe) VALUES (?,?,?,?,?,?,?)").run(em, autorId, autor, conta, acao, item, detalhe);
  }

  listarRegistro(limite = 1000) {
    return this.db.prepare("SELECT em, autor, conta, acao, item, detalhe FROM registro_alteracoes ORDER BY id DESC LIMIT ?").all(limite).map((l) => ({ ...l }));
  }

  /* ---------- avisos ---------- */
  criarAviso({ usuarioId, tipo, texto, alvo = "" }, em = new Date().toISOString()) {
    this.db.prepare("INSERT INTO avisos (usuario_id, em, tipo, texto, alvo) VALUES (?,?,?,?,?)").run(usuarioId, em, tipo, texto, alvo);
  }

  // Já existe um aviso deste tipo e alvo desde a data? Serve para não repetir o mesmo aviso várias vezes seguidas.
  avisouDesde(usuarioId, tipo, alvo, desde) {
    return !!this.db.prepare("SELECT 1 FROM avisos WHERE usuario_id = ? AND tipo = ? AND alvo = ? AND em >= ?").get(usuarioId, tipo, alvo, desde);
  }

  listarAvisos(usuarioId, limite = 30) {
    return {
      itens: this.db.prepare("SELECT id, em, tipo, texto, alvo, lido_em FROM avisos WHERE usuario_id = ? ORDER BY id DESC LIMIT ?").all(usuarioId, limite).map(({ lido_em, ...a }) => ({ ...a, lido: !!lido_em })),
      novos: this.db.prepare("SELECT COUNT(*) AS n FROM avisos WHERE usuario_id = ? AND lido_em IS NULL").get(usuarioId).n,
    };
  }

  // Só os que a pessoa viu (até o mais novo da lista dela): o que chegou depois continua novo.
  marcarAvisosLidos(usuarioId, ate) {
    this.db.prepare("UPDATE avisos SET lido_em = ? WHERE usuario_id = ? AND id <= ? AND lido_em IS NULL").run(new Date().toISOString(), usuarioId, ate);
  }

  // Limpa a lista da pessoa, também só até o mais novo que ela viu.
  limparAvisos(usuarioId, ate) {
    this.db.prepare("DELETE FROM avisos WHERE usuario_id = ? AND id <= ?").run(usuarioId, ate);
  }

  // O registro fica 1 ano e os avisos, 60 dias.
  limparRegistroEAvisos(agora = new Date()) {
    const antes = (dias) => new Date(agora.getTime() - dias * 86_400_000).toISOString();
    this.db.prepare("DELETE FROM registro_alteracoes WHERE em < ?").run(antes(365));
    this.db.prepare("DELETE FROM avisos WHERE em < ?").run(antes(60));
  }

  // Um valor guardado em JSON na tabela config.
  lerValor(chave, padrao = null) {
    try { return JSON.parse(this.db.prepare("SELECT valor FROM config WHERE chave = ?").get(chave)?.valor ?? "null") ?? padrao; } catch { return padrao; }
  }

  gravarValor(chave, valor) {
    this.db.prepare("INSERT INTO config (chave, valor) VALUES (?, ?) ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor").run(chave, JSON.stringify(valor));
  }

  /* ---------- quem pediu para não receber mensagens ---------- */
  // Vale por login e pelo número (com ou sem o nono dígito), nas duas filas. Quem já recebeu no Resgate continua como
  // Enviada, para a conta do dia não mudar, mas não vai para a Base de Clientes.
  marcarSaida(usuarioId, fone, em = new Date().toISOString()) {
    const nova = this.db.prepare("INSERT OR IGNORE INTO nao_receber (usuario_id, chave, fone, em) VALUES (?,?,?,?)").run(usuarioId, chaveDoFone(fone), fone, em).changes > 0;
    this.aplicarSaidas();
    return nova;
  }

  tirarSaida(usuarioId, fone) {
    return this.db.prepare("DELETE FROM nao_receber WHERE usuario_id = ? AND chave = ?").run(usuarioId, chaveDoFone(fone)).changes > 0;
  }

  saidaDe(usuarioId, fone) {
    return this.db.prepare("SELECT em FROM nao_receber WHERE usuario_id = ? AND chave = ?").get(usuarioId, chaveDoFone(fone))?.em ?? null;
  }

  // Todas as saídas de um login de uma vez, para as listas: consultar cliente por cliente parava o sistema com milhares deles.
  saidasDe(usuarioId) {
    const em = new Map(this.db.prepare("SELECT chave, em FROM nao_receber WHERE usuario_id = ?").all(usuarioId).map((l) => [l.chave, l.em]));
    return (fone) => em.get(chaveDoFone(fone)) ?? null;
  }

  aplicarSaidas() {
    if (!this.db.prepare("SELECT 1 FROM nao_receber LIMIT 1").get()) return;
    const pediu = `(usuario_id, ${CHAVE_DO_FONE}) IN (SELECT usuario_id, chave FROM nao_receber)`;
    this.db.exec(`UPDATE resgates SET status = 'cancelado', erro = '' WHERE status IN ('pendente', 'erro') AND ${pediu};
      UPDATE base_clientes SET status = 'cancelado', erro = '' WHERE status IN ('pendente', 'aguardando', 'enviado', 'erro') AND ${pediu}`);
  }

  // Este número recebeu alguma mensagem automática do login até esta data? Só assim um "SAIR" é sobre elas.
  recebeuAutomatica(usuarioId, fone, ate) {
    const em = (t) => `SELECT nome_do_cliente FROM (SELECT ${t === "resgates" ? "cliente" : "nome"} AS nome_do_cliente, fone, usuario_id, enviado_em FROM ${t}) WHERE usuario_id = ? AND ${CHAVE_DO_FONE} = ? AND enviado_em <= ? LIMIT 1`;
    for (const t of ["base_clientes", "resgates"]) {
      const l = this.db.prepare(em(t)).get(usuarioId, chaveDoFone(fone), ate);
      if (l) return { cliente: l.nome_do_cliente };
    }
    return null;
  }

  // A primeira resposta depois de cada mensagem automática, em até DIAS_DA_RESPOSTA dias: devolve o cliente e a tela de onde a
  // mensagem saiu, e anota, para o resto da conversa não contar de novo. Fora disso, null.
  anotarResposta(usuarioId, fone, em) {
    const desde = new Date(new Date(em).getTime() - DIAS_DA_RESPOSTA * 86_400_000).toISOString();
    const ultimo = (t) => this.db.prepare(`SELECT id, ${t === "resgates" ? "cliente" : "nome"} AS cliente, fone, enviado_em, respondeu_em FROM ${t}
      WHERE usuario_id = ? AND ${CHAVE_DO_FONE} = ? AND enviado_em BETWEEN ? AND ? ORDER BY enviado_em DESC LIMIT 1`).get(usuarioId, chaveDoFone(fone), desde, em);
    const [l] = ["base_clientes", "resgates"].map((tabela) => ({ tabela, ...ultimo(tabela) })).filter((x) => x.id).sort((a, b) => b.enviado_em.localeCompare(a.enviado_em));
    if (!l || (l.respondeu_em && l.respondeu_em >= l.enviado_em)) return null;
    this.db.prepare(`UPDATE ${l.tabela} SET respondeu_em = ? WHERE id = ?`).run(em, l.id);
    return { cliente: l.cliente, fone: l.fone, tela: l.tabela === "resgates" ? "resgate" : "clientes" };
  }

  enviouAutomaticas(usuarioId) {
    return ["resgates", "base_clientes"].some((t) => !!this.db.prepare(`SELECT 1 FROM ${t} WHERE usuario_id = ? AND enviado_em IS NOT NULL LIMIT 1`).get(usuarioId));
  }

  // Até quando as respostas dos clientes deste login já foram lidas.
  lidasAte(usuarioId) {
    return this.db.prepare("SELECT lidas_ate FROM whatsapp_conexoes WHERE usuario_id = ?").get(usuarioId)?.lidas_ate ?? null;
  }

  marcarLidasAte(usuarioId, em) {
    this.db.prepare("INSERT INTO whatsapp_conexoes (usuario_id, versao, lidas_ate) VALUES (?, 0, ?) ON CONFLICT (usuario_id) DO UPDATE SET lidas_ate = excluded.lidas_ate").run(usuarioId, em);
  }

  /* ---------- resgate ---------- */
  // A última cotação de cada cliente (usuário e telefone), quando ela tem mais dias que o escolhido pelo dono
  // (limiteDe devolve a data limite de cada usuário). Fica de fora quem está como Negativa (a situação da última cotação, como no Histórico) e quem já fechou: alguma cotação vendida ou um
  // contrato com o mesmo telefone. Cotações de antes dos logins não têm WhatsApp de quem enviar.
  // Último aceite de proposta de cada cliente ("login|telefone" -> data). Quem aceitou está em atendimento, mesmo antes de virar contrato.
  ultimosAceites() {
    const linhas = this.db.prepare(`SELECT json_extract(dados, '$.corretor.usuarioId') AS usuario_id, COALESCE(NULLIF(fone, ''), docs_fone) AS fone, MAX(aceito_em) AS em
      FROM propostas WHERE aceito_em IS NOT NULL GROUP BY 1, 2`).all();
    return new Map(linhas.filter((l) => l.usuario_id && l.fone).map((l) => [`${l.usuario_id}|${l.fone}`, l.em]));
  }

  // Com usuarioId, só os clientes desse login.
  clientesParaResgate(limiteDe, { usuarioId = "", aceites = this.ultimosAceites() } = {}) {
    const linhas = this.db.prepare(`SELECT c.usuario_id, c.fone, c.cliente, c.planos, c.criado_em FROM cotacoes c
      JOIN (SELECT usuario_id, fone, MAX(criado_em) AS ultima FROM cotacoes WHERE ${usuarioId ? "usuario_id = ?" : "usuario_id <> ''"} AND length(fone) >= 10 GROUP BY usuario_id, fone) u
        ON u.usuario_id = c.usuario_id AND u.fone = c.fone AND u.ultima = c.criado_em
      WHERE c.status <> 'Negativa'
        AND NOT EXISTS (SELECT 1 FROM cotacoes v WHERE v.usuario_id = c.usuario_id AND v.fone = c.fone AND v.status = 'Vendida')
        AND NOT EXISTS (SELECT 1 FROM contratos k WHERE k.usuario_id = c.usuario_id AND k.fone = c.fone)`).all(...(usuarioId ? [usuarioId] : []));
    const unicos = new Map(), limites = new Map();
    for (const l of linhas) {
      // Aceitou a proposta depois da última cotação: não é cliente parado.
      if ((aceites.get(`${l.usuario_id}|${l.fone}`) ?? "") >= l.criado_em) continue;
      if (!limites.has(l.usuario_id)) limites.set(l.usuario_id, limiteDe(l.usuario_id));
      if (l.criado_em >= limites.get(l.usuario_id)) continue;
      let planos = [];
      try { planos = JSON.parse(l.planos); } catch { /* lista inválida fica vazia */ }
      unicos.set(`${l.usuario_id}|${l.fone}`, { usuarioId: l.usuario_id, fone: l.fone, cliente: l.cliente, plano: planos[0]?.nome ?? "", cotacaoEm: l.criado_em });
    }
    return unicos;
  }

  // Põe na lista quem passou dos dias de cada corretor e tira o que ainda não foi enviado de quem cotou de novo,
  // fechou ou deixou de passar do limite (o corretor aumentou os dias). Quem já está na lista (enviado, com erro
  // ou cancelado) não entra outra vez.
  // Com usuarioId, só a lista desse login: é o que a tela dele precisa.
  coletarResgates(agoraIso = new Date().toISOString(), { usuarioId = "", aceites } = {}) {
    const agora = new Date(agoraIso).getTime(), so = usuarioId ? [usuarioId] : [];
    const clientes = this.clientesParaResgate((id) => new Date(agora - this.lerConfigResgate(id).dias * 86_400_000).toISOString(), { usuarioId, aceites });
    const incluir = this.db.prepare("INSERT OR IGNORE INTO resgates (id, usuario_id, fone, cliente, plano, cotacao_em, status, criado_em) VALUES (?,?,?,?,?,?,'pendente',?)");
    const atualizar = this.db.prepare("UPDATE resgates SET cliente = ?, plano = ?, cotacao_em = ? WHERE id = ?");
    const tirar = this.db.prepare("DELETE FROM resgates WHERE id = ?");
    let novos = 0;
    // Tudo numa gravação só: uma por cliente parava o sistema por segundos quando muitos entravam de uma vez.
    this.db.exec("BEGIN");
    try {
      const jaEstao = new Set();
      for (const r of this.db.prepare("SELECT id, usuario_id, fone, cliente, plano, cotacao_em, status FROM resgates" + (usuarioId ? " WHERE usuario_id = ?" : "")).all(...so)) {
        const chave = `${r.usuario_id}|${r.fone}`, c = clientes.get(chave);
        jaEstao.add(chave);
        if (r.status !== "pendente") continue;
        if (!c) tirar.run(r.id);
        // Cotou de novo (ou corrigiu o nome) e continua na fila: a mensagem sai com os dados da última cotação.
        else if (c.cliente !== r.cliente || c.plano !== r.plano || c.cotacaoEm !== r.cotacao_em) atualizar.run(c.cliente, c.plano, c.cotacaoEm, r.id);
      }
      for (const [chave, c] of clientes) if (!jaEstao.has(chave)) novos += incluir.run("r" + randomUUID(), c.usuarioId, c.fone, c.cliente, c.plano, c.cotacaoEm, agoraIso).changes;
      this.tirarResgatesSemCotacao(usuarioId);
      this.db.exec("COMMIT");
    } catch (e) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK");
      throw e;
    }
    return novos;
  }

  // Cliente que ficou sem nenhuma cotação (excluída no Histórico) sai da lista, a não ser que a mensagem já tenha
  // saído: o envio fica registrado.
  tirarResgatesSemCotacao(usuarioId = "") {
    this.db.prepare(`DELETE FROM resgates WHERE status NOT IN ('enviado', 'incerto')${usuarioId ? " AND usuario_id = ?" : ""}
      AND NOT EXISTS (SELECT 1 FROM cotacoes c WHERE c.usuario_id = resgates.usuario_id AND c.fone = resgates.fone)`).run(...(usuarioId ? [usuarioId] : []));
  }

  // Os logins com cotações ou com clientes nas filas, para refazer uma de cada vez.
  loginsDoResgate() {
    return this.db.prepare(`SELECT DISTINCT usuario_id AS id FROM cotacoes WHERE usuario_id <> '' UNION SELECT DISTINCT usuario_id FROM resgates
      UNION SELECT DISTINCT usuario_id FROM base_clientes`).all().map((l) => l.id);
  }

  // Quem recebeu a mensagem do Resgate e não comprou, com a data em que vai para a Base de Clientes: tantos dias depois da
  // mensagem ou, se for mais nova, da última cotação. Map id -> data.
  previsaoParaBase(usuarioId, aceites = this.ultimosAceites()) {
    const { baseDias } = this.lerConfigResgate(usuarioId);
    if (!baseDias) return new Map();
    const saiu = this.saidasDe(usuarioId);
    const linhas = this.db.prepare(`SELECT r.id, r.fone, r.enviado_em,
        (SELECT MAX(c.criado_em) FROM cotacoes c WHERE c.usuario_id = r.usuario_id AND c.fone = r.fone) AS cotacao
      FROM resgates r
      WHERE r.usuario_id = ? AND r.status = 'enviado' AND r.enviado_em IS NOT NULL AND r.base_em IS NULL
        AND NOT EXISTS (SELECT 1 FROM cotacoes v WHERE v.usuario_id = r.usuario_id AND v.fone = r.fone AND v.status = 'Vendida')
        AND NOT EXISTS (SELECT 1 FROM contratos k WHERE k.usuario_id = r.usuario_id AND k.fone = r.fone)
      ORDER BY r.enviado_em, r.id`).all(usuarioId);
    // Sem nenhuma cotação, ela foi excluída no Histórico: o cliente não vai para a base.
    // Quem aceitou a proposta depois da última cotação está em atendimento e também não vai.
    // Quem pediu para não receber também não.
    return new Map(linhas.filter((l) => l.cotacao && !saiu(l.fone) && (aceites.get(`${usuarioId}|${l.fone}`) ?? "") < l.cotacao)
      .map((l) => [l.id, new Date(new Date(l.cotacao > l.enviado_em ? l.cotacao : l.enviado_em).getTime() + baseDias * 86_400_000).toISOString()]));
  }

  // Passa do Resgate para a Base de Clientes quem completou os dias, e põe na fila da base quem já esperou os meses. Quem já
  // está na base não é cadastrado de novo: espera o mesmo prazo. O cancelado (pediu para não receber), o com erro e o a
  // conferir ficam como estão. Cada resgate passa uma vez só: quem for excluído da base não volta.
  levarResgatesParaBase(usuarioId, agoraIso = new Date().toISOString(), aceites = undefined) {
    const prontos = [...this.previsaoParaBase(usuarioId, aceites)].filter(([, em]) => em <= agoraIso).map(([id]) => id);
    if (prontos.length) {
      const levar = this.db.prepare(`INSERT INTO base_clientes (id, usuario_id, fone, nome, status, criado_em, resgate_em)
        SELECT ?, usuario_id, fone, cliente, 'aguardando', ?, ? FROM resgates WHERE id = ?
        ON CONFLICT (usuario_id, fone) DO UPDATE SET status = 'aguardando', resgate_em = excluded.resgate_em, tentativas = 0, erro = ''
        WHERE status IN ('pendente', 'enviado')`);
      const sair = this.db.prepare("UPDATE resgates SET base_em = ? WHERE id = ?");
      this.db.exec("BEGIN");
      try {
        for (const id of prontos) {
          // Na base com o número escrito de outro jeito (com ou sem o nono dígito): é o mesmo cliente, não entra de novo.
          const fone = this.db.prepare("SELECT fone FROM resgates WHERE id = ?").get(id).fone, naBase = this.baseClientePorFone(usuarioId, fone);
          if (naBase && naBase.fone !== fone) {
            this.db.prepare("UPDATE base_clientes SET status = 'aguardando', resgate_em = ?, tentativas = 0, erro = '' WHERE id = ? AND status IN ('pendente', 'enviado')").run(agoraIso, naBase.id);
          } else levar.run("b" + randomUUID(), agoraIso, agoraIso, id);
          sair.run(agoraIso, id);
        }
        this.db.exec("COMMIT");
      } catch (e) {
        this.db.exec("ROLLBACK");
        throw e;
      }
    }
    const { resgateMeses } = this.lerConfigBaseClientes(usuarioId);
    for (const c of this.db.prepare("SELECT id, resgate_em FROM base_clientes WHERE usuario_id = ? AND status = 'aguardando'").all(usuarioId)) {
      if (entraNaFilaEm(c.resgate_em, resgateMeses) <= agoraIso) this.marcarBaseCliente(c.id, { status: "pendente" });
    }
    return prontos.length;
  }

  // Quem já foi para a Base de Clientes sai da tela; a linha fica guardada para ele não entrar no Resgate outra vez.
  listarResgates(usuarioId) {
    return this.db.prepare("SELECT * FROM resgates WHERE usuario_id = ? AND base_em IS NULL ORDER BY cotacao_em DESC").all(usuarioId).map(linhaParaResgate);
  }

  obterResgate(id) {
    const l = this.db.prepare("SELECT * FROM resgates WHERE id = ?").get(id);
    return l ? linhaParaResgate(l) : null;
  }

  // O próximo a enviar: o cliente que está esperando há mais tempo.
  proximoResgate(usuarioId) {
    const l = this.db.prepare(`SELECT * FROM resgates WHERE usuario_id = ? AND status = 'pendente'
      AND ${CHAVE_DO_FONE} NOT IN (SELECT chave FROM nao_receber WHERE usuario_id = ?) ORDER BY cotacao_em, id LIMIT 1`).get(usuarioId, usuarioId);
    return l ? linhaParaResgate(l) : null;
  }

  // O envio incerto conta no limite do dia: a mensagem pode ter saído.
  contarResgatesEnviados(usuarioId, desdeIso) {
    return this.db.prepare("SELECT COUNT(*) AS n FROM resgates WHERE usuario_id = ? AND status IN ('enviado', 'incerto') AND enviado_em >= ?").get(usuarioId, desdeIso).n;
  }

  // Envios sem confirmação de um login, do mais antigo ao mais novo, feitos entre as duas datas. Vale para as duas filas.
  enviosIncertos(tabela, usuarioId, de, ate) {
    const ler = { resgates: linhaParaResgate, base_clientes: linhaParaBaseCliente }[tabela];
    return this.db.prepare(`SELECT * FROM ${tabela} WHERE usuario_id = ? AND status = 'incerto' AND enviado_em BETWEEN ? AND ? ORDER BY enviado_em`).all(usuarioId, de, ate).map(ler);
  }

  marcarResgate(id, { status, enviadoEm = null, tentativas, erro = "", mensagem }) {
    const atual = this.obterResgate(id);
    if (!atual) return null;
    this.db.prepare("UPDATE resgates SET status = ?, enviado_em = ?, tentativas = ?, erro = ?, mensagem = ? WHERE id = ?")
      .run(status, enviadoEm, tentativas ?? atual.tentativas, erro, mensagem ?? atual.mensagem, id);
    return this.obterResgate(id);
  }

  versaoWhatsApp(usuarioId) {
    return this.db.prepare("SELECT versao FROM whatsapp_conexoes WHERE usuario_id = ?").get(String(usuarioId ?? ""))?.versao ?? 0;
  }

  novaVersaoWhatsApp(usuarioId) {
    this.db.prepare("INSERT INTO whatsapp_conexoes (usuario_id, versao) VALUES (?, 1) ON CONFLICT (usuario_id) DO UPDATE SET versao = versao + 1").run(String(usuarioId ?? ""));
    return this.versaoWhatsApp(usuarioId);
  }

  lerConfigResgate(usuarioId) {
    const l = this.db.prepare("SELECT * FROM resgate_config WHERE usuario_id = ?").get(usuarioId);
    return {
      ativo: l ? !!l.ativo : true, mensagem: l?.mensagem ?? "", dias: l?.dias ?? DIAS_RESGATE_PADRAO,
      limite: l?.limite_dia ?? LIMITE_RESGATE_PADRAO, intervaloMin: l?.intervalo_min ?? INTERVALO_RESGATE_PADRAO.min, intervaloMax: l?.intervalo_max ?? INTERVALO_RESGATE_PADRAO.max,
      baseDias: l?.base_dias ?? BASE_DIAS_PADRAO, avisarSair: !!l?.avisar_sair,
    };
  }

  gravarConfigResgate(usuarioId, { ativo, mensagem, dias, limite, intervaloMin, intervaloMax, baseDias, avisarSair }) {
    const atual = this.lerConfigResgate(usuarioId);
    this.db.prepare(`INSERT INTO resgate_config (usuario_id, ativo, mensagem, dias, limite_dia, intervalo_min, intervalo_max, base_dias, avisar_sair) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (usuario_id) DO UPDATE SET ativo = excluded.ativo, mensagem = excluded.mensagem, dias = excluded.dias,
        limite_dia = excluded.limite_dia, intervalo_min = excluded.intervalo_min, intervalo_max = excluded.intervalo_max, base_dias = excluded.base_dias, avisar_sair = excluded.avisar_sair`)
      .run(usuarioId, (ativo ?? atual.ativo) ? 1 : 0, mensagem ?? atual.mensagem, dias ?? atual.dias,
        limite ?? atual.limite, intervaloMin ?? atual.intervaloMin, intervaloMax ?? atual.intervaloMax, baseDias ?? atual.baseDias, (avisarSair ?? atual.avisarSair) ? 1 : 0);
    return this.lerConfigResgate(usuarioId);
  }

  /* ---------- base de clientes ---------- */
  listarBaseClientes(usuarioId) {
    return this.db.prepare("SELECT * FROM base_clientes WHERE usuario_id = ? ORDER BY criado_em DESC, rowid DESC").all(usuarioId).map(linhaParaBaseCliente);
  }

  obterBaseCliente(id) {
    const l = this.db.prepare("SELECT * FROM base_clientes WHERE id = ?").get(id);
    return l ? linhaParaBaseCliente(l) : null;
  }

  // Reconhece o número com ou sem o nono dígito; havendo os dois na base, vale o igual.
  baseClientePorFone(usuarioId, fone, menosId = "") {
    const l = this.db.prepare(`SELECT * FROM base_clientes WHERE usuario_id = ? AND ${CHAVE_DO_FONE} = ? AND id <> ? ORDER BY fone = ? DESC, criado_em LIMIT 1`).get(usuarioId, chaveDoFone(fone), menosId, fone);
    return l ? linhaParaBaseCliente(l) : null;
  }

  criarBaseCliente({ usuarioId, cliente, fone }) {
    const id = "b" + randomUUID();
    this.db.prepare("INSERT INTO base_clientes (id, usuario_id, fone, nome, criado_em) VALUES (?,?,?,?,?)").run(id, usuarioId, fone, cliente, new Date().toISOString());
    return this.obterBaseCliente(id);
  }

  // Todos ou nenhum: inclui os novos e atualiza nome e telefone de quem já está (ver planejarImportacao). A situação e o
  // último envio de quem já estava não mudam: atualizar não faz a mensagem sair de novo.
  importarBaseClientes(usuarioId, clientes) {
    const { novos, nomes, fones } = planejarImportacao(this.listarBaseClientes(usuarioId), clientes);
    const agora = new Date().toISOString();
    const incluir = this.db.prepare("INSERT INTO base_clientes (id, usuario_id, fone, nome, criado_em) VALUES (?,?,?,?,?)");
    this.db.exec("BEGIN");
    try {
      for (const c of novos) incluir.run("b" + randomUUID(), usuarioId, c.fone, c.cliente, agora);
      for (const c of [...nomes, ...fones]) this.editarBaseCliente(c.id, c);
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
    return { novos: novos.length, atualizados: nomes.length + fones.length };
  }

  editarBaseCliente(id, { cliente, fone }) {
    this.db.prepare("UPDATE base_clientes SET nome = ?, fone = ? WHERE id = ?").run(cliente, fone, id);
    return this.obterBaseCliente(id);
  }

  excluirBaseCliente(id) {
    return this.db.prepare("DELETE FROM base_clientes WHERE id = ?").run(id).changes > 0;
  }

  // Cada cliente com o resultado da mensagem (ver resultado-clientes.js), só com as cotações e os contratos deste login.
  comResultado(usuarioId, clientes, agora = new Date()) {
    const { cotacoes, contratos } = this.vendasPorFone(usuarioId, "base_clientes");
    const { repetirMeses, prazoDias, resgateMeses } = this.lerConfigBaseClientes(usuarioId);
    return clientes.map((c) => {
      const resultado = resultadoDoCliente(c, cotacoes.get(chaveDoFone(c.fone)) ?? [], contratos.get(chaveDoFone(c.fone)) ?? [], agora, prazoDias);
      const repete = c.status === "enviado" && resultado.tipo === "sem_retorno";
      return { ...c, resultado, naoRecebe: naoRecebe(resultado), proximaEm: repete ? proximaMensagem(c.enviadoEm, repetirMeses) : c.status === "aguardando" ? entraNaFilaEm(c.resgateEm, resgateMeses) : null };
    });
  }

  // Cotações e contratos do próprio login, por telefone (ver chaveDoFone), só de quem está na tabela (base_clientes ou resgates).
  vendasPorFone(usuarioId, tabela) {
    const porFone = (linhas) => { const m = new Map(); for (const l of linhas) { const k = chaveDoFone(l.fone); if (!m.has(k)) m.set(k, []); m.get(k).push(l); } return m; };
    const daLista = `usuario_id = ? AND ${CHAVE_DO_FONE} IN (SELECT ${CHAVE_DO_FONE} FROM ${tabela} WHERE usuario_id = ?)`;
    return {
      cotacoes: porFone(this.db.prepare(`SELECT id, fone, criado_em AS criadoEm, status, planos FROM cotacoes WHERE ${daLista} ORDER BY criado_em, rowid`).all(usuarioId, usuarioId)
        .map((c) => ({ ...c, plano: JSON.parse(c.planos)[0]?.nome ?? "" }))),
      contratos: porFone(this.db.prepare(`SELECT fone, criado_em AS criadoEm, plano FROM contratos WHERE ${daLista} ORDER BY criado_em, rowid`).all(usuarioId, usuarioId)),
    };
  }

  // Retorno das mensagens automáticas (Início e Kanban): a data de cada envio e o que aconteceu depois, sem nome
  // nem telefone. O prazo para a cotação contar como resultado é o da Base de Clientes.
  retornoDasMensagens(usuarioId, tabela, agora = new Date()) {
    const { prazoDias } = this.lerConfigBaseClientes(usuarioId), { cotacoes, contratos } = this.vendasPorFone(usuarioId, tabela);
    const daBase = tabela === "base_clientes";
    return this.db.prepare(`SELECT * FROM ${tabela} WHERE usuario_id = ? AND enviado_em IS NOT NULL AND status <> 'incerto' ORDER BY enviado_em`).all(usuarioId).map((l) => ({
      enviadoEm: l.enviado_em,
      resultado: resultadoDoCliente({ enviadoEm: l.enviado_em, cotouEm: daBase ? l.cotou_em : null }, cotacoes.get(chaveDoFone(l.fone)) ?? [], contratos.get(chaveDoFone(l.fone)) ?? [], agora, prazoDias).tipo,
    }));
  }

  // O próximo a enviar: na fila, quem foi cadastrado primeiro, sem quem já está em negociação ou comprou. Com a fila vazia,
  // quem está sem retorno há mais tempo e já passou do prazo de repetir.
  proximoBaseCliente(usuarioId, agora = new Date()) {
    const buscar = (status, ordem) => this.comResultado(usuarioId,
      this.db.prepare(`SELECT * FROM base_clientes WHERE usuario_id = ? AND status = ?
        AND ${CHAVE_DO_FONE} NOT IN (SELECT chave FROM nao_receber WHERE usuario_id = ?) ORDER BY ${ordem}, rowid`).all(usuarioId, status, usuarioId).map(linhaParaBaseCliente), agora);
    const naFila = buscar("pendente", "criado_em").find((c) => !c.naoRecebe);
    if (naFila) return naFila;
    const repetir = buscar("enviado", "enviado_em").find((c) => c.proximaEm && c.proximaEm <= agora.toISOString());
    return repetir ? { ...repetir, tentativas: 0 } : null;
  }

  // Cotação feita com outro telefone, marcada à mão; null desmarca.
  marcarCotou(id, em) {
    this.db.prepare("UPDATE base_clientes SET cotou_em = ? WHERE id = ?").run(em, id);
    return this.obterBaseCliente(id);
  }

  // Conta pela data do último envio, e não pela situação: quem volta para a fila continua no limite do dia.
  contarBaseClientesEnviados(usuarioId, desdeIso) {
    return this.db.prepare("SELECT COUNT(*) AS n FROM base_clientes WHERE usuario_id = ? AND enviado_em >= ?").get(usuarioId, desdeIso).n;
  }

  // Sem enviadoEm, a data do último envio fica como está.
  marcarBaseCliente(id, { status, enviadoEm, tentativas, erro = "", mensagem }) {
    const atual = this.obterBaseCliente(id);
    if (!atual) return null;
    this.db.prepare("UPDATE base_clientes SET status = ?, enviado_em = ?, tentativas = ?, erro = ?, mensagem = ? WHERE id = ?")
      .run(status, enviadoEm === undefined ? atual.enviadoEm : enviadoEm, tentativas ?? atual.tentativas, erro, mensagem ?? atual.mensagem, id);
    return this.obterBaseCliente(id);
  }

  // Mensagem nova para quem recebeu a anterior e não cotou. Cancelados, com erro e a conferir ficam como estão.
  reenviarBaseClientes(usuarioId, agora = new Date()) {
    const semRetorno = this.comResultado(usuarioId, this.listarBaseClientes(usuarioId).filter((c) => c.status === "enviado"), agora).filter((c) => c.resultado.tipo === "sem_retorno");
    const voltar = this.db.prepare("UPDATE base_clientes SET status = 'pendente', tentativas = 0, erro = '' WHERE id = ?");
    this.db.exec("BEGIN");
    try {
      for (const c of semRetorno) voltar.run(c.id);
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
    return semRetorno.length;
  }

  lerConfigBaseClientes(usuarioId) {
    const l = this.db.prepare("SELECT * FROM base_clientes_config WHERE usuario_id = ?").get(usuarioId);
    return {
      ativo: !!l?.ativo, mensagem: l?.mensagem ?? "", limite: l?.limite_dia ?? LIMITE_RESGATE_PADRAO,
      intervaloMin: l?.intervalo_min ?? INTERVALO_RESGATE_PADRAO.min, intervaloMax: l?.intervalo_max ?? INTERVALO_RESGATE_PADRAO.max,
      repetirMeses: l?.repetir_meses ?? REPETIR_MESES_PADRAO, prazoDias: l?.prazo_dias ?? PRAZO_RESULTADO_PADRAO,
      resgateMeses: l?.resgate_meses ?? RESGATE_MESES_PADRAO, avisarSair: !!l?.avisar_sair,
    };
  }

  gravarConfigBaseClientes(usuarioId, { ativo, mensagem, limite, intervaloMin, intervaloMax, repetirMeses, prazoDias, resgateMeses, avisarSair }) {
    const atual = this.lerConfigBaseClientes(usuarioId);
    this.db.prepare(`INSERT INTO base_clientes_config (usuario_id, ativo, mensagem, limite_dia, intervalo_min, intervalo_max, repetir_meses, prazo_dias, resgate_meses, avisar_sair) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (usuario_id) DO UPDATE SET ativo = excluded.ativo, mensagem = excluded.mensagem, limite_dia = excluded.limite_dia,
        intervalo_min = excluded.intervalo_min, intervalo_max = excluded.intervalo_max, repetir_meses = excluded.repetir_meses, prazo_dias = excluded.prazo_dias,
        resgate_meses = excluded.resgate_meses, avisar_sair = excluded.avisar_sair`)
      .run(usuarioId, (ativo ?? atual.ativo) ? 1 : 0, mensagem ?? atual.mensagem, limite ?? atual.limite, intervaloMin ?? atual.intervaloMin, intervaloMax ?? atual.intervaloMax, repetirMeses ?? atual.repetirMeses, prazoDias ?? atual.prazoDias, resgateMeses ?? atual.resgateMeses, (avisarSair ?? atual.avisarSair) ? 1 : 0);
    return this.lerConfigBaseClientes(usuarioId);
  }

  /* ---------- contratos vendidos ---------- */
  listarContratos({ usuarioId } = {}) {
    const sql = `SELECT * FROM contratos ${usuarioId !== undefined ? "WHERE usuario_id = ?" : ""} ORDER BY ativacao DESC, criado_em DESC`;
    return this.db.prepare(sql).all(...(usuarioId !== undefined ? [usuarioId] : [])).map(linhaParaContrato);
  }

  // De todos os logins, só o que o aviso de aniversário precisa (ver aniversarios.js).
  ativacoesDosContratos() {
    return this.db.prepare("SELECT id, usuario_id AS usuarioId, nome, plano, ativacao FROM contratos WHERE usuario_id <> ''").all();
  }

  obterContrato(id) {
    const l = this.db.prepare("SELECT * FROM contratos WHERE id = ?").get(id);
    return l ? linhaParaContrato(l) : null;
  }

  criarContrato(c) {
    const id = randomBytes(9).toString("base64url");
    this.db.prepare("INSERT INTO contratos (id, usuario_id, nome, fone, email, plano, valor, ativacao, criado_em) VALUES (?,?,?,?,?,?,?,?,?)")
      .run(id, c.usuarioId ?? "", c.nome, c.fone, c.email ?? "", c.plano, c.valor, c.ativacao, new Date().toISOString());
    return this.obterContrato(id);
  }

  // Mudar a data de ativação refaz o aviso: o contato volta a ficar pendente.
  gravarContrato(id, c) {
    const antes = this.obterContrato(id);
    if (!antes) return null;
    this.db.prepare("UPDATE contratos SET nome = ?, fone = ?, email = ?, plano = ?, valor = ?, ativacao = ?, contato_em = ? WHERE id = ?")
      .run(c.nome, c.fone, c.email ?? "", c.plano, c.valor, c.ativacao, antes.ativacao === c.ativacao ? antes.contatoEm : null, id);
    return this.obterContrato(id);
  }

  marcarContato(id, feito) {
    this.db.prepare("UPDATE contratos SET contato_em = ? WHERE id = ?").run(feito ? new Date().toISOString() : null, id);
    return this.obterContrato(id);
  }

  // O contrato e os documentos dele saem juntos: nunca fica documento sem contrato no banco. A cotação e o aceite
  // que geraram o contrato deixam de apontar para ele, e a cotação que estava Vendida volta para Em Negociação
  // (sem contrato, a venda não existe mais). Saindo de Vendida pelo Histórico, mudarStatus grava em seguida a situação escolhida.
  // Tudo vai para a lixeira, com os documentos, de onde volta em até 30 dias.
  excluirContrato(id, autor = "") {
    const c = this.db.prepare("SELECT * FROM contratos WHERE id = ?").get(id);
    let apagou = false;
    this.db.exec("BEGIN");
    try {
      if (c) {
        const naLixeira = this.porNaLixeira({
          usuarioId: c.usuario_id, tipo: "contrato", titulo: c.nome, detalhe: `${c.plano} · ativação em ${c.ativacao.split("-").reverse().join("/")}`, autor,
          dados: {
            contratos: [c], vendidas: this.db.prepare("SELECT id FROM cotacoes WHERE contrato_id = ? AND status = 'Vendida'").all(id).map((l) => l.id),
            aceites: this.db.prepare("SELECT token FROM propostas WHERE contrato_id = ?").all(id).map((l) => l.token),
          },
        });
        this.db.prepare(`INSERT INTO lixeira_arquivos (id, lixeira_id, nome, tipo, tamanho, dados, arquivo, criado_em)
          SELECT id, ?, nome, tipo, tamanho, dados, arquivo, criado_em FROM contratos_arquivos WHERE contrato_id = ? ORDER BY criado_em, rowid`).run(naLixeira, id);
        this.db.prepare("DELETE FROM contratos_arquivos WHERE contrato_id = ?").run(id);
      }
      this.db.prepare("UPDATE cotacoes SET status = CASE status WHEN 'Vendida' THEN 'Em Negociação' ELSE status END, contrato_id = NULL WHERE contrato_id = ?").run(id);
      this.db.prepare("UPDATE propostas SET contrato_id = NULL WHERE contrato_id = ?").run(id);
      apagou = this.db.prepare("DELETE FROM contratos WHERE id = ?").run(id).changes > 0;
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
    this.liberarEspaco();
    return apagou;
  }

  // Devolve ao disco o espaço do que foi apagado, no banco e na pasta dos documentos.
  liberarEspaco() {
    this.apagarDocumentosExcluidos();
    this.db.exec("PRAGMA incremental_vacuum");
  }

  // Lista sem o conteúdo: só o que a tela mostra.
  arquivosDosContratos(ids) {
    const porContrato = new Map(ids.map((id) => [id, []]));
    if (!ids.length) return porContrato;
    const linhas = this.db.prepare(`SELECT id, contrato_id, nome, tipo, tamanho, criado_em FROM contratos_arquivos WHERE contrato_id IN (${ids.map(() => "?").join(",")}) ORDER BY criado_em, rowid`).all(...ids);
    for (const l of linhas) porContrato.get(l.contrato_id)?.push({ id: l.id, nome: l.nome, tipo: l.tipo, tamanho: l.tamanho, criadoEm: l.criado_em });
    return porContrato;
  }

  guardarArquivoDoContrato(contratoId, { nome, tipo, dados }) {
    const id = randomBytes(9).toString("base64url");
    this.gravarDocumento("contratos_arquivos", id, dados, (arquivo) => this.db.prepare("INSERT INTO contratos_arquivos (id, contrato_id, nome, tipo, tamanho, dados, arquivo, criado_em) VALUES (?,?,?,?,?,x'',?,?)")
      .run(id, contratoId, nome, tipo, dados.length, arquivo, new Date().toISOString()));
    return this.arquivosDosContratos([contratoId]).get(contratoId).find((a) => a.id === id);
  }

  // Quantos documentos o contrato tem e quanto ocupam, para o limite do envio.
  tamanhoDosArquivosDoContrato(contratoId) {
    return this.db.prepare("SELECT COUNT(*) AS quantos, COALESCE(SUM(tamanho), 0) AS bytes FROM contratos_arquivos WHERE contrato_id = ?").get(contratoId);
  }

  lerArquivoDoContrato(contratoId, id) {
    return this.lerDocumento(this.db.prepare("SELECT nome, tipo, dados, arquivo FROM contratos_arquivos WHERE contrato_id = ? AND id = ?").get(contratoId, id));
  }

  excluirArquivoDoContrato(contratoId, id) {
    const apagou = this.excluirDocumentos("contratos_arquivos", "contrato_id = ? AND id = ?", contratoId, id);
    if (apagou) this.liberarEspaco();
    return apagou;
  }

  /* ---------- financeiro: corretoras e regras de comissão ---------- */
  // Com usuarioId, só as corretoras daquele login.
  listarCorretoras({ usuarioId } = {}) {
    const regras = this.db.prepare("SELECT * FROM comissao_regras ORDER BY ordem, rowid").all().map(linhaParaRegra);
    const linhas = usuarioId === undefined
      ? this.db.prepare("SELECT * FROM comissao_corretoras ORDER BY nome").all()
      : this.db.prepare("SELECT * FROM comissao_corretoras WHERE usuario_id = ? ORDER BY nome").all(usuarioId);
    return linhas.map((c) => ({ id: c.id, usuarioId: c.usuario_id, nome: c.nome, regras: regras.filter((r) => r.corretoraId === c.id) }));
  }

  obterCorretora(id) {
    const c = this.db.prepare("SELECT * FROM comissao_corretoras WHERE id = ?").get(id);
    if (!c) return null;
    const regras = this.db.prepare("SELECT * FROM comissao_regras WHERE corretora_id = ? ORDER BY ordem, rowid").all(id).map(linhaParaRegra);
    return { id: c.id, usuarioId: c.usuario_id, nome: c.nome, regras };
  }

  corretoraComNome(nome, outraQue = null, usuarioId = "") {
    const l = this.db.prepare("SELECT id FROM comissao_corretoras WHERE nome = ? AND usuario_id = ?").get(nome, usuarioId);
    return l && l.id !== outraQue ? l.id : null;
  }

  criarCorretora(nome, usuarioId = "") {
    const id = randomBytes(9).toString("base64url");
    this.db.prepare("INSERT INTO comissao_corretoras (id, usuario_id, nome, criado_em) VALUES (?, ?, ?, ?)").run(id, usuarioId, nome, new Date().toISOString());
    return this.obterCorretora(id);
  }

  // As corretoras de antes da separação por login não têm dono: ficam com o administrador que abrir o
  // Financeiro primeiro. Uma de mesmo nome que ele já tenha mantém o dono vazio, para não colidir.
  assumirCorretorasSemDono(usuarioId) {
    if (!usuarioId) return 0;
    return this.db.prepare(`UPDATE comissao_corretoras SET usuario_id = ? WHERE usuario_id = '' AND NOT EXISTS (
        SELECT 1 FROM comissao_corretoras o WHERE o.usuario_id = ? AND o.nome = comissao_corretoras.nome)`).run(usuarioId, usuarioId).changes;
  }

  renomearCorretora(id, nome) {
    return this.db.prepare("UPDATE comissao_corretoras SET nome = ? WHERE id = ?").run(nome, id).changes > 0 ? this.obterCorretora(id) : null;
  }

  // Os contratos que usavam estas regras ficam sem regra, mas o que já foi pago continua registrado neles.
  tirarRegrasDosContratos(ids) {
    const gravar = this.db.prepare("UPDATE contratos SET regra_id = NULL, comissao_ajustes = ? WHERE id = ?");
    for (const regraId of ids) {
      for (const l of this.db.prepare("SELECT id, comissao_ajustes FROM contratos WHERE regra_id = ?").all(regraId)) {
        const pagos = soOsPagos(l.comissao_ajustes ? JSON.parse(l.comissao_ajustes) : {});
        gravar.run(Object.keys(pagos).length ? JSON.stringify(pagos) : "", l.id);
      }
    }
  }

  // As regras saem junto, e os contratos que usavam alguma delas ficam sem regra.
  excluirCorretora(id) {
    let apagou = false;
    this.db.exec("BEGIN");
    try {
      this.tirarRegrasDosContratos(this.db.prepare("SELECT id FROM comissao_regras WHERE corretora_id = ?").all(id).map((r) => r.id));
      this.db.prepare("DELETE FROM comissao_regras WHERE corretora_id = ?").run(id);
      apagou = this.db.prepare("DELETE FROM comissao_corretoras WHERE id = ?").run(id).changes > 0;
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
    return apagou;
  }

  obterRegra(id) {
    const l = this.db.prepare("SELECT * FROM comissao_regras WHERE id = ?").get(id);
    return l ? linhaParaRegra(l) : null;
  }

  // Várias regras de uma vez (a mesma regra para vários planos), na ordem informada, depois das que já existem.
  criarRegras(corretoraId, regras) {
    const inicio = (this.db.prepare("SELECT MAX(ordem) AS m FROM comissao_regras WHERE corretora_id = ?").get(corretoraId).m ?? 0) + 1;
    const inserir = this.db.prepare("INSERT INTO comissao_regras (id, corretora_id, nome, segmento, angariacao, parcelas, vitalicio, observacao, ordem, criado_em) VALUES (?,?,?,?,?,?,?,?,?,?)");
    const ids = [];
    this.db.exec("BEGIN");
    try {
      regras.forEach((r, i) => {
        const id = randomBytes(9).toString("base64url");
        inserir.run(id, corretoraId, r.nome, r.segmento, r.angariacao, JSON.stringify(r.parcelas), r.vitalicio ?? 0, r.observacao ?? "", inicio + i, new Date().toISOString());
        ids.push(id);
      });
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
    return ids.map((id) => this.obterRegra(id));
  }

  gravarRegra(id, r) {
    const ok = this.db.prepare("UPDATE comissao_regras SET nome = ?, segmento = ?, angariacao = ?, parcelas = ?, vitalicio = ?, observacao = ? WHERE id = ?")
      .run(r.nome, r.segmento, r.angariacao, JSON.stringify(r.parcelas), r.vitalicio ?? 0, r.observacao ?? "", id).changes > 0;
    return ok ? this.obterRegra(id) : null;
  }

  excluirRegra(id) {
    this.db.exec("BEGIN");
    try {
      this.tirarRegrasDosContratos([id]);
      const apagou = this.db.prepare("DELETE FROM comissao_regras WHERE id = ?").run(id).changes > 0;
      this.db.exec("COMMIT");
      return apagou;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  // Trocar a regra refaz só o que falta receber: os pagamentos já feitos ficam no contrato.
  // fim: data do cancelamento do contrato (null: ativo); sem informar, fica como está.
  definirComissaoDoContrato(id, regraId, ajustes = {}, fim) {
    const c = this.obterContrato(id), r = regraId ? this.obterRegra(regraId) : null;
    if (!c) return null;
    const regra = r && { ...r, corretora: this.obterCorretora(r.corretoraId)?.nome ?? "" };
    const trocou = (c.regraId ?? null) !== (regraId || null), antes = trocou ? soOsPagos(c.ajustes) : c.ajustes;
    const novos = comRecibos({ valor: c.valor, ativacao: c.ativacao, comissaoFim: fim === undefined ? c.comissaoFim : fim, ajustes: trocou ? { ...ajustes, ...antes } : ajustes }, regra, antes);
    const json = Object.keys(novos).length ? JSON.stringify(novos) : "";
    this.db.prepare("UPDATE contratos SET regra_id = ?, comissao_ajustes = ?, comissao_fim = ? WHERE id = ?").run(regraId, json, fim === undefined ? c.comissaoFim : fim, id);
    return this.obterContrato(id);
  }

  // Pagamentos do relatório da corretora: [{ contratoId, chave, valor, base, data }]. O recibo guarda o que foi pago de fato,
  // mesmo que a regra calcule outro valor. O que já estava pago não muda. Devolve quantos foram marcados.
  marcarPagamentos(pagamentos) {
    const gravar = this.db.prepare("UPDATE contratos SET comissao_ajustes = ? WHERE id = ?");
    let marcados = 0;
    this.db.exec("BEGIN");
    try {
      for (const p of pagamentos) {
        const c = this.obterContrato(p.contratoId), r = c?.regraId ? this.obterRegra(c.regraId) : null;
        if (!r || c.ajustes[p.chave]?.pago) continue;
        const recibo = { percentual: Math.round(p.valor / p.base * 10000) / 100, data: p.data, base: p.base, valor: p.valor, corretoraId: r.corretoraId, corretora: this.obterCorretora(r.corretoraId)?.nome ?? "" };
        gravar.run(JSON.stringify({ ...c.ajustes, [p.chave]: { pago: true, recibo } }), c.id);
        marcados++;
      }
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
    return marcados;
  }

  /* ---------- páginas públicas das propostas ---------- */
  // Guarda uma cópia da proposta: mudar o plano depois não altera o que o cliente já recebeu.
  // A mesma proposta para o mesmo número reaproveita o mesmo link. O número entra na chave para o aceite
  // de um cliente nunca aparecer em nome de outro com os mesmos dados.
  // Exclui as propostas não aceitas com mais de 30 dias. Devolve quantas saíram.
  apagarPropostasVencidas(agora = new Date()) {
    const n = this.db.prepare("DELETE FROM propostas WHERE aceito_em IS NULL AND contrato_id IS NULL AND criado_em < ?").run(limiteDaValidade(agora)).changes;
    if (n) this.db.exec("DELETE FROM propostas_cotacoes WHERE token NOT IN (SELECT token FROM propostas)");
    return n;
  }

  // Os links de vários planos numa gravação só: ou saem todos, ou nenhum, e o disco é usado uma vez em vez de
  // várias por plano. Devolve os tokens na ordem das propostas.
  salvarPropostas(lista, fone = "", cotacaoId = null) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const tokens = lista.map((dados) => {
        const token = this.salvarProposta(dados, fone);
        if (cotacaoId) this.ligarPropostaACotacao(token, cotacaoId);
        return token;
      });
      this.db.exec("COMMIT");
      return tokens;
    } catch (e) {
      // Num erro de disco o próprio SQLite já desfaz: outro ROLLBACK esconderia o motivo verdadeiro.
      if (this.db.isTransaction) this.db.exec("ROLLBACK");
      throw e;
    }
  }

  salvarProposta(dados, fone = "") {
    // Uma proposta igual, mas vencida, não é reaproveitada: sai antes, e o cliente recebe um link novo.
    this.apagarPropostasVencidas();
    const json = JSON.stringify(dados);
    // A mesma proposta (mesmo cliente, plano, vidas e preços) usa o mesmo link enquanto ele valer, mesmo reaberta
    // pelo histórico em outro dia: a data da cotação fica fora da conta. Vencido, ele já saiu acima e vem um novo.
    const { data: _data, ...semData } = dados ?? {};
    const chave = createHash("sha256").update(`${fone}\n${JSON.stringify(semData)}`).digest("hex");
    const existente = this.db.prepare("SELECT token FROM propostas WHERE chave = ?").get(chave);
    if (existente) return existente.token;
    const nome = nomeNoLink(dados?.plano?.nome, this.db.prepare("SELECT nome FROM planos").all().map((l) => l.nome));
    const usado = this.db.prepare("SELECT 1 FROM propostas WHERE token = ?");
    let token;
    do token = `${codigoCurto()}-${nome}`; while (usado.get(token));
    this.db.prepare("INSERT INTO propostas (token, chave, dados, criado_em, fone) VALUES (?, ?, ?, ?, ?)").run(token, chave, json, new Date().toISOString(), fone);
    return token;
  }

  // Vencida e não aceita conta como inexistente, mesmo antes da limpeza de hora em hora.
  obterProposta(token) {
    const l = this.db.prepare("SELECT * FROM propostas WHERE token = ?").get(token);
    if (l && !l.aceito_em && !l.contrato_id && l.criado_em < limiteDaValidade()) return null;
    return l ? linhaParaProposta(l) : null;
  }

  // O cliente está com a proposta aberta. Devolve true quando é caso de avisar o corretor: um aviso por visita do cliente,
  // mesmo que ele abra os links de vários planos ou recarregue a página. A visita acaba depois de HORAS_DA_VISITA sem abrir nada.
  verProposta(token, agora = new Date()) {
    const p = this.obterProposta(token);
    if (!p || p.aceitoEm) return false;
    const dono = p.dados.corretor?.usuarioId ?? "";
    const ultima = this.db.prepare(`SELECT MAX(vista_em) AS em FROM propostas WHERE token = ? OR (fone <> '' AND fone = ? AND COALESCE(json_extract(dados, '$.corretor.usuarioId'), '') = ?)`).get(token, p.fone, dono).em;
    this.db.prepare("UPDATE propostas SET vista_em = ? WHERE token = ?").run(agora.toISOString(), token);
    return !ultima || agora.getTime() - new Date(ultima).getTime() >= HORAS_DA_VISITA * 3_600_000;
  }

  // Só o primeiro aceite vale: repetir o envio do formulário não muda a escolha já registrada.
  // A cotação de onde o link saiu passa de Enviada para Em Negociação. Sem telefone na proposta (links antigos), o
  // informado no aceite passa a ser o acesso aos documentos.
  aceitarProposta(token, acomodacao, valor, { fone = "", ip = "", agente = "" } = {}) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const l = this.db.prepare("SELECT dados FROM propostas WHERE token = ? AND aceito_em IS NULL").get(token);
      if (l) {
        this.db.prepare(`UPDATE propostas SET aceito_em = ?, acomodacao = ?, valor = ?, aceite_fone = ?, aceite_ip = ?, aceite_agente = ?, aceite_resumo = ?,
            docs_fone = CASE WHEN fone = '' AND docs_fone = '' THEN ? ELSE docs_fone END WHERE token = ?`)
          .run(new Date().toISOString(), acomodacao, valor, fone, ip, String(agente ?? "").slice(0, 300), resumoDaProposta(l.dados), fone, token);
        this.db.prepare("UPDATE cotacoes SET status = 'Em Negociação' WHERE status = 'Enviada' AND id IN (SELECT cotacao_id FROM propostas_cotacoes WHERE token = ?)").run(token);
      }
      this.db.exec("COMMIT");
    } catch (e) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK");
      throw e;
    }
    return this.obterProposta(token);
  }

  listarAceites() {
    return this.db.prepare("SELECT * FROM propostas WHERE aceito_em IS NOT NULL ORDER BY aceito_em DESC").all().map(linhaParaProposta);
  }

  // O aceite e os documentos que o cliente enviou vão juntos para a lixeira, de onde voltam em até 30 dias.
  excluirAceite(token, autor = "") {
    const p = this.db.prepare("SELECT * FROM propostas WHERE token = ? AND aceito_em IS NOT NULL").get(token);
    if (!p) return false;
    this.db.exec("BEGIN");
    try {
      const dados = JSON.parse(p.dados);
      const naLixeira = this.porNaLixeira({
        usuarioId: dados.corretor?.usuarioId ?? "", tipo: "aceite", titulo: dados.cliente || "Sem nome", detalhe: `${dados.plano?.nome ?? ""} · aceito em ${diaEmTexto(p.aceito_em)}`, autor,
        dados: { propostas: [p], propostas_cotacoes: this.db.prepare("SELECT * FROM propostas_cotacoes WHERE token = ?").all(token) },
      });
      this.db.prepare(`INSERT INTO lixeira_arquivos (id, lixeira_id, documento, nome, tipo, tamanho, dados, arquivo, criado_em)
        SELECT id, ?, documento, nome, tipo, tamanho, dados, arquivo, criado_em FROM propostas_arquivos WHERE token = ? ORDER BY criado_em, rowid`).run(naLixeira, token);
      this.db.prepare("DELETE FROM propostas_arquivos WHERE token = ?").run(token);
      this.db.prepare("DELETE FROM propostas WHERE token = ?").run(token);
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
    return true;
  }

  /* ---------- documentos enviados pelo cliente ---------- */
  // Chave do acesso do cliente aos documentos desta proposta: criada na primeira entrada e mantida depois,
  // para ele continuar o envio de onde parou, em qualquer aparelho em que já tenha entrado.
  // Quem saiu da página dos documentos: a chave antiga deixa de valer em todos os aparelhos, e a próxima entrada cria outra.
  trocarChaveDosDocumentos(token) {
    this.db.prepare("UPDATE propostas SET docs_chave = NULL WHERE token = ?").run(token);
  }

  chaveDosDocumentos(token) {
    const atual = this.db.prepare("SELECT docs_chave FROM propostas WHERE token = ? AND aceito_em IS NOT NULL").get(token);
    if (!atual) return null;
    if (atual.docs_chave) return atual.docs_chave;
    const chave = randomBytes(32).toString("base64url");
    this.db.prepare("UPDATE propostas SET docs_chave = ? WHERE token = ?").run(chave, token);
    return chave;
  }

  // Proposta feita sem o número do cliente: o primeiro telefone informado passa a ser o login dela.
  definirFoneDosDocumentos(token, fone) {
    this.db.prepare("UPDATE propostas SET docs_fone = ? WHERE token = ? AND docs_fone = ''").run(fone, token);
  }

  // Lista sem o conteúdo: só o que as telas mostram.
  arquivosDasPropostas(tokens) {
    const porToken = new Map(tokens.map((t) => [t, []]));
    if (!tokens.length) return porToken;
    const linhas = this.db.prepare(`SELECT id, token, documento, nome, tipo, tamanho, criado_em FROM propostas_arquivos WHERE token IN (${tokens.map(() => "?").join(",")}) ORDER BY criado_em, rowid`).all(...tokens);
    for (const l of linhas) porToken.get(l.token)?.push({ id: l.id, documento: l.documento, nome: l.nome, tipo: l.tipo, tamanho: l.tamanho, criadoEm: l.criado_em });
    return porToken;
  }

  arquivosDaProposta(token) {
    return this.arquivosDasPropostas([token]).get(token);
  }

  guardarArquivoDaProposta(token, { documento, nome, tipo, dados }) {
    const id = randomBytes(9).toString("base64url");
    this.gravarDocumento("propostas_arquivos", id, dados, (arquivo) => this.db.prepare("INSERT INTO propostas_arquivos (id, token, documento, nome, tipo, tamanho, dados, arquivo, criado_em) VALUES (?,?,?,?,?,?,x'',?,?)")
      .run(id, token, documento, nome, tipo, dados.length, arquivo, new Date().toISOString()));
    return id;
  }

  lerArquivoDaProposta(token, id) {
    return this.lerDocumento(this.db.prepare("SELECT nome, tipo, dados, arquivo FROM propostas_arquivos WHERE token = ? AND id = ?").get(token, id));
  }

  excluirArquivoDaProposta(token, id) {
    const apagou = this.excluirDocumentos("propostas_arquivos", "token = ? AND id = ?", token, id);
    if (apagou) this.liberarEspaco();
    return apagou;
  }

  // O cliente avisa que terminou, com o nome, o telefone e o e-mail de contato; reabrir o envio tira só o aviso.
  concluirDocumentos(token, concluido, contato = null) {
    if (!concluido) {
      this.db.prepare("UPDATE propostas SET docs_concluido_em = NULL WHERE token = ? AND aceito_em IS NOT NULL").run(token);
    } else {
      this.db.prepare("UPDATE propostas SET docs_concluido_em = ?, docs_nome = ?, docs_email = ?, docs_fone = CASE WHEN ? <> '' THEN ? ELSE docs_fone END WHERE token = ? AND aceito_em IS NOT NULL")
        .run(new Date().toISOString(), contato.nome, contato.email, contato.fone, contato.fone, token);
    }
    return this.obterProposta(token);
  }

  // Leva o aceite para Contratos Vendidos, com os documentos que o cliente enviou. Um aceite gera um contrato só:
  // se o contrato já existe, devolve o mesmo.
  contratoDoAceite(token, contrato) {
    const p = this.obterProposta(token);
    if (!p?.aceitoEm) return null;
    const existente = p.contratoId && this.obterContrato(p.contratoId);
    if (existente) return existente;
    this.db.exec("BEGIN");
    try {
      const novo = this.criarContrato(contrato);
      this.db.prepare(`INSERT INTO contratos_arquivos (id, contrato_id, nome, tipo, tamanho, dados, arquivo, criado_em)
        SELECT lower(hex(randomblob(9))), ?, nome, tipo, tamanho, dados, arquivo, criado_em FROM propostas_arquivos WHERE token = ? ORDER BY criado_em, rowid`).run(novo.id, token);
      this.db.prepare("UPDATE propostas SET contrato_id = ? WHERE token = ?").run(novo.id, token);
      this.db.exec("COMMIT");
      return novo;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  marcarPropostaEnviada(token) {
    const r = this.db.prepare("UPDATE propostas SET proposta_enviada_em = ? WHERE token = ? AND aceito_em IS NOT NULL").run(new Date().toISOString(), token);
    return r.changes > 0 ? this.obterProposta(token) : null;
  }

  marcarDocumentosEnviados(token) {
    const r = this.db.prepare("UPDATE propostas SET docs_enviados_em = ? WHERE token = ? AND aceito_em IS NOT NULL").run(new Date().toISOString(), token);
    return r.changes > 0 ? this.obterProposta(token) : null;
  }

  /* ---------- configuração ---------- */
  lerConfig() {
    const cfg = { nome: "", fone: "", empresa: "" };
    for (const { chave, valor } of this.db.prepare("SELECT chave, valor FROM config").all()) if (chave in cfg) cfg[chave] = valor;
    return cfg;
  }

  // Dias até apagar sozinho as cópias de backup feitas à mão (0 = nunca).
  lerPrazoDosBackups() {
    return Number(this.db.prepare("SELECT valor FROM config WHERE chave = 'prazoDosBackups'").get()?.valor) || 0;
  }

  gravarPrazoDosBackups(dias) {
    this.db.prepare("INSERT INTO config (chave, valor) VALUES ('prazoDosBackups', ?) ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor").run(String(dias));
  }

  // A página do site em que o cliente pede a cotação está no ar? Guardado como número: antes havia quatro modelos,
  // e qualquer um deles no ar continua valendo como "no ar"; 0 = fora do ar.
  siteNoAr() {
    return (Number(this.db.prepare("SELECT valor FROM config WHERE chave = 'modeloDoSite'").get()?.valor) || 0) > 0;
  }

  gravarSiteNoAr(noAr) {
    this.db.prepare("INSERT INTO config (chave, valor) VALUES ('modeloDoSite', ?) ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor").run(noAr ? "4" : "0");
  }

  // O que a página conta da empresa (ver CAMPOS_DA_EMPRESA em site.js).
  lerEmpresaDoSite() {
    try {
      return JSON.parse(this.db.prepare("SELECT valor FROM config WHERE chave = 'empresaDoSite'").get()?.valor ?? "{}");
    } catch {
      return {};
    }
  }

  gravarEmpresaDoSite(empresa) {
    this.db.prepare("INSERT INTO config (chave, valor) VALUES ('empresaDoSite', ?) ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor").run(JSON.stringify(empresa));
  }

  /* ---------- avaliações dos clientes ---------- */
  lerConfigAvaliacoes() {
    const valor = (chave) => this.db.prepare("SELECT valor FROM config WHERE chave = ?").get(chave)?.valor;
    return { ligado: valor("avaliacoesLigado") !== "0", desde: valor("avaliacoesDesde") ?? "9999-12-31" };
  }

  gravarAvaliacoesLigado(ligado) {
    this.db.prepare("INSERT INTO config (chave, valor) VALUES ('avaliacoesLigado', ?) ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor").run(ligado ? "1" : "0");
  }

  // Contratos que já ativaram (até 7 dias atrás, para o WhatsApp de quem vendeu ter tempo de voltar) e ainda sem link.
  // Fica de fora quem pediu para não receber mensagens deste login e o contrato de um login desativado: a mensagem sairia
  // pelo WhatsApp dele.
  contratosParaAvaliar(hoje) {
    const { desde } = this.lerConfigAvaliacoes(), semana = somarDias(hoje, -7);
    return this.db.prepare(`SELECT id, usuario_id AS usuarioId, nome, fone, plano, ativacao FROM contratos c
      WHERE ativacao <= ? AND ativacao >= ? AND ativacao >= ? AND NOT EXISTS (SELECT 1 FROM avaliacoes a WHERE a.contrato_id = c.id)
        AND EXISTS (SELECT 1 FROM usuarios u WHERE u.id = c.usuario_id AND u.ativo = 1)
      ORDER BY ativacao, criado_em`).all(hoje, desde, semana).filter((c) => !this.saidaDe(c.usuarioId, c.fone));
  }

  // Marca antes de enviar: na dúvida, o cliente não recebe duas vezes.
  criarAvaliacao(c, agora = new Date()) {
    const id = "a" + randomUUID(), token = randomBytes(18).toString("base64url");
    this.db.prepare("INSERT INTO avaliacoes (id, token, contrato_id, usuario_id, nome, fone, plano, criado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(id, token, c.id, c.usuarioId ?? "", c.nome, c.fone, c.plano ?? "", agora.toISOString());
    return { id, token };
  }

  marcarEnvioDaAvaliacao(id, envio) {
    this.db.prepare("UPDATE avaliacoes SET envio = ? WHERE id = ?").run(envio, id);
  }

  // O link vale 60 dias.
  avaliacaoPorToken(token, agora = new Date()) {
    const a = this.db.prepare("SELECT id, nome, plano, criado_em AS criadoEm, respondido_em AS respondidoEm FROM avaliacoes WHERE token = ?").get(String(token));
    if (!a || Date.parse(a.criadoEm) < agora.getTime() - 60 * 86_400_000) return null;
    return a;
  }

  // Uma resposta por link. Devolve "ok", "respondida" ou "invalida".
  responderAvaliacao(token, { nota, texto = "", cidade = "", autoriza = false }, agora = new Date()) {
    const a = this.avaliacaoPorToken(token, agora);
    if (!a) return "invalida";
    if (a.respondidoEm) return "respondida";
    const r = this.db.prepare("UPDATE avaliacoes SET nota = ?, texto = ?, cidade = ?, autoriza = ?, respondido_em = ? WHERE id = ? AND respondido_em IS NULL")
      .run(nota, texto, cidade, autoriza ? 1 : 0, agora.toISOString(), a.id);
    return r.changes ? "ok" : "respondida";
  }

  listarAvaliacoes() {
    const lista = this.db.prepare(`SELECT a.id, a.nome, a.plano, a.nota, a.texto, a.cidade, a.autoriza, a.respondido_em AS respondidoEm, a.situacao,
      COALESCE(NULLIF(u.nome, ''), u.login, '') AS vendedor
      FROM avaliacoes a LEFT JOIN usuarios u ON u.id = a.usuario_id WHERE a.respondido_em IS NOT NULL ORDER BY a.respondido_em DESC`).all()
      .map((a) => ({ ...a, autoriza: !!a.autoriza }));
    const enviadas = this.db.prepare("SELECT COUNT(*) AS n FROM avaliacoes WHERE envio IN ('enviado', 'incerto')").get().n;
    return { lista, enviadas, ...this.lerConfigAvaliacoes() };
  }

  // Publicar só vale para quem autorizou mostrar.
  mudarAvaliacao(id, situacao, agora = new Date()) {
    const r = this.db.prepare(`UPDATE avaliacoes SET situacao = ?, revisado_em = ? WHERE id = ? AND respondido_em IS NOT NULL${situacao === "publicada" ? " AND autoriza = 1" : ""}`)
      .run(situacao, agora.toISOString(), id);
    return r.changes > 0;
  }

  excluirAvaliacao(id) {
    return this.db.prepare("DELETE FROM avaliacoes WHERE id = ?").run(id).changes > 0;
  }

  avaliacoesDoSite() {
    return this.db.prepare(`SELECT nome, nota, texto, cidade FROM avaliacoes WHERE situacao = 'publicada' AND autoriza = 1 AND nota BETWEEN 1 AND 5
      ORDER BY respondido_em DESC`).all();
  }

  /* ---------- cotações do site ---------- */
  // Com post, o pedido veio pelo link de um post do Instagram e fica com o vendedor dono do post. Cada destino (um vendedor,
  // a fila da equipe ou a do administrador) é conferido à parte: o mesmo pedido para dois vendedores chega aos dois.
  // Clicar duas vezes em enviar não cria dois pedidos: o mesmo pedido em 10 minutos é um só (devolve null). Outro pedido do
  // mesmo WhatsApp em 30 dias entra no lead que já existe. Os dados à mostra não mudam (quem sabe o telefone de um cliente
  // não troca o lead dele): o pedido novo fica guardado, com destaque, e quem atende escolhe se usa os dados dele. Pessoa
  // física e empresa são cotações diferentes, e o que já foi vendido ou perdido começa um lead novo.
  // avisar: "novo", "repetido" (no máximo um por hora), "suspeito" ou "" (já avisado há pouco).
  criarPedidoDoSite(p, agora = new Date(), post = null, { suspeito = false, autorizacao = "" } = {}) {
    const c = CAMPOS_DO_PEDIDO.map((x) => (x === "nascimentos" ? JSON.stringify(p.nascimentos) : p[x] ?? "")), chave = chaveDoFone(p.fone);
    const em = agora.toISOString(), ha = (ms) => new Date(agora.getTime() - ms).toISOString();
    // O administrador passou este cliente para outro vendedor: quem recebeu continua com ele, mesmo que o link seja o de antes.
    const recebeu = post?.usuarioId ? this.quemRecebeu(post.usuarioId, chave, ha(DIAS_PARA_JUNTAR * 86_400_000)) : "", dono = recebeu || (post?.usuarioId ?? "");
    const mesmo = (a) => a.fone === p.fone && CAMPOS_DO_PEDIDO.every((x, i) => x === "fone" || simplificar(a[x]) === simplificar(c[i]));
    // Vendedor sem acesso: o pedido novo não entra no lead que ele já atendeu, porque ninguém veria. Vai para o administrador.
    const semVendedor = !!post && !this.db.prepare(`SELECT ${VENDEDOR_ATENDE} AS atende FROM (SELECT ? AS dono) p`).get(dono).atende;
    const destino = !post ? `p.dono = ? AND ${PEDIDO_DA_EQUIPE}` : semVendedor ? `p.dono IN (?, '') AND ${PEDIDO_DO_ADMIN}` : "p.dono = ?";
    if (this.db.prepare(`SELECT p.* FROM pedidos_site p WHERE ${destino} AND ${chaveDe("p")} = ? AND COALESCE(p.repetido_em, p.criado_em) >= ?`).all(dono, chave, ha(10 * 60_000)).some(mesmo)) return null;
    // O + faz a busca ir pelo telefone, e não por todos os pedidos do vendedor na ordem da data.
    const antes = this.db.prepare(`SELECT p.* FROM pedidos_site p WHERE ${destino} AND ${chaveDe("p")} = ? AND p.tipo = ? AND COALESCE(p.repetido_em, p.criado_em) >= ? AND p.perdido_em IS NULL AND NOT ${PEDIDO_VENDIDO}
      ORDER BY +p.criado_em DESC LIMIT 1`).get(dono, chave, p.tipo, ha(DIAS_PARA_JUNTAR * 86_400_000));
    if (antes) {
      // O mesmo clique de novo: este pedido já está guardado no lead.
      if (outrosPedidos(antes).some((a) => a.em >= ha(10 * 60_000) && mesmo(a))) return null;
      const continua = antes.suspeito && suspeito;
      const novo = { em, ...Object.fromEntries(CAMPOS_DO_PEDIDO.map((x, i) => [x, c[i]])), autorizacao, ...(suspeito ? { suspeito: 1 } : {}) };
      this.db.prepare("UPDATE pedidos_site SET repeticoes = repeticoes + 1, repetido_em = ?, anteriores = ?, suspeito = ?, rever = ? WHERE id = ?")
        .run(em, guardarPedidos([...outrosPedidos(antes), novo]), continua ? 1 : 0, antes.suspeito ? 0 : 1, antes.id);
      // O cliente tinha digitado o celular sem o 9: o número completo passa a valer (sem ele, o WhatsApp pode não abrir).
      if (antes.fone.length === 10 && p.fone.length === 11 && /^..[6-9]/.test(antes.fone)) this.db.prepare("UPDATE pedidos_site SET fone = ? WHERE id = ?").run(p.fone, antes.id);
      // O lead estava separado para conferir e agora chegou um pedido normal: é ele que vale.
      if (antes.suspeito && !suspeito) {
        this.usarPedido(antes.id, em);
        this.db.prepare("UPDATE pedidos_site SET espera_avisada = NULL, espera_desde = ? WHERE id = ?").run(em, antes.id);
      }
      const avisar = continua ? "suspeito" : antes.suspeito ? "novo" : (antes.repetido_em ?? antes.criado_em) < ha(60 * 60_000) || !antes.repeticoes ? "repetido" : "";
      return { ...this.obterPedidoDoSite(antes.id), avisar, em };
    }
    const id = "s" + randomUUID();
    this.db.prepare(`INSERT INTO pedidos_site (id, criado_em, dados_em, post_id, veio_de, repassado_de, dono, suspeito, autorizado_em, autorizacao, ${CAMPOS_DO_PEDIDO.join(", ")}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${c.map(() => "?").join(", ")})`)
      .run(id, em, em, recebeu ? REPASSADO : post?.id ?? "", recebeu ? post.id : "", recebeu ? post.usuarioId : "", dono, suspeito ? 1 : 0, em, autorizacao, ...c);
    return { ...this.obterPedidoDoSite(id), avisar: suspeito ? "suspeito" : "novo", em };
  }

  // Vendedor que atende hoje o cliente que era de outro (deId) e o administrador repassou, com movimento desde a data. Vazio: ninguém.
  quemRecebeu(deId, chave, desde) {
    return this.db.prepare(`SELECT p.dono FROM pedidos_site p WHERE ${chaveDe("p")} = ? AND p.dono NOT IN ('', ?) AND instr(',' || p.repassado_de || ',', ',' || ? || ',') > 0
      AND MAX(p.criado_em, COALESCE(p.repetido_em, ''), COALESCE(p.espera_desde, ''), COALESCE(p.mexido_em, '')) >= ? AND ${VENDEDOR_ATENDE} ORDER BY +p.criado_em DESC LIMIT 1`).get(chave, deId, deId, desde)?.dono ?? "";
  }

  // Quem cotou atendeu, mesmo direto pela Nova Cotação: o lead mais novo deste WhatsApp sai de Novo e, se estava perdido, volta
  // a andar. Só vale para o lead do próprio login (ou o de Leads Site que ele atende).
  cotouOLead({ usuarioId, fone, tipo }) {
    if (!usuarioId || !(fone?.length >= 10)) return;
    const l = this.db.prepare(`SELECT p.id FROM pedidos_site p WHERE ${chaveDe("p")} = ? AND p.suspeito = 0 AND (p.dono = ? OR (p.dono = '' AND p.atendido_por = ?)) ORDER BY p.tipo = ? DESC, +p.criado_em DESC LIMIT 1`)
      .get(chaveDoFone(fone), usuarioId, usuarioId, tipo ?? "");
    if (!l) return;
    const em = new Date().toISOString();
    this.db.prepare(`UPDATE pedidos_site SET perdido_em = NULL, motivo_perda = '', atendido_em = CASE WHEN atendido_por = ? THEN COALESCE(atendido_em, ?) ELSE ? END, atendido_por = ?,
      respondido_em = COALESCE(respondido_em, ?), mexido_em = ? WHERE id = ?`).run(usuarioId, em, em, usuarioId, em, em, l.id);
    this.repetidoConferido(l.id);
  }

  // Quem atende corrige o que o cliente digitou errado (nome, WhatsApp e cidade). Com o telefone certo, a cotação e a venda
  // encontram o lead; se já havia outro lead aberto deste WhatsApp, os dois viram um. Devolve se juntou.
  corrigirPedido(id, { cliente, fone, uf, municipio }) {
    this.db.exec("BEGIN");
    try {
      this.db.prepare("UPDATE pedidos_site SET cliente = ?, fone = ?, uf = ?, municipio = ?, mexido_em = ? WHERE id = ?").run(cliente, fone, uf, municipio, new Date().toISOString(), id);
      const igual = this.outroAberto(id);
      if (igual) this.juntarLeads(id, igual, { comNota: true });
      this.db.exec("COMMIT");
      return !!igual;
    } catch (e) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK");
      throw e;
    }
  }

  // Troca os dados à mostra pelos de outro pedido do mesmo lead (em: quando ele chegou). Os que estavam à mostra ficam guardados.
  usarPedido(id, em) {
    const l = this.db.prepare("SELECT * FROM pedidos_site WHERE id = ?").get(id), lista = l ? outrosPedidos(l) : [];
    const novo = lista.find((a) => a.em === em);
    if (!novo) return false;
    this.db.prepare(`UPDATE pedidos_site SET ${CAMPOS_DO_PEDIDO.map((x) => `${x} = ?`).join(", ")}, dados_em = ?, autorizado_em = ?, autorizacao = ?, anteriores = ?, rever = 0 WHERE id = ?`)
      .run(...CAMPOS_DO_PEDIDO.map((x) => novo[x]), em, novo.autorizacao ? em : l.autorizado_em, novo.autorizacao ?? l.autorizacao, guardarPedidos([...lista.filter((a) => a !== novo), pedidoAMostra(l)]), id);
    return true;
  }

  // Quem atende abriu o pedido repetido: o destaque sai.
  marcarPedidoVisto(id) {
    this.db.prepare("UPDATE pedidos_site SET rever = 0 WHERE id = ? AND rever = 1").run(id);
  }

  // Outro lead em aberto do mesmo WhatsApp, vendedor e tipo de contratação, o mais novo. Sem vendedor, o da mesma fila: os do
  // Instagram, que são do administrador, não se juntam com os da equipe.
  leadIgual({ id, dono, fone, tipo, post_id = "" }) {
    return this.db.prepare(`SELECT p.id FROM pedidos_site p WHERE p.dono = ? AND ${chaveDe("p")} = ? AND p.tipo = ? AND p.id <> ? AND (p.dono <> '' OR (p.post_id = '') = ?) AND p.perdido_em IS NULL AND NOT ${PEDIDO_VENDIDO}
      ORDER BY +p.criado_em DESC LIMIT 1`).get(dono, chaveDoFone(fone), tipo, id, post_id ? 0 : 1)?.id ?? "";
  }

  // O mesmo, para um lead que também está em aberto (o vendido ou perdido não se junta).
  outroAberto(id) {
    const p = this.db.prepare(`SELECT p.* FROM pedidos_site p WHERE p.id = ? AND p.perdido_em IS NULL AND NOT ${PEDIDO_VENDIDO}`).get(id);
    return p ? this.leadIgual(p) : "";
  }

  // Dois leads do mesmo WhatsApp viram um: fica o primeiro, com o atendimento dele, e os pedidos do outro vão para dentro.
  juntarLeads(ficaId, saiId, { comNota = false } = {}) {
    const ler = this.db.prepare("SELECT * FROM pedidos_site WHERE id = ?"), fica = ler.get(ficaId), sai = ler.get(saiId), ultimo = (l) => l.repetido_em ?? l.criado_em;
    const notas = [fica.nota, comNota ? sai.nota : ""].filter(Boolean), menor = (a, b) => (a && b ? (a < b ? a : b) : a ?? b);
    const atendeu = fica.atendido_em || !comNota ? fica : sai, passou = [...new Set(`${fica.repassado_de},${sai.repassado_de}`.split(",").filter(Boolean))].join(",");
    this.db.prepare("UPDATE pedidos_site SET anteriores = ?, repeticoes = ?, repetido_em = ?, rever = 1, nota = ?, nota_em = ?, repassado_de = ?, atendido_por = ?, atendido_em = ?, respondido_em = ? WHERE id = ?")
      .run(guardarPedidos([...outrosPedidos(fica), ...outrosPedidos(sai), pedidoAMostra(sai)]), fica.repeticoes + sai.repeticoes + 1, ultimo(fica) > ultimo(sai) ? ultimo(fica) : ultimo(sai),
        notas.join("\n").slice(0, 1000), fica.nota ? fica.nota_em : comNota ? sai.nota_em : null, passou, atendeu.atendido_por, atendeu.atendido_em, comNota ? menor(fica.respondido_em, sai.respondido_em) : fica.respondido_em, ficaId);
    if (fica.suspeito && !sai.suspeito) {
      this.usarPedido(ficaId, pedidoAMostra(sai).em);
      this.db.prepare("UPDATE pedidos_site SET suspeito = 0 WHERE id = ?").run(ficaId);
    }
    this.db.prepare("DELETE FROM pedidos_site WHERE id = ?").run(saiId);
  }

  // Pedidos de Leads Site que pedem atenção: ninguém atendeu, ou o cliente pediu de novo e ninguém abriu. admin: conta também
  // os que são só do administrador.
  contarPedidosDoSiteNovos({ admin = false } = {}) {
    return this.db.prepare(`SELECT COUNT(*) AS n FROM pedidos_site p WHERE ${aFila(admin)} AND ${LEAD_PEDE_ATENCAO}`).get().n;
  }

  // O mesmo, em Leads Instagram, para um vendedor.
  contarLeadsNovos(dono) {
    return this.db.prepare(`SELECT COUNT(*) AS n FROM pedidos_site p WHERE p.dono = ? AND NOT ${PEDIDO_NA_FILA} AND ${LEAD_PEDE_ATENCAO}`).get(dono).n;
  }

  // Pedidos separados para conferir que chegaram a um destino desde a data: um vendedor, a página do site (vazio) ou os links
  // que não existem (LINK_EXCLUIDO.id), que têm a própria conta para não atrapalhar os clientes do site.
  contarSuspeitos(destino, desde) {
    const semLink = destino === LINK_EXCLUIDO.id;
    return this.db.prepare(`SELECT COUNT(*) AS n FROM pedidos_site WHERE dono = ? AND suspeito = 1 AND criado_em >= ? ${destino && !semLink ? "" : `AND post_id ${semLink ? "<>" : "="} ''`}`).get(semLink ? "" : destino, desde).n;
  }

  // Cotado: quem atende salvou uma cotação para este telefone depois que o pedido chegou.
  // Vendido: uma cotação deste telefone feita depois do pedido ficou como Vendida (pelo Histórico ou pelo aceite).
  // Perdido: o vendedor marcou, no Leads Instagram, que não vai virar venda.
  // Sem id nem dono, a fila de Leads Site: a da equipe ou, com admin, também os leads do Instagram que ficaram sem vendedor.
  // Com dono, os pedidos que vieram dos posts daquele vendedor. vendedor: de quem era o link do lead que está na fila.
  // cotacaoDe: o login de quem é a última cotação que vai em minhaCotacao, feita para este WhatsApp depois do pedido.
  listarPedidosDoSite(id = null, { dono = null, cotacaoDe = "", admin = false } = {}) {
    const onde = id ? "p.id = ?" : dono ? `p.dono = ? AND NOT ${PEDIDO_NA_FILA}` : aFila(admin);
    return this.db.prepare(`SELECT p.*, COALESCE(NULLIF(u.nome, ''), u.login, '') AS atendente,
        ${PEDIDO_COTADO} AS cotado,
        (SELECT c.id FROM cotacoes c WHERE c.usuario_id = ? AND ${chaveDe("c")} = ${chaveDe("p")} AND c.criado_em >= p.criado_em ORDER BY c.criado_em DESC, c.id DESC LIMIT 1) AS minha_cotacao,
        ${PEDIDO_VENDIDO} AS vendido, ${PEDIDO_NA_FILA} AS na_fila, COALESCE(po.titulo, '') AS post_titulo, COALESCE(po.bio, 0) AS post_bio, po.excluido_em AS post_excluido_em,
        COALESCE(NULLIF(ve.nome, ''), ve.login, '') AS vendedor
      FROM pedidos_site p LEFT JOIN usuarios u ON u.id = p.atendido_por LEFT JOIN posts_instagram po ON po.id = p.post_id
        LEFT JOIN usuarios ve ON ve.id = COALESCE(NULLIF(p.dono, ''), po.usuario_id)
      WHERE ${onde} ORDER BY p.criado_em DESC, p.rowid DESC`).all(cotacaoDe, ...(id ? [id] : dono ? [dono] : [])).map((l) => ({
      id: l.id, criadoEm: l.criado_em, cliente: l.cliente, fone: l.fone, tipo: l.tipo, empresa: l.empresa, uf: l.uf, municipio: l.municipio,
      nascimentos: JSON.parse(l.nascimentos), acomodacao: l.acomodacao, profissao: l.profissao, preferencia: l.preferencia, cnpj: l.cnpj,
      atendidoPor: l.atendido_por, atendente: l.atendente, atendidoEm: l.atendido_em, minhaCotacao: l.minha_cotacao ?? "",
      postId: l.post_id, postTitulo: l.post_titulo, postBio: !!l.post_bio, postExcluido: !!l.post_excluido_em, repassado: l.post_id === REPASSADO, dono: l.na_fila ? "" : l.dono, vendedor: l.na_fila && l.post_id ? l.vendedor : "",
      // recebidoEm: a última vez que o cliente pediu. Na maioria, é a mesma data de criadoEm.
      // dadosEm: de qual pedido são os dados à mostra. rever: chegou outro pedido, e quem atende ainda não abriu.
      recebidoEm: l.repetido_em ?? l.criado_em, repeticoes: l.repeticoes, dadosEm: pedidoAMostra(l).em, rever: !!l.rever,
      anteriores: outrosPedidos(l).map(({ autorizacao, suspeito, ...a }) => ({ ...a, suspeito: !!suspeito, nascimentos: JSON.parse(a.nascimentos) })),
      suspeito: !!l.suspeito, autorizadoEm: l.autorizado_em, autorizacao: l.autorizacao,
      // A anotação é de quem recebeu o lead: não vai junto quando ele passa para o administrador.
      nota: l.na_fila && l.dono ? "" : l.nota, motivoPerda: l.na_fila && l.dono ? "" : l.motivo_perda,
      situacao: l.vendido ? "vendido" : l.perdido_em ? "perdido" : l.cotado ? "cotado" : l.atendido_em ? "atendimento" : "novo",
    }));
  }

  obterPedidoDoSite(id) {
    return this.listarPedidosDoSite(id)[0] ?? null;
  }

  // Quem gera a cotação fica com o pedido. Se outra pessoa já ficou, só troca com assumir. Devolve false se não trocou.
  // daFila: atendido pelo administrador em Leads Site, o lead de um vendedor sem acesso passa de vez para ele.
  // "Desde quando" é do primeiro clique de quem está com ele: gerar de novo não muda a data.
  atenderPedidoDoSite(id, usuarioId, assumir = false, { daFila = false } = {}) {
    const em = new Date().toISOString();
    if (daFila) this.passarParaAFila(id);
    const atendeu = this.db.prepare(`UPDATE pedidos_site SET atendido_em = CASE WHEN atendido_por = ? THEN COALESCE(atendido_em, ?) ELSE ? END, atendido_por = ?, respondido_em = COALESCE(respondido_em, ?), mexido_em = ?
      WHERE id = ? AND (atendido_em IS NULL OR atendido_por = ? ${assumir ? "OR 1" : ""})`).run(usuarioId, em, em, usuarioId, em, em, id, usuarioId).changes > 0;
    if (atendeu) this.repetidoConferido(id);
    return atendeu;
  }

  // O vendedor chamou o cliente no WhatsApp: o lead novo passa para Em atendimento. Os outros ficam como estão.
  chamouLead(id, usuarioId) {
    const em = new Date().toISOString();
    this.db.prepare("UPDATE pedidos_site SET atendido_por = ?, atendido_em = ?, respondido_em = COALESCE(respondido_em, ?) WHERE id = ? AND atendido_em IS NULL").run(usuarioId, em, em, id);
    this.db.prepare("UPDATE pedidos_site SET mexido_em = ? WHERE id = ?").run(em, id);
    this.repetidoConferido(id);
  }

  // O cliente pediu de novo com os mesmos dados: atender já resolve. Com dados diferentes, o destaque só sai ao abrir o pedido.
  repetidoConferido(id) {
    const l = this.db.prepare("SELECT * FROM pedidos_site WHERE id = ? AND rever = 1").get(id);
    if (l && !outrosPedidos(l).some((a) => a.em > pedidoAMostra(l).em && !mesmosDados(a, l))) this.marcarPedidoVisto(id);
  }

  // O administrador ficou com o lead de um vendedor que não atende mais: a anotação era do vendedor e não vai junto (LGPD), e o
  // link dele continua contando o lead e a venda.
  passarParaAFila(id) {
    this.guardarOrigem(id);
    this.db.prepare("UPDATE pedidos_site SET dono = '', nota = '', nota_em = NULL, motivo_perda = '' WHERE id = ? AND dono <> ''").run(id);
  }

  // O lead vai para outra pessoa: o link que o trouxe fica anotado nele, para o resultado do link contar a venda.
  guardarOrigem(id) {
    this.db.prepare("UPDATE pedidos_site SET veio_de = post_id WHERE id = ? AND veio_de = '' AND EXISTS (SELECT 1 FROM posts_instagram po WHERE po.id = post_id AND po.usuario_id = dono)").run(id);
  }

  // O lead vai sair do sistema: o total de leads e de vendas do link que o trouxe continua contando com ele, também no mês em
  // que chegou. Devolve o que entrou na conta, para a Lixeira desfazer se ele voltar. fora: a venda foi de outra pessoa.
  manterNaConta(id) {
    const l = this.db.prepare(`SELECT po.id AS post, p.criado_em AS em, ${PEDIDO_VENDIDO} AS venda, p.dono <> po.usuario_id AS fora FROM pedidos_site p JOIN posts_instagram po ON ${DO_LINK} WHERE p.id = ? LIMIT 1`).get(id);
    if (!l) return null;
    const conta = { post: l.post, venda: l.venda, fora: l.fora, mes: mesDoPedido(l.em) };
    this.mudarConta(conta, 1);
    return conta;
  }

  tirarDaConta(conta) { this.mudarConta(conta, -1); }

  mudarConta({ post, venda, fora = 0, mes = "" }, n) {
    this.db.prepare("UPDATE posts_instagram SET leads_antigos = MAX(0, leads_antigos + ?), vendas_antigas = MAX(0, vendas_antigas + ?), vendas_fora = MAX(0, vendas_fora + ?) WHERE id = ?").run(n, fora ? 0 : n * venda, fora ? n * venda : 0, post);
    if (mes) this.somarNoMes(post, mes, { leads: n, vendas: n * venda, vendas_fora: fora ? n * venda : 0 });
  }

  // Números do link em cada mês. Os de antes de linksPorMesDesde só existem no total.
  somarNoMes(postId, mes, somas) {
    this.db.prepare("INSERT OR IGNORE INTO posts_mes (post_id, mes) VALUES (?, ?)").run(postId, mes);
    for (const [coluna, n] of Object.entries(somas)) this.db.prepare(`UPDATE posts_mes SET ${coluna} = MAX(0, ${coluna} + ?) WHERE post_id = ? AND mes = ?`).run(n, postId, mes);
  }

  // O lead vai para a Lixeira, de onde volta em até 30 dias: a de quem é o dono ou, com daFila, a da fila de Leads Site.
  excluirLead(id, { autor = "", daFila = false } = {}) {
    const p = this.db.prepare("SELECT * FROM pedidos_site WHERE id = ?").get(id);
    if (!p) return false;
    this.db.exec("BEGIN");
    try {
      this.porNaLixeira({ usuarioId: !daFila ? p.dono : p.post_id ? FILA_DO_ADMIN : FILA_DA_EQUIPE, tipo: daFila ? "pedido" : "lead", titulo: p.cliente, detalhe: `${fmtFone(p.fone)} · recebido em ${diaEmTexto(p.criado_em)}`, dados: { pedidos: [p], conta: this.manterNaConta(id) }, autor });
      this.db.prepare("DELETE FROM pedidos_site WHERE id = ?").run(id);
      this.db.exec("COMMIT");
    } catch (e) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK");
      throw e;
    }
    return true;
  }

  // motivo vazio: o lead não está perdido (ou voltou a andar). Se o cliente pediu de novo enquanto ele estava perdido, os dois
  // leads viram um só. daFila: quem anotou em Leads Site; o lead do Instagram fica com o administrador, e o perdido que ninguém
  // tinha atendido mostra quem marcou.
  anotarLead(id, { nota, motivo, daFila = "" }) {
    const em = new Date().toISOString(), estavaPerdido = !!this.db.prepare("SELECT perdido_em FROM pedidos_site WHERE id = ?").get(id)?.perdido_em;
    this.db.exec("BEGIN");
    try {
      if (daFila) this.passarParaAFila(id);
      this.db.prepare("UPDATE pedidos_site SET nota = ?, nota_em = ?, motivo_perda = ?, perdido_em = CASE WHEN ? = '' THEN NULL ELSE COALESCE(perdido_em, ?) END WHERE id = ?").run(nota, em, motivo, motivo, em, id);
      if (daFila && motivo) this.db.prepare("UPDATE pedidos_site SET atendido_por = ?, atendido_em = ? WHERE id = ? AND atendido_em IS NULL").run(daFila, em, id);
      const igual = estavaPerdido && !motivo ? this.outroAberto(id) : "";
      if (igual) this.juntarLeads(id, igual, { comNota: true });
      this.db.exec("COMMIT");
      return !!igual;
    } catch (e) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK");
      throw e;
    }
  }

  // Pedido do cliente para apagar os dados (LGPD): acha pelo telefone os leads de todos os vendedores, os de Leads Site e os que
  // estão na Lixeira. Quem procura recebe só as quantidades.
  leadsDoFone(fone) {
    const chave = chaveDoFone(fone), leads = this.db.prepare(`SELECT p.id FROM pedidos_site p WHERE ${chaveDe("p")} = ?`).all(chave).map((l) => l.id);
    const lixeira = this.db.prepare("SELECT id, dados FROM lixeira WHERE tipo IN ('lead', 'pedido')").all().map((l) => ({ id: l.id, pedido: JSON.parse(l.dados).pedidos[0] })).filter((l) => chaveDoFone(l.pedido.fone) === chave);
    return { leads, lixeira: lixeira.map((l) => l.id), avisos: [...leads, ...lixeira.map((l) => l.pedido.id)] };
  }

  // Apaga de vez, sem passar pela Lixeira, com os avisos do sino que falam deles. Os números dos links continuam.
  apagarLeadsDoFone(fone) {
    const { leads, lixeira, avisos } = this.leadsDoFone(fone);
    this.db.exec("BEGIN");
    try {
      for (const id of leads) { this.manterNaConta(id); this.db.prepare("DELETE FROM pedidos_site WHERE id = ?").run(id); }
      for (const id of lixeira) this.db.prepare("DELETE FROM lixeira WHERE id = ?").run(id);
      for (const id of avisos) this.db.prepare("DELETE FROM avisos WHERE alvo = ?").run(id);
      this.db.exec("COMMIT");
    } catch (e) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK");
      throw e;
    }
    return { leads: leads.length, naLixeira: lixeira.length };
  }

  // Pedido separado que era de verdade: entra na lista, e o link dele conta a visita e as respostas de quem pediu.
  liberarPedidoDoSite(id) {
    if (!this.db.prepare("UPDATE pedidos_site SET suspeito = 0, espera_avisada = NULL, espera_desde = ? WHERE id = ? AND suspeito = 1").run(new Date().toISOString(), id).changes) return false;
    const leads = "(SELECT COUNT(*) FROM pedidos_site p WHERE p.post_id = posts_instagram.id AND p.suspeito = 0)";
    this.db.prepare(`UPDATE posts_instagram SET parte0 = MAX(parte0, ${leads}), parte1 = MAX(parte1, ${leads}), parte2 = MAX(parte2, ${leads}), parte3 = MAX(parte3, ${leads}), parte4 = MAX(parte4, ${leads}),
      comecaram = MAX(comecaram, ${leads}), abriram = MAX(abriram, comecaram, ${leads}) WHERE id = (SELECT post_id FROM pedidos_site WHERE id = ?)`).run(id);
    return true;
  }

  // O cliente confirmou o pedido que chegou no pico (em: quando ele chegou). Se o lead já estava separado, valem os dados deste.
  confirmarPedidoDoSite(id, em) {
    if (!this.db.prepare("SELECT 1 FROM pedidos_site WHERE id = ? AND suspeito = 1").get(id)) return false;
    this.usarPedido(id, em);
    return this.liberarPedidoDoSite(id);
  }

  // Apaga de uma vez os pedidos separados de um vendedor ou, sem dono, os da fila de Leads Site (com admin, a dele também).
  excluirSuspeitos(dono = "", { admin = false } = {}) {
    return this.db.prepare(`DELETE FROM pedidos_site WHERE id IN (SELECT p.id FROM pedidos_site p WHERE p.suspeito = 1 AND ${dono ? "p.dono = ?" : aFila(admin)})`).run(...(dono ? [dono] : [])).changes;
  }

  // Pedidos sem atendimento que já passaram do tempo de espera, por quem atende: o id do vendedor, FILA_DO_ADMIN ou
  // FILA_DA_EQUIPE (Leads Site). Cada um entra uma vez. O cliente que pediu de novo, e ninguém abriu, também espera: entra de
  // novo, se o último aviso dele for de antes de avisadoAntes.
  leadsEsperando(antes, avisadoAntes = antes) {
    const grupos = new Map();
    for (const l of this.db.prepare(`SELECT p.id, p.cliente, ${QUEM_ATENDE} AS quem FROM pedidos_site p
      WHERE ${LEAD_EM_ABERTO} AND ((p.espera_avisada IS NULL AND COALESCE(p.espera_desde, p.criado_em) <= ? AND ${LEAD_SEM_ATENDIMENTO})
        OR (p.rever = 1 AND p.repetido_em <= ? AND (p.espera_avisada IS NULL OR (p.espera_avisada < p.repetido_em AND p.espera_avisada <= ?)))) ORDER BY p.criado_em`).all(antes, antes, avisadoAntes)) {
      grupos.set(l.quem, [...(grupos.get(l.quem) ?? []), { id: l.id, cliente: l.cliente }]);
    }
    return grupos;
  }

  // Leads do Instagram que um vendedor não atendeu desde a data: quantos de cada um, com o nome dele, e quais o administrador
  // ainda não sabe. Só quantidades (LGPD). Os do próprio administrador ficam de fora: ele já recebe o aviso de 30 minutos.
  leadsParados(antes) {
    const linhas = this.db.prepare(`SELECT p.id, p.dono, p.parado_avisado AS sabe, COALESCE(NULLIF(d.nome, ''), d.login) AS nome FROM pedidos_site p JOIN usuarios d ON d.id = p.dono
      WHERE d.perfil <> 'admin' AND COALESCE(p.espera_desde, p.criado_em) <= ? AND ${LEAD_EM_ABERTO} AND ${LEAD_SEM_ATENDIMENTO} AND ${VENDEDOR_ATENDE}`).all(antes), porDono = new Map();
    for (const l of linhas) porDono.set(l.dono, { nome: l.nome, n: (porDono.get(l.dono)?.n ?? 0) + 1 });
    return { vendedores: [...porDono.values()].sort((a, b) => b.n - a.n || a.nome.localeCompare(b.nome, "pt-BR")), novos: linhas.filter((l) => !l.sabe).map((l) => l.id) };
  }

  marcarParadosAvisados(ids) {
    const marcar = this.db.prepare("UPDATE pedidos_site SET parado_avisado = 1 WHERE id = ?");
    for (const id of ids) marcar.run(id);
  }

  // Pedidos separados que ninguém conferiu, por quem atende: quantos são, quantos passaram do tempo de espera sem aviso nenhum
  // e quando foi o último aviso.
  separadosEsperando(antes) {
    return this.db.prepare(`SELECT ${QUEM_ATENDE} AS quem, COUNT(*) AS n, SUM(p.espera_avisada IS NULL AND p.criado_em <= ?) AS novos, MAX(p.espera_avisada) AS avisadoEm
      FROM pedidos_site p WHERE p.suspeito = 1 GROUP BY quem`).all(antes);
  }

  marcarSeparadosAvisados(quem, em) {
    this.db.prepare(`UPDATE pedidos_site SET espera_avisada = ? WHERE id IN (SELECT p.id FROM pedidos_site p WHERE p.suspeito = 1 AND ${QUEM_ATENDE} = ?)`).run(em, quem);
  }

  // Passa os leads em aberto de um vendedor que não atende mais para outro. Eles chegam como novos: a anotação e as cotações
  // são de quem atendia e não vão junto (LGPD). Se o outro já tem um lead do mesmo WhatsApp, os dois viram um.
  repassarLeads(deId, paraId, agora = new Date()) {
    const leads = this.db.prepare(`SELECT p.id, p.fone, p.tipo FROM pedidos_site p WHERE p.dono = ? AND ${LEAD_EM_ABERTO} ORDER BY p.criado_em`).all(deId);
    this.db.exec("BEGIN");
    try {
      for (const l of leads) {
        // De quem o cliente era fica anotado: se ele pedir de novo pelo link de antes, o pedido vai para quem recebeu.
        this.db.prepare("UPDATE pedidos_site SET repassado_de = trim(repassado_de || ',' || dono, ',') WHERE id = ?").run(l.id);
        const igual = this.leadIgual({ ...l, dono: paraId });
        if (igual) {
          this.manterNaConta(l.id);
          this.juntarLeads(igual, l.id);
        } else {
          this.guardarOrigem(l.id);
          this.db.prepare(`UPDATE pedidos_site SET dono = ?, post_id = '${REPASSADO}', atendido_por = '', atendido_em = NULL, respondido_em = NULL, nota = '', nota_em = NULL, motivo_perda = '', rever = 0, espera_avisada = NULL, parado_avisado = 0, espera_desde = ? WHERE id = ?`)
            .run(paraId, agora.toISOString(), l.id);
        }
      }
      this.db.exec("COMMIT");
    } catch (e) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK");
      throw e;
    }
    return leads.length;
  }

  marcarEsperaAvisada(ids, em = new Date().toISOString()) {
    const marcar = this.db.prepare("UPDATE pedidos_site SET espera_avisada = ? WHERE id = ?");
    for (const id of ids) marcar.run(em, id);
  }

  // Clientes do login, pela chave do telefone: { onde: "contrato" ou "base", desde }. Serve para marcar o lead de quem já era cliente.
  clientesDoLogin(usuarioId) {
    const clientes = new Map();
    const juntar = (onde, linhas) => { for (const l of linhas) { const k = chaveDoFone(l.fone); clientes.set(k, [...(clientes.get(k) ?? []), { onde, desde: l.criado_em }]); } };
    juntar("contrato", this.db.prepare("SELECT fone, MIN(criado_em) AS criado_em FROM contratos WHERE usuario_id = ? AND fone <> '' GROUP BY fone").all(usuarioId));
    juntar("base", this.db.prepare("SELECT fone, criado_em FROM base_clientes WHERE usuario_id = ?").all(usuarioId));
    return clientes;
  }

  // Leads de cada vendedor: quantos ainda não atendeu (vão para o administrador se ele perder o acesso), quantos já atendeu e
  // quantos ainda podem virar venda (os que dá para repassar a outro vendedor).
  leadsPorVendedor() {
    return new Map(this.db.prepare(`SELECT p.dono, SUM(CASE WHEN ${LEAD_SEM_ATENDIMENTO} THEN 1 ELSE 0 END) AS novos, SUM(${LEAD_EM_ABERTO}) AS abertos, COUNT(*) AS todos FROM pedidos_site p WHERE p.dono <> '' AND p.suspeito = 0 GROUP BY p.dono`).all()
      .map((l) => [l.dono, { novos: l.novos, atendidos: l.todos - l.novos, abertos: l.abertos }]));
  }

  /* ---------- API de leitura para um assistente de fora (ver integracao.js) ---------- */
  // Uma chave por login, só com o hash.
  chaveDaIntegracao(usuarioId) {
    const c = this.db.prepare("SELECT final, criada_em, ultimo_acesso FROM integracao_chaves WHERE usuario_id = ?").get(usuarioId);
    return c ? { final: c.final, criadaEm: c.criada_em, ultimoAcesso: c.ultimo_acesso } : null;
  }
  gravarChaveDaIntegracao(usuarioId, { hash, final, criadaEm }) {
    this.db.prepare("INSERT OR REPLACE INTO integracao_chaves (usuario_id, hash, final, criada_em) VALUES (?, ?, ?, ?)").run(usuarioId, hash, final, criadaEm);
  }
  apagarChaveDaIntegracao(usuarioId) {
    return this.db.prepare("DELETE FROM integracao_chaves WHERE usuario_id = ?").run(usuarioId).changes > 0;
  }
  donoDaChave(hash) {
    const c = this.db.prepare("SELECT usuario_id, ultimo_acesso FROM integracao_chaves WHERE hash = ?").get(hash);
    return c ? { usuarioId: c.usuario_id, ultimoAcesso: c.ultimo_acesso } : null;
  }
  marcarUsoDaChave(usuarioId, em) {
    this.db.prepare("UPDATE integracao_chaves SET ultimo_acesso = ? WHERE usuario_id = ?").run(em, usuarioId);
  }

  // Leads do site e do Instagram que chegaram ao leitor (ver LEADS_DO_LEITOR) de desde (inclusive) até ate (sem incluir), em ordem.
  // O lead entra de novo quando o cliente pede outra vez, e o separado para conferir, só quando é liberado.
  leadsEntre(leitor, desde, ate, limite) {
    // espera_desde também muda quando o administrador repassa o lead: ele é novo para quem recebeu, mas não para a equipe.
    const chegou = `MAX(COALESCE(p.repetido_em, p.criado_em), ${leitor.equipe ? "CASE WHEN p.repassado_de = '' THEN COALESCE(p.espera_desde, '') ELSE '' END" : "COALESCE(p.espera_desde, '')"})`;
    const [onde, valores] = LEADS_DO_LEITOR(leitor);
    return this.db.prepare(`SELECT * FROM (SELECT p.id, ${chegou} AS em, p.tipo, p.uf, p.municipio, p.nascimentos, p.post_id, p.criado_em, p.repetido_em, p.repassado_de, ${PEDIDO_NA_FILA} AS na_fila, COALESCE(NULLIF(u.nome, ''), u.login, '') AS vendedor
      FROM pedidos_site p LEFT JOIN usuarios u ON u.id = p.dono WHERE p.suspeito = 0 AND ${onde}) WHERE em >= ? AND em < ? ORDER BY em LIMIT ?`).all(...valores, desde, ate, limite)
      .map((p) => {
        const deNovo = p.repetido_em === p.em;
        return { id: p.id, em: p.em, tipo: p.tipo, uf: p.uf, municipio: p.municipio, pessoas: JSON.parse(p.nascimentos).length, vendedor: leitor.equipe && !p.na_fila ? p.vendedor : "", doSite: !p.post_id, deNovo, repassado: !deNovo && !!p.repassado_de && p.em !== p.criado_em };
      });
  }

  // Só quantidades, de desde (inclusive) até ate (sem incluir).
  leadsNoPeriodo(leitor, desde, ate) {
    const [onde, valores] = LEADS_DO_LEITOR(leitor);
    const l = this.db.prepare(`SELECT COUNT(*) AS total, COALESCE(SUM(p.post_id = ''), 0) AS doSite FROM pedidos_site p WHERE ${onde} AND p.criado_em >= ? AND p.criado_em < ? AND p.suspeito = 0`).get(...valores, desde, ate);
    return { doSite: l.doSite, doInstagram: l.total - l.doSite };
  }

  // Agora: leads que ninguém atendeu e os separados para conferir.
  leadsParadosAgora(leitor) {
    const [meus, valores] = LEADS_DO_LEITOR(leitor);
    const n = (onde) => this.db.prepare(`SELECT COUNT(*) AS n FROM pedidos_site p WHERE ${meus} AND ${onde}`).get(...valores).n;
    return { esperando: n(`${LEAD_EM_ABERTO} AND ${LEAD_SEM_ATENDIMENTO}`), paraConferir: n("p.suspeito = 1") };
  }

  // Pedidos sem movimento há mais de MESES_DO_LEAD saem do sistema (LGPD). Os números do link continuam contando com eles.
  limparLeadsAntigos(agora = new Date()) {
    const limite = new Date(agora);
    limite.setMonth(limite.getMonth() - MESES_DO_LEAD);
    const antigos = "(SELECT p.id FROM pedidos_site p WHERE MAX(p.criado_em, COALESCE(p.repetido_em, ''), COALESCE(p.atendido_em, ''), COALESCE(p.nota_em, ''), COALESCE(p.mexido_em, '')) < ?)", antes = limite.toISOString();
    const saem = this.db.prepare(antigos.slice(1, -1)).all(antes);
    if (!saem.length) return 0;
    this.db.exec("BEGIN");
    try {
      const apagar = this.db.prepare("DELETE FROM pedidos_site WHERE id = ?");
      for (const { id } of saem) { this.manterNaConta(id); apagar.run(id); }
      this.db.exec("COMMIT");
      return saem.length;
    } catch (e) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK");
      throw e;
    }
  }

  /* ---------- posts do Instagram ---------- */
  // Cada post tem um código no link (/?p=código). O vendedor vê só os posts dele, com as visitas e os leads de cada um.
  novoCodigoDePost() {
    for (;;) {
      const codigo = [...randomBytes(6)].map((b) => LETRAS_DO_POST[b % LETRAS_DO_POST.length]).join("");
      if (!this.codigoDePostEmUso(codigo)) return codigo;
    }
  }

  codigoDePostEmUso(codigo) {
    return !!this.db.prepare("SELECT 1 FROM posts_instagram WHERE codigo = ? OR apelido = ? UNION ALL SELECT 1 FROM apelidos_usados WHERE apelido = ?").get(codigo, codigo, codigo);
  }

  // Primeiro e último nome do vendedor (sem nome, o login). Quando outro vendedor já usa, ou já usou antes de ser excluído, ganha
  // um número: ana-lima-2. Assim, o link que um vendedor excluído divulgou nunca passa a ser de outra pessoa.
  apelidoDoVendedor(usuarioId) {
    const u = this.obterUsuario(usuarioId);
    let palavras = palavrasDoNome(u?.nome);
    if (!palavras.length) palavras = palavrasDoNome(u?.login?.split("@")[0]);
    if (!palavras.length) return "";
    const base = [...new Set([palavras[0], palavras.at(-1)])].join("-").toLowerCase().slice(0, 40).replace(/-$/, "");
    for (let n = 1; ; n++) {
      const apelido = n === 1 ? base : `${base}-${n}`;
      if (!this.codigoDePostEmUso(apelido)) return apelido;
    }
  }

  linhaParaPost(l) {
    return { id: l.id, codigo: l.apelido || l.codigo, usuarioId: l.usuario_id, criadoEm: l.criado_em, bio: !!l.bio, titulo: l.titulo, formulario: l.formulario,
      pausado: !!l.pausado_em, pausadoEm: l.pausado_em, excluido: !!l.excluido_em, visitas: l.abriram, comecaram: l.comecaram, visitasAntigas: l.visitas, partes: [l.parte0, l.parte1, l.parte2, l.parte3, l.parte4], semParte: l.sem_parte,
      leads: (l.leads ?? 0) + l.leads_antigos, vendidos: (l.vendidos ?? 0) + l.vendas_antigas };
  }

  // Posts do vendedor, do mais novo ao mais antigo, com o link da bio à parte (criado na primeira vez).
  // O nome no link da bio também é dado uma vez só: mudar o nome do usuário não muda o link que ele já divulgou.
  listarPosts(usuarioId) {
    if (!this.db.prepare("SELECT 1 FROM posts_instagram WHERE usuario_id = ? AND bio = 1").get(usuarioId)) {
      this.db.prepare("INSERT INTO posts_instagram (id, codigo, usuario_id, criado_em, bio, titulo) VALUES (?, ?, ?, ?, 1, 'Link da bio')")
        .run("i" + randomUUID(), this.novoCodigoDePost(), usuarioId, new Date().toISOString());
    }
    if (this.db.prepare("SELECT 1 FROM posts_instagram WHERE usuario_id = ? AND bio = 1 AND apelido = ''").get(usuarioId)) {
      this.db.prepare("UPDATE posts_instagram SET apelido = ? WHERE usuario_id = ? AND bio = 1").run(this.apelidoDoVendedor(usuarioId), usuarioId);
    }
    const quantos = (quais) => `SELECT COUNT(*) FROM pedidos_site p WHERE ${quais}`;
    // Na tela do vendedor, as vendas são só as dele.
    const meses = this.mesesDosLinks(usuarioId);
    const linhas = this.db.prepare(`SELECT po.*, (${quantos(DO_LINK)}) AS leads, (${quantos(DO_DONO_DO_LINK)} AND ${PEDIDO_VENDIDO}) AS vendidos
      FROM posts_instagram po WHERE po.usuario_id = ? ORDER BY po.bio DESC, po.criado_em DESC, po.rowid DESC`).all(usuarioId).map((l) => ({ ...this.linhaParaPost(l), meses: meses.get(l.id) ?? {} }));
    return { bio: linhas.find((p) => p.bio), posts: linhas.filter((p) => !p.bio && !p.excluido), excluidos: linhas.filter((p) => p.excluido) };
  }

  // Os números de cada link do vendedor separados por mês: { "2026-12": { visitas, comecaram, leads, vendidos } }. O lead conta no mês em
  // que chegou, e a venda, no mês do lead dela. As visitas só têm mês desde linksPorMesDesde.
  mesesDosLinks(usuarioId) {
    const links = new Map();
    const somar = ({ post, mes, ...numeros }) => {
      if (!links.has(post)) links.set(post, {});
      const m = (links.get(post)[mes] ??= { visitas: 0, comecaram: 0, leads: 0, vendidos: 0 });
      for (const [campo, n] of Object.entries(numeros)) m[campo] += n;
    };
    this.db.prepare(`SELECT pm.post_id AS post, pm.mes, pm.abriram AS visitas, pm.comecaram, pm.leads, MAX(0, pm.vendas - pm.vendas_fora) AS vendidos
      FROM posts_mes pm JOIN posts_instagram po ON po.id = pm.post_id WHERE po.usuario_id = ?`).all(usuarioId).forEach(somar);
    this.db.prepare(`SELECT po.id AS post, ${MES_DO_PEDIDO} AS mes, COUNT(*) AS leads, SUM(${DO_DONO_DO_LINK} AND ${PEDIDO_VENDIDO}) AS vendidos
      FROM posts_instagram po CROSS JOIN pedidos_site p ON ${DO_LINK} WHERE po.usuario_id = ? GROUP BY po.id, mes`).all(usuarioId).forEach(somar);
    return links;
  }

  // Resultado dos links de cada vendedor, para o administrador: só números, nenhum dado de cliente (LGPD). Conta também os
  // links já excluídos, e a venda do lead que passou para outra pessoa atender. esperando: leads que ele ainda não atendeu.
  // respondidos e segundos: quantos ele atendeu e a soma do tempo até o primeiro atendimento de cada um, só das 8h às 20h.
  // mes ("2026-12"): só os leads que chegaram nele e as visitas dele. Vazio: tudo.
  resumoDosVendedores(mes = "") {
    const doMes = mes ? ` AND ${MES_DO_PEDIDO} = @mes` : "", quantos = (quais) => `SELECT COUNT(*) FROM pedidos_site p WHERE ${quais}${doMes}`;
    const guardado = (total, coluna) => (mes ? `COALESCE(pm.${coluna}, 0)` : total), doDono = "p.dono = u.id AND p.suspeito = 0";
    return this.db.prepare(`SELECT u.id, COALESCE(NULLIF(u.nome, ''), u.login) AS nome, SUM(po.bio = 0 AND po.excluido_em IS NULL) AS links,
        SUM(${guardado("po.abriram", "abriram")}) AS visitas, SUM(${guardado("po.comecaram", "comecaram")}) AS comecaram,
        SUM(${guardado("po.leads_antigos", "leads")} + (${quantos(DO_LINK)})) AS leads, SUM(${guardado("po.vendas_antigas + po.vendas_fora", "vendas")} + (${quantos(DO_LINK)} AND ${PEDIDO_VENDIDO})) AS vendidos,
        (${quantos(doDono)} AND ${LEAD_SEM_ATENDIMENTO}) AS esperando, (${quantos(doDono)} AND p.respondido_em IS NOT NULL) AS respondidos,
        COALESCE((SELECT SUM(${ESPERA_DO_LEAD}) FROM pedidos_site p WHERE ${doDono}${doMes} AND p.respondido_em IS NOT NULL), 0) AS segundos,
        (SELECT ${VENDEDOR_ATENDE} FROM (SELECT u.id AS dono) p) AS atende
      FROM usuarios u JOIN posts_instagram po ON po.usuario_id = u.id ${mes ? "LEFT JOIN posts_mes pm ON pm.post_id = po.id AND pm.mes = @mes" : ""} GROUP BY u.id ORDER BY leads DESC, visitas DESC, nome`).all(...(mes ? [{ mes }] : []))
      .filter((l) => l.links || l.visitas || l.leads || l.respondidos || l.esperando).map((l) => ({ ...l, atende: !!l.atende }));
  }

  // Desde quando as visitas são contadas por mês.
  visitasPorMesDesde() { return this.lerValor("linksPorMesDesde", ""); }

  // Meses que têm o que mostrar no resultado por vendedor, e desde quando as visitas são contadas por mês.
  mesesDoResumo() {
    const meses = this.db.prepare(`SELECT DISTINCT ${MES_DO_PEDIDO} AS mes FROM pedidos_site p WHERE p.post_id <> '' AND p.suspeito = 0 UNION SELECT DISTINCT mes FROM posts_mes ORDER BY mes DESC`).all().map((l) => l.mes);
    return { meses, visitasDesde: this.visitasPorMesDesde() };
  }

  obterPost(id) {
    const l = this.db.prepare("SELECT * FROM posts_instagram WHERE id = ?").get(id);
    return l ? this.linhaParaPost(l) : null;
  }

  // Post de um link aberto pelo cliente. Vale mesmo com o vendedor sem acesso: o pedido vai para o administrador.
  postPorCodigo(codigo) {
    if (typeof codigo !== "string" || !/^[a-z0-9-]{1,50}$/.test(codigo)) return null;
    const l = this.db.prepare("SELECT po.* FROM posts_instagram po JOIN usuarios u ON u.id = po.usuario_id WHERE po.codigo = ? OR po.apelido = ?").get(codigo, codigo);
    return l ? this.linhaParaPost(l) : null;
  }

  // etapa: "abriu", "comecou" (a preencher) ou "parte0" a "parte4" (respondeu a pergunta e seguiu adiante; na última, enviou
  // o pedido). Só soma: nada sobre a pessoa ou o aparelho é guardado.
  contarNoPost(id, etapa) {
    const coluna = { abriu: "abriram", comecou: "comecaram", parte0: "parte0", parte1: "parte1", parte2: "parte2", parte3: "parte3", parte4: "parte4" }[etapa];
    if (!coluna) return;
    this.db.prepare(`UPDATE posts_instagram SET ${coluna} = ${coluna} + 1 WHERE id = ?`).run(id);
    if (coluna === "abriram" || coluna === "comecaram") this.somarNoMes(id, mesDoPedido(new Date().toISOString()), { [coluna]: 1 });
    // Link só de pessoa física não faz a primeira pergunta: quem começou já passou dela.
    if (etapa === "comecou") this.db.prepare("UPDATE posts_instagram SET parte0 = parte0 + 1 WHERE id = ? AND formulario = 'PF'").run(id);
    this.db.prepare("UPDATE posts_instagram SET parte0 = MAX(parte0, parte1, parte2, parte3, parte4) WHERE id = ? AND formulario = 'PF'").run(id);
    // Quem respondeu começou, e quem começou abriu: um aviso que se perdeu no caminho não deixa uma fase maior que a anterior.
    this.db.prepare("UPDATE posts_instagram SET comecaram = MAX(comecaram, parte0, parte1, parte2, parte3, parte4) WHERE id = ?").run(id);
    this.db.prepare("UPDATE posts_instagram SET abriram = MAX(abriram, comecaram) WHERE id = ?").run(id);
  }

  criarPost(usuarioId, { titulo, formulario = "" }) {
    const id = "i" + randomUUID();
    this.db.prepare("INSERT INTO posts_instagram (id, codigo, usuario_id, criado_em, titulo, formulario) VALUES (?, ?, ?, ?, ?, ?)")
      .run(id, this.novoCodigoDePost(), usuarioId, new Date().toISOString(), titulo, formulario);
    return this.listarPosts(usuarioId).posts.find((p) => p.id === id);
  }

  alterarPost(id, { titulo, formulario = "" }) {
    this.db.prepare("UPDATE posts_instagram SET titulo = ?, formulario = ? WHERE id = ? AND bio = 0").run(titulo, formulario, id);
  }

  // Pausado, o link diz ao cliente que não está recebendo pedidos. O da bio não pausa.
  pausarPost(id, pausado) {
    this.db.prepare("UPDATE posts_instagram SET pausado_em = ? WHERE id = ? AND bio = 0").run(pausado ? new Date().toISOString() : null, id);
  }

  // O link vai para o filtro Excluídos, mas o endereço já publicado continua dele: quem ainda pedir por ele vira lead do vendedor.
  // De lá dá para pausar ou restaurar.
  excluirPost(id) {
    return this.db.prepare("UPDATE posts_instagram SET excluido_em = ? WHERE id = ? AND bio = 0 AND excluido_em IS NULL").run(new Date().toISOString(), id).changes > 0;
  }

  restaurarPost(id) {
    return this.db.prepare("UPDATE posts_instagram SET excluido_em = NULL WHERE id = ? AND bio = 0 AND excluido_em IS NOT NULL").run(id).changes > 0;
  }

  gravarConfig(cfg) {
    const st = this.db.prepare("INSERT INTO config (chave, valor) VALUES (?, ?) ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor");
    for (const k of ["nome", "fone", "empresa"]) if (cfg[k] !== undefined) st.run(k, cfg[k]);
    return this.lerConfig();
  }

  /* ---------- usuários ---------- */
  // Fora deste bloco, o hash da senha nunca acompanha os dados do usuário.
  contarUsuarios() {
    return this.db.prepare("SELECT COUNT(*) AS n FROM usuarios").get().n;
  }

  contarAdminsAtivos() {
    return this.db.prepare("SELECT COUNT(*) AS n FROM usuarios WHERE perfil = 'admin' AND ativo = 1").get().n;
  }

  listarUsuarios() {
    return this.db.prepare("SELECT * FROM usuarios ORDER BY login COLLATE NOCASE").all().map(linhaParaUsuario);
  }

  listarVisoes(limite = 500) {
    return this.db.prepare("SELECT em, admin_nome AS admin, usuario_nome AS usuario, acao FROM ver_como_log ORDER BY id DESC LIMIT ?").all(limite).map((l) => ({ ...l }));
  }

  registrarVisao(admin, alvo, acao) {
    this.db.prepare("INSERT INTO ver_como_log (em, admin_id, admin_nome, usuario_id, usuario_nome, acao) VALUES (?, ?, ?, ?, ?, ?)")
      .run(new Date().toISOString(), admin.id, admin.nome || admin.login, alvo.id, alvo.nome || alvo.login, acao);
  }

  marcarVisto(usuarioId, em) {
    this.db.prepare("UPDATE usuarios SET visto_em = ? WHERE id = ?").run(em, usuarioId);
  }

  obterUsuario(id) {
    const l = this.db.prepare("SELECT * FROM usuarios WHERE id = ?").get(id);
    return l ? linhaParaUsuario(l) : null;
  }

  obterUsuarioPorLogin(login) {
    const l = this.db.prepare("SELECT * FROM usuarios WHERE login = ?").get(String(login).trim());
    return l ? linhaParaUsuario(l) : null;
  }

  obterUsuarioPorEmail(email) {
    const valor = String(email).trim();
    if (!valor) return null;
    const l = this.db.prepare("SELECT * FROM usuarios WHERE email = ? COLLATE NOCASE").get(valor);
    return l ? linhaParaUsuario(l) : null;
  }

  // Só o hash do token fica guardado, e um pedido novo cancela os anteriores do mesmo usuário.
  criarRecuperacaoDeSenha(usuarioId, tokenHash, expiraEm) {
    this.db.prepare("DELETE FROM recuperacoes_senha WHERE usuario_id = ? OR expira_em < ?").run(usuarioId, Date.now());
    this.db.prepare("INSERT INTO recuperacoes_senha (token_hash, usuario_id, expira_em) VALUES (?, ?, ?)").run(tokenHash, usuarioId, expiraEm);
  }

  lerRecuperacaoDeSenha(tokenHash) {
    const l = this.db.prepare("SELECT usuario_id, expira_em FROM recuperacoes_senha WHERE token_hash = ?").get(tokenHash);
    return l && l.expira_em >= Date.now() ? l.usuario_id : null;
  }

  apagarRecuperacoesDeSenha(usuarioId) {
    this.db.prepare("DELETE FROM recuperacoes_senha WHERE usuario_id = ?").run(usuarioId);
  }

  lerHashDaSenha(id) {
    return this.db.prepare("SELECT senha_hash FROM usuarios WHERE id = ?").get(id)?.senha_hash ?? null;
  }

  criarUsuario({ login, senhaHash, perfil = "usuario", nome = "", fone = "", empresa = "", email = "", permissoes }) {
    const id = "u" + randomUUID();
    this.db
      .prepare("INSERT INTO usuarios (id, login, senha_hash, perfil, nome, fone, empresa, email, permissoes, ativo, criado_em) VALUES (?,?,?,?,?,?,?,?,?,1,?)")
      .run(id, login, senhaHash, perfil, nome, fone, empresa, email, permissoes ? JSON.stringify(permissoes) : "", new Date().toISOString());
    return this.obterUsuario(id);
  }

  atualizarDadosDoUsuario(id, { nome, fone, empresa, email, foto }) {
    const st = (coluna, valor) => { if (valor !== undefined) this.db.prepare(`UPDATE usuarios SET ${coluna} = ? WHERE id = ?`).run(valor, id); };
    st("nome", nome);
    st("fone", fone);
    st("empresa", empresa);
    st("email", email);
    st("foto", foto);
    return this.obterUsuario(id);
  }

  alterarSenhaDoUsuario(id, senhaHash) {
    this.db.prepare("UPDATE usuarios SET senha_hash = ? WHERE id = ?").run(senhaHash, id);
  }

  alterarAcessoDoUsuario(id, { perfil, ativo, permissoes }) {
    if (permissoes !== undefined) this.db.prepare("UPDATE usuarios SET permissoes = ? WHERE id = ?").run(JSON.stringify(permissoes), id);
    if (perfil !== undefined) this.db.prepare("UPDATE usuarios SET perfil = ? WHERE id = ?").run(perfil, id);
    if (ativo !== undefined) this.db.prepare("UPDATE usuarios SET ativo = ? WHERE id = ?").run(ativo ? 1 : 0, id);
    return this.obterUsuario(id);
  }

  // O que o usuário tem guardado no sistema. Com qualquer um destes, ele não pode ser excluído, só desativado.
  dadosDoUsuario(id) {
    const contar = (tabela) => this.db.prepare(`SELECT COUNT(*) AS n FROM ${tabela} WHERE usuario_id = ?`).get(id).n;
    return { cotacoes: contar("cotacoes"), contratos: contar("contratos"), comissoes: contar("comissao_corretoras"), resgates: contar("resgates"), baseClientes: contar("base_clientes"), mensalidades: contar("mensalidades"),
      leads: this.leadsPorVendedor().get(id)?.atendidos ?? 0 };
  }

  // Exclui o login e o que é só dele (configurações, registros do assistente, histórico de alterações).
  // Quem chama confere antes que dadosDoUsuario está zerado. Devolve o usuário excluído (para apagar a foto).
  excluirUsuario(id) {
    const u = this.obterUsuario(id);
    if (!u) return null;
    this.db.exec("BEGIN");
    try {
      this.excluirDocumentos("lixeira_arquivos", "lixeira_id IN (SELECT id FROM lixeira WHERE usuario_id = ?)", id);
      for (const tabela of ["lixeira", "avisos", "nao_receber", "recuperacoes_senha", "resgate_config", "base_clientes_config", "assinaturas", "mensalidade_log", "mensagens_prontas",
        "assistente_conversas", "assistente_acoes", "assistente_registro", "assistente_lacunas", "assistente_avaliacoes", "integracao_chaves"]) {
        this.db.prepare(`DELETE FROM ${tabela} WHERE usuario_id = ?`).run(id);
      }
      // Se ele era quem envia os lembretes das mensalidades pelo WhatsApp, a régua fica sem remetente.
      this.db.prepare("UPDATE mensalidade_config SET whatsapp_de = '' WHERE whatsapp_de = ?").run(id);
      // Os pedidos do site que ele atendia voltam para a fila da equipe, e os que vieram dos posts dele vão para o administrador.
      this.db.prepare("UPDATE pedidos_site SET atendido_por = '', atendido_em = NULL WHERE atendido_por = ?").run(id);
      this.db.prepare("UPDATE pedidos_site SET dono = '', nota = '', motivo_perda = '', perdido_em = NULL WHERE dono = ?").run(id);
      this.db.prepare("INSERT OR IGNORE INTO apelidos_usados (apelido) SELECT apelido FROM posts_instagram WHERE usuario_id = ? AND apelido <> ''").run(id);
      this.db.prepare("DELETE FROM posts_mes WHERE post_id IN (SELECT id FROM posts_instagram WHERE usuario_id = ?)").run(id);
      this.excluirDocumentos("posts_instagram", "usuario_id = ?", id);
      this.db.prepare("DELETE FROM usuarios WHERE id = ?").run(id);
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
    this.apagarDocumentosExcluidos();
    return u;
  }

  /* ---------- mensalidades do sistema ---------- */
  // Cada corretor (perfil usuário) tem no máximo uma assinatura; cada mês vira uma mensalidade, paga ou não.
  obterAssinatura(usuarioId) {
    const l = this.db.prepare("SELECT * FROM assinaturas WHERE usuario_id = ?").get(usuarioId);
    return l ? linhaParaAssinatura(l) : null;
  }

  // Grava a assinatura. Os meses ainda não pagos que não venceram passam a usar o valor e o dia novos;
  // os pagos e os atrasados ficam como estavam. Meses não pagos de antes do novo início saem.
  gravarAssinatura(usuarioId, { valor, dia, inicio, ativa = true, observacao = "" }, hoje) {
    const atual = this.obterAssinatura(usuarioId);
    this.db.prepare(`INSERT INTO assinaturas (usuario_id, valor, dia, inicio, ativa, observacao, bloqueado, criado_em) VALUES (?, ?, ?, ?, ?, ?, 0, ?)
      ON CONFLICT (usuario_id) DO UPDATE SET valor = excluded.valor, dia = excluded.dia, inicio = excluded.inicio, ativa = excluded.ativa, observacao = excluded.observacao`)
      .run(usuarioId, valor, dia, inicio, ativa ? 1 : 0, observacao, new Date().toISOString());
    if (atual) {
      this.db.prepare("DELETE FROM mensalidades WHERE usuario_id = ? AND pago_em IS NULL AND dispensada = 0 AND competencia < ?").run(usuarioId, inicio);
      const abertas = this.db.prepare("SELECT id, competencia FROM mensalidades WHERE usuario_id = ? AND pago_em IS NULL AND dispensada = 0 AND vencimento >= ?").all(usuarioId, hoje);
      const mudar = this.db.prepare("UPDATE mensalidades SET valor = ?, vencimento = ? WHERE id = ?");
      for (const m of abertas) mudar.run(valor, `${m.competencia}-${String(dia).padStart(2, "0")}`, m.id);
    }
    this.gerarMensalidades(hoje);
    return this.obterAssinatura(usuarioId);
  }

  // Cria os meses que já deveriam existir (do início até agora) das assinaturas ativas de corretores.
  gerarMensalidades(hoje) {
    const assinaturas = this.db.prepare(`SELECT a.* FROM assinaturas a JOIN usuarios u ON u.id = a.usuario_id
      WHERE a.ativa = 1 AND u.perfil = 'usuario'`).all().map(linhaParaAssinatura);
    const incluir = this.db.prepare("INSERT OR IGNORE INTO mensalidades (id, usuario_id, competencia, vencimento, valor, criado_em) VALUES (?, ?, ?, ?, ?, ?)");
    let novas = 0;
    const agora = new Date().toISOString();
    for (const a of assinaturas) {
      for (const c of competenciasDevidas(a, hoje)) novas += incluir.run("m" + randomUUID(), a.usuarioId, c, vencimentoDe(c, a.dia), a.valor, agora).changes;
    }
    return novas;
  }

  listarMensalidades(usuarioId) {
    const sql = `SELECT * FROM mensalidades ${usuarioId ? "WHERE usuario_id = ?" : ""} ORDER BY competencia DESC`;
    return this.db.prepare(sql).all(...(usuarioId ? [usuarioId] : [])).map(linhaParaMensalidade);
  }

  obterMensalidade(id) {
    const l = this.db.prepare("SELECT * FROM mensalidades WHERE id = ?").get(id);
    return l ? linhaParaMensalidade(l) : null;
  }

  // Marca ou desmarca o pagamento de um mês (pagoEm null = voltar para não pago). Pagar tira a dispensa.
  registrarPagamento(id, { pagoEm, forma = "", observacao }) {
    this.db.prepare("UPDATE mensalidades SET pago_em = ?, forma = ?, dispensada = CASE WHEN ? IS NULL THEN dispensada ELSE 0 END WHERE id = ?").run(pagoEm, pagoEm ? forma : "", pagoEm, id);
    if (observacao !== undefined) this.db.prepare("UPDATE mensalidades SET observacao = ? WHERE id = ?").run(observacao, id);
    return this.obterMensalidade(id);
  }

  // Dispensa (ex.: cortesia) um mês não pago, ou desfaz a dispensa. O mês continua na lista, sem ser cobrado.
  dispensarMensalidade(id, dispensada) {
    this.db.prepare("UPDATE mensalidades SET dispensada = ? WHERE id = ? AND pago_em IS NULL").run(dispensada ? 1 : 0, id);
    return this.obterMensalidade(id);
  }

  lerConfigMensalidade() {
    const l = this.db.prepare("SELECT dias_bloqueio FROM mensalidade_config WHERE id = 1").get();
    return { diasBloqueio: l?.dias_bloqueio ?? 0 };
  }

  gravarConfigMensalidade({ diasBloqueio }) {
    this.db.prepare(`INSERT INTO mensalidade_config (id, dias_bloqueio) VALUES (1, ?)
      ON CONFLICT (id) DO UPDATE SET dias_bloqueio = excluded.dias_bloqueio`).run(diasBloqueio);
    return this.lerConfigMensalidade();
  }

  lerRegua() {
    const l = this.db.prepare("SELECT * FROM mensalidade_config WHERE id = 1").get();
    return {
      antes: l?.lembrete_antes ?? 5, noDia: (l?.lembrete_dia ?? 1) === 1, depois: l?.lembrete_depois ?? 3,
      whatsapp: l?.canal_whatsapp === 1, email: l?.canal_email === 1, comoPagar: l?.como_pagar ?? "", whatsappDe: l?.whatsapp_de ?? "",
    };
  }

  gravarRegua({ antes, noDia, depois, whatsapp, email, comoPagar, whatsappDe }) {
    this.db.prepare(`INSERT INTO mensalidade_config (id, lembrete_antes, lembrete_dia, lembrete_depois, canal_whatsapp, canal_email, como_pagar, whatsapp_de)
      VALUES (1, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET lembrete_antes = excluded.lembrete_antes, lembrete_dia = excluded.lembrete_dia, lembrete_depois = excluded.lembrete_depois,
        canal_whatsapp = excluded.canal_whatsapp, canal_email = excluded.canal_email, como_pagar = excluded.como_pagar, whatsapp_de = excluded.whatsapp_de`)
      .run(antes, noDia ? 1 : 0, depois, whatsapp ? 1 : 0, email ? 1 : 0, comoPagar, whatsappDe);
    return this.lerRegua();
  }

  // Meses ainda a receber de cobranças ativas, com o corretor, para a régua escolher o que avisar.
  mensalidadesParaLembrar() {
    return this.db.prepare(`SELECT m.*, u.nome AS u_nome, u.login AS u_login, u.fone AS u_fone, u.email AS u_email, u.ativo AS u_ativo, a.bloqueado AS a_bloqueado
      FROM mensalidades m JOIN assinaturas a ON a.usuario_id = m.usuario_id JOIN usuarios u ON u.id = m.usuario_id
      WHERE m.pago_em IS NULL AND m.dispensada = 0 AND a.ativa = 1 AND u.perfil = 'usuario'
      ORDER BY m.vencimento`).all().map((l) => ({
      ...linhaParaMensalidade(l),
      corretor: { id: l.usuario_id, nome: l.u_nome, login: l.u_login, fone: l.u_fone, email: l.u_email, ativo: !!l.u_ativo, bloqueado: !!l.a_bloqueado },
    }));
  }

  lembreteEnviado(mensalidadeId, etapa, canal) {
    return !!this.db.prepare("SELECT 1 FROM mensalidade_lembretes WHERE mensalidade_id = ? AND etapa = ? AND canal = ?").get(mensalidadeId, etapa, canal);
  }

  marcarLembrete(mensalidadeId, etapa, canal) {
    this.db.prepare("INSERT OR IGNORE INTO mensalidade_lembretes (mensalidade_id, etapa, canal, enviado_em) VALUES (?, ?, ?, ?)")
      .run(mensalidadeId, etapa, canal, new Date().toISOString());
  }

  desmarcarLembrete(mensalidadeId, etapa, canal) {
    this.db.prepare("DELETE FROM mensalidade_lembretes WHERE mensalidade_id = ? AND etapa = ? AND canal = ?").run(mensalidadeId, etapa, canal);
  }

  // Bloqueio automático: com o bloqueio ligado, o corretor com um mês atrasado há mais dias que o escolhido
  // tem o login desativado. Quando o atraso é pago (ou a cobrança é pausada, ou o bloqueio é desligado),
  // quem foi bloqueado por aqui volta a entrar; quem o administrador desativou à mão continua desativado.
  aplicarBloqueios(hoje) {
    const { diasBloqueio } = this.lerConfigMensalidade();
    const limite = diasBloqueio > 0 ? somarDias(hoje, -diasBloqueio) : null;
    const linhas = this.db.prepare(`SELECT a.usuario_id, a.ativa, a.bloqueado, u.ativo, u.perfil,
        (SELECT MIN(vencimento) FROM mensalidades m WHERE m.usuario_id = a.usuario_id AND m.pago_em IS NULL AND m.dispensada = 0) AS mais_antiga
      FROM assinaturas a JOIN usuarios u ON u.id = a.usuario_id`).all();
    const bloqueados = [], liberados = [];
    // Aqui ninguém clicou para bloquear: os administradores ficam sabendo dos leads que passaram para eles.
    const avisarDosLeads = (id) => {
      const { novos = 0, abertos = 0 } = this.leadsPorVendedor().get(id) ?? {}, u = this.obterUsuario(id), parados = abertos - novos;
      if (!abertos || u.permissoes.posts !== "editar") return;
      const texto = [`O login de ${u.nome || u.login} foi bloqueado por mensalidade atrasada.`,
        novos ? `${novos === 1 ? "1 lead do Instagram sem atendimento passou" : `${novos} leads do Instagram sem atendimento passaram`} para você em Leads Site.` : "",
        parados > 0 ? `${parados === 1 ? "1 lead que ele atendia ficou parado" : `${parados} leads que ele atendia ficaram parados`}: repasse em Configurações > Usuários, em Mais ações.` : ""].filter(Boolean).join(" ");
      for (const a of this.listarUsuarios()) if (a.perfil === "admin" && a.ativo) this.criarAviso({ usuarioId: a.id, tipo: "site", texto, alvo: id });
    };
    for (const l of linhas) {
      const deveBloquear = !!limite && l.ativa === 1 && l.perfil === "usuario" && !!l.mais_antiga && l.mais_antiga < limite;
      if (deveBloquear && l.ativo === 1) {
        this.db.prepare("UPDATE usuarios SET ativo = 0 WHERE id = ?").run(l.usuario_id);
        this.db.prepare("UPDATE assinaturas SET bloqueado = 1 WHERE usuario_id = ?").run(l.usuario_id);
        bloqueados.push(l.usuario_id);
        avisarDosLeads(l.usuario_id);
        this.registrarAlteracao(l.usuario_id, "Sistema", `Login bloqueado: atraso de mais de ${diasBloqueio} ${diasBloqueio === 1 ? "dia" : "dias"}.`);
      } else if (!deveBloquear && l.bloqueado === 1) {
        if (l.ativo === 0) this.db.prepare("UPDATE usuarios SET ativo = 1 WHERE id = ?").run(l.usuario_id);
        this.db.prepare("UPDATE assinaturas SET bloqueado = 0 WHERE usuario_id = ?").run(l.usuario_id);
        liberados.push(l.usuario_id);
        this.registrarAlteracao(l.usuario_id, "Sistema", "Login liberado: o bloqueio por atraso saiu.");
      }
    }
    return { bloqueados, liberados };
  }

  // Registro de alterações: cada linha diz quem fez o quê na cobrança de um corretor.
  registrarAlteracao(usuarioId, autor, descricao) {
    if (!descricao) return;
    this.db.prepare("INSERT INTO mensalidade_log (id, usuario_id, em, autor, descricao) VALUES (?, ?, ?, ?, ?)")
      .run("l" + randomUUID(), usuarioId, new Date().toISOString(), autor || "", descricao);
  }

  listarAlteracoes(usuarioId, limite = 50) {
    return this.db.prepare("SELECT em, autor, descricao FROM mensalidade_log WHERE usuario_id = ? ORDER BY em DESC, rowid DESC LIMIT ?")
      .all(usuarioId, limite).map((l) => ({ em: l.em, autor: l.autor, descricao: l.descricao }));
  }

  /* ---------- assistente ---------- */
  // A conversa guarda as mensagens exatamente como a API devolveu (com os blocos de raciocínio): elas voltam
  // inteiras a cada pergunta. As notas são avisos do sistema (ex.: ação confirmada) que entram na próxima pergunta.
  criarConversaAssistente(usuarioId, titulo, agora = new Date().toISOString()) {
    const id = "k" + randomUUID();
    this.db.prepare("INSERT INTO assistente_conversas (id, usuario_id, titulo, criada_em, atualizada_em) VALUES (?, ?, ?, ?, ?)")
      .run(id, usuarioId, titulo, agora, agora);
    return this.obterConversaAssistente(id);
  }

  obterConversaAssistente(id) {
    const l = this.db.prepare("SELECT * FROM assistente_conversas WHERE id = ?").get(id);
    return l ? {
      id: l.id, usuarioId: l.usuario_id, titulo: l.titulo, mensagens: JSON.parse(l.mensagens), notas: JSON.parse(l.notas),
      criadaEm: l.criada_em, atualizadaEm: l.atualizada_em,
    } : null;
  }

  listarConversasAssistente(usuarioId, limite = 30) {
    return this.db.prepare("SELECT id, titulo, atualizada_em FROM assistente_conversas WHERE usuario_id = ? ORDER BY atualizada_em DESC LIMIT ?")
      .all(usuarioId, limite).map((l) => ({ id: l.id, titulo: l.titulo, atualizadaEm: l.atualizada_em }));
  }

  gravarConversaAssistente(id, { titulo, mensagens, notas }, agora = new Date().toISOString()) {
    this.db.prepare("UPDATE assistente_conversas SET titulo = ?, mensagens = ?, notas = ?, atualizada_em = ? WHERE id = ?")
      .run(titulo, JSON.stringify(mensagens), JSON.stringify(notas), agora, id);
  }

  // Apagar a conversa cancela as ações que ainda esperavam confirmação; o registro fica.
  excluirConversaAssistente(id, agora = new Date().toISOString()) {
    this.db.prepare("UPDATE assistente_acoes SET situacao = 'cancelada', resultado = 'Conversa apagada.', resolvida_em = ? WHERE conversa_id = ? AND situacao IN ('pendente', 'confirmando')")
      .run(agora, id);
    return this.db.prepare("DELETE FROM assistente_conversas WHERE id = ?").run(id).changes > 0;
  }

  criarAcaoAssistente({ usuarioId, conversaId, tipo, resumo, requisicao }, agora = new Date().toISOString()) {
    const id = "a" + randomUUID();
    this.db.prepare("INSERT INTO assistente_acoes (id, usuario_id, conversa_id, tipo, resumo, requisicao, criada_em) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(id, usuarioId, conversaId, tipo, resumo, JSON.stringify(requisicao), agora);
    return this.obterAcaoAssistente(id);
  }

  obterAcaoAssistente(id) {
    const l = this.db.prepare("SELECT * FROM assistente_acoes WHERE id = ?").get(id);
    return l ? {
      id: l.id, usuarioId: l.usuario_id, conversaId: l.conversa_id, tipo: l.tipo, resumo: l.resumo, requisicao: JSON.parse(l.requisicao),
      situacao: l.situacao, resultado: l.resultado, criadaEm: l.criada_em, resolvidaEm: l.resolvida_em,
    } : null;
  }

  // Muda a situação só a partir da esperada, para dois cliques não confirmarem a mesma ação duas vezes.
  mudarAcaoAssistente(id, de, para, resultado = "", agora = new Date().toISOString()) {
    return this.db.prepare("UPDATE assistente_acoes SET situacao = ?, resultado = ?, resolvida_em = ? WHERE id = ? AND situacao = ?")
      .run(para, resultado, agora, id, de).changes > 0;
  }

  registrarAssistente({ usuarioId = "", conversaId = "", tipo, detalhe = "" }, agora = new Date().toISOString()) {
    this.db.prepare("INSERT INTO assistente_registro (usuario_id, conversa_id, em, tipo, detalhe) VALUES (?, ?, ?, ?, ?)")
      .run(usuarioId, conversaId, agora, tipo, typeof detalhe === "string" ? detalhe : JSON.stringify(detalhe));
  }

  listarRegistroAssistente({ usuarioId, limite = 100 } = {}) {
    const sql = `SELECT usuario_id, conversa_id, em, tipo, detalhe FROM assistente_registro ${usuarioId === undefined ? "" : "WHERE usuario_id = ?"} ORDER BY id DESC LIMIT ?`;
    const args = usuarioId === undefined ? [limite] : [usuarioId, limite];
    return this.db.prepare(sql).all(...args).map((l) => ({ usuarioId: l.usuario_id, conversaId: l.conversa_id, em: l.em, tipo: l.tipo, detalhe: l.detalhe }));
  }

  // Pergunta que o assistente não soube responder (ou respondeu só com trechos do manual). A mesma pergunta
  // (pela chave: o texto normalizado) soma vezes; resolvida ou ignorada que volta a aparecer reabre.
  registrarLacunaAssistente({ chave, pergunta, tipo = "sem_resposta", usuarioId = "" }, agora = new Date().toISOString()) {
    const atual = this.db.prepare("SELECT id FROM assistente_lacunas WHERE chave = ?").get(chave);
    if (atual) {
      this.db.prepare("UPDATE assistente_lacunas SET vezes = vezes + 1, ultima_em = ?, pergunta = ?, tipo = ?, usuario_id = ?, situacao = CASE WHEN situacao = 'ignorada' THEN 'ignorada' ELSE 'aberta' END WHERE id = ?")
        .run(agora, pergunta, tipo, usuarioId, atual.id);
      return;
    }
    this.db.prepare("INSERT INTO assistente_lacunas (id, chave, pergunta, tipo, usuario_id, primeira_em, ultima_em) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run("l" + randomUUID(), chave, pergunta, tipo, usuarioId, agora, agora);
  }

  listarLacunasAssistente({ situacao = "aberta", limite = 100 } = {}) {
    return this.db.prepare("SELECT * FROM assistente_lacunas WHERE situacao = ? ORDER BY vezes DESC, ultima_em DESC LIMIT ?").all(situacao, limite)
      .map((l) => ({ id: l.id, pergunta: l.pergunta, tipo: l.tipo, vezes: l.vezes, usuarioId: l.usuario_id, situacao: l.situacao, primeiraEm: l.primeira_em, ultimaEm: l.ultima_em }));
  }

  mudarLacunaAssistente(id, situacao) {
    return this.db.prepare("UPDATE assistente_lacunas SET situacao = ? WHERE id = ?").run(situacao, id).changes > 0;
  }

  // Avaliação de uma resposta (👍 = 1, 👎 = -1); avaliar de novo a mesma resposta troca a nota.
  avaliarRespostaAssistente({ usuarioId, conversaId, indice, pergunta, resposta, nota, comentario = "" }, agora = new Date().toISOString()) {
    this.db.prepare(`INSERT INTO assistente_avaliacoes (id, usuario_id, conversa_id, indice, pergunta, resposta, nota, comentario, em) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (usuario_id, conversa_id, indice) DO UPDATE SET nota = excluded.nota, comentario = excluded.comentario, em = excluded.em, situacao = 'aberta'`)
      .run("v" + randomUUID(), usuarioId, conversaId, indice, pergunta, resposta, nota, comentario, agora);
  }

  listarAvaliacoesAssistente({ nota, situacao = "aberta", limite = 100 } = {}) {
    return this.db.prepare(`SELECT * FROM assistente_avaliacoes WHERE situacao = ? ${nota === undefined ? "" : "AND nota = ?"} ORDER BY em DESC LIMIT ?`)
      .all(...(nota === undefined ? [situacao, limite] : [situacao, nota, limite]))
      .map((l) => ({ id: l.id, usuarioId: l.usuario_id, conversaId: l.conversa_id, indice: l.indice, pergunta: l.pergunta, resposta: l.resposta, nota: l.nota, comentario: l.comentario, situacao: l.situacao, em: l.em }));
  }

  mudarAvaliacaoAssistente(id, situacao) {
    return this.db.prepare("UPDATE assistente_avaliacoes SET situacao = ? WHERE id = ?").run(situacao, id).changes > 0;
  }

  // Números para o painel: perguntas, sem resposta, avaliações e ações, no período (desde a data dada).
  indicadoresAssistente(desde) {
    const conta = (sql, ...a) => this.db.prepare(sql).get(...a).n;
    return {
      perguntas: conta("SELECT COUNT(*) n FROM assistente_registro WHERE tipo = 'pergunta' AND em >= ?", desde),
      semResposta: conta("SELECT COUNT(*) n FROM assistente_registro WHERE tipo IN ('sem_resposta', 'resposta_fraca') AND em >= ?", desde),
      erros: conta("SELECT COUNT(*) n FROM assistente_registro WHERE tipo = 'erro' AND em >= ?", desde),
      uteis: conta("SELECT COUNT(*) n FROM assistente_avaliacoes WHERE nota > 0 AND em >= ?", desde),
      naoUteis: conta("SELECT COUNT(*) n FROM assistente_avaliacoes WHERE nota < 0 AND em >= ?", desde),
      acoes: Object.fromEntries(this.db.prepare("SELECT situacao, COUNT(*) n FROM assistente_acoes WHERE criada_em >= ? GROUP BY situacao").all(desde).map((l) => [l.situacao, l.n])),
      usuarios: conta("SELECT COUNT(DISTINCT usuario_id) n FROM assistente_registro WHERE tipo = 'pergunta' AND em >= ?", desde),
    };
  }

  /* Base de conhecimento do assistente */
  listarConhecimentoAssistente({ situacao } = {}) {
    return this.db.prepare(`SELECT * FROM assistente_conhecimento ${situacao ? "WHERE situacao = ?" : ""} ORDER BY CASE situacao WHEN 'pendente' THEN 0 WHEN 'aprovado' THEN 1 ELSE 2 END, atualizado_em DESC`)
      .all(...(situacao ? [situacao] : [])).map(conhecimentoDaLinha);
  }

  obterConhecimentoAssistente(id) {
    const l = this.db.prepare("SELECT * FROM assistente_conhecimento WHERE id = ?").get(id);
    return l ? conhecimentoDaLinha(l) : null;
  }

  salvarConhecimentoAssistente({ id, perguntas, resposta, origem = "", autor = "" }, agora = new Date().toISOString()) {
    if (id) {
      // Editar volta para revisão: só o texto aprovado entra nas respostas.
      const mudou = this.db.prepare("UPDATE assistente_conhecimento SET perguntas = ?, resposta = ?, situacao = 'pendente', aprovado_por = '', aprovado_em = NULL, atualizado_em = ? WHERE id = ?")
        .run(perguntas, resposta, agora, id).changes > 0;
      return mudou ? this.obterConhecimentoAssistente(id) : null;
    }
    const novo = "h" + randomUUID();
    this.db.prepare("INSERT INTO assistente_conhecimento (id, perguntas, resposta, origem, criado_por, criado_em, atualizado_em) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(novo, perguntas, resposta, origem, autor, agora, agora);
    return this.obterConhecimentoAssistente(novo);
  }

  mudarConhecimentoAssistente(id, situacao, autor = "", agora = new Date().toISOString()) {
    const aprovado = situacao === "aprovado";
    return this.db.prepare("UPDATE assistente_conhecimento SET situacao = ?, aprovado_por = ?, aprovado_em = ?, atualizado_em = ? WHERE id = ?")
      .run(situacao, aprovado ? autor : "", aprovado ? agora : null, agora, id).changes > 0;
  }

  excluirConhecimentoAssistente(id) {
    return this.db.prepare("DELETE FROM assistente_conhecimento WHERE id = ?").run(id).changes > 0;
  }

  usarConhecimentoAssistente(id) {
    this.db.prepare("UPDATE assistente_conhecimento SET usos = usos + 1 WHERE id = ?").run(id);
  }

  // O login está desativado pelo atraso da mensalidade (e não pelo administrador).
  bloqueadoPorMensalidade(usuarioId) {
    return this.db.prepare("SELECT bloqueado FROM assinaturas WHERE usuario_id = ?").get(usuarioId)?.bloqueado === 1;
  }

  // Rotina das mensalidades: cria os meses que faltam e aplica o bloqueio automático.
  processarMensalidades(hoje) {
    const novas = this.gerarMensalidades(hoje);
    return { novas, ...this.aplicarBloqueios(hoje) };
  }

  /* ---------- backup ---------- */
  // VACUUM INTO gera uma cópia consistente do banco, mesmo com o servidor em uso. Os documentos e as imagens ainda
  // precisam entrar nela (completarCopia), para o backup continuar sendo um arquivo só.
  copiarBanco(destino) {
    this.db.prepare("VACUUM INTO ?").run(destino);
  }

  gravarBackup(destino, pastaImagens) {
    try {
      this.copiarBanco(destino);
      completarCopia(destino, { pastaImagens, pastaDocumentos: this.pastaDocumentos });
    } catch (e) {
      rmSync(destino, { force: true });
      throw e;
    }
  }

  gerarBackup(pastaImagens) {
    const destino = join(tmpdir(), `cotador-backup-${randomUUID()}.db`);
    try {
      this.gravarBackup(destino, pastaImagens);
      return readFileSync(destino);
    } finally {
      rmSync(destino, { force: true });
    }
  }

  // Valida o arquivo numa cópia temporária antes de trocar o banco em uso. Com o caminho de um arquivo no lugar dos
  // dados, ele mesmo é usado como temporário (e apagado no fim): um backup grande não precisa caber na memória.
  restaurar(dados, caminhoCopiaSeguranca, pastaImagens) {
    const temporario = typeof dados === "string" ? dados : join(tmpdir(), `cotador-restaurar-${randomUUID()}.db`);
    try {
      if (typeof dados !== "string") writeFileSync(temporario, dados);
      const inicio = Buffer.alloc(16), f = openSync(temporario, "r");
      try { readSync(f, inicio, 0, 16, 0); } finally { closeSync(f); }
      if (inicio.toString("latin1") !== "SQLite format 3\0") throw new ErroBackup("Este arquivo não é um backup do cotador.");
      let imagens = [];
      let versaoDoBackup;
      const teste = new DatabaseSync(temporario);
      try {
        const nomes = teste.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((t) => t.name);
        if (!["planos", "cotacoes", "config"].every((t) => nomes.includes(t))) {
          throw new ErroBackup("Este arquivo não é um backup do cotador.");
        }
        versaoDoBackup = teste.prepare("PRAGMA user_version").get().user_version;
        migrar(teste);
        // Backups antigos não têm imagens. As imagens saem do banco, que não precisa carregá-las.
        if (nomes.includes(TABELA_IMAGENS)) {
          imagens = teste.prepare(`SELECT nome, dados FROM ${TABELA_IMAGENS}`).all();
          if (!imagens.every((i) => imagemValida(i.nome, Buffer.from(i.dados)))) {
            throw new ErroBackup("Este backup traz um arquivo que não é uma imagem válida.");
          }
          teste.exec(`DROP TABLE ${TABELA_IMAGENS}; VACUUM`);
        }
      } catch (e) {
        throw e instanceof ErroBackup ? e : new ErroBackup("Não consegui ler este backup: " + e.message);
      } finally {
        teste.close();
      }
      // Outra restauração no mesmo minuto não passa por cima da cópia da primeira.
      let seguranca = caminhoCopiaSeguranca;
      for (let i = 2; seguranca && existsSync(seguranca); i++) seguranca = caminhoCopiaSeguranca.replace(/(\.db)?$/, `-${i}.db`);
      if (seguranca) this.gravarBackup(seguranca, pastaImagens);
      // Nenhuma imagem atual é apagada: um backup antigo ainda pode depender dela.
      if (pastaImagens && imagens.length) {
        mkdirSync(pastaImagens, { recursive: true });
        for (const i of imagens) writeFileSync(join(pastaImagens, i.nome), i.dados);
      }
      this.fechar();
      let copiou = false;
      try {
        copyFileSync(temporario, this.caminho);
        copiou = true;
      } finally {
        this.abrir(copiou ? versaoDoBackup : undefined);
      }
      if (caminhoCopiaSeguranca) this.apagarDocumentosSemDono();
    } finally {
      rmSync(temporario, { force: true });
    }
  }
}

export class ErroBackup extends Error {}
export class ErroLixeira extends Error {}

const TABELA_IMAGENS = "backup_imagens";

export function tipoImagem(b) {
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b.length > 12 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return "webp";
  return null;
}

// O nome vem de um arquivo enviado: sem caminho, e com a extensão de acordo com o conteúdo.
function imagemValida(nome, dados) {
  const m = /^[\w-]+\.(png|jpg|webp)$/.exec(String(nome));
  return !!m && tipoImagem(dados) === m[1];
}

// Termina a cópia do banco feita com VACUUM INTO: põe nela os documentos e as imagens e confere se ficou boa.
export function completarCopia(caminho, { pastaImagens, pastaDocumentos } = {}) {
  let faltando = 0;
  const copia = new DatabaseSync(caminho);
  try {
    copia.exec("PRAGMA journal_mode = MEMORY");
    if (pastaDocumentos) faltando = guardarDocumentosNaCopia(copia, pastaDocumentos);
  } finally {
    copia.close();
  }
  if (pastaImagens && existsSync(pastaImagens)) guardarImagensNoBackup(caminho, pastaImagens);
  const pronta = new DatabaseSync(caminho, { readOnly: true });
  try {
    if (pronta.prepare("PRAGMA quick_check").get().quick_check !== "ok") throw new Error("a cópia ficou com defeito");
  } finally {
    pronta.close();
  }
  return { faltando };
}

function guardarImagensNoBackup(caminhoBanco, pasta) {
  const copia = new DatabaseSync(caminhoBanco);
  try {
    copia.exec(`CREATE TABLE ${TABELA_IMAGENS} (nome TEXT PRIMARY KEY, dados BLOB NOT NULL)`);
    const inserir = copia.prepare(`INSERT INTO ${TABELA_IMAGENS} (nome, dados) VALUES (?, ?)`);
    for (const item of readdirSync(pasta, { withFileTypes: true })) {
      if (!item.isFile()) continue;
      const dados = readFileSync(join(pasta, item.name));
      if (imagemValida(item.name, dados)) inserir.run(item.name, dados);
    }
  } finally {
    copia.close();
  }
}
