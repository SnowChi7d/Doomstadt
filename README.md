# Doom Readiness

A fan-made tracker for how ready you are for *Avengers: Doomsday*. Visitors tick off the Marvel titles they have watched, climb ranks, take a Doom quiz, play a Marvel event game and download a trading-card ID (front PNG, back PNG and a GIF that spins in 3D). A small backend adds a leaderboard, friend comparison and a fan-theories board where fans post Doomsday predictions and others rate them.

> Unofficial fan project. Not affiliated with, endorsed by or sponsored by Marvel or Disney. Marvel names and characters belong to their owners. The artwork in `public/media/` was supplied by the project owner, who is responsible for having the right to use it publicly. Replace or remove those files if you do not.

See `NOTES.md` for a map of the code and the rules that must stay in step.

## What is inside

```
public/        the website (index.html) and media/ (14 images and 3 sounds)
api/           Vercel functions, one small file per endpoint
lib/           shared backend code and the two database adapters
server.js      plain Node server (SQLite) for local runs or hosts with a disk
catalog.json   title ids and tiers used to check scores; rebuild with node tools/make-catalog.js
test/          automated tests (10 passing when this was packaged)
vercel.json, package.json, .env.example, Dockerfile, render.yaml, NOTES.md
```

Requirements: Node 22.13 or newer. Running locally needs no `npm install`.

## Run it on your computer

```bash
node server.js
# open http://localhost:3000   (data is kept in ./data/doom.db)
```

Run the tests with `node --test`.

## 1. Put it on GitHub

From this folder:

```bash
git init
git add .
git commit -m "Doom Readiness: site and backend"
git branch -M main
git remote add origin https://github.com/YOUR-USERNAME/YOUR-REPO.git
git push -u origin main
```

Or create an empty repository on github.com, choose **Add file, Upload files**, and drag in everything from this folder. Make sure the `api`, `lib`, `public` and `test` folders go up with their contents, including the folders named with square brackets such as `api/admin/ban/[id].js`.

## 2. Deploy on Vercel

Vercel runs the backend as short-lived functions with no disk that lasts, so this project uses Postgres there instead of SQLite.

1. In Vercel, **Add New, Project**, and import your GitHub repository. Leave the framework preset as **Other**. `vercel.json` already sets the output folder to `public`.
2. Add a Postgres database to the project (in the project's **Storage** tab or the **Marketplace**, for example Neon). It should add a `DATABASE_URL` setting. The code also accepts `POSTGRES_URL`.
3. Under **Settings, Environment Variables**, add `ADMIN_TOKEN` (a long random string you keep private) and, if you want, `BANNED_WORDS`.
4. Deploy. Open `https://YOUR-SITE.vercel.app/api/healthz`. It should show `{"ok":true,"db":"postgres"}`. If it says the database is not configured, `DATABASE_URL` is missing. Tables are created automatically on the first request.
5. Open the site, enter a name, tick a few titles, and check that you appear on the leaderboard.

After that, every push to GitHub redeploys, and pull requests get their own preview address.

The card's QR code opens the site's own address, so it points to your Vercel address (or your own domain) automatically.

## Other hosts

`server.js` runs anywhere that can run Node with a disk: set `DATA_DIR` to a persistent folder and `TRUST_PROXY=1` behind a proxy. A `Dockerfile` and a `render.yaml` are included.

## Environment variables

| Variable | Used by | What it does |
|---|---|---|
| `DATABASE_URL` (or `POSTGRES_URL`) | Vercel | Postgres connection string |
| `ADMIN_TOKEN` | both | Secret for moderation. Leave empty to switch moderation off |
| `BANNED_WORDS` | both | Comma-separated words rejected in names and theories |
| `PORT`, `DATA_DIR`, `TRUST_PROXY` | `server.js` only | Port, database folder, proxy setting |

## How it works

- **Accounts:** the first visit registers an anonymous account and keeps a secret token in the browser. There is no email or password. Clearing browser data creates a new identity.
- **Scores cannot be faked:** the browser sends which titles are ticked, and the server works out the percentage and rank itself from the six title groups in `catalog.json`. A test checks the server and the page agree on 300 random cases. The quiz result is the one value the server cannot verify.
- **Live updates:** the page asks for fresh data every 10 seconds while open. On Vercel the shared state is cached for a few seconds at the edge to protect the database.
- **Limits:** registration is limited per IP and writes per account, counted in the database so they hold across many instances.

## Moderation

Send the header `x-admin-token: YOUR_ADMIN_TOKEN` with any of these:

```bash
curl -H "x-admin-token: $TOKEN" https://YOUR-SITE/api/admin/stats
curl -X DELETE -H "x-admin-token: $TOKEN" https://YOUR-SITE/api/admin/theory/USER_ID
curl -X POST   -H "x-admin-token: $TOKEN" https://YOUR-SITE/api/admin/ban/USER_ID
curl -X POST   -H "x-admin-token: $TOKEN" https://YOUR-SITE/api/admin/unhide/USER_ID
```

Three different people reporting a theory hides it automatically. Use `unhide` to restore one.

## Known limits

- The Vercel and Postgres path is tested with a Postgres-style stand-in, not a real Postgres or a real Vercel deploy. Use `/api/healthz` on the first deploy to confirm the database connects.
- Names on the leaderboard and theories are public. Add a privacy note before a wide launch.
- The title list and spoiler notes live in `public/index.html`. After editing titles, run `node tools/make-catalog.js`.
