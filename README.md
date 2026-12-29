# Cotador de Planos

Monta cotações por faixa etária e gera uma imagem de proposta por plano para enviar pelo WhatsApp. Roda num computador ou servidor Windows, com login para cada pessoa, e as propostas podem ser abertas pelo cliente num link.

## Como usar

1. Dê dois cliques em **`iniciar.bat`**. Ele instala o que faltar, inclusive o Node.js, e pode levar alguns minutos na primeira vez. Se o Windows pedir permissão, clique em Sim. Depois, o cotador abre sozinho no navegador.
2. Deixe a janela preta aberta enquanto usa o cotador. Para encerrar, feche essa janela.

### Quando o cotador cai

Se o sistema parar por um erro, ele liga de novo sozinho: espera 2 segundos na primeira queda e até 1 minuto quando as quedas se repetem. Quem estava usando continua com o login aberto: as sessões ficam guardadas no banco (só um resumo do código de cada uma), com os mesmos prazos de 12 horas e de 5 horas sem uso.

Tudo o que aparece na janela preta fica também na pasta `logs`, um arquivo por dia, por 30 dias. Uma queda aparece como **ERRO GRAVE**, com o motivo. Os arquivos podem ter logins de usuários: não publique.

### Ligar junto com o Windows (servidor)

Para o cotador ligar sozinho quando o servidor reinicia, sem ninguém entrar no Windows, clique com o botão direito em **`iniciar-com-windows.bat`** e escolha **Executar como administrador**. O Windows pede a senha do usuário e cria a tarefa **Cotador de Planos**. Feche a janela preta, se estiver aberta, e reinicie o servidor. Desse jeito o cotador roda sem janela: para parar ou ligar, use o **Agendador de Tarefas** do Windows. Se a senha do Windows mudar, execute o arquivo de novo. Para desfazer, rode `iniciar-com-windows.bat remover` como administrador.

A Evolution (`evolution.bat`), que envia o WhatsApp, é outro programa e não entra nessa tarefa.

Se o Node.js não puder ser instalado automaticamente, baixe a versão LTS em https://nodejs.org e abra o `iniciar.bat` de novo.

Nos planos de pessoa física por adesão, ao selecionar o plano na **Nova cotação** abre uma janela para escolher a **administradora** e a **entidade** do titular, e só depois aparecem os valores. Planos com o mesmo nome viram um cartão só, cada um com a sua tabela de preço: pode ser uma tabela por administradora ou, na mesma administradora, uma por entidade (como a Unimed BH da Qualicorp, com uma tabela para cada uma das 16 entidades). Na janela, escolher a entidade escolhe a tabela dela. A escolha fica salva com a cotação e define o preço, mas não aparece na mensagem, na imagem nem no link. Cada plano guarda a administradora e as entidades (uma por linha, `SIGLA – público`) em **Tabelas de Valores**.

Em **Configurações > Meus dados**, preencha seu nome, telefone e corretora. Eles aparecem na imagem e na mensagem.

O **manual de uso** abre como uma tela do sistema pelo ícone **?** no topo do menu, ao lado do cadeado. O conteúdo fica em `public/manual.html` (só para quem entrou no sistema). As imagens ficam em `public/img/manual/` e usam só clientes fictícios, nunca dados reais. Ao mudar uma tela, atualize o manual e a imagem dela junto.

## Atualizar o sistema

Com o login de administrador, em **Configurações > Atualizar sistema**, clique em **Atualizar agora**. O cotador baixa a versão nova do GitHub e reinicia sozinho, desde que tenha sido aberto pelo `iniciar.bat`. Quando ele volta, a tela recarrega com a versão nova: o navegador sempre confere com o servidor as telas e os scripts, então não precisa limpar o cache.

**Aviso no celular se o site cair:** fora do ar, o cotador não tem como avisar. O endereço `/saude` (sem login, responde só `ok` com 200, ou 503 se o banco não responder) serve para um serviço de fora conferir a cada poucos minutos, como o UptimeRobot; o passo a passo está na mesma tela. Quando o cotador volta de uma parada de mais de 3 minutos (`PARADA_MINIMA` em `server/paradas.js`), os administradores recebem um aviso com o horário em que ele ficou fora. Só vale com `PUBLIC_URL` preenchido.

**Muse IA (API de leitura):** em **Configurações > Muse IA**, cada login gera a própria chave para o Muse, o assistente da Meta, consultar o sistema. A chave traz só os leads que o login vê em Leads Instagram e em Leads Site, inclusive a do administrador: os do Instagram dos outros vendedores não entram. O acesso é a tela "Muse IA" em **Usuários**: sem ela, ou com o login desativado, a chave para na hora. São duas rotas, na porta da internet e só com o cabeçalho `Authorization: Bearer <chave>`: `GET /integracao/v1/novas?depois=` (leads novos do site e do Instagram; o campo `proxima` de uma resposta é o `depois` da busca seguinte) e `GET /integracao/v1/resumo?dia=hoje` (também `ontem` ou uma data). Nada é alterado por elas, e nome, telefone e idades dos clientes não vão na resposta, nem as cotações dos vendedores. O banco guarda só o hash da chave. O código fica em `server/integracao.js`.

**Voltar a versão:** se a atualização der problema, o botão **Voltar versão**, na mesma tela, volta para a versão de antes dela (só a última, e só as feitas pelo botão). Os dados não mudam, a não ser que a atualização tenha mudado o banco de um jeito que a versão anterior não entende: aí a tela avisa, e eles voltam para a cópia de antes da atualização. Nos dois casos, uma cópia dos dados de agora fica guardada. Se o cotador nem abrir, feche a janela dele no servidor e abra o `voltar-versao.bat`. Para quem programa: migração que apaga ou muda o sentido do que já existia precisa atualizar o `ULTIMA_MUDANCA_SEM_VOLTA`, em `server/db.js`.

## Login

