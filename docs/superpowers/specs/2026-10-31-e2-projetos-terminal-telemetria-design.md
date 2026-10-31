# DEVHUB OS · E2 Projetos, Terminal e Telemetria — Design

**Data:** 2026-10-31
**Status:** aprovado em brainstorming, aguardando revisão da spec escrita
**Autor:** Nicolas F. Máximo, com Claude
**Base:** E1 Fundação (`main` 0f0b8cc). A spec da E1 está em `2026-10-29-e1-fundacao-design.md`.

## 1. Contexto

A E1 entregou o shell: boot, desktop 3D, janelas, espaços de trabalho, dock, Ctrl+K, notificações e autostart. Os apps de trabalho ainda são placeholders. A E2 transforma o DEVHUB no lugar onde o Nicolas trabalha nos projetos. Ela descobre os projetos sozinha, dá um espaço a cada um, traz um terminal real e mostra o que a máquina e os projetos estão fazendo.

### 1.1 Objetivo da E2

1. **Projetos:** varrer a pasta de códigos, listar os projetos com stack e estado de git, e abrir cada um no seu próprio espaço de trabalho.
2. **Terminal:** shell interativo real, com abas e sessões que sobrevivem ao fechamento da janela e ao recarregamento da página.
3. **Telemetria:** métricas do sistema, processos e portas por projeto, histórico de 24 h e alertas.
4. **Manter ligado:** impedir que o script de desligamento por inatividade desligue o PC enquanto um projeto roda.

### 1.2 Fora do escopo da E2

- Ações de git (commit, push, diff, branch): E4.
- Explorador de arquivos e busca global: E3.
- Sessões de terminal que sobrevivem ao reinício do servidor.
- Temperatura e GPU que exijam driver ou privilégio de administrador.
- Alterar a tarefa agendada ou o script de desligamento do usuário.

## 2. Decisões tomadas no brainstorming

| Tema | Decisão |
|---|---|
| Fonte dos projetos | Varredura automática da raiz (padrão `Desktop\Codigos`, 1 nível) com ajustes manuais: esconder, fixar, adicionar pastas de fora |
| Abrir projeto | Cada projeto ganha um espaço de trabalho próprio, com layout salvo |
| Terminal | Interativo (node-pty + xterm.js), com abas e sessões persistentes no servidor |
| Telemetria | Sistema + processos por projeto + histórico de 24 h + alertas |
| Painel do projeto | Visão geral + git só leitura |
| Desligamento automático | Modo "manter ligado" via pedido de tela ligada ao Windows; o script fica intocado |
| Efeito colateral aceito | Com o modo ativo, a tela não apaga sozinha |
| Abordagem técnica | Tudo no servidor Fastify atual, com coletores nativos (sem `worker_thread`, sem `systeminformation`) |

## 3. Arquitetura

A E2 segue o padrão da E1. Um módulo do servidor emite eventos no `bus`, o WebSocket de eventos os repassa e um store Zustand no front os recebe. A única exceção é o terminal, que usa um WebSocket próprio por sessão para que o fluxo de bytes não atrase os eventos.

### 3.1 Módulos novos no servidor

| Arquivo | Responsabilidade |
|---|---|
| `server/projects/scan.ts` | Varre as raízes (1 nível) e detecta git, `package.json`, scripts, stack e README. Função pura sobre o sistema de arquivos. |
| `server/projects/registry.ts` | Junta a varredura com os ajustes salvos e reage a pastas criadas ou apagadas na raiz (`fs.watch`). Emite `projects`. |
| `server/projects/git.ts` | Lê `git status --porcelain=v2 --branch` e `git log -1 --format=%ct`. Cache de 30 s, invalidado quando `.git/HEAD` ou `.git/index` mudam. Emite `project:git`. |
| `server/pty/sessions.ts` | Gerenciador de sessões node-pty: id, projeto, cwd, shell, PID, título, estado e buffer de rolagem. Emite `pty:list`. |
| `server/pty/ws.ts` | Rota WebSocket `/ws/pty/:id`: envia o buffer, depois o fluxo ao vivo; recebe teclas e redimensionamento. |
| `server/telemetry/system.ts` | CPU por núcleo, RAM e uptime a cada 1 s (`node:os`). Rede (2 s) e disco (30 s) via `ps-host`. |
| `server/telemetry/ps-host.ts` | Um processo PowerShell persistente que executa consultas CIM fixas, com fila, timeout e reinício. |
| `server/telemetry/procs.ts` | A cada 3 s monta a árvore de processos de cada sessão PTY, soma CPU e RAM e cruza com as portas em Listen. Emite `procs`. |
| `server/telemetry/history.ts` | Grava uma amostra a cada 10 s e apaga as que passam de 24 h. Atende `GET /api/telemetry/history`. |
| `server/telemetry/alerts.ts` | Avalia as regras de alerta e cria notificações da E1. |
| `server/keepawake.ts` | Liga e desliga o processo que pede tela ligada ao Windows. Emite `keepawake`. |

