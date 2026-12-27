# Terminal no expo.app

Versão sem servidor próprio nem banco de dados, feita para o plano gratuito do Expo Hosting.

- `client/`: a mesma interface do terminal. O roteador tRPC roda no navegador; clientes e operações ficam no aparelho (localStorage).
- `api/`: função pequena que repassa cotações do Yahoo e, se configurado, chamadas à IA.
- `build-data.ts`: gera os arquivos de balanços, fatos relevantes e juros a partir da CVM, SEC, BCB e FRED.
- `build.ts`: monta `expo/dist` no formato do `eas deploy`.

Local: `pnpm expo:data && pnpm expo:build && pnpm expo:preview`.

A publicação é automática por `.github/workflows/expo.yml`. Segredos do repositório no GitHub:

| Segredo | Para quê |
| --- | --- |
| `EXPO_TOKEN` | Obrigatório. expo.dev → Account settings → Access tokens |
| `ANTHROPIC_API_KEY` | Opcional: ativa o Fable 5 |
| `TERMINAL_ACCESS_CODE` | Obrigatório com a chave acima, mínimo de 12 caracteres: só quem tem o código usa a IA |
