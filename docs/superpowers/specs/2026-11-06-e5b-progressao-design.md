# DEVHUB OS · E5b Progressão — Design

**Data:** 2026-11-06
**Status:** aguardando revisão do usuário
**Autor:** Nicolas F. Máximo, com Claude
**Base:** branch `e5a-gamificacao` (24bc848), ainda sem merge. A E5b nasce na branch `e5b-progressao`, empilhada sobre ela.

## 1. Contexto

A E5a criou o registro de XP, níveis, ranks, heatmap e conquistas. A E5b dá objetivos a esse registro: quests, chefes, uma skill tree que se preenche sozinha e um núcleo 3D que cresce com o rank.

### 1.1 Objetivo

1. **Quests:** 3 diárias e 2 semanais aparecem sozinhas e se completam pelo trabalho real.
2. **Chefes:** toda missão `boss` ganha barra de HP, que cai com subtarefas, commits e deploys.
3. **Skill tree:** seis ramos sobem conforme os arquivos que o usuário altera.
4. **Núcleo 3D:** a cena tem 8 estágios, um por rank, e comemora cada subida de rank.
5. **Perfil:** abas organizam o conteúdo novo, e Sincronizar sobe para o topo.

### 1.2 Fora do escopo

- Trocar, pular ou escrever quests à mão.
- Penalidade por quest perdida. XP nunca é retirado.
- Gastar pontos na skill tree. Ela só descreve a atividade.
- Chefes semanais gerados sem missão.
- Núcleo com partes por ramo da skill tree.
- Escrever em repositórios. A leitura de git continua sem alterar nada.

## 2. Decisões

| Tema | Decisão |
|---|---|
| Base | Empilhar sobre `e5a-gamificacao`, sem merge até o checklist voltar |
| Quests | 3 diárias e 2 semanais, sorteadas de listas fixas, detectadas pelo registro de XP |
| Chefes | Missão `boss` com barra de HP derivada; a missão continua sendo a fonte da verdade |
| Skill tree | Automática, pelos caminhos dos arquivos de cada commit; inclui o último ano |
| Núcleo | 8 estágios por rank, geometria criada uma vez e revelada por estágio |
| Registro | `xp_events` ganha os tipos `quest` e `boss`, que não contam como atividade |

## 3. Registro de XP

A migração recria `xp_events` porque o SQLite não altera `CHECK`. A nova tabela aceita `quest` e `boss`, ganha a coluna `skills TEXT` e mantém todas as linhas e índices.

`shared/gamification.ts` separa dois tipos:

- `ActivityKind`: `commit`, `mission`, `deploy`. Mantém os tetos diários e o heatmap.
- `XpKind`: `ActivityKind`, `quest`, `boss`.

Heatmap, sequência de dias, `xpCounts` e `xpAwardedOn` passam a considerar só `ActivityKind`. Uma quest concluída não acende um dia vazio nem estende a sequência. O total de XP e Eventos recentes incluem todos os tipos. Bônus de quest e de chefe não têm teto diário, porque seus valores já são fixos e limitados.

## 4. Quests

### 4.1 Regras

| Período | Chave | Quantidade | XP cada |
|---|---|---|---|
| Dia local | `d:2026-11-06` | 3 | 25 |
| Semana local, iniciada na segunda | `w:2026-11-02` | 2 | 100 |

Listas fixas em `shared/gamification.ts`:

| Id | Período | Texto | Métrica | Alvo |
|---|---|---|---|---|
| `d-commit-3` | dia | Faça 3 commits | `commits` | 3 |
| `d-commit-5` | dia | Faça 5 commits | `commits` | 5 |
| `d-mission-1` | dia | Conclua 1 missão | `missions` | 1 |
| `d-mission-2` | dia | Conclua 2 missões | `missions` | 2 |
| `d-projects-2` | dia | Faça commits em 2 projetos | `commitProjects` | 2 |
| `w-commit-20` | semana | Faça 20 commits | `commits` | 20 |
| `w-mission-5` | semana | Conclua 5 missões | `missions` | 5 |
| `w-hard-1` | semana | Conclua 1 missão difícil ou boss | `hardMissions` | 1 |
| `w-deploy-2` | semana | Publique 2 deploys de produção | `deploys` | 2 |
| `w-days-5` | semana | Trabalhe em 5 dias da semana | `activeDays` | 5 |
| `w-projects-3` | semana | Faça commits em 3 projetos | `commitProjects` | 3 |

`pickQuests(periodKey, pool, n)` é uma função pura: um hash FNV-1a da chave alimenta um embaralhamento determinístico. A sorte não depende do relógio nem da ordem de execução. Duas quests de mesma métrica podem sair juntas; isso é aceito.

### 4.2 Dados e ciclo

