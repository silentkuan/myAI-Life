# claude-verifier

Small host service that lets the backend ask Claude for an independent read of stock
prices (Refresh Price) and dividends (Check Dividends). It runs on the host because the
Claude CLI is logged in there. It listens on the Unix socket
`/run/claude-verifier/verifier.sock`, which docker-compose mounts into the backend
container only — no network port is opened.

Claude only gets `WebFetch` / `WebSearch` — no shell, files or MCP servers. Answers are
cached per symbol for an hour and runs are queued one at a time.

Optional. It uses the subscription of whoever is signed in to the Claude CLI, so it is only for that person: put just your
own Firebase uid in `AI_ALLOWED_UIDS`. Everyone else brings their own AI through MCP.

## Install

Copy the repository to `/opt/myai-life` (or change the paths), set `YOUR_USER` in the service file, then:

```bash
# token shared with the backend (docker-compose reads VERIFIER_TOKEN from .env)
TOKEN=$(openssl rand -hex 32)
printf 'VERIFIER_TOKEN=%s\n' "$TOKEN" > /etc/claude-verifier.env
chmod 600 /etc/claude-verifier.env
echo "VERIFIER_TOKEN=$TOKEN" >> /opt/myai-life/.env

cp web/claude-verifier/claude-verifier.service /etc/systemd/system/
systemctl daemon-reload && systemctl enable --now claude-verifier
docker compose -f docker-compose.yml -f docker-compose.claude.yml up -d
```

Logs: `journalctl -u claude-verifier -f`
