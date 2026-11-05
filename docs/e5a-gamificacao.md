# E5a Gamificação · checklist manual

Antes de começar, reinicie o DEVHUB para carregar o código novo.

## Primeira vez

- [ ] A barra do topo mostra o chip de nível (NV, número e patente). Clicar nele abre o Perfil.
- [ ] No Perfil, o mapa mostra o último ano inteiro e o total é 0 XP.
- [ ] O histórico antigo dos projetos não deu XP.

## XP

- [ ] Fazer um commit em um projeto real fora do DEVHUB e clicar em Sincronizar. O commit aparece em Eventos recentes com `+10 XP`.
- [ ] Concluir uma missão. A notificação aparece e o XP sobe.
- [ ] Mover a missão para fora de Feito e de volta. O XP não muda.
- [ ] Um commit de outro autor não dá XP.
- [ ] Adicionar o outro email em Configurações > Perfil e sincronizar. O commit passa a contar só se for posterior ao início da contagem.
- [ ] Passar do teto diário. Os eventos extras mostram "teto diário".

## Mapa de atividade

- [ ] Tab entra no mapa em uma única célula. As setas movem o foco (esquerda e direita pulam uma semana).
- [ ] A linha de resumo muda com o mouse e com o foco.
- [ ] O foco amarelo é visível.

## Deploy e erros

- [ ] Um deploy de produção pronto (`READY`) em um projeto com Vercel dá `+30 XP` em Eventos recentes depois de Sincronizar.
- [ ] Um projeto com erro de leitura (por exemplo, uma pasta com git de outro usuário do Windows) aparece no Perfil com texto em português e sem comando git. Os outros projetos continuam sendo lidos.
- [ ] Com o servidor desligado, o chip e o Perfil continuam na tela e o Perfil mostra "Sem conexão com o DEVHUB.". Ao religar, a mensagem some sozinha.

## Persistência

- [ ] Reiniciar o DEVHUB. Nível, XP, conquistas e mapa continuam iguais.
- [ ] Com o DEVHUB aberto no navegador, desligar o servidor, fazer commits suficientes para subir de nível e religar. Sem recarregar a página, o chip e o Perfil mostram o nível novo.
