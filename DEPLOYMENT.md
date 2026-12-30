# Quorum deployment

Both parts are live and deploy automatically when `main` changes.

| Part | Host | Address |
| --- | --- | --- |
| Web app (`terminal/`) | Vercel, project `quorum-terminal` | https://quorum-terminal.vercel.app |
| Server (`server/`) | Render, free plan, service `quorum-backend` | https://quorum-backend-nam4.onrender.com |

Check the server at [`/api/health`](https://quorum-backend-nam4.onrender.com/api/health). `"feed": true` means
the price library loaded; `yahooBlockedFor` is the number of seconds left if Yahoo has limited the server.

## Web app on Vercel

- Root directory: `terminal`. Build settings are in `terminal/vercel.json`.
- `VITE_API_BASE` is set to `https://quorum-backend-nam4.onrender.com/api` for Production. After changing it,
  redeploy: the address is built into the page.
- `VITE_` settings are visible to everyone in the browser. Never put a key or password in one.

## Server on Render

`render.yaml` and the `Dockerfile` define one Docker web service on the free plan, with no paid disk.

| Variable | Value |
| --- | --- |
| `QUORUM_ALLOWED_ORIGINS` | `https://quorum-terminal.vercel.app` (separate several with commas) |
| `QUORUM_DATA_DIR` | `/tmp/quorum` |
| `SEC_USER_AGENT` | App name and a contact email, as SEC asks |

Keep one instance and one Uvicorn worker: alerts and agent runs assume a single process.

**No LLM key is set on the public server, on purpose.** The API has no login, so anyone could start agent runs
and spend it. Add access control before setting a key.

## Known limits

- **Sleep:** the free server sleeps when idle and can take a minute or more to wake and load prices. The site shows
  "Connecting to live data…" meanwhile. Alerts are not checked while it sleeps.
- **Storage:** uploads, alerts, agent runs and caches are temporary, and can be lost on a restart or deploy.
- **Shared data:** visitors share one workspace for uploaded documents and server alerts. Do not upload private files.
- **Yahoo Finance:** the feed is unofficial. Prices work, but Yahoo currently answers company fundamentals and
  bid/ask requests from this host with error 401, so the screener and fundamentals are empty and companies outside the built-in list cannot be opened.
- **Kronos:** price projections are off, because PyTorch is not installed on this server.

## After a deploy

1. Open `/api/health` and check that `feed` is `true`.
2. Open the site and wait for prices. USD/INR should say "Yahoo", not "sample".
3. Open an Indian and a US company page, and check that the order ticket's stop is below the price.

## Private files

Never commit `.env` files, databases, uploaded PDFs or agent history. The ignore files exclude them.
