// Respostas do assistente às dúvidas de uso: curtas, em passos, no tom de quem explica ao colega.
// O conteúdo segue o Manual de uso (public/manual.html); ao mudar uma tela, ajuste os dois.
//
// Cada tema tem padrões "fortes" (o assunto em si, valem 3) e "fracos" (palavras do contexto, valem 1),
// testados no pedido já normalizado (minúsculo, sem acento). Ganha o tema com mais pontos; no empate,
// o que vem primeiro na lista (os mais específicos estão no alto).

export const TEMAS = [
  {
    id: "visao-geral",
    fortes: [/como funciona o (sistema|cotador)|(o que e|para que serve|pra que serve) o (sistema|cotador)|por onde (eu )?comeco|fluxo da venda|passo a passo da venda|(explica|explique|explicar|explicacao|resum\w*|apresent\w*) (como funciona )?(o |do )?(sistema|cotador)|me ajud\w* (a |com )?(usar |entender )?o (sistema|cotador)|^(sistema|cotador)$/],
    fracos: [],
    resposta: `O cotador acompanha a venda do começo ao fim, em quatro passos:

1. **Nova Cotação**: escolha os planos e envie a proposta pelo WhatsApp, com o link.
2. **Aceites**: o cliente aceita pelo link, e você pede e recebe os documentos dele.
3. **Contratos Vendidos**: a venda vira contrato, com a data de ativação.
4. **Financeiro > Comissões**: o contrato recebe a regra da corretora, e o sistema calcula quanto e quando você recebe.

Pergunte sobre qualquer passo, por exemplo: "como faço uma cotação?".`,
  },

  /* ----- dúvidas frequentes (problemas) ----- */
  {
    id: "faixas-travadas",
    fortes: [/faixas?.*(nao|travad|bloquead|desabilitad)|(nao|travad|bloquead).*faixas?/],
    fracos: [/beneficiario|idade/],
    resposta: `As faixas etárias só liberam depois do **nome** e do **WhatsApp do cliente com DDD**, por exemplo (34) 99111-0001.

Preencha os dois em Nova Cotação e as faixas destravam na hora. Se o número tiver um DDD que não existe ou estiver incompleto, a tela diz o que corrigir.`,
  },
  {
    id: "plano-nao-aparece",
    fortes: [/plano.*(nao aparece|sumiu|some|nao mostra|nao esta aparecendo)|(nao aparece|sumiu|nao mostra).*plano/],
    fracos: [/cotac|cidade/],
    resposta: `Quando um plano não aparece na cotação, quase sempre é um destes três motivos:

1. **Cidade**: o plano só aparece nas cidades da área de comercialização dele.
2. **Tipo**: confira se escolheu **Pessoa física** ou **CNPJ** certo. Cada plano é de um tipo só.
3. **Cadastro do plano**: em **Tabelas de Valores**, abra o plano e veja se a cidade está na **Área de comercialização**.`,
  },
  {
    id: "aceite-nao-aparece",
    fortes: [/aceit\w*.*(nao aparece|nao chegou|nao entrou|sumiu)|(nao aparece|nao chegou).*aceit/],
    fracos: [/cliente|link/],
    resposta: `O aceite só aparece depois que o cliente **abre o link da proposta e clica em Confirmar aceite**.

Abrir o link sem confirmar, ou só ver a prévia no WhatsApp, não conta. Para confirmar, o cliente informa **o mesmo WhatsApp que está na cotação**.

Se o número foi digitado errado na cotação, corrija e envie um link novo.`,
  },
  {
    id: "proposta-enviada-apagado",
    fortes: [/proposta enviada.*(apagad|desabilit|bloquead|nao funciona|cinza|nao libera)|aviao.*(apagad|nao libera|cinza|bloquead)/],
    fracos: [/aceit/],
    resposta: `O botão **Proposta enviada** (o avião de papel) só libera depois que o cliente **conclui o envio dos documentos**.

Enquanto ele não clicar em Concluir envio na página dele, o botão fica apagado. Se precisar, reenvie o link pelo ícone de link da linha.`,
  },
  {
    id: "desconectado",
    fortes: [/desconect|deslog|caiu (o |meu )?(login|acesso)|saiu sozinho|me tirou do sistema/],
    fracos: [/login|sistema/],
    resposta: `Isso acontece quando **o mesmo login entra em outro aparelho**: o acesso anterior é encerrado.

Cada login é de uso individual. Se mais de uma pessoa usa o seu, peça ao administrador um login para cada uma.`,
  },
  {
    id: "tela-nao-aparece",
    fortes: [/(tela|menu|item).*(nao aparece|sumiu|nao tenho)|nao (vejo|tenho acesso|consigo (ver|abrir|acessar))/],
    fracos: [/acesso|permiss/],
    resposta: `Se uma tela não aparece no menu, o seu login está **sem acesso** a ela.

O administrador libera em **Configurações > Usuários**: é só clicar na tela, no seu usuário, até ficar com o acesso desejado.`,
  },
  {
    id: "mudanca-nao-apareceu",
    fortes: [/(mudanca|novidade|atualizacao|versao).*(nao apareceu|nao aparece|nao chegou)/],
    fracos: [/sistema/],
    resposta: `Para uma mudança nova aparecer:

1. O administrador roda **Configurações > Atualizar sistema**.
2. Depois, recarregue a página com **Ctrl+Shift+R**.`,
  },
  {
    id: "comissao-diferente",
    fortes: [/comiss\w*.*(diferente|errad|nao bate|estranh|menor|maior)/],
    fracos: [/mes|valor/],
    resposta: `Se a comissão do mês não bate, confira nesta ordem:

1. O mês escolhido em **Previsto para**, no topo de Comissões.
2. O **valor da mensalidade** do contrato, em Contratos Vendidos. A comissão é calculada sobre ele.
3. A **calculadora** do contrato: veja se algum pagamento foi alterado (aparece como "alterado"). **Voltar ao da regra** desfaz.`,
  },
  {
    id: "sem-regra",
    fortes: [/sem regra|nenhuma regra/],
    fracos: [/comiss|contrato/],
    resposta: `"Nenhuma regra para este plano" quer dizer que **nenhuma corretora tem regra cadastrada para o plano** do contrato.

1. Vá em **Financeiro > Regras de pagamento**.
2. Abra a corretora e clique em **Nova regra**, marcando esse plano.
3. Volte em **Comissões** e escolha a corretora na coluna **Regra** do contrato.

Enquanto isso, o contrato aparece no topo, em vermelho.`,
  },

  {
    id: "excluir",
    fortes: [/exclu|apag|lixeira|delet|(restaur|recuper|desfaz)\w* (o |a |um |uma )?(cotac|aceit|contrat|cliente|exclu)/],
    fracos: [/aceit|contrat|cotac|plano|regra|corretora|documento/],
    resposta: `O que acontece ao excluir, em cada tela (sempre pela **lixeira**; eu não excluo nada):

- **Cotação, aceite e contrato** vão para **Configurações > Lixeira** por **30 dias**, com os documentos. Lá, **Restaurar** devolve tudo para a tela de origem. Depois do prazo, saem de vez.
- **Cotação**: no Histórico, abra o **olho** da linha e exclua a cotação na janela.
- **Aceite**: enquanto está na Lixeira, o **link da proposta não abre** para o cliente.
- **Plano**: o botão **Excluir plano** fica no editor. As cotações já enviadas não mudam.
- **Regra ou corretora**: os contratos que a usavam ficam **sem regra** em Comissões; o que já foi pago continua registrado.`,
  },

  {
    id: "avisos",
    fortes: [/\bsino\b|\bavisos?\b|notificac|(fico|ficar) sabendo|sou avisad|me avisa/],
    fracos: [/aceit|document|backup|whats/],
    resposta: `O **sino**, no alto do menu, mostra os seus avisos:

- o cliente **aceitou** a proposta ou **concluiu os documentos**;
- um cliente **pediu para não receber** mensagens;
- o seu **WhatsApp desconectou**.

Clique no aviso para abrir a tela dele. O administrador também é avisado se o **backup falhar** ou o **disco encher**. Se o e-mail do servidor estiver configurado, o aviso vai também por e-mail.`,
  },
  {
    id: "sair-mensagens",
    fortes: [/(respond\w*|escrev\w*|mand\w*|palavra|opcao|pediu para|quer) (o |a |de )?(sair|parar)|(parar|nao quer\w*|deixar|pediu para nao) (de )?(mais )?receber|descadastr|voltar a receber/],
    fracos: [/mensag|resgate|cliente/],
    resposta: `Quando o cliente responde só **SAIR** (ou "parar", "não quero receber mais") a uma mensagem automática, ele sai das filas do **Resgate** e da **Base de Clientes**, e você recebe um aviso no sino.

- Para a mensagem ensinar isso, marque **Terminar com "Para não receber mais mensagens, responda SAIR."**, em Mensagem automática. A frase vem **desligada**.
- Se ele pediu de outro jeito, no Resgate abra o **olho** da linha e clique em **O cliente pediu para não receber mais**; na Base de Clientes, use **Não enviar mais** na linha dele.
- A seta **Voltar a receber** libera de novo. Use só se o próprio cliente pedir.`,
  },
  {
    id: "registro-alteracoes",
    fortes: [/quem (excluiu|apagou|alterou|mudou|mexeu)|registro de (alterac|quem)|historico de alterac/],
    fracos: [/registro|usuario/],
    resposta: `Em **Configurações > Registro**, só para o administrador, fica quem cadastrou, alterou, excluiu ou restaurou cada coisa, com data e hora.

Do cliente só aparecem o primeiro nome e o final do telefone. Cada registro fica guardado por **1 ano**.`,
  },

  /* ----- acesso, conta e aparência ----- */
  {
    id: "esqueci-senha",
    fortes: [/esquec\w* (a |minha )?senha|recuperar (a |minha )?senha|redefinir (a |minha )?senha|perdi (a |minha )?senha/],
    fracos: [],
    resposta: `Na tela de entrada, clique em **Esqueci minha senha**.

O link chega no e-mail do seu cadastro e só funciona uma vez. Se o e-mail estiver errado, peça ao administrador para corrigir.`,
  },
  {
    id: "alterar-senha",
    fortes: [/(alter|troc|mud)\w* (a |minha )?senha|nova senha|senha (foi )?(fraca|facil|forte|recusada)|nao aceita (a |minha )?senha/],
    fracos: [],
    resposta: `Em **Configurações > Alterar senha**, informe a senha atual e a nova. A nova precisa ter **8 caracteres ou mais** e não pode ser fácil de adivinhar.

- São recusadas sequências (12345678), só números (como datas), palavras comuns com números (senha123) e o próprio login.
- Uma frase curta funciona bem.
- Depois de 5 erros na senha atual, a tela espera 1 minuto.

Quem já tem uma senha antiga continua entrando com ela.`,
  },
  {
    id: "meus-dados",
    fortes: [/meus dados|minha foto|(trocar|mudar|colocar) (a |minha )?foto|meu nome na proposta|minha empresa|dados (que vao|na) proposta/],
    fracos: [/nome|telefone|empresa/],
    resposta: `Seus dados ficam em **Configurações > Meus dados** (ou clique no seu nome no topo do menu).

- **Nome, telefone e empresa** vão na proposta enviada ao cliente.
- O **e-mail** serve para recuperar a senha.
- Dá para trocar a **foto** ali também.`,
  },
  {
    id: "cor-tema",
    fortes: [/cor do sistema|(mudar|trocar|alterar) (a )?cor|tema (escuro|claro)|modo (escuro|noturno|claro)|dark/],
    fracos: [/paleta|lua|sol/],
    resposta: `No topo do menu lateral:

- O ícone da **paleta** troca a cor do sistema (verde, verde-água, oliva, azul, azul-marinho, roxo, rosa, vermelho, laranja, mostarda, marrom ou grafite).
- O ícone da **lua** (ou do sol) alterna entre o tema claro e o escuro.

A escolha fica guardada no seu navegador.`,
  },
  {
    id: "menu",
    fortes: [/cadeado|recolher (o )?menu|fixar (o )?menu|menu (lateral|recolhid|fechad)|numeros? (ao lado|no menu)|bolinha/],
    fracos: [/menu/],
    resposta: `No menu lateral:

- Os **números** ao lado de Resgate, Aceites e Contratos Vendidos mostram o que espera por você: clientes na fila do resgate, aceites pendentes e clientes a contatar.
- O **cadeado**, no topo, fixa o menu aberto ou o recolhe numa faixa de ícones (que abre ao passar o mouse).`,
  },
  {
    id: "ver-como",
    fortes: [/(ver|vejo) (o sistema )?como (um |o |a )?(outr[oa]|usuario|corretor|pessoa)|(entr|acess|abr)\w*( \w+){0,3} (conta|visao|telas?) (de|do|da) (um |uma )?(outr[oa]|usuario|corretor|pessoa)|liber\w* (as )?alterac|voltar para (a )?minha conta/],
    fracos: [/visao|outro usuario|somente leitura/, /registro|historico|quem/],
    resposta: `Só o **administrador** pode: no fim do menu, clique em **Ver como outro usuário**, escolha a pessoa e confirme.

- O sistema abre com os menus, as telas e os dados dela, em **somente leitura**.
- Para alterar no lugar dela, clique em **Liberar alterações** na barra do topo. O que você fizer vale de verdade na conta dela.
- **Voltar para minha conta**, na mesma barra, sai da visão.
- Quem viu a conta de quem, quando e se liberou alterações fica em **Configurações > Ver como**.

Senha, logins e backup só mudam na sua própria conta.`,
  },
  {
    id: "usuarios-online",
    fortes: [/^(?!.*(whats|zap)).*(quem|quantos|usuarios?|pessoas|corretor(es)?)( \w+){0,3} (online|conectad|logad|usando o sistema)/],
    fracos: [/online|contador/],
    resposta: `Só o **administrador** vê quem está online, pelo ícone das **pessoas** no topo do menu.

- O número é de quem está usando o sistema **agora**.
- Clique no ícone para ver quem usou nos últimos **30 minutos**, com busca e filtro por perfil.
- Quem clica em **Sair** some na hora; quem só fecha a página aparece com "há X min".`,
  },
  {
    id: "permissoes",
    fortes: [/permiss|(restring|bloque|limit|liber)\w* (o )?acesso|acesso (de|do) (um )?usuario|liberar (uma |a )?tela|(dar|tirar) acesso|perfil de acesso|so visualiza/],
    fracos: [/usuario|login|tela/],
    resposta: `Quem libera o acesso é o **administrador**, em **Configurações > Usuários**.

- Clique na tela, na linha do usuário, para trocar: **edição → só visualização → sem acesso**. Salva na hora.
- Verde-escuro é edição, verde-claro é só visualização e riscado é sem acesso.

Cotações, aceites, contratos e comissões são de cada login: cada um vê só os seus, inclusive o administrador.`,
  },

  /* ----- cotação ----- */
  {
    id: "salvar-cotacao",
    fortes: [/salv\w* (a |uma )?cotac|cotac\w* (nao )?(salva|salvou|ficou salva)|onde (fica|ficam|vejo) (a |as |minhas )?cotac/],
    fracos: [/historico/],
    resposta: `A cotação **se salva sozinha**: assim que ela tem nome, WhatsApp e ao menos um plano, já vai para o **Histórico**. Não existe botão de salvar.

Para ver depois, abra **Histórico** no menu.`,
  },
  {
    id: "reabrir-cotacao",
    fortes: [/reabr|(edit|alter|mud)\w* (a |uma )?cotac\w* (ja )?(enviada|feita|antiga)|cotac\w* anterior|refazer (a )?cotac/],
    fracos: [/historico|cliente/],
    resposta: `Dá para reabrir uma cotação de dois jeitos:

- No **Histórico**, clique na **seta circular** da linha do cliente: a última cotação abre em Nova Cotação.
- Em **Nova Cotação**, digite o WhatsApp do cliente: as cotações anteriores aparecem abaixo dos campos, com o botão **Reabrir cotação**.`,
  },
  {
    id: "nova-cotacao",
    fortes: [/(fazer|faco|criar|crio|montar|monto|nova|gerar|gero) (uma |a )?cotac|como cot(o|ar)\b|cotar (um |o )?(cliente|plano)/],
    fracos: [/cotac|plano/],
    resposta: `Para fazer uma cotação, abra **Nova Cotação** no menu:

1. Preencha o **nome** e o **WhatsApp do cliente** com DDD (os dois são obrigatórios).
2. Escolha **Pessoa física** ou **CNPJ** e a **cidade**. Só aparecem os planos vendidos nela.
3. Em **Beneficiários por faixa etária**, use **+** e **−** para dizer quantas pessoas há em cada faixa.
4. Marque os planos em **Planos da proposta**.
5. Confira a prévia à direita e envie, de preferência por **Abrir no WhatsApp**.

A cotação vai sozinha para o Histórico; não precisa salvar.`,
  },
  {
    id: "enviar-whatsapp",
    fortes: [/(envi|mand)\w* (a |uma )?(cotac|propost)|abrir no whatsapp|colar (a )?imagem|ctrl\+?v|(cotac|propost)\w* (pelo|no|por) whats/],
    fracos: [/whats|imagem|cliente/],
    resposta: `Para mandar a cotação ao cliente, use **Abrir no WhatsApp** em Nova Cotação:

1. A conversa do cliente abre com o texto pronto.
2. Para cada imagem da proposta, clique em **Copiar** e aperte **Ctrl+V** na conversa, ou em **Baixar** e arraste o arquivo para a conversa.

Envie sempre o **link da proposta**: é por ele que o cliente aceita e manda os documentos.`,
  },
  {
    id: "pdf",
    fortes: [/\bpdf\b/],
    fracos: [/propost|cotac|baixar/],
    resposta: `Em Nova Cotação, o botão **Baixar PDF** baixa a proposta do plano em PDF. Use quando o cliente pedir um arquivo, ou para mandar por e-mail.`,
  },
  {
    id: "comparativo",
    fortes: [/comparativ|comparar|lado a lado/],
    fracos: [/plano/],
    resposta: `O botão **Comparativo**, em Nova Cotação, monta uma imagem com os planos marcados **lado a lado** (preços, carências, rede de hospitais).

Use quando o cliente quer comparar dois ou mais planos: marque os planos e clique em Comparativo.`,
  },
  {
    id: "link-proposta",
    fortes: [/link da proposta|copiar (o )?link|copiar (a )?mensagem/],
    fracos: [/link/],
    resposta: `Os botões **Copiar mensagem** e **Copiar link**, em Nova Cotação, copiam só o texto ou só o link da proposta, para colar em outro aplicativo.

O link é importante: é por ele que o cliente aceita o plano e envia os documentos, e o aceite aparece sozinho em **Aceites**. Só aceita quem informa o WhatsApp da cotação, por isso o link só sai com o telefone do cliente preenchido.`,
  },
  {
    id: "registro-aceite",
    fortes: [/(prova|registro|comprov\w*) (d[oe] )?aceite|aceitou (dois|2|mais de um|outro) planos?|(cliente|quem).*(nega|negou|nao aceitou).*aceit|\bip\b.*aceite/],
    fracos: [/aceite|cliente/],
    resposta: `Cada aceite guarda o registro de como foi feito: **data e hora**, **telefone informado**, **endereço de internet**, **aparelho** e a conferência de que a proposta é a mesma que o cliente aceitou.

Para ver, abra **Aceites**, clique no ícone de **documentos** da linha e olhe o fim da janela. Os aceites antigos têm só a data.

Se o cliente aceitou mais de um plano, a linha mostra **Aceitou 2 planos** (ou mais): confirme com ele qual vale.`,
  },
  {
    id: "proposta-desatualizada",
    fortes: [/(proposta|link).*(desatualizad|nao pode (mais )?ser aceit|nao (deixa|consegue) aceitar)|valores deste plano mudaram|plano nao esta mais disponivel|(mud|alter|reajust)\w* (o |a )?(preco|tabela|valor).*link/],
    fracos: [/link|proposta/],
    resposta: `Quando o **preço do plano muda** em Tabelas de Valores, ou o plano é excluído, o link enviado antes **deixa de aceitar**. O cliente ainda vê a proposta, com um aviso e o botão para falar com você.

Para resolver, abra a cotação no **Histórico**, confira os valores e envie o link de novo: ele sai com o preço de hoje. Quem já tinha aceitado não é afetado.`,
  },
  {
    id: "texto-mensagem",
    fortes: [/(mud|alter|edit|ajust)\w* (o )?texto|ajustar o texto/],
    fracos: [/mensagem|whats/],
    resposta: `O texto da mensagem é montado sozinho a partir da cotação: o cliente, os planos, as vidas e as opções marcadas. Para mudá-lo, ajuste a cotação em Nova Cotação; a prévia à direita mostra a mensagem como o cliente vai ver.`,
  },
  {
    id: "administradora-entidade",
    fortes: [/administradora|entidade/],
    fracos: [/plano|adesao|cotac/],
    resposta: `Administradora e entidade valem só para planos de **pessoa física por adesão**:

- **Na cotação**: ao marcar o plano, abre uma janela para escolher a administradora e a entidade do titular. A escolha define o preço; para mudar, use **Trocar** no plano.
- **No cadastro** (Tabelas de Valores): informe a administradora e as entidades, uma por linha. Outra tabela de preço vira outro plano com o mesmo nome; na cotação e em Tabelas de Valores, os dois viram um só, e a administradora escolhida define os valores e as regras.

Essa escolha não aparece na mensagem nem no link da proposta.`,
  },

  /* ----- planos e documentos ----- */
  {
    id: "precos-planilha",
    fortes: [/colar (da |os )?(planilha|precos|valores)|planilha|excel.*preco|(atualiz|mud|alter|reajust)\w* (os )?(precos|valores) (do|de|dos) plano|reajuste/],
    fracos: [/preco|valor|plano/],
    resposta: `Para atualizar os preços de um plano:

1. Em **Tabelas de Valores**, clique em **Editar** no plano.
2. No Excel, copie as **10 linhas** (faixa, enfermaria, apartamento), como "0 a 18 anos 173,03 271,74".
3. Cole em **Colar da planilha**: os valores entram nas faixas.
4. Salve.

Os novos preços valem para as próximas cotações; as já enviadas não mudam.`,
  },
  {
    id: "area-comercializacao",
    fortes: [/area de comercializa|cidades? do plano|(plano|aparecer) em (outra|mais uma|qual) cidade|incluir (uma )?cidade/],
    fracos: [/cidade|plano/],
    resposta: `A **área de comercialização** diz em que cidades o plano aparece na cotação. Fica no editor do plano, em **Tabelas de Valores**.

Escreva uma linha por estado:

MG: Uberlândia, Araguari, Araxá
GO: Catalão

Com isso, o plano aparece só para essas quatro cidades.`,
  },
  {
    id: "cadastrar-plano",
    fortes: [/(cadastr|cri|inclu|adicion|incluo|crio|subir|sobe|novo)\w* (um |o |novo )?plano|novo plano|editar (um |o )?plano|excluir (um |o )?plano/],
    fracos: [/plano|tabela/],
    resposta: `Os planos ficam em **Tabelas de Valores** (precisa de acesso de edição):

1. Clique em **Novo plano** (ou em **Editar**, num plano que já existe).
2. Preencha nome, subtítulo, tipo (PF ou CNPJ), taxa associativa, mínimo de vidas e ordem na lista.
3. Cole os **preços** do Excel em **Colar da planilha**.
4. Informe a **área de comercialização** (as cidades onde o plano é vendido).
5. Complete a parte da **Proposta**: coparticipação, carências, rede hospitalar, benefícios e as cores da operadora.

Os valores salvos valem para as próximas cotações. **Excluir plano** fica no próprio editor.`,
  },
  {
    id: "documentos-plano",
    fortes: [/documentos? (do plano|pedidos|exigidos|necessarios|que o cliente)|novo documento|lista de documentos|quais documentos/],
    fracos: [/documento|plano/],
    resposta: `A lista de documentos de cada plano fica na tela **Documentos**:

1. Escolha o plano.
2. Em **Novo documento**, digite o nome (ex.: Comprovante de residência) e clique em **Adicionar**. O lápis renomeia e a lixeira exclui.
3. Para não pedir algum desta vez, desmarque: ele sai só da mensagem, não do plano.
4. **Copiar mensagem** copia a lista pronta para o WhatsApp.

É a mesma lista que o cliente vê na página de envio de documentos.`,
  },

  /* ----- histórico, venda e resgate ----- */
  {
    id: "vender",
    fortes: [/(marc|registr|lanc|cadastr|fech|coloc)\w* (a |uma |como )?vend|(cotac|cliente)\w* (como )?vendid|como vend|botao vender|fechei (a |uma )?venda/],
    fracos: [/historico|contrato/],
    resposta: `Para registrar uma venda pelo **Histórico**:

1. Abra a janela das cotações do cliente (o olho) e mude a situação para **Vendida**, ou clique na **maleta** da linha.
2. Na janela, escolha o **plano** e a **acomodação** vendidos. O valor vem da cotação e pode ser ajustado.
3. Informe a **data de ativação** e clique em **Cadastrar venda**.

A cotação fica como Vendida e o contrato entra em **Contratos Vendidos**. Se tirar de Vendida depois, o contrato gerado sai junto.`,
  },
  {
    id: "kanban",
    fortes: [/kanban|funil|(arrast|mov)\w* (o |os |um )?(cart(ao|oes)|card|cliente)|etapas? da venda|colunas? (aceitou|vendida|documentos)/],
    fracos: [/etapa|cartao|coluna|cotac/],
    resposta: `O **Kanban** mostra os seus clientes por etapa: **Cotação enviada**, **Em negociação**, **Aceitou**, **Documentos** e **Vendida**. Quem está parado há mais tempo vem primeiro.

- **Mudar de etapa**: no computador, arraste o cartão entre Cotação enviada, Em negociação e Vendida. A situação muda também no Histórico. No celular, toque no cartão e troque a situação.
- **Vendida** abre a janela para cadastrar o contrato.
- **Aceitou** e **Documentos** andam sozinhas, quando o cliente aceita pelo link e envia os documentos.
- **Período** mostra quem teve novidade nos últimos 30, 60 ou 90 dias, ou todos.`,
  },
  {
    id: "relatorios",
    fortes: [/relatorios?|resultados? do mes|operadoras? mais vendid|retorno das mensagens|grafico/],
    fracos: [/mes|comiss|venda|numeros/],
    resposta: `Os **Resultados do mês** (o antigo menu Relatórios) ficam no **Início**, abaixo de **Para fazer hoje**, com os dados do seu login. Para um usuário, só aparecem se o administrador liberar **Resultados do mês** em **Configurações > Usuários**.

- **Cotações, vendas, mensalidades vendidas e comissão a receber** do mês escolhido ao lado do título.
- **Comissões por mês**: recebidas e a receber nos últimos seis meses.
- **Situação dos clientes que cotaram**, como nos cards do Histórico.
- **Retorno das mensagens automáticas**: quantas saíram, quantos cotaram e quantos compraram.
- **Operadoras mais vendidas**.

As vendas contam pela data em que o contrato foi cadastrado, e não pela ativação.`,
  },
  {
    id: "inicio",
    fortes: [/tela (de )?inici(o|al)|menu inicio|para fazer hoje|(minhas )?pendencias|negociac(ao|oes) parad/],
    fracos: [/hoje|abre|entrar/],
    resposta: `O **Início** é a tela que abre ao entrar no sistema, com o que espera por você:

- **Planos que ativaram** e cujo cliente ainda não recebeu o seu contato.
- **Aceites** em que falta pedir os documentos ou enviar a proposta.
- **Negociações** sem novidade há mais de 5 dias.

Ao lado ficam as mensagens automáticas de hoje e as próximas ativações. Os números e os gráficos do mês também ficam no Início.`,
  },
  {
    id: "situacao",
    fortes: [/(mud|alter|troc)\w* (a )?situac|situac(ao|oes) d[ao]s? cotac|em negociac\w*.*(como|o que)|cards? do historico/],
    fracos: [/historico|cotac|negativ|negociac/],
    resposta: `No **Histórico**, clique no **olho** da linha do cliente: em cada cotação dá para mudar a situação (**Enviada**, **Em Negociação**, **Vendida** ou **Negativa**).

Mude conforme a conversa avança. Os cards do topo contam a situação da cotação mais recente de cada cliente, e o Histórico vira o seu funil de vendas.

Se preferir, peça aqui mesmo: "coloca a cotação da Maria em negociação".`,
  },
  {
    id: "historico",
    fortes: [/historico/],
    fracos: [/cotac|cliente|filtr|busca/],
    resposta: `O **Histórico** mostra um cliente por linha, com a última cotação e a situação dela.

- **Cards do topo**: Enviada, Em Negociação, Vendida e Negativa. Clique para filtrar.
- **Mês** e **Dia** filtram pela data da última cotação; **Buscar** acha por nome, telefone ou plano.
- Na linha: o **olho** abre as cotações, o **balão** abre o WhatsApp, a **seta circular** reabre a cotação e a **maleta** cadastra a venda.`,
  },
  {
    id: "conectar-whatsapp",
    fortes: [/conect\w* (o |meu |no )?whats|qr ?code|whats\w* (desconect|nao conecta|caiu)/],
    fracos: [/resgate|celular/],
    resposta: `Para conectar o seu WhatsApp:

1. Abra **Resgate** e clique em **Conectar meu WhatsApp**.
2. No celular, abra o WhatsApp e toque em **Aparelhos conectados › Conectar um aparelho**.
3. Leia o **QR Code** que aparece na tela.

Pronto: as mensagens da fila do resgate começam a sair pelo seu número. A **Base de Clientes** usa a mesma conexão.`,
  },
  {
    id: "resgate-limites",
    fortes: [/mensagens por dia|intervalo|(bloque|banir|ban)\w* (o |meu )?(numero|whats)|quantas mensagens|horario (de|do) envio|dias sem (nova )?cotac/],
    fracos: [/resgate|whats/],
    resposta: `No topo da tela **Resgate** você controla o ritmo:

- **Dias sem nova cotação**: depois de quantos dias o cliente entra na fila (padrão 90).
- **Mensagens por dia**: quantas saem do seu WhatsApp por dia (padrão 30). A contagem zera à meia-noite.
- **Intervalo mínimo e máximo**: minutos entre uma mensagem e outra (padrão de 2 a 5).

Clique em **Aplicar**. As mensagens saem só de segunda a sexta (menos feriados nacionais e Carnaval), das 9h às 18h. Aumentar o ritmo deixa a fila mais rápida, mas **aumenta o risco de o WhatsApp bloquear o número**.`,
  },
  {
    id: "resgate-texto",
    fortes: [/variave|\{nome\}|mensagem (automatica|do resgate)|texto do resgate/],
    fracos: [/resgate|mensagem/],
    resposta: `O texto do resgate fica em **Resgate > Mensagem automática**: edite e clique em **Salvar**.

Você pode usar estas variáveis:
- **{nome}**: primeiro nome do cliente
- **{plano}**: plano cotado
- **{corretor}**: o seu nome
- **{empresa}**: a sua corretora`,
  },
  {
    id: "resgate",
    fortes: [/resgate|recuperar (o |os )?clientes?|clientes? (parad|esquecid|antig)/],
    fracos: [/whats|fila|mensagem/],
    resposta: `O **Resgate** chama de volta, sozinho, quem cotou e sumiu:

- O cliente que está **sem cotar há mais de 90 dias** (você escolhe os dias), não aceitou a proposta, não fechou e não está como Negativa entra na fila.
- Ele recebe **uma única mensagem** no seu WhatsApp perguntando se ainda tem interesse. Você não precisa clicar em nada.
- Se ele responder, a conversa segue no seu WhatsApp, como sempre.
- Quem recebeu e não comprou sai do Resgate depois de **30 dias** e vai para a **Base de Clientes**, onde entra numa nova fila depois de 3 meses (para quem tem essa tela).

Para começar, abra **Resgate** e clique em **Conectar meu WhatsApp**. A lista tem dois lados: **Na fila** (o mesmo número do menu) e **Já saíram da fila**, com os envios mais recentes primeiro. O card **Enviada hoje** zera à meia-noite; **Enviada** mostra todas. O campo **Mês** começa em **Todos os meses**.

Quem faz nova cotação, aceita a proposta, fecha a venda ou fica como Negativa sai da fila sozinho. Na linha, a lixeira tira o cliente da fila e a seta põe de volta.`,
  },

  {
    id: "conferir-envio",
    fortes: [/conferir (o )?envio|(mensagem|envio) (sem confirmacao|nao confirmad)|nao confirmou/],
    fracos: [/resgate|base|mensagem|whats/],
    resposta: `**Conferir envio** quer dizer que o WhatsApp não confirmou na hora se a mensagem saiu.

O sistema confere sozinho em alguns minutos:
- Se a mensagem saiu, o cliente vira **Enviada**.
- Se não saiu, ele volta para a fila, uma vez só.

Se depois de 10 minutos continuar em **Conferir envio**, abra a conversa pelo ícone do WhatsApp na linha: se chegou, clique no **✓**; se não chegou, clique na **seta** para voltar à fila.`,
  },

  /* ----- base de clientes (depois do resgate: sem citar a base, a dúvida comum às duas telas é do resgate) ----- */
  {
    id: "base-clientes-resgate",
    fortes: [/resgate.*\bbase\b|\bbase\b.*resgate|espera do resgate|resgate.*nao (virou|vira|virar|deu|comprou|compra|comprar|fechou|fechar)|(depois|apos|sa[ií]\w*) d[oe] resgate|\baguardando\b.*(base|fila|cliente)/],
    fracos: [/meses|prazo|venda|vai|passa|entra|dias/],
    resposta: `Quem recebeu a mensagem do **Resgate** e não comprou segue sozinho para a **Base de Clientes**:

- **30 dias** depois da mensagem (ou da última cotação, se for mais nova), ele sai do Resgate e aparece na base como **Aguardando**.
- Depois de **3 meses** na base, entra na fila e recebe a mensagem salva lá.
- Se cotar de novo ou comprar durante a espera, a mensagem não sai. Quem está **Cancelada** na base continua sem receber.

Os prazos mudam em **Resgate > Ir para a Base (dias)** e em **Base de Clientes > Regras de envio > Espera do Resgate (meses)**. Para não esperar, clique na **seta** da linha, na base.

Vale para quem tem a tela **Base de Clientes** liberada.`,
  },
  {
    id: "base-clientes-importar",
    fortes: [/(import|sub(o|ir)\b|carreg|jog|coloc|traz)\w*.*(planilha|excel|xlsx|csv|lista de clientes|carteira)|(planilha|excel|xlsx|csv) (de|dos|com|com os|com meus) (meus )?clientes/],
    fracos: [/base (de|dos) clientes|base\b/, /cliente|telefone/, /import/],
    resposta: `Para importar uma planilha de clientes:

1. Abra **Base de Clientes** e clique em **Importar planilha**.
2. Escolha um arquivo **.xlsx** ou **.csv** com as colunas **Nome** e **Telefone**.
3. Confira quem é novo, quem será atualizado e o que ficou de fora, e clique em **Importar**.

Quem já está na base **não é cadastrado de novo**: só o nome ou o telefone é atualizado, e a situação do envio continua como estava. O mesmo número **com e sem o nono dígito** é o mesmo cliente, e telefone que não existe fica de fora.`,
  },
  {
    id: "base-clientes-resultado",
    fortes: [/sem retorno|em atendimento|prazo do resultado|\bcotaram\b|\bvenderam\b|(coluna|condicao|filtro|card) (d[oe] )?resultado|resultado da (mensagem|base)/],
    fracos: [/base (de|dos) clientes|base\b/, /resultado|mensagem|significa/],
    resposta: `Na **Base de Clientes**, o **Resultado** compara a mensagem com as **suas** cotações e contratos do mesmo telefone:

- **Cotou**: você fez uma cotação em até **30 dias** depois da mensagem.
- **Vendido**: cotou e fechou.
- **Negativa**: a cotação virou Negativa.
- **Em atendimento**: já tinha cotação aberta ou comprou há pouco, sem ser pela mensagem.
- **Sem retorno**: recebeu e não cotou. Pode receber de novo depois de alguns meses.

O prazo muda em **Regras de envio > Prazo do resultado**. Se a cotação saiu com outro telefone, clique no ícone **Marcar como Cotou** na linha. Por causa da LGPD, o que outros vendedores cotaram não entra.`,
  },
  {
    id: "base-clientes-regras",
    fortes: [/regras? de envio|repet\w* (a mensagem|apos|depois)|\b(envi|mand)\w* (a mensagem )?de novo|nao enviar( mais)?|parar de (enviar|mandar|receber)|nao quer (mais )?receber|mensagens por dia|quantas mensagens|intervalo/],
    fracos: [/base (de|dos) clientes|base\b/, /mensagem|cliente/],
    resposta: `Na **Base de Clientes**, clique na barra **Regras de envio**, no topo, para abrir:

- **Mensagens por dia** e **intervalo**: o ritmo do envio. O limite zera à meia-noite e é separado do limite do Resgate.
- **Repetir após (meses)**: quem ficou **Sem retorno** recebe de novo depois desse prazo (padrão 6; 0 não repete).
- **Prazo do resultado**: dias para a cotação contar como resposta à mensagem (padrão 30).
- **Espera do Resgate (meses)**: quem veio do Resgate sem comprar espera esse prazo até entrar na fila (padrão 3; 0 entra logo).

O card **Enviada hoje** conta só as mensagens do dia. Para ver as de outros dias, escolha **Enviada** no filtro **Situação**.

As mensagens saem só de segunda a sexta (menos feriados nacionais e Carnaval), das 9h às 18h. Muitas por dia **aumentam o risco de o WhatsApp bloquear o número**.

Para repetir antes do prazo, use **Enviar de novo para todos**: volta para a fila só quem está Sem retorno. Se um cliente pedir para não receber, clique em **Não enviar mais** na linha dele.`,
  },
  {
    id: "base-clientes",
    fortes: [/base (de|dos) (meus )?clientes|(mensage\w*|whats\w*) (automatic\w* )?(para|pros|pra) (todos )?(os |a |minha |meus )*(clientes|carteira)|cadastr\w* (um |o |os |novos? |meus )*clientes? (na|para a|pra) (base|fila)/],
    fracos: [/mensagem|whats|fila|envi|cadastr/, /\bclientes\b|carteira/],
    resposta: `Na **Base de Clientes**, abaixo do Resgate no menu, você cadastra seus clientes e o sistema manda uma mensagem para eles pelo seu WhatsApp:

1. Cadastre **nome** e **WhatsApp**, ou clique em **Importar planilha**.
2. Em **Meu WhatsApp**, conecte o número. É a mesma conexão do Resgate.
3. Escreva a **Mensagem automática** e clique em **Salvar mensagem**. Pode usar **{nome}**, **{corretor}** e **{empresa}**.
4. Marque **Enviar a mensagem automaticamente**. Antes disso, nada sai.

Na lista, quem está **Na fila** fica à esquerda, e quem **já saiu da fila** (enviada, cancelada e outras situações) ou está **Aguardando**, à direita.

Cada login vê só a própria base. Se o menu não aparece, peça ao administrador para liberar em **Configurações > Usuários**.`,
  },

  {
    id: "mensagens-prontas",
    fortes: [/mensage\w* pronta|texto (pronto|padrao) d[oe] plano|mensagem (do|por) plano|mensagem (de|do) (contrato|plano vendido|ativac)/],
    fracos: [/mensagem|whats|contrato/],
    resposta: `Em **Mensagens Prontas** você cadastra a mensagem do WhatsApp dos planos vendidos:

1. Em **Adesão (PF)**, clique no plano: cada um tem a sua mensagem. Em **CNPJ**, clique na operadora (AMIL, SULAMÉRICA…): a mensagem vale para todos os planos CNPJ dela.
2. Escreva a mensagem (ou clique em **Usar o texto padrão como base**) e clique em **Salvar**. Abaixo aparece como o cliente vai receber.
3. Em **Contratos Vendidos**, o **balão do WhatsApp** do contrato já abre essa mensagem.

Cada usuário tem as suas; as do administrador valem como padrão para quem ainda não escreveu a sua. Você pode usar **{nome}** (primeiro nome do cliente), **{plano}**, **{corretor}**, **{empresa}** e **{telefone}**. Sem nenhuma mensagem, vale o aviso de plano ativo.`,
  },

  /* ----- aceites ----- */
  {
    id: "pedir-documentos",
    fortes: [/(ped|pec|solicit|cobr)\w* (os )?documentos|(cliente|ele|ela) (envia|enviar|mandar|manda) (os )?documentos|link de envio|envio de documentos/],
    fracos: [/aceit|documento/],
    resposta: `Depois que o cliente aceita a proposta, ele aparece em **Aceites**:

1. Clique no **ícone do WhatsApp** da linha: a conversa abre com a lista de documentos e o link de envio.
2. O cliente entra na página com o telefone dele e pode mandar os documentos aos poucos.
3. Quando ele clicar em **Concluir envio**, a linha passa para **Documentos recebidos**. Clique no ícone de documentos para ver os arquivos.

Se ele perder o link, o **ícone de link** da linha copia de novo.`,
  },
  {
    id: "aceites",
    fortes: [/aceite|aceitou|aceitar (a )?proposta/],
    fracos: [/documento|cliente/],
    resposta: `Em **Aceites**, cada proposta aceita segue estas etapas:

1. **Pedir documentos**: clique no ícone do WhatsApp para mandar a lista e o link de envio.
2. **Recebendo documentos**: o cliente está enviando; o ícone de documentos mostra quantos chegaram.
3. **Documentos recebidos**: confira os arquivos e envie a proposta à operadora.
4. **Proposta enviada**: avise o cliente pelo **avião de papel**.
5. Plano aprovado: clique na **maleta** para virar contrato. Os documentos vão junto.

A linha com faixa vermelha ainda precisa do pedido de documentos. Quando o cliente aceita, a cotação dele passa sozinha de Enviada para **Em Negociação**.`,
  },

  /* ----- contratos ----- */
  {
    id: "contato-cliente",
    fortes: [/(marc|registr|fiz|feito)\w* (o )?contato|contato (feito|pendente)|faixa vermelha|aviso de ativac|entrar em contato/],
    fracos: [/contrato|ativac|cliente/],
    resposta: `A partir da **data de ativação**, o sistema lembra de falar com o cliente: aparece um aviso ao abrir o cotador e a faixa vermelha no topo.

1. Em **Contratos Vendidos**, clique no **balão do WhatsApp** da linha: abre o texto pronto, que você pode editar. Se o plano tiver mensagem em **Mensagens Prontas**, é ela que abre.
2. Depois de falar, clique no **visto** para marcar o contato como feito. A seta curva desfaz.

Ou peça aqui: "marca o contato do João como feito".`,
  },
  {
    id: "documentos-contrato",
    fortes: [/documentos? (do|no|ao) contrato|anex\w*|guardar (os )?documentos|subir (os )?documentos/],
    fracos: [/contrato|arquivo/],
    resposta: `Em **Contratos Vendidos**, o ícone de **documentos** da linha guarda os arquivos do cliente: PDF, JPG, PNG ou WebP, sem limite de quantidade. Eles abrem num visualizador na própria tela.

Contratos que vieram de Aceites já chegam com os documentos.`,
  },
  {
    id: "cadastrar-contrato",
    fortes: [/(cadastr|cri|lanc|inclu|incluo|crio|adicion|novo)\w* (um |o |novo )?contrato|novo contrato/],
    fracos: [/contrato|venda/],
    resposta: `Para cadastrar um contrato:

1. Abra **Contratos Vendidos** no menu.
2. Preencha **nome**, **telefone**, **plano**, **valor da mensalidade** e **data de ativação**. O e-mail é opcional.
3. Clique em **Cadastrar contrato**. Ele aparece no topo da lista, em verde.

Atalho: se a venda veio de um aceite ou do Histórico, use a **maleta** da linha. O contrato já chega preenchido (e com os documentos, no caso do aceite).

Se já existir um contrato igual (mesmo cliente, plano e ativação), o sistema pergunta antes de repetir.

Atenção: o valor é a **mensalidade total**. A comissão é calculada sobre ele.`,
  },
  {
    id: "contratos",
    fortes: [/contratos? vendidos?|editar (o |um )?contrato|exclu\w* (o |um )?contrato/],
    fracos: [/contrato|ativac/],
    resposta: `Em **Contratos Vendidos** fica cada venda com a data de ativação:

- **Mês de ativação**, no topo, escolhe o mês da lista.
- **Cards**: Todos, Entrar em contato, Aguardando ativação e Contato feito. Clique para filtrar.
- Na linha: **balão** (WhatsApp), **visto** (contato feito), **documentos**, **lápis** (editar) e **lixeira** (excluir: fica 30 dias em **Configurações > Lixeira**).

Se o contrato veio de uma venda no **Histórico**, excluir volta aquela cotação para **Em Negociação**.`,
  },

  /* ----- financeiro ----- */
  {
    id: "regras-pagamento",
    fortes: [/(cadastr|cri|nova|novo)\w* (uma |a )?(corretora|regra)|regras? de pagamento|corretora/],
    fracos: [/comiss|plano|percentu/],
    resposta: `As regras ficam em **Financeiro > Regras de pagamento**:

1. Clique em **Nova corretora** e dê o nome.
2. Na linha da corretora, clique em **Nova regra**.
3. Escolha o **segmento** (Pessoa física ou PME) e marque os **planos**. Para vários de uma vez, busque (ex.: "amil") e clique em **Selecionar todos**.
4. Preencha os percentuais sobre a mensalidade: **angariação** (só PF) e **1ª a 4ª parcela**. Em branco vale zero.
5. Clique em **Adicionar regra**.

Excluir uma regra deixa sem regra os contratos que a usavam; o que já foi pago continua registrado.`,
  },
  {
    id: "comissao-paga",
    fortes: [/(marc|coloc)\w* (como )?pag[oa]|comiss\w* (caiu|recebid|paga)|recebi (a )?comiss/],
    fracos: [/comiss/],
    resposta: `Quando a comissão cair na conta, em **Financeiro > Comissões** marque **Pago = Sim** no pagamento.

O valor sai de **Comissão prevista** e passa para **Comissões recebidas** e fica guardado: mudar a regra ou a mensalidade depois não altera o que já foi pago. Para corrigir, volte o Pago para **Não**, ajuste e marque **Sim** de novo.`,
  },
  {
    id: "comissao-excel",
    fortes: [/(gerar|baixar|exportar)\w* (o )?excel|extrato da corretora|conferir (a |as )?comiss/],
    fracos: [/comiss/],
    resposta: `Em **Financeiro > Comissões**, clique no card **Comissão prevista** ou **Comissões recebidas**: abre a lista dos pagamentos do mês com o botão **Gerar Excel**. Use para conferir com o extrato da corretora.`,
  },
  {
    id: "comissao",
    fortes: [/comiss|angariac|parcela/],
    fracos: [/calcul|financeiro|contrato/],
    resposta: `A comissão é calculada assim:

1. Cada contrato recebe a **regra de uma corretora** (coluna **Regra**, em Financeiro > Comissões).
2. A regra dá os percentuais sobre a mensalidade: **angariação** e **1ª parcela** no mês da ativação, e uma parcela por mês depois.

Exemplo: R$ 640,75 com angariação 100%, 1ª 100%, 2ª 50% e 3ª 30% dá **R$ 1.794,11** no total.

A **calculadora** da linha mostra cada pagamento e deixa mudar o percentual só daquele contrato. Para ver os números, peça: "resumo dos contratos deste mês".`,
  },

  /* ----- administrador ----- */
  {
    id: "usuarios",
    fortes: [/(cri|cadastr|nov|adicion|inclu)\w* (um |o )?(usuario|login|corretor)|desativ\w* (o |um )?(usuario|login)|novo usuario/],
    fracos: [/usuario|login/],
    resposta: `Usuários ficam em **Configurações > Usuários** (só o administrador):

1. **Novo usuário** cria o login com nome completo (nome e sobrenome, obrigatório), e-mail, senha inicial e perfil.
2. Clique em cada tela, na linha dele, para dar **edição**, **só visualização** ou **sem acesso**. O botão **+5** mostra as telas que não cabem na linha.
3. No botão **…** da linha, **Desativar usuário** bloqueia o login, mas guarda as cotações, os contratos e os documentos. **Ativar usuário** libera de novo.`,
  },
  {
    id: "mensalidades",
    fortes: [/mensalidades? (do sistema|dos corretores|de uso)|(funciona|cobrar|programar|tela de|tela das?) (a |as )?mensalidades?|cobranc|regua/],
    fracos: [/corretor|atras|pag/],
    resposta: `Em **Configurações > Mensalidades** (só o administrador) você cobra o uso do sistema de cada corretor:

1. Ícone da **calculadora**: programe valor, dia do vencimento e o primeiro mês (até 12 meses antes ou depois de hoje). A janela mostra a prévia antes de salvar.
2. Ícone do **olho**: marque o mês como pago, dispense ou desfaça.
3. Ícone do **WhatsApp**: abre a mensagem de cobrança pronta.
4. **Régua de cobrança**: lembretes automáticos (antes, no dia e depois do vencimento) e o bloqueio do login com atraso.`,
  },
  {
    id: "bloqueio-atraso",
    fortes: [/bloque\w* (automatic|por atraso|do login|dos corretores)|(deslig|desativ|tir)\w* (o )?bloqueio|login bloqueado/],
    fracos: [/corretor|atras|mensalidade/],
    resposta: `O bloqueio por atraso fica em **Configurações > Mensalidades > Régua de cobrança**, no campo **Bloquear o login com atraso de** (dias):

- **0** desliga o bloqueio.
- O login volta sozinho quando o atraso é pago ou a cobrança é pausada.
- Quem você desativou à mão em Usuários continua desativado.`,
  },
  {
    id: "backup",
    fortes: [/backup|restaur/],
    fracos: [/dados|copia/],
    resposta: `Em **Configurações > Backup** (só o administrador):

- **Fazer backup** baixa um arquivo com planos, usuários, histórico e contratos com documentos.
- **Restaurar backup** troca todos os dados pelos do arquivo. Antes, uma cópia dos dados atuais fica guardada na pasta backups.
- **Automático**: o cotador guarda sozinho uma cópia por dia (depois das 3h, ou ao abrir) e outra antes de cada atualização. A tela mostra quando foi a última.

Dica: faça um por semana e guarde fora do computador do cotador (pen drive ou nuvem).`,
  },
  {
    id: "atualizar-sistema",
    fortes: [/atualiz\w* (o )?sistema|versao (nova|mais recente)|atualizar o cotador/],
    fracos: [/sistema/],
    resposta: `Em **Configurações > Atualizar sistema** (só o administrador). Ele baixa a versão mais recente e reinicia o cotador.

Os dados não mudam; os links dos clientes ficam fora do ar por alguns instantes. Depois, recarregue a página com **Ctrl+Shift+R**.`,
  },

  /* ----- termos ----- */
  {
    id: "termo-iof",
    fortes: [/\biof\b/],
    fracos: [],
    resposta: `**IOF** é o Imposto sobre Operações Financeiras, que também incide sobre seguros. Em alguns planos (como os da SulAmérica), ele é somado à mensalidade.

Nesses planos, a cotação, a proposta e o comparativo mostram o valor do IOF e o **total com IOF**, que é o que o cliente paga. O percentual fica no cadastro do plano, em "IOF sobre a mensalidade (%)".`,
  },
  {
    id: "termo-compulsoria",
    fortes: [/compulsori/],
    fracos: [],
    resposta: `**Compulsório** é o plano empresarial em que **todos os funcionários elegíveis entram** (a adesão é obrigatória, não por escolha de cada um). Por isso, costuma ter preço menor e carências reduzidas.

No **livre adesão**, cada funcionário escolhe se entra. As regras exatas variam por operadora: confira na tabela do plano.`,
  },
  {
    id: "termo-coparticipacao",
    fortes: [/coparticip|copart/],
    fracos: [/plano/],
    resposta: `**Coparticipação** é quando o cliente paga uma parte de cada consulta ou exame que usar, além da mensalidade. Em troca, a mensalidade costuma ser menor.

- **Total**: sem coparticipação.
- **Parcial**: coparticipação só em alguns itens.

Para ver a tabela de um plano, peça: "coparticipação do Plam Saúde".`,
  },
  {
    id: "termo-carencia",
    fortes: [/o que (e|sao) carencia|carencias? (significa|quer dizer)/],
    fracos: [],
    resposta: `**Carência** é o tempo que o cliente espera, depois de entrar no plano, para usar cada tipo de atendimento. Urgência, por exemplo, costuma ter carência curta; parto, a mais longa.

Para ver as carências de um plano, peça: "carências do Plamedh".`,
  },
  {
    id: "termo-acomodacao",
    fortes: [/enfermaria|apartamento|acomodac/],
    fracos: [/diferenc|plano/],
    resposta: `É o tipo de quarto em caso de internação:

- **Enfermaria**: quarto coletivo, mensalidade menor.
- **Apartamento**: quarto individual com acompanhante, mensalidade maior.

Na cotação, cada plano mostra o total das duas acomodações.`,
  },
  {
    id: "termo-fidelidade",
    fortes: [/fidelidade/],
    fracos: [/plano|meses/],
    resposta: `**Fidelidade** é o prazo mínimo que o cliente se compromete a ficar no plano. Sair antes pode gerar multa, conforme a regra da operadora.

No cotador, a fidelidade fica no cadastro do plano (**12 meses**, o padrão, ou **24**), e aparece na mensagem, na proposta e no comparativo.`,
  },
  {
    id: "termo-taxa",
    fortes: [/taxa associativa|taxa (de|da) adesao/],
    fracos: [],
    resposta: `A **taxa associativa** é cobrada pela entidade/administradora nos planos por adesão. Ela é somada à mensalidade e aparece na cotação e na proposta. O valor fica no cadastro do plano, em Tabelas de Valores.`,
  },
];

