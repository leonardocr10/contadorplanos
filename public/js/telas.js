// Telas que o administrador libera para cada usuário, na ordem do menu. É a lista única do sistema:
// a tela de usuários, o servidor e as permissões saem daqui. Todo menu novo precisa entrar nesta lista
// (ou em VIEW_PARA_TELA, se for parte de outra tela, ou em VIEWS_DE_ADMIN, se for só do administrador); um teste confere que nenhum menu fica de fora.
// "padrao" vale para quem não tem a tela salva; "herdaDe" copia o acesso de outra tela nesse caso,
// para quem já usava a tela nova por ela antes da separação.
export const TELAS_DO_SISTEMA = [
  { tela: "cotacao", nome: "Nova Cotação", padrao: "editar" },
  { tela: "historico", nome: "Histórico", padrao: "editar" },
  { tela: "aceites", nome: "Aceites", padrao: "editar" },
  { tela: "planos", nome: "Tabelas de Valores", padrao: "ver" },
  { tela: "documentos", nome: "Documentos", padrao: "ver" },
  { tela: "contratos", nome: "Contratos Vendidos", padrao: "editar" },
  // O Financeiro (comissões) começa fechado: o administrador libera para quem precisar.
  { tela: "financeiro", nome: "Financeiro", padrao: "nenhum" },
  { tela: "resgate", nome: "Resgate", padrao: "editar", herdaDe: "historico" },
  // O texto do WhatsApp de cada plano vendido: cada login escreve as suas; as do administrador são a padrão.
  { tela: "mensagens", nome: "Mensagens Prontas", padrao: "editar" },
  // O assistente não é um menu: é o botão flutuante. "ver" conversa e consulta; "editar" também propõe ações,
  // que só acontecem com a confirmação do usuário e com a permissão da tela de cada ação.
  { tela: "assistente", nome: "Assistente", padrao: "editar" },
];

// Itens do menu que são parte de outra tela na permissão (os submenus do Financeiro).
export const VIEW_PARA_TELA = { regras: "financeiro", comissoes: "financeiro" };
// Itens do menu só do administrador: não aparecem para os outros nem na tela de usuários, porque não há o que liberar.
export const VIEWS_DE_ADMIN = ["clientes"];
// Itens do menu que todo login vê, sem liberação.
export const VIEWS_LIVRES = ["configuracoes", "manual"];
