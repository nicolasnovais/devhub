# DEVHUB OS

Estação de comando local do Nicolas: um "sistema operacional" no navegador para gerenciar os projetos de desenvolvimento, com desktop 3D, janelas, espaços de trabalho, paleta de comandos, notificações, projetos com espaço próprio, terminal integrado e telemetria.

## Requisitos

- Windows 10/11
- Node.js 24 ou mais novo
- Google Chrome (ou Microsoft Edge)

## Uso diário

    npm install
    npm run build
    npm start

O terminal mostra um link `http://127.0.0.1:7777/auth?t=…`. Abra esse link uma vez; depois disso o navegador guarda o acesso.

Para abrir junto com o Windows:

    npm run autostart:install     # instala
    npm run autostart:remove      # remove

## Desenvolvimento

    npm run dev          # servidor + Vite com recarga instantânea (http://localhost:5173)
    npm test             # testes unitários (Vitest)
    npm run test:e2e     # testes de interface (Playwright)
    npm run typecheck

Para entrar no modo dev, abra `http://localhost:5173/auth?t=<token>` com o token de `data/config.json`.

## Atalhos

| Atalho | Ação |
|---|---|
| Ctrl+K | paleta de comandos |
| Ctrl+1…9 | ir para o espaço N |
| Ctrl+Alt+← / → | espaço anterior / próximo |
| Alt+← / → | encaixar a janela à esquerda / direita |
| Alt+↑ / ↓ | maximizar / restaurar ou minimizar |
| F2 / Delete (numa aba) | renomear / apagar o espaço |
| Esc (no boot) | acelerar o boot |
| Ctrl+K + nome de arquivo | abre o arquivo |
| Ctrl+Enter (na paleta) | abre o resultado no VSCode |

## Projetos, terminal e telemetria (E2)

- O **Jarvis** fala com a voz neural da ElevenLabs quando a chave está salva em Configurações > Voz; sem chave, usa a voz do navegador.
- O app **Claude** roda o Claude Code com o seu login. Leitura é livre; editar arquivos e rodar comandos pede aprovação na tela.
- O **Jarvis** fica em Configurações → Voz, desligado por padrão. Segure F8 para falar. O áudio vai para os servidores do Google enquanto o microfone está aberto, e a voz nunca aprova ações.
- O app **Projetos** lista as pastas de `Desktop\Codigos` (ou das pastas definidas em Configurações → Projetos e terminal). Clique abre o espaço do projeto; clique direito fixa, esconde ou abre no VSCode.
- O **Terminal** é um shell de verdade (Windows PowerShell ou Git Bash). As sessões continuam rodando se a janela fechar ou a página recarregar. Os botões de script do painel rodam `npm run <script>` numa aba própria.
- A **Telemetria** mostra CPU, RAM, disco, rede, o histórico das últimas 24 h e os processos e portas de cada projeto.
- **Manter ligado** (chip na topbar): no modo automático, o PC não desliga por inatividade enquanto um processo de projeto roda, e fica assim por mais 2 minutos depois que ele termina. Com o modo ativo, a tela também não apaga sozinha.

| Atalho no terminal | Ação |
|---|---|
| Ctrl+Shift+C / Ctrl+Shift+V | copiar / colar |
| Ctrl+C | interromper o processo |
| Ctrl+K | abre a paleta do DEVHUB (não chega ao shell) |

## Arquivos e busca (E3)

- **Arquivos:** árvore das pastas dos projetos e das pastas extras (Configurações → Arquivos e busca), com status git (`M` alterado, `U` novo, `A` adicionado, `D` apagado). Clique abre o arquivo numa aba.
- **Editor:** CodeMirror com destaque de sintaxe. Atalhos: `Ctrl+S` salva, `Ctrl+Shift+S` salva todas, `Ctrl+F` busca, `Ctrl+H` substitui, `Ctrl+G` vai para a linha, `Ctrl+D` seleciona a próxima ocorrência, `Alt+clique` cria outro cursor, `Ctrl+W` fecha a aba, `Ctrl+Tab` troca de aba.
- **Na árvore:** `F2` renomeia, `Del` manda para a Lixeira (com confirmação), `Ctrl+C`/`Ctrl+X`/`Ctrl+V` copiam e movem, arrastar move (`Ctrl` + arrastar copia), `F5` atualiza. Botão direito: copiar caminho, abrir no VSCode, mostrar no Explorer, terminal aqui.
- **Previews:** Markdown, imagens, PDF, JSON em árvore e CSV em tabela. "Fonte" abre o arquivo no editor.
- **Segurança das edições:** alterações não salvas viram rascunho em 1 s e sobrevivem a recarregar e a desligar o PC. Se o arquivo mudar no disco (VSCode, Claude, git), o DEVHUB recarrega sozinho ou mostra a faixa de conflito, e nunca sobrescreve às cegas.
- **Busca:** app Busca (regex, maiúsculas, palavra inteira, incluir e excluir por glob), `Ctrl+K` (nome de arquivo; vazio mostra os recentes) e o campo de filtro do Arquivos. Tudo respeita o `.gitignore`.
- Se a busca disser "ripgrep indisponível", rode `npm rebuild @vscode/ripgrep`.

## Git & Deploy (E4a)

- **Git:** app para ver alterações, fazer stage por arquivo ou por trecho, commit, fetch, pull, push, branches e histórico. Abre pelo dock, pelo painel do projeto ou por `Ctrl+K` ("Git: <projeto>"). Nunca usa `--force`, `--no-verify` nem `--amend`.
- **Regra do push em produção:** se o push publica a branch de produção de um projeto com Vercel, o diálogo mostra a faixa vermelha e só libera o Enviar depois de digitar o nome do projeto. A API também recusa (428) sem essa confirmação.
- **Token da Vercel:** colado em Configurações, seção Deploy. Fica só no servidor (`data/vercel-token.bin`, cifrado), nunca volta ao navegador, a logs ou ao `settings`.
- **Supabase:** o DEVHUB só lista as migrations e guarda quais você marcou como aplicadas. Ele nunca executa SQL: copie o SQL e rode no SQL Editor.
- Checklist manual: `docs/e4a-git-deploy.md`.

## Missões (E4b)

O app Missões é um kanban local com as colunas Backlog, A fazer, Em curso e Feito. Cada missão tem um código como `M-12`; commits que citam esse código aparecem no cartão, e só você muda a coluna. O botão TODOs lista os comentários TODO e FIXME do projeto filtrado, que viram missão com um clique. O DEVHUB nunca altera esses arquivos.

## Perfil (E5a)

O app Perfil dá XP por commits seus, missões concluídas e deploys. Mostra nível, patente, sequência de dias, um mapa de atividade do último ano e conquistas. A contagem só começa na primeira execução desta versão; o histórico antigo não rende XP. Commits de outros emails de autor entram se você os listar em Configurações > Perfil. O botão Sincronizar força a leitura dos projetos.

- Checklist manual: `docs/e5a-gamificacao.md`.

## Dados

Tudo fica em `data/` (fora do git): `devhub.db` (SQLite), `config.json` (token) e `logs/`.

## Roteiro

E1 Fundação · E2 Projetos, Terminal e Telemetria · E3 Arquivos e Busca · E4 Git & Deploy e Missões · E5a Perfil e XP (esta versão) · E5b chefões · E6 Claude e voz.
