# Deploy the BookLoop backend

GitHub Pages serves the React frontend only. The Node.js API must run as a
separate, persistent web service. This guide uses Render as a concrete example;
the same runtime, environment, CORS, and persistent-storage requirements apply
to other Node.js hosts.

## Before deploying

- Choose a Node.js host with a persistent disk or volume. The backend stores
  accounts, sessions, catalog data, orders, and Mao conversations in SQLite.
  An ephemeral filesystem loses that data on restart or redeploy.
- Use a host that supports Node.js 22.13 or newer and binds the service to
  `0.0.0.0` and the port supplied in `PORT`.
- Keep one running backend instance while using SQLite. Do not run multiple
  instances against separate local database files.
- Have the desired Admin and Seller account emails ready. Generate password
  hashes locally; never place plaintext passwords in source control or
  frontend variables.

## Render setup

Render persistent disks are available for paid web services; confirm the
current plan and pricing in the [Render disk documentation](https://render.com/docs/disks)
before creating the service.

1. In Render, create a **Web Service** connected to
   `faradah33/blockchainBookloopWeb3`, branch `main`.
2. Leave **Root Directory** empty (the `package.json` is at the repository
   root). Set:
   - Runtime: Node
   - Build command: `npm ci`
   - Start command: `npm run auth:server`
   - Health check path: `/api/health`
3. Add a persistent disk. For Node services Render's source directory is
   `/opt/render/project/src`; use `/opt/render/project/src/data` as its mount
   path. Only files under the mount path persist across deploys.
4. Add the environment variables below in the Render service settings. Do not
   commit these values to `.env.example` or source code.

| Variable | Value |
| --- | --- |
| `BOOKLOOP_AUTH_HOST` | `0.0.0.0` |
| `BOOKLOOP_AUTH_DB_PATH` | `/opt/render/project/src/data/bookloop-auth.sqlite` |
| `BOOKLOOP_APP_ORIGIN` | `https://faradah33.github.io` (origin only; no repository path) |
| `BOOKLOOP_COOKIE_SAME_SITE` | `none` |
| `BOOKLOOP_COOKIE_SECURE` | `true` |
| `GROQ_API_KEY` | Groq key, set only in backend environment settings |

Render supplies `PORT`; the server now uses it automatically. Do not set
`BOOKLOOP_AUTH_PORT` on Render unless you intentionally want to override the
platform port.

If Admin login is required, set `BOOKLOOP_ADMIN_EMAIL`,
`BOOKLOOP_ADMIN_NAME`, and `BOOKLOOP_ADMIN_PASSWORD_HASH`. For Seller login,
set `BOOKLOOP_SELLER_EMAIL` and `BOOKLOOP_SELLER_PASSWORD_HASH` (and the
existing wallet binding when needed). To create a password hash, run
`npm run auth:hash-password` in a private interactive terminal and enter the
hash output in the host's environment settings. Never expose the Groq key or
password hashes through a `VITE_` variable.

Deploy the service and copy its public HTTPS origin from the host dashboard,
for example `https://<service-name>.onrender.com`. Use only the origin:
do not append `/api`, a repository path, credentials, or query parameters.

## Connect GitHub Pages

In the GitHub repository, open **Settings → Secrets and variables → Actions →
Variables** and add:

- Name: `BOOKLOOP_API_BASE_URL`
- Value: the backend HTTPS origin from the host dashboard

This origin is public frontend configuration, not a secret. The Pages workflow
maps it to `VITE_BOOKLOOP_API_BASE_URL`, rejects an empty or invalid value, and
builds the frontend. Re-run the **Deploy BookLoop to GitHub Pages** workflow
after adding or changing the variable. Never put `GROQ_API_KEY` in GitHub
Actions variables: Vite bundles `VITE_` values into public frontend assets.

## Verify the deployment

In PowerShell, replace the example origin with the deployed one:

```powershell
$api = 'https://<service-name>.onrender.com'
curl.exe -i "$api/api/health"
curl.exe -i "$api/api/catalog"
curl.exe -i -X OPTIONS "$api/api/buyer/login" `
  -H 'Origin: https://faradah33.github.io' `
  -H 'Access-Control-Request-Method: POST' `
  -H 'Access-Control-Request-Headers: content-type,x-bookloop-request'
```

Expected results:

- `/api/health`: HTTP 200 with `{"ok":true}`.
- `/api/catalog`: HTTP 200 with the public catalog.
- The preflight: HTTP 204 with
  `Access-Control-Allow-Origin: https://faradah33.github.io`,
  `Access-Control-Allow-Credentials: true`, and POST in
  `Access-Control-Allow-Methods`.

Then open the Pages site and verify in the browser's Network panel that API
requests go to the backend origin, not `faradah33.github.io`. A logged-out
session check may correctly return 401; it should not return 404. Register or
log in as Buyer and verify the session check returns 200. Also verify Admin
login, Seller's Phantom login and wallet signature, and Mao's
`/api/mao/status` and chat response. The Mao status must report configured
without returning the key.

## Cross-site cookie note

GitHub Pages (`github.io`) and a typical hosted API domain (such as
`onrender.com`) are different sites. `SameSite=none; Secure`, credentialed
fetches, and exact-origin CORS are required, but browser third-party-cookie
blocking can still prevent cookie sessions. If that occurs, keep GitHub Pages
as the frontend host but map it to a custom domain and host the API on a
subdomain of the same registrable domain (for example `app.example.com` and
`api.example.com`), or place a first-party reverse proxy in front of the API.
Do not weaken CORS or remove the `HttpOnly` session cookies to work around
browser restrictions.