O `server/telemetry.ts` atual vira `server/telemetry/system.ts`. O evento `telemetry` mantém os campos da E1 e ganha campos novos, para que o front da E1 continue funcionando durante a transição.

### 3.2 Dependências novas

- `@lydell/node-pty`: fork do node-pty com binários prontos para Windows e Node 24. Não exige compilador C++.
- `@xterm/xterm`, `@xterm/addon-fit` e `@xterm/addon-web-links` no front.

Os gráficos usam canvas próprio. A E2 não adiciona biblioteca de gráficos.

### 3.3 Dados (migração 2)

```sql
CREATE TABLE projects_prefs (
  path TEXT PRIMARY KEY,        -- caminho absoluto normalizado
  hidden INTEGER NOT NULL DEFAULT 0,
  pinned INTEGER NOT NULL DEFAULT 0,
  extra INTEGER NOT NULL DEFAULT 0   -- 1 = adicionado manualmente, fora das raízes
);
CREATE TABLE project_workspaces (
  project_path TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE
);
CREATE TABLE telemetry_samples (
  ts INTEGER PRIMARY KEY,       -- epoch ms
  cpu REAL NOT NULL,
  ram_used INTEGER NOT NULL,
  ram_total INTEGER NOT NULL,
  net_rx INTEGER NOT NULL,      -- bytes/s
  net_tx INTEGER NOT NULL,
  disk_json TEXT NOT NULL       -- [{ mount, used, total }]
);
```

A tabela `settings` ganha três chaves: `projectRoots` (lista, padrão `[<home>\Desktop\Codigos]`), `defaultShell` (`pwsh` | `powershell` | `gitbash`, padrão o primeiro que existir) e `keepAwake` (`auto` | `on` | `off`, padrão `auto`).

Apagar um espaço de trabalho remove o vínculo com o projeto (cascade). Abrir o projeto de novo cria outro espaço.

### 3.4 API nova

| Método e rota | Função |
|---|---|
| `GET /api/projects` | Lista de projetos (varredura + ajustes + git em cache) |
| `PATCH /api/projects` | `{ path, hidden?, pinned? }` |
| `POST /api/projects/extra` | `{ path }` adiciona pasta fora das raízes; valida que existe e é diretório |
| `DELETE /api/projects/extra` | `{ path }` remove pasta extra |
| `POST /api/projects/rescan` | Força nova varredura |
| `GET /api/projects/workspace?path=` | Id do espaço vinculado ou `null` |
| `PUT /api/projects/workspace` | `{ path, workspaceId }` grava o vínculo |
| `POST /api/projects/open-external` | `{ path, target: 'vscode' \| 'explorer' }` |
| `GET /api/pty` | Sessões ativas |
| `POST /api/pty` | `{ cwd, shell?, projectPath?, title?, command? }` cria sessão e devolve `{ id }` |
| `DELETE /api/pty/:id` | Encerra a sessão (mata a árvore de processos) |
| `WS /ws/pty/:id` | Fluxo do terminal |
| `GET /api/telemetry/history?range=5m\|1h\|24h` | Amostras, reduzidas a no máximo 360 pontos |
| `PUT /api/keepawake` | `{ mode: 'auto' \| 'on' \| 'off' }` |

