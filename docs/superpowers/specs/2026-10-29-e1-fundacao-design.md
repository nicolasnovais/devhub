# DEVHUB OS · E1 Fundação — Design

**Data:** 2026-10-29
**Status:** aprovado em brainstorming, aguardando revisão da spec escrita
**Autor:** Nicolas F. Máximo, com Claude

## 1. Contexto

O DEVHUB OS é o ambiente local onde o Nicolas gerencia todos os seus projetos de desenvolvimento. Ele se comporta como um sistema operacional: tem boot, desktop 3D, janelas, espaços de trabalho, dock e paleta de comandos. A estética mistura o HUD do Homem de Ferro com a paleta de Cyberpunk 2077 e usa 3D real.

### 1.1 Roteiro completo

Cada entrega tem seu próprio ciclo de spec, plano e implementação, e cada uma fica utilizável ao terminar.

| # | Entrega | Resultado |
|---|---|---|
| **E1** | **Fundação OS** | boot, desktop com janelas, espaços, dock, Ctrl+K, notificações, 3D com modo eco, autostart |
| E2 | Projetos + Terminal + Telemetria | controle real dos servidores, terminal embutido, métricas completas |
| E3 | Arquivos + busca global | explorador de arquivos com preview e busca |
| E4 | Git & Deploy + Missões | status, diff, commit/push com confirmação, Vercel, Supabase, kanban |
| E5 | Gamificação | XP por ações reais, níveis, conquistas, missões diárias, chefões, perfil |
| E6 | Console Claude → voz | Claude dentro do OS via Agent SDK, depois o "Jarvis" por voz |

Esta spec cobre **somente a E1**.

### 1.2 Objetivo da E1

Ao ligar o PC, o DEVHUB sobe sozinho, executa o boot e deixa o Nicolas num desktop 3D funcional, com janelas de verdade, espaços salvos, dock, Ctrl+K e notificações. Os apps das próximas entregas aparecem na dock com o selo "chega na E2/E3/…" e não fingem funcionar.

### 1.3 Fora do escopo da E1

Tela de bloqueio, gamificação, modo foco (inclusive pausar o auto-desligamento do PC), apps de Projetos, Arquivos, Terminal, Git, Missões e Telemetria detalhada, e console Claude.

## 2. Identidade visual

A identidade foi validada por mockups (`.superpowers/brainstorm/*/content/devhub-os.html`).

- **Paleta:** amarelo `#fcee0a` como acento principal, ciano `#00e5f5` para estado positivo e dados, vermelho `#c9184a` e `#ff4d6d` para alerta e ação destrutiva. Fundo quase preto `#07020a`.
- **Texto:** `#f1ecee` para texto principal e `#b3a9ad` para secundário. Vermelho escuro nunca é usado como cor de texto comum.
- **Fontes:** Chakra Petch para títulos e botões, JetBrains Mono para o corpo. O corpo tem no mínimo 13px e os rótulos no mínimo 11px, com espaçamento entre letras de até 1px.
- **Cards e janelas:** planos (sem inclinação 3D no texto), fundo opaco a 90%, borda de 1px, canto superior direito cortado e um traço amarelo no topo.
- **Contraste:** todo texto atende WCAG AA sobre o fundo do card.
- **3D:** Three.js direto (o código do mockup aprovado), com materiais físicos (metal, vidro com refração), reflexos, sombras, bloom contido e grão de filme. A peça central é um núcleo giroscópico mecânico com esfera de células de dados. Ao fundo há uma chuva de glifos fraca, em ciano e vermelho.

## 3. Arquitetura

```
devhub/
  server/          Node 24 + Fastify + @fastify/websocket (TypeScript executado direto pelo Node 24)
    index.ts       inicialização, rotas, arquivos estáticos
    auth.ts        token e cookie
    db.ts          SQLite (node:sqlite) e migrations
    routes/        workspaces, settings, notifications, health
    telemetry.ts   amostra de CPU/RAM a cada 1s via WebSocket
  web/             Vite + React + TypeScript + Three.js + Zustand
    src/boot/      sequência de boot
    src/scene/     cena 3D e níveis de qualidade
    src/shell/     topbar, dock, abas de espaços, paleta, toasts
    src/wm/        gerenciador de janelas (store, encaixe, janela)
    src/apps/      Configurações, Notificações, Sobre, placeholders
    src/lib/       cliente da API, WebSocket, sons
  scripts/         autostart (PowerShell + VBS) e supervisor
  data/            devhub.db, config.json e logs (fora do git)
  tests/           Vitest (unit/integração) e Playwright (e2e)
```

