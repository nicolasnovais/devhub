# Checklist manual · E4a Git & Deploy

Use um projeto que não publica em produção para os itens de push. Não faça push no varzeapro neste checklist.

## Git
- [ ] Abrir o app pelo dock, pelo botão Git do painel do projeto e pelo Ctrl+K ("Git: <projeto>").
- [ ] Repositórios com pendências aparecem primeiro.
- [ ] Editar um arquivo no VSCode: a alteração aparece em até 5 s.
- [ ] Diff lado a lado legível, com cores do DEVHUB.
- [ ] Stage de um trecho só e commit: `git show` confirma.
- [ ] Unstage de um trecho.
- [ ] Hook que falha: saída visível e mensagem mantida.
- [ ] Fetch, Pull e Push com progresso.
- [ ] Pull com históricos divergentes: mensagem e botão de terminal.
- [ ] Criar e trocar branch; troca recusada por alterações locais não muda nada.
- [ ] Histórico carrega e pagina.
- [ ] Merge em andamento: faixa vermelha e ações bloqueadas.

## Proteção de produção
- [ ] Abrir o diálogo de Push no varzeapro, em `main` ou com a branch de produção: faixa vermelha e Enviar desativado. **Cancelar sem enviar.**
- [ ] Em branch que não é a de produção: aviso de preview.

## Vercel
- [ ] Salvar o token em Configurações: "Conectado como ...".
- [ ] O token não aparece em lugar nenhum depois de salvo.
- [ ] Sugestão de vínculo do varzeapro correta; vincular.
- [ ] Deploys reais listados com estado, branch, commit e duração.
- [ ] Log de build abre.
- [ ] Reiniciar o DEVHUB: token continua funcionando e nenhum alerta antigo aparece.

## Supabase
- [ ] Migrations do varzeapro listadas em ordem.
- [ ] "Marcar todas como aplicadas" e depois desmarcar a que estiver pendente de verdade.
- [ ] Ver e copiar o SQL.
- [ ] Preencher o ref: link do SQL Editor abre o projeto certo.
- [ ] Editar uma migration marcada: estado "alterada depois de aplicada". Desfazer a edição.