`command` em `POST /api/pty` serve aos botões de script. Ele precisa ser o nome de um script do `package.json` do projeto. O servidor monta `npm run <nome>` e o envia ao shell. O cliente não manda linha de comando livre.

### 3.5 Eventos novos no WebSocket de eventos

| Tipo | Dados |
|---|---|
| `projects` | Lista completa de projetos |
| `project:git` | `{ path, git }` quando o estado de git de um projeto muda |
| `pty:list` | Sessões ativas com estado (`running` \| `exited`), código de saída e se há filho vivo |
| `procs` | `{ [projectPath]: [{ pid, name, cpu, ram, ports }] }` |
| `telemetry` | Campos da E1 + `cores`, `netRx`, `netTx`, `disks`, `uptime` |
| `keepawake` | `{ mode, active, reason, procs, error? }` |

## 4. Projetos

### 4.1 Varredura e detecção

O scanner lista as subpastas diretas de cada raiz e as pastas extras. Ele ignora pastas ocultas, `node_modules` e as que começam com `.` ou `_`. Para cada pasta, ele detecta:

- **git:** existe `.git` (pasta ou arquivo).
- **Node:** existe `package.json`; lê `name`, `scripts` e as dependências.
- **Stack:** regras simples em ordem. `next` = Next.js, `vite` + `react` = React, `fastify`/`express` = Node API, `pyproject.toml`/`requirements.txt` = Python, `*.csproj` = .NET. Sem nenhuma regra, mostra só "git" ou "pasta".
- **README:** os primeiros 600 caracteres de `README.md`, sem markdown.

Uma pasta conta como projeto se tiver git, `package.json`, `pyproject.toml`, `requirements.txt` ou `*.csproj`. As demais aparecem só no filtro "Escondidos", para que o usuário possa promovê-las.

### 4.2 Git só leitura

Para cada projeto com git, o painel mostra branch, commits à frente e atrás do upstream, quantidade de arquivos alterados e não rastreados e a data do último commit. Os comandos rodam com `execFile` (argumentos em array), timeout de 5 s e no máximo 2 projetos ao mesmo tempo. Sem upstream, o painel omite "à frente/atrás".

### 4.3 App Projetos

Grade de cartões, com fixados primeiro e depois ordem alfabética. Filtros: Todos, Rodando, Pendências (commits sem push ou arquivos alterados) e Escondidos. Campo de filtro por nome.

- Clique abre o espaço do projeto (4.4).
- Menu de contexto: fixar ou desafixar, esconder ou mostrar, abrir no VSCode, abrir pasta, e remover (só para pastas extras).
- Botão "+ Adicionar pasta" pede um caminho, com o campo de texto validado pelo servidor.

Mockup aprovado: `.superpowers/brainstorm/558-1793470015/content/e2-projects-telemetry.html`.

### 4.4 Abrir um projeto

1. O front consulta o espaço vinculado ao projeto.
2. Se existe, troca para ele com a transição da E1 (varredura amarela e movimento de câmera). O layout salvo volta.
3. Se não existe, cria um espaço com o nome do projeto, grava o vínculo e abre o layout inicial: `ProjectPanel` encaixado à esquerda (`snap: left`) e `Terminal` à direita com uma aba no cwd do projeto.
4. Se a pasta do projeto sumiu, o painel mostra "pasta não encontrada" com as ações remover vínculo ou localizar.

### 4.5 Painel do projeto (`ProjectPanel`)

Mostra nome, stack, caminho, git só leitura (pendências em amarelo), botões dos scripts do `package.json` com estado, portas ativas com link para abrir no navegador, prévia do README e atalhos (VSCode, Pasta, + Terminal).

Mockup aprovado: `.superpowers/brainstorm/558-1793470015/content/e2-workspace.html`.

### 4.6 Botões de script

- O clique cria uma aba no Terminal do espaço, com título igual ao nome do script, e executa `npm run <script>` nela.
- Enquanto a sessão tiver processo filho vivo, o botão mostra "rodando ●". Um novo clique foca a aba em vez de abrir outra.
- Se o processo sair com código diferente de 0, a E2 cria a notificação "<script> do <projeto> caiu (código N)".

