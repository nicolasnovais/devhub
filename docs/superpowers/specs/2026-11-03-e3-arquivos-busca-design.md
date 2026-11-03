# DEVHUB OS · E3 Arquivos e Busca — Design

**Data:** 2026-11-03
**Status:** aprovado em brainstorming, aguardando revisão da spec escrita
**Autor:** Nicolas F. Máximo, com Claude
**Base:** E2 Projetos, Terminal e Telemetria (`main` f10d928). As specs anteriores estão em `2026-10-29-e1-fundacao-design.md` e `2026-10-31-e2-projetos-terminal-telemetria-design.md`.

## 1. Contexto

A E2 deu ao DEVHUB projetos, terminal e telemetria. Para abrir, ler ou mudar um arquivo, o Nicolas ainda precisa do VSCode ou do Explorer. A E3 traz os arquivos para dentro do OS: um explorador com editor e previews, e uma busca global por nome e por conteúdo, presente em três lugares.

### 1.1 Objetivo da E3

1. **Arquivos:** navegar pelas pastas dos projetos e das raízes extras, pré-visualizar os formatos comuns e fazer as operações do dia a dia (criar, renomear, mover, copiar, mandar para a Lixeira).
2. **Editor:** editar e salvar arquivos de texto com CodeMirror 6, sem nunca sobrescrever às cegas uma mudança feita por fora (VSCode, Claude, git).
3. **Busca:** achar arquivos pelo nome em tempo real e por conteúdo com ripgrep, no app Busca, no Ctrl+K e dentro do app Arquivos.

### 1.2 Fora do escopo da E3

- Substituir em vários arquivos de uma vez.
- Diff de git, stage e commit: E4.
- IntelliSense, LSP, formatação automática e salvamento automático.
- Editor dividido lado a lado.
- Pastas fora das raízes permitidas (nada de disco inteiro).
- Apagar definitivamente. A E3 só manda para a Lixeira do Windows.

## 2. Decisões tomadas no brainstorming

| Tema | Decisão |
|---|---|
| Edição | Operações de arquivo + editor embutido com salvar |
| Editor | CodeMirror 6 (leve, tema próprio, sem IntelliSense) |
| Alcance | Projetos da E2 + raízes extras definidas nas Configurações |
| Busca | Índice de nomes em memória (`rg --files`) + conteúdo via `rg --json` sob demanda, com streaming |
| Onde a busca aparece | App Busca dedicado, Ctrl+K e campo de busca no app Arquivos |
| Previews | Código/texto, Markdown renderizado, imagens, PDF, JSON em árvore, CSV em tabela |
| Excluir | Sempre para a Lixeira do Windows, com confirmação |
| Mudança no disco | Watcher + aviso. Salvar confere mtime e tamanho e recusa sobrescrita cega |
| Abordagem técnica | Tudo no servidor Fastify atual. `fs.watch` recursivo nativo, sem chokidar. Binário do ripgrep via `@vscode/ripgrep` |

## 3. Arquitetura

A E3 segue o padrão das entregas anteriores. Os módulos do servidor emitem eventos no `bus`, o WebSocket de eventos os repassa e stores Zustand no front os recebem. A busca de conteúdo é a exceção: ela responde em NDJSON por HTTP com streaming, para que milhares de resultados não passem pelo canal de eventos e para que o cliente possa abortar a consulta com `AbortController`.

### 3.1 Módulos novos no servidor

| Arquivo | Responsabilidade |
|---|---|
| `server/files/roots.ts` | Monta a lista de raízes permitidas: projetos registrados da E2, raízes de projeto (`projectRoots`) e `fileRoots`. Recalcula quando projetos ou configurações mudam. |
| `server/files/guard.ts` | Resolve e valida caminhos (8.2). Toda rota de arquivos passa por ele. |
| `server/files/fsops.ts` | Listar pasta, ler, salvar atômico, criar arquivo ou pasta, renomear, mover, copiar e mandar para a Lixeira. Funções sobre o sistema de arquivos, testáveis com pasta temporária. |
| `server/files/text.ts` | Detecta binário, BOM e quebra de linha (LF ou CRLF) e valida UTF-8. |
| `server/files/watch.ts` | Um `fs.watch(root, { recursive: true })` por raiz. Junta eventos em lotes de 150 ms, atualiza o índice e emite `files:changed`. |
| `server/files/name-index.ts` | Índice de nomes em memória por raiz, montado com `rg --files`. Atende a busca por nome com correspondência aproximada. |
| `server/files/search.ts` | Executa `rg --json` com argumentos em array, converte a saída em resultados e faz streaming. Aplica os limites de 8.4. |
| `server/files/drafts.ts` | Rascunhos não salvos e arquivos recentes no SQLite. |
| `server/files/routes.ts` | Rotas da seção 3.4. |

