// Correção de erros de digitação do assistente: palavras que o sistema não conhece e que estão a uma ou duas
// letras de uma palavra-chave ("cotacoes" escrito "cotaoes", "contartos", "negociasao") viram a palavra-chave.
// Só corrige para palavras-chave (não para qualquer palavra), e nunca mexe em palavra conhecida: nomes de
// clientes, de planos e o vocabulário do manual ficam como estão.

// Palavras de que o assistente depende para entender o pedido (já sem acento e minúsculas).
const CHAVES = `
cotacao cotacoes contrato contratos aceite aceites plano planos operadora operadoras
negociacao vendida vendidas vendido vendidos negativa negativas enviada enviadas historico
ativacao ativam ativos resgate comissao comissoes carencia carencias coparticipacao rede hospital hospitais
preco precos valor valores relatorio resumo auditoria audite auditar documentos documento whatsapp
cadastrar cadastro contato pendente pendentes feito mensalidade mensalidades backup senha usuario usuarios
corretora corretoras regra regras semana janeiro fevereiro abril junho julho agosto setembro
outubro novembro dezembro passado proximo quantas quantos cliente clientes apartamento enfermaria
fidelidade compulsoria administradora entidade entidades comparativo proposta propostas area cidade cidades
mostrar mostra listar lista quanto custa calcular beneficios excluir idades anos hoje ontem este esse
deste desse neste nesse mes ano vendas venda contatos telefone email ativacoes coloca marca troca corrige
cotacoes vidas pessoa fisica cnpj empresa taxa associativa iof cancelar confirmar
idade nascimento nasceu nascido nascida aniversario
fazer ajuda ajude explica explique sistema vendi vendeu vendemos ativar ativa ativou amanha pendencias
`.trim().split(/\s+/);

// Como a palavra corrigida aparece para o usuário (com acento).
export const COM_ACENTO = {
  cotacao: "cotação", cotacoes: "cotações", negociacao: "negociação", historico: "histórico", ativacao: "ativação", ativacoes: "ativações",
  comissao: "comissão", comissoes: "comissões", carencia: "carência", carencias: "carências", coparticipacao: "coparticipação",
  preco: "preço", precos: "preços", relatorio: "relatório", usuario: "usuário", usuarios: "usuários", beneficios: "benefícios",
  compulsoria: "compulsória", area: "área", mes: "mês", proximo: "próximo", fisica: "física", fevereiro: "fevereiro",
};

// Distância de edição com troca de letras vizinhas (Damerau–Levenshtein restrita).
export function distancia(a, b, limite = 2) {
  if (Math.abs(a.length - b.length) > limite) return limite + 1;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    let menor = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const custo = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + custo);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      menor = Math.min(menor, d[i][j]);
    }
    if (menor > limite) return limite + 1;
  }
  return d[a.length][b.length];
}

// conhecidas: palavras que existem de verdade no sistema (manual, nomes, planos); chavesExtras: operadoras etc.
export function criarCorretor(conhecidasBase = []) {
  const conhecidasFixas = new Set([...conhecidasBase, ...CHAVES]);
  return function corrigir(texto, { conhecidas = [], chavesExtras = [] } = {}) {
    const extras = new Set(conhecidas);
    const chaves = [...new Set([...CHAVES, ...chavesExtras])];
    const trocas = [];
    const saida = texto.replace(/[a-z]{4,}/g, (palavra) => {
      if (conhecidasFixas.has(palavra) || extras.has(palavra) || chaves.includes(palavra)) return palavra;
      const limite = palavra.length >= 7 ? 2 : 1;
      // Menor distância ganha; no empate, a de mesmo tamanho ("contartos" é "contratos", não "contatos").
      let melhor = null, menor = Infinity, empate = false;
      for (const c of chaves) {
        if (Math.abs(c.length - palavra.length) > limite || c[0] !== palavra[0] && limite === 1) continue;
        const dist = distancia(palavra, c, limite);
        if (dist > limite) continue;
        const nota = dist * 10 + Math.abs(c.length - palavra.length);
        if (nota < menor) { melhor = c; menor = nota; empate = false; } else if (nota === menor && c !== melhor) empate = true;
      }
      if (!melhor || empate) return palavra;
      trocas.push([palavra, melhor]);
      return melhor;
    });
    return { texto: saida, trocas };
  };
}