### 4.7 Abrir fora do DEVHUB

`open-external` executa `code <path>` para o VSCode e `explorer.exe <path>` para a pasta, sempre via `execFile`. O caminho precisa ser de um projeto registrado.

## 5. Terminal

### 5.1 Sessões no servidor

- Cada sessão é um processo node-pty com o shell escolhido, no cwd validado (8.2).
- O buffer de rolagem guarda os últimos 512 KB de saída por sessão. Ao reconectar, o cliente recebe esse buffer antes do fluxo ao vivo.
- A sessão continua viva sem cliente conectado. Várias conexões na mesma sessão recebem a mesma saída. O tamanho do terminal segue a última conexão que mandou redimensionamento.
- Limite de 16 sessões. A 17ª recebe erro 429 com mensagem clara.
- Quando o shell sai, a sessão fica em estado `exited` com o código de saída até o usuário fechar a aba ou reiniciar.
- "Tem processo filho vivo" é calculado pela árvore de processos do `ps-host` (6.2).
- Encerrar uma sessão mata a árvore inteira (`taskkill /T /F /PID`), não só o shell.
- Quando o servidor desliga, todas as sessões são encerradas.

### 5.2 Protocolo de `/ws/pty/:id`

- Servidor para cliente: mensagens binárias com a saída do PTY. Mensagens de texto JSON para controle: `{ t: 'exit', code }` e `{ t: 'replay-end' }`.
- Cliente para servidor: texto JSON. `{ t: 'in', d }` para teclas e `{ t: 'resize', cols, rows }` para redimensionar.
- Sessão inexistente: o servidor fecha com o código 4404, e o front mostra "sessão encerrada, reiniciar?".

### 5.3 App Terminal

- Uma janela tem várias abas. Cada aba guarda o id da sessão nas `props` da janela, que a E1 já persiste.
- O título da aba mostra o nome do script ou o nome do shell. Um ponto ciano indica processo filho rodando.
- O rodapé da aba ativa mostra o shell e o consumo da sessão (CPU e RAM, de `procs`).
- Fechar uma aba com processo filho vivo pede confirmação. Sem filho, fecha direto.
- Fechar a janela pergunta "manter as sessões rodando em segundo plano?". "Sim" desconecta. "Não" encerra as sessões.
- Sessões sem janela aparecem no app Terminal na seção "sessões em segundo plano", com a opção de reconectar ou encerrar.
- Links (`http://localhost:3000`) são clicáveis e abrem no navegador.
- Cores do xterm seguem a paleta da E1 (fundo `#050205`, cursor amarelo, ciano para links).
- Ctrl+Shift+C e Ctrl+Shift+V copiam e colam. Ctrl+C sem seleção vai para o processo.

### 5.4 Ctrl+K

A paleta ganha "Abrir projeto <nome>", "Novo terminal aqui", "Rodar <script> de <projeto>" e "Manter ligado: auto / ligado / desligado".

## 6. Telemetria

### 6.1 Sistema

- A cada 1 s: CPU total e por núcleo (`os.cpus`), RAM (`os.totalmem`/`os.freemem`), rede em bytes/s e uptime.
- A cada 30 s: disco por unidade, via `ps-host` (`Win32_LogicalDisk`, `DriveType=3`).
- Rede: `ps-host` lê `Win32_PerfFormattedData_Tcpip_NetworkInterface` a cada 2 s e soma as interfaces. Entre leituras, o evento repete o último valor.
- Temperatura e GPU: o servidor tenta `MSAcpi_ThermalZoneTemperature` uma vez no início. Se falhar, os cards ficam escondidos durante toda a execução.

### 6.2 PowerShell host (`ps-host.ts`)