A Lixeira usa o `ps-host` da E2. Ele ganha uma consulta fixa `recycle` que chama `[Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile` ou `DeleteDirectory` com `SendToRecycleBin`. O único parâmetro é o caminho já validado pelo guard, passado como string JSON e lido pelo script, nunca concatenado no comando.

O leitor de git da E2 (`server/projects/git.ts`) ganha uma leitura dos caminhos com status (`git status --porcelain=v2 -z`), usada para decorar a árvore. O cache e o limite de concorrência continuam os mesmos.

### 3.2 Dependências novas

- `@vscode/ripgrep`: baixa o binário do ripgrep na instalação. O servidor usa o caminho que o pacote exporta, sem depender do `rg` do PATH.
- CodeMirror 6 no front: `@codemirror/state`, `@codemirror/view`, `@codemirror/commands`, `@codemirror/language`, `@codemirror/search`, `@codemirror/merge` (diff do conflito), `@codemirror/lang-javascript`, `@codemirror/lang-json`, `@codemirror/lang-css`, `@codemirror/lang-html`, `@codemirror/lang-markdown`, `@codemirror/lang-python`, `@codemirror/lang-sql`, `@codemirror/lang-yaml` e `@codemirror/legacy-modes` (PowerShell, TOML, shell).
- `marked` e `dompurify` para o Markdown.

O editor e os previews entram num chunk carregado sob demanda, só quando o app Arquivos abre, para não pesar no boot.

JSON em árvore e CSV em tabela usam componentes próprios. O parser de CSV é próprio (RFC 4180: aspas, vírgula ou ponto e vírgula detectados na primeira linha).

### 3.3 Dados (migração 3)

```sql
CREATE TABLE recent_files (
  path TEXT PRIMARY KEY,        -- caminho absoluto normalizado
  opened_at INTEGER NOT NULL    -- epoch ms
);
CREATE TABLE file_drafts (
  path TEXT PRIMARY KEY,
  content TEXT NOT NULL,
  base_mtime INTEGER NOT NULL,  -- mtime do arquivo quando a edição começou
  base_size INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
```

`recent_files` guarda no máximo 50 linhas, e as mais antigas saem. Um rascunho é apagado quando o arquivo é salvo ou quando o usuário descarta as alterações.

A tabela `settings` ganha as chaves:

| Chave | Padrão | Uso |
|---|---|---|
| `fileRoots` | `[]` | Pastas extras que o explorador e a busca alcançam |
| `showHidden` | `false` | Mostrar arquivos ocultos e pontos (`.env`, `.vscode`) |
| `editorFontSize` | `14` | Tamanho da fonte do editor (13 a 20) |
| `editorWrap` | `false` | Quebra de linha visual |
| `editorTabSize` | `2` | Largura do tab quando o arquivo não indica outra |

As abas abertas no app Arquivos ficam salvas junto do estado da janela, pelo mecanismo de `workspaces/persist.ts`. Cada espaço de trabalho tem as suas.

### 3.4 API nova