Cada pessoa entra com o próprio login e, em **Configurações**, preenche os próprios dados e altera a própria senha. O administrador também vê usuários, backup e a atualização do sistema. As senhas ficam no banco só como hash. As páginas das propostas continuam abrindo sem login para o cliente.

Cada login é de uso individual: quando alguém entra com um login que já está em uso, o acesso anterior é encerrado na hora. Quem caiu volta para a tela de login, que explica o motivo.

O primeiro administrador é criado a partir do arquivo `.env`, que não vai para o GitHub:

```
LOGIN_USUARIO=seu_login
LOGIN_SENHA=sua_senha
```

Depois disso, a senha é alterada em **Configurações**, e mudar o `.env` não muda mais a senha.

Se o administrador esquecer a senha, coloque a nova senha em `LOGIN_SENHA`, acrescente `LOGIN_REDEFINIR_SENHA=1` ao `.env` e reinicie o cotador. Depois de entrar, apague a linha `LOGIN_REDEFINIR_SENHA`, senão a senha volta para a do `.env` a cada reinício.

### Fim automático da sessão

Quem decide se a sessão vale é o servidor (`server/login.js`). A tela (`public/js/sessao.js`) só avisa e leva ao login.

- **Navegador fechado:** o cookie da sessão não tem validade fixa, então o navegador o apaga ao fechar.
- **Aba fechada:** ao fechar, a aba avisa o servidor. Se em 20 segundos nenhuma outra aba aberta der sinal, a sessão cai. Ao recarregar a página, a sessão continua.
- **Sem sinal de nenhuma aba por 30 minutos** (aviso perdido, navegador travado, celular com o navegador parado), a sessão cai. Cada aba aberta dá sinal a cada minuto, mesmo escondida.
- **Inatividade:** depois de 5 horas sem uso (cliques, digitação, troca de tela, pesquisa), a sessão cai. As conferências automáticas da tela não contam como uso. O aviso aparece 5 minutos antes, com contagem regressiva e o botão **Continuar conectado**. O uso em qualquer aba renova a sessão em todas.
- **Limite absoluto:** 12 horas, mesmo com uso contínuo.

Depois do fim, a API responde 401, as telas voltam ao login e a tela de login explica o motivo. Reiniciar o cotador também encerra todas as sessões.

### Acesso às telas

Em **Configurações > Usuários** (a lista mostra o nome e pagina de 10 em 10), o administrador escolhe, para cada usuário e cada tela (Nova Cotação, Estudo de Troca, Tabelas de Valores, Documentos, Histórico, Aceites e Contratos Vendidos), entre **Sem acesso**, **Visualização** e **Edição**. O administrador sempre tem acesso a tudo. Quem só visualiza a Nova Cotação pode simular, mas não envia nem salva.

No **Histórico**, cada usuário vê e altera só as próprias cotações, inclusive o administrador. O backup guarda as cotações de todos.

Usuários não são excluídos: o administrador **desativa** quem não deve mais entrar. O login fica bloqueado, e as cotações, os contratos vendidos e os documentos dos clientes continuam guardados. **Ativar** devolve o acesso com tudo como estava.

### Mensalidades

Em **Configurações > Mensalidades**, o administrador controla a cobrança mensal de uso do sistema de cada corretor (todo login com o perfil Usuário; o administrador não paga). O pagamento é marcado à mão, sem integração com banco ou boleto.

- **Busca e situação:** a tela mostra o previsto por mês, o recebido e o que falta receber no mês e o total em atraso. Clicar num desses números filtra a lista pelos corretores daquela conta. Os cards (Atrasado, Vence em breve, Em dia, Sem cobrança e Bloqueado, quando houver) também filtram, e a busca acha o corretor pelo nome, login, e-mail ou telefone. O menu mostra quantos corretores estão atrasados. A coluna **Última cobrança** mostra o mês mais recente e se está pago, em aberto ou atrasado.
- **Programar a cobrança:** valor por mês, dia do vencimento (de 1 a 28, para existir em todo mês) e o primeiro mês cobrado. Os meses são criados sozinhos, do primeiro mês até o atual, e o do mês seguinte aparece 7 dias antes de vencer. Mudar o valor ou o dia vale para os meses que ainda não venceram; os pagos e os atrasados ficam como estavam. Desmarcar **Cobrança ativa** pausa: não cria meses novos e não bloqueia. Antes de salvar, a janela mostra a prévia (valor, dia e os próximos vencimentos).
- **Pagamento:** em cada mês, **Marcar como pago** com a data e a forma (Pix, transferência, dinheiro, boleto, cartão ou outra), **Desfazer pagamento** e **Dispensar** (o mês fica na lista sem ser cobrado, como numa cortesia).
- **Cobrar pelo WhatsApp:** abre a conversa com o corretor e um texto pronto com os meses atrasados e os que vencem nos próximos 7 dias.
- **Bloqueio por atraso:** com **Bloquear o login com atraso de** preenchido (de 1 a 90 dias; 0 desliga), quem tiver um mês atrasado há mais dias que isso tem o login desativado, e a sessão aberta cai. Quando o atraso é pago, o mês é dispensado, a cobrança é pausada ou o bloqueio é desligado, o login volta sozinho. Quem o administrador desativou à mão em **Usuários** continua desativado, e um login bloqueado pelo atraso só é reativado pela tela Mensalidades. A conferência roda ao abrir o cotador, de hora em hora e a cada mudança na tela.

- **Régua de cobrança:** lembretes automáticos de cada mês em aberto, alguns dias antes do vencimento (padrão 5), no dia e alguns dias depois (padrão 3), de segunda a sexta (menos feriados nacionais e Carnaval), das 9h às 18h. Saem pelo WhatsApp de quem salvou a régua (a mesma conexão da tela Resgate, pela Evolution API) e pelo e-mail do servidor (SMTP do .env), uma vez só por mês, etapa e canal; o aviso de atraso só sai nos 7 dias seguintes ao prazo, para ligar a régua não disparar avisos de dívidas antigas. Um texto de **Como pagar** (ex.: chave Pix) vai no fim de cada lembrete. O bloqueio por atraso fica no mesmo bloco. Começa sem canal marcado: nada sai até o administrador escolher.
- **Registro de alterações:** cada corretor tem a lista de quem programou ou mudou a cobrança, marcou ou desfez um pagamento, dispensou um mês, e quando. O bloqueio e a liberação automáticos aparecem como feitos pelo Sistema. Os meses e o registro abrem numa janela, pelo ícone do olho.