- O servidor abre um `powershell.exe -NoProfile -NonInteractive -Command -` e o mantém vivo.
- Cada consulta tem um nome fixo (`disks`, `net`, `procTree`, `listenPorts`, `thermal`) mapeado para um script embutido no servidor. O cliente nunca envia código.
- O servidor escreve a consulta no stdin com um id. O script responde com uma linha JSON delimitada por marcador.
- Timeout de 5 s por consulta. Depois de 3 timeouts seguidos, o host é reiniciado com espera crescente (1 s, 2 s, 4 s… até 30 s).
- Enquanto o host está fora, os dados que dependem dele aparecem como "indisponível". CPU, RAM e uptime continuam.

### 6.3 Processos e portas por projeto

- A cada 3 s, com pelo menos uma sessão PTY ativa: `procTree` (`Win32_Process` com `ProcessId`, `ParentProcessId`, `Name`, `WorkingSetSize`, `KernelModeTime` e `UserModeTime`) e `listenPorts` (`Get-NetTCPConnection -State Listen`).
- Para cada sessão, a função `procs.ts` percorre os descendentes do PID do shell. A CPU de cada processo é a diferença de tempo de CPU entre duas amostras, dividida pelo intervalo e pelo número de núcleos.
- As portas em Listen cujo `OwningProcess` está na árvore são atribuídas ao projeto da sessão.
- Sem sessões ativas, a coleta para.

### 6.4 Histórico

- Uma amostra a cada 10 s: média da CPU no período, RAM, rede e disco.
- No máximo 8.640 linhas (24 h). A limpeza roda a cada 10 min.
- `GET /api/telemetry/history` reduz a série a no máximo 360 pontos pela média por balde.

### 6.5 Alertas

| Regra | Condição | Repetição |
|---|---|---|
| RAM alta | > 90% por 30 s seguidos | no máximo 1 a cada 15 min |
| Disco cheio | unidade com < 10% livre | no máximo 1 a cada 6 h por unidade |
| Processo caiu | sessão de script sai com código ≠ 0 | sempre |
| Manter ligado falhou | ver 7.3 | sempre |

Os alertas viram notificações da E1 (`warn` ou `error`) e, portanto, toasts.

### 6.6 App Telemetria

Cartões de CPU, RAM, disco (amarelo acima de 85%, vermelho acima de 95%) e rede. Gráfico de linha de CPU e RAM com seletor de 5 min, 1 h e 24 h, desenhado em canvas e atualizado pelo WebSocket. Barras por núcleo. Tabela de processos dos projetos com portas clicáveis. Mockup aprovado: `e2-projects-telemetry.html`.

A topbar da E1 continua mostrando CPU e RAM nos chips.

## 7. Manter ligado

### 7.1 Como funciona

O script do usuário (`C:\Users\Nicolas\Scripts\auto-desligar\monitor-inatividade.ps1`) já pula o desligamento quando o Windows indica `ES_DISPLAY_REQUIRED` em `SystemExecutionState`. O DEVHUB usa essa regra e não altera o script nem a tarefa agendada.

Quando o modo precisa estar ativo, `keepawake.ts` abre um processo PowerShell oculto que chama `SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED)` e fica em espera até ser encerrado. Encerrar o processo desfaz o pedido. Se o servidor cair, o Windows desfaz o pedido junto com o processo, e o PC nunca fica preso ligado.

### 7.2 Quando fica ativo

| Modo | Ativo quando |
|---|---|
| `auto` (padrão) | alguma sessão PTY tem processo filho vivo |
| `on` | sempre |
| `off` | nunca |

No modo `auto`, o pedido continua por 2 min depois que o último processo termina, para evitar liga e desliga em sequência.

### 7.3 Falhas

Se o processo de keep-awake morrer sem ter sido encerrado pelo servidor, o servidor tenta abri-lo de novo uma vez. Se falhar, o estado passa a `error`, o chip fica vermelho ("manter ligado falhou") e uma notificação é criada. O chip nunca mostra "ligado" sem o processo estar vivo.

### 7.4 Indicador na topbar

Chip ao lado de CPU e RAM:
- ciano "ligado · auto (N proc)" ou "ligado · manual";
- neutro "desligamento: normal";
- vermelho "manter ligado falhou".

O clique alterna entre `auto`, `on` e `off`.

### 7.5 Verificação inicial

