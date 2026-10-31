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

## Projetos, terminal e telemetria (E2)

- O app **Projetos** lista as pastas de `Desktop\Codigos` (ou das pastas definidas em Configurações → Projetos e terminal). Clique abre o espaço do projeto; clique direito fixa, esconde ou abre no VSCode.
- O **Terminal** é um shell de verdade (Windows PowerShell ou Git Bash). As sessões continuam rodando se a janela fechar ou a página recarregar. Os botões de script do painel rodam `npm run <script>` numa aba própria.
- A **Telemetria** mostra CPU, RAM, disco, rede, o histórico das últimas 24 h e os processos e portas de cada projeto.
- **Manter ligado** (chip na topbar): no modo automático, o PC não desliga por inatividade enquanto um processo de projeto roda, e fica assim por mais 2 minutos depois que ele termina. Com o modo ativo, a tela também não apaga sozinha.

| Atalho no terminal | Ação |
|---|---|
| Ctrl+Shift+C / Ctrl+Shift+V | copiar / colar |
| Ctrl+C | interromper o processo |
| Ctrl+K | abre a paleta do DEVHUB (não chega ao shell) |

## Dados

Tudo fica em `data/` (fora do git): `devhub.db` (SQLite), `config.json` (token) e `logs/`.

## Roteiro

E1 Fundação · E2 Projetos, Terminal e Telemetria (esta versão) · E3 Arquivos · E4 Git & Deploy e Missões · E5 Gamificação · E6 Claude e voz.
