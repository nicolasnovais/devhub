# Checklist manual · E1 Fundação

Marque cada item no seu PC. Se algo falhar, anote o que viu e me mostre.

## Visual e 3D
- [ ] No boot, o logo se desenha, as 7 linhas ficam "ok", aparece "Bem-vindo de volta, Nicolas." e a tela abre como persiana.
- [ ] O núcleo 3D aparece com anéis girando, chuva de glifos ao fundo e reflexo no piso.
- [ ] Configurações → Visual 3D → Eco: o reflexo some e a chuva fica mais leve.
- [ ] Configurações → Desligado: aparece o fundo estático e tudo continua funcionando.
- [ ] Automático: depois de 2 minutos sem mexer, o 3D fica mais leve. Ao mexer o mouse, volta.
- [ ] Trocar de aba do Chrome e voltar: o 3D pausa e retoma (o Gerenciador de Tarefas mostra a GPU caindo).
- [ ] Todos os textos são legíveis sem esforço.
- [ ] Depois do boot, a câmera se aproxima e o núcleo fica grande e bem iluminado (no teste automático sem GPU ele ficou escuro e pequeno; confira aqui na sua placa de vídeo).

## Janelas e espaços
- [ ] Abrir, arrastar, redimensionar pelas bordas e cantos, minimizar, maximizar e fechar funcionam.
- [ ] Arrastar até a borda esquerda/direita encaixa em metade, até um canto encaixa em quarto, e até o topo maximiza.
- [ ] Alt+← / Alt+→ / Alt+↑ / Alt+↓ funcionam na janela focada.
- [ ] Criar espaço, renomear com duplo clique, arrastar a aba para reordenar e apagar com o botão direito.
- [ ] Com o teclado: F2 numa aba renomeia o espaço e Delete apaga (com confirmação).
- [ ] Ctrl+1…9 e Ctrl+Alt+←/→ trocam de espaço com a varredura amarela e a câmera se movendo.
- [ ] Fechar o Chrome, abrir de novo: os espaços e as janelas voltam no lugar.

## Sistema
- [ ] Ctrl+K abre a paleta. Buscar "eco" e Enter muda a qualidade do 3D.
- [ ] CPU e RAM no topo batem com o Gerenciador de Tarefas (diferença pequena é normal).
- [ ] Os sons tocam baixo e somem ao desligar em Configurações.
- [ ] Parar o servidor (fechar a janela do supervisor ou matar o node): aparece "Conexão perdida". Ao voltar, o aviso some.
- [ ] Os avisos (toasts) podem ser fechados pelo botão × e ficam parados enquanto o mouse ou o foco estão neles.

## Autostart
- [ ] `npm run autostart:install` termina sem erro.
- [ ] Reiniciar o PC: o DEVHUB abre sozinho em janela de app, sem barra do Chrome.
- [ ] Em data/logs, o link de acesso aparece como t=*** (o token não fica gravado no log).
- [ ] O app Sobre mostra "Iniciar com o Windows: Instalado".
- [ ] `npm run autostart:remove` desfaz tudo, e o próximo logon não abre o DEVHUB.

# Checklist manual · E2 Projetos, Terminal e Telemetria

Rode com `npm run build` e `npm start` (ou pelo atalho DEVHUB). Marque cada item.

## Projetos

- [ ] O app Projetos lista varzeapro, devhub, Oversight e Placar. Claude_Economia aparece só em "Escondidos".
- [ ] varzeapro mostra Next.js e a linha de git (branch, commits sem push e arquivos alterados batem com `git status`).
- [ ] Clique direito → Fixar coloca o projeto no topo e o estado volta igual depois de recarregar.
- [ ] Abrir o varzeapro cria o espaço "varzeapro" com o painel à esquerda e o terminal à direita. Abrir de novo volta ao mesmo espaço.
- [ ] Criar uma pasta nova em Desktop\Codigos faz ela aparecer na lista em poucos segundos.
- [ ] "Abrir no VSCode" e "Abrir pasta" abrem o projeto certo.

## Terminal

- [ ] O terminal abre no Windows PowerShell na pasta do projeto. `git status`, `npm -v` e `claude --version` funcionam.
- [ ] Programas interativos funcionam: `npm init` (responder as perguntas) e um `git` que pede confirmação.
- [ ] Ctrl+C interrompe um comando. Ctrl+Shift+C copia a seleção e Ctrl+Shift+V cola.
- [ ] Recarregar a página (F5) mantém a saída e o processo do terminal.
- [ ] Fechar a janela com um processo rodando pergunta o que fazer. "Manter em segundo plano" deixa a sessão em "Segundo plano" e dá para reconectar.
- [ ] O botão `dev` do varzeapro abre a aba "dev", o botão vira "rodando ●" e a porta :3000 aparece no painel com o link funcionando.
- [ ] Parar o `dev` com Ctrl+C não gera alerta. Um script que falha (por exemplo, `build` com erro) gera a notificação "build do varzeapro caiu".

## Telemetria

- [ ] Os cartões de CPU, RAM, disco e rede mudam a cada segundo. O cartão de temperatura não aparece.
- [ ] O gráfico de 1 h mostra linhas depois de alguns minutos com o DEVHUB aberto.
- [ ] A tabela "Processos dos projetos" mostra o node do `npm run dev` do varzeapro com a porta :3000.
- [ ] Com 4 terminais abertos e o 3D em qualidade Completo, o DEVHUB continua fluido.

## Manter ligado

- [ ] Com o modo automático e um `npm run dev` rodando, o chip mostra "ligado · auto (1 proc)".
- [ ] Deixar o PC sem mexer por 16 minutos com o `npm run dev` rodando: o PC não desliga e `C:\Users\Nicolas\Scripts\auto-desligar\monitor.log` não registra "Aviso de desligamento".
- [ ] Parar o `dev`: o chip mostra "ligado · auto (encerrando)" e, 2 minutos depois, "desligamento: normal".
- [ ] Fechar o servidor do DEVHUB com o modo "ligado": em até 10 segundos não sobra nenhum `powershell.exe` do DEVHUB no Gerenciador de Tarefas.
