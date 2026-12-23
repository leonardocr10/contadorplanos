// Pedidos de cotação feitos pelo cliente na página do site: confere o que chegou e monta a lista de cidades.
// A página nunca recebe preços nem planos, só as cidades atendidas e as operadoras.
import { locaisDosPlanos, normFone, problemaNoFone } from "../public/js/calculo.js";
import { cnpjValido, normCnpj } from "../public/js/cnpj.js";
import { completarData, dataBR, lerNascimento } from "../public/js/nascimento.js";
import { AVISO_FONE_INVENTADO, acharCidade, foneInventado, problemaNaCidade, problemaNoNome } from "../public/js/pedido.js";

export const MAX_PESSOAS = 30;
export const ACOMODACOES = { enfermaria: "Enfermaria", apartamento: "Apartamento", tanto: "Tanto faz" };
export const EMPRESAS = { mei: "MEI", empresa: "Empresa (LTDA, SA e outras)" };

// O que o cliente autoriza ao marcar a caixa do formulário. O texto fica guardado em cada pedido, com a data (LGPD): mudou
// aqui, vale para os próximos.
export const AUTORIZACAO = "Autorizo o HubSaúde a usar estes dados para montar a cotação e falar comigo pelo WhatsApp.";

export class ErroPedido extends Error {
  constructor(mensagem, campo) { super(mensagem); this.campo = campo; }
}

