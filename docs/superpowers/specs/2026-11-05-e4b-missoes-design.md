# DEVHUB OS · E4b Missões — Design

**Data:** 2026-11-05
**Status:** aguardando revisão da spec escrita
**Autor:** Nicolas F. Máximo, com Claude
**Base:** E4a Git & Deploy (`main` da7f6a1).

## 1. Contexto

O app Missões ainda é um placeholder. O trabalho planejado de cada projeto fica fora do DEVHUB, longe do código e do Git. A E4b traz esse planejamento para um quadro kanban local, ligado aos projetos e aos commits.

### 1.1 Objetivo

1. **Quadro:** um kanban único com todas as missões e filtro por projeto.
2. **Missão:** título, descrição, prioridade, prazo, dificuldade, checklist e documento de apoio.
3. **Git:** commits que citam o código da missão aparecem no cartão.
4. **TODOs:** comentários TODO e FIXME do código viram missão com um clique.
5. **Base da E5:** dificuldade e data de conclusão ficam gravadas para o XP futuro.

### 1.2 Fora do escopo

- XP, ranks, conquistas e boss fights: E5.
- Mover cartão por commit. Só o usuário muda a coluna.
- Colunas personalizadas, etiquetas, sprints e controle de tempo.
- Issues do GitHub e qualquer sincronização externa.
- Notificação de prazo. O atraso aparece só no cartão.
- Alterar arquivos do projeto. O DEVHUB lê TODOs e nunca os edita ou apaga.

## 2. Decisões

| Tema | Decisão |
|---|---|
| Quadro | Único, com filtro por projeto; missão pode não ter projeto |
| Campos | Completa: descrição, prioridade, prazo, dificuldade e checklist |
| Git | Commit com `M-12` aparece no cartão; coluna muda só à mão |
| Origem | Criação manual e lista de TODO/FIXME convertida por clique |
| Colunas | Fixas: Backlog, A fazer, Em curso, Feito |
| Remoção | Arquivar primeiro; apagar só a partir do arquivo, com confirmação |

## 3. Modelo de dados

Uma nova migration em `server/db.ts` cria três tabelas.

`missions`:

| Coluna | Regra |
|---|---|
| `id` | `INTEGER PRIMARY KEY AUTOINCREMENT`; nunca reutilizado. O código exibido é `M-<id>` |
| `title` | Obrigatório, de 1 a 200 caracteres depois de `trim` |
| `description` | Texto simples, até 20.000 caracteres |
| `column_id` | `backlog`, `todo`, `doing` ou `done` |
| `position` | Inteiro; ordem dentro da coluna |
| `priority` | `low`, `medium`, `high` ou `critical`; padrão `medium` |
| `difficulty` | `easy`, `medium`, `hard` ou `boss`; padrão `medium` |
| `due_date` | `YYYY-MM-DD` ou nulo |
| `project_key`, `project_path` | Nulos em missão sem projeto; mesmo formato de `deploy_links` |
| `doc_path` | Caminho relativo ao projeto ou nulo |
| `source_hash` | Hash do TODO de origem ou nulo |
| `created_at`, `updated_at` | Epoch em milissegundos |
| `done_at` | Preenchido ao entrar em `done`; limpo ao sair |
| `archived_at` | Nulo enquanto a missão está no quadro |

`mission_subtasks`: `id`, `mission_id` com `ON DELETE CASCADE`, `text` de 1 a 200 caracteres, `done`, `position`. Cada missão aceita até 100 subtarefas.

`todo_dismissed`: `project_key`, `hash`, chave primária composta. Guarda os TODOs dispensados.

## 4. Servidor

Novos arquivos em `server/missions/`: `routes.ts`, `service.ts`, `commits.ts` e `todos.ts`. As consultas SQL ficam em `server/repo.ts`, como nas etapas anteriores.

### 4.1 API

Todas as rotas seguem a autenticação existente.

| Rota | Efeito |
|---|---|
| `GET /api/missions?archived=0\|1` | Lista missões com subtarefas |
| `POST /api/missions` | Cria no fim da coluna pedida; padrão `backlog` |
| `PATCH /api/missions/:id` | Altera campos editáveis, sem coluna nem posição |
| `POST /api/missions/:id/move` | Recebe `column` e `beforeId`, nulo para o fim |
| `POST /api/missions/:id/archive` | Arquiva ou restaura, conforme `archived` |
| `DELETE /api/missions/:id` | Apaga; responde 409 se a missão não estiver arquivada |
| `PUT /api/missions/:id/subtasks` | Substitui a lista inteira de subtarefas |
| `GET /api/missions/:id/commits` | Commits que citam a missão |
| `GET /api/missions/todos?project=<path>` | Lista TODOs pendentes do projeto |
| `POST /api/missions/todos/convert` | Cria missão a partir de um TODO |
| `POST /api/missions/todos/dismiss` | Dispensa um TODO |

Entrada inválida responde 400. Missão inexistente responde 404. Toda escrita emite `missions:updated` pelo WebSocket, e a interface recarrega a lista.

