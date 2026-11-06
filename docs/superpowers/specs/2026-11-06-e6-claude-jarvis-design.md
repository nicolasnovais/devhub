# DEVHUB OS · E6 Claude e Jarvis — Design

**Data:** 2026-11-06
**Status:** aguardando revisão do usuário
**Autor:** Nicolas F. Máximo, com Claude
**Base:** branch `e5b-progressao`, ainda sem merge. A E6 nasce na branch `e6-claude-jarvis`, empilhada sobre ela.

## 1. Contexto

O app Claude ainda é um placeholder. A E6 fecha o roadmap com duas entregas na mesma branch: E6a, o console do Claude Code dentro do DEVHUB, e E6b, o Jarvis, que recebe comandos de voz.

### 1.1 Objetivo

1. **Console:** conversar com o Claude Code real em qualquer projeto, sem sair do DEVHUB.
2. **Aprovação:** editar arquivo ou rodar comando exige um clique do usuário.
3. **Conversas:** elas sobrevivem a reinícios e continuam de onde pararam.
4. **Voz:** segurar uma tecla, falar e ver o comando acontecer.
5. **Resposta falada:** o Jarvis lê as respostas em voz alta.

### 1.2 Fora do escopo

- Chave de API, cobrança por token ou escolha de modelo. O console usa o login atual do Claude Code.
- Aprovar ação por voz. Aprovação só acontece com clique.
- Palavra de ativação e microfone sempre aberto.
- Reconhecimento de fala local.
- XP por uso do console.
- Modo automático sem aprovação.

## 2. Decisões

| Tema | Decisão |
|---|---|
| Motor | Claude Code real, pelo pacote `@anthropic-ai/claude-agent-sdk`, com o login atual |
| Permissões | Leitura livre; o resto abre cartão de aprovação |
| Fala | Web Speech do Chrome, `pt-BR` |
| Ativação | Segurar F8 ou clicar no microfone do topo |
| Resposta | `speechSynthesis` com voz pt-BR do Windows |

### 2.1 Spike

Teste feito em 2026-11-06 com a versão 0.3.318 do SDK e o CLI 2.1.319:

- O SDK autenticou com o login atual, sem chave (`apiKeySource: none`).
- `canUseTool` recebeu o pedido de `Write`; a negativa impediu a criação do arquivo e o modelo explicou o bloqueio.
- `includePartialMessages` entrega texto em streaming.
- O pacote ocupa cerca de 380 MB em `node_modules`, porque traz o binário nativo.

## 3. E6a · Servidor

### 3.1 Módulos

- `server/claude/manager.ts`: guarda as conversas ativas, recebe `query` por injeção e traduz mensagens do SDK em eventos.
- `server/claude/permissions.ts`: decide o que passa direto e mantém aprovações pendentes.
- `server/claude/routes.ts`: API HTTP.

### 3.2 Dados

```sql
CREATE TABLE claude_chats (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, project_path TEXT NOT NULL,
  sdk_session_id TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE TABLE claude_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT, chat_id TEXT NOT NULL REFERENCES claude_chats (id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('user', 'assistant', 'tool', 'error')), body TEXT NOT NULL, at INTEGER NOT NULL
);
```

`kind = 'tool'` guarda em `body` um JSON com ferramenta, resumo e resultado: aprovado, negado ou automático. O título vem dos primeiros 60 caracteres da primeira mensagem. O texto parcial só vai para o banco quando a mensagem termina.

### 3.3 API

| Rota | Função |
|---|---|
| `GET /api/claude/chats` | Lista conversas |
| `POST /api/claude/chats` | Cria conversa com `projectPath` |
| `GET /api/claude/chats/:id` | Conversa, mensagens, estado e aprovação pendente |
| `POST /api/claude/chats/:id/messages` | Envia texto; responde 409 se já estiver trabalhando |
| `POST /api/claude/chats/:id/approval` | `{ requestId, decision: 'once' \| 'chat' \| 'deny' }` |
| `POST /api/claude/chats/:id/stop` | Interrompe e nega o pendente |
| `DELETE /api/claude/chats/:id` | Apaga do DEVHUB; o arquivo de sessão do Claude Code fica |

`projectPath` precisa ser um projeto conhecido e presente. Qualquer outro caminho recebe 400. A autenticação padrão do DEVHUB vale para todas as rotas.

O evento `claude:event` leva `{ chatId, type, ... }` pelo WebSocket, com os tipos `delta`, `message`, `approval`, `state` e `error`.

### 3.4 Sessão

Cada mensagem chama `query` com `prompt`, `cwd = projectPath`, `settingSources: ['user', 'project']`, `includePartialMessages: true` e `resume = sdk_session_id` quando existir. O `session_id` do `system:init` é salvo. Assim a conversa continua depois de um reinício, sem processo vivo entre mensagens.

Uma conversa roda um turno por vez. Conversas diferentes podem rodar juntas, até 3; a quarta recebe 429 com texto em português.

### 3.5 Aprovação

Passam direto: `Read`, `Glob`, `Grep`, `TodoWrite`, `WebSearch`, `WebFetch`.

Qualquer outra ferramenta chega ao `canUseTool`, que cria um pedido pendente, emite `approval` e espera:

- **Aprovar:** libera esta chamada.
- **Aprovar nesta conversa:** só para `Edit` e `Write`; libera até o servidor reiniciar. Comando de terminal sempre pede de novo.
- **Negar:** devolve "Negado pelo usuário." ao modelo.