| Método e rota | Função |
|---|---|
| `GET /api/files/roots` | Raízes permitidas com nome, tipo (`project` \| `root` \| `extra`) e se existe |
| `GET /api/files/list?path=` | Itens da pasta: nome, tipo, tamanho, mtime, oculto, ignorado pelo git, status git |
| `GET /api/files/read?path=` | `{ content, mtime, size, encoding, bom, eol, readOnly, reason? }` para texto. Binário responde 415 |
| `GET /api/files/raw?path=` | Bytes do arquivo para imagens e PDF (8.3) |
| `PUT /api/files/write` | `{ path, content, baseMtime, baseSize, eol, bom }`. 409 com o estado atual se o arquivo mudou |
| `POST /api/files/create` | `{ path, kind: 'file' \| 'dir' }`. 409 se já existe |
| `POST /api/files/rename` | `{ path, name }` renomeia na mesma pasta |
| `POST /api/files/move` | `{ paths, dest }` move para outra pasta |
| `POST /api/files/copy` | `{ paths, dest }` copia. Nome repetido ganha sufixo ` (cópia)`, ` (cópia 2)` |
| `POST /api/files/trash` | `{ paths }` manda para a Lixeira |
| `POST /api/files/open-external` | `{ path, target: 'vscode' \| 'explorer' }`. Explorer abre com o item selecionado |
| `GET /api/files/names?q=&root=&limit=` | Busca por nome no índice |
| `POST /api/files/search` | Busca de conteúdo. Resposta NDJSON em streaming (seção 6.2) |
| `GET /api/files/recent` | Arquivos recentes |
| `GET /api/files/drafts` / `PUT` / `DELETE` | Rascunhos (seção 5.4) |

Operações com vários caminhos (`move`, `copy`, `trash`) respondem `{ done: [...], failed: [{ path, error }] }`. Elas não param no primeiro erro.

### 3.5 Eventos novos no WebSocket de eventos

| Tipo | Dados |
|---|---|
| `files:changed` | `{ root, paths: string[], full?: true }`. `full` indica que o lote estourou e o cliente deve recarregar o que tem aberto |
| `files:index` | `{ root, state: 'building' \| 'ready' \| 'error', count }` |
| `file:saved` | `{ path, projectPath? }`. Gancho para o XP da E5 |
| `file:created` | `{ path, kind, projectPath? }`. Gancho para o XP da E5 |

No sentido contrário, o WebSocket de eventos passa a aceitar uma mensagem do cliente: `files:watching` com `{ dirs: string[], files: string[] }`, a lista do que está aberto (4.3). Ela tem schema estrito, no máximo 500 caminhos, e cada caminho passa pelo guard. Até a E2, esse canal só enviava.

## 4. Raízes e índice

### 4.1 Raízes permitidas

O explorador e a busca alcançam:

1. cada projeto registrado na E2 (inclusive os extras), mesmo os escondidos;
2. cada raiz de projeto (`projectRoots`, padrão `Desktop\Codigos`);
3. cada pasta de `fileRoots`.

Raízes que se sobrepõem viram uma só. Se um projeto está dentro de `Desktop\Codigos`, o índice e o watcher cobrem só `Desktop\Codigos`. O app Arquivos ainda mostra o projeto como atalho na barra lateral.

### 4.2 Índice de nomes

- Ao subir, o servidor roda `rg --files --hidden --glob !.git` em cada raiz, uma de cada vez. O `rg` já respeita `.gitignore`, `.ignore` e `.rgignore`, então `node_modules`, `dist` e `.next` ficam de fora sem lista própria.
- Cada entrada guarda o caminho relativo e o nome. As pastas são deduzidas dos caminhos.
- A busca por nome usa o `fuzzy.ts` do front portado para `shared/fuzzy.ts`. Nome do arquivo pesa mais que o caminho, e correspondência no começo do nome pesa mais. O resultado traz no máximo 50 itens.
- Arquivos ignorados pelo git continuam navegáveis na árvore. Eles só não entram no índice.
- O estado de cada raiz sai em `files:index`. Enquanto o índice está sendo montado, a busca por nome responde com o que já tem e marca `partial: true`.

### 4.3 Watcher

