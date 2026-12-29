// Telas que o administrador libera para cada usuário, na ordem do menu. É a lista única do sistema:
// a tela de usuários, o servidor e as permissões saem daqui. Todo menu novo precisa entrar nesta lista
// (ou em VIEW_PARA_TELA, se for parte de outra tela); um teste confere que nenhum menu fica de fora.
// "padrao" vale para quem não tem a tela salva; "herdaDe" copia o acesso de outra tela nesse caso,
// para quem já usava a tela nova por ela antes da separação.
export const TELAS_DO_SISTEMA = [
  // As pendências do dia e os resultados do mês: uma liberação só.
  { tela: "inicio", nome: "Início", padrao: "ver" },
  // Leads Site: pedidos de cotação feitos na página do site, com os dados de clientes da equipe toda: começa fechada.
  { tela: "site", nome: "Leads Site", padrao: "nenhum" },
  // Leads Instagram: cada vendedor gera o link de cada post dele; os leads desse link são só dele.
  { tela: "posts", nome: "Leads Instagram", padrao: "editar" },
  { tela: "cotacao", nome: "Nova Cotação", padrao: "editar" },
  { tela: "historico", nome: "Histórico", padrao: "editar" },
  { tela: "aceites", nome: "Aceites", padrao: "editar" },
  { tela: "planos", nome: "Tabelas de Valores", padrao: "ver" },
  { tela: "documentos", nome: "Documentos", padrao: "ver" },
  { tela: "contratos", nome: "Contratos Vendidos", padrao: "editar" },
  // O Financeiro (comissões) começa fechado: o administrador libera para quem precisar.
  { tela: "financeiro", nome: "Financeiro", padrao: "nenhum" },
  { tela: "resgate", nome: "Resgate", padrao: "editar", herdaDe: "historico" },
  // Envia mensagens sozinha pelo WhatsApp do login: começa fechada, e o administrador libera para quem precisar.
  { tela: "clientes", nome: "Base de Clientes", padrao: "nenhum" },
  // Compara o plano que o cliente tem com o novo e gera a imagem para o WhatsApp. Nada fica salvo.
  { tela: "estudo", nome: "Estudo de Troca", padrao: "editar", herdaDe: "cotacao" },
  // O texto do WhatsApp de cada plano vendido: cada login escreve as suas; as do administrador são a padrão.
  { tela: "mensagens", nome: "Mensagens Prontas", padrao: "editar" },
  // Mostra as cotações do Histórico por etapa: quem não tem o Histórico também começa sem o Kanban.
  { tela: "kanban", nome: "Kanban", padrao: "editar", herdaDe: "historico" },
  // O assistente não é um menu: é o botão flutuante. "ver" conversa e consulta; "editar" também propõe ações,
  // que só acontecem com a confirmação do usuário e com a permissão da tela de cada ação.
  { tela: "assistente", nome: "Assistente", padrao: "editar" },
  // Também não é um menu: fica em Configurações. Cada login gera a sua chave, que lê só os leads que ele vê. "ver" mostra a
  // situação e mantém a chave funcionando; sem acesso, ela para na hora.
  { tela: "muse", nome: "Muse IA", padrao: "editar", herdaDe: "posts" },
];

// Itens do menu que são parte de outra tela na permissão (os submenus do Financeiro).
export const VIEW_PARA_TELA = { regras: "financeiro", comissoes: "financeiro" };
// Itens do menu que todo login vê, sem liberação.
export const VIEWS_LIVRES = ["configuracoes", "manual"];