O pedido espera sem limite de tempo, até a decisão ou Parar. Reiniciar o servidor nega qualquer pendente, porque o turno morre com ele.

O modo de permissão é sempre `default`. Regras `allow` do próprio Claude Code, em `settings.json`, valem antes do cartão; hoje não existe nenhuma.

O Claude Code roda sozinho os comandos que considera só leitura, sem chamar `canUseTool`. Um hook `PreToolUse` com `permissionDecision: 'ask'` manda `Bash` e `PowerShell` para o cartão mesmo assim.

O cartão mostra o comando completo de `Bash` e `PowerShell` e o caminho e o diff de `Edit` e `Write`.

### 3.6 Erros

- Login ausente ou expirado: "Entre no Claude Code com `claude` no terminal do DEVHUB."
- Limite de uso: a mensagem do SDK, marcada como limite.
- Falha do processo: a conversa volta a ociosa, grava `error` e permite novo envio.
- Texto cru do SDK fica no log do servidor.

## 4. E6a · Interface

O app Claude substitui o placeholder. A coluna da esquerda lista conversas, com "Nova conversa" e seletor de projeto. A direita mostra a conversa:

- Markdown com `marked` e `dompurify`, como no resto do DEVHUB.
- Texto em streaming.
- Ferramentas em cartões recolhidos, com nome e resumo.
- Cartão de aprovação em destaque amarelo, com os botões da seção 3.5.
- Compositor com Enter para enviar, Shift+Enter para nova linha e botão Parar.

Aprovação pendente gera notificação. A ação "Perguntar ao Claude" entra no Ctrl+K, e o painel do projeto ganha "Abrir Claude aqui".

## 5. E6b · Jarvis

### 5.1 Fluxo

`web/src/jarvis/` tem `speech.ts` (fala e reconhecimento, atrás de uma interface testável), `intents.ts` (função pura) e `store.ts` (estados `idle`, `listening`, `working`, `speaking`).

1. Segurar F8 ou clicar no microfone inicia o reconhecimento. Soltar encerra. O clique alterna.
2. Uma faixa no topo mostra a transcrição; o núcleo pulsa enquanto ouve.
3. `parseIntent(text, context)` tenta um comando local.
4. Sem comando local, o texto vai para o Claude: a última conversa usada, ou uma nova no projeto ativo.
5. O Jarvis lê a resposta final, sem Markdown e sem blocos de código, em até 400 caracteres. O texto inteiro continua no console.

F8 fica fora de conflito com terminal e editor; Ctrl+Espaço pertence ao autocomplete do CodeMirror.

### 5.2 Comandos locais

| Frase | Ação |
|---|---|
| abrir/abre *app* | Abre o app pelo nome |
| abrir projeto *nome* | Abre o espaço do projeto, por nome aproximado |
| sincronizar perfil | Roda Sincronizar |
| qual meu nível / meu rank | Fala nível e rank |
| quais minhas quests | Fala quests abertas |
| como está o sistema | Fala CPU e RAM |
| parar / cancelar | Cala a fala ou interrompe o turno ativo |

Comandos reutilizam as ações do Ctrl+K quando elas existem. Nome aproximado usa normalização sem acento; se dois projetos empatarem, o Jarvis pede para repetir.

### 5.2.1 Voz neural

A pedido do usuário depois do primeiro teste real, o Jarvis fala pela ElevenLabs (`eleven_multilingual_v2`). `POST /api/voice/speak` chama a API no servidor; a chave fica cifrada com DPAPI em `data/elevenlabs-key.bin` e nunca chega ao navegador. Sem chave ou com falha, o Jarvis usa a voz do navegador. O texto falado vai para a ElevenLabs.

### 5.3 Privacidade e segurança

- O microfone só abre enquanto F8 está pressionada ou depois do clique. O reconhecimento encerra sozinho após 30 s.
- Configurações ganha a seção Voz, desligada por padrão, com o aviso: "O áudio vai para os servidores do Google enquanto o microfone está aberto."
- Comando de voz nunca aprova nada. Se o turno pedir aprovação, o Jarvis diz "Preciso da sua aprovação na tela".
- Sem suporte a Web Speech ou sem rede, a faixa mostra o motivo em português, e o resto do DEVHUB segue normal.

Campos novos em `Settings`: `voiceEnabled: false`, `voiceSpeak: true`.

## 6. Testes

Unidade:

- Permissões: leitura passa, `Bash` espera, "nesta conversa" vale só para `Edit` e `Write`, Parar nega.
- Manager com `query` falso: streaming, gravação, `resume`, 409, limite de 3, falha do processo, erro de login.
- Rotas: autenticação, caminho fora de projeto, aprovação inválida.
- Web: lista, streaming, cartão de aprovação, Parar.
- `parseIntent`: tabela de frases, acentos, empate.
- Jarvis: F8 inicia e encerra, voz desligada não abre microfone, aprovação não pode ser disparada por fala, limpeza do texto falado.

E2E com um `query` falso ativado por variável de ambiente só no servidor de teste: conversa completa com aprovação e negação; Jarvis com reconhecimento simulado abre um app.

Sem teste automático no Claude real nem no microfone real: esses ficam no checklist `docs/e6-claude-jarvis.md`.
