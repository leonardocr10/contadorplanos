// Aplicação Express: API REST e arquivos estáticos. Não abre porta; quem faz isso é o cotador.js.
import { ErroPedido, cidadesDoSite, pedidoParaTela, quemAvaliou, validarCorrecao, validarEmpresa } from "./site.js";
import { MOTIVOS_DA_PERDA } from "../public/js/lead-regras.js";
import { SOBRE_PADRAO } from "./site-html.js";
import express from "express";
import { createHash, randomUUID } from "node:crypto";
import { createWriteStream, mkdirSync, rmSync, statfsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { pipeline } from "node:stream/promises";
import { basename, join } from "node:path";
import { gzipSync } from "node:zlib";
import { chaveDoFone, completarCarencias, lerArea, mesmoFone, normFone, planPrices, problemaNoFone, totalVidas } from "../public/js/calculo.js";
import { ErroBackup, ErroLixeira, FILA_DA_EQUIPE, FILA_DO_ADMIN, STATUS, tipoImagem } from "./db.js";
import { esquecerConexao } from "./alertas.js";
import { ErroDoSistema } from "./sistema.js";
import { PRAZOS_DAS_COPIAS } from "./backup-automatico.js";
import { completarCopiaSemTravar } from "./completar-copia.js";
import { MAX_ARQUIVO, MAX_ARQUIVOS_DO_CONTRATO, MAX_TOTAL_DO_CONTRATO, nomeDoArquivo, tipoDoDocumento } from "./arquivos.js";
import { espacoLivreEm, faltaEspaco } from "./espaco.js";
import { ErroLeitura, MODELO_PADRAO, lerTabela } from "./claude.js";
import { ErroAssistente, criarAssistente, textoDoManual } from "./assistente.js";
import { contadorDeFalhas, criarLogin } from "./login.js";
import { cacheDoArquivo, cacheDoEnvio, naoGuardar } from "./cache.js";
import { comprimir } from "./compressao.js";
import { cabecalhosDeSeguranca, recusarEnviosDeOutrosSites } from "./protecao.js";
import { lerJson } from "./json.js";
import { CAMINHO as CAMINHO_DA_INTEGRACAO, estadoDaIntegracao, gerarChave } from "./integracao.js";
import { criarVersaoDosArquivos } from "./versao-arquivos.js";
import { conferirSenhaSemTravar, gerarHashSemTravar } from "./senhas.js";
import { problemaNaSenha } from "./senha-forte.js";
import { criarEnviadorDeEmail } from "./email.js";
import {
  DIAS_RESGATE_MAX, DIAS_RESGATE_MIN, ErroWhatsApp, HORARIO, INTERVALO_RESGATE_MAX, INTERVALO_RESGATE_MIN, LIMITE_RESGATE_MAX, LIMITE_RESGATE_MIN,
  MENSAGEM_PADRAO, criarResgate, inicioDoDia, instanciaDoLogin, respirar,
} from "./resgate.js";
import { BASE_DIAS_MAX, PRAZO_RESULTADO_MAX, REPETIR_MESES_MAX, RESGATE_MESES_MAX } from "./resultado-clientes.js";
import { NIVEIS, TELAS, TELAS_COM_PLANOS, atende, nivelPadrao } from "./permissoes.js";
import { CATEGORIA_DO_SEGMENTO, MAX_PARCELAS, SEGMENTOS } from "../public/js/comissao.js";
import { DIA_MAX, DIA_MIN, DIAS_BLOQUEIO_MAX, FORMAS, REGUA_ANTES_MAX, REGUA_DEPOIS_MAX, descreverAlteracaoDaCobranca, descreverAlteracaoDoMes, hojeLocal, resumoDoCorretor, validarCompetencia, validarDia } from "../public/js/mensalidade.js";
import { montarSnapshot, renderizarMensagem, renderizarProposta, renderizarTabelas } from "./proposta-html.js";
import { grupoDaMensagem, preencherMensagemPronta } from "../public/js/mensagem.js";
import { MAX_PLANOS_COMPARATIVO, renderizarComparativo } from "./comparativo-html.js";
import { TAMANHO_DO_ESTUDO, renderizarEstudo } from "./estudo-html.js";
import { ABRANGENCIAS, ACOMODACOES, COPARTICIPACOES, MAX_BENEFICIOS, MAX_CUSTOS, MAX_HOSPITAIS } from "../public/js/estudo-conta.js";

const MAX_UPLOAD = 15 * 1024 * 1024;
// A tela já reduz a foto antes de enviar.
const MAX_FOTO = 2 * 1024 * 1024;
// Quem usou o sistema há menos que isto aparece como online na tela de usuários.
const ONLINE_POR = 90 * 1000;
// E a lista de usuários online, no alto do menu, vai até quem usou nestes últimos minutos.
const RECENTE_POR = 30 * 60 * 1000;

class ErroEntrada extends Error {}
class ErroNaoEncontrado extends Error {}

const textoOpc = (v, campo, max = 100_000) => {
  if (v == null) return "";
  if (typeof v !== "string") throw new ErroEntrada(`O campo ${campo} precisa ser um texto.`);
  if (v.length > max) throw new ErroEntrada(`O campo ${campo} é longo demais.`);
  return v.trim();
};

// Nenhum preço, taxa ou ordem passa de 10 milhões.
const numeroOpc = (v, campo) => {
  if (v == null || v === "") return null;
  if (typeof v !== "number" || !isFinite(v) || v < 0 || v > 10_000_000) throw new ErroEntrada(`O valor de ${campo} é inválido.`);
  return v;
};

const faixasOpc = (v, campo) => {
  if (v == null) return null;
  if (!Array.isArray(v) || v.length !== 10) throw new ErroEntrada(`A tabela de ${campo} precisa ter 10 faixas.`);
  return v.map((x) => numeroOpc(x, campo));
};

// Até 5 tabelas que valem a partir de um número de vidas, em ordem crescente.
function tabelasPorVidasOpc(v) {
  if (v == null) return null;
  if (!Array.isArray(v) || v.length > 5) throw new ErroEntrada("As tabelas por número de vidas são inválidas.");
  let anterior = 1;
  return v.map((t) => {
    const aPartirDe = t?.aPartirDe;
    if (!Number.isInteger(aPartirDe) || aPartirDe <= anterior || aPartirDe > 9999) throw new ErroEntrada("Cada tabela por número de vidas precisa começar num número de vidas maior que a anterior.");
    anterior = aPartirDe;
    const ate = t.ate == null ? undefined : t.ate;
    if (ate !== undefined && (!Number.isInteger(ate) || ate < aPartirDe || t !== v.at(-1))) throw new ErroEntrada("Só a última tabela por número de vidas pode ter limite, e ele não pode ser menor que o início dela.");
    return { aPartirDe, ...(ate !== undefined && { ate }), faixasEnf: faixasOpc(t.faixasEnf, `enfermaria a partir de ${aPartirDe} vidas`), faixasApto: faixasOpc(t.faixasApto, `apartamento a partir de ${aPartirDe} vidas`) };
  });
}

// IOF em percentual sobre a mensalidade (ex.: 2,38). Vazio ou zero: o plano não tem IOF.
const iofOpc = (v) => {
  if (v == null || v === "" || v === 0) return null;
  if (typeof v !== "number" || !isFinite(v) || v < 0 || v > 20) throw new ErroEntrada("O IOF precisa ser um percentual entre 0 e 20.");
  return v;
};

const vidasMinimasOpc = (v) => {
  if (v == null || v === "") return null;
  if (!Number.isInteger(v) || v < 1 || v > 9999) throw new ErroEntrada("O mínimo de vidas precisa ser um número inteiro.");
  return v === 1 ? null : v;
};

const corOpc = (v, campo) => {
  const c = textoOpc(v, campo, 7);
  if (c && !/^#[0-9a-f]{6}$/i.test(c)) throw new ErroEntrada(`A cor de ${campo} é inválida.`);
  return c;
};

const imagemOpc = (v, campo) => {
  const c = textoOpc(v, campo, 300);
  if (c && !/^(img|uploads)\/[\w.-]+$/.test(c)) throw new ErroEntrada(`O caminho da imagem de ${campo} é inválido.`);
  return c;
};

function areaOpc(v) {
  const area = textoOpc(v, "área de comercialização");
  const { invalidas } = lerArea(area);
  if (invalidas.length) {
    throw new ErroEntrada(`Área de comercialização: use uma linha por estado, como "MG: Uberlândia, Araguari". Corrija: ${invalidas[0].slice(0, 60)}`);
  }
  return area;
}

function validarPlano(b) {
  if (!b || typeof b !== "object") throw new ErroEntrada("Dados do plano inválidos.");
  const nome = textoOpc(b.nome, "nome", 200);
  if (!nome) throw new ErroEntrada("Dê um nome ao plano.");
  if (b.categoria !== "PF" && b.categoria !== "CNPJ") throw new ErroEntrada("O tipo do plano precisa ser PF ou CNPJ.");
  return {
    nome,
    categoria: b.categoria,
    subtitulo: textoOpc(b.subtitulo, "subtítulo", 300),
    ordem: Math.round(numeroOpc(b.ordem, "ordem") ?? 0),
    ativo: b.ativo !== false,
    faixasEnf: faixasOpc(b.faixasEnf, "enfermaria"),
    faixasApto: faixasOpc(b.faixasApto, "apartamento"),
    faixasEnfFamilia: faixasOpc(b.faixasEnfFamilia, "enfermaria com 3 ou mais vidas"),
    faixasAptoFamilia: faixasOpc(b.faixasAptoFamilia, "apartamento com 3 ou mais vidas"),
    tabelasPorVidas: tabelasPorVidasOpc(b.tabelasPorVidas),
    vidasMinimas: vidasMinimasOpc(b.vidasMinimas),
    enfermaria: numeroOpc(b.enfermaria, "enfermaria"),
    apartamento: numeroOpc(b.apartamento, "apartamento"),
    taxa: numeroOpc(b.taxa, "taxa associativa"),
    iof: iofOpc(b.iof),
    odonto: !!b.odonto,
    fidelidade: !!b.fidelidade,
    // Sem valor, a fidelidade é de 12 meses.
    fidelidadeMeses: [24, 36].includes(Number(b.fidelidadeMeses)) ? Number(b.fidelidadeMeses) : null,
    mostrarExtras: !!b.mostrarExtras,
    mostrarObservacao: !!b.mostrarObservacao,
    exigeAdulto: !!b.exigeAdulto,
    faixasModelo: b.faixasModelo === "3" ? "3" : "",
    cidade: textoOpc(b.cidade, "cidade", 200),
    areaComercializacao: areaOpc(b.areaComercializacao),
    // Administradora e entidades são só do plano de pessoa física por adesão.
    administradora: b.categoria === "PF" ? textoOpc(b.administradora, "administradora", 120) : "",
    entidades: b.categoria === "PF" ? textoOpc(b.entidades, "entidades", 5000) : "",
    rede: textoOpc(b.rede, "rede"),
    extras: textoOpc(b.extras, "benefícios"),
    descricao: textoOpc(b.descricao, "observação"),
    copartTexto: textoOpc(b.copartTexto, "coparticipação"),
    copartTabela: textoOpc(b.copartTabela, "tabela de coparticipação"),
    copartNota: textoOpc(b.copartNota, "observação da coparticipação"),
    carenciaTabela: completarCarencias(textoOpc(b.carenciaTabela, "tabela de carências")),
    carenciaNota: textoOpc(b.carenciaNota, "observação das carências"),
    imgCopart: imagemOpc(b.imgCopart, "coparticipação"),
    imgCarencia: imagemOpc(b.imgCarencia, "carências"),
    corPrimaria: corOpc(b.corPrimaria, "cor principal"),
    corEscura: corOpc(b.corEscura, "cor escura"),
  };
}

// Regra de comissão: percentuais de 0 a 1000; parcelas em % da mensalidade e angariação em % da adesão.
function validarRegra(b) {
  if (!b || typeof b !== "object") throw new ErroEntrada("Dados da regra inválidos.");
  const nome = textoOpc(b.nome, "plano", 120);
  if (!nome) throw new ErroEntrada("Escolha o plano da regra.");
  if (!SEGMENTOS.includes(b.segmento)) throw new ErroEntrada("Escolha o segmento da regra: Pessoa física ou PME.");
  // A angariação só vale para Pessoa física; no PME ela é ignorada.
  const angariacao = b.segmento !== "PF" || b.angariacao === undefined || b.angariacao === null || b.angariacao === "" ? 0 : Number(b.angariacao);
  if (!Number.isFinite(angariacao) || angariacao < 0 || angariacao > 1000) throw new ErroEntrada("A angariação precisa ficar entre 0% e 1000%.");
  const parcelas = Array.isArray(b.parcelas) ? b.parcelas.map((p) => (p === null || p === "" ? 0 : Number(p))) : null;
  if (!parcelas || parcelas.length > MAX_PARCELAS || parcelas.some((p) => !Number.isFinite(p) || p < 0 || p > 1000)) throw new ErroEntrada(`Informe até ${MAX_PARCELAS} parcelas, cada uma entre 0% e 1000%.`);
  const vitalicio = b.vitalicio === undefined || b.vitalicio === null || b.vitalicio === "" ? 0 : Number(b.vitalicio);
  if (!Number.isFinite(vitalicio) || vitalicio < 0 || vitalicio > 1000) throw new ErroEntrada("O percentual vitalício precisa ficar entre 0% e 1000%.");
  if (!angariacao && !vitalicio && !parcelas.some((p) => p > 0)) throw new ErroEntrada("Informe a angariação ou a porcentagem de ao menos uma parcela.");
  const r2 = (n) => Math.round(n * 100) / 100;
  // As parcelas em branco no fim não contam.
  while (parcelas.length && !parcelas.at(-1)) parcelas.pop();
  return { nome, segmento: b.segmento, angariacao: r2(angariacao), parcelas: parcelas.map(r2), vitalicio: r2(vitalicio), observacao: textoOpc(b.observacao, "observação", 300) };
}

const DATA_ISO =/^(\d{4})-(\d{2})-(\d{2})$/;
function dataValida(v) {
  const m = DATA_ISO.exec(String(v)), d = m && new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return !!d && d.getUTCDate() === +m[3] && d.getUTCMonth() === +m[2] - 1 && +m[1] >= 2000 && +m[1] <= 2100;
}
// Ajustes de um contrato: { ang | p0..p3: { percentual?, data?, pago? } }, por cima do que a regra calcula.
// Da 5ª parcela em diante (p4...), só na regra vitalícia ou no que o contrato já tinha: chaveExtra diz se pode.
function validarAjustes(b, chaveExtra = () => false) {
  if (b === undefined || b === null) return {};
  if (typeof b !== "object" || Array.isArray(b)) throw new ErroEntrada("Ajustes da comissão inválidos.");
  const saida = {};
  for (const [chave, v] of Object.entries(b)) {
    if (!(/^(ang|p[0-3])$/.test(chave) || (/^p[1-9]\d{0,2}$/.test(chave) && chaveExtra(chave))) || !v || typeof v !== "object") throw new ErroEntrada("Ajustes da comissão inválidos.");
    const item = {};
    if (v.percentual !== undefined && v.percentual !== null && v.percentual !== "") {
      const p = Number(v.percentual);
      if (!Number.isFinite(p) || p < 0 || p > 1000) throw new ErroEntrada("O percentual precisa ficar entre 0% e 1000%.");
      item.percentual = Math.round(p * 100) / 100;
    }
    if (v.data) {
      if (!dataValida(v.data)) throw new ErroEntrada("Data prevista inválida.");
      item.data = String(v.data);
    }
    if (v.pago === true) item.pago = true;
    else if (v.pago !== undefined && v.pago !== false && v.pago !== null) throw new ErroEntrada("Informe se o pagamento foi feito (sim ou não).");
    if (Object.keys(item).length) saida[chave] = item;
  }
  return saida;
}
// Telefone do cliente. Um número que não pode existir só passa onde já estava gravado (cadastros antigos): jaUsado.
function validarFone(v, vazio, jaUsado = () => false) {
  const fone = normFone(v);
  if (fone.length < 10) throw new ErroEntrada(vazio);
  const problema = problemaNoFone(fone);
  if (problema && !jaUsado(fone)) throw new ErroEntrada(problema);
  return fone;
}

const CONTRATO_MIN = 1, CONTRATO_MAX = 1_000_000, ATIVACAO_MIN = "2000-01-01", ATIVACAO_ANOS_A_FRENTE = 2;
// atual: o contrato que está sendo editado (o que ele já tinha não é recusado agora).
function validarContrato(b, { atual = null, foneConhecido = "", hoje = hojeLocal() } = {}) {
  if (!b || typeof b !== "object") throw new ErroEntrada("Dados do contrato inválidos.");
  const nome = textoOpc(b.nome, "nome", 200), plano = textoOpc(b.plano, "plano", 200);
  if (!nome) throw new ErroEntrada("Informe o nome do cliente.");
  const fone = validarFone(b.fone, "Informe o telefone do cliente com DDD.", (f) => f === atual?.fone || f === foneConhecido);
  if (!plano) throw new ErroEntrada("Informe o plano contratado.");
  const valor = Number(b.valor);
  if (typeof b.valor !== "number" || !Number.isFinite(valor) || valor <= 0) throw new ErroEntrada("Informe o valor do contrato.");
  if (valor !== atual?.valor && (valor < CONTRATO_MIN || valor > CONTRATO_MAX)) throw new ErroEntrada("O valor do contrato precisa ficar entre R$ 1,00 e R$ 1.000.000,00.");
  const m = DATA_ISO.exec(String(b.ativacao ?? ""));
  const data = m && new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (!m || data.getUTCMonth() !== +m[2] - 1 || data.getUTCDate() !== +m[3]) throw new ErroEntrada("Informe a data de ativação do plano.");
  const ate = `${Number(hoje.slice(0, 4)) + ATIVACAO_ANOS_A_FRENTE}${hoje.slice(4)}`;
  if (m[0] !== atual?.ativacao && (m[0] < ATIVACAO_MIN || m[0] > ate)) throw new ErroEntrada(`Confira o ano da data de ativação: ela vai de 2000 até ${ATIVACAO_ANOS_A_FRENTE} anos depois de hoje.`);
  return { nome, fone, email: validarEmail(b.email, true), plano, valor: Math.round(valor * 100) / 100, ativacao: m[0] };
}

// Vidas por faixa etária. O teto é o mesmo do mínimo de vidas de um plano.
const MAX_VIDAS = 9999;
function validarVidas(v) {
  if (!Array.isArray(v) || v.length !== 10 || !v.every((n) => Number.isInteger(n) && n >= 0)) throw new ErroEntrada("As vidas da cotação são inválidas.");
  if (totalVidas(v) > MAX_VIDAS) throw new ErroEntrada(`A cotação vai até ${MAX_VIDAS} vidas.`);
  return v;
}

const MAX_PLANOS_DA_COTACAO = 50;
function validarListaDePlanos(v) {
  if (!Array.isArray(v) || !v.length) throw new ErroEntrada("Escolha ao menos um plano.");
  if (v.length > MAX_PLANOS_DA_COTACAO) throw new ErroEntrada(`Escolha no máximo ${MAX_PLANOS_DA_COTACAO} planos por cotação.`);
  return v;
}

// O que o corretor mudou em cada plano: valores digitados, coluna de carências e entidade. O resto não é guardado.
function validarOver(v) {
  const itens = Object.entries(v && typeof v === "object" ? v : {}), over = {};
  if (itens.length > 500) throw new ErroEntrada("A cotação tem planos demais.");
  for (const [id, o] of itens) {
    if (id === "__proto__" || id.length > 200) continue;
    over[id] = {};
    if (o?.enf !== undefined) over[id].enf = numeroOpc(o.enf, "enfermaria");
    if (o?.apto !== undefined) over[id].apto = numeroOpc(o.apto, "apartamento");
    if (Number.isInteger(o?.carencia) && o.carencia > 0) over[id].carencia = o.carencia;
    if (typeof o?.entidade === "string") over[id].entidade = textoOpc(o.entidade, "entidade", 120);
  }
  return over;
}

function validarCotacao(b, jaUsado) {
  if (!b || typeof b !== "object") throw new ErroEntrada("Dados da cotação inválidos.");
  if (!textoOpc(b.cliente, "cliente", 200)) throw new ErroEntrada("Informe o nome do cliente para salvar no histórico.");
  const fone = validarFone(b.fone, "Informe o WhatsApp do cliente para salvar no histórico.", jaUsado);
  if (b.tipo !== "PF" && b.tipo !== "CNPJ") throw new ErroEntrada("O tipo da cotação precisa ser PF ou CNPJ.");
  validarVidas(b.vidas);
  validarListaDePlanos(b.planos);
  const status = b.status ?? "Enviada";
  if (!STATUS.includes(status)) throw new ErroEntrada("Situação inválida.");
  return {
    fone,
    cliente: textoOpc(b.cliente, "cliente", 200),
    tipo: b.tipo,
    uf: textoOpc(b.uf, "estado", 2),
    municipio: textoOpc(b.municipio, "cidade", 200),
    idades: textoOpc(b.idades, "idades", 4000),
    vidas: b.vidas,
    over: validarOver(b.over),
    planos: b.planos.map((p) => ({ id: textoOpc(p?.id, "plano", 200), nome: textoOpc(p?.nome, "plano", 200), enf: numeroOpc(p?.enf, "enfermaria"), apto: numeroOpc(p?.apto, "apartamento") })),
    mensagem: textoOpc(b.mensagem, "mensagem"),
    status,
  };
}

function validarLogin(v) {
  const login = String(v ?? "").trim();
  if (!/^[\w.@-]{3,40}$/.test(login)) throw new ErroEntrada("O login precisa ter de 3 a 40 caracteres, sem espaços: letras, números, ponto, hífen ou arroba.");
  return login;
}

// Nome completo do usuário: controle de quem é cada login. Nome e sobrenome, só letras.
function validarNomeCompleto(v) {
  const nome = String(v ?? "").trim().replace(/\s+/g, " ");
  const partes = nome.split(" ").filter((p) => /\p{L}/u.test(p));
  if (nome.length > 120 || partes.length < 2 || !/^[\p{L}' .-]+$/u.test(nome)) throw new ErroEntrada("Informe o nome completo do usuário (nome e sobrenome).");
  return nome;
}

function validarSenha(v, login) {
  const problema = problemaNaSenha(v, login);
  if (problema) throw new ErroEntrada(problema);
  return v;
}

function validarEmail(v, podeVazio = false) {
  const email = String(v ?? "").trim().toLowerCase();
  if (!email && podeVazio) return "";
  if (email.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ErroEntrada("Informe um e-mail válido.");
  return email;
}

function validarPermissoes(v) {
  if (!v || typeof v !== "object") throw new ErroEntrada("As permissões informadas são inválidas.");
  return Object.fromEntries(TELAS.map((t) => {
    // Tela que não veio (como uma tela nova, numa tela de usuários antiga) fica com o padrão dela.
    const nivel = v[t] === undefined ? nivelPadrao(t, v) : v[t];
    if (!NIVEIS.includes(nivel)) throw new ErroEntrada("As permissões informadas são inválidas.");
    return [t, nivel];
  }));
}

function validarPerfil(v) {
  if (v !== "admin" && v !== "usuario") throw new ErroEntrada("O perfil precisa ser administrador ou usuário.");
  return v;
}

// Assinatura da mensalidade de um corretor: valor por mês, dia do vencimento e mês da primeira cobrança.
// O primeiro mês fica a até 12 meses de hoje: um ano digitado errado criaria centenas de mensalidades de uma vez. O mês que
// a cobrança já tinha (atual) continua valendo na edição.
const MESES_DO_INICIO = 12;
const mesesAte = (a, b) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));
function validarAssinatura(b, dia, atual = null) {
  if (!b || typeof b !== "object") throw new ErroEntrada("Os dados da mensalidade são inválidos.");
  const valor = b.valor;
  if (typeof valor !== "number" || !isFinite(valor) || valor <= 0 || valor > 100_000) throw new ErroEntrada("Informe o valor da mensalidade, maior que zero.");
  if (!Number.isInteger(b.dia) || b.dia < DIA_MIN || b.dia > DIA_MAX) throw new ErroEntrada(`O dia do vencimento precisa ser de ${DIA_MIN} a ${DIA_MAX}.`);
  if (!validarCompetencia(b.inicio)) throw new ErroEntrada("Informe o mês da primeira cobrança.");
  if (b.inicio !== atual?.inicio && Math.abs(mesesAte(dia, b.inicio)) > MESES_DO_INICIO) throw new ErroEntrada(`Confira o primeiro mês cobrado: ele precisa ficar a no máximo ${MESES_DO_INICIO} meses de hoje.`);
  return { valor: Math.round(valor * 100) / 100, dia: b.dia, inicio: b.inicio, ativa: b.ativa !== false, observacao: textoOpc(b.observacao, "observação", 500) };
}

const carimbo = (d = new Date()) => {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
};

function validarPedidoDeLinks(b) {
  if (!b || typeof b !== "object") throw new ErroEntrada("Dados da proposta inválidos.");
  const planos = validarListaDePlanos(b.planos), vidas = validarVidas(b.vidas);
  if (!totalVidas(vidas)) throw new ErroEntrada("Informe ao menos um beneficiário.");
  const o = b.opts ?? {};
  return {
    planos, vidas, over: validarOver(b.over), cliente: textoOpc(b.cliente, "cliente", 200), fone: normFone(b.fone),
    opts: { copart: o.copart !== false, rede: o.rede !== false, acom: o.acom !== false },
    municipio: textoOpc(b.municipio, "cidade", 200),
  };
}

// Estudo de Troca de Plano: o plano que o cliente tem e o novo, digitados pelo corretor.
function validarEstudo(b) {
  if (!b || typeof b !== "object") throw new ErroEntrada("Dados do estudo inválidos.");
  const escolha = (v, lista, campo) => {
    if (v == null || v === "") return "";
    if (!lista.some(([x]) => x === v)) throw new ErroEntrada(`Escolha uma opção da lista em ${campo}.`);
    return v;
  };
  const plano = (p, qual) => {
    const operadora = textoOpc(p?.operadora, `operadora do plano ${qual}`, 60), valor = numeroOpc(p?.valor, `mensalidade do plano ${qual}`);
    if (!operadora) throw new ErroEntrada(`Informe a operadora do plano ${qual}.`);
    if (!valor) throw new ErroEntrada(`Informe a mensalidade do plano ${qual}.`);
    const copartPct = numeroOpc(p.copartPct, "porcentagem da coparticipação") ?? 0;
    if (copartPct > 100) throw new ErroEntrada("A coparticipação vai até 100%.");
    return {
      operadora, valor, copartPct, plano: textoOpc(p.plano, `nome do plano ${qual}`, 80),
      acomodacao: escolha(p.acomodacao, ACOMODACOES, "acomodação"), copart: escolha(p.copart, COPARTICIPACOES, "coparticipação"), abrangencia: escolha(p.abrangencia, ABRANGENCIAS, "abrangência"),
    };
  };
  const lista = (v, campo, max) => {
    if (v == null) return [];
    if (!Array.isArray(v) || v.length > max) throw new ErroEntrada(`Informe até ${max} ${campo}.`);
    return v;
  };
  const atual = plano(b.atual, "atual"), novo = plano(b.novo, "novo");
  const vidas = numeroOpc(b.vidas, "beneficiários");
  if (vidas && (!Number.isInteger(vidas) || vidas > MAX_VIDAS)) throw new ErroEntrada(`O estudo vai até ${MAX_VIDAS} vidas.`);
  return {
    cliente: textoOpc(b.cliente, "cliente", 200), vidas: vidas ?? 0,
    atual, novo,
    rede: { cidade: textoOpc(b.rede?.cidade, "cidade da rede", 80), hospitais: lista(b.rede?.hospitais, "hospitais", MAX_HOSPITAIS).map((x) => textoOpc(x, "hospitais", 160)).filter(Boolean) },
    diferenciais: lista(b.diferenciais, "benefícios", MAX_BENEFICIOS).map((x) => textoOpc(x, "benefícios", 140)).filter(Boolean),
    custos: lista(b.custos, "valores de coparticipação", MAX_CUSTOS).map((x) => textoOpc(x, "valores de coparticipação", 90)).filter(Boolean),
    carencias: textoOpc(b.carencias, "detalhes das carências", 500), observacao: textoOpc(b.observacao, "observação", 400),
  };
}

export function criarApp({ banco, pastaPublica, pastaUploads, pastaBackups, env = process.env, exigirLogin = false, aceitarQualquerHost = false, sistema, backup = null, clienteClaude, linkPublico = () => ({ estado: "indisponivel", url: null }), hoje = () => hojeLocal(), enviarEmail = criarEnviadorDeEmail(env), resgate = criarResgate({ banco, env }), espacoLivre = () => espacoLivreEm(banco.pastaDocumentos), sessoesEm = "" }) {
  const app = express();
  app.disable("x-powered-by");
  // Respostas comprimidas: a lista de planos tem centenas de KB de texto repetido (rede, área).
  app.use(comprimir());
  mkdirSync(pastaUploads, { recursive: true });

  // O banco guarda dados de clientes: fora deste computador, só a versão externa atende, e sempre com login.
  app.use((req, res, next) => {
    if (aceitarQualquerHost || ["localhost", "127.0.0.1"].includes(req.hostname)) return next();
    res.status(403).json({ erro: "Acesso permitido só neste computador." });
  });

  // Segunda barreira contra scripts injetados: a tela só roda os scripts dos próprios arquivos do cotador
  // (o leitor de PDF precisa de WebAssembly), e nenhum outro site abre o cotador dentro de uma moldura.
  app.use((_req, res, next) => {
    res.setHeader("Content-Security-Policy", "script-src 'self' 'wasm-unsafe-eval'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'");
    next();
  });
  app.use(cabecalhosDeSeguranca({ quadros: "SAMEORIGIN" }));
  app.use(recusarEnviosDeOutrosSites);

  // Um link local só abriria no próprio servidor, então não serve para mandar por e-mail.
  const urlBase = () => { const l = linkPublico(); return l.estado === "ativo" && !l.local ? l.url : null; };
  // O painel fica em /painel. A raiz do endereço é a página do site (na porta da internet, ver publico.js); aqui, leva ao painel.
  app.use((req, res, next) => ((req.method === "GET" || req.method === "HEAD") && ["/", "/index.html", "/painel/"].includes(req.path) ? res.redirect(302, "/painel") : next()));
  const login = exigirLogin ? criarLogin(env, banco, { enviarEmail, urlBase, sessoesEm }) : null;
  if (login) app.use(login);
  app.use("/api", naoGuardar);

  // Sem exigir login (só nos testes), a tela age como administrador com os dados gerais.
  const eAdmin = (req) => !req.usuario || req.usuario.perfil === "admin";
  const soAdmin = (req, res, next) => (eAdmin(req) ? next() : res.status(403).json({ erro: "Só o administrador pode fazer isso." }));
  // Permissão por tela: "ver" basta para consultar, e "editar" inclui consultar.
  const pode = (req, tela, minimo) => !req.usuario || atende(req.usuario.permissoes[tela], minimo);
  const exige = (tela, minimo) => (req, res, next) => (pode(req, tela, minimo) ? next() : res.status(403).json({ erro: "O seu usuário não tem permissão para fazer isso." }));
  const corretorDe = (req) => (req.usuario ? { nome: req.usuario.nome, fone: req.usuario.fone, empresa: req.usuario.empresa } : banco.lerConfig());
  // A proposta guarda de quem é, para o link do cliente chamar o WhatsApp do corretor certo.
  const corretorDaProposta = (req) => ({ ...corretorDe(req), usuarioId: req.usuario?.id });
  // Aceites: cada login vê só os seus, inclusive o administrador, que também fica com os de antes dos logins (sem dono).
  const podeVer = (req, dono) => !req.usuario || dono === req.usuario.id || (!dono && eAdmin(req));
  // Cotações: cada login vê e altera só as próprias, inclusive o administrador.
  const minhaCotacao = (req, dono) => !req.usuario || dono === req.usuario.id;
  const cotacaoVisivel = (req) => {
    const c = banco.obterCotacao(req.params.id);
    return c && minhaCotacao(req, c.usuarioId) ? c : null;
  };
  const NAO_ACHOU_COTACAO = { erro: "Cotação não encontrada." };
  // Quem fez a alteração, para os registros (sem login obrigatório, fica "Administrador").
  const autorDe = (req) => { const u = req.contaReal ?? req.usuario; return u?.nome || u?.login || "Administrador"; };
  // Registro de quem excluiu ou alterou cada coisa (Configurações > Registro, só do administrador). O cliente aparece só
  // com o primeiro nome, a inicial e o final do telefone: dá para reconhecer sem expor a carteira de outro login (LGPD).
  const registrar = (req, acao, item, detalhe = "") => {
    const real = req.contaReal ?? req.usuario, conta = req.usuario?.verComo ? req.usuario.nome || req.usuario.login : "";
    banco.registrar({ autorId: real?.id ?? "", autor: autorDe(req), conta, acao, item, detalhe });
  };
  const semExpor = (cliente, fone = "") => {
    const p = String(cliente ?? "").trim().split(/\s+/).filter(Boolean), final = String(fone ?? "").slice(-4);
    return `${p.length ? p[0] + (p.length > 1 ? ` ${p.at(-1)[0]}.` : "") : "Sem nome"}${final ? ` (final ${final})` : ""}`;
  };
  // O que mudou entre dois objetos, só com o nome dos campos.
  const camposMudados = (antes, depois, nomes) => Object.entries(nomes).filter(([k]) => JSON.stringify(antes?.[k] ?? null) !== JSON.stringify(depois?.[k] ?? null)).map(([, n]) => n).join(", ");

  // Com o disco cheio, o banco também para de gravar: os arquivos param de entrar antes disso (ver espaco.js).
  const conferirEspaco = (tamanho) => {
    if (faltaEspaco(espacoLivre(), tamanho)) throw Object.assign(new ErroEntrada("O servidor está sem espaço para guardar o arquivo. Avise o administrador."), { status: 507 });
  };

  const chave = () => (env.ANTHROPIC_API_KEY || "").trim();
  const modelo = () => (env.ANTHROPIC_MODEL || "").trim() || MODELO_PADRAO;

  app.get("/api/status", (_req, res) => {
    res.json({ app: "cotador", leituraDisponivel: !!chave() || !!clienteClaude, modelo: modelo(), linkPublico: linkPublico() });
  });

  app.post("/api/ler-tabela", exige("planos", "editar"), lerJson("160mb"), async (req, res) => {
    const b = req.body ?? {};
    const resultado = await lerTabela(
      { nome: b.nome, subtitulo: b.subtitulo, imagens: b.imagens },
      { apiKey: chave(), modelo: modelo(), cliente: clienteClaude },
    );
    res.json(resultado);
  });

  app.post("/api/uploads", exige("planos", "editar"), express.raw({ type: ["image/png", "image/jpeg", "image/webp"], limit: MAX_UPLOAD }), (req, res) => {
    const dados = req.body;
    const ext = Buffer.isBuffer(dados) ? tipoImagem(dados) : null;
    if (!ext) throw new ErroEntrada("Envie uma imagem PNG, JPG ou WebP.");
    conferirEspaco(dados.length);
    const nome = `${randomUUID()}.${ext}`;
    writeFileSync(join(pastaUploads, nome), dados);
    res.status(201).json({ caminho: `uploads/${nome}` });
  });

  // O arquivo vai direto para o disco: com muitos documentos, ele pode não caber na memória.
  app.post("/api/restaurar", soAdmin, async (req, res) => {
    const tamanho = Number(req.get("Content-Length"));
    if (!req.is("application/octet-stream") || !(tamanho > 0)) throw new ErroEntrada("Escolha um arquivo de backup.");
    const disco = statfsSync(tmpdir());
    if (disco.bavail * disco.bsize < tamanho * 2) throw new ErroEntrada("Não há espaço no disco do servidor para restaurar este backup.");
    const recebido = join(tmpdir(), `cotador-restaurar-${randomUUID()}.db`);
    try {
      await pipeline(req, createWriteStream(recebido));
      mkdirSync(pastaBackups, { recursive: true });
      banco.restaurar(recebido, join(pastaBackups, `cotador-antes-de-restaurar-${carimbo()}.db`), pastaUploads);
    } finally {
      rmSync(recebido, { force: true });
    }
    // O backup traz as sessões do dia dele: valem as de agora.
    login?.guardarSessoes();
    registrar(req, "Restaurou", "Backup do sistema");
    res.json({ ok: true });
  });

  app.use("/api", lerJson("4mb"));

  /* ---------- planos ---------- */
  // A cotação, os documentos e os contratos vendidos também dependem da lista de planos.
  let planosComprimidos = null;
  app.get("/api/planos", (req, res) => {
    if (!TELAS_COM_PLANOS.some((t) => pode(req, t, "ver"))) return res.status(403).json({ erro: "O seu usuário não tem permissão para fazer isso." });
    // Sem dados de clientes: o navegador guarda e confere com o servidor, que responde 304 quando nada mudou.
    res.setHeader("Cache-Control", "private, no-cache");
    // A lista fica pronta no banco, e a versão comprimida aqui: comprimir 1,5 MB a cada pedido pesava com muita gente.
    const pronta = banco.planosEmJson();
    if (planosComprimidos?.de !== pronta) planosComprimidos = { de: pronta, gzip: gzipSync(pronta.json) };
    res.setHeader("ETag", pronta.etag);
    res.vary("Accept-Encoding");
    res.type("json");
    if (req.acceptsEncodings("gzip", "identity") === "gzip") {
      res.setHeader("Content-Encoding", "gzip");
      return res.send(planosComprimidos.gzip);
    }
    res.send(pronta.json);
  });

  app.post("/api/planos", exige("planos", "editar"), (req, res) => {
    const p = banco.criarPlano(validarPlano(req.body));
    registrar(req, "Cadastrou", `Plano ${p.nome}`);
    res.status(201).json(p);
  });

  app.put("/api/planos/:id", exige("planos", "editar"), (req, res) => {
    const antes = banco.obterPlano(req.params.id);
    if (!antes) return res.status(404).json({ erro: "Plano não encontrado." });
    const p = banco.gravarPlano(req.params.id, validarPlano(req.body));
    const precos = ["faixasEnf", "faixasApto", "faixasEnfFamilia", "faixasAptoFamilia", "tabelasPorVidas", "enfermaria", "apartamento"];
    const mudouPreco = precos.some((k) => JSON.stringify(antes[k] ?? null) !== JSON.stringify(p[k] ?? null));
    const outros = camposMudados(antes, p, { nome: "nome", ativo: "ativo", taxa: "taxa", iof: "IOF", cidade: "cidade", areaComercializacao: "área", administradora: "administradora", entidades: "entidades", rede: "rede", extras: "benefícios", descricao: "observação", copartTexto: "coparticipação", copartTabela: "tabela de coparticipação", carenciaTabela: "carências" });
    registrar(req, "Alterou", `Plano ${p.nome}`, [mudouPreco ? "valores" : "", outros].filter(Boolean).join(", "));
    res.json(p);
  });

  app.delete("/api/planos/:id", exige("planos", "editar"), (req, res) => {
    const p = banco.obterPlano(req.params.id);
    if (!p || !banco.excluirPlano(p.id)) return res.status(404).json({ erro: "Plano não encontrado." });
    registrar(req, "Excluiu", `Plano ${p.nome}`);
    res.status(204).end();
  });

  /* ---------- cotações ---------- */
  // A lista do Histórico vem por mês. A tela diz os meses que já tem e a marca de cada um ("2026-12:ab12cd34ef"), e só volta
  // o que mudou, dos mais novos aos mais antigos, até COTACOES_POR_PARTE por vez. Com "faltam", a tela pede o resto.
  const COTACOES_POR_PARTE = 1000;
  const historicoEmPartes = (req) => {
    const tem = new Map(String(req.query.tem ?? "").split(",").filter(Boolean).map((x) => x.split(":")));
    const porMes = new Map();
    for (const c of banco.listarCotacoes({ usuarioId: req.usuario ? req.usuario.id : undefined, resumo: true })) {
      const mes = c.criadoEm.slice(0, 7);
      if (!porMes.has(mes)) porMes.set(mes, []);
      porMes.get(mes).push(c);
    }
    let enviadas = 0, faltam = false;
    const meses = [...porMes].map(([mes, itens]) => {
      const marca = createHash("sha1").update(JSON.stringify(itens)).digest("hex").slice(0, 12);
      if (tem.get(mes) === marca) return { mes, marca };
      if (enviadas >= COTACOES_POR_PARTE) { faltam = true; return { mes }; }
      enviadas += itens.length;
      return { mes, marca, itens };
    });
    return { meses, faltam };
  };
  app.get("/api/cotacoes", exige("historico", "ver"), (req, res) => {
    const { fone, q, status, resumo } = req.query;
    if (req.query.partes === "1") return res.json(historicoEmPartes(req));
    // Com login, o filtro do dono vai para o banco: cada login só lê as próprias cotações.
    const lista = banco.listarCotacoes({
      usuarioId: req.usuario ? req.usuario.id : undefined,
      fone: typeof fone === "string" ? normFone(fone) : "",
      q: typeof q === "string" ? q : "",
      status: typeof status === "string" ? status : "",
      resumo: resumo === "1",
    });
    res.json(lista.filter((c) => minhaCotacao(req, c.usuarioId)));
  });

  // Uma cotação completa, com a mensagem enviada e os valores digitados.
  app.get("/api/cotacoes/:id", exige("historico", "ver"), (req, res) => {
    const c = cotacaoVisivel(req);
    if (!c) return res.status(404).json(NAO_ACHOU_COTACAO);
    res.json(c);
  });

  // Cliente de uma cotação antiga com telefone errado: o login continua podendo cotar para ele.
  const foneJaCotado = (req) => (fone) => banco.jaCotou(req.usuario?.id ?? "", fone);
  // O preço do Histórico é o do cadastro do plano, como no link da proposta: o valor que vem da tela só conta no plano sem
  // tabela por idade (vai em "over"). O plano que saiu do cadastro fica como já estava nesta cotação.
  const comPrecoDoCadastro = (cotacao, antes = null) => ({
    ...cotacao,
    planos: cotacao.planos.map((p) => {
      const plano = banco.obterPlano(p.id);
      if (plano) {
        const v = planPrices(plano, cotacao.vidas, cotacao.over);
        return { id: plano.id, nome: plano.nome, enf: v.enf ?? null, apto: v.apto ?? null };
      }
      const guardado = antes?.planos.find((x) => x.id === p.id);
      if (!guardado) throw new ErroEntrada("Um dos planos escolhidos não existe mais. Atualize a página e escolha de novo.");
      return guardado;
    }),
  });
  // Vendida precisa do contrato em Contratos Vendidos, com o plano, o valor e a data de ativação. Quem não altera contratos
  // só muda a situação, como na tela.
  const conferirVenda = (req, status, { status: antes = "", emContratos = false } = {}) => {
    if (status === "Vendida" && antes !== "Vendida" && !emContratos && pode(req, "contratos", "editar")) {
      throw new ErroEntrada("Para marcar como Vendida, cadastre o contrato: use Vender no Histórico e informe o plano, o valor e a data de ativação.");
    }
  };
  app.post("/api/cotacoes", exige("cotacao", "editar"), (req, res) => {
    // O dono vem do login, nunca do que a tela envia.
    const nova = comPrecoDoCadastro(validarCotacao(req.body, foneJaCotado(req)));
    conferirVenda(req, nova.status);
    const { cotacao, duplicada } = banco.salvarCotacao({ ...nova, usuarioId: req.usuario?.id ?? "" });
    res.status(duplicada ? 200 : 201).json(cotacao);
  });

  app.put("/api/cotacoes/:id", exige("cotacao", "editar"), (req, res) => {
    const antes = cotacaoVisivel(req);
    if (!antes) return res.status(404).json(NAO_ACHOU_COTACAO);
    const c = banco.atualizarCotacao(req.params.id, comPrecoDoCadastro(validarCotacao(req.body, foneJaCotado(req)), antes));
    const mudou = camposMudados(antes, c, { fone: "telefone", cliente: "nome", tipo: "tipo", municipio: "cidade", vidas: "vidas", planos: "planos e valores", mensagem: "mensagem" });
    if (mudou) registrar(req, "Alterou", `Cotação de ${semExpor(c.cliente, c.fone)}`, mudou);
    res.json(c);
  });

  app.patch("/api/cotacoes/:id", exige("historico", "editar"), (req, res) => {
    if (!STATUS.includes(req.body?.status)) throw new ErroEntrada("Situação inválida.");
    const c = cotacaoVisivel(req);
    if (!c) return res.status(404).json(NAO_ACHOU_COTACAO);
    // Sair de Vendida tira de Contratos Vendidos o contrato que a cotação gerou: precisa poder editar os contratos.
    if (req.body.status !== "Vendida" && c.contratoDaVenda && !pode(req, "contratos", "editar")) {
      return res.status(403).json({ erro: "Tirar de Vendida apaga o contrato desta venda em Contratos Vendidos, e o seu usuário não altera contratos." });
    }
    conferirVenda(req, req.body.status, c);
    const salva = banco.mudarStatus(req.params.id, req.body.status, autorDe(req));
    if (c.status !== req.body.status) registrar(req, "Alterou", `Cotação de ${semExpor(c.cliente, c.fone)}`, `situação: ${c.status} → ${req.body.status}${salva.contratoRemovido ? "; o contrato foi para a Lixeira" : ""}`);
    res.json(salva);
  });

  app.delete("/api/cotacoes/:id", exige("historico", "editar"), (req, res) => {
    const c = cotacaoVisivel(req);
    if (!c || !banco.excluirCotacao(c.id, autorDe(req))) return res.status(404).json(NAO_ACHOU_COTACAO);
    registrar(req, "Excluiu", `Cotação de ${semExpor(c.cliente, c.fone)}`, "foi para a Lixeira");
    res.status(204).end();
  });

  // Venda pelo Histórico: cadastra o cliente em Contratos Vendidos, com o plano, o valor e a data de ativação
  // escolhidos, e deixa a cotação como Vendida. Cada cliente entra uma vez só: já estando lá, a tela só troca a situação.
  app.post("/api/cotacoes/:id/contrato", exige("historico", "editar"), exige("contratos", "editar"), (req, res) => {
    const c = cotacaoVisivel(req);
    if (!c) return res.status(404).json(NAO_ACHOU_COTACAO);
    if (c.emContratos) return res.status(409).json({ erro: "Este cliente já está em Contratos Vendidos." });
    // O contrato fica com o dono da cotação, que é o próprio login.
    const venda = banco.venderCotacao(c.id, { ...validarContrato(req.body, { foneConhecido: c.fone }), usuarioId: c.usuarioId ?? "" });
    registrar(req, "Cadastrou", `Contrato de ${semExpor(venda.contrato.nome, venda.contrato.fone)}`, venda.contrato.plano);
    res.status(201).json({ contratoId: venda.contrato.id, cotacao: venda.cotacao });
  });

  /* ---------- resgate ---------- */
  // Cada login vê e envia só os próprios clientes, inclusive o administrador; o WhatsApp é o dele.
  const precisaDeLogin = (req) => {
    if (!req.usuario) throw new ErroEntrada("Entre com o seu login para usar o resgate.");
    return req.usuario.id;
  };
  const whatsappDoServidor = () => {
    if (!resgate.evolution) throw new ErroEntrada("O envio automático pelo WhatsApp ainda não foi configurado no servidor. Fale com o administrador.");
    return resgate.evolution;
  };
  // Cancelar tira da fila; tentar de novo devolve à fila o que foi cancelado ou deu erro.
  // "liberar" e "sair" são de quem pediu para não receber (respondeu SAIR ou falou com o corretor).
  const ACOES_DO_RESGATE = { cancelar: ["pendente"], reenviar: ["erro", "cancelado", "incerto"], confirmar: ["incerto"] };
  const RECUSA_DO_RESGATE = { cancelar: "Esta mensagem já não está na fila.", reenviar: "Só dá para tentar de novo uma mensagem cancelada, com erro ou a conferir.", confirmar: "Só dá para confirmar uma mensagem a conferir." };
  // saiu: as saídas do login já lidas, quando é a lista inteira.
  const resgateParaTela = ({ usuarioId, ...r }, saiu = (fone) => banco.saidaDe(usuarioId, fone)) => ({ ...r, saiuEm: saiu(r.fone) });
  const mudarSaida = (c, acao) => {
    if (acao === "sair") banco.marcarSaida(c.usuarioId, c.fone);
    else if (!banco.tirarSaida(c.usuarioId, c.fone)) throw new ErroEntrada("Este cliente não pediu para parar de receber.");
  };
  const recusarQuemSaiu = (c, acao) => {
    if (acao === "reenviar" && banco.saidaDe(c.usuarioId, c.fone)) throw new ErroEntrada("Este cliente pediu para não receber mensagens. Use Voltar a receber só se ele pedir.");
  };

  // Mensagem, liga/desliga e ritmo do envio: as mesmas regras no Resgate e na Base de Clientes.
  const validarRitmo = (b) => {
    const mensagem = b.mensagem === undefined ? undefined : textoOpc(b.mensagem, "mensagem", 1000);
    if (b.ativo !== undefined && typeof b.ativo !== "boolean") throw new ErroEntrada("Escolha se o envio automático fica ligado.");
    if (b.avisarSair !== undefined && typeof b.avisarSair !== "boolean") throw new ErroEntrada("Escolha se a mensagem ensina o cliente a sair.");
    const inteiro = (valor, min, max, texto) => {
      if (valor !== undefined && (!Number.isInteger(valor) || valor < min || valor > max)) throw new ErroEntrada(`${texto} precisa ser um número inteiro de ${min} a ${max}.`);
    };
    inteiro(b.limite, LIMITE_RESGATE_MIN, LIMITE_RESGATE_MAX, "O limite de mensagens por dia");
    inteiro(b.intervaloMin, INTERVALO_RESGATE_MIN, INTERVALO_RESGATE_MAX, "O intervalo mínimo, em minutos,");
    inteiro(b.intervaloMax, INTERVALO_RESGATE_MIN, INTERVALO_RESGATE_MAX, "O intervalo máximo, em minutos,");
    return { ativo: b.ativo, avisarSair: b.avisarSair, mensagem, limite: b.limite, intervaloMin: b.intervaloMin, intervaloMax: b.intervaloMax };
  };
  const conferirIntervalo = (novo, atual) => {
    if ((novo.intervaloMin ?? atual.intervaloMin) > (novo.intervaloMax ?? atual.intervaloMax)) throw new ErroEntrada("O intervalo mínimo não pode ser maior que o máximo.");
  };

  // Com milhares de clientes, a lista é montada em partes: quem está nas outras telas não espera.
  app.get("/api/resgate", exige("resgate", "ver"), async (req, res) => {
    const dono = req.usuario?.id ?? "", aceites = await resgate.coletarAosPoucos(dono);
    const saiu = banco.saidasDe(dono);
    // Quando cada cliente contatado vai para a Base de Clientes, para quem tem essa tela.
    const previsao = req.usuario && req.usuario.permissoes?.clientes !== "nenhum" ? banco.previsaoParaBase(dono, aceites) : new Map();
    await respirar();
    res.json({
      ...banco.lerConfigResgate(dono), configurado: resgate.configurado, mensagemPadrao: MENSAGEM_PADRAO,
      regras: {
        diasMin: DIAS_RESGATE_MIN, diasMax: DIAS_RESGATE_MAX, limiteMin: LIMITE_RESGATE_MIN, limiteMax: LIMITE_RESGATE_MAX,
        intervaloMin: INTERVALO_RESGATE_MIN, intervaloMax: INTERVALO_RESGATE_MAX, horario: HORARIO, baseMax: BASE_DIAS_MAX,
      },
      itens: banco.listarResgates(dono).map((r) => resgateParaTela({ ...r, vaiParaBaseEm: previsao.get(r.id) ?? null }, saiu)),
    });
  });

  app.put("/api/resgate/config", exige("resgate", "editar"), (req, res) => {
    const b = req.body ?? {};
    const ritmo = validarRitmo(b);
    if (b.dias !== undefined && (!Number.isInteger(b.dias) || b.dias < DIAS_RESGATE_MIN || b.dias > DIAS_RESGATE_MAX)) {
      throw new ErroEntrada(`Os dias sem cotar precisam ser um número inteiro de ${DIAS_RESGATE_MIN} a ${DIAS_RESGATE_MAX}.`);
    }
    if (b.baseDias !== undefined && (!Number.isInteger(b.baseDias) || b.baseDias < 0 || b.baseDias > BASE_DIAS_MAX)) {
      throw new ErroEntrada(`Os dias para ir para a Base de Clientes precisam ser um número inteiro de 0 a ${BASE_DIAS_MAX}.`);
    }
    const dono = precisaDeLogin(req);
    conferirIntervalo(ritmo, banco.lerConfigResgate(dono));
    const cfg = banco.gravarConfigResgate(dono, { ...ritmo, dias: b.dias, baseDias: b.baseDias });
    // Com outros dias, a fila muda na hora: entra quem passou do novo limite e sai quem ainda não chegou nele.
    if (b.dias !== undefined) resgate.coletar(dono);
    res.json(cfg);
  });

  app.patch("/api/resgate/:id", exige("resgate", "editar"), (req, res) => {
    const r = banco.obterResgate(req.params.id);
    if (!r || r.usuarioId !== precisaDeLogin(req)) return res.status(404).json({ erro: "Cliente não encontrado no resgate." });
    const acao = req.body?.acao;
    if (acao === "sair" || acao === "liberar") {
      mudarSaida(r, acao);
      registrar(req, "Alterou", `Resgate de ${semExpor(r.cliente, r.fone)}`, acao === "sair" ? "não recebe mais mensagens" : "voltou a poder receber mensagens");
      return res.json(resgateParaTela(banco.obterResgate(r.id)));
    }
    recusarQuemSaiu(r, acao);
    if (!Object.hasOwn(ACOES_DO_RESGATE, acao)) throw new ErroEntrada("Ação inválida.");
    if (!ACOES_DO_RESGATE[acao].includes(r.status)) throw new ErroEntrada(RECUSA_DO_RESGATE[acao]);
    const novo = { cancelar: { status: "cancelado" }, reenviar: { status: "pendente", tentativas: 0 }, confirmar: { status: "enviado", enviadoEm: r.enviadoEm } }[acao];
    res.json(resgateParaTela(banco.marcarResgate(r.id, novo)));
  });

  // A conexão do WhatsApp é uma só por login; o Resgate e a Base de Clientes (só administradores) mostram e mudam a mesma.
  const estadoDoWhatsApp = async (req, res) => {
    if (!resgate.evolution) return res.json({ configurado: false, estado: "inexistente", numero: "" });
    // Na tela, confere a ligação de verdade: o número desligado pelo celular aparece como desconectado. Se a Evolution
    // travou nesta conexão, o login passa para uma nova, e o vendedor conecta de novo pelo QR Code.
    const id = precisaDeLogin(req);
    const atual = await resgate.evolution.estado(instanciaDoLogin(banco, id), { conferir: true });
    if (atual.travada) {
      banco.novaVersaoWhatsApp(id);
      return res.json({ configurado: true, estado: "inexistente", numero: "" });
    }
    res.json({ configurado: true, estado: atual.estado, numero: atual.numero });
  };
  const conectarWhatsApp = async (req, res) => {
    res.json(await whatsappDoServidor().conectar(instanciaDoLogin(banco, precisaDeLogin(req))));
  };
  const desconectarWhatsApp = async (req, res) => {
    const id = precisaDeLogin(req);
    const { travada } = (await whatsappDoServidor().desconectar(instanciaDoLogin(banco, id))) ?? {};
    if (travada) banco.novaVersaoWhatsApp(id);
    esquecerConexao(banco, id);
    res.json({ ok: true });
  };
  app.get("/api/resgate/whatsapp", exige("resgate", "ver"), estadoDoWhatsApp);
  app.post("/api/resgate/whatsapp/conectar", exige("resgate", "editar"), conectarWhatsApp);
  app.post("/api/resgate/whatsapp/desconectar", exige("resgate", "editar"), desconectarWhatsApp);

  // Mensagens automáticas do próprio login: quantas saíram hoje, o limite do dia e o retorno de cada envio. Só entra a lista
  // que o login pode ver.
  app.get("/api/mensagens-automaticas", (req, res, next) => exige(pode(req, "resgate", "ver") ? "resgate" : "clientes", "ver")(req, res, next), (req, res) => {
    const dono = req.usuario?.id ?? "", hoje = inicioDoDia(new Date()).toISOString();
    res.json({
      resgate: pode(req, "resgate", "ver") ? { limite: banco.lerConfigResgate(dono).limite, hoje: banco.contarResgatesEnviados(dono, hoje), envios: banco.retornoDasMensagens(dono, "resgates") } : null,
      clientes: pode(req, "clientes", "ver") ? { limite: banco.lerConfigBaseClientes(dono).limite, hoje: banco.contarBaseClientesEnviados(dono, hoje), envios: banco.retornoDasMensagens(dono, "base_clientes") } : null,
    });
  });

  /* ---------- base de clientes ---------- */
  // Cada login tem a própria lista, que recebe a mensagem pelo WhatsApp dele; nem o administrador vê a de outro (LGPD).
  const MAX_IMPORTACAO = 10_000;
  app.get("/api/clientes/whatsapp", exige("clientes", "ver"), estadoDoWhatsApp);
  app.post("/api/clientes/whatsapp/conectar", exige("clientes", "editar"), conectarWhatsApp);
  app.post("/api/clientes/whatsapp/desconectar", exige("clientes", "editar"), desconectarWhatsApp);

  // Quem já recebeu também pode ser cancelado (pediu para não receber mais): a mensagem não se repete para ele.
  const ACOES_DA_BASE = { ...ACOES_DO_RESGATE, cancelar: ["pendente", "aguardando", "enviado"], reenviar: ["aguardando", "enviado", ...ACOES_DO_RESGATE.reenviar] };
  const meuCliente = (req) => {
    const c = banco.obterBaseCliente(req.params.id);
    if (!c || c.usuarioId !== precisaDeLogin(req)) throw new ErroNaoEncontrado("Cliente não encontrado na base.");
    return c;
  };
  const clienteParaTela = (c) => resgateParaTela(banco.comResultado(c.usuarioId, [c])[0]);
  const nomeEFone = (b, atual = null) => {
    const cliente = textoOpc(b?.cliente, "nome", 200);
    if (!cliente) throw new ErroEntrada("Informe o nome do cliente.");
    return { cliente, fone: validarFone(b?.fone, "Informe o telefone do cliente com DDD.", (f) => f === atual?.fone) };
  };
  // O mesmo número com e sem o nono dígito é o mesmo cliente. Quem já estava repetido na base continua podendo corrigir o nome.
  const validarBaseCliente = (req, atual = null) => {
    const { cliente, fone } = nomeEFone(req.body, atual);
    const igual = fone === atual?.fone ? null : banco.baseClientePorFone(precisaDeLogin(req), fone, atual?.id);
    if (igual) throw new ErroEntrada(`Este telefone já está na base, no nome de ${igual.cliente}.`);
    return { cliente, fone };
  };

  app.get("/api/clientes", exige("clientes", "ver"), async (req, res) => {
    const dono = req.usuario?.id ?? "";
    await resgate.coletarAosPoucos(dono);
    const saiu = banco.saidasDe(dono);
    res.json({
      ...banco.lerConfigBaseClientes(dono), configurado: resgate.configurado,
      regras: {
        limiteMin: LIMITE_RESGATE_MIN, limiteMax: LIMITE_RESGATE_MAX, intervaloMin: INTERVALO_RESGATE_MIN, intervaloMax: INTERVALO_RESGATE_MAX, horario: HORARIO,
        repetirMax: REPETIR_MESES_MAX, prazoMax: PRAZO_RESULTADO_MAX, resgateMax: RESGATE_MESES_MAX,
      },
      itens: banco.comResultado(dono, banco.listarBaseClientes(dono)).map((c) => resgateParaTela(c, saiu)),
    });
  });

  app.post("/api/clientes", exige("clientes", "editar"), (req, res) => {
    const dados = validarBaseCliente(req);
    res.status(201).json(clienteParaTela(banco.criarBaseCliente({ ...dados, usuarioId: precisaDeLogin(req) })));
  });

  // Planilha: a tela lê o arquivo e manda só os nomes e telefones.
  app.post("/api/clientes/importar", exige("clientes", "editar"), (req, res) => {
    const dono = precisaDeLogin(req), lista = req.body?.clientes;
    if (!Array.isArray(lista) || !lista.length) throw new ErroEntrada("A planilha não tem clientes para importar.");
    if (lista.length > MAX_IMPORTACAO) throw new ErroEntrada(`Importe no máximo ${MAX_IMPORTACAO} clientes por vez.`);
    res.json(banco.importarBaseClientes(dono, lista.map((c) => nomeEFone(c))));
  });

  app.put("/api/clientes/config", exige("clientes", "editar"), (req, res) => {
    const dono = precisaDeLogin(req), atual = banco.lerConfigBaseClientes(dono), novo = validarRitmo(req.body ?? {});
    const meses = req.body?.repetirMeses;
    if (meses !== undefined) {
      if (!Number.isInteger(meses) || meses < 0 || meses > REPETIR_MESES_MAX) throw new ErroEntrada(`O prazo para repetir a mensagem precisa ser de 0 a ${REPETIR_MESES_MAX} meses.`);
      novo.repetirMeses = meses;
    }
    const prazo = req.body?.prazoDias;
    if (prazo !== undefined) {
      if (!Number.isInteger(prazo) || prazo < 1 || prazo > PRAZO_RESULTADO_MAX) throw new ErroEntrada(`O prazo do resultado precisa ser de 1 a ${PRAZO_RESULTADO_MAX} dias.`);
      novo.prazoDias = prazo;
    }
    const espera = req.body?.resgateMeses;
    if (espera !== undefined) {
      if (!Number.isInteger(espera) || espera < 0 || espera > RESGATE_MESES_MAX) throw new ErroEntrada(`A espera de quem veio do Resgate precisa ser de 0 a ${RESGATE_MESES_MAX} meses.`);
      novo.resgateMeses = espera;
    }
    conferirIntervalo(novo, atual);
    if ((novo.ativo ?? atual.ativo) && !(novo.mensagem ?? atual.mensagem).trim()) throw new ErroEntrada("Escreva e salve a mensagem para usar o envio automático.");
    res.json(banco.gravarConfigBaseClientes(dono, novo));
  });

  app.post("/api/clientes/reenviar", exige("clientes", "editar"), (req, res) => {
    res.json({ quantos: banco.reenviarBaseClientes(precisaDeLogin(req)) });
  });

  app.put("/api/clientes/:id", exige("clientes", "editar"), (req, res) => {
    const c = meuCliente(req);
    const novo = banco.editarBaseCliente(c.id, validarBaseCliente(req, c)), mudou = camposMudados(c, novo, { cliente: "nome", fone: "telefone" });
    if (mudou) registrar(req, "Alterou", `Base de Clientes: ${semExpor(novo.cliente, novo.fone)}`, mudou);
    res.json(clienteParaTela(novo));
  });

  app.patch("/api/clientes/:id", exige("clientes", "editar"), (req, res) => {
    const c = meuCliente(req), acao = String(req.body?.acao ?? "");
    if (acao === "sair" || acao === "liberar") {
      mudarSaida(c, acao);
      registrar(req, "Alterou", `Base de Clientes: ${semExpor(c.cliente, c.fone)}`, acao === "sair" ? "não recebe mais mensagens" : "voltou a poder receber mensagens");
      return res.json(clienteParaTela(banco.obterBaseCliente(c.id)));
    }
    recusarQuemSaiu(c, acao);
    const { resultado, naoRecebe } = banco.comResultado(c.usuarioId, [c])[0];
    // A tela não marca mais Cotou à mão; quem foi marcado antes ainda pode ser desmarcado.
    if (acao === "desmarcar") {
      if (!resultado.marcado) throw new ErroEntrada("Este resultado não foi marcado à mão.");
      return res.json(clienteParaTela(banco.marcarCotou(c.id, null)));
    }
    if (acao === "reenviar" && naoRecebe) throw new ErroEntrada("Este cliente já está em negociação ou comprou, então não recebe mensagens desta tela.");
    if (!Object.hasOwn(ACOES_DA_BASE, acao)) throw new ErroEntrada("Ação inválida.");
    if (!ACOES_DA_BASE[acao].includes(c.status)) throw new ErroEntrada(acao === "reenviar" ? "Este cliente já está na fila." : RECUSA_DO_RESGATE[acao]);
    const novo = { cancelar: { status: "cancelado" }, reenviar: { status: "pendente", tentativas: 0 }, confirmar: { status: "enviado" } }[acao];
    res.json(clienteParaTela(banco.marcarBaseCliente(c.id, novo)));
  });

  app.delete("/api/clientes/:id", exige("clientes", "editar"), (req, res) => {
    const c = meuCliente(req);
    banco.excluirBaseCliente(c.id);
    registrar(req, "Excluiu", `Base de Clientes: ${semExpor(c.cliente, c.fone)}`);
    res.status(204).end();
  });

  /* ---------- cotações do site ---------- */
  // Pedidos que o cliente fez na página do site. A fila é da equipe: quem tem a tela vê todos. O administrador vê também os
  // leads do Instagram que ficaram sem vendedor (login desativado, excluído ou sem o menu); a equipe não vê esses.
  // Cada pedido traz a última cotação do próprio login para aquele WhatsApp, feita depois do pedido: é ela que
  // "Marcar como vendido" leva a Contratos Vendidos. Cotação de outro vendedor não aparece (LGPD).
  app.get("/api/site", exige("site", "ver"), (req, res) => {
    const { estado, url } = linkPublico();
    res.json({ noAr: banco.siteNoAr(), link: estado === "ativo" ? `${url}/` : "", empresa: { sobre: SOBRE_PADRAO, ...banco.lerEmpresaDoSite() },
      itens: banco.listarPedidosDoSite(null, { cotacaoDe: req.usuario?.id ?? "", admin: eAdmin(req) }).map(pedidoParaTela) });
  });

  app.put("/api/site/config", soAdmin, (req, res) => {
    const noAr = req.body?.noAr;
    if (typeof noAr !== "boolean") throw new ErroEntrada("Diga se a página fica no ar ou fora do ar.");
    banco.gravarSiteNoAr(noAr);
    registrar(req, "Alterou", "Página do site", noAr ? "no ar" : "fora do ar");
    res.json({ noAr });
  });

  app.put("/api/site/empresa", soAdmin, (req, res) => {
    let empresa;
    try {
      empresa = validarEmpresa(req.body);
    } catch (e) {
      throw e instanceof ErroPedido ? new ErroEntrada(e.message) : e;
    }
    // Sem texto próprio, vale o padrão: assim a página nunca fica com "Quem somos" vazio.
    if (!empresa.sobre) empresa.sobre = SOBRE_PADRAO;
    banco.gravarEmpresaDoSite(empresa);
    registrar(req, "Alterou", "Página do site", "dados da empresa");
    res.json(empresa);
  });

  /* ---------- avaliações dos clientes ---------- */
  // Chegam pelo link que o cliente recebe no dia em que o plano ativa. Só o administrador vê e decide o que vai para
  // o site. A lista mostra o nome como o site mostraria (sem nome completo nem telefone).
  app.get("/api/site/avaliacoes", soAdmin, (_req, res) => {
    const { lista, ...resto } = banco.listarAvaliacoes();
    res.json({ ...resto, lista: lista.map(({ nome, cidade, ...a }) => ({ ...a, quem: quemAvaliou(nome, cidade) })) });
  });

  app.put("/api/site/avaliacoes/config", soAdmin, (req, res) => {
    const ligado = req.body?.ligado;
    if (typeof ligado !== "boolean") throw new ErroEntrada("Diga se o envio do link de avaliação fica ligado ou desligado.");
    banco.gravarAvaliacoesLigado(ligado);
    registrar(req, "Alterou", "Avaliações", ligado ? "envio ligado" : "envio desligado");
    res.json({ ligado });
  });

  const AVALIACAO_SUMIU = { erro: "Esta avaliação não está mais na lista." };
  app.put("/api/site/avaliacoes/:id", soAdmin, (req, res) => {
    const situacao = req.body?.situacao;
    if (!["publicada", "oculta"].includes(situacao)) throw new ErroEntrada("Escolha publicar ou ocultar a avaliação.");
    if (!banco.mudarAvaliacao(req.params.id, situacao)) {
      return res.status(situacao === "publicada" ? 409 : 404).json(situacao === "publicada" ? { erro: "O cliente não autorizou mostrar esta avaliação no site." } : AVALIACAO_SUMIU);
    }
    registrar(req, situacao === "publicada" ? "Publicou" : "Ocultou", "Avaliação de cliente");
    res.json({ situacao });
  });

  const PEDIDO_SUMIU = { erro: "Este pedido não está mais na lista." };
  // Pedido que veio do post de um vendedor é só dele: não aparece nem se mexe pela fila da equipe.
  const pedidoDaFila = (req) => {
    const p = banco.obterPedidoDoSite(req.params.id);
    return p && !p.dono && (!p.postId || eAdmin(req)) ? p : null;
  };
  app.post("/api/site/:id/atender", exige("site", "editar"), exige("cotacao", "editar"), (req, res) => {
    const atual = pedidoDaFila(req);
    if (!atual) return res.status(404).json(PEDIDO_SUMIU);
    if (!banco.atenderPedidoDoSite(atual.id, req.usuario?.id ?? "", req.body?.assumir === true, { daFila: true })) {
      return res.status(409).json({ erro: `${atual.atendente || "Outra pessoa"} já está com este pedido.`, codigo: "em_atendimento" });
    }
    res.json(pedidoParaTela(banco.obterPedidoDoSite(atual.id)));
  });

  // Chamar o cliente no WhatsApp já é atender: o pedido novo fica com quem chamou. Se ele já está com outra pessoa, a tela pergunta
  // antes de abrir a conversa; com mesmoAssim, a conversa abre e o pedido continua com quem estava.
  app.post("/api/site/:id/chamou", exige("site", "editar"), (req, res) => {
    const p = pedidoDaFila(req), eu = req.usuario?.id ?? "";
    if (!p) return res.status(404).json(PEDIDO_SUMIU);
    const ficou = !p.atendidoEm && banco.atenderPedidoDoSite(p.id, eu, false, { daFila: true });
    if (!ficou && p.atendidoPor !== eu && req.body?.mesmoAssim !== true) {
      return res.status(409).json({ erro: `${p.atendente || "Outra pessoa"} já está com este pedido.`, codigo: "em_atendimento" });
    }
    if (!ficou) banco.chamouLead(p.id, eu);
    res.status(204).end();
  });

  app.delete("/api/site/:id", exige("site", "editar"), (req, res) => {
    const p = pedidoDaFila(req);
    if (!p) return res.status(404).json(PEDIDO_SUMIU);
    banco.excluirLead(p.id, { autor: autorDe(req), daFila: true });
    registrar(req, "Excluiu", `Leads Site: ${semExpor(p.cliente, p.fone)}`);
    res.status(204).end();
  });

  // As planilhas dos leads são montadas no navegador; o registro guarda quem baixou e quantos leads, sem os dados deles.
  const registrarExcel = (item) => (req, res) => {
    const quantos = req.body?.quantos;
    if (!Number.isInteger(quantos) || quantos < 1 || quantos > 1_000_000) throw new ErroEntrada("Não há leads para baixar.");
    registrar(req, "Baixou", item, `${quantos} ${quantos === 1 ? "lead" : "leads"}`);
    res.status(204).end();
  };
  app.post("/api/site/excel", exige("site", "ver"), registrarExcel("Excel dos Leads Site"));

  // Pedidos que chegaram fora do normal e ficaram separados: confirmar que um é de verdade, ou apagar todos.
  app.post("/api/site/:id/liberar", exige("site", "editar"), (req, res) => {
    const p = pedidoDaFila(req);
    if (!p || !banco.liberarPedidoDoSite(p.id)) return res.status(404).json(PEDIDO_SUMIU);
    res.status(204).end();
  });
  app.post("/api/site/suspeitos/excluir", exige("site", "editar"), (req, res) => {
    const quantos = banco.excluirSuspeitos("", { admin: eAdmin(req) });
    if (quantos) registrar(req, "Excluiu", "Leads Site: pedidos separados para conferir", String(quantos));
    res.json({ quantos });
  });

  /* ---------- posts do Instagram ---------- */
  // O vendedor dá um nome e recebe um link com o código do post; a postagem ele faz por conta própria, no Instagram.
  // Quem pede cotação por esse link vira lead dele, e só ele vê. Também tem um link fixo, para a bio do Instagram.
  const quemPosta = (req) => req.usuario?.id ?? "";
  const POST_SUMIU = { erro: "Este post não está mais na lista." };
  const meuPost = (req, { excluido = false } = {}) => {
    const p = banco.obterPost(req.params.id);
    return p && (excluido || !p.excluido) && p.usuarioId === quemPosta(req) ? p : null;
  };
  const postParaTela = (link) => ({ usuarioId, ...p }) => ({ ...p, link: link ? `${link}/?p=${p.codigo}` : "" });
  const meuLead = (req) => {
    const p = banco.obterPedidoDoSite(req.params.id);
    return p && p.dono && p.dono === quemPosta(req) ? p : null;
  };
  const lerPost = (b) => {
    const titulo = textoOpc(b?.titulo, "nome", 120);
    if (!titulo) throw new ErroEntrada("Dê um nome para o link, para saber de onde veio cada lead.");
    // PF ou CNPJ: o formulário já abre para esse tipo. Vazio: o formulário pergunta ao cliente.
    const formulario = b.formulario ?? "";
    if (!["", "PF", "CNPJ"].includes(formulario)) throw new ErroEntrada("Escolha se o link é para pessoa física ou CNPJ.");
    return { titulo, formulario };
  };

  app.get("/api/posts", exige("posts", "ver"), (req, res) => {
    const dono = quemPosta(req), { estado, url } = linkPublico();
    const link = estado === "ativo" ? url.replace(/\/$/, "") : "";
    const { bio, posts, excluidos } = banco.listarPosts(dono);
    // Quem já era cliente deste login antes de pedir. Só os dados dele: o cliente de outro vendedor não aparece (LGPD).
    const clientes = banco.clientesDoLogin(dono);
    const jaEra = (p) => (clientes.get(chaveDoFone(p.fone)) ?? []).filter((c) => c.desde < p.criadoEm).map((c) => c.onde);
    res.json({ noAr: banco.siteNoAr(), temLink: !!link, visitasDesde: banco.visitasPorMesDesde(), bio: postParaTela(link)(bio), posts: posts.map(postParaTela(link)), excluidos: excluidos.map(postParaTela(link)),
      leads: banco.listarPedidosDoSite(null, { dono, cotacaoDe: dono }).map((p) => ({ ...pedidoParaTela(p), jaCliente: jaEra(p) })) });
  });

  // Resultado por vendedor: só números, sem nenhum dado de cliente. mes (aaaa-mm): só o que chegou nele. Sem mes, tudo.
  app.get("/api/posts/resumo", soAdmin, (req, res) => {
    const mes = req.query.mes ?? "";
    if (mes !== "" && !(typeof mes === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(mes))) throw new ErroEntrada("Mês inválido.");
    res.json({ mes, ...banco.mesesDoResumo(), vendedores: banco.resumoDosVendedores(mes) });
  });

  app.post("/api/posts/excel", exige("posts", "ver"), registrarExcel("Excel dos Leads Instagram"));

  app.post("/api/posts", exige("posts", "editar"), (req, res) => {
    const post = banco.criarPost(quemPosta(req), lerPost(req.body)), { estado, url } = linkPublico();
    registrar(req, "Criou", `Link de post do Instagram ${post.codigo}`);
    res.status(201).json(postParaTela(estado === "ativo" ? url.replace(/\/$/, "") : "")(post));
  });

  app.put("/api/posts/:id", exige("posts", "editar"), (req, res) => {
    const p = meuPost(req);
    if (!p || p.bio) return res.status(404).json(POST_SUMIU);
    const novo = lerPost(req.body), mudou = camposMudados(p, novo, { titulo: "nome", formulario: "para quem é o formulário" });
    banco.alterarPost(p.id, novo);
    if (mudou) registrar(req, "Alterou", `Link de post do Instagram ${p.codigo}`, mudou);
    res.status(204).end();
  });

  app.put("/api/posts/:id/pausa", exige("posts", "editar"), (req, res) => {
    // O link excluído continua publicado por aí: dá para pausar sem trazer de volta para a lista.
    const p = meuPost(req, { excluido: true }), pausado = req.body?.pausado;
    if (!p || p.bio) return res.status(404).json(POST_SUMIU);
    if (typeof pausado !== "boolean") throw new ErroEntrada("Diga se o link fica pausado ou não.");
    if (pausado !== p.pausado) {
      banco.pausarPost(p.id, pausado);
      registrar(req, "Alterou", `Link de post do Instagram ${p.codigo}`, pausado ? "pausado" : "voltou a receber pedidos");
    }
    res.status(204).end();
  });

  app.post("/api/posts/:id/restaurar", exige("posts", "editar"), (req, res) => {
    const p = meuPost(req, { excluido: true });
    if (!p || !banco.restaurarPost(p.id)) return res.status(404).json(POST_SUMIU);
    registrar(req, "Restaurou", `Link de post do Instagram ${p.codigo}`);
    res.status(204).end();
  });

  app.delete("/api/posts/:id", exige("posts", "editar"), (req, res) => {
    const p = meuPost(req);
    if (!p || p.bio || !banco.excluirPost(p.id)) return res.status(404).json(POST_SUMIU);
    registrar(req, "Excluiu", `Link de post do Instagram ${p.codigo}`);
    res.status(204).end();
  });

  app.post("/api/posts/leads/:id/atender", exige("posts", "editar"), exige("cotacao", "editar"), (req, res) => {
    const p = meuLead(req);
    if (!p) return res.status(404).json(PEDIDO_SUMIU);
    banco.atenderPedidoDoSite(p.id, quemPosta(req), true);
    res.json(pedidoParaTela(banco.obterPedidoDoSite(p.id)));
  });

  app.delete("/api/posts/leads/:id", exige("posts", "editar"), (req, res) => {
    const p = meuLead(req);
    if (!p) return res.status(404).json(PEDIDO_SUMIU);
    banco.excluirLead(p.id, { autor: autorDe(req) });
    registrar(req, "Excluiu", `Lead de post: ${semExpor(p.cliente, p.fone)}`);
    res.status(204).end();
  });

  // Chamar o cliente no WhatsApp já é atender: o lead novo passa para Em atendimento.
  app.post("/api/posts/leads/:id/chamou", exige("posts", "editar"), (req, res) => {
    const p = meuLead(req);
    if (!p) return res.status(404).json(PEDIDO_SUMIU);
    banco.chamouLead(p.id, quemPosta(req));
    res.status(204).end();
  });

  // Anotação e motivo da perda, nas duas telas. Em Leads Site, a equipe toda vê a anotação.
  const anotar = (achar, daFila) => (req, res) => {
    const p = achar(req);
    if (!p) return res.status(404).json(PEDIDO_SUMIU);
    const nota = req.body?.nota ?? "", motivo = req.body?.motivo ?? "";
    if (typeof nota !== "string" || nota.length > 1000) throw new ErroEntrada("A anotação pode ter até 1.000 letras.");
    if (motivo !== "" && !MOTIVOS_DA_PERDA.includes(motivo)) throw new ErroEntrada("Escolha o motivo da perda.");
    if (motivo && p.situacao === "vendido") throw new ErroEntrada("Este lead já foi vendido.");
    res.json({ juntou: banco.anotarLead(p.id, { nota: nota.trim(), motivo, daFila: daFila ? req.usuario?.id ?? "" : "" }) });
  };
  app.put("/api/posts/leads/:id/anotacao", exige("posts", "editar"), anotar(meuLead, false));
  app.put("/api/site/:id/anotacao", exige("site", "editar"), anotar(pedidoDaFila, true));

  // Corrigir o que o cliente digitou errado (nome, WhatsApp e cidade), nas duas telas.
  const corrigir = (achar, tela) => (req, res) => {
    const p = achar(req);
    if (!p) return res.status(404).json(PEDIDO_SUMIU);
    let novo;
    try {
      novo = validarCorrecao(req.body, p, { cidades: cidadesDoSite(banco.listarPlanos()) });
    } catch (e) {
      throw e instanceof ErroPedido ? new ErroEntrada(e.message) : e;
    }
    if (p.situacao === "vendido" && !mesmoFone(novo.fone, p.fone)) throw new ErroEntrada("Este lead já foi vendido: a venda foi achada por este WhatsApp.");
    const mudou = camposMudados(p, novo, { cliente: "nome", fone: "WhatsApp", municipio: "cidade", uf: "estado" }), juntou = !!mudou && banco.corrigirPedido(p.id, novo);
    if (mudou) registrar(req, "Alterou", `${tela}: ${semExpor(p.cliente, p.fone)}`, mudou);
    res.json({ juntou, pedido: pedidoParaTela(banco.obterPedidoDoSite(p.id)) });
  };
  app.put("/api/posts/leads/:id/dados", exige("posts", "editar"), corrigir(meuLead, "Lead de post"));
  app.put("/api/site/:id/dados", exige("site", "editar"), corrigir(pedidoDaFila, "Leads Site"));

  // Cliente que pede para apagar os dados (LGPD): o administrador acha pelo telefone os leads de todos os vendedores e recebe só
  // as quantidades. Apagar é de vez, sem Lixeira. Cotações e contratos não entram: são de cada vendedor.
  const foneDoCliente = (req) => {
    const fone = normFone(req.body?.fone);
    if (problemaNoFone(fone)) throw new ErroEntrada("Digite o WhatsApp do cliente com o DDD.");
    return fone;
  };
  app.post("/api/leads/do-telefone", soAdmin, (req, res) => {
    const { leads, lixeira } = banco.leadsDoFone(foneDoCliente(req));
    res.json({ leads: leads.length, naLixeira: lixeira.length });
  });
  app.post("/api/leads/apagar-do-telefone", soAdmin, (req, res) => {
    const fone = foneDoCliente(req), apagados = banco.apagarLeadsDoFone(fone), n = apagados.leads + apagados.naLixeira;
    if (n) registrar(req, "Apagou de vez", `Leads do telefone com final ${fone.slice(-4)}`, `${n} ${n === 1 ? "lead" : "leads"}, a pedido do cliente`);
    res.json(apagados);
  });

  app.post("/api/posts/leads/:id/liberar", exige("posts", "editar"), (req, res) => {
    const p = meuLead(req);
    if (!p || !banco.liberarPedidoDoSite(p.id)) return res.status(404).json(PEDIDO_SUMIU);
    res.status(204).end();
  });

  // Pedido repetido, nas duas telas: tirar o destaque (quem atende já abriu) e trocar os dados à mostra pelos de outro pedido.
  // Em "Ver como", o destaque continua: quem precisa ver é o vendedor.
  for (const [rota, tela, achar] of [["/api/posts/leads", "posts", meuLead], ["/api/site", "site", pedidoDaFila]]) {
    app.post(`${rota}/:id/visto`, exige(tela, "editar"), (req, res) => {
      const p = achar(req);
      if (!p) return res.status(404).json(PEDIDO_SUMIU);
      if (!req.usuario?.verComo) banco.marcarPedidoVisto(p.id);
      res.status(204).end();
    });
    app.post(`${rota}/:id/usar`, exige(tela, "editar"), (req, res) => {
      const p = achar(req);
      if (!p) return res.status(404).json(PEDIDO_SUMIU);
      if (typeof req.body?.em !== "string" || !banco.usarPedido(p.id, req.body.em)) throw new ErroEntrada("Este pedido não está mais guardado. Atualize a página.");
      res.json(pedidoParaTela(banco.obterPedidoDoSite(p.id)));
    });
  }

  app.post("/api/posts/suspeitos/excluir", exige("posts", "editar"), (req, res) => {
    const quantos = banco.excluirSuspeitos(precisaDeLogin(req));
    if (quantos) registrar(req, "Excluiu", "Leads de post separados para conferir", String(quantos));
    res.json({ quantos });
  });

  /* ---------- contratos vendidos ---------- */
  // Cada login vê e altera só os contratos que cadastrou, inclusive o administrador.
  const donoDoLogin = (req) => req.usuario?.id ?? "";
  const contratoDoLogin = (req) => {
    const c = banco.obterContrato(req.params.id);
    return c && c.usuarioId === donoDoLogin(req) ? c : null;
  };
  const NAO_ACHOU_CONTRATO = { erro: "Contrato não encontrado." };
  // A tela recebe o contrato sem o dono e com a lista dos documentos (sem o conteúdo deles).
  const paraTela = (contratos) => {
    const arquivos = banco.arquivosDosContratos(contratos.map((c) => c.id));
    return contratos.map(({ usuarioId, ...c }) => ({ ...c, arquivos: arquivos.get(c.id) ?? [] }));
  };
  const semDono = (c) => paraTela([c])[0];

  app.get("/api/contratos", exige("contratos", "ver"), (req, res) => {
    res.json(paraTela(banco.listarContratos({ usuarioId: donoDoLogin(req) })));
  });

  // Documentos do cliente: PDF ou imagem, um por envio, com o nome do arquivo no cabeçalho.
  app.post("/api/contratos/:id/arquivos", exige("contratos", "editar"), express.raw({ type: () => true, limit: MAX_ARQUIVO }), (req, res) => {
    if (!contratoDoLogin(req)) return res.status(404).json(NAO_ACHOU_CONTRATO);
    const dados = req.body;
    const tipo = tipoDoDocumento(dados);
    if (!tipo) throw new ErroEntrada("Envie um arquivo PDF, JPG, PNG ou WebP.");
    const { quantos, bytes } = banco.tamanhoDosArquivosDoContrato(req.params.id);
    if (quantos >= MAX_ARQUIVOS_DO_CONTRATO || bytes + dados.length > MAX_TOTAL_DO_CONTRATO) {
      throw new ErroEntrada(`Este contrato chegou ao limite de ${MAX_ARQUIVOS_DO_CONTRATO} documentos ou ${MAX_TOTAL_DO_CONTRATO / 1024 / 1024} MB. Exclua algum para enviar outro.`);
    }
    conferirEspaco(dados.length);
    res.status(201).json(banco.guardarArquivoDoContrato(req.params.id, { nome: nomeDoArquivo(req, tipo), tipo, dados }));
  });

  app.get("/api/contratos/:id/arquivos/:arquivo", exige("contratos", "ver"), (req, res) => {
    const a = contratoDoLogin(req) && banco.lerArquivoDoContrato(req.params.id, req.params.arquivo);
    if (!a) return res.status(404).json({ erro: "Documento não encontrado." });
    res.setHeader("Content-Type", a.tipo);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Disposition", `${req.query.baixar ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(a.nome)}`);
    res.send(a.dados);
  });

  app.delete("/api/contratos/:id/arquivos/:arquivo", exige("contratos", "editar"), (req, res) => {
    const c = contratoDoLogin(req);
    if (!c || !banco.excluirArquivoDoContrato(c.id, req.params.arquivo)) return res.status(404).json({ erro: "Documento não encontrado." });
    registrar(req, "Excluiu", `Documento do contrato de ${semExpor(c.nome, c.fone)}`);
    res.status(204).end();
  });

  // O mesmo cliente, plano e ativação já cadastrados: a tela pergunta antes de repetir (clique duplo, por exemplo).
  const contratoRepetido = (req, dados) => req.body?.confirmarRepetido !== true && banco.contratoIgual(dados)
    && { erro: `${dados.nome} já tem um contrato de ${dados.plano} com a mesma data de ativação.`, codigo: "contrato_repetido" };

  app.post("/api/contratos", exige("contratos", "editar"), (req, res) => {
    const dados = { ...validarContrato(req.body), usuarioId: donoDoLogin(req) }, repetido = contratoRepetido(req, dados);
    if (repetido) return res.status(409).json(repetido);
    registrar(req, "Cadastrou", `Contrato de ${semExpor(dados.nome, dados.fone)}`, dados.plano);
    res.status(201).json(semDono(banco.criarContrato(dados)));
  });

  app.put("/api/contratos/:id", exige("contratos", "editar"), (req, res) => {
    const atual = contratoDoLogin(req);
    if (!atual) return res.status(404).json(NAO_ACHOU_CONTRATO);
    const c = banco.gravarContrato(req.params.id, validarContrato(req.body, { atual }));
    const mudou = camposMudados(atual, c, { nome: "nome", fone: "telefone", email: "e-mail", plano: "plano", valor: "valor", ativacao: "ativação" });
    if (mudou) registrar(req, "Alterou", `Contrato de ${semExpor(c.nome, c.fone)}`, mudou);
    res.json(semDono(c));
  });

  app.patch("/api/contratos/:id/contato", exige("contratos", "editar"), (req, res) => {
    if (typeof req.body?.feito !== "boolean") throw new ErroEntrada("Informe se o contato foi feito.");
    if (!contratoDoLogin(req)) return res.status(404).json(NAO_ACHOU_CONTRATO);
    res.json(semDono(banco.marcarContato(req.params.id, req.body.feito)));
  });

  app.delete("/api/contratos/:id", exige("contratos", "editar"), (req, res) => {
    const c = contratoDoLogin(req);
    if (!c || !banco.excluirContrato(c.id, autorDe(req))) return res.status(404).json(NAO_ACHOU_CONTRATO);
    registrar(req, "Excluiu", `Contrato de ${semExpor(c.nome, c.fone)}`, "foi para a Lixeira");
    res.status(204).end();
  });

  /* ---------- links públicos das propostas ---------- */
  // Todos os planos são conferidos antes de salvar qualquer coisa: o que não existe mais ou não aceita o tamanho
  // do grupo (ex.: Amil PME com 1 vida) é recusado, e nenhum link fica salvo pela metade.
  const planosDoPedido = (pedido) => pedido.planos.map((id) => {
    const plano = banco.obterPlano(String(id));
    if (!plano) throw new ErroEntrada("Um dos planos escolhidos não existe mais.");
    const v = planPrices(plano, pedido.vidas, pedido.over);
    if (v.minimo) throw new ErroEntrada(`${plano.nome} é para grupos a partir de ${v.minimo} vidas.`);
    if (v.maximo) throw new ErroEntrada(`${plano.nome} é para grupos de até ${v.maximo} vidas.`);
    if (v.soFaixas) throw new ErroEntrada(`${plano.nome} é só para ${v.soFaixas}.`);
    if (v.semAdulto) throw new ErroEntrada(`${plano.nome} não cota só menores de 18 anos: inclua alguém de 19 anos ou mais.`);
    return plano;
  });

  app.post("/api/propostas", exige("cotacao", "editar"), (req, res) => {
    const pedido = validarPedidoDeLinks(req.body);
    // Só quem tem o telefone da proposta pode aceitar: sem ele, qualquer pessoa com o link aceitaria.
    validarFone(req.body.fone, "Informe o WhatsApp do cliente para gerar o link da proposta.", foneJaCotado(req));
    const { estado, url } = linkPublico();
    if (estado !== "ativo") return res.status(503).json({ erro: "Os links das propostas não estão disponíveis agora. Tente de novo em instantes.", codigo: "sem_link" });
    const corretor = corretorDaProposta(req);
    // A cotação do histórico de onde os links saem: ao excluí-la, os links saem juntos.
    const cotacao = typeof req.body?.cotacaoId === "string" ? banco.obterCotacao(req.body.cotacaoId) : null;
    const daCotacao = cotacao && minhaCotacao(req, cotacao.usuarioId) ? cotacao.id : null;
    const planos = planosDoPedido(pedido);
    const tokens = banco.salvarPropostas(planos.map((plano) => montarSnapshot(plano, pedido, corretor)), pedido.fone, daCotacao);
    const links = planos.map((plano, i) => ({ id: plano.id, nome: plano.nome, url: `${url}/p/${tokens[i]}` }));
    res.status(201).json({ links });
  });

  // Página de cada plano para virar imagem: nada fica salvo.
  app.post("/api/propostas/previa", exige("cotacao", "ver"), (req, res) => {
    const pedido = validarPedidoDeLinks(req.body);
    const corretor = corretorDe(req);
    res.json({
      // "tabelas": a imagem só com coparticipação e carências; vazia quando o plano não tem nenhuma.
      paginas: planosDoPedido(pedido).map((plano) => {
        const s = montarSnapshot(plano, pedido, corretor);
        return { id: plano.id, html: renderizarProposta(s, {}, { paraImagem: true }), tabelas: renderizarTabelas(s) };
      }),
    });
  });

  // Vários planos lado a lado para virar imagem: nada fica salvo. Ao contrário da prévia (quem só vê a cotação também
  // vê as imagens), o comparativo serve para copiar e baixar, como os botões das imagens: só para quem edita a cotação.
  app.post("/api/propostas/comparativo", exige("cotacao", "editar"), (req, res) => {
    const pedido = validarPedidoDeLinks(req.body);
    if (pedido.planos.length < 2 || pedido.planos.length > MAX_PLANOS_COMPARATIVO) {
      throw new ErroEntrada(`Escolha de 2 a ${MAX_PLANOS_COMPARATIVO} planos para comparar.`);
    }
    const corretor = corretorDe(req);
    const snapshots = planosDoPedido(pedido).map((plano) => montarSnapshot(plano, pedido, corretor));
    res.json({ html: renderizarComparativo(snapshots) });
  });

  /* ---------- estudo de troca de plano ---------- */
  // Página do estudo no modelo escolhido, para virar imagem e PDF: nada fica salvo.
  app.post("/api/estudos/previa", exige("estudo", "ver"), (req, res) => {
    const modelo = req.body?.modelo ?? "comparativo";
    if (!Object.hasOwn(TAMANHO_DO_ESTUDO, modelo)) throw new ErroEntrada("Escolha um dos modelos do estudo.");
    res.json({ html: renderizarEstudo(validarEstudo(req.body), { modelo, corretor: corretorDe(req) }), ...TAMANHO_DO_ESTUDO[modelo] });
  });

  /* ---------- API de leitura para um assistente de fora (o Muse) ---------- */
  // Cada login tem a sua chave, que só aparece na resposta de quem a gerou: o banco guarda o hash. No Ver como, ninguém gera nem
  // desliga a de outra pessoa (ver SO_NA_PROPRIA_CONTA em login.js).
  const integracao = (req) => { const url = urlBase(); return { ...estadoDaIntegracao(banco, donoDoLogin(req)), endereco: url ? `${url}${CAMINHO_DA_INTEGRACAO}` : null }; };
  app.get("/api/integracao", exige("muse", "ver"), (req, res) => res.json(integracao(req)));
  app.post("/api/integracao/chave", exige("muse", "editar"), (req, res) => {
    if (!donoDoLogin(req)) throw new ErroEntrada("Entre com o seu login para gerar a chave.");
    const chave = gerarChave(banco, donoDoLogin(req));
    registrar(req, "Alterou", "Muse IA", "gerou uma chave de acesso");
    res.status(201).json({ ...integracao(req), chave });
  });
  app.delete("/api/integracao/chave", exige("muse", "editar"), (req, res) => {
    if (banco.apagarChaveDaIntegracao(donoDoLogin(req))) registrar(req, "Alterou", "Muse IA", "desligou o acesso");
    res.json(integracao(req));
  });

  /* ---------- atualização do sistema ---------- */
  if (sistema) {
    // saude: o endereço que um serviço de fora confere, para avisar no celular quando o site cair.
    app.get("/api/sistema/versao", soAdmin, async (_req, res) => { const url = urlBase(); res.json({ ...await sistema.versao(), saude: url ? `${url}/saude` : null }); });
    app.post("/api/sistema/atualizar", soAdmin, async (_req, res) => {
      try {
        res.json(await sistema.atualizar());
      } catch (e) {
        console.error(e);
        if (e instanceof ErroDoSistema) return res.status(500).json({ erro: e.message });
        res.status(500).json({ erro: "O GitHub não aceitou a atualização. Veja a janela do cotador no servidor." });
      }
    });
    app.post("/api/sistema/voltar", soAdmin, async (req, res) => {
      try {
        const r = await sistema.voltar();
        if (r.voltou) registrar(req, "Voltou", "Versão anterior do sistema");
        res.json(r);
      } catch (e) {
        console.error(e);
        res.status(500).json({ erro: e instanceof ErroDoSistema ? e.message : "Não deu para voltar a versão. Veja a janela do cotador no servidor." });
      }
    });
  }

  /* ---------- financeiro: corretoras, regras de comissão e a comissão de cada contrato ---------- */
  // Cada login vê e altera só as próprias corretoras e as regras delas, como nos contratos vendidos.
  const semDonoCorretora = ({ usuarioId, ...c }) => c;
  const corretoraDoLogin = (req, id) => {
    const c = banco.obterCorretora(id);
    return c && c.usuarioId === donoDoLogin(req) ? c : null;
  };
  const regraDoLogin = (req, id) => {
    const r = banco.obterRegra(id);
    return r && corretoraDoLogin(req, r.corretoraId) ? r : null;
  };
  app.get("/api/financeiro/corretoras", exige("financeiro", "ver"), (req, res) => {
    if (eAdmin(req) && !req.usuario?.verComo) banco.assumirCorretorasSemDono(donoDoLogin(req));
    res.json(banco.listarCorretoras({ usuarioId: donoDoLogin(req) }).map(semDonoCorretora));
  });

  const nomeDeCorretora = (req, idAtual = null) => {
    const nome = textoOpc(req.body?.nome, "nome da corretora", 120);
    if (!nome) throw new ErroEntrada("Informe o nome da corretora.");
    if (banco.corretoraComNome(nome, idAtual, donoDoLogin(req))) throw new ErroEntrada("Já existe uma corretora com esse nome.");
    return nome;
  };
  const NAO_ACHOU_CORRETORA = { erro: "Corretora não encontrada." };
  const NAO_ACHOU_REGRA = { erro: "Regra não encontrada." };
  app.post("/api/financeiro/corretoras", exige("financeiro", "editar"), (req, res) => {
    res.status(201).json(semDonoCorretora(banco.criarCorretora(nomeDeCorretora(req), donoDoLogin(req))));
  });
  app.put("/api/financeiro/corretoras/:id", exige("financeiro", "editar"), (req, res) => {
    if (!corretoraDoLogin(req, req.params.id)) return res.status(404).json(NAO_ACHOU_CORRETORA);
    res.json(semDonoCorretora(banco.renomearCorretora(req.params.id, nomeDeCorretora(req, req.params.id))));
  });
  app.delete("/api/financeiro/corretoras/:id", exige("financeiro", "editar"), (req, res) => {
    const c = corretoraDoLogin(req, req.params.id);
    if (!c || !banco.excluirCorretora(c.id)) return res.status(404).json(NAO_ACHOU_CORRETORA);
    registrar(req, "Excluiu", `Corretora ${c.nome}`, "com as regras de comissão dela");
    res.status(204).end();
  });

  // Uma regra (objeto) ou várias (lista: a mesma regra para vários planos).
  // O plano da regra precisa estar cadastrado no sistema, na categoria do segmento (PF ou CNPJ).
  // Na edição, a regra pode manter o plano que já tinha, mesmo que ele tenha saído da lista.
  const planosCadastrados = () => new Set(banco.listarPlanos().map((p) => `${p.categoria}|${p.nome}`));
  const exigirPlano = (regra, atual = null, planos = planosCadastrados()) => {
    if (atual && atual.nome === regra.nome && atual.segmento === regra.segmento) return regra;
    if (!planos.has(`${CATEGORIA_DO_SEGMENTO[regra.segmento]}|${regra.nome}`)) {
      throw new ErroEntrada(`Escolha um plano cadastrado no sistema para ${regra.segmento === "PF" ? "pessoa física" : "PME (CNPJ)"}.`);
    }
    return regra;
  };

  // O percentual vitalício é só do administrador: os outros não o cadastram nem mudam. Sem o campo, a regra fica como estava.
  const comVitalicio = (req, b, atual = 0) => {
    if (!b || typeof b !== "object") return b;
    if (b.vitalicio === undefined) return { ...b, vitalicio: atual };
    if (!eAdmin(req) && Number(b.vitalicio || 0) !== atual) throw Object.assign(new ErroEntrada("Só o administrador pode definir a comissão vitalícia."), { status: 403 });
    return b;
  };

  app.post("/api/financeiro/corretoras/:id/regras", exige("financeiro", "editar"), lerJson("512kb"), (req, res) => {
    if (!corretoraDoLogin(req, req.params.id)) return res.status(404).json(NAO_ACHOU_CORRETORA);
    const lista = Array.isArray(req.body) ? req.body : [req.body];
    if (!lista.length || lista.length > 500) throw new ErroEntrada("Envie de 1 a 500 regras.");
    const planos = planosCadastrados();
    const regras = lista.map((r, i) => {
      try {
        return exigirPlano(validarRegra(comVitalicio(req, r)), null, planos);
      } catch (e) {
        throw lista.length > 1 ? Object.assign(new ErroEntrada(`Regra ${i + 1}${r?.nome ? ` (${r.nome})` : ""}: ${e.message}`), { status: e.status }) : e;
      }
    });
    const criadas = banco.criarRegras(req.params.id, regras);
    res.status(201).json(Array.isArray(req.body) ? criadas : criadas[0]);
  });
  app.put("/api/financeiro/regras/:id", exige("financeiro", "editar"), (req, res) => {
    const atual = regraDoLogin(req, req.params.id);
    if (!atual) return res.status(404).json(NAO_ACHOU_REGRA);
    const r = banco.gravarRegra(req.params.id, exigirPlano(validarRegra(comVitalicio(req, req.body, atual.vitalicio)), atual));
    const mudou = camposMudados(atual, r, { nome: "plano", segmento: "segmento", angariacao: "angariação", parcelas: "parcelas", vitalicio: "vitalício", observacao: "observação" });
    if (mudou) registrar(req, "Alterou", `Regra de comissão de ${r.nome}`, mudou);
    res.json(r);
  });
  app.delete("/api/financeiro/regras/:id", exige("financeiro", "editar"), (req, res) => {
    const r = regraDoLogin(req, req.params.id);
    if (!r || !banco.excluirRegra(r.id)) return res.status(404).json(NAO_ACHOU_REGRA);
    registrar(req, "Excluiu", `Regra de comissão de ${r.nome}`);
    res.status(204).end();
  });

  // Regra e ajustes da comissão de um contrato do próprio login.
  app.patch("/api/contratos/:id/comissao", exige("financeiro", "editar"), (req, res) => {
    const antes = contratoDoLogin(req);
    if (!antes) return res.status(404).json(NAO_ACHOU_CONTRATO);
    const regraId = req.body?.regraId || null;
    const regra = regraId ? regraDoLogin(req, regraId) : null;
    if (regraId && !regra) throw new ErroEntrada("Regra de comissão não encontrada.");
    // Data do cancelamento do contrato, que encerra a comissão vitalícia: vazia volta a ativo; sem o campo, não muda.
    const fim = req.body?.comissaoFim === undefined ? undefined : req.body.comissaoFim || null;
    if (fim && (!dataValida(fim) || fim < antes.ativacao)) throw new ErroEntrada("A data do cancelamento precisa ser válida e não pode ser antes da ativação.");
    const ajustes = validarAjustes(req.body?.ajustes, (k) => regra?.vitalicio > 0 || Object.hasOwn(antes.ajustes, k));
    const c = banco.definirComissaoDoContrato(req.params.id, regraId, ajustes, fim);
    const mudou = camposMudados(antes, c, { regraId: "regra", ajustes: "percentuais, datas ou pagamentos", comissaoFim: "data do cancelamento" });
    if (mudou) registrar(req, "Alterou", `Comissão do contrato de ${semExpor(c.nome, c.fone)}`, mudou);
    res.json(semDono(c));
  });

  // Relatório da corretora, lido e conferido na tela: marca os pagamentos com o valor e a data do relatório.
  app.post("/api/financeiro/pagamentos", exige("financeiro", "editar"), lerJson("512kb"), (req, res) => {
    const lista = req.body;
    if (!Array.isArray(lista) || !lista.length || lista.length > 1000) throw new ErroEntrada("Envie de 1 a 1000 pagamentos.");
    const vistos = new Set(), r2 = (n) => Math.round(n * 100) / 100, valido = (n) => typeof n === "number" && Number.isFinite(n) && r2(n) > 0 && n <= 10_000_000;
    const pagamentos = lista.map((p) => {
      const c = typeof p?.contratoId === "string" ? banco.obterContrato(p.contratoId) : null;
      if (!c || c.usuarioId !== donoDoLogin(req)) throw new ErroEntrada("Contrato não encontrado.");
      if (!c.regraId) throw new ErroEntrada(`O contrato de ${c.nome} está sem regra de comissão.`);
      if (!/^(ang|p(0|[1-9]\d{0,2}))$/.test(p.chave)) throw new ErroEntrada("Parcela inválida.");
      if (!valido(p.valor) || !valido(p.base)) throw new ErroEntrada(`Valor inválido no pagamento de ${c.nome}.`);
      if (!dataValida(p.data)) throw new ErroEntrada(`Data inválida no pagamento de ${c.nome}.`);
      const k = `${c.id}|${p.chave}`;
      if (vistos.has(k)) throw new ErroEntrada(`Parcela repetida no contrato de ${c.nome}.`);
      vistos.add(k);
      return { contratoId: c.id, chave: p.chave, valor: r2(p.valor), base: r2(p.base), data: p.data };
    });
    const marcados = banco.marcarPagamentos(pagamentos);
    if (marcados) registrar(req, "Alterou", "Comissões pagas pelo relatório da corretora", `${marcados} ${marcados === 1 ? "pagamento" : "pagamentos"}`);
    res.json({ marcados });
  });

  /* ---------- aceites ---------- */
  const donoDaProposta = (p) => p.dados.corretor?.usuarioId ?? "";
  app.get("/api/aceites", exige("aceites", "ver"), (req, res) => {
    const aceites = banco.listarAceites().filter((a) => podeVer(req, donoDaProposta(a)));
    // Documentos que o cliente enviou pelo link (sem o conteúdo) e o endereço em que ele envia.
    const arquivos = banco.arquivosDasPropostas(aceites.map((a) => a.token)), link = linkPublico();
    // Aceites do mesmo cliente com o mesmo corretor: cada um avisa dos outros.
    const doCliente = new Map(), chave = (a) => { const f = a.fone || a.docsFone; return f ? `${donoDaProposta(a)}|${chaveDoFone(f)}` : `token ${a.token}`; };
    for (const a of aceites) doCliente.set(chave(a), [...(doCliente.get(chave(a)) ?? []), a]);
    res.json(aceites.map((a) => {
      // A lista de documentos sai assinada pelo corretor da proposta, mesmo quando o administrador envia.
      const dono = donoDaProposta(a) ? banco.obterUsuario(donoDaProposta(a)) : null;
      return {
        token: a.token, fone: a.fone || a.docsFone, cliente: a.dados.cliente, plano: a.dados.plano.nome, categoria: a.dados.plano.categoria,
        acomodacao: a.acomodacao, valor: a.valor, aceitoEm: a.aceitoEm, docsEnviadosEm: a.docsEnviadosEm,
        documentos: banco.documentosDaProposta(a.dados),
        arquivos: arquivos.get(a.token) ?? [], docsConcluidoEm: a.docsConcluidoEm, propostaEnviadaEm: a.propostaEnviadaEm,
        emContratos: !!(a.contratoId && banco.obterContrato(a.contratoId)),
        outrosAceites: doCliente.get(chave(a)).filter((o) => o !== a).map((o) => ({ plano: o.dados.plano.nome, acomodacao: o.acomodacao, aceitoEm: o.aceitoEm })),
        prova: a.prova,
        // Contato que o cliente informou ao concluir o envio dos documentos.
        contatoCliente: a.docsEmail ? { nome: a.docsNome, fone: a.docsFone || a.fone, email: a.docsEmail } : null,
        linkDocumentos: link.estado === "ativo" ? `${link.url}/p/${a.token}/documentos` : null,
        corretor: dono ? { nome: dono.nome, fone: dono.fone, empresa: dono.empresa } : donoDaProposta(a) ? a.dados.corretor : null,
      };
    }));
  });

  app.post("/api/aceites/:token/documentos", exige("aceites", "editar"), (req, res) => {
    const proposta = banco.obterProposta(req.params.token);
    if (!proposta || !podeVer(req, donoDaProposta(proposta))) return res.status(404).json({ erro: "Aceite não encontrado." });
    const a = banco.marcarDocumentosEnviados(req.params.token);
    if (!a) return res.status(404).json({ erro: "Aceite não encontrado." });
    res.json({ docsEnviadosEm: a.docsEnviadosEm });
  });

  // O corretor abriu no WhatsApp o aviso de que a proposta para assinar foi enviada ao e-mail do cliente.
  // Aviso no WhatsApp de que a proposta para assinar foi enviada ao e-mail: só depois dos documentos concluídos.
  app.post("/api/aceites/:token/proposta-enviada", exige("aceites", "editar"), (req, res) => {
    const proposta = banco.obterProposta(req.params.token);
    if (!proposta?.aceitoEm || !podeVer(req, donoDaProposta(proposta))) return res.status(404).json({ erro: "Aceite não encontrado." });
    if (!proposta.docsConcluidoEm) return res.status(400).json({ erro: "O cliente ainda não concluiu o envio dos documentos." });
    res.json({ propostaEnviadaEm: banco.marcarPropostaEnviada(proposta.token).propostaEnviadaEm });
  });

  // Leva o aceite para Contratos Vendidos, com a data de ativação informada e os documentos que o cliente enviou.
  // Só depois do aviso da proposta enviada; um aceite gera um contrato só.
  app.post("/api/aceites/:token/contrato", exige("aceites", "editar"), exige("contratos", "editar"), (req, res) => {
    const proposta = banco.obterProposta(req.params.token);
    if (!proposta?.aceitoEm || !podeVer(req, donoDaProposta(proposta))) return res.status(404).json({ erro: "Aceite não encontrado." });
    if (!proposta.propostaEnviadaEm) return res.status(400).json({ erro: "Avise o cliente de que a proposta foi enviada antes de cadastrar o contrato." });
    if (proposta.contratoId && banco.obterContrato(proposta.contratoId)) return res.status(409).json({ erro: "Este aceite já está em Contratos Vendidos." });
    const dados = validarContrato({
      nome: proposta.docsNome || proposta.dados.cliente, fone: proposta.docsFone || proposta.fone, email: proposta.docsEmail,
      plano: proposta.dados.plano.nome, valor: proposta.valor, ativacao: req.body?.ativacao,
    }, { foneConhecido: normFone(proposta.docsFone || proposta.fone) });
    // O contrato fica com o corretor da proposta, mesmo quando o administrador cadastra por ele.
    const novo = { ...dados, usuarioId: donoDaProposta(proposta) || donoDoLogin(req) }, repetido = contratoRepetido(req, novo);
    if (repetido) return res.status(409).json(repetido);
    const contrato = banco.contratoDoAceite(proposta.token, novo);
    registrar(req, "Cadastrou", `Contrato de ${semExpor(contrato.nome, contrato.fone)}`, contrato.plano);
    res.status(201).json({ contratoId: contrato.id });
  });

  // Documento enviado pelo cliente: só abre com login, para quem pode ver o aceite.
  app.get("/api/aceites/:token/arquivos/:arquivo", exige("aceites", "ver"), (req, res) => {
    const proposta = banco.obterProposta(req.params.token);
    const a = proposta?.aceitoEm && podeVer(req, donoDaProposta(proposta)) && banco.lerArquivoDaProposta(req.params.token, req.params.arquivo);
    if (!a) return res.status(404).json({ erro: "Documento não encontrado." });
    res.setHeader("Content-Type", a.tipo);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Disposition", `${req.query.baixar ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(a.nome)}`);
    res.send(a.dados);
  });

  app.delete("/api/aceites/:token/arquivos/:arquivo", exige("aceites", "editar"), (req, res) => {
    const proposta = banco.obterProposta(req.params.token);
    if (!proposta?.aceitoEm || !podeVer(req, donoDaProposta(proposta)) || !banco.excluirArquivoDaProposta(req.params.token, req.params.arquivo)) return res.status(404).json({ erro: "Documento não encontrado." });
    registrar(req, "Excluiu", `Documento do aceite de ${semExpor(proposta.dados.cliente, proposta.fone || proposta.docsFone)}`);
    res.status(204).end();
  });

  // Excluir apaga a proposta aceita: o link dela deixa de abrir, os documentos enviados saem junto, e a cotação continua no histórico.
  app.delete("/api/aceites/:token", exige("aceites", "editar"), (req, res) => {
    const proposta = banco.obterProposta(req.params.token);
    if (!proposta || !proposta.aceitoEm || !podeVer(req, donoDaProposta(proposta))) return res.status(404).json({ erro: "Aceite não encontrado." });
    banco.excluirAceite(req.params.token, autorDe(req));
    registrar(req, "Excluiu", `Aceite de ${semExpor(proposta.dados.cliente, proposta.fone || proposta.docsFone)}`, "foi para a Lixeira");
    res.status(204).end();
  });

  /* ---------- lixeira ---------- */
  // Cada login vê e restaura só o que é dele, e só das telas que ele usa. O administrador também fica com o que é de antes
  // dos logins (sem dono). O que saiu de Leads Site é da fila: a equipe que vê a tela, ou só o administrador.
  const TELA_DA_LIXEIRA = { cotacao: "historico", aceite: "aceites", contrato: "contratos", lead: "posts", pedido: "site" };
  const NOME_NA_LIXEIRA = { cotacao: "Cotação", aceite: "Aceite", contrato: "Contrato", lead: "Lead", pedido: "Lead do site" };
  const lixeiraDoLogin = (req) => banco.listarLixeira(req.usuario ? [req.usuario.id, FILA_DA_EQUIPE, ...(eAdmin(req) ? ["", FILA_DO_ADMIN] : [])] : null).filter((l) => pode(req, TELA_DA_LIXEIRA[l.tipo], "ver"));
  const daLixeira = (req) => {
    const l = lixeiraDoLogin(req).find((x) => x.id === req.params.id);
    if (!l) throw new ErroNaoEncontrado("Este item não está mais na Lixeira.");
    if (!pode(req, TELA_DA_LIXEIRA[l.tipo], "editar")) throw new ErroEntrada("O seu usuário só vê esta tela, então não restaura nem apaga o que é dela.");
    return l;
  };
  app.get("/api/lixeira", (req, res) => res.json(lixeiraDoLogin(req).map(({ usuarioId, ...l }) => ({ ...l, podeMexer: pode(req, TELA_DA_LIXEIRA[l.tipo], "editar") }))));
  app.post("/api/lixeira/:id/restaurar", (req, res) => {
    const l = daLixeira(req);
    const { juntou = false } = banco.restaurarDaLixeira(l.id) ?? {};
    registrar(req, "Restaurou", `${NOME_NA_LIXEIRA[l.tipo]} de ${semExpor(l.titulo)}`);
    res.json({ tipo: l.tipo, juntou });
  });
  app.delete("/api/lixeira/:id", (req, res) => {
    const l = daLixeira(req);
    banco.apagarDaLixeira(l.id);
    registrar(req, "Apagou de vez", `${NOME_NA_LIXEIRA[l.tipo]} de ${semExpor(l.titulo)}`);
    res.status(204).end();
  });

  /* ---------- registro de alterações e avisos ---------- */
  app.get("/api/registro", soAdmin, (_req, res) => res.json(banco.listarRegistro()));
  // Os avisos são pessoais: valem os de quem entrou, e não os da conta que ele está vendo.
  const meuId = (req) => (req.contaReal ?? req.usuario)?.id ?? "";
  // Junto vem quantos leads pedem atenção em cada tela, para o número no menu, só para quem vê a tela.
  app.get("/api/avisos", (req, res) => res.json({ ...banco.listarAvisos(meuId(req)), siteNovos: pode(req, "site", "ver") ? banco.contarPedidosDoSiteNovos({ admin: eAdmin(req) }) : null,
    postsNovos: pode(req, "posts", "ver") ? banco.contarLeadsNovos(quemPosta(req)) : null }));
  app.post("/api/avisos/lidos", (req, res) => {
    if (!Number.isInteger(req.body?.ate)) throw new ErroEntrada("Aviso inválido.");
    banco.marcarAvisosLidos(meuId(req), req.body.ate);
    res.status(204).end();
  });
  app.post("/api/avisos/limpar", (req, res) => {
    if (!Number.isInteger(req.body?.ate)) throw new ErroEntrada("Aviso inválido.");
    banco.limparAvisos(meuId(req), req.body.ate);
    res.status(204).end();
  });

  /* ---------- documentos por plano ---------- */
  const documentoDaRota = (req) => {
    const id = Number(req.params.id);
    const documento = Number.isInteger(id) ? banco.obterDocumento(id) : null;
    if (!documento) throw new ErroNaoEncontrado("Documento não encontrado.");
    return documento;
  };
  // Cada documento é de um cartão de plano (como na Nova cotação), que vem no corpo ou na URL.
  const cartaoDoPedido = (dados) => {
    const tipo = dados?.tipo;
    if (tipo !== "PF" && tipo !== "CNPJ") throw new ErroEntrada("O tipo do plano precisa ser PF ou CNPJ.");
    const cartao = textoOpc(dados?.cartao, "plano", 300);
    if (!cartao || !banco.planosDoCartao(tipo, cartao).length) throw new ErroEntrada("Escolha o plano dos documentos.");
    // Opção do cartão (ex.: AMIL OURO 30% MEI); sem ela, vale para o cartão inteiro.
    const plano = textoOpc(dados?.plano, "opção do plano", 200) || "";
    if (plano && !banco.planosDoCartao(tipo, cartao).includes(plano)) throw new ErroEntrada("A opção escolhida não é deste plano.");
    const escopo = banco.escopoDoCartao(tipo, cartao, plano);
    return { tipo, cartao, plano, escopo, nomeEscopo: plano ? banco.obterPlano(plano).nome : cartao };
  };
  const nomeDeDocumento = (b, c, idAtual) => {
    const nome = textoOpc(b?.nome, "documento", 300);
    if (!nome) throw new ErroEntrada("Escreva o nome do documento.");
    const existente = banco.documentoComNome(nome, c.tipo);
    const doc = existente != null && existente !== idAtual ? banco.documentosDoCartao(c.tipo, c.cartao).find((d) => d.id === existente) : null;
    if (doc && c.escopo.every((p) => doc.planos.includes(p))) throw new ErroEntrada(`${c.nomeEscopo} já pede um documento com esse nome.`);
    return nome;
  };
  const documentoDoCartao = (req, c) => {
    const d = documentoDaRota(req);
    const doc = banco.documentosDoCartao(c.tipo, c.cartao).find((x) => x.id === d.id);
    if (!doc || !c.escopo.some((p) => doc.planos.includes(p))) throw new ErroNaoEncontrado("Documento não encontrado.");
    return d;
  };

  app.get("/api/documentos", exige("documentos", "ver"), (_req, res) => res.json(banco.cartoesDeDocumentos()));

  app.post("/api/documentos", exige("documentos", "editar"), (req, res) => {
    const c = cartaoDoPedido(req.body);
    res.status(201).json(banco.adicionarDocumentoAoCartao(c.tipo, c.cartao, nomeDeDocumento(req.body, c), c.plano));
  });

  app.put("/api/documentos/:id", exige("documentos", "editar"), (req, res) => {
    const c = cartaoDoPedido(req.body);
    const d = documentoDoCartao(req, c);
    const novo = banco.renomearDocumentoNoCartao(d.id, c.tipo, c.cartao, nomeDeDocumento(req.body, c, d.id), c.plano);
    registrar(req, "Alterou", `Documento pedido: ${d.nome}`, c.nomeEscopo);
    res.json(novo);
  });

  app.delete("/api/documentos/:id", exige("documentos", "editar"), (req, res) => {
    const c = cartaoDoPedido(req.query);
    const doc = documentoDoCartao(req, c);
    banco.tirarDocumentoDoCartao(doc.id, c.tipo, c.cartao, c.plano);
    registrar(req, "Excluiu", `Documento pedido: ${doc.nome}`, c.nomeEscopo);
    res.status(204).end();
  });

  /* ---------- mensagens prontas ---------- */
  // Cada login tem as suas mensagens; as do administrador são a padrão de quem não escreveu a sua (dono vazio).
  // Quem usa Contratos vendidos também lê, para o WhatsApp.
  const donoDaMensagem = (req) => (eAdmin(req) ? "" : req.usuario.id);
  app.get("/api/mensagens-prontas", (req, res) => {
    if (!pode(req, "mensagens", "ver") && !pode(req, "contratos", "ver")) return res.status(403).json({ erro: "O seu usuário não tem permissão para fazer isso." });
    res.json(banco.mensagensProntas(donoDaMensagem(req)));
  });

  // A mensagem é do grupo (operadora e tipo, ex.: "CNPJ|AMIL"), que precisa ter algum plano cadastrado.
  app.put("/api/mensagens-prontas/:grupo", exige("mensagens", "editar"), (req, res) => {
    if (!banco.mensagensProntas().some((g) => g.id === req.params.grupo)) throw new ErroNaoEncontrado("Grupo de planos não encontrado.");
    const salva = banco.salvarMensagemPronta(donoDaMensagem(req), req.params.grupo, textoOpc(req.body?.texto, "mensagem", 2000));
    registrar(req, "Alterou", `Mensagem pronta ${req.params.grupo.split("|").reverse().join(" ")}`);
    res.json(salva);
  });

  // Imagem da mensagem para mandar ao cliente: o texto (salvo ou ainda em edição) preenchido sem o nome do cliente,
  // para servir a qualquer um, nas cores do primeiro plano do grupo. Nada fica salvo. Também aparece no WhatsApp de
  // Contratos vendidos, então quem vê só essa tela também pode gerar.
  app.post("/api/mensagens-prontas/:grupo/imagem", (req, res) => {
    if (!pode(req, "mensagens", "ver") && !pode(req, "contratos", "ver")) return res.status(403).json({ erro: "O seu usuário não tem permissão para fazer isso." });
    const grupo = banco.mensagensProntas().find((g) => g.id === req.params.grupo);
    const resumo = banco.planosResumidos().find((p) => grupoDaMensagem(p).id === req.params.grupo);
    const plano = resumo && banco.obterPlano(resumo.id);
    if (!grupo || !plano) throw new ErroNaoEncontrado("Grupo de planos não encontrado.");
    const texto = textoOpc(req.body?.texto, "mensagem", 2000).trim();
    if (!texto) throw new ErroEntrada("Escreva a mensagem antes de gerar a imagem.");
    // Nos grupos de CNPJ a mensagem vale para todos os planos da operadora: a imagem leva o nome dela.
    const titulo = grupo.tipo === "CNPJ" ? grupo.nome : grupo.planos[0];
    const corretor = corretorDe(req);
    res.json({ html: renderizarMensagem({ plano, titulo, texto: preencherMensagemPronta(texto, { cliente: "", plano: titulo, corretor }), corretor }) });
  });

  /* ---------- configuração e backup ---------- */
  // Nome, telefone e corretora são de cada login e vão nas propostas que ele gera.
  app.get("/api/config", (req, res) => res.json(corretorDe(req)));

  app.put("/api/config", (req, res) => {
    const b = req.body ?? {};
    const dados = {
      nome: b.nome === undefined ? undefined : textoOpc(b.nome, "nome", 200),
      fone: b.fone === undefined ? undefined : textoOpc(b.fone, "telefone", 50),
      empresa: b.empresa === undefined ? undefined : textoOpc(b.empresa, "corretora", 200),
    };
    if (!req.usuario) return res.json(banco.gravarConfig(dados));
    if (b.email !== undefined) dados.email = emailLivre(b.email, req.usuario.id, true);
    const { nome, fone, empresa } = banco.atualizarDadosDoUsuario(req.usuario.id, dados);
    res.json({ nome, fone, empresa });
  });

  /* ---------- usuários ---------- */
  app.get("/api/eu", (req, res) => {
    if (!req.usuario) return res.json({ id: null, login: "", perfil: "admin", ...banco.lerConfig() });
    res.json(req.usuario);
  });

  // A foto fica junto das outras imagens enviadas; o nome vem sempre do servidor.
  const apagarFoto = (foto) => {
    if (foto) rmSync(join(pastaUploads, basename(foto)), { force: true });
  };
  app.post("/api/eu/foto", express.raw({ type: ["image/png", "image/jpeg", "image/webp"], limit: MAX_FOTO }), (req, res) => {
    if (!req.usuario) throw new ErroEntrada("Entre com o seu login para escolher uma foto.");
    const dados = req.body;
    const ext = Buffer.isBuffer(dados) ? tipoImagem(dados) : null;
    if (!ext) throw new ErroEntrada("Envie uma imagem PNG, JPG ou WebP.");
    conferirEspaco(dados.length);
    const nome = `foto-${randomUUID()}.${ext}`;
    writeFileSync(join(pastaUploads, nome), dados);
    apagarFoto(req.usuario.foto);
    const { foto } = banco.atualizarDadosDoUsuario(req.usuario.id, { foto: `uploads/${nome}` });
    res.status(201).json({ foto });
  });
  app.delete("/api/eu/foto", (req, res) => {
    if (!req.usuario) throw new ErroEntrada("Entre com o seu login para remover a foto.");
    apagarFoto(req.usuario.foto);
    banco.atualizarDadosDoUsuario(req.usuario.id, { foto: "" });
    res.status(204).end();
  });

  // Quem achar a tela aberta não fica testando a senha atual: 5 erros esperam 1 minuto, como no login.
  const errosDeSenha = contadorDeFalhas();
  app.put("/api/eu/senha", async (req, res) => {
    if (!req.usuario) throw new ErroEntrada("Entre com o seu login para alterar a senha.");
    const { id, login: nomeDoLogin } = req.usuario, livre = () => !errosDeSenha.travadoAte(id, "");
    const certa = livre() ? await conferirSenhaSemTravar(typeof req.body?.atual === "string" ? req.body.atual : "", banco.lerHashDaSenha(id), livre) : null;
    if (certa === null || !livre()) return res.status(429).json({ erro: "Muitas tentativas com a senha atual errada. Aguarde um minuto e tente de novo." });
    if (!certa) {
      errosDeSenha.falhou(id, "");
      throw new ErroEntrada("A senha atual está incorreta.");
    }
    errosDeSenha.acertou(id, "");
    const hash = await gerarHashSemTravar(validarSenha(req.body?.nova, nomeDoLogin));
    banco.alterarSenhaDoUsuario(req.usuario.id, hash);
    login.manterSessao(req.tokenDaSessao, hash);
    res.json({ ok: true });
  });

  const emailLivre = (v, idAtual = null, podeVazio = false) => {
    const email = validarEmail(v, podeVazio);
    const dono = banco.obterUsuarioPorEmail(email);
    if (dono && dono.id !== idAtual) throw new ErroEntrada("Já existe um usuário com este e-mail.");
    return email;
  };

  // Quem usou "Ver como outro usuário", quando e o que fez: do mais novo ao mais antigo.
  app.get("/api/ver-como/registro", soAdmin, (_req, res) => res.json(banco.listarVisoes()));

  // Online: usou o sistema nos últimos 90 segundos (com a tela aberta e à vista, o navegador conversa com o servidor
  // a cada 5). A conta é feita aqui, com o relógio do servidor, para não depender do relógio de quem olha.
  app.get("/api/usuarios", soAdmin, (_req, res) => {
    const agora = Date.now(), leads = banco.leadsPorVendedor();
    res.json(banco.listarUsuarios().map((u) => {
      const em = login?.ultimaAtividade?.(u.id) ?? null;
      // leads: só as quantidades, para o aviso de antes de desativar ou excluir.
      return { ...u, leads: leads.get(u.id) ?? { novos: 0, atendidos: 0, abertos: 0 }, vistoEm: em ? new Date(em).toISOString() : u.vistoEm, online: em != null && agora - em < ONLINE_POR };
    }));
  });

  // Lista do ícone no alto do menu: quem usou o sistema nos últimos 30 minutos, do mais recente para o mais antigo.
  // Quem saiu pelo botão Sair não aparece, e só vai o que a lista mostra (nada de e-mail, telefone ou foto).
  app.get("/api/usuarios-online", soAdmin, (_req, res) => {
    const agora = Date.now();
    res.json(banco.listarUsuarios().map((u) => ({ u, em: login?.ultimaAtividade?.(u.id) ?? 0 }))
      .filter(({ u, em }) => u.ativo && agora - em < RECENTE_POR)
      .map(({ u, em }) => ({ id: u.id, nome: u.nome, login: u.login, perfil: u.perfil, online: agora - em < ONLINE_POR, minutos: Math.max(1, Math.round((agora - em) / 60_000)) }))
      .sort((a, b) => b.online - a.online || (a.online ? 0 : a.minutos - b.minutos) || (a.nome || a.login).localeCompare(b.nome || b.login, "pt-BR")));
  });

  app.post("/api/usuarios", soAdmin, async (req, res) => {
    const b = req.body ?? {};
    const nome = validarNomeCompleto(b.nome);
    const novoLogin = validarLogin(b.login);
    const loginLivre = () => { if (banco.obterUsuarioPorLogin(novoLogin)) throw new ErroEntrada("Já existe um usuário com este login."); };
    loginLivre();
    emailLivre(b.email);
    const perfil = b.perfil === undefined ? "usuario" : validarPerfil(b.perfil);
    const permissoes = b.permissoes === undefined ? undefined : validarPermissoes(b.permissoes);
    const senhaHash = await gerarHashSemTravar(validarSenha(b.senha, novoLogin));
    // Outro pedido pode ter usado o mesmo login ou e-mail enquanto a senha era calculada.
    loginLivre();
    const email = emailLivre(b.email);
    const criado = banco.criarUsuario({ login: novoLogin, nome, email, senhaHash, perfil, permissoes });
    registrar(req, "Cadastrou", `Usuário ${nome}`, perfil === "admin" ? "administrador" : "");
    res.status(201).json(criado);
  });

  app.put("/api/usuarios/:id", soAdmin, async (req, res) => {
    const b = req.body ?? {};
    // O cálculo da senha vem antes das conferências, que assim olham o banco já atualizado.
    const hash = b.senha === undefined ? undefined : await gerarHashSemTravar(validarSenha(b.senha, typeof b.login === "string" ? b.login : banco.obterUsuario(req.params.id)?.login));
    const alvo = banco.obterUsuario(req.params.id);
    if (!alvo) throw new ErroNaoEncontrado("Usuário não encontrado.");
    const perfil = b.perfil === undefined ? undefined : validarPerfil(b.perfil);
    const ativo = b.ativo === undefined ? undefined : !!b.ativo;
    if (ativo === true && !alvo.ativo && banco.bloqueadoPorMensalidade(alvo.id)) {
      throw new ErroEntrada("Este login foi bloqueado por mensalidade atrasada. Em Configurações > Mensalidades, marque o pagamento ou pause a cobrança dele.");
    }
    const perdeAdmin = alvo.perfil === "admin" && alvo.ativo && ((perfil && perfil !== "admin") || ativo === false);
    if (perdeAdmin && req.usuario?.id === alvo.id) throw new ErroEntrada("Você não pode tirar o seu próprio acesso de administrador.");
    if (perdeAdmin && banco.contarAdminsAtivos() <= 1) throw new ErroEntrada("O sistema precisa de pelo menos um administrador ativo.");
    // Valida tudo antes de gravar, para um erro não deixar a alteração pela metade.
    const email = b.email === undefined ? undefined : emailLivre(b.email, alvo.id);
    const nome = b.nome === undefined ? undefined : validarNomeCompleto(b.nome);
    const permissoes = b.permissoes === undefined ? undefined : validarPermissoes(b.permissoes);
    if (hash !== undefined) {
      banco.alterarSenhaDoUsuario(alvo.id, hash);
      if (req.usuario?.id === alvo.id) login.manterSessao(req.tokenDaSessao, hash);
    }
    if (email !== undefined || nome !== undefined) banco.atualizarDadosDoUsuario(alvo.id, { email, nome });
    const depois = banco.alterarAcessoDoUsuario(alvo.id, { perfil, ativo, permissoes });
    const mudou = [hash !== undefined ? "senha" : "", camposMudados(alvo, depois, { nome: "nome", email: "e-mail", perfil: "perfil", permissoes: "permissões" }), alvo.ativo !== depois.ativo ? (depois.ativo ? "ativado" : "desativado") : ""].filter(Boolean).join(", ");
    if (mudou) registrar(req, "Alterou", `Usuário ${depois.nome || depois.login}`, mudou);
    res.json(depois);
  });

  // Leads do Instagram de quem não atende mais: o administrador passa os que estão em aberto para outro vendedor, sem ver os
  // dados deles. Quem recebe é avisado no sino, e o aviso de espera começa a contar agora.
  const atendeLeads = (u) => u.ativo && atende(u.permissoes.posts, "editar");
  app.post("/api/usuarios/:id/repassar-leads", soAdmin, (req, res) => {
    const de = banco.obterUsuario(req.params.id), para = banco.obterUsuario(typeof req.body?.para === "string" ? req.body.para : "");
    if (!de) throw new ErroNaoEncontrado("Usuário não encontrado.");
    if (atendeLeads(de)) throw new ErroEntrada("Este vendedor ainda atende os próprios leads. Desative o login ou tire o acesso a Leads Instagram antes.");
    if (!para || para.id === de.id || !atendeLeads(para)) throw new ErroEntrada("Escolha um vendedor ativo que possa editar Leads Instagram.");
    const quantos = banco.repassarLeads(de.id, para.id);
    if (!quantos) throw new ErroEntrada("Este vendedor não tem leads em aberto.");
    const texto = `${quantos} ${quantos === 1 ? "lead" : "leads"}`;
    banco.criarAviso({ usuarioId: para.id, tipo: "post", alvo: "repassados", texto: `O administrador passou ${texto} do Instagram para você. Veja em Leads Instagram.` });
    registrar(req, "Repassou", `Leads do Instagram de ${de.nome || de.login}`, `${texto} para ${para.nome || para.login}`);
    res.json({ quantos });
  });

  /* ---------- mensalidades do sistema (só o administrador) ---------- */
  // Cada corretor (todo login com perfil usuário) paga a mensalidade; o administrador não entra na cobrança.
  const corretorDaMensalidade = (id) => {
    const u = banco.obterUsuario(id);
    if (!u) throw new ErroNaoEncontrado("Usuário não encontrado.");
    if (u.perfil !== "usuario") throw new ErroEntrada("O administrador não paga mensalidade.");
    return u;
  };
  // Por que o usuário não pode ser excluído ("tem 3 cotações e 1 contrato"); vazio quando não tem nada guardado.
  const motivoParaNaoExcluir = (id) => {
    const d = banco.dadosDoUsuario(id);
    const partes = [[d.cotacoes, "cotação", "cotações"], [d.contratos, "contrato", "contratos"], [d.comissoes, "corretora de comissão", "corretoras de comissão"],
      [d.resgates, "resgate", "resgates"], [d.baseClientes, "cliente na base", "clientes na base"], [d.mensalidades, "mensalidade", "mensalidades"], [d.leads, "lead do Instagram atendido", "leads do Instagram atendidos"]].filter(([n]) => n > 0).map(([n, um, varios]) => `${n} ${n === 1 ? um : varios}`);
    return partes.length ? `tem ${partes.length > 1 ? `${partes.slice(0, -1).join(", ")} e ${partes.at(-1)}` : partes[0]}` : "";
  };
  const fichaDoCorretor = (u, dia) => {
    const assinatura = banco.obterAssinatura(u.id), mensalidades = banco.listarMensalidades(u.id);
    // Desativado e sem nada guardado: a tela mostra o botão de excluir.
    const excluivel = !u.ativo && !motivoParaNaoExcluir(u.id);
    return { id: u.id, login: u.login, nome: u.nome, email: u.email, fone: u.fone, foto: u.foto, ativo: u.ativo, excluivel, assinatura, mensalidades, alteracoes: banco.listarAlteracoes(u.id), ...resumoDoCorretor(assinatura, mensalidades, dia) };
  };

  app.get("/api/mensalidades", soAdmin, (_req, res) => {
    const dia = hoje();
    banco.processarMensalidades(dia);
    const corretores = banco.listarUsuarios().filter((u) => u.perfil === "usuario").map((u) => fichaDoCorretor(u, dia));
    res.json({ hoje: dia, config: banco.lerConfigMensalidade(), regua: reguaParaTela(), corretores });
  });

  // Régua de cobrança: o que a tela mostra, com os canais que o servidor tem e de quem é o WhatsApp que envia.
  const reguaParaTela = () => {
    const { whatsappDe, ...regua } = banco.lerRegua();
    const dono = whatsappDe ? banco.obterUsuario(whatsappDe) : null;
    return { ...regua, whatsappConfigurado: !!resgate.evolution, emailConfigurado: !!enviarEmail, remetente: dono ? dono.nome || dono.login : "" };
  };

  app.put("/api/mensalidades/regua", soAdmin, async (req, res) => {
    const b = req.body ?? {};
    const inteiro = (v, max, nome) => {
      if (!Number.isInteger(v) || v < 0 || v > max) throw new ErroEntrada(`Os dias ${nome} precisam ser de 0 (desliga) a ${max}.`);
      return v;
    };
    const antes = inteiro(b.antes, REGUA_ANTES_MAX, "do lembrete antes do vencimento");
    const depois = inteiro(b.depois, REGUA_DEPOIS_MAX, "do aviso de atraso");
    const whatsapp = b.whatsapp === true, email = b.email === true;
    const comoPagar = textoOpc(b.comoPagar, "como pagar", 500);
    const atual = banco.lerRegua();
    let whatsappDe = atual.whatsappDe;
    if (whatsapp) {
      if (!resgate.evolution) throw new ErroEntrada("O envio automático pelo WhatsApp ainda não foi configurado no servidor (Evolution API).");
      // Sai pelo WhatsApp de quem liga a régua; ele precisa estar conectado na tela Resgate.
      whatsappDe = req.usuario?.id ?? "";
      const { estado } = await resgate.evolution.estado(instanciaDoLogin(banco, whatsappDe));
      if (estado !== "open") throw new ErroEntrada("Conecte o seu WhatsApp na tela Resgate antes de ligar os lembretes pelo WhatsApp.");
    }
    if (email && !enviarEmail) throw new ErroEntrada("O envio de e-mail ainda não foi configurado no servidor (SMTP no arquivo .env).");
    banco.gravarRegua({ antes, noDia: b.noDia === true, depois, whatsapp, email, comoPagar, whatsappDe });
    res.json(reguaParaTela());
  });

  app.put("/api/mensalidades/config", soAdmin, (req, res) => {
    const d = req.body?.diasBloqueio;
    if (!Number.isInteger(d) || d < 0 || d > DIAS_BLOQUEIO_MAX) throw new ErroEntrada(`Os dias de atraso para bloquear precisam ser de 0 (não bloqueia) a ${DIAS_BLOQUEIO_MAX}.`);
    const config = banco.gravarConfigMensalidade({ diasBloqueio: d });
    banco.aplicarBloqueios(hoje());
    res.json(config);
  });

  app.put("/api/mensalidades/corretores/:id/assinatura", soAdmin, (req, res) => {
    const u = corretorDaMensalidade(req.params.id);
    const dia = hoje();
    const antes = banco.obterAssinatura(u.id), nova = validarAssinatura(req.body, dia, antes);
    banco.gravarAssinatura(u.id, nova, dia);
    banco.registrarAlteracao(u.id, autorDe(req), descreverAlteracaoDaCobranca(antes, nova));
    banco.aplicarBloqueios(dia);
    res.json(fichaDoCorretor(banco.obterUsuario(u.id), dia));
  });

  // Marca um mês como pago (com a data e a forma), volta para não pago, ou dispensa o mês (ex.: cortesia).
  app.patch("/api/mensalidades/:id", soAdmin, (req, res) => {
    const m = banco.obterMensalidade(req.params.id);
    if (!m) throw new ErroNaoEncontrado("Mensalidade não encontrada.");
    const b = req.body ?? {};
    const dia = hoje();
    if (typeof b.dispensada === "boolean") {
      if (m.pagoEm) throw new ErroEntrada("Esta mensalidade já foi paga. Desmarque o pagamento antes de dispensar.");
      if (b.dispensada !== m.dispensada) {
        banco.dispensarMensalidade(m.id, b.dispensada);
        banco.registrarAlteracao(m.usuarioId, autorDe(req), descreverAlteracaoDoMes(m, { dispensada: b.dispensada }));
      }
    } else {
      if (typeof b.pago !== "boolean") throw new ErroEntrada("Informe se a mensalidade foi paga.");
      const pagoEm = b.pago ? (b.pagoEm ?? dia) : null;
      if (pagoEm && (!validarDia(pagoEm) || pagoEm > dia)) throw new ErroEntrada("Informe a data do pagamento, sem passar de hoje.");
      const forma = b.pago ? textoOpc(b.forma, "forma de pagamento", 40) : "";
      if (forma && !FORMAS.includes(forma)) throw new ErroEntrada("Forma de pagamento inválida.");
      const observacao = b.observacao === undefined ? undefined : textoOpc(b.observacao, "observação", 500);
      banco.registrarPagamento(m.id, { pagoEm, forma, observacao });
      if (pagoEm !== m.pagoEm) banco.registrarAlteracao(m.usuarioId, autorDe(req), descreverAlteracaoDoMes(m, { pagoEm, forma }));
    }
    banco.aplicarBloqueios(dia);
    res.json(fichaDoCorretor(banco.obterUsuario(m.usuarioId), dia));
  });

  // Usuário com dados não é excluído, só desativado (PUT com ativo: false): as cotações, os contratos vendidos e os
  // documentos dos clientes continuam guardados, e o acesso volta se ele for ativado de novo. Só o desativado sem
  // nada guardado (cotação, contrato, comissão, resgate ou mensalidade) pode ser excluído de vez.
  app.delete("/api/usuarios/:id", soAdmin, (req, res) => {
    const alvo = banco.obterUsuario(req.params.id);
    if (!alvo) throw new ErroNaoEncontrado("Usuário não encontrado.");
    if (req.usuario?.id === alvo.id) throw new ErroEntrada("Você não pode excluir o seu próprio login.");
    if (alvo.ativo) throw new ErroEntrada("Desative o usuário antes de excluir.");
    const motivo = motivoParaNaoExcluir(alvo.id);
    if (motivo) return res.status(409).json({ erro: `Não dá para excluir: ${motivo}. Ele fica só desativado, para não perder esses dados.` });
    apagarFoto(banco.excluirUsuario(alvo.id)?.foto);
    registrar(req, "Excluiu", `Usuário ${alvo.nome || alvo.login}`);
    res.status(204).end();
  });

  app.get("/api/backup/automatico", soAdmin, (_req, res) => res.json(backup ? backup.situacao() : null));

  // Prazo das cópias feitas à mão: grava e já apaga o que passou dele (a tela pede confirmação antes).
  app.put("/api/backup/prazo", soAdmin, (req, res) => {
    if (!backup) throw new ErroEntrada("O backup automático não está ligado.");
    const dias = req.body?.dias;
    if (!PRAZOS_DAS_COPIAS.includes(dias)) throw new ErroEntrada("Prazo inválido.");
    banco.gravarPrazoDosBackups(dias);
    const apagadas = backup.limparAMao();
    res.json({ apagadas, ...backup.situacao() });
  });

  app.get("/api/backup", soAdmin, async (_req, res) => {
    const copia = join(tmpdir(), `cotador-backup-${randomUUID()}.db`);
    try {
      banco.copiarBanco(copia);
      await completarCopiaSemTravar(copia, { pastaImagens: pastaUploads, pastaDocumentos: banco.pastaDocumentos });
      res.setHeader("Content-Type", "application/octet-stream");
      res.setHeader("Content-Disposition", `attachment; filename="cotador-${carimbo()}.db"`);
      await new Promise((ok, erro) => res.sendFile(copia, { cacheControl: false, etag: false, lastModified: false, dotfiles: "allow" }, (e) => {
        // Quem fechou a tela no meio do download não é um erro do servidor.
        if (e && !res.headersSent) erro(e); else ok();
      }));
    } finally {
      rmSync(copia, { force: true });
    }
  });

  /* ---------- assistente ---------- */
  // Sem IA externa: o assistente entende os pedidos aqui mesmo, e nada sai do cotador. Ele só enxerga o sistema
  // por estas funções, que aplicam as regras das rotas das telas: cotações e contratos são de cada login, e os
  // aceites seguem a mesma regra da tela Aceites.
  const assistente = criarAssistente({
    banco,
    fontes: {
      pode, validarContrato,
      // A lista de planos segue a regra de /api/planos: quem usa alguma tela com planos.
      vePlanos: (req) => TELAS_COM_PLANOS.some((t) => pode(req, t, "ver")),
      cotacoes: (req, { fone = "", status = "" } = {}) => banco.listarCotacoes({ usuarioId: req.usuario ? req.usuario.id : undefined, fone, q: "", status })
        .filter((c) => minhaCotacao(req, c.usuarioId)),
      contratos: (req) => banco.listarContratos({ usuarioId: donoDoLogin(req) }),
      aceites: (req) => banco.listarAceites().filter((a) => podeVer(req, donoDaProposta(a))),
    },
    manual: textoDoManual(join(pastaPublica, "manual.html")),
    hoje,
  });
  const exigeAssistente = exige("assistente", "ver");
  app.get("/api/assistente/status", exigeAssistente, (req, res) => {
    res.json({ disponivel: true, podeAgir: pode(req, "assistente", "editar") });
  });
  app.get("/api/assistente/conversas", exigeAssistente, (req, res) => res.json(assistente.listarConversas(req)));
  app.get("/api/assistente/conversas/:id", exigeAssistente, (req, res) => {
    const c = assistente.conversaDoLogin(req, req.params.id);
    if (!c) return res.status(404).json({ erro: "Conversa não encontrada." });
    res.json({ id: c.id, titulo: c.titulo, itens: assistente.itensDaConversa(c) });
  });
  app.delete("/api/assistente/conversas/:id", exigeAssistente, (req, res) => {
    assistente.excluirConversa(req, req.params.id);
    res.status(204).end();
  });
  app.post("/api/assistente/mensagens", exigeAssistente, (req, res) => {
    res.json(assistente.perguntar(req, { conversaId: req.body?.conversaId, texto: req.body?.texto, exibir: req.body?.exibir }));
  });
  app.post("/api/assistente/acoes/:id/confirmar", exigeAssistente, (req, res) => res.json(assistente.confirmarAcao(req, req.params.id)));
  app.post("/api/assistente/acoes/:id/resultado", exigeAssistente, (req, res) => {
    res.json(assistente.concluirAcao(req, req.params.id, { ok: req.body?.ok, mensagem: req.body?.mensagem }));
  });
  app.post("/api/assistente/acoes/:id/cancelar", exigeAssistente, (req, res) => res.json(assistente.cancelarAcao(req, req.params.id)));
  // Registro do que o assistente consultou e fez: cada login vê o seu; o administrador vê o de todos.
  app.get("/api/assistente/registro", exigeAssistente, (req, res) => {
    res.json(banco.listarRegistroAssistente({ usuarioId: eAdmin(req) ? undefined : req.usuario.id, limite: 200 }));
  });
  // Avaliação de uma resposta (👍/👎, com o que faltou): cada login avalia as próprias conversas.
  app.post("/api/assistente/avaliacoes", exigeAssistente, (req, res) => {
    res.json(assistente.avaliar(req, { conversaId: req.body?.conversaId, indice: req.body?.indice, nota: req.body?.nota, comentario: req.body?.comentario }));
  });

  // Painel do administrador (Configurações > Assistente): indicadores, perguntas sem resposta, respostas mal
  // avaliadas e a base de conhecimento, que ele escreve, revisa e aprova.
  app.get("/api/assistente/painel", soAdmin, (req, res) => {
    const dias = Math.min(365, Math.max(1, Number(req.query.dias) || 30));
    const desde = new Date(Date.now() - dias * 86_400_000).toISOString();
    res.json({ ...assistente.painel(desde), dias });
  });
  const textoDoConhecimento = (b) => {
    const perguntas = String(b?.perguntas ?? "").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 20).join("\n");
    const resposta = String(b?.resposta ?? "").trim();
    if (!perguntas) throw new ErroAssistente(400, "Escreva ao menos uma pergunta de exemplo.");
    if (!resposta) throw new ErroAssistente(400, "Escreva a resposta.");
    if (perguntas.length > 2000 || resposta.length > 4000) throw new ErroAssistente(400, "Texto longo demais (até 4.000 caracteres na resposta).");
    return { perguntas, resposta };
  };
  app.post("/api/assistente/conhecimento", soAdmin, (req, res) => {
    const k = banco.salvarConhecimentoAssistente({ ...textoDoConhecimento(req.body), origem: String(req.body?.origem ?? "").slice(0, 40), autor: req.usuario?.id ?? "" });
    if (req.body?.aprovar === true) { banco.mudarConhecimentoAssistente(k.id, "aprovado", req.usuario?.id ?? ""); assistente.resolverLacunasCobertas(k.id); }
    if (req.body?.lacunaId) banco.mudarLacunaAssistente(String(req.body.lacunaId), "resolvida");
    if (req.body?.avaliacaoId) banco.mudarAvaliacaoAssistente(String(req.body.avaliacaoId), "resolvida");
    res.status(201).json(banco.obterConhecimentoAssistente(k.id));
  });
  app.put("/api/assistente/conhecimento/:id", soAdmin, (req, res) => {
    const k = banco.salvarConhecimentoAssistente({ id: req.params.id, ...textoDoConhecimento(req.body) });
    if (!k) return res.status(404).json({ erro: "Conhecimento não encontrado." });
    if (req.body?.aprovar === true) { banco.mudarConhecimentoAssistente(k.id, "aprovado", req.usuario?.id ?? ""); assistente.resolverLacunasCobertas(k.id); }
    res.json(banco.obterConhecimentoAssistente(k.id));
  });
  app.post("/api/assistente/conhecimento/:id/:situacao", soAdmin, (req, res) => {
    const situacao = { aprovar: "aprovado", arquivar: "arquivado", reabrir: "pendente" }[req.params.situacao];
    if (!situacao) return res.status(404).json({ erro: "Rota não encontrada." });
    if (!banco.mudarConhecimentoAssistente(req.params.id, situacao, req.usuario?.id ?? "")) return res.status(404).json({ erro: "Conhecimento não encontrado." });
    if (situacao === "aprovado") assistente.resolverLacunasCobertas(req.params.id);
    res.json(banco.obterConhecimentoAssistente(req.params.id));
  });
  app.delete("/api/assistente/conhecimento/:id", soAdmin, (req, res) => {
    if (!banco.excluirConhecimentoAssistente(req.params.id)) return res.status(404).json({ erro: "Conhecimento não encontrado." });
    res.status(204).end();
  });
  app.post("/api/assistente/conhecimento-teste", soAdmin, (req, res) => {
    const exemplos = Array.isArray(req.body?.exemplos) ? req.body.exemplos.slice(0, 20).map((x) => String(x).slice(0, 300)) : undefined;
    const k = assistente.testarConhecimento(String(req.body?.texto ?? "").slice(0, 500), { id: req.body?.id ? String(req.body.id) : undefined, exemplos });
    res.json({ achou: !!k, id: k?.id ?? null });
  });
  app.post("/api/assistente/lacunas/:id/ignorar", soAdmin, (req, res) => {
    if (!banco.mudarLacunaAssistente(req.params.id, "ignorada")) return res.status(404).json({ erro: "Pergunta não encontrada." });
    res.status(204).end();
  });
  app.post("/api/assistente/avaliacoes/:id/resolver", soAdmin, (req, res) => {
    if (!banco.mudarAvaliacaoAssistente(req.params.id, "resolvida")) return res.status(404).json({ erro: "Avaliação não encontrada." });
    res.status(204).end();
  });

  app.use("/api", (_req, res) => res.status(404).json({ erro: "Rota não encontrada." }));

  app.use("/uploads", express.static(pastaUploads, { fallthrough: false, setHeaders: cacheDoEnvio() }));
  // Scripts e estilo com a versão no endereço: guardados de vez pelo navegador (ver versao-arquivos.js).
  app.use(criarVersaoDosArquivos(pastaPublica));
  app.use(express.static(pastaPublica, { setHeaders: cacheDoArquivo }));
  // Sem a versão dos arquivos (falha ao ler), o painel sai como está no disco.
  app.get("/painel", (_req, res) => { res.setHeader("Cache-Control", "private, no-cache"); res.sendFile(join(pastaPublica, "index.html")); });

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err instanceof ErroLixeira) return res.status(409).json({ erro: err.message });
    if (err instanceof ErroEntrada || err instanceof ErroBackup) return res.status(err.status ?? 400).json({ erro: err.message });
    if (err instanceof ErroWhatsApp) return res.status(502).json({ erro: err.message });
    if (err instanceof ErroNaoEncontrado) return res.status(404).json({ erro: err.message });
    if (err instanceof ErroLeitura) return res.status(err.status).json({ erro: err.message, codigo: err.codigo });
    if (err instanceof ErroAssistente) return res.status(err.status).json({ erro: err.message });
    if (err.type === "entity.too.large") return res.status(413).json({ erro: "O arquivo enviado é grande demais." });
    if (err.type === "entity.parse.failed") return res.status(400).json({ erro: "Os dados enviados são inválidos." });
    if (err.status === 404) return res.status(404).json({ erro: "Arquivo não encontrado." });
    if (err.status === 503) return res.status(503).json({ erro: err.message });
    // Endereço que não decodifica, compressão ou acentuação desconhecida: o erro é do pedido, não do cotador.
    if (err.status >= 400 && err.status < 500) return res.status(err.status).json({ erro: "Os dados enviados são inválidos." });
    console.error(err);
    res.status(500).json({ erro: "Erro inesperado no cotador. Tente de novo." });
  });

  // Chamado ao fechar o cotador, para quem está usando continuar com o login aberto quando ele voltar.
  app.guardarSessoes = () => login?.guardarSessoes();
  return app;
}
