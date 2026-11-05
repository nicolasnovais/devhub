# DEVHUB OS · E5a Gamificação — Design

**Data:** 2026-11-05
**Status:** aprovada pelo usuário
**Autor:** Nicolas F. Máximo, com Claude
**Base:** E4b Missões (`main` 9d22c13).

## 1. Contexto

O app Perfil ainda é um placeholder. O DEVHUB já conhece commits, missões e deploys, mas não transforma esse trabalho em progresso visível. A E5a cria a base da gamificação: XP por ações reais, níveis, ranks, heatmap, sequência de dias e conquistas.

A E5 foi dividida em duas entregas. A E5b traz quests, boss fights, skill tree automática e o núcleo 3D que evolui, e usa o registro de eventos criado aqui.

### 1.1 Objetivo

1. **XP:** commits, missões concluídas e deploys de produção dão XP uma única vez.
2. **Progresso:** nível e rank sobem com o XP, até "Dono da Rua".
3. **Heatmap:** o último ano de atividade aparece desde o primeiro dia.
4. **Conquistas:** marcos reais desbloqueiam medalhas e geram notificação.
5. **Perfil:** um app reúne rank, XP, sequência, heatmap, eventos e conquistas.

### 1.2 Fora do escopo

- Quests, boss fights, skill tree e evolução do núcleo 3D: E5b.
- Ranking com outras pessoas, contas online e qualquer envio de dados.
- XP por tempo de tela, linhas de código ou comandos de terminal.
- Perder XP, gastar XP ou zerar o progresso pela interface.
- Escrever em repositórios. A leitura de git não altera nada.

## 2. Decisões

| Tema | Decisão |
|---|---|
| Entrega | E5a agora; E5b em ciclo próprio |
| Fontes | Git, missões e deploys; commits feitos fora do DEVHUB contam |
| Autoria | Só commits com email de autor reconhecido |
| Histórico | Heatmap importa o último ano; XP começa do zero |
| Repetição | Cada evento conta uma vez; XP nunca é retirado |
| Farm | Teto diário por tipo; evento acima do teto entra no heatmap com 0 XP |

## 3. Regras de jogo

Os valores ficam em `shared/gamification.ts`, usado pelo servidor e pela interface.

### 3.1 XP

| Evento | XP | Teto por dia |
|---|---|---|
| Commit | 10 | 100 |
| Missão fácil | 20 | 300 para todas as missões |
| Missão média | 40 | mesmo teto |
| Missão difícil | 80 | mesmo teto |
| Missão `boss` | 200 | mesmo teto |
| Deploy de produção `READY` | 30 | 90 |

O teto vale por tipo e por dia local do evento. Um evento que cruza o teto recebe só o XP restante.

### 3.2 Níveis e ranks

O XP total para alcançar o nível `L` é `50 * L * (L - 1)`: nível 2 em 100, nível 10 em 4.500, nível 50 em 122.500. Não há nível máximo.

| Nível | Rank |
|---|---|
| 1 | Novato |
| 5 | Aprendiz de Rua |
| 10 | Corre Certo |
| 15 | Cria da Quebrada |
| 20 | Veterano |
| 30 | Braço Direito |
| 40 | Chefe do Bairro |
| 50 | Dono da Rua |

### 3.3 Sequência

A sequência conta dias locais seguidos com ao menos um evento contado. Um evento acima do teto ainda conta. Hoje sem evento não quebra a sequência até o dia terminar.

### 3.4 Conquistas

O catálogo fica no código. Só eventos contados entram no cálculo, e conquistas não dão XP.

