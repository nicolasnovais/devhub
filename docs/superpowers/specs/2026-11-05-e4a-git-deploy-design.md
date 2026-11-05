# DEVHUB OS · E4a Git & Deploy — Design

**Data:** 2026-11-05
**Status:** aguardando revisão da spec escrita
**Autor:** Nicolas F. Máximo, com Claude
**Base:** E3 Arquivos e Busca (`main` 6dddff5). A E4 foi dividida em duas entregas: E4a Git & Deploy (esta spec) e E4b Missões (spec própria, depois do fechamento da E4a).

## 1. Contexto

O painel do projeto só lê o estado do git. Para commitar, enviar ou ver um deploy, o Nicolas sai do DEVHUB. A E4a traz esse fluxo para dentro do OS, com uma regra central: nenhum push que publica em produção acontece por acidente.

### 1.1 Objetivo da E4a

1. **Git:** status, diff lado a lado, stage por arquivo e por trecho, commit, push, pull, fetch, branches e histórico.
2. **Vercel:** ver os deploys de cada projeto, com estado, log de build e alerta de falha.
3. **Supabase:** ver quais migrations locais estão pendentes e abrir cada uma pronta para rodar no SQL Editor.

### 1.2 Fora do escopo da E4a

- Merge, rebase, stash, cherry-pick, resolução de conflitos, amend e grafo de commits. Ficam no terminal.
- Force push, em qualquer forma.
- Descartar alterações pelo app. `git restore` fica no terminal.
- PRs e checks do GitHub.
- Disparar, cancelar ou promover deploys. O deploy nasce do push.
- Rodar SQL em banco remoto. O DEVHUB nunca aplica uma migration.
- Kanban e checklists: E4b.

## 2. Decisões

| Tema | Decisão |
|---|---|
| Entregas | E4a Git & Deploy, depois E4b Missões |
| Profundidade do git | Fluxo diário, sem merge, rebase ou conflitos |
| Pull | Só `--ff-only` |
| Proteção de push | Confirmação em todo push; digitar o nome do projeto quando o push publica em produção (6.1) |
| Vercel | API REST com token pessoal, somente leitura |
| Token | Criptografado com DPAPI, nunca devolvido ao cliente |
| Supabase | Sem CLI e sem token. Estado de "aplicada" marcado à mão e guardado no DEVHUB |
| Diff | Reusa `@codemirror/merge` e `web/src/files/editor/Diff.tsx` |

O registro manual de migrations segue o fluxo real: o varzeapro aplica migrations no SQL Editor (`docs/setup.md`), então a tabela de histórico do Supabase não reflete o que rodou.

## 3. Arquitetura

### 3.1 Servidor

| Arquivo | Função |
|---|---|
| `server/git/ops.ts` | Comandos de escrita e leitura detalhada sobre `runGit`. Argumentos sempre em array. |
| `server/git/parse.ts` | Parsers puros: status com caminhos, diff em trechos, log, branches. |
| `server/git/hunks.ts` | Monta o patch de um trecho a partir do diff atual. |
| `server/git/lock.ts` | Fila de escrita por repositório: uma operação de cada vez. |
| `server/git/guard.ts` | Decide se um push exige confirmação forte (6.1). |
| `server/git/routes.ts` | Rotas `/api/git/*`. |
| `server/deploy/secrets.ts` | Cifra e decifra o token com DPAPI por PowerShell de uso único. |
| `server/deploy/vercel.ts` | Cliente da API da Vercel, com `fetch` injetável nos testes. |
| `server/deploy/poller.ts` | Atualiza os deploys e emite eventos e alertas. |
| `server/deploy/migrations.ts` | Lista migrations locais e cruza com as marcas. |
| `server/deploy/routes.ts` | Rotas `/api/deploy/*`. |

`Services` ganha `git` e `deploy`. Uma falha ao carregar o módulo de deploy não derruba o app Git: as rotas de deploy respondem 503 com a mensagem.

Toda rota recebe o caminho do projeto e o valida contra o registro de projetos. Caminho fora do registro recebe 404.

### 3.2 Cliente

| Arquivo | Função |
|---|---|
| `web/src/apps/Git.tsx` | App Git & Deploy, substitui o placeholder. |
| `web/src/git/` | Store, abas Alterações, Histórico, Branches e diálogo de push. |
| `web/src/deploy/` | Aba Deploy: deploys, log de build e migrations. |