### 3.1 Execução

- `npm run dev` sobe o servidor (porta 7777) e o Vite (com proxy para a API e o WebSocket).
- `npm run build` gera `web/dist`.
- `npm start` serve `web/dist` e a API em `127.0.0.1:7777`.

### 3.2 Segurança

- O servidor escuta somente em `127.0.0.1`.
- Na primeira execução, o servidor gera um token aleatório de 32 bytes e o grava em `data/config.json`.
- O lançador abre `http://127.0.0.1:7777/auth?t=<token>`. O servidor troca o token por um cookie `HttpOnly`, `SameSite=Strict`, e redireciona para `/` sem o token na URL. A mesma rota funciona no modo dev, via proxy do Vite.
- Toda rota da API e o WebSocket exigem o cookie válido e respondem 401 sem ele. A rota `/` sem cookie mostra uma página "acesso negado" com instrução para usar o atalho.
- O servidor valida o cabeçalho `Origin` no WebSocket e em requisições que alteram estado, para bloquear chamadas vindas de outros sites abertos no navegador.

### 3.3 Dados (SQLite)

```sql
settings      (key TEXT PRIMARY KEY, value TEXT)            -- JSON por chave
workspaces    (id TEXT PRIMARY KEY, name TEXT, position INTEGER, created_at TEXT)
windows       (id TEXT PRIMARY KEY, workspace_id TEXT, app_id TEXT,
               x REAL, y REAL, w REAL, h REAL, z INTEGER,
               state TEXT,       -- normal | minimized | maximized | snapped
               snap TEXT,        -- left | right | tl | tr | bl | br | null
               props TEXT)       -- JSON específico do app
notifications (id TEXT PRIMARY KEY, kind TEXT, title TEXT, body TEXT,
               created_at TEXT, read INTEGER)
schema_version (version INTEGER)
```

As posições das janelas são frações da área útil (0 a 1) e não pixels. Assim o layout sobrevive a mudanças de resolução.

### 3.4 API

| Método | Rota | Função |
|---|---|---|
| GET | `/api/health` | estado do servidor, banco e versão (usado no boot) |
| GET | `/api/system` | versão, uptime, pasta de dados e status do autostart (app Sobre) |
| GET/PUT | `/api/settings` | ler e gravar configurações |
| GET/POST | `/api/workspaces` | listar e criar espaços |
| PATCH/DELETE | `/api/workspaces/:id` | renomear, reordenar e apagar |
| PUT | `/api/workspaces/:id/windows` | gravar o layout completo do espaço |
| GET/POST | `/api/notifications` | listar e criar |
| PATCH | `/api/notifications/:id` | marcar como lida |
| WS | `/ws` | eventos: `telemetry`, `notification` |

## 4. Shell e gerenciador de janelas

### 4.1 Topbar

Da esquerda para a direita: nome do espaço atual, abas de espaços, busca (abre o Ctrl+K), chips de CPU e RAM com dados reais, sino de notificações com contador e relógio.

### 4.2 Dock

A dock fica na lateral esquerda, com ícones dos apps fixados e um ponto marcando os apps abertos no espaço atual. Clicar num app abre, foca ou alterna minimizar/restaurar. Apps das próximas entregas mostram o selo "E2", "E3" etc. e, ao clicar, abrem uma janela que explica o que virá.

### 4.3 Janelas

- Barra de título com ícone, nome e botões minimizar, maximizar e fechar. Duplo clique na barra maximiza ou restaura.
- Arrastar pela barra e redimensionar pelas quatro bordas e quatro cantos. Tamanho mínimo de 320×200px.
- A janela focada tem borda amarela e fica no topo da pilha.
- Cada janela roda dentro de um *error boundary*. Um app que quebra mostra "o app travou · reabrir" e não derruba o desktop.

### 4.4 Encaixe