- Um `fs.watch` recursivo por raiz efetiva. No Windows ele usa `ReadDirectoryChangesW`, sem varrer.
- Eventos em `.git/` e em caminhos ignorados não mexem no índice, mas ainda são repassados em `files:changed` quando tocam uma pasta aberta na árvore ou um arquivo aberto no editor. O cliente manda ao servidor a lista do que tem aberto quando ela muda (mensagem `files:watching` no WebSocket de eventos), e o servidor filtra por ela.
- Lotes de 150 ms. Um lote com mais de 500 caminhos (por exemplo, `npm install` ou troca de branch) vira um evento `full` e agenda a reconstrução do índice daquela raiz com espera de 2 s.
- Se o watcher cair (pasta apagada, erro de permissão), o servidor tenta recriá-lo a cada 30 s e marca a raiz com `missing` em `/api/files/roots`.

## 5. App Arquivos

### 5.1 Layout

A janela tem três partes:

- **Barra lateral:** raízes e projetos fixados no topo, arquivos recentes embaixo.
- **Árvore:** pastas carregadas sob demanda ao expandir. Pastas antes de arquivos, ordem alfabética sem diferenciar maiúsculas. `node_modules`, `.git` e itens ignorados aparecem apagados. Ocultos só aparecem com `showHidden`. Status git ao lado do nome: `M` em amarelo, `U` em ciano, `A` em verde, `D` em vermelho. Pastas com algo alterado dentro ganham um ponto.
- **Área de abas:** cada aba é um editor ou um preview. Abas com alteração não salva mostram `●`. Ctrl+W fecha a aba, Ctrl+Tab troca de aba.

A barra de status mostra caminho, linha e coluna, encoding, quebra de linha, linguagem e o estado do índice.

Abrir o app pelo painel de um projeto (E2) ou pelo Ctrl+K com um projeto ativo abre a árvore já na pasta do projeto. Cada espaço de trabalho lembra a pasta e as abas.

### 5.2 Editor

- CodeMirror 6 com tema próprio na paleta da E1: fundo quase preto, seleção ciano translúcida, cursor amarelo, JetBrains Mono no tamanho de `editorFontSize`.
- Linguagem escolhida pela extensão. Extensão desconhecida abre como texto puro.
- Recursos: números de linha, destaque da linha atual, dobrar blocos, fechar parênteses, indentação automática, buscar e substituir no arquivo (Ctrl+F, Ctrl+H), ir para a linha (Ctrl+G), multi-cursor (Alt+clique, Ctrl+D), desfazer por aba.
- Ctrl+S salva. Ctrl+Shift+S salva todas as abas.
- O tab segue o arquivo. Se as primeiras linhas indentadas usam tab, o editor usa tab. Caso contrário, usa espaços na largura detectada, ou `editorTabSize` quando não dá para detectar.
- Salvar mantém o BOM e a quebra de linha originais.
- Arquivo que não é UTF-8 válido, arquivo maior que 5 MB e arquivo dentro de `.git/` abrem só leitura, com uma faixa explicando o motivo.

### 5.3 Previews

| Tipo | Extensões | Como |
|---|---|---|
| Código e texto | qualquer arquivo de texto | O próprio editor |
| Markdown | `.md`, `.mdx` | Renderizado com `marked`, limpo com DOMPurify. Imagens relativas viram `/api/files/raw`. Botão alterna para o fonte no editor |
| Imagem | `.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg`, `.ico`, `.bmp` | `<img>` com zoom (roda do mouse, 0 para ajustar) e fundo xadrez. SVG também só como `<img>`, nunca inline |
| PDF | `.pdf` | `<iframe>` com o visualizador do Chrome sobre `/api/files/raw` |
| JSON | `.json` | Árvore recolhível com contagem de filhos. Botão alterna para o fonte. JSON inválido abre no editor com o erro na faixa |
| CSV | `.csv`, `.tsv` | Tabela com cabeçalho fixo, até 5.000 linhas (avisa quando corta). Botão alterna para o fonte |
| Binário | qualquer outro | Cartão com tamanho, tipo e botões "abrir no Explorer" e "abrir no VSCode" |

Previews aceitam arquivos de até 20 MB. Acima disso aparece o cartão de binário com o aviso de tamanho.

### 5.4 Rascunhos e mudanças no disco

