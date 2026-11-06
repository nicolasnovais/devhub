# E6 Claude e Jarvis · checklist manual

Antes de começar, gere a interface com `npm run build` e reinicie o DEVHUB. O primeiro início nesta versão cria as tabelas de conversa.

## Console

- [ ] O app Claude abre pelo dock, sem o selo E6.
- [ ] Escolher um projeto e criar conversa funciona. "Abrir Claude aqui", no painel do projeto, também.
- [ ] Uma pergunta simples responde com texto aparecendo aos poucos.
- [ ] Pedir para ler um arquivo roda sem cartão de aprovação.
- [ ] Pedir para editar um arquivo abre o cartão com o caminho e a alteração. Negar deixa o arquivo igual.
- [ ] Aprovar altera o arquivo. "Aprovar nesta conversa" não pergunta de novo para edições nessa conversa.
- [ ] Pedir um comando abre o cartão com o comando completo, sem "Aprovar nesta conversa".
- [ ] Parar interrompe o turno, e a conversa aceita nova mensagem.
- [ ] Uma aprovação pendente gera notificação.
- [ ] Reiniciar o DEVHUB mantém as conversas, e o Claude lembra do assunto ao continuar.
- [ ] Depois de reiniciar, "Aprovar nesta conversa" vale de novo só depois de nova aprovação.

## Jarvis

- [ ] Em Configurações, a seção Voz vem desligada e mostra o aviso sobre o Google.
- [ ] Sem ligar, F8 mostra a orientação e o microfone não abre.
- [ ] Ligada, o microfone aparece no topo. O Chrome pede permissão na primeira vez.
- [ ] Segurar F8, dizer "abrir missões" e soltar abre o app.
- [ ] "Abrir projeto" com o nome de um projeto abre o espaço dele.
- [ ] "Qual meu nível", "quais minhas quests" e "como está o sistema" respondem em voz alta.
- [ ] Uma pergunta livre vai para o console, e a resposta é lida sem código.
- [ ] Uma ação que pede aprovação faz o Jarvis avisar. Dizer "aprovar" não aprova nada.
- [ ] "Parar" cala a voz e interrompe o turno.
- [ ] Desligar "Ler respostas em voz alta" deixa só o texto.
- [ ] Salvar a chave da ElevenLabs e clicar em Testar voz: a voz nova fala, e a chave não volta para a tela.
- [ ] Com a chave errada, Testar voz mostra "Chave da ElevenLabs recusada." e o Jarvis usa a voz do navegador.
- [ ] Dizer "parar" durante a fala corta a voz nova na hora.
- [ ] Os menus de seleção abrem com fundo escuro e texto legível.
- [ ] Sem internet, a faixa explica o motivo e o resto do DEVHUB segue normal.