O plano começa com uma verificação: com o processo de keep-awake ativo, o `CallNtPowerInformation(16)` usado pelo script precisa reportar o bit `0x2`. Se não reportar, a decisão volta ao usuário antes de seguir (a alternativa B do brainstorming era ajustar uma linha do script).

## 8. Segurança

### 8.1 Superfície nova

O terminal executa comandos na máquina do usuário. Por isso, toda rota nova fica atrás da autenticação default-deny da E1, e o servidor continua escutando só em `127.0.0.1`. Todo upgrade de WebSocket, inclusive `/ws/pty/*`, confere o cookie e o cabeçalho `Origin` com a mesma regra da E1 (origens de dev só com `--dev`).

### 8.2 Validação de caminhos

- `cwd`, `path` e pastas extras são resolvidos com `fs.realpath` e normalizados (letra de unidade, barras, maiúsculas e minúsculas).
- `cwd` precisa estar dentro de uma raiz configurada ou de um projeto registrado, comparado após a resolução. Isso bloqueia `..` e links que escapam.
- `open-external` e os vínculos de espaço só aceitam projetos registrados.

### 8.3 Execução de processos

- O shell vem de uma lista fixa: `pwsh`, `powershell` e Git Bash (procurado nos caminhos padrão de instalação). O cliente escolhe pela chave, nunca pelo caminho.
- `git`, `code`, `explorer.exe`, `taskkill` e `powershell` rodam com `execFile` e argumentos em array. Nada é montado por concatenação.
- As consultas do `ps-host` são scripts fixos do servidor. Os únicos parâmetros vêm de valores numéricos validados (PIDs).
- Nome de script do `package.json` precisa casar com `^[\w:.-]+$` e existir no arquivo antes de ser enviado ao shell.

### 8.4 Limites

16 sessões, 512 KB de buffer por sessão, mensagens do cliente com no máximo 64 KB e redimensionamento limitado a 500 colunas × 200 linhas.

## 9. Tratamento de erros

| Falha | Comportamento |
|---|---|
| node-pty não carrega | Servidor sobe sem terminal. `/api/pty` responde 503 com o motivo. App Terminal mostra o erro. O resto funciona. |
| `ps-host` trava ou morre | Timeout, reinício com espera crescente, dados dependentes marcados como indisponíveis (6.2). |
| git ausente ou repositório quebrado | Linha de git mostra "git indisponível". Resto do painel normal. |
| Raiz inexistente ou sem permissão | Aviso no app Projetos com botão para trocar a raiz em Configurações. |
| Pasta de projeto sumiu | Painel mostra "pasta não encontrada" (4.4). |
| Sessão PTY sai | Aba mostra código de saída e "reiniciar". Script com código ≠ 0 gera notificação. |
| Servidor reinicia | Sessões morrem. Abas mostram "sessão encerrada, reiniciar?" e reabrem no mesmo cwd. |
| Keep-awake falha | Estado `error`, chip vermelho e notificação (7.3). |
| Falha ao gravar histórico | Amostra descartada, ao vivo continua, aviso no log. |
| Banco em modo degradado (E1) | Projetos funcionam sem ajustes e sem vínculos salvos. Histórico desligado. Terminal funciona. |

## 10. Testes

### 10.1 Unitários (Vitest)

- `scan`: pasta temporária com projetos falsos (Next, Vite+React, Python, só git, pasta vazia, `node_modules`).
- Parser de `git status --porcelain=v2 --branch` com fixtures (limpo, à frente/atrás, sem upstream, HEAD destacado).
- Parsers das saídas do `ps-host` com fixtures, e o protocolo de fila, timeout e reinício com um processo falso.
- Árvore de processos, cálculo de CPU e atribuição de portas.
- Regras de alerta com relógio falso.
- Máquina de estados do keep-awake (`auto`/`on`/`off`, carência de 2 min, falha e nova tentativa).
- Retenção e redução do histórico.
- Validação de `cwd`, shell, nome de script e caminhos extras, incluindo tentativas de escape.
- Gerenciador de sessões com PTY falso: buffer, limite de 16, estado `exited`, várias conexões.
- Rotas novas, incluindo autenticação negada e `Origin` inválida no `/ws/pty`.