- Enquanto uma aba tem alteração não salva, o cliente grava o rascunho no servidor 1 s depois da última tecla (`PUT /api/files/drafts`). Assim o texto sobrevive a recarregar a página, a reiniciar o servidor e ao desligamento do PC.
- Ao abrir um arquivo com rascunho, o editor carrega o rascunho e mostra a faixa "alterações não salvas restauradas", com "descartar".
- Quando chega um `files:changed` para um arquivo aberto:
  - aba sem alteração: recarrega em silêncio, mantendo a posição do cursor e da rolagem;
  - aba com alteração: mostra a faixa "o arquivo mudou no disco", com "recarregar" (perde as minhas), "comparar" (diff lado a lado só leitura, com `@codemirror/merge`) e "manter o meu" (o próximo salvar passa a usar o estado atual do disco como base);
  - arquivo apagado: a aba fica com o nome riscado e o aviso "apagado no disco". Salvar recria o arquivo.
- Ao salvar, o servidor compara `baseMtime` e `baseSize` com o arquivo atual. Se diferem, responde 409 e o editor mostra a mesma faixa de conflito. Isso cobre o caso em que o watcher atrasou.

### 5.5 Operações

| Ação | Como |
|---|---|
| Novo arquivo / nova pasta | Menu de contexto ou botões no topo da árvore. Campo de nome inline. Nome aceita subpastas (`src/lib/a.ts` cria as pastas que faltam) |
| Renomear | F2 ou menu. Seleciona o nome sem a extensão. Abas abertas acompanham o novo caminho |
| Mover | Arrastar e soltar na árvore. Ctrl+X e Ctrl+V |
| Copiar | Ctrl+C e Ctrl+V. Ctrl+arrastar |
| Lixeira | Del ou menu. Diálogo de confirmação com a lista de itens. Abas dos itens apagados fecham (com aviso se havia alteração não salva) |
| Copiar caminho | Menu: caminho absoluto ou relativo à raiz |
| Abrir fora | Menu: VSCode, Explorer (com o item selecionado), terminal da E2 nesta pasta |
| Atualizar | F5 recarrega a pasta |

Seleção múltipla com Ctrl+clique e Shift+clique. As operações não acontecem fora das raízes nem dentro de `.git/` (8.2).

### 5.6 Busca dentro do Arquivos

O campo no topo da árvore filtra por nome dentro da pasta atual, usando o índice. Um botão "conteúdo" troca para a busca de conteúdo limitada à pasta atual, com os mesmos resultados do app Busca listados no lugar da árvore. Esc volta para a árvore.

## 6. Busca global

### 6.1 App Busca

- Campo de consulta com botões de regex, maiúsculas e palavra inteira.
- Filtro de escopo: todas as raízes, um projeto ou uma raiz.
- Campos "incluir" e "excluir" com globs separados por vírgula (`*.ts, src/**`).
- A busca dispara 300 ms depois da última tecla e cancela a anterior.
- Os resultados aparecem conforme chegam, agrupados por arquivo, com o caminho relativo, a contagem de matches e cada linha com o trecho destacado. Grupos recolhíveis.
- Clicar numa linha abre o arquivo no app Arquivos do espaço atual, na linha e coluna do match.
- O rodapé mostra quantos matches e arquivos, o tempo e o aviso de corte quando um limite foi atingido.

### 6.2 Protocolo de `POST /api/files/search`

Corpo: `{ query, regex, caseSensitive, wholeWord, scope?: path, include?: string[], exclude?: string[] }`.

Resposta `application/x-ndjson`, uma linha por objeto:

```
{"type":"match","path":"…","line":12,"col":5,"text":"…","ranges":[[5,11]]}
{"type":"done","matches":131,"files":18,"ms":240,"truncated":false}
{"type":"error","message":"regex inválida: …"}
```

O servidor monta os argumentos do `rg` como array: `--json`, `--max-columns 300`, `--max-filesize 5M`, `--max-count 200`, `--hidden`, `--glob !.git`, `-F` quando não é regex, `-i` quando não diferencia maiúsculas, `-w` para palavra inteira, `--glob` para cada include e `--glob !` para cada exclude, e `-e <query> --` seguido das raízes. Se o cliente aborta, o servidor mata o processo `rg`.