- Arrastar até a borda esquerda ou direita encaixa a janela em metade da tela.
- Arrastar até um canto encaixa em um quarto.
- Arrastar até o topo maximiza.
- Durante o arraste, uma prévia translúcida amarela mostra a área de destino.
- Teclado: `Alt+←` e `Alt+→` encaixam em metade, `Alt+↑` maximiza e `Alt+↓` restaura ou minimiza.
- Arrastar uma janela encaixada para longe da borda restaura o tamanho anterior.

### 4.5 Espaços de trabalho

- Cada espaço guarda as janelas abertas, a posição, o tamanho, o estado e a ordem de cada uma.
- Na primeira execução existe um espaço chamado "Geral".
- O usuário cria, renomeia, reordena (arrastando as abas) e apaga espaços. Apagar pede confirmação. O último espaço não pode ser apagado.
- O layout salva sozinho 500ms depois da última mudança.
- Trocar de espaço dispara a varredura amarela, a saída e entrada das janelas e o movimento da câmera 3D. Cada espaço recebe um ângulo de câmera derivado do seu índice.
- Atalhos: `Ctrl+1…9` vai ao espaço N e `Ctrl+Alt+→/←` vai ao próximo ou ao anterior.

### 4.6 Paleta de comandos (Ctrl+K)

- Abre com `Ctrl+K` ou pela busca da topbar e fecha com `Esc`.
- Filtra por texto com correspondência aproximada. Setas navegam e `Enter` executa.
- As ações vêm de um registro central. Cada app registra as próprias ações, então a paleta cresce a cada entrega sem precisar ser alterada.
- Ações da E1: abrir cada app, ir para cada espaço, criar espaço, alternar qualidade do 3D, ligar ou desligar sons e abrir notificações.

### 4.7 Notificações

- Toasts no canto inferior direito, com 4s de duração e pausa ao passar o mouse.
- Tipos: `info` (ciano), `warn` (amarelo) e `error` (vermelho).
- Todas ficam gravadas e aparecem na Central de Notificações, com a opção de marcar como lidas.

### 4.8 Apps da E1

- **Configurações:** qualidade do 3D (completo, eco, desligado ou automático), sons (liga/desliga e volume), reduzir animações, boot rápido e gerenciar espaços.
- **Notificações:** histórico com filtro por tipo.
- **Sobre:** versão, uptime do servidor, caminho dos dados e status do autostart.
- **Placeholders:** Projetos (E2), Terminal (E2), Telemetria (E2), Arquivos (E3), Git & Deploy (E4), Missões (E4), Perfil (E5) e Claude (E6).

## 5. Boot

1. O logo hexagonal se desenha e o nome "DEVHUB OS" aparece.
2. Linhas de verificação executam checagens reais, em sequência:
   - servidor responde em `/api/health`;
   - banco aberto e migrations aplicadas;
   - configurações carregadas;
   - WebSocket conectado;
   - primeira amostra de telemetria recebida;
   - cena 3D pronta, ou fallback ativo.
3. Uma barra de progresso acompanha as checagens.
4. Se uma checagem falha, a linha fica vermelha com o motivo e aparece o botão "tentar de novo". O boot não segue com dados falsos.
5. Com tudo ok, aparece "Bem-vindo de volta, Nicolas.", a tela abre como uma persiana e a câmera voa até o núcleo.

O boot dura cerca de 3s. O modo "boot rápido" dura cerca de 1s, e `Esc` pula as animações, mas não as checagens.

## 6. Cena 3D

### 6.1 Conteúdo

Núcleo giroscópico (três anéis metálicos com frestas de luz amarela), esfera de 900 células com células acesas em ciano e vermelho, cúpula de vidro, pedestal com faixa de luz, piso reflexivo escurecido, grade discreta e chuva de glifos em três camadas de profundidade.

### 6.2 Reação a eventos

- O núcleo pulsa (anéis aceleram e a luz aumenta) ao trocar de espaço e ao chegar uma notificação.
- A câmera se move suavemente até o ângulo do espaço atual e acompanha levemente o mouse.

### 6.3 Níveis de qualidade

| Nível | Conteúdo |
|---|---|
| Completo | reflexo, sombras, bloom, grão, 3 camadas de chuva, resolução até 2× |
| Eco | sem reflexo e sem sombras, 1 camada de chuva, resolução 1×, limite de 30 fps |
| Desligado | imagem estática do núcleo e gradiente, sem WebGL |

