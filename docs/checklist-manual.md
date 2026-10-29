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