| Id | Nome | Condição |
|---|---|---|
| `commit-1` | Primeiro Commit | 1 commit |
| `commit-100` | Cem Commits | 100 commits |
| `commit-1000` | Mil Commits | 1.000 commits |
| `mission-1` | Primeira Missão | 1 missão |
| `mission-25` | Vinte e Cinco Missões | 25 missões |
| `mission-100` | Cem Missões | 100 missões |
| `mission-boss` | Primeiro Chefão | 1 missão `boss` |
| `deploy-1` | No Ar | 1 deploy |
| `deploy-25` | Vinte e Cinco Deploys | 25 deploys |
| `streak-7` | Uma Semana | Sequência de 7 dias |
| `streak-30` | Um Mês | Sequência de 30 dias |
| `streak-100` | Cem Dias | Sequência de 100 dias |
| `night-owl` | Coruja | Commit entre 0h e 4h59 |
| `early-bird` | Madrugador | Commit entre 5h e 6h59 |
| `projects-5` | Cinco Frentes | Commits em 5 projetos |
| `level-10` | Corre Certo | Nível 10 |
| `level-50` | Dono da Rua | Nível 50 |

## 4. Modelo de dados

Uma nova migration em `server/db.ts` cria três tabelas.

`xp_events`:

| Coluna | Regra |
|---|---|
| `id` | `INTEGER PRIMARY KEY AUTOINCREMENT` |
| `source_key` | `UNIQUE`; garante que o evento entre uma vez |
| `kind` | `commit`, `mission` ou `deploy` |
| `tag` | Dificuldade da missão ou nulo |
| `label` | Assunto do commit, título da missão ou mensagem do deploy; até 200 caracteres |
| `project_key`, `project_path` | Nulos em missão sem projeto |
| `occurred_at` | Epoch em milissegundos |
| `day` | `YYYY-MM-DD` no fuso da máquina |
| `counted` | `1` depois do início do jogo; `0` em histórico |
| `amount` | XP concedido; `0` em histórico ou acima do teto |

Índices: `day` e `(kind, day)`.

`achievements_unlocked`: `id` como chave primária e `unlocked_at`.

`gamification_state`: linha única com `started_at` e `last_scan_at`. `started_at` é gravado na primeira sincronização e nunca muda.

### 4.1 Chaves de origem

| Tipo | Chave |
|---|---|
| Commit | `commit:` + SHA-256 de email do autor, data de autor e assunto |
| Missão | `mission:<id>` |
| Deploy | `deploy:<id da Vercel>` |

A chave de commit sobrevive a `rebase`, `amend` e `cherry-pick` que mantêm autor, data e assunto, e ao mesmo commit em dois clones. O email entra só no hash e nunca é gravado em `xp_events`.

## 5. Servidor

Novos arquivos em `server/gamification/`: `engine.ts`, `scan.ts` e `routes.ts`. As consultas SQL ficam em `server/repo.ts`.

### 5.1 Sincronização

`engine.sync()` lê as fontes, insere eventos novos em uma transação e avalia conquistas. Duas chamadas simultâneas viram uma execução seguida de outra, nunca duas ao mesmo tempo.

| Fonte | Quando roda | Como lê |
|---|---|---|
| Commits | Ao iniciar e a cada 5 minutos | `scan.ts`, seção 5.2 |
| Missões | Ao iniciar e em `missions:updated` | Missões com `done_at` preenchido, inclusive arquivadas |
| Deploys | Quando o poller avisa mudança | `poller.info(path)`, só `production` e `READY` |

O código de missões não muda. Sair de `done` e voltar não dá XP de novo, e apagar uma missão mantém o evento.

Um evento é contado quando `occurred_at` é igual ou posterior a `started_at`. Commit com data mais de 1 dia no futuro não entra.

Ao final, o servidor emite `gamification:updated` apenas se entraram eventos ou conquistas, ou se a lista de erros de leitura mudou. Uma leitura sem novidade não emite nada. Por isso o navegador recarrega o perfil toda vez que o WebSocket reconecta. Subir de nível ou desbloquear conquista cria notificação pelo fluxo existente. A primeira sincronização importa histórico sem notificar.

### 5.2 Leitura de commits

`scan.ts` percorre projetos visíveis com git, um por vez, usando o runner de `server/git/run.ts`:

```
git --no-optional-locks log HEAD --branches --tags --remotes --no-merges --since=<data> --format=<email, data de autor, assunto> --
```