Tabela `quests (period_key, quest_id, period TEXT, title, metric, target, xp, from_day, to_day, completed_at, PRIMARY KEY (period_key, quest_id))`. A linha guarda o texto e o alvo, então mudar a lista não altera quests passadas.

Cada `run` do engine, dentro da transação e depois de inserir eventos:

1. Cria as quests do dia e da semana correntes, se faltarem. Nada é gerado antes do início da contagem.
2. Calcula o progresso de toda quest aberta dos últimos 8 dias, a partir de eventos `counted = 1` em `from_day..to_day`. Evento acima do teto diário conta, porque o trabalho aconteceu.
3. Ao atingir o alvo, grava `completed_at` e insere evento `quest` com `source_key = quest:<period_key>:<quest_id>`, `occurred_at = now` e `counted = 1`.

A janela de 8 dias cobre o commit de ontem lido só hoje: ele completa a quest de ontem. Quest mais velha sem conclusão expira sem custo. Dia com o DEVHUB desligado não gera quests.

## 5. Chefes

Toda missão `boss` não arquivada é um chefe. O HP é derivado; não existe tabela nova.

```
maxHp  = 100 + 25 * subtarefas
dano   = 25 * subtarefas concluídas + 5 * commits + 15 * deploys de produção
hp     = max(0, maxHp - dano)
```

- Commits e deploys contam quando têm `counted = 1`, ocorreram entre `createdAt` da missão e `doneAt` (ou agora) e pertencem ao projeto da missão.
- Missão sem projeto aceita eventos de qualquer projeto, para que todo chefe possa cair.
- Evento acima do teto diário dá dano. Um commit pode ferir vários chefes.
- Desmarcar subtarefa devolve HP.
- HP zero mostra "Vulnerável". O chefe só cai quando a missão vai para Feito: a missão continua mandando no quadro.

**Derrota:** missão concluída com HP zero rende +100 XP, em evento `boss` com `source_key = boss:<id>`, além dos 200 XP da missão. Concluir com HP sobrando não dá bônus, e isso impede ganhar bônus ao criar e fechar um chefe de imediato. O dano para em `doneAt`, então o resultado não muda depois da conclusão. Tirar a missão de Feito e concluir de novo pode render o bônus uma única vez, pela chave.

`shared/gamification.ts` expõe `bossHp()` como função pura. `GamificationProfile.bosses` traz os chefes ativos: `{ missionId, title, projectPath, hp, maxHp, vulnerable }`.

Marcar subtarefa não cria evento de XP, então o engine compara uma assinatura dos chefes e emite `gamification:updated` quando ela muda.

## 6. Skill tree

### 6.1 Ramos

| Ramo | Id | Regra, na ordem de avaliação |
|---|---|---|
| Testes | `tests` | pasta `test`, `tests`, `e2e`, `__tests__`; `.test.` ou `.spec.` no nome |
| Docs | `docs` | pasta `docs`; `.md`, `.mdx`, `.txt` |
| Infra | `infra` | `.github/`, `Dockerfile`, `.yml`, `.yaml`, `.ps1`, `.sh`, `vercel.json` |
| Dados | `data` | `.sql`, `.csv`, `.ipynb`; pasta `migrations` |
| Backend | `backend` | pastas `server`, `api`, `functions`, `supabase`; `.py`, `.go`, `.rs`, `.java`, `.cs`, `.php` |
| Frontend | `frontend` | `.tsx`, `.jsx`, `.css`, `.scss`, `.html`, `.vue`, `.svelte`; `.ts` ou `.js` sob `web`, `src`, `app`, `components`, `pages` |

`classifyPath(path)` é pura e devolve um ramo ou `null`. A primeira regra que casa vence. Lockfiles, imagens e o resto ficam de fora.

Um commit dá 1 ponto a cada ramo que tocou, não importa quantos arquivos alterou.

Cada ramo tem 5 tiers, em 10, 50, 150, 400 e 1.000 pontos, com nomes próprios definidos em `SKILL_TREE`.

### 6.2 Dados e histórico

`readCommits` passa a usar `--name-only` e `-c core.quotepath=off`. `ScannedCommit` ganha `skills: SkillId[]`. A coluna `xp_events.skills` guarda o JSON dos ramos do commit.

Eventos antigos têm `skills` nulo. O engine já relê o último ano a cada início, então um commit lido cujo evento tenha `skills` nulo recebe a atualização nessa hora. Assim o preenchimento acontece sozinho.

A tree conta o último ano e tudo que vier depois, inclusive commits anteriores ao início do XP. Ela é um retrato do trabalho e não dá XP.

Tabela `skill_tiers (skill TEXT PRIMARY KEY, tier INTEGER NOT NULL)` guarda o último tier visto. Na primeira vez, com a tabela vazia, o engine grava em silêncio. Depois disso, cada ramo que subiu gera uma notificação por sincronização, com o tier mais alto.

## 7. Conquistas novas

Quatro conquistas entram, e o total sobe de 17 para 21:

