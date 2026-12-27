# Security

## Reporting a problem

Please use **Security → Report a vulnerability** on GitHub instead of a public issue.

## How accounts are kept apart

- The user of a request comes only from their sign-in (Firebase ID token, OAuth access token, or the owner's key), never from anything the AI or the browser sends (`mcp/src/userContext.ts`).
- Every database path is checked against that user again (`mcp/src/guardedStore.ts`). A request without a user can touch nothing.
- AI apps connect with OAuth 2.1 and PKCE. Sign-ins are only sent to the hosts in `OAUTH_REDIRECT_HOSTS`, the schemes in `OAUTH_REDIRECT_SCHEMES`, or the person's own computer.
- Tokens, codes and invites are stored as hashes. Members' privacy keys are sealed with `DATA_MASTER_KEY`.
- Joining needs an invite. A Firebase login alone opens nothing.

## If you run a server

- Serve it over https only, and keep ports 3000 and 8080 bound to `127.0.0.1` behind your reverse proxy.
- Use long random values for every secret, never commit `.env`, and keep `DATA_MASTER_KEY` and your privacy key somewhere safe.
- The Firebase web API key is public by design. Restrict it to your domain in Google Cloud, and never put a Firebase service account in this project: it is not needed.
- Update the dependencies regularly.