### 6.3 Ctrl+K

- O registro de ações ganha **provedores**: funções `(consulta) => Promise<Action[]>` registradas por app, chamadas com 150 ms de espera e canceladas quando a consulta muda. As ações estáticas continuam como na E1.
- O provedor de arquivos usa `GET /api/files/names`. Com a consulta vazia, ele mostra os 8 arquivos recentes. Com texto, mostra até 8 arquivos no grupo "Arquivos".
- Sempre que há texto, o grupo ganha a ação "Buscar '<consulta>' no conteúdo", que abre o app Busca preenchido.
- Enter num arquivo abre o arquivo no app Arquivos. Ctrl+Enter abre no VSCode.
- Ações novas: "Abrir Arquivos", "Abrir Busca", "Buscar no conteúdo…" e "Arquivos recentes".

## 7. Configurações

Seção nova "Arquivos e busca" no app Configurações:

- lista de `fileRoots` com adicionar (campo de caminho validado pelo servidor) e remover;
- mostrar ocultos;
- tamanho da fonte, quebra de linha e largura do tab do editor;
- estado do índice por raiz, com contagem e botão "reconstruir".

## 8. Segurança

### 8.1 Superfície nova

A E3 lê e escreve arquivos na máquina do usuário. Toda rota nova fica atrás da autenticação default-deny da E1, e o servidor continua escutando só em `127.0.0.1`. As rotas de escrita usam `POST`/`PUT` com corpo JSON validado por schema estrito (chaves desconhecidas recusadas, como na E2), o que também as protege contra formulários de outras origens.

### 8.2 Validação de caminhos (`guard.ts`)

- Todo caminho recebido é resolvido com `fs.realpath`. Para um caminho que ainda não existe (criar, destino de mover ou copiar), o guard resolve a pasta pai mais próxima que existe e junta o resto, recusando segmentos `..`, `.` e nomes reservados do Windows (`CON`, `NUL`, `COM1`…), além de caracteres `<>:"|?*`.
- O resultado precisa estar dentro de uma raiz permitida, comparado depois da resolução com `isInside` de `server/paths.ts`. Isso bloqueia `..`, links simbólicos e junctions que escapam.
- Escrita, criação, renomear, mover, copiar para dentro e Lixeira são recusados para qualquer caminho dentro de uma pasta `.git` e para a própria raiz. Leitura de `.git/` continua permitida.
- Mover uma pasta para dentro dela mesma é recusado.
- Caminhos com mais de 260 caracteres são recusados com mensagem clara.

### 8.3 Arquivos servidos crus

`/api/files/raw` responde só para extensões de imagem e PDF da lista da seção 5.3. O `Content-Type` sai de uma tabela fixa no servidor, nunca do conteúdo. Toda resposta leva `X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox` e `Content-Disposition: inline`. HTML, SVG aberto direto e qualquer outro tipo nunca são servidos crus. SVG só aparece dentro de `<img>`, onde scripts não rodam.

### 8.4 Execução de processos e limites

- `rg` roda com `execFile`/`spawn`, argumentos em array e o caminho do binário de `@vscode/ripgrep`. A consulta vai depois de `-e`, e as raízes depois de `--`, para que nada vire flag.
- No máximo 2 buscas de conteúdo ao mesmo tempo. Uma terceira cancela a mais antiga do mesmo cliente.
- Busca: até 2.000 matches no total, 200 por arquivo, 15 s de tempo, linha cortada em 300 caracteres, arquivos de até 5 MB.
- Leitura para o editor até 5 MB, `raw` até 20 MB, corpo de `write` até 6 MB, rascunho até 5 MB, no máximo 20 rascunhos.
- Operações com vários caminhos aceitam até 500 itens.
- A consulta `recycle` do `ps-host` recebe um caminho por vez, já validado.

## 9. Tratamento de erros

