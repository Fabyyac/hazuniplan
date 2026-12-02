# HAZUNI PLAN

Planeje hoje. Organize sua vida. Construa seu amanhã.

O HAZUNI PLAN é um aplicativo web de planejamento pessoal para organizar atividades, compromissos, projetos e objetivos. A interface em português reúne uma visão do dia a dia, calendário e histórico em um só lugar.

## Recursos

- Criar uma conta local e entrar com e-mail e senha.
- Ver um resumo das atividades de hoje e da semana.
- Acompanhar no painel o avanço dos dias do mês, com 100% somente no último dia.
- Planejar o dia com horários, categorias, status, descrições e observações.
- Criar, editar e excluir atividades, compromissos, projetos, objetivos e acontecimentos.
- Navegar pelo calendário nos modos dia, semana, mês e ano.
- Filtrar o histórico por intervalo de datas e categoria.
- Baixar do Histórico um relatório HTML com as atividades organizadas em tabela e os filtros aplicados.
- Usar o layout em celulares com espaçamento para a área segura inferior do dispositivo.
- Alternar entre tema claro e escuro.
- Instalar como aplicativo e acessar o shell do app offline após o primeiro carregamento, em navegadores compatíveis.

## Como executar

O projeto é estático e não precisa instalar dependências. Sirva os arquivos com um servidor local, por exemplo:

```bash
python -m http.server 8000
```

Depois, abra [http://localhost:8000](http://localhost:8000) no navegador. Também é possível publicar os arquivos em um serviço de hospedagem estática, como o GitHub Pages.

Para habilitar o service worker e a instalação do app, acesse por `localhost` ou por uma origem HTTPS. A disponibilidade também depende do suporte do navegador a IndexedDB, Web Crypto e Service Workers.

## Dados e privacidade

O app não usa um servidor ou serviço de autenticação. Contas, atividades e preferências são armazenadas localmente no navegador usando IndexedDB; a sessão é mantida no armazenamento local do navegador. Os dados não são sincronizados entre navegadores ou dispositivos e podem ser apagados ao limpar os dados do site.

A senha é armazenada como hash PBKDF2 no navegador, mas esse mecanismo local não substitui autenticação de servidor. Não use uma senha importante ou reutilizada neste app.

## Arquivos principais

- `index.html` — estrutura das telas e formulários.
- `styles.css` — estilos e layout responsivo.
- `app.js` — navegação, calendário, autenticação local e gerenciamento dos dados.
- `sw.js` — cache do shell do app para acesso offline.
- `manifest.webmanifest` — metadados para instalação como PWA.
- `app-icon.svg` e `logo.png` — ícones e identidade visual.