### 4.2 Movimento

`move` roda em uma transação e renumera a coluna de destino. Um `beforeId` fora da coluna coloca a missão no fim. Entrar em `done` grava `done_at`; sair limpa o campo. Missão arquivada não se move e responde 409.

### 4.3 Commits

`commits.ts` usa o runner de `server/git/run.ts`, sem escrita e sem a trava de repositório:

```
git log --all -E -i --grep=<padrão> --format=<igual a readLog> -n 50
```

O padrão é `(^|[^[:alnum:]-])M-12([^[:alnum:]]|$)`. `M-12` casa com `m-12` e `(M-12)`, mas não com `M-123` nem `SUM-12`. A consulta roda ao abrir o cartão, sem índice. Missão sem projeto, ou com pasta que não é repositório, responde lista vazia. Falha do git responde 502, e o cartão mostra o erro apenas na seção de commits.

### 4.4 TODOs

`todos.ts` usa `server/files/rg.ts` e só roda quando o usuário pede.

- Padrão `\b(TODO|FIXME)\b`, sensível a maiúsculas, respeitando `.gitignore`.
- Só aceita projeto presente no registro; outro caminho responde 404.
- Limite de 500 resultados por busca. Ao atingir o limite, a resposta traz `truncated: true`.
- `hash` é SHA-256 de caminho relativo e texto da linha sem espaços nas pontas. Mudar a linha de lugar no arquivo mantém o hash.
- A lista omite hashes dispensados e hashes presentes em `missions.source_hash`, inclusive de missões arquivadas.

`convert` relê o arquivo no servidor e confirma que o hash ainda existe; se não existir, responde 409 e a interface atualiza a lista. O título vem do texto depois de `TODO`/`FIXME`, sem pontuação inicial, cortado em 200 caracteres. Sem texto, o título vira `TODO em <arquivo>`. A descrição guarda `arquivo:linha`. A missão nasce em `backlog`, ligada ao projeto.

### 4.5 Documento de apoio

`doc_path` passa pela guarda de caminhos de `server/files/guard.ts` e precisa ficar dentro do projeto. Caminho fora do projeto responde 400. Missão sem projeto não aceita documento.

## 5. Interface

### 5.1 App Missões

Substitui o placeholder em `web/src/apps/registry.tsx`, com código em `web/src/apps/Missions.tsx` e `web/src/missions/`.

- **Barra superior:** filtro de projeto, filtro de prioridade, busca por título ou código, botão TODOs e botão Arquivadas.
- **Criação rápida:** campo no topo de cada coluna. Enter cria com o projeto do filtro ativo.
- **Cartão:** código, título, projeto, prioridade, dificuldade, prazo e progresso da checklist. Prazo vencido fica vermelho, exceto em `done`.
- **Arrastar:** muda coluna e ordem. O servidor confirma antes do cartão assumir a posição final; em caso de erro, ele volta e a falha aparece em aviso.
- **Teclado:** o menu "Mover para" no cartão faz o mesmo sem arrastar.

Com filtro ativo, arrastar posiciona a missão relativa aos cartões visíveis. Missões ocultas mantêm a ordem entre si.

### 5.2 Detalhe da missão

Um painel lateral edita todos os campos e salva ao sair de cada campo. Ele mostra:

- Checklist com adicionar, marcar, remover e reordenar.
- Commits vinculados, que abrem o app Git no commit.
- Botão para copiar `M-12` e usar na mensagem de commit.
- Documento de apoio, que abre no editor.
- Botão Arquivar. Na lista de arquivadas, os botões são Restaurar e Apagar.

Projeto removido ou oculto não apaga a missão. O cartão mostra o nome gravado e o aviso "projeto indisponível", e commits, TODOs e documento ficam desativados.

### 5.3 Painel TODOs

Lista os TODOs do projeto filtrado, agrupados por arquivo. Cada item abre o arquivo na linha, vira missão ou é dispensado. Sem projeto no filtro, o painel pede que o usuário escolha um.

### 5.4 Painel do projeto

`ProjectPanel.tsx` ganha uma seção com a contagem de missões abertas, até três missões `doing` e um botão que abre o app já filtrado.

## 6. Testes

- **Unitários de servidor:** migration, validação, renumeração, `done_at`, arquivar e apagar, padrão de `M-12` com repositório real, TODOs com hash, limite e dispensa, guarda de `doc_path`.
- **Unitários de interface:** filtros, reversão de movimento com erro, menu "Mover para", checklist e projeto indisponível.
- **E2E:** criar, editar, mover, concluir, arquivar e restaurar; commit `M-<id>` em repositório temporário aparece no cartão; TODO vira missão e some da lista.

## 7. Critérios de pronto

1. Typecheck, testes unitários, build e E2E passam.
2. Nenhuma rota escreve em arquivo de projeto nem roda comando git de escrita.
3. Reiniciar o DEVHUB preserva quadro, ordem e checklists.
4. Checklist manual em `docs/e4b-missoes.md` aprovado pelo usuário.