- A janela é de 365 dias para um projeto até uma leitura dele dar certo, e de novo quando a lista de emails muda, quando ele volta a aparecer depois de oculto, ausente ou removido, e a cada início do servidor. Depois disso, é de 14 dias antes de `last_scan_at`. Se a leitura de 365 dias estoura o tempo e já existe `last_scan_at`, a janela curta é lida na mesma passada, o erro continua visível e o projeto segue sem a marca de leitura completa.
- A chave de um commit é um hash do email, da data e do assunto. O hash do git não é lido.
- Timeout de 30 s por projeto. Falha em um projeto registra o erro e não interrompe os outros.
- Repositório sem commits em `HEAD` é tratado como lista vazia. Limite conhecido: uma branch órfã também parece vazia, e as outras branches só voltam a ser lidas quando houver um commit em `HEAD`.
- Erros mostrados no Perfil são textos fixos em pt-BR (tempo limite, git ausente, repositório em uso, pasta de outro usuário do Windows, ou "Não foi possível ler o histórico deste projeto."). A saída original do git fica só no log do servidor.
- O autor é reconhecido quando o email, sem diferença de maiúsculas, aparece em `git config user.email` do projeto ou em `gamificationEmails`, nova configuração opcional.
- Projeto oculto deixa de ser lido, e seus eventos ficam.

Nenhum email sai da máquina. A API de perfil devolve apenas a contagem de emails configurados. A lista fica em `GET /api/settings`, que a seção 6.3 usa.

### 5.3 API

Todas as rotas seguem a autenticação existente. Sem banco, respondem 503.

| Rota | Efeito |
|---|---|
| `GET /api/gamification/profile` | XP, nível, rank, sequência, heatmap, 30 eventos recentes e conquistas |
| `POST /api/gamification/sync` | Roda a sincronização e devolve o perfil |

O heatmap traz os 365 dias locais até hoje, com total por dia e por tipo. Dias sem evento vêm com zero.

## 6. Interface

### 6.1 App Perfil

Substitui o placeholder em `web/src/apps/registry.tsx`, com código em `web/src/apps/Profile.tsx` e `web/src/profile/`.

- **Cabeçalho:** rank, nível, XP total e barra até o próximo nível.
- **Sequência:** dias atuais e recorde.
- **Heatmap:** grade de 53 semanas. Cada célula mostra data e totais ao passar o mouse ou receber foco.
- **Eventos recentes:** tipo, texto, projeto, data e XP. Evento acima do teto mostra "teto diário".
- **Conquistas:** grade com data de desbloqueio ou progresso, como `37/100`.
- **Sincronizar:** botão que chama `POST /api/gamification/sync` e mostra falhas por projeto.

O app segue a paleta aprovada, com texto de ao menos 13px. O chip do nível mantém os 12px dos outros chips da barra superior. A intensidade do heatmap usa ciano e também aparece em texto, sem depender só da cor.

### 6.2 Barra superior

`Topbar.tsx` ganha um chip com nível e rank, que abre o Perfil. Sem banco, o chip não aparece.

### 6.3 Configurações

A seção Perfil em Configurações edita `gamificationEmails`, lista de até 10 emails. Esse campo existe para commits feitos com outro email de autor.

## 7. Testes

- **Unitários de servidor:** migration, XP, teto parcial, `started_at`, chave de commit após `rebase`, repetição de sincronização, sequência em dia sem evento, conquistas, leitura de autor com repositório real e falha isolada por projeto.
- **Unitários de interface:** heatmap, progresso, chip, estados vazio e sem banco, e campo de emails.
- **E2E:** commit novo em repositório temporário dá XP, missão concluída dá XP uma só vez, conquista aparece e o Perfil mantém os dados depois de recarregar a página. O reinício do servidor é coberto por um teste unitário com banco em arquivo e pelo checklist manual.

## 8. Critérios de pronto

1. Typecheck, testes unitários, build e E2E passam.
2. Nenhuma rota ou leitura escreve em repositório de projeto.
3. Sincronizar duas vezes não muda XP nem repete notificações.
4. Commits anteriores ao início aparecem no heatmap com 0 XP.
5. Checklist manual em `docs/e5a-gamificacao.md` aprovado pelo usuário.