| Falha | Comportamento |
|---|---|
| Binário do `rg` ausente | Busca de conteúdo e índice desligados, `/api/files/search` e `/names` respondem 503 com o motivo. Árvore e editor funcionam. Configurações mostram o erro |
| `fs.watch` falha numa raiz | Raiz marcada, nova tentativa a cada 30 s. Editor passa a depender só da checagem no salvar (409) |
| Raiz extra apagada | Aparece riscada na barra lateral, com "remover" |
| Sem permissão para ler ou gravar | Toast com a mensagem do sistema. A aba fica intacta |
| Arquivo bloqueado ao salvar (`EBUSY`, `EPERM`) | Três novas tentativas em 300 ms. Se persistir, toast "arquivo em uso por outro programa" e o rascunho continua salvo |
| Conflito ao salvar (409) | Faixa de conflito (5.4) |
| Regex inválida | Linha `error` no stream. O campo fica vermelho com a mensagem do `rg` |
| `ps-host` fora do ar | Lixeira responde 503 e o toast oferece "abrir no Explorer". Nada é apagado de outra forma |
| Item da operação múltipla falha | Os outros seguem. Toast resume `n feitos, m falharam` com detalhes |
| Banco em modo degradado (E1) | Sem recentes nem rascunhos. Editor avisa que alterações não salvas não sobrevivem a recarregar. Resto funciona |

## 10. Testes

### 10.1 Unitários (Vitest)

- `guard`: caminho normal, `..`, junction e link simbólico que escapam, caminho que ainda não existe, nomes reservados, `.git/`, a própria raiz, mover pasta para dentro dela mesma.
- `text`: binário, BOM, CRLF, LF, misto, UTF-8 inválido.
- `fsops` em pasta temporária: salvar atômico, 409 com mtime ou tamanho diferente, criar com subpastas, renomear, mover e copiar com sufixo ` (cópia)`, resultado parcial em operações múltiplas.
- Parser da saída `rg --json` com fixtures (match, várias linhas, `end`, `summary`, caracteres não UTF-8 em `bytes`).
- Montagem dos argumentos do `rg`, incluindo consulta que começa com `-`.
- Índice de nomes: montagem, atualização por lote, lote `full`, ranking da busca por nome.
- Watcher com `fs.watch` falso: lotes de 150 ms, corte em 500, filtro pelo que o cliente tem aberto.
- Parser de CSV (aspas, separador detectado, linhas irregulares) e árvore de JSON.
- Provedores do Ctrl+K: espera, cancelamento e junção com as ações estáticas.
- Rotas novas com autenticação negada e schemas estritos.

### 10.2 Integração

- `rg` real numa pasta temporária com `.gitignore`: o índice ignora o que deve, e a busca devolve match com linha e coluna corretas.
- `fs.watch` real: criar, renomear e apagar um arquivo gera `files:changed`.
- Lixeira real via `ps-host`: o arquivo sai da pasta (o teste não esvazia a Lixeira).

### 10.3 E2E (Playwright)

- Abrir o Arquivos, navegar, abrir um `.ts`, editar e salvar. O conteúdo no disco muda.
- Mudança externa com a aba limpa recarrega sozinha. Com a aba suja, aparece a faixa de conflito.
- Recarregar a página com alteração não salva restaura o rascunho.
- Criar, renomear e mandar para a Lixeira pela árvore.
- Preview de Markdown, imagem e CSV.
- App Busca acha um texto e o clique abre o arquivo na linha certa.
- Ctrl+K acha um arquivo pelo nome e o abre.

Os e2e usam uma raiz temporária e `DEVHUB_DATA` temporário, como nas entregas anteriores.

### 10.4 Checklist manual

Atualização de `docs/checklist-manual.md` com:

- editar um arquivo do varzeapro no DEVHUB enquanto o VSCode está aberto nele, nos dois sentidos;
- Claude Code editar um arquivo aberto no DEVHUB e a faixa aparecer;
- `npm install` num projeto com a árvore aberta, sem travar a interface;
- busca de conteúdo em todo `Desktop\Codigos` com tempo aceitável;
- Lixeira de verdade e restauração pelo Windows;
- desligar o PC com alteração não salva e encontrar o rascunho depois do boot.

## 11. Critérios de pronto