// Base de conhecimento aprovada pelo administrador: cada entrada tem perguntas de exemplo (uma por linha).
// Vale a entrada cuja pergunta de exemplo tem quase todas as palavras no pedido (e o pedido não fala de
// muito mais coisa). palavrasDe: a mesma separação de palavras do assistente (sem acento e sem "de", "o"...).
export function conhecimentoDoPedido(t, entradas, palavrasDe) {
  const raiz = (p) => p.slice(0, p.length > 6 ? 6 : 5);
  const pedido = new Set(palavrasDe(t).filter((p) => p.length >= 3).map(raiz));
  if (!pedido.size) return null;
  let melhor = null;
  for (const e of entradas) {
    for (const exemplo of String(e.perguntas).split("\n")) {
      const ps = [...new Set(palavrasDe(exemplo).filter((p) => p.length >= 3).map(raiz))];
      if (!ps.length) continue;
      const acertos = ps.filter((p) => pedido.has(p)).length;
      const nota = acertos / ps.length - Math.max(0, pedido.size - acertos - 2) * 0.1;
      if (acertos >= Math.min(2, ps.length) && nota >= 0.75 && (!melhor || nota > melhor.nota)) melhor = { e, nota };
    }
  }
  return melhor?.e ?? null;
}

const PONTOS_FORTE = 3;
const PONTOS_FRACO = 1;

// O tema que melhor responde o pedido, ou null. Exige ao menos um padrão forte.
export function temaDoPedido(t) {
  let melhor = null;
  for (const tema of TEMAS) {
    const fortes = tema.fortes.filter((p) => p.test(t)).length;
    if (!fortes) continue;
    const pontos = fortes * PONTOS_FORTE + tema.fracos.filter((p) => p.test(t)).length * PONTOS_FRACO;
    if (!melhor || pontos > melhor.pontos) melhor = { tema, pontos };
  }
  return melhor?.tema ?? null;
}