### 6.4 Economia automática (modo "automático")

- Com a aba oculta, a renderização pausa totalmente.
- Depois de 2 minutos sem interação, cai para eco e volta ao completo na próxima interação.
- Com uma janela maximizada, limita a 15 fps.
- Na primeira execução, mede o fps médio por 3s. Abaixo de 40 fps, grava eco como padrão.
- Sem suporte a WebGL, usa o nível desligado e mostra uma notificação explicando.

## 7. Autostart com o Windows

- `npm run autostart:install` cria a tarefa agendada "DEVHUB" no logon do usuário. A tarefa executa um VBS que roda o supervisor sem janela e abre o Chrome em modo app (`--app=http://127.0.0.1:7777/auth?t=<token>`, maximizado).
- `npm run autostart:remove` remove a tarefa.
- O supervisor reinicia o servidor se ele cair, até 5 vezes por minuto. Acima disso, para e grava o erro. Os logs ficam em `data/logs/`, com rotação diária e 7 dias de retenção.
- O Sobre mostra se o autostart está instalado.
- A E1 não altera a tarefa "Desligar PC por inatividade".

## 8. Sons

Os sons são sintetizados com Web Audio, sem arquivos: acorde no boot, clique ao abrir e fechar janela, aviso nos toasts e "whoosh" na troca de espaço. O volume padrão é 30% e o som pode ser desligado nas Configurações. O navegador só libera áudio após a primeira interação, então o acorde do boot toca apenas se essa interação já tiver acontecido.

## 9. Acessibilidade e movimento

- "Reduzir animações" segue `prefers-reduced-motion` e também tem chave própria. Quando ativo, troca varredura e voos de câmera por transições de opacidade curtas e para a chuva de glifos.
- Todas as ações principais funcionam pelo teclado (dock, espaços, janelas, paleta).
- Foco visível em todos os controles.

## 10. Tratamento de erros

| Situação | Comportamento |
|---|---|
| Servidor fora do ar | overlay "Conexão perdida · reconectando…" e novas tentativas com intervalo crescente (1s, 2s, 4s, até 15s) |
| WebSocket caiu | reconexão automática; os chips mostram "--" até voltar |
| Falha ao salvar layout | toast de erro e nova tentativa no próximo salvamento; o estado local é preservado |
| App quebrou | error boundary da janela com "reabrir" |
| Sem WebGL | nível desligado e notificação |
| Banco corrompido ou ilegível | boot para na checagem do banco e mostra o caminho do arquivo e o erro |

## 11. Testes

### 11.1 Unitários e integração (Vitest)

- Encaixe: zona detectada por posição do ponteiro, geometria de metade e quarto, restauração do tamanho anterior.
- Pilha de janelas: foco leva ao topo e minimizar não altera a ordem relativa das outras.
- Espaços: serialização e restauração de layout, conversão entre frações e pixels.
- Registro de ações e filtro aproximado da paleta.
- Servidor (via `fastify.inject`): 401 sem cookie, troca de token por cookie, CRUD de espaços e layouts, bloqueio de `Origin` estranho e migrations idempotentes.

### 11.2 Interface (Playwright)

- Boot completo até o desktop.
- Abrir app pela dock, arrastar, encaixar à esquerda, maximizar e restaurar.
- Criar espaço, abrir janelas, trocar de espaço, recarregar a página e conferir que tudo voltou no lugar.
- Ctrl+K: buscar e executar "abrir Configurações".
- Falha simulada do servidor mostra o overlay de reconexão.

### 11.3 Checklist manual

O visual e o 3D nos três níveis, o fps com o modo eco, o autostart após reiniciar o PC e os sons ficam num checklist que o Nicolas executa no próprio PC.

## 12. Critérios de pronto

- [ ] `npm test` e `npm run test:e2e` passam.
- [ ] Após `npm run autostart:install` e reiniciar o PC, o DEVHUB abre sozinho em modo app e completa o boot.
- [ ] Janelas, encaixe, espaços, dock, Ctrl+K e notificações funcionam como descrito.
- [ ] Layout dos espaços persiste após fechar e reabrir.
- [ ] Chips de CPU e RAM mostram dados reais.
- [ ] Modo automático pausa o 3D com a aba oculta.
- [ ] Checklist manual executado pelo Nicolas sem falhas.