As mensalidades e o registro ficam no banco e entram no backup.

### Recuperar a senha por e-mail

Cada usuário tem um e-mail, e a tela de login oferece **Esqueci minha senha**. O link enviado vale por uma hora e uma única vez. Para funcionar, preencha os dados do servidor de e-mail no `.env` e reinicie o cotador:

```
SMTP_HOST=smtp.seu-provedor.com
SMTP_PORTA=587
SMTP_USUARIO=seu_usuario
SMTP_SENHA=sua_senha
SMTP_REMETENTE=cotador@seu-dominio.com
```

O endereço do link vem de `PUBLIC_URL`, que também precisa estar preenchido: sem ele, a recuperação fica desligada. Quem já existia antes desta função precisa preencher o e-mail em **Configurações > Meus dados**, ou pedir ao administrador.

## Links das propostas

As páginas das propostas ficam abertas para a internet na porta 9090. Execute o `iniciar.bat` como administrador na primeira vez, para ele liberar a porta no firewall do Windows, e preencha no `.env` o endereço público, como `PUBLIC_URL=http://IP_DA_MAQUINA:9090`. A tela do cotador também abre nessa porta, sempre com login. Use uma senha forte e, se possível, um domínio com HTTPS: sem HTTPS, a senha e os dados trafegam sem criptografia.

A mensagem enviada não traz link: vai o texto e a imagem da proposta. O botão **Copiar link** cria a página de cada plano escolhido, com o botão de aceite, e copia o endereço para você enviar ao cliente.

**Sem `PUBLIC_URL`, o link é local:** ele só abre no próprio computador do cotador, e o cliente não consegue abri-lo. A imagem da proposta mostra a mesma página do link, na tela de computador, com a primeira situação de carência. O botão de aceite e o seletor da imagem são só desenho: para aceitar ou trocar a situação, o cliente precisa do link.

A página guarda os valores do momento em que o link foi criado. Mudar o plano depois não altera o que já foi gerado, mas, se o preço mudar ou o plano for excluído, a proposta ainda não aceita deixa de ter o botão de aceite e mostra um aviso para o cliente pedir a atualizada. Reenviar a cotação cria outro link, com o preço do dia.

### Aceite da proposta

A página da proposta tem o botão **Aceitar proposta**: o cliente escolhe a acomodação, informa o WhatsApp da cotação e confirma. O link só é criado com o telefone do cliente. Depois disso:

- A página avisa o cliente que ele receberá a lista de documentos necessários para a contratação, e oferece o botão **Falar com o corretor no WhatsApp**.
- O aceite aparece na tela **Aceites**. O botão **Pedir documentos no WhatsApp** mostra os documentos do plano: desmarque o que não quer pedir, e a conversa abre com a mensagem pronta e o link de envio.
- A cotação ligada ao link passa de Enviada para **Em Negociação**.
- Ficam guardados a data, o telefone informado, o endereço de internet, o aparelho e o resumo SHA-256 da proposta. Eles aparecem em **Documentos do cliente**, na tela Aceites. Quem errar o telefone 5 vezes espera 1 minuto, sem travar o cliente em outro endereço.

### Envio de documentos pelo cliente

Depois de aceitar, o cliente vê na própria proposta o botão **Enviar documentos**. O endereço é o da proposta com `/documentos` no fim.

- **Login pelo telefone:** o cliente informa o número de WhatsApp da proposta, com DDD. Vale com ou sem o nono dígito. Nas propostas antigas, criadas sem número, vale o telefone informado no aceite. Cinco números errados bloqueiam a entrada por um minuto, só para o endereço que errou.
- **Envio aos poucos:** a página lista os documentos do plano aceito e aceita foto ou PDF de até 20 MB, vários por documento, até 60 arquivos e 200 MB por proposta. Com menos de 500 MB livres no disco, o servidor para de receber arquivos. Cada arquivo é guardado assim que chega: o cliente pode parar e voltar depois pelo mesmo link, em qualquer aparelho, informando o telefone. O acesso dura 30 dias em cada aparelho.
- **Fotos grandes:** são reduzidas no próprio celular antes de subir, para o envio ser rápido.
- **Concluir:** ao terminar, o cliente toca em **Concluir envio**. Ele pode concluir com documentos faltando e também reabrir para trocar ou acrescentar algum.
- **Para o corretor:** a tela **Aceites** mostra quantos documentos chegaram e, em **Documentos do cliente**, cada arquivo para abrir ou baixar. **Copiar link de envio** copia o endereço para mandar ao cliente.
- **Privacidade:** os arquivos ficam na pasta `dados\documentos`, sem endereço próprio, e entram no backup. Pela internet, o cliente vê só o nome dos arquivos que enviou e pode removê-los; o conteúdo só abre dentro do cotador, com login. O aceite excluído fica 30 dias na Lixeira, com os documentos; depois, saem de vez.

O aceite registra o interesse do cliente, mas não substitui a assinatura do contrato com a operadora.

## Estudo de Troca de Plano

A tela **Estudo de Troca** compara o plano que o cliente tem hoje com o novo e gera uma imagem (PNG) ou um PDF para enviar pelo WhatsApp. São três modelos: **Comparativo** (em pé, item por item), **Horizontal** (deitado, em uma tela) e **Impacto** (em pé, com a diferença de preço em destaque). O PDF dos modelos em pé sai em folhas A4; o do horizontal, em uma página só.