// Uma linha só, sem caracteres de controle.
const texto = (v, max) => (typeof v === "string" ? v.replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");

// "Uberlândia - MG" de todas as cidades com plano ativo, em ordem alfabética.
export const cidadesDoSite = (planos) => locaisDosPlanos(planos.filter((p) => p.ativo !== false))
  .flatMap((l) => l.cidades.map((cidade) => ({ uf: l.uf, cidade, rotulo: `${cidade} - ${l.uf}` })))
  .sort((a, b) => a.rotulo.localeCompare(b.rotulo, "pt-BR"));

// Cidade da lista ganha o estado; outra cidade fica como a pessoa escreveu, sem estado, para a equipe conferir.
function lerCidade(digitado, cidades) {
  const achada = acharCidade(digitado, cidades);
  return achada ? { uf: achada.uf, municipio: achada.cidade } : { uf: "", municipio: digitado };
}
function validarCidade(valor, cidades) {
  const digitada = texto(valor, 120), lida = lerCidade(digitada, cidades), ruim = problemaNaCidade(digitada);
  // Uma cidade da lista entra sempre, mesmo com um nome fora do comum.
  if (ruim && !lida.uf) throw new ErroPedido(ruim, "cidade");
  return lida;
}
function validarNome(valor) {
  const cliente = texto(valor, 120), ruim = problemaNoNome(cliente);
  if (ruim) throw new ErroPedido(ruim, "nome");
  return cliente;
}
function validarFone(valor) {
  const fone = normFone(typeof valor === "string" ? valor : ""), problema = problemaNoFone(fone) || (foneInventado(fone) ? AVISO_FONE_INVENTADO : "");
  if (problema) throw new ErroPedido(problema, "fone");
  return fone;
}

// Quem atende corrige o que o cliente digitou errado. O que não veio fica como está.
export function validarCorrecao(b, atual, { cidades }) {
  if (!b || typeof b !== "object" || Array.isArray(b)) throw new ErroPedido("Os dados não chegaram inteiros. Tente de novo.", "");
  const lugar = b.cidade === undefined ? { uf: atual.uf, municipio: atual.municipio } : validarCidade(b.cidade, cidades);
  return { cliente: b.nome === undefined ? atual.cliente : validarNome(b.nome), fone: b.fone === undefined ? atual.fone : validarFone(b.fone), ...lugar };
}

export function validarPedido(b, { cidades, hoje }) {
  if (!b || typeof b !== "object" || Array.isArray(b)) throw new ErroPedido("O pedido não chegou inteiro. Tente de novo.", "");
  if (b.tipo !== "PF" && b.tipo !== "CNPJ") throw new ErroPedido("Escolha para quem é o plano.", "tipo");
  const empresa = b.tipo === "CNPJ" ? b.empresa : "", conhecido = (lista, v) => typeof v === "string" && Object.hasOwn(lista, v);
  if (b.tipo === "CNPJ" && !conhecido(EMPRESAS, empresa)) throw new ErroPedido("Escolha o tipo da empresa.", "empresa");
  const cnpj = b.tipo === "CNPJ" && typeof b.cnpj === "string" ? normCnpj(b.cnpj) : "";
  if (cnpj && !cnpjValido(cnpj)) throw new ErroPedido("Confira o CNPJ ou deixe em branco.", "cnpj");
  const datas = Array.isArray(b.nascimentos) ? b.nascimentos : [];
  if (!datas.length) throw new ErroPedido("Informe a data de nascimento de quem vai entrar no plano.", "nascimentos");
  if (datas.length > MAX_PESSOAS) throw new ErroPedido(`Informe até ${MAX_PESSOAS} pessoas por aqui. Com mais gente, conte no último campo.`, "nascimentos");
  const nascimentos = datas.map((d) => {
    const lido = lerNascimento(completarData(d, hoje), hoje);
    if (lido.erro) throw new ErroPedido("Confira as datas de nascimento. Use dia, mês e ano, como 03/05/1990.", "nascimentos");
    return lido.iso;
  });
  const lugar = validarCidade(b.cidade, cidades);
  // A página não pergunta mais o quarto; quando vier, precisa ser um dos conhecidos.
  if (b.acomodacao && !conhecido(ACOMODACOES, b.acomodacao)) throw new ErroPedido("Escolha o tipo de quarto.", "acomodacao");
  const cliente = validarNome(b.nome), fone = validarFone(b.fone);
  if (b.aceito !== true) throw new ErroPedido("Para receber a cotação, autorize o contato pelo WhatsApp.", "aceito");
  return {
    cliente, fone, tipo: b.tipo, empresa, cnpj, ...lugar, nascimentos, acomodacao: b.acomodacao || "",
    profissao: b.tipo === "PF" ? texto(b.profissao, 100) : "", preferencia: texto(b.preferencia, 300),
  };
}

// Dados da empresa que a página mostra. Só o texto "sobre" aceita mais de um parágrafo.
export const CAMPOS_DA_EMPRESA = { sobre: 1200, fone: 20, email: 120, instagram: 40, endereco: 200, horario: 120, registro: 160, prazo: 120 };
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

// O pedido como a tela da equipe mostra, com os de antes do mesmo cliente.
const comNomes = (p) => ({ ...p, nascimentos: p.nascimentos.map(dataBR), empresa: EMPRESAS[p.empresa] ?? "", acomodacao: ACOMODACOES[p.acomodacao] ?? "" });
export const pedidoParaTela = ({ dono, ...p }) => ({ ...comNomes(p), anteriores: (p.anteriores ?? []).map(comNomes) });

/* ---------- avaliações dos clientes ---------- */
// Como o nome aparece no site: primeiro nome, inicial do último sobrenome e a cidade ("Maria S., Uberlândia - MG").
const PARTICULAS = new Set(["da", "das", "de", "do", "dos", "e"]);
const capitalizar = (p) => p.charAt(0).toLocaleUpperCase("pt-BR") + p.slice(1).toLocaleLowerCase("pt-BR");
export function quemAvaliou(nome, cidade = "") {
  const partes = String(nome ?? "").trim().split(/\s+/).filter((p) => p && !PARTICULAS.has(p.toLowerCase()));
  const nomeCurto = partes.length ? capitalizar(partes[0]) + (partes.length > 1 ? ` ${partes.at(-1).charAt(0).toLocaleUpperCase("pt-BR")}.` : "") : "Cliente";
  const lugar = String(cidade ?? "").trim();
  return lugar ? `${nomeCurto}, ${lugar}` : nomeCurto;
}

// Resposta do formulário de avaliação (enviado como formulário comum, sem script).
export function validarAvaliacao(b) {
  const nota = Number(b?.nota);
  if (!Number.isInteger(nota) || nota < 1 || nota > 5) throw new ErroPedido("Escolha uma nota de 1 a 5 estrelas.", "nota");
  const linhas = String(b.texto ?? "").replace(/\r\n?/g, "\n").split("\n").map((l) => texto(l, 600)).filter(Boolean);
  return { nota, texto: linhas.join("\n").slice(0, 600), cidade: texto(b.cidade, 80), autoriza: b.autoriza === "1" || b.autoriza === true };
}