O painel do projeto ganha o botão "Git" e o Ctrl+K ganha ações "Git: <projeto>". Os dois abrem o app já no projeto.

### 3.3 Dados

Nova versão do schema com duas tabelas:

```sql
CREATE TABLE deploy_links (
  project_key TEXT PRIMARY KEY,
  project_path TEXT NOT NULL,
  vercel_project_id TEXT,
  vercel_project_name TEXT,
  vercel_team_id TEXT,
  production_branch TEXT,
  supabase_ref TEXT
);
CREATE TABLE migration_marks (
  project_key TEXT NOT NULL,
  file_name TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  applied_at TEXT NOT NULL,
  PRIMARY KEY (project_key, file_name)
);
```

O token cifrado fica em `data/vercel-token.bin`, fora do git. Ele não passa por `settings` para nunca chegar ao cliente por `GET /api/settings`.

### 3.4 API

| Rota | Função |
|---|---|
| `GET /api/git/status?path=` | Branch, upstream, à frente/atrás, operação em andamento, arquivos staged, unstaged e untracked |
| `GET /api/git/diff?path=&file=&staged=` | Conteúdo antigo e novo, trechos e `diffHash` |
| `POST /api/git/stage` e `/unstage` | `{ path, files }` |
| `POST /api/git/stage-hunk` e `/unstage-hunk` | `{ path, file, hunk, diffHash }`; 409 se o diff mudou |
| `POST /api/git/commit` | `{ path, message }` |
| `GET /api/git/push-preview?path=` | Commits a enviar, destino e `guard` |
| `POST /api/git/push` | `{ path, confirmName? }`; 428 sem a confirmação exigida |
| `POST /api/git/pull` e `/fetch` | `{ path }` |
| `GET /api/git/log?path=&skip=` | 50 commits por página |
| `GET /api/git/show?path=&hash=` | Arquivos e diff de um commit |
| `GET /api/git/branches?path=` | Locais e remotas |
| `POST /api/git/branch` | `{ path, name, from? }` |
| `POST /api/git/switch` | `{ path, name }` |
| `GET/PUT/DELETE /api/deploy/token` | GET devolve só `{ configured, user }` |
| `GET /api/deploy/projects` | Projetos da Vercel e sugestão de vínculo |
| `PUT /api/deploy/link` | Grava o vínculo do projeto |
| `GET /api/deploy/deployments?path=` | Últimos 20 deploys |
| `GET /api/deploy/deployments/:id/log` | Log de build |
| `GET /api/deploy/migrations?path=` | Migrations e estado |
| `PUT/DELETE /api/deploy/migrations/mark` | Marca ou desmarca `{ path, file }` |

Eventos no WebSocket: `git:progress` (`{ path, op, line }`) e `deploy:updated` (`{ path }`). O estado de git continua chegando pela lista `projects`.

## 4. App Git

Barra lateral com os repositórios, pendentes primeiro, com alterados e à frente/atrás. A área principal tem as abas Alterações, Histórico, Branches e Deploy. A barra superior mostra branch, upstream e os botões Fetch, Pull e Push.

### 4.1 Alterações

- Duas listas, Staged e Não staged, com status e ações por arquivo. Clicar abre o diff lado a lado.
- Cada trecho do diff tem um botão para stage ou unstage. O servidor recalcula o diff, confere o `diffHash` e aplica com `git apply --cached --recount`. O cliente envia o índice do trecho, nunca um patch.
- Arquivo binário, renomeado ou sem trechos só aceita stage inteiro. Diff acima de 1 MB mostra um aviso e também só aceita stage inteiro.
- Caixa de commit com contador no título (aviso acima de 72 caracteres). O botão fica desativado sem mensagem ou sem nada staged. Ctrl+Enter confirma.
- Hooks rodam normalmente. O DEVHUB nunca usa `--no-verify`. Se um hook falhar, a saída aparece abaixo da caixa e a mensagem continua lá.

### 4.2 Histórico

Lista paginada com hash curto, título, autor e data. Clicar mostra os arquivos e o diff do commit, em leitura.

### 4.3 Branches

Lista locais e remotas, com a atual em destaque. Criar branch aceita a origem. Trocar usa `git switch` sem força: se o git recusar por causa de alterações locais, a recusa aparece e nada muda. Trocar para uma remota cria a local rastreando-a. Apagar branch fica fora.

### 4.4 Sincronizar