| Id | Nome | Condição |
|---|---|---|
| `boss-kill-1` | Sem Sobrar HP | 1 chefe derrotado com HP zero |
| `boss-kill-5` | Caçador de Chefes | 5 chefes derrotados com HP zero |
| `quest-10` | Dez Quests | 10 quests concluídas |
| `quest-50` | Cinquenta Quests | 50 quests concluídas |

As métricas novas `bossKills` e `quests` contam eventos do registro. O engine avalia conquistas depois de quests e chefes, na mesma transação. Notificações seguem a regra da E5a: nada na primeira sincronização.

## 8. Núcleo 3D

`rankIndex(level)` devolve 0 a 7. `GamificationProfile.rankIndex` leva esse valor ao cliente.

| Estágio | Rank | Anéis | Células acesas | Luz base | Extra |
|---|---|---|---|---|---|
| 0 | Novato | 3 | 60 | 5 | — |
| 1 | Aprendiz de Rua | 3 | 160 | 5,5 | — |
| 2 | Corre Certo | 4 | 260 | 6 | — |
| 3 | Cria da Quebrada | 4 | 360 | 6,5 | faixa do pedestal em ciano |
| 4 | Veterano | 5 | 460 | 7 | — |
| 5 | Braço Direito | 5 | 560 | 8 | segunda faixa no pedestal |
| 6 | Chefe do Bairro | 6 | 660 | 9 | — |
| 7 | Dono da Rua | 6 | 760 | 10 | coroa de luz amarela sobre a cúpula |

`CoreScene` cria os 6 anéis, as 760 células e os extras uma vez e controla visibilidade e `InstancedMesh.count`. Mudar de estágio não recria geometria nem materiais. A paleta aprovada não muda.

API nova: `setStage(n)` aplica o estágio sem animação; `rankUp(n)` aplica e toca 3 s de pulso forte, com o anel novo entrando em escala. Com `prefers-reduced-motion`, `rankUp` só aplica o estágio.

`useScene` ganha `stage` e `rankUps`. `useProfile` compara o `rankIndex` anterior com o novo: a primeira leitura chama `setStage`, uma subida chama `rankUp`, e ganho de XP sem subida chama `pulse`. Reiniciar o DEVHUB depois de subir de rank não toca a animação.

No modo gráfico Desligado não há WebGL, e a imagem estática segue a mesma. A evolução fica só na cena 3D.

## 9. Interface

### 9.1 Perfil

O cabeçalho fica fixo com rank, XP e Sincronizar, o que resolve o botão escondido no fim da página. Abaixo dele, abas com navegação por teclado:

- **Resumo:** sequência, heatmap, eventos recentes.
- **Quests:** diárias e semanais com barra de progresso, XP e tempo restante.
- **Chefes:** chefes ativos com barra de HP e "Vulnerável"; clicar abre a missão.
- **Skills:** seis ramos, cada um com 5 nós, pontos e distância até o próximo tier.
- **Conquistas:** grade atual.

Erros de leitura continuam visíveis em qualquer aba.

Eventos recentes ganham os rótulos Quest e Chefe. Texto de corpo segue em 13 px ou mais.

### 9.2 Missões

O card de missão `boss` no quadro mostra uma barra fina de HP com `hp/maxHp`, lida de `useProfile`. Sem perfil carregado, o card fica como hoje.

## 10. Erros

- Banco indisponível: o Perfil já mostra a mensagem da E5a; nada muda.
- Falha ao gerar quests ou calcular chefes dentro da transação: `ROLLBACK` e log, como nos eventos. A próxima sincronização tenta de novo.
- `--name-only` torna a leitura mais lenta. Se o tempo limite de 30 s estourar, vale o fallback atual.
- Commit sem arquivo classificado grava `skills = []`, diferente de nulo.

## 11. Testes

Unidade:

- Compartilhado: `pickQuests` determinístico, semana local, `bossHp`, `classifyPath` (uma tabela por ramo), tiers, `rankIndex`.
- Banco: migração preserva linhas de `xp_events`; tipos novos ficam fora de heatmap, sequência e tetos.
- Scan: parser de `--name-only` em repositório git real.
- Engine: quests criadas, concluídas uma vez, commit atrasado completa a quest de ontem, chefe com e sem bônus, dano para em `doneAt`, preenchimento de `skills`, tier sem notificação na primeira vez, emissão por assinatura de chefes.
- Web: abas, barras, HP no card, gatilhos `setStage`, `rankUp` e `pulse`.

E2E: Perfil mostra quests; missão `boss` perde HP ao marcar subtarefa e rende bônus; Skills lista os ramos; Sincronizar aparece sem rolagem.

Cena: `setStage` é verificado por teste de unidade sobre a tabela de estágios e por captura de tela nos estágios 0 e 7.

Checklist manual em `docs/e5b-progressao.md`.
