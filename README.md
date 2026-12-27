<p align="center"><img src="web/public/logo.svg" width="96" alt=""></p>
<h1 align="center">myAI-Life</h1>
<p align="center">Your money, health and daily life in one place, connected to the AI you already use.</p>
<p align="center">
  <img src="docs/home.jpg" height="340" alt="Dashboard on a computer, with demo data">
  <img src="docs/home-phone.jpg" height="340" alt="Dashboard on a phone, with demo data">
</p>

<p align="center"><a href="https://mywallet.skdev.tech/preview/film-f69ef80d/"><b>▶ Watch the film (2:43, English and Chinese)</b></a></p>

You host it yourself. Say "lunch, chicken rice $5.50" to your AI and both the expense and the meal are saved; ask "where did my money go this month?" and it answers from your own records. The AI connects through [MCP](https://modelcontextprotocol.io), so there is no AI key in the app and no extra AI bill.

## What it does

- **Money**: income and expenses, bank balances, stocks and dividends, a monthly investment plan, personal inflation against official figures
- **Health**: meals and nutrients, water, supplements, workouts, body scans, blood tests, a 3D body view
- **Daily life**: recurring tasks, date reminders, travel
- **Your AI**: over 100 MCP tools to read and write all of this
- **Members**: invite people; everyone has their own data, key and AI connection
- English and Chinese, light and dark, phone and computer

## How it fits together

<p align="center"><img src="docs/how-it-works.jpg" width="520" alt="The web app and your AI both use the MCP server and data API, which stores encrypted records in PostgreSQL. A market data server fetches public prices. Firebase handles sign-in only."></p>

| Folder | What it is |
|---|---|
| `web/` | The app: React, TypeScript, Vite, Tailwind |
| `web/server/` | Small Express server for market prices, exchange rates and inflation figures |
| `mcp/` | MCP server, member sign-in (OAuth 2.1), and the data API of the app. TypeScript, PostgreSQL |
| `web/claude-verifier/` | Optional: lets the owner's own Claude CLI double-check prices |

Firebase is used only for signing in. All records are in your PostgreSQL.

## Run it

You need Docker and a free Firebase project.

1. **Firebase**: create a project, add a *Web app*, and turn on *Email/Password* (and *Google*, if you like) under Authentication.
2. **Settings**: `cp .env.example .env` and fill it in. For `OWNER_UID` put `later` for now.
3. **Start**: `docker compose up -d --build`, then open http://localhost:8080 and sign up.
4. **Become the owner**: copy your uid from Firebase → Authentication → Users into `OWNER_UID`, and run `docker compose up -d` again. Reload the app and type your `OWNER_PRIVACY_KEY`.

To use it from your phone or from claude.ai / ChatGPT, both addresses (`WEB_URL`, `MCP_URL`) must be reachable over https. Put a reverse proxy such as Caddy or nginx in front, set the two addresses in `.env`, rebuild, and add your domain under Firebase → Authentication → Settings → Authorized domains.

## Connect your AI

- **claude.ai, ChatGPT and other apps with connectors**: add `<MCP_URL>/mcp` as a custom connector. myAI-Life opens, you press Allow, done. (Tested with the official MCP client library; reports about specific apps are welcome.)
- **Clients with a config file** (owner only):

```json
{ "mcpServers": { "myai-life": { "type": "http", "url": "https://YOUR_MCP_ADDRESS/mcp", "headers": { "Authorization": "Bearer YOUR_MCP_API_KEY" } } } }
```

Most tool descriptions are written in Chinese. AIs understand them in any language; translations are welcome.

## Privacy: what is and is not protected

- Records are encrypted with each person's own privacy key before they are stored. A stolen copy of the database alone does not reveal them. Record ids, dates and a few other sorting fields stay readable.
- **The person running the server can read members' data** while a member has an AI connected, because the server needs the key to answer that AI. The key is stored sealed with `DATA_MASTER_KEY` and deleted after the last AI is disconnected. Only invite people who trust you.
- What you ask your AI goes to that AI's company, under its terms.
- A lost privacy key cannot be recovered.

See [SECURITY.md](SECURITY.md) for how accounts are kept apart.

## Please note

- **Prices** come from Yahoo Finance and Nasdaq web endpoints that are not official APIs. They may stop working, and their terms may not allow your use. Check before offering this to others, or plug in a licensed source (`mcp/src/prices.ts`, `web/server/index.js`).
- The app is for keeping your own records. It gives **no financial or medical advice**.

## How it was built

It began in March 2026 as a simple money tracker. Since October 2026 it has been built from a phone: Claude Code runs on a VPS, and Claude Remote Control connects the phone to it. The AI wrote the code and ran the tests; a person chose what to build, reviewed each preview and approved each release.

<p align="center"><img src="docs/how-it-was-built.jpg" width="520" alt="Seven steps between the phone and Claude Code on the server: describe, plan, decide, build and test, review, approve, ship."></p>

## Development

```bash
cd mcp && npm ci && npm run build        # needs the variables from mcp/src/config.ts to run
cd web/server && npm ci && node index.js # port 3001
cd web && npm ci && npm run dev          # port 5173, VITE_* variables in web/.env
```

Tests: `cd mcp && npx tsx scripts/test-invest-plan.ts`; `mcp/scripts/test-multi-user.mjs` checks member separation and OAuth against a throwaway server (see the comments at its top).

`mcp/scripts/backup-db.sh` makes database backups. Keep a copy of `.env` as well: a backup is useless without the keys.

Third-party material is listed in [NOTICE.md](NOTICE.md).

## Licence

[GNU Affero General Public License v3.0](LICENSE). You may use, change and share it. If you run a changed version as a service for others, you must offer them its source code.
