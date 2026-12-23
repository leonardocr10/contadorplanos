// Regras dos leads usadas no servidor e nas telas.
// Por que o lead não virou venda (em Anotar).
export const MOTIVOS_DA_PERDA = ["Preço", "Fechou com outra pessoa", "Não respondeu", "Desistiu do plano", "Sem plano para a cidade ou a idade", "Telefone errado", "Outro motivo"];
// Lead parado: depois deste tempo sem atendimento, o vendedor é avisado (só no horário de atendimento).
export const MINUTOS_DE_ESPERA = 30;
// Horário de atendimento dos leads, todos os dias, em Brasília: os avisos só saem nele, e o tempo até o primeiro atendimento
// só conta nele.
export const HORARIO_DOS_LEADS = { inicio: 8, fim: 20 };
// O pedido sai do sistema depois deste tempo sem movimento. O mesmo prazo aparece na página de privacidade.
export const MESES_DO_LEAD = 12;
// Lead que o vendedor não atendeu em um dia: o administrador fica sabendo, só com a quantidade.
export const HORAS_PARA_O_ADMIN = 24;

// Os campos que o cliente preenche e que podem mudar de um pedido para o outro (o WhatsApp é o mesmo, com ou sem o 9).
const CAMPOS_DO_CLIENTE = ["cliente", "empresa", "uf", "municipio", "nascimentos", "acomodacao", "profissao", "preferencia", "cnpj"];
const simples = (v) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
// Maiúsculas, acentos e espaços a mais não são dados diferentes: "JOANA LIMA" e "Joana Lima" é a mesma resposta.
export const mesmosDados = (a, b) => CAMPOS_DO_CLIENTE.every((c) => simples(a[c]) === simples(b[c]));
// O que o número do menu conta: ninguém atendeu, ou o cliente pediu de novo e ninguém abriu. O servidor conta igual (LEAD_PEDE_ATENCAO, em db.js).
export const pedeAtencao = (p) => !p.suspeito && !["perdido", "vendido"].includes(p.situacao) && (p.situacao === "novo" || !!p.rever);
// Chegou um pedido mais novo, com dados diferentes dos que estão à mostra, e ninguém conferiu ainda.
export const temDadosNovos = (p) => !!p.rever && (p.anteriores ?? []).some((a) => a.em > p.dadosEm && !mesmosDados(a, p));
