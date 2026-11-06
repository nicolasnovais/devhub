# E5b Progressão · checklist manual

Antes de começar, gere a interface com `npm run build` e reinicie o DEVHUB. O primeiro início nesta versão migra a tabela de XP. Se a tela falhar depois disso, avise antes de voltar de branch.

## Ícone

- [ ] O atalho DEVHUB da Área de Trabalho mostra o núcleo amarelo e ciano.
- [ ] A janela do DEVHUB e a barra de tarefas mostram o mesmo ícone.

## Perfil

- [ ] Sincronizar aparece no topo do Perfil, sem rolagem.
- [ ] As abas Resumo, Quests, Chefes, Skills e Conquistas abrem com clique e com as setas.
- [ ] Nível, XP, conquistas e mapa continuam iguais aos de antes da migração.

## Quests

- [ ] A aba Quests mostra 3 diárias e 2 semanais.
- [ ] Fazer o trabalho de uma quest e sincronizar conclui a quest e paga o XP uma vez.
- [ ] Uma quest concluída não acende um dia vazio no mapa nem aumenta a sequência.
- [ ] No dia seguinte, as diárias mudam e a quest não concluída some sem custo.

## Chefes

- [ ] Uma missão boss aparece em Chefes e mostra a barra de HP no quadro de Missões.
- [ ] Marcar uma subtarefa tira 25 de HP sem sincronizar à mão. Desmarcar devolve.
- [ ] Um commit no projeto da missão tira 5 de HP depois de sincronizar.
- [ ] Com HP zero, o chefe mostra "Vulnerável" e continua no quadro.
- [ ] Concluir com HP zero paga `+100 XP` em Eventos recentes. Concluir com HP sobrando não paga.
- [ ] Clicar em um chefe abre a missão.

## Skills

- [ ] A aba Skills mostra 6 ramos, já com os pontos do último ano.
- [ ] Os ramos combinam com o que você realmente fez nos seus projetos.
- [ ] O primeiro carregamento não gera uma enxurrada de notificações.

## Núcleo 3D

- [ ] O núcleo combina com o seu rank atual. Em Novato ele fica mais apagado que antes.
- [ ] Ganhar XP faz o núcleo pulsar.
- [ ] Subir de rank toca a animação de 3 segundos.
- [ ] Reiniciar o DEVHUB mantém o estágio e não repete a animação.
- [ ] Com o gráfico em Desligado, nada quebra.