- **Dados:** o corretor digita os dois planos ou puxa o novo do cadastro (valor pelas idades, com o IOF quando há; a taxa associativa não é somada, e a tela avisa). Só a operadora e a mensalidade de cada plano são obrigatórias.
- **Hospitais do plano novo:** vêm da rede do plano cadastrado, na cidade do cadastro. Com os dados digitados, ou com o cadastro sem rede, o estudo sai sem hospitais, e a tela avisa no segundo caso.
- **Conta de 12 meses:** usa os valores de hoje, sem reajustes, e o rodapé da imagem diz isso.
- **Textos:** mudam com o resultado. O estudo só fala em economia quando ela existe, e tudo o que piora com a troca aparece em **Para ficar de olho**.
- **Código:** as contas e os textos ficam em `public/js/estudo-conta.js`, usado pela tela e pelo servidor; os modelos, em `server/estudo-html.js`.
- **Nada fica salvo:** os dados do cliente servem só para montar a imagem.
- **Acesso:** a permissão da tela começa igual à da Nova Cotação de cada usuário. Quem só visualiza vê a prévia, mas não copia, baixa nem envia.

## Documentos

Na tela **Documentos**, escolha o plano na lista para cadastrar ou excluir os documentos dele. Nos planos com várias opções (ex.: AMIL OURO 30%, 40%, MEI, PARCIAL), escolha em qual opção cadastrar. Marque os documentos que quer pedir e copie a mensagem pronta para o WhatsApp.

## Contratos Vendidos

Cadastre cada venda com o nome e o telefone do cliente, o plano contratado, o valor e a data de ativação. A partir da data de ativação, até você marcar **Contato feito**, o sistema avisa que é preciso falar com o cliente: um número na tela, uma faixa no topo e um aviso ao abrir o cotador. O botão **Mensagem no WhatsApp** abre um texto pronto, que pode ser editado antes de enviar. No topo, o **Mês de ativação** escolhe o mês dos cards e da grade; clicar num card mostra só os contratos daquela situação.

A venda também entra pelo **Histórico**: ao mudar a situação de uma cotação para **Vendida**, abre uma janela com o plano e a acomodação cotados (o valor vem da cotação e pode ser ajustado), a data de ativação, o nome, o telefone e o e-mail. Ao clicar em **Cadastrar venda**, a cotação fica como Vendida e o contrato entra em Contratos Vendidos. Cancelar volta a situação de antes. Tirar a cotação de Vendida depois (Em Negociação, Enviada ou Negativa) tira de Contratos Vendidos o contrato que ela gerou, com os documentos dele; contratos vindos do Aceites ou cadastrados direto na tela ficam. A **maleta** na linha do cliente faz o mesmo pela última cotação; ela fica em destaque quando o cliente já está como Vendida e ainda não tem contrato. Cada cliente entra uma vez só: com um contrato do mesmo telefone (ou o contrato que uma cotação dele gerou), a maleta fica marcada e trocar para Vendida só muda a situação. Pelo **Aceites**, a venda continua entrando com os documentos do cliente.

Em **Documentos**, cada contrato guarda os arquivos que o cliente enviou (PDF, JPG, PNG ou WebP), até 120 por contrato ou 400 MB. As fotos são reduzidas antes do envio. Os arquivos ficam na pasta `dados\documentos`, com nomes em código: entram no backup e não têm link público. Cada usuário vê só os contratos que cadastrou, inclusive o administrador. Excluir um contrato apaga também os documentos dele.

## Resgate

A tela **Resgate** junta, sozinha, os clientes que estão sem cotar há mais dias que o escolhido e que não fecharam (nenhuma cotação Vendida e nenhum contrato com o mesmo telefone). Quem está como **Negativa** no Histórico (a situação da última cotação) também fica de fora. Se a cotação for excluída do Histórico, o cliente sai do resgate, a não ser que a mensagem já tenha sido enviada. Cada corretor define os dias no topo da tela (de 0 a 730; o padrão é 90; com 0, quem cotou e não fechou entra na hora, o que serve para testar o envio): ao mudar, a fila é refeita na hora. Cada cliente recebe **uma vez só** uma mensagem no WhatsApp de quem fez a cotação, sem ninguém precisar clicar em enviar. Cada vendedor conecta o próprio número na tela, lendo um QR Code com o celular, e pode ajustar o texto, desligar o envio, tirar um cliente da fila ou colocá-lo de volta.

Para o número não ser bloqueado pelo WhatsApp, as mensagens saem de segunda a sexta (menos os feriados nacionais, a Sexta-feira Santa e a segunda e a terça de Carnaval), das 9h às 18h (horário de Brasília), até 30 por dia por vendedor e com 2 a 5 minutos entre uma e outra. Cada vendedor pode mudar, na própria tela, quantas mensagens saem por dia (de 1 a 200) e o intervalo mínimo e máximo entre elas (de 1 a 120 minutos; cada espera é sorteada nessa faixa). Se o número do cliente não tiver WhatsApp, ele fica como **Não enviada**; outras falhas são tentadas mais 2 vezes. Quando o WhatsApp não confirma se a mensagem saiu (a resposta demorou ou o sistema parou no meio do envio), o cliente fica em **Conferir envio** e o sistema confere sozinho (de 3 a 10 minutos depois) se a Evolution registrou a mensagem: se registrou, fica como enviada; se não, volta para a fila uma vez. Na segunda, ou se a Evolution não guarda as mensagens (`DATABASE_SAVE_DATA_NEW_MESSAGE=true`, o padrão), o vendedor olha a conversa e marca como enviada ou devolve para a fila. Na cobrança das mensalidades vale o mesmo: o lembrete sem confirmação fica no registro do corretor e não é repetido.

