// Pedidos de cotação feitos pelo cliente na página do site: confere o que chegou e monta a lista de cidades.
// A página nunca recebe preços nem planos, só as cidades atendidas e as operadoras.
import { locaisDosPlanos, normFone, problemaNoFone } from "../public/js/calculo.js";
import { dataBR, lerNascimento } from "../public/js/nascimento.js";

export const MODELOS_DO_SITE = [1, 2, 3, 4];
export const MAX_PESSOAS = 30;
export const ACOMODACOES = { enfermaria: "Enfermaria", apartamento: "Apartamento", tanto: "Tanto faz" };
export const EMPRESAS = { mei: "MEI", empresa: "Empresa (LTDA, SA e outras)" };

export class ErroPedido extends Error {
  constructor(mensagem, campo) { super(mensagem); this.campo = campo; }
}

const simples = (t) => String(t).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
// Uma linha só, sem caracteres de controle.
const texto = (v, max) => (typeof v === "string" ? v.replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");

// "Uberlândia - MG" de todas as cidades com plano ativo, em ordem alfabética.
export const cidadesDoSite = (planos) => locaisDosPlanos(planos.filter((p) => p.ativo !== false))
  .flatMap((l) => l.cidades.map((cidade) => ({ uf: l.uf, cidade, rotulo: `${cidade} - ${l.uf}` })))
  .sort((a, b) => a.rotulo.localeCompare(b.rotulo, "pt-BR"));

// Cidade da lista ganha o estado; outra cidade fica como a pessoa escreveu, sem estado, para a equipe conferir.
function lerCidade(digitado, cidades) {
  const alvo = simples(digitado);
  const exata = cidades.find((c) => simples(c.rotulo) === alvo);
  const iguais = exata ? [exata] : cidades.filter((c) => simples(c.cidade) === alvo);
  return iguais.length === 1 ? { uf: iguais[0].uf, municipio: iguais[0].cidade } : { uf: "", municipio: digitado };
}

export function validarPedido(b, { cidades, hoje }) {
  if (!b || typeof b !== "object" || Array.isArray(b)) throw new ErroPedido("O pedido não chegou inteiro. Tente de novo.", "");
  if (b.tipo !== "PF" && b.tipo !== "CNPJ") throw new ErroPedido("Escolha para quem é o plano.", "tipo");
  const empresa = b.tipo === "CNPJ" ? b.empresa : "";
  if (b.tipo === "CNPJ" && !Object.hasOwn(EMPRESAS, String(empresa))) throw new ErroPedido("Escolha o tipo da empresa.", "empresa");
  const datas = Array.isArray(b.nascimentos) ? b.nascimentos : [];
  if (!datas.length) throw new ErroPedido("Informe a data de nascimento de quem vai entrar no plano.", "nascimentos");
  if (datas.length > MAX_PESSOAS) throw new ErroPedido(`Informe até ${MAX_PESSOAS} pessoas por aqui. Com mais gente, conte no último campo.`, "nascimentos");
  const nascimentos = datas.map((d) => {
    const lido = lerNascimento(d, hoje);
    if (lido.erro) throw new ErroPedido("Confira as datas de nascimento. Use dia, mês e ano, como 03/05/1990.", "nascimentos");
    return lido.iso;
  });
  const digitada = texto(b.cidade, 120);
  if (digitada.length < 2) throw new ErroPedido("Informe a cidade de quem vai usar o plano.", "cidade");
  // A página não pergunta mais o quarto; quando vier, precisa ser um dos conhecidos.
  if (b.acomodacao && !Object.hasOwn(ACOMODACOES, String(b.acomodacao))) throw new ErroPedido("Escolha o tipo de quarto.", "acomodacao");
  const cliente = texto(b.nome, 120);
  if (cliente.length < 2) throw new ErroPedido("Informe o seu nome.", "nome");
  const fone = normFone(b.fone), problema = problemaNoFone(fone);
  if (problema) throw new ErroPedido(problema, "fone");
  if (b.aceito !== true) throw new ErroPedido("Para receber a cotação, autorize o contato pelo WhatsApp.", "aceito");
  return {
    cliente, fone, tipo: b.tipo, empresa, ...lerCidade(digitada, cidades), nascimentos, acomodacao: b.acomodacao || "",
    profissao: b.tipo === "PF" ? texto(b.profissao, 100) : "", preferencia: texto(b.preferencia, 300),
  };
}

// Dados da empresa que a página mostra. Só o texto "sobre" aceita mais de um parágrafo.
export const CAMPOS_DA_EMPRESA = { sobre: 1200, fone: 20, email: 120, instagram: 40, endereco: 200, horario: 120, registro: 160 };
export function validarEmpresa(b) {
  if (!b || typeof b !== "object" || Array.isArray(b)) throw new ErroPedido("Dados da empresa inválidos.", "");
  const e = {};
  for (const [campo, max] of Object.entries(CAMPOS_DA_EMPRESA)) {
    e[campo] = campo === "sobre" ? String(b.sobre ?? "").split(/\r?\n/).map((l) => texto(l, max)).filter(Boolean).join("\n").slice(0, max) : texto(b[campo], max);
  }
  if (e.fone) {
    e.fone = normFone(e.fone);
    const problema = problemaNoFone(e.fone);
    if (problema) throw new ErroPedido(problema, "fone");
  }
  if (e.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.email)) throw new ErroPedido("Informe um e-mail válido, como nome@exemplo.com.", "email");
  e.instagram = e.instagram.replace(/^(https?:\/\/)?(www\.)?instagram\.com\//i, "").replace(/^@|[/?].*$/g, "");
  if (e.instagram && !/^[\w.]{1,30}$/.test(e.instagram)) throw new ErroPedido("Confira o Instagram: use só o nome do perfil, como @hubsaude.", "instagram");
  return e;
}

// O pedido como a tela da equipe mostra.
export const pedidoParaTela = (p) => ({
  ...p, nascimentos: p.nascimentos.map(dataBR), empresa: EMPRESAS[p.empresa] ?? "", acomodacao: ACOMODACOES[p.acomodacao] ?? "",
});