- **Fetch:** `git fetch --prune`. Automático só ao abrir o repositório no app, no máximo uma vez a cada 5 minutos.
- **Pull:** `git pull --ff-only`. Se os históricos divergirem, o app explica e oferece abrir o terminal do projeto.
- **Push:** diálogo da seção 6. O primeiro push de uma branch usa `-u origin <branch>`.

### 4.5 Estados especiais

Durante merge, rebase, cherry-pick ou revert, uma faixa vermelha explica o estado, oferece abrir o terminal e bloqueia commit, pull, push e troca de branch. Com HEAD destacado, commit e push ficam bloqueados. Repositório sem commits aceita commit, e o histórico mostra o estado vazio. Repositório sem `origin` esconde Pull e Push.

## 5. Aba Deploy

### 5.1 Vercel

Configurações ganha a seção "Deploy" com o campo do token, teste de conexão e remoção. O servidor sugere o vínculo comparando o `origin` de cada projeto com o repositório ligado na Vercel, e o Nicolas confirma. O vínculo traz a branch de produção.

A aba lista os últimos 20 deploys: estado, ambiente, branch, commit, duração e link. Clicar abre o log de build. Sem token, a aba explica como configurar e a seção de migrations continua funcionando.

O poller consulta os projetos vinculados a cada 60 s e a cada 10 s enquanto houver deploy em andamento. Um deploy de produção que termina em erro gera notificação `error`; um que termina pronto gera `info`. Cada deploy notifica uma vez, e a primeira leitura depois de subir o servidor não notifica nada.

### 5.2 Supabase

A seção aparece quando o projeto tem `supabase/migrations/`. Ela lista os `.sql` em ordem de nome, cada um como **aplicada**, **pendente** ou **alterada depois de aplicada** (o SHA-256 não bate com a marca). Um arquivo pendente anterior a um aplicado ganha um aviso de fora de ordem.

Cada linha oferece ver o SQL, copiar, abrir o SQL Editor (precisa de `supabase_ref` no vínculo) e marcar como aplicada. Marcar pede confirmação. Na primeira abertura de um projeto sem marcas, "Marcar todas como aplicadas" registra o estado atual.

## 6. Segurança

### 6.1 Push

Todo push abre um diálogo com a branch de destino e os commits que vão sair. O servidor classifica o push como **forte** quando o projeto tem vínculo com a Vercel, ou `vercel.json`, ou pasta `.vercel`, e a branch de destino é a de produção. Sem vínculo, a branch de produção é a padrão do remoto, com `main` como fallback.

Um push forte mostra a faixa vermelha "Isto publica em produção" e exige digitar o nome do projeto. A regra funciona sem token. O servidor refaz a classificação em `POST /api/git/push` e responde 428 se `confirmName` não bater: o diálogo é conveniência, a trava é do servidor.

Push para branch que não é a de produção, em projeto com deploy, ganha um aviso de que gera preview, sem digitar nada.

### 6.2 Execução

- `git` sempre com `execFile`, argumentos em array e `--` antes de caminhos. Nomes de branch passam por `git check-ref-format --branch` e não podem começar com `-`.
- Variáveis `GIT_TERMINAL_PROMPT=0` e `GCM_INTERACTIVE=never` nas operações de rede, para nada travar esperando senha. Falha de autenticação vira mensagem.
- Timeouts: 5 s para leitura, 30 s para stage, 120 s para commit (hooks) e rede.
- Escritas no mesmo repositório passam pela fila de `lock.ts`. O arquivo `.git/index.lock` de um processo externo gera a mensagem "outro processo está usando este repositório".
- As rotas de escrita herdam a autenticação e a checagem de origem do E1.

### 6.3 Token

O token é decifrado só em memória, nunca aparece em log ou resposta, e só vai para `api.vercel.com`. Ele entra no PowerShell por stdin, nunca como argumento de linha de comando. Mensagens de erro da Vercel passam por um filtro que remove o token antes de chegar ao cliente.

## 7. Erros

| Situação | Comportamento |
|---|---|
| Push rejeitado (remoto à frente) | Mensagem com sugestão de Pull. Nunca força. |
| Falha de autenticação | Mensagem que aponta `gh auth login`. |
| Diff mudou antes do stage do trecho | 409, o cliente recarrega o diff e avisa. |
| Hook falhou | Saída visível, mensagem mantida. |
| Timeout | Processo morto, mensagem com a operação. |
| Vercel fora do ar ou limite de requisições | Aba mostra a última leitura com a hora dela. O poller dobra o intervalo até 10 min. |
| Token inválido | Aba pede novo token, poller para, uma notificação `warn`. |
| DPAPI falha | Campo de token mostra o erro. App Git segue normal. |