### 10.2 Integração

- node-pty real: sessão PowerShell executa `echo devhub`, e uma reconexão recebe o buffer com a saída.
- `ps-host` real: consulta `disks` retorna pelo menos a unidade C:.

### 10.3 E2E (Playwright)

- Abrir projeto pela primeira vez cria o espaço com painel e terminal. Abrir de novo volta ao mesmo espaço.
- Digitar no terminal mostra a saída. Recarregar a página mantém a sessão e a tela.
- Botão de script vira "rodando" e foca a aba no segundo clique.
- App Telemetria renderiza os cartões e o gráfico.
- Chip de manter ligado alterna entre os modos.

Os e2e usam uma raiz temporária com projetos falsos e `DEVHUB_DATA` temporário, como na E1.

### 10.4 Checklist manual

Atualização de `docs/checklist-manual.md` com:
- verificação do keep-awake com o script de desligamento real (o log do script não registra aviso enquanto um `npm run dev` roda);
- portas reais do varzeapro aparecendo na Telemetria;
- desempenho com 4 terminais abertos e o 3D em qualidade total;
- programas interativos no terminal (`claude`, `git` com prompt, `npm init`).

## 11. Critérios de pronto

- Todos os testes unitários, de integração e e2e passam, e o `typecheck` não tem erros.
- A revisão do branch inteiro está limpa.
- O usuário roda o checklist manual da E2 e aprova.
- README atualizado com os apps novos, os atalhos do terminal e o modo manter ligado.

## 12. Ajustes feitos ao escrever o plano (2026-10-31)

Estas decisões substituem o texto das seções acima onde houver conflito.

1. **Verificação do manter ligado (7.5) já feita.** Com o processo segurando `ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED`, `CallNtPowerInformation(16)` passou de `0x1` para `0x3` e voltou para `0x1` quando o processo morreu. O script do usuário continua intocado.
2. **O processo de manter ligado vigia o servidor.** No Windows, um filho não morre junto com o pai. O script do processo confere a cada 5 s se o PID do servidor ainda existe e sai quando ele some.
3. **Sem evento `project:git`.** O registro reenvia a lista completa em `projects` (com atraso de 200 ms para agrupar mudanças). Um cliente que conecta recebe o último estado pela reprodução de eventos do `/ws`.
4. **Reprodução no `/ws`.** Ao conectar, o servidor envia o último evento de `telemetry`, `projects`, `pty:list`, `procs` e `keepawake`.
5. **Botões de script encerram a sessão junto com o script.** A aba executa `npm run <script>; exit $LASTEXITCODE` (PowerShell) ou `npm run <script>; exit $?` (Git Bash). O código de saída da sessão é o do script, e "reiniciar" roda o script de novo. Ctrl+C (código `0xC000013A`) não gera alerta.
6. **`POST /api/pty` usa `script` em vez de `command`.** `cwd` é opcional; o padrão é a pasta do projeto ou a primeira raiz válida. Nova rota `GET /api/pty/shells` lista os shells encontrados.
7. **Sem `GET /api/projects/workspace`.** Cada projeto já traz `workspaceId` na lista.
8. **Sem `PUT /api/keepawake`.** O modo é a configuração `keepAwake`, alterada por `PUT /api/settings`.
9. **Modo degradado do banco igual à E1.** O boot já para com o erro do banco, então o front não chega a usar Projetos ou Terminal nesse modo. A última linha da tabela da seção 9 deixa de valer.
10. **Gráfico da Telemetria recarrega o histórico a cada 10 s** em vez de receber pontos pelo WebSocket. Os cartões continuam ao vivo.
11. **Painel de projeto sem pasta:** mostra "pasta não encontrada" e, para pastas extras, o botão remover. A ação "localizar" fica fora.
12. **Ambiente dos shells sem `DEVHUB_TOKEN`.** O servidor remove essa variável antes de abrir o shell.
13. **PowerShell 7 não está instalado nesta máquina.** A lista de shells inclui `pwsh` só quando o executável existe. O padrão aqui fica Windows PowerShell.