O envio usa a [Evolution API](https://github.com/evolution-foundation/evolution-api), que roda na própria VPS. Ela não é oficial do WhatsApp: use com moderação. Sem a Evolution, a lista continua sendo montada, mas nada é enviado. A régua de cobrança das mensalidades usa a mesma conexão.

## Base de Clientes

A tela **Base de Clientes**, que começa liberada só para administradores (os outros usuários são liberados na tela de usuários), guarda clientes cadastrados à mão (nome e telefone) e manda para eles uma mensagem automática. Cada login tem a própria base e envia pelo próprio WhatsApp, na mesma conexão do Resgate. **Importar planilha** cadastra vários de uma vez, de um .xlsx ou .csv com as colunas Nome e Telefone (um cliente por telefone; quem já está na base é atualizado, reconhecido pelo telefone ou pelo nome completo, sem mudar a situação do envio). O envio começa desligado e só liga com uma mensagem salva. Quem recebe e não cota recebe de novo depois de 6 meses (ajustável nas Regras de envio; 0 não repete); **Enviar de novo para todos** devolve à fila quem recebeu e não cotou. A coluna **Resultado** (`server/resultado-clientes.js`) cruza o envio com as cotações e os contratos do próprio login, pelo telefone, em até 30 dias (ajustável nas Regras de envio); os de outros logins não entram, por causa da LGPD. Quem cotou, comprou ou tem cotação aberta não recebe mensagens desta tela. Os dias, os horários e as tentativas são os do Resgate, com limite por dia e intervalo próprios; com as duas filas cheias, elas se revezam.

### Evolution API sem Docker (Windows)

Use a versão **2.3.7**, a estável mais recente no [repositório oficial](https://github.com/evolution-foundation/evolution-api/releases) quando este passo a passo foi escrito. Não use as versões 2.4.0-rc: são de teste e pedem ativação de licença.

**Jeito automático (recomendado):**

1. Na pasta do cotador, clique com o botão direito no **`instalar-evolution.bat`** e escolha **Executar como administrador**. Ele instala o Git e o PostgreSQL (pelo winget), cria o usuário e o banco `evolution` com senha aleatória, baixa a Evolution 2.3.7 em `C:evolution-api`, grava a configuração, instala as dependências, prepara o banco e monta tudo. Leva uns 10 minutos. Para outra pasta: `instalar-evolution.bat D:evolution-api`.
2. No fim, ele mostra as duas linhas `EVOLUTION_URL` e `EVOLUTION_API_KEY`: copie para o `.env` do cotador.
3. Abra o **`evolution.bat`** (como administrador na primeira vez) e reinicie o cotador, como nos passos 6 a 8 abaixo.

Se algo falhar no meio, corrija o que a mensagem pedir e rode o instalador de novo: o que já está pronto é aproveitado, e a chave e a senha do banco continuam as mesmas. A senha do administrador do PostgreSQL instalado por ele fica em `C:evolution-api.senha-postgres`. Se o PostgreSQL já estava instalado, ele pergunta essa senha.

**Passo a passo à mão** (o mesmo que o instalador faz), no PowerShell aberto como administrador:

1. **Programas.** O Node.js já vem com o cotador (a Evolution pede o 20 ou mais novo). Instale também:
   - o Git: `winget install --id Git.Git -e`;
   - o PostgreSQL, o banco da Evolution: baixe o instalador em https://www.postgresql.org/download/windows/ e, na instalação, anote a senha do usuário `postgres`.
2. **Banco.** Crie o usuário e o banco da Evolution (troque a senha; se a pasta do PostgreSQL não for a 16, ajuste o número):

   ```powershell
   & "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -c "CREATE USER evolution WITH PASSWORD 'troque-esta-senha';"
   & "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -c "CREATE DATABASE evolution OWNER evolution;"
   ```
3. **Baixar e instalar** na pasta `C:\evolution-api`:

   ```powershell
   git clone --branch 2.3.7 --depth 1 https://github.com/evolution-foundation/evolution-api.git C:\evolution-api
   cd C:\evolution-api
   npm install
   copy .env.example .env
   ```
4. **Configurar.** No arquivo `C:\evolution-api\.env`, mude estas linhas (as outras podem ficar como estão):

   ```
   SERVER_URL=http://127.0.0.1:8080
   AUTHENTICATION_API_KEY=troque-por-uma-chave-longa
   DATABASE_PROVIDER=postgresql
   DATABASE_CONNECTION_URI='postgresql://evolution:troque-esta-senha@localhost:5432/evolution?schema=evolution_api'
   CACHE_REDIS_ENABLED=false
   CACHE_LOCAL_ENABLED=true
   TELEMETRY_ENABLED=false
   ```

   A chave é uma senha que só o cotador e a Evolution conhecem: use uma longa e aleatória. Sem Redis, o cache fica na memória, o que basta para poucos números.
5. **Preparar o banco e montar a Evolution**, ainda em `C:\evolution-api`:

   ```powershell
   npm run db:generate
   npm run db:deploy:win
   npm run build
   ```
6. **Ligar.** Abra o **`evolution.bat`** da pasta do cotador, como administrador na primeira vez: ele fecha a porta 8080 no firewall do Windows, para a Evolution não ser aberta pela internet (o cotador fala com ela pelo próprio servidor). A janela precisa ficar aberta, como a do cotador; se a Evolution cair, ela volta sozinha em 10 segundos. Se a pasta não for `C:\evolution-api`, passe o caminho: `evolution.bat D:\evolution-api`. Para a Evolution subir junto com o Windows, coloque um atalho do `evolution.bat` no mesmo lugar onde está o do `iniciar.bat` (por exemplo, a pasta que abre com `shell:startup`).
7. **Ligar ao cotador.** No `.env` do cotador, coloque o endereço e a mesma chave do passo 4:

   ```
   EVOLUTION_URL=http://127.0.0.1:8080
   EVOLUTION_API_KEY=troque-por-uma-chave-longa
   ```
8. **Reiniciar o cotador.** Feche a janela do cotador e abra o `iniciar.bat` de novo. Cada vendedor abre **Resgate** e clica em **Conectar meu WhatsApp**.

**Atualizar a Evolution depois:** feche a janela do `evolution.bat` e, em `C:\evolution-api`, rode `git fetch --tags`, `git checkout NOVA_VERSAO` (a versão estável nova do repositório oficial), `npm install`, `npm run db:generate`, `npm run db:deploy:win` e `npm run build`. Depois abra o `evolution.bat` de novo. Os números conectados ficam guardados e não precisam ler o QR Code outra vez.

<details>
<summary>Com Docker (alternativa)</summary>

Se a VPS tiver Docker, a Evolution pode subir com este `docker-compose.yml` (troque as duas senhas e confira a tag da imagem no Docker Hub, `evoapicloud/evolution-api`). A porta fica presa ao `127.0.0.1`. Depois, siga os passos 7 e 8 acima.

```yaml
services:
  evolution:
    image: evoapicloud/evolution-api:v2.3.7
    restart: always
    ports: ["127.0.0.1:8080:8080"]
    environment:
      SERVER_URL: http://127.0.0.1:8080
      AUTHENTICATION_API_KEY: troque-por-uma-chave-longa
      DATABASE_ENABLED: "true"
      DATABASE_PROVIDER: postgresql
      DATABASE_CONNECTION_URI: postgresql://evolution:troque-esta-senha@postgres:5432/evolution
      CACHE_REDIS_ENABLED: "false"
      CACHE_LOCAL_ENABLED: "true"
    volumes: ["evolution_instances:/evolution/instances"]
    depends_on: [postgres]
  postgres:
    image: postgres:16
    restart: always
    environment:
      POSTGRES_USER: evolution
      POSTGRES_PASSWORD: troque-esta-senha
      POSTGRES_DB: evolution
    volumes: ["postgres_data:/var/lib/postgresql/data"]
volumes:
  evolution_instances:
  postgres_data:
```

</details>

## Leads Instagram

O vendedor gera um link para cada post e publica por conta própria no Instagram. O link
abre só o formulário de cotação, sem o resto da página do site. Ao gerar o link, ele escolhe se o
formulário é para pessoa física, para CNPJ ou para os dois (aí o formulário pergunta). Com o pedido enviado, a página se fecha sozinha onde o navegador deixa; onde não deixa, avisa como sair. No pedido de empresa, o cliente pode informar o CNPJ (opcional), que aparece nos dados do lead. Quem pede cotação pelo link vira lead
desse vendedor, e só ele vê. Cada link mostra as **visitas** (aparelhos em que o formulário abriu, uma vez cada um), quantos **começaram** a preencher, os leads e as vendas. Quem está com o sistema aberto no navegador também conta; robôs não. Todo lead soma a visita e o preenchimento dele, uma vez por aparelho, e nada sobre a pessoa é guardado. O filtro **Mês** mostra o que cada link trouxe naquele mês (o lead conta no mês em que chegou, e a venda, no mês do lead dela), com o total de todos os links. A contagem anterior, com repetições, fica na dica do número de visitas. Também há um link fixo para a bio de cada um, com o nome dele (`/?p=diego-araujo`). O nome fica reservado mesmo depois de o vendedor ser excluído: outro com o mesmo nome recebe `-2`.

Na internet lenta, a primeira pergunta já aparece e pode ser respondida, e o botão só liga quando o formulário está pronto: tocar antes não manda nada no endereço da página. Se em 8 segundos ele não carregar, aparece **Tentar de novo**.

As respostas do cliente ficam no navegador dele até o envio, por no máximo 24 horas (menos a autorização de contato): se a página fechar, ele continua de onde parou. Na página do site, o voltar leva à pergunta anterior pelo histórico; depois do envio, um toque só sai da página. No link do Instagram isso não é possível junto com o fechamento sozinho, porque o navegador só deixa fechar a página que tem uma entrada no histórico; lá, o voltar é atendido pelo `CloseWatcher`, onde ele existe (Chrome do Android).

- **Onde as pessoas param** (ícone do gráfico, em cada link): quantos abriram, começaram, responderam cada pergunta e enviaram.
- **Pausar o link:** quem abre vê um aviso, e o endereço continua o mesmo para quando voltar. Quem já estava preenchendo tem 1 hora para enviar (`FOLGA_DA_PAUSA` em `server/publico.js`). Com a página fora do ar, o cliente vê "Voltamos em breve".
- **Pedido repetido:** o mesmo WhatsApp, para o mesmo vendedor e tipo de contratação, em até 30 dias, entra no lead que já existe (marca **2x**). Os dados à mostra não mudam, para ninguém trocar o lead de um cliente só por saber o telefone dele: a linha fica em destaque até quem atende abrir em **Ver**, e lá dá para usar os dados do pedido novo.
- **Telefone:** o mesmo WhatsApp com e sem o 9 é o mesmo cliente (DDD e os 8 últimos números). Em **Ver > Corrigir dados**, quem atende acerta o nome, o WhatsApp e a cidade; se já havia outro lead aberto com o número certo, os dois viram um. Na Nova Cotação aberta pelo lead, trocar o telefone oferece corrigir também no lead.
- **Link excluído:** vai para o filtro **Excluídos**, mas o endereço publicado continua funcionando e o lead continua do vendedor. De lá, dá para pausar ou restaurar.
- **Resultado por vendedor** (só o administrador, logo abaixo do link da bio): links, visitas, leads, leads sem atendimento, tempo médio até o primeiro atendimento (só conta das 8h às 20h, `HORARIO_DOS_LEADS` em `public/js/lead-regras.js`) e vendas de cada um, no total ou por mês. A venda do lead repassado conta para o link que o trouxe. As visitas por mês (tabela `posts_mes`) e o primeiro atendimento só existem a partir desta versão. Só números, nenhum dado de cliente. Baixar o Excel fica no registro de alterações.
- **Pedidos fora do normal** (`LIMITES` em `server/publico.js`): quem preenche o campo escondido da página, mais de 10 por hora do mesmo endereço, 30 para o mesmo vendedor ou 5 do mesmo WhatsApp não são recusados, ficam separados para conferir ou apagar. No IPv6, a rede (/64) conta como um endereço só. Cada vendedor, a página do site e os links que não existem têm contas próprias: um ataque a um não fecha os outros. Enquanto houver separados sem conferir, sai um aviso por dia (ou a cada 2 horas, se chegarem outros). Com mais de 5 por hora do mesmo endereço ou 10 para o mesmo vendedor (`perguntarPorEndereco` e `perguntarPorDestino`), a página pede uma conta simples ("Quanto é 8 + 5?"): quem acerta entra na lista normal, quem não responde fica separado para conferir.
- **Atendimento:** chamar no WhatsApp ou gerar a cotação passa o lead para Em atendimento. Sem atendimento por 30 minutos, quem atende recebe um aviso (uma vez por lead, das 8h às 20h); vale também para Leads Site e para quem pediu de novo. Sem atendimento por 24 horas (`HORAS_PARA_O_ADMIN`), o administrador recebe, uma vez por dia, quantos leads cada vendedor deixou parados. Anotação e motivo da perda são só dele; em Leads Site, a equipe vê. Lá, abrir o WhatsApp de um pedido que já está com outra pessoa mostra quem é e pergunta antes. Cotar um lead perdido tira a marca. A marca **Cliente** olha só os contratos e a base do próprio vendedor.
- **Vendedor sem acesso** (login desativado, excluído, sem o menu Leads Instagram ou só com visualização): os leads sem atendimento e os próximos pedidos pelos links dele vão para o administrador, em Leads Site, com a marca **Instagram**. A equipe não vê esses leads. Os já atendidos ficam guardados com o vendedor e voltam a aparecer com o acesso. Em Configurações > Usuários > Mais ações, **Repassar leads** passa os que ainda podem virar venda para outro vendedor: chegam como novos, sem as anotações nem as cotações do anterior, e o administrador vê só as quantidades. Se o cliente repassado pedir de novo pelo link de antes em até 30 dias, o pedido vai para quem recebeu. A tela de usuários avisa antes. Quem tem leads atendidos não pode ser excluído.
- **LGPD:** cada pedido guarda a data e o texto da autorização. O pedido sem movimento há 12 meses (`MESES_DO_LEAD` em `public/js/lead-regras.js`) é apagado, no Leads Instagram e no Leads Site; as quantidades de cada link continuam. Lead excluído fica 30 dias na Lixeira. Em Configurações > Lixeira, o administrador apaga pelo telefone todos os leads de um cliente que pediu para sair, vendo só a quantidade.

## Financeiro

O menu **Financeiro** abre dois itens ao ser clicado. Quem não é administrador começa sem acesso: libere em **Configurações > Usuários**. Cada login vê e altera só as próprias corretoras, regras e comissões, inclusive o administrador. As corretoras de antes dessa separação ficam com o primeiro administrador que abrir o Financeiro.

- **Regras de pagamento:** a tela mostra a lista das corretoras. Clique numa corretora para abrir as regras dela, ou em **Nova regra** na linha para já cadastrar. No cadastro, dá para marcar vários planos: a mesma regra é criada para cada um. Cada regra tem o segmento (Pessoa física ou PME), a operadora, escolhida entre os planos cadastrados no sistema (Pessoa física mostra os planos PF; PME, os planos CNPJ), a **angariação** e até 4 parcelas. A angariação é só para Pessoa física. Tudo em % sobre a mensalidade: a angariação é paga no ato da venda e as parcelas uma por mês, a 1ª no mês da ativação, a 2ª no mês seguinte e assim por diante. Campo em branco vale zero. Para o administrador, em qualquer corretora, aparece também o **Vitalício (%)** (só ele cadastra ou altera): pago todo mês depois da última parcela preenchida, enquanto o contrato estiver ativo (ex.: 1ª parcela 50% e vitalício 1%). A conta mostra os meses vencidos e a previsão de 12 meses, contando o atual; a data em **Contrato cancelado em**, na calculadora, encerra os pagamentos.
- **Comissões:** lista os contratos de Contratos Vendidos com a mensalidade cadastrada. Escolha a regra direto na linha do contrato: a lista traz só as corretoras que têm regra para o plano dele. O detalhamento mostra cada pagamento previsto, com a data e o valor; o percentual e a data de cada linha podem ser alterados só para aquele contrato (Voltar ao da regra desfaz). O mês **Previsto para**, no topo (começa no mês atual), usa a data prevista de cada pagamento: os cards, a grade (com o valor do mês na coluna Comissão) e a lista mostram só os pagamentos daquele mês. Os cards mostram a **comissão prevista** (pagamentos do mês ainda com Pago = Não) e as **comissões recebidas** (os marcados como pagos na calculadora), além dos contratos sem regra. Clicar na comissão prevista ou nas recebidas abre a lista dos pagamentos, com o botão **Gerar Excel** (.xlsx).

**Importar relatório** (em Comissões) lê o relatório de pagamentos da corretora em Excel (.xlsx), .csv ou PDF com texto, no próprio navegador: o arquivo não é enviado nem guardado. É preciso uma linha de títulos com o nome do cliente (ou beneficiário) e a comissão; parcela, valor do boleto, data do pagamento, data de adesão e CPF do titular são usados quando existem. As pessoas da mesma família e parcela são somadas, o contrato é procurado pelo nome e nada é marcado antes da conferência. O valor e a data gravados são os do relatório.

Ao marcar um pagamento como **pago**, o percentual, a data, a mensalidade e o valor daquele momento ficam guardados no contrato: mudar ou excluir a regra, trocar a regra do contrato ou editar a mensalidade depois não altera o que já foi recebido. Para corrigir um pagamento pago, volte o Pago para Não, ajuste e marque de novo.

Excluir uma regra ou uma corretora deixa sem regra os contratos que a usavam; o que já foi pago continua registrado. Ao atualizar, as regras antigas (das tabelas importadas antes) que não são de um plano cadastrado são excluídas uma única vez.

### Publicação

Quando as páginas estiverem publicadas num domínio, coloque o endereço no `.env` e reinicie o cotador:

```
PUBLIC_URL=https://propostas.seudominio.com.br
```

Quem receber o link consegue ver o nome do cliente e os valores da proposta. Exponha na internet só a porta pública (9090): nela, as propostas abrem sem login, e a tela do cotador, o histórico e o backup sempre pedem login. A porta 3210 atende só o próprio computador.

**Proteções já ligadas** (`server/protecao.js` e `server/minificar.js`): os scripts e o estilo vão ao navegador minificados, sem comentários e sem source map (os arquivos do projeto não mudam; para investigar um erro, `COTADOR_SEM_MINIFICAR=1` no `.env`); cabeçalhos de segurança (CSP, X-Frame-Options, Permissions-Policy, nosniff e, pelo HTTPS, HSTS); envios vindos de outros sites são recusados; e a porta da internet aceita até 3.000 pedidos por minuto de cada endereço (240 envios). Atrás de um proxy na mesma máquina (Caddy, por exemplo), vale o endereço que ele informa no `X-Forwarded-For`; de qualquer outro lugar, esse cabeçalho é ignorado. No login, 5 senhas erradas fazem quem errou esperar 1 minuto, e o aparelho em que a pessoa já entrou (cookie `cotador_aparelho`) não trava com os erros dos outros. As senhas novas fáceis de adivinhar são recusadas (`server/senha-forte.js`). Essas camadas não substituem o HTTPS: publique sempre por um domínio com certificado.

## Leitura automática de tabelas (opcional)

Para o Claude ler o PDF ou a imagem de uma tabela nova, é preciso ter uma chave da API, criada em https://platform.claude.com. O uso da API é cobrado à parte.

1. Abra o arquivo **`.env`** na pasta do cotador com o Bloco de Notas. Ele é criado na primeira execução.
2. Coloque a chave depois do sinal de igual: `ANTHROPIC_API_KEY=sua-chave-aqui`
3. Salve o arquivo, feche a janela do cotador e abra o `iniciar.bat` de novo.

Sem a chave, todo o resto funciona normalmente, inclusive sem internet. Para atualizar valores, use o campo **Colar da planilha** no editor do plano.

## Lixeira, registro e avisos

- **Lixeira** (Configurações): cotações, aceites, contratos e leads excluídos ficam 30 dias com os documentos, só para quem é dono deles; os de Leads Site são de quem usa a tela. Para atender um pedido de exclusão do cliente (LGPD), o administrador apaga os leads pelo telefone, ali mesmo; cotações e contratos, cada vendedor apaga os seus, também da Lixeira.
- **Registro** (Configurações, só o administrador): quem cadastrou, alterou, excluiu ou restaurou, por 1 ano. O cliente aparece só com o primeiro nome e o final do telefone.
- **Avisos** (sino no alto do menu): aceite, documentos concluídos, lead (novo ou esperando atendimento, abrindo a tela já nele), contrato que faz aniversário nos próximos 30 dias e pedido para não receber mensagens, para o corretor; leads parados há mais de 24 horas, backup com falha, disco com menos de 2 GB e WhatsApp desconectado, para o administrador. Com o e-mail do servidor configurado no `.env`, vão também por e-mail. Ficam 60 dias. No computador, dá para ligar no próprio sino um aviso do navegador para quando chega lead e o sistema está em outra aba.
- **SAIR**: o cliente que responde só "SAIR" a uma mensagem automática sai das filas do Resgate e da Base de Clientes. O cotador lê as respostas pela Evolution API e não guarda a conversa. A frase que ensina isso no fim da mensagem vem desligada.

## Backup

Os planos, o histórico, os contratos vendidos e os documentos dos clientes ficam na pasta `dados`: os arquivos dos documentos em `dados\documentos`, as imagens enviadas em `dados\uploads` e o resto em `dados\cotador.db`.

- **Automático**: o cotador guarda sozinho, em `backups\automaticos`, uma cópia por dia (depois das 3h, ou ao abrir) e outra antes de cada atualização. Ficam as 7 cópias diárias mais novas, uma por semana das últimas 5 semanas e as 3 últimas de antes de atualizar; as mais antigas são apagadas. Um documento excluído no sistema some dessas cópias em cerca de 5 semanas. Se o backup falhar, a atualização pela tela não acontece, e o motivo aparece em **Configurações > Backup**. Para ter as cópias também fora do computador, preencha `BACKUP_PASTA_EXTRA` no `.env` com uma pasta que já exista (HD externo, rede ou a pasta sincronizada do Google Drive ou OneDrive) e reinicie. As cópias têm dados de clientes e não são criptografadas: use um lugar de acesso restrito. Para voltar uma cópia, use **Restaurar backup**.
- **Cópias feitas à mão** (as do `backup.bat`, as de antes de restaurar e as outras `cotador-*.db` da pasta `backups`): ficam para sempre, a não ser que o administrador escolha um prazo em **Configurações > Backup**. A tela mostra quantas são e quanto ocupam, e pede confirmação antes de apagar. Com o prazo, elas são conferidas uma vez por dia. Nada é apagado sem haver uma cópia automática guardada.
- **Configurações > Backup**: **Fazer backup** baixa um único arquivo com o banco, os documentos dos clientes e as imagens de `dados\uploads`, inclusive as fotos dos usuários. **Restaurar backup** troca os dados atuais pelos do arquivo e devolve as imagens dele. Antes de trocar, o cotador guarda uma cópia dos dados atuais em `backups`. Backups antigos, feitos sem as imagens, continuam funcionando e deixam as imagens atuais como estão.
- **`backup.bat`**: guarda em `backups` uma cópia com data e hora no nome, num arquivo só (banco, documentos e imagens). Para voltar, use **Restaurar backup**. Copiar só o arquivo `dados\cotador.db` não leva os documentos dos clientes.

## Para quem for mexer no código

```bash
npm install
```

```bash
npm test
```

As portas (`PORT`, padrão 3210, e `PORT_PUBLICA`, padrão 9090) e o modelo do Claude (`ANTHROPIC_MODEL`) ficam no `.env`. O `server/index.js` só liga e vigia; o sistema começa em `server/cotador.js`. A porta pública é atendida por `server/publico.js` e só entrega as páginas das propostas.