## 8. Testes

**Unitários:** parsers com fixtures (status, diff com vários trechos, renomeado, binário, log, branches); `guard` em toda combinação de vínculo, `vercel.json`, branch e `confirmName`; montagem de patch; fila de escrita; `migrations` (pendente, aplicada, alterada, fora de ordem); `vercel` e `poller` com `fetch` falso (notifica uma vez, silêncio na primeira leitura, recuo); filtro do token.

**Integração:** repositórios reais em pasta temporária, com um remoto bare local: stage de trecho, commit com hook que falha, push com e sem confirmação, pull divergente, troca de branch recusada, estado de merge.

**E2E:** fluxo de stage, commit e push contra um remoto bare; diálogo de push forte; aba Deploy com API falsa.

**Regra:** teste nenhum toca em repositório real do Nicolas, e o varzeapro nunca recebe push vindo do desenvolvimento do DEVHUB.

## 9. Critérios de pronto

- Typecheck, unitários, build e E2E passam.
- Revisão final da branch feita, com achados corrigidos.
- Checklist manual aprovado pelo Nicolas: commit por trecho num projeto real, push forte bloqueado sem o nome, deploys do varzeapro visíveis com token real, migrations pendentes corretas.

## 10. Ajustes feitos ao escrever o plano (2026-11-05)

Esta seção vence as anteriores em caso de conflito.

1. **Times da Vercel:** contas pessoais podem viver num time padrão. `deploy_links` ganha `vercel_team_id`, e toda chamada da API leva `teamId` quando ele existe. A sugestão de vínculo varre a conta e cada time de `/v2/teams`.
2. **Marcar todas:** `PUT /api/deploy/migrations/mark` sem `file` marca todas as migrations do projeto.
3. **Ver o SQL:** a aba lê o arquivo por `GET /api/files/read`, sem rota nova.
4. **Destino do push:** o servidor sempre roda `git push <remoto> <branch>:refs/heads/<destino>`, com o destino que classificou. `push.default` não muda o destino.
5. **Atualização da aba Alterações:** o app relê o status a cada 5 s enquanto está aberto e a página está visível, porque edições no disco não geram evento `projects`.
6. **Deploys:** `GET /api/deploy/deployments` devolve `{ deployments, fetchedAt, error }` do cache do poller.
7. **Ler o vínculo:** `GET /api/deploy/link?path=` devolve o vínculo do projeto, com campos nulos quando não existe.
8. **Salvar o vínculo:** `PUT /api/deploy/link` exige todos os campos (`path`, `vercelProjectId`, `vercelProjectName`, `vercelTeamId`, `productionBranch`, `supabaseRef`) e o cliente sempre envia todos.
9. **Vínculo do push:** `GET /api/git/push-preview` devolve também `head` (sha completo de HEAD) e `total` (todos os commits a enviar; a lista para em 200 e o diálogo mostra `+N`). `POST /api/git/push` aceita `expectedBranch`, `expectedTarget` e `expectedHead`, e o cliente sempre envia os três. Sob a fila, depois de classificar, qualquer valor enviado que difira da prévia nova responde 409 `stale` com "O que vai sair mudou. Abra o push de novo.". Essa checagem vem antes do push e não substitui o 428. O diálogo fecha se `branch` ou `ahead` do status mudarem enquanto ele está aberto.
10. **Guarda fechada em caso de dúvida:** o servidor sempre lê a branch padrão do remoto (`ls-remote`, depois o cache `refs/remotes/<remoto>/HEAD`). Com sinal de deploy, destino igual à padrão do remoto é produção mesmo quando o vínculo aponta outra branch. Se a padrão for desconhecida (`ls-remote` e cache falharam), todo destino é produção e `productionBranch` é o próprio destino. Isso substitui o fallback para `main` de 6.1.
11. **Erros do git:** `GitError` fica na `SyncBar`, visível em todas as abas. Isso substitui "abaixo da caixa" em 4.1.
12. **E2E da aba Deploy:** roda sem token e cobre as migrations. A interface da Vercel é coberta por testes unitários com API falsa. Isso substitui "aba Deploy com API falsa" na seção 8.