- Todos os testes unitários, de integração e e2e passam, e o `typecheck` não tem erros.
- A revisão do branch inteiro está limpa.
- O usuário roda o checklist manual da E3 e aprova.
- README atualizado com os apps Arquivos e Busca, os atalhos do editor e as configurações novas.

## 12. Ajustes feitos ao escrever o plano (2026-11-03)

Estes ajustes valem sobre as seções anteriores quando houver conflito.

1. **Lixeira (3.1, 8.4, 9):** em vez de uma consulta no `ps-host`, cada pedido de Lixeira roda um PowerShell próprio com `-EncodedCommand` e chama `SHFileOperation` com `FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_NOERRORUI | FOF_SILENT`. Os caminhos já validados chegam pela variável de ambiente `DEVHUB_TRASH`, um por linha. Motivos: as consultas do `ps-host` são fixas e sem parâmetros, e a API do `Microsoft.VisualBasic` pode abrir diálogos de erro num processo oculto. O `ps-host` da E2 fica intocado. Cada lote leva cerca de 1,5 s (spike de 2026-11-03). Se o PowerShell não roda, a rota responde 503.
2. **Atualização do índice (4.2, 4.3):** depois de um lote, o índice da raiz é refeito com `rg --files` 1 s depois (2 s depois de um lote `full`). Isso mantém o `.gitignore` sempre certo. A reconstrução é pulada quando todo caminho do lote já está no índice e ainda existe (edições) ou quando todos estão dentro de `node_modules` ou `.git`.
3. **Filtro de `files:changed` (3.5, 4.3):** o servidor filtra todo evento pelo que cada conexão tem aberto, não só os caminhos ignorados. Um evento `full` vai sempre. O limite da mensagem `files:watching` cai para 300 caminhos no total, para caber no frame de 64 KB do WebSocket. A lista só serve para comparar com os caminhos dos eventos e nunca toca o disco, então é comparada como texto normalizado (`pathKey`), sem passar pelo guard.
4. **Linhas da busca (6.2):** o `rg` roda sem `--max-columns`. O servidor corta a linha em 300 caracteres e converte os offsets de bytes (UTF-8) do `rg` para posições de texto.
5. **Tabelas (3.3):** `recent_files` e `file_drafts` ganham a coluna `key` (caminho normalizado, chave primária). `path` guarda o caminho com as maiúsculas originais.
6. **Arquivos grandes (5.2):** acima de 5 MB, `read` devolve só o primeiro 1 MB (cortado na última quebra de linha), com `readOnly` e o motivo na faixa.
7. **Modo degradado (9):** continua a regra da E1. Sem banco, só `/api/health` responde, então Arquivos e Busca ficam indisponíveis.
8. **Buscas simultâneas (8.4):** no máximo 2 no servidor inteiro. A terceira cancela a mais antiga.
9. **Resultado de operações múltiplas (3.4):** `{ done: [{ from, to }], failed: [{ path, error }] }`. `to` é o novo caminho em mover e copiar e `null` na Lixeira.
10. **Status git na árvore (3.1):** `git status --porcelain=v1 -z --ignored` com cache de 3 s por repositório. As entradas `!!` marcam os itens ignorados.
11. **Dependências (3.2):** entram também `@codemirror/autocomplete` (fechar parênteses) e `@lezer/highlight` (cores do tema).
12. **Rascunhos (3.4):** `GET /api/files/drafts` lista sem o conteúdo. `GET /api/files/drafts?path=` devolve um rascunho com o conteúdo.
13. **Explorer (5.5):** "abrir no Explorer" com um arquivo usa `explorer.exe /select,"<caminho>"` com `windowsVerbatimArguments`.
14. **PDF cru (8.3):** o PDF sai sem `Content-Security-Policy: sandbox`, porque o Chrome não abre o visualizador de PDF num documento sandboxed. Ele mantém o tipo fixo, `nosniff` e `inline`. As imagens (inclusive SVG) continuam com `sandbox`.
15. **Raiz que some (4.3, 9):** `missing` em `/api/files/roots` reflete a existência da pasta no último `sync` (quando projetos ou Configurações mudam). Enquanto isso, o watcher caído tenta voltar a cada 30 s e, ao voltar, manda um lote `full`.
