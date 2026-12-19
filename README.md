# Copilot Search

Um protótipo local de busca conversacional, com visual inspirado em páginas de pesquisa e respostas do GitHub Copilot. A interface conversa com o SDK oficial pelo servidor Node.js; nenhuma chave é enviada ao navegador.

## Requisitos

- Node.js 22.12 ou mais recente.
- Acesso autenticado ao GitHub Copilot. O login interativo é feito pelo Copilot CLI. Não coloque tokens no código, no navegador ou em arquivos versionados.

Para autenticar, execute `copilot login` no terminal do projeto e conclua o fluxo no navegador. Aguarde a confirmação no terminal; depois inicie `npm start` nesse mesmo terminal. Isso mantém o usuário e o ambiente consistentes, inclusive se `COPILOT_HOME` estiver definido. A sessão do Copilot CLI é separada da autenticação feita apenas no VS Code.

## Executar

```powershell
npm install
npm start
```

Abra <http://127.0.0.1:3000>. Para escolher outra porta, defina `PORT` antes de iniciar. Por padrão, o servidor escuta apenas em `127.0.0.1`; mantenha esse padrão e não publique a aplicação sem implementar autenticação e controles apropriados.

## Privacidade e consumo

- A integração usa `@microsoft/copilot-sdk` no backend e autenticação já disponível no ambiente local.
- As conversas não são gravadas pelo aplicativo: cada solicitação cria uma sessão Copilot temporária e a remove ao terminar.
- O servidor aceita no máximo 12 mensagens e 16.000 caracteres por solicitação, limita o tamanho do corpo e permite até 10 solicitações por minuto por endereço.
- Cada pergunta pode consumir a cota de uso do Copilot. Prefira perguntas curtas e comece uma nova conversa quando mudar de assunto.
- O SDK requer uma assinatura/acesso Copilot compatível; confira os termos e limites atuais do GitHub antes de usar.

## Fundamentação técnica

O protótipo separa apresentação e integração: o navegador cuida da interação, enquanto o servidor local valida a entrada e conversa com o SDK. Essa fronteira impede que uma credencial de autenticação precise ser incluída no JavaScript entregue ao navegador.

O modo `coding-agent` permite que o SDK reconheça a identidade autenticada pelo Copilot CLI. Para preservar o menor privilégio, cada sessão define uma lista vazia de ferramentas (`availableTools: []`) e usa uma pasta temporária neutra como diretório de trabalho; assim, não recebe ferramentas para executar comandos nem acessar o projeto. O runtime usa o diretório do Copilot no perfil do usuário (ou `COPILOT_HOME`, se configurado). Sessões efêmeras, remoção do histórico temporário e envio limitado de contexto aplicam minimização de dados. Limites de caracteres e de frequência são controles complementares; eles reduzem o risco de abuso, mas não representam uma contagem exata de tokens nem substituem a gestão de cota da conta.

Como em qualquer sistema generativo, as respostas podem conter imprecisões. A interface informa essa limitação, e o assistente é instruído a não alegar acesso à web ou a fontes externas. Para uso acadêmico, valide fatos importantes em fontes primárias e documente quando respostas de IA forem utilizadas.

Este projeto é um protótipo didático, não é afiliado ao Google nem ao GitHub.
