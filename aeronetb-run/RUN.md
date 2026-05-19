# AeroNetB SCMS — How to Run the Whole Thing

You have three folders. This is how they become a running system.

```
~/aeronetb/
├── aeronetb-phase1/    ← database files (schema, triggers, seed, sample data)
├── aeronetb-phase2/    ← REST API (Node.js)
├── aeronetb-phase3/    ← dashboard (HTML/JS)
└── aeronetb-run/       ← this folder — the glue
```

There are **two databases** (PostgreSQL + MongoDB), **one API server**, and **one static frontend**. That's four moving parts to start. This runbook brings them up in order.

---

## Step 0 — Prerequisites

Install these once, then come back:

| What | Why | Install |
|---|---|---|
| Docker Desktop | Runs Postgres + Mongo without polluting your machine | https://docs.docker.com/get-docker/ |
| Node.js 18+ | Runs the API server | https://nodejs.org/ (LTS) |
| Python 3 | Serves the dashboard's static files | Pre-installed on Mac/Linux. Windows: https://python.org |
| `curl` and `jq` (optional) | For smoke testing the API from the command line | macOS: `brew install jq` · Ubuntu: `sudo apt install jq` |

Verify:
```bash
docker --version              # Docker version 24.x or later
docker compose version        # v2.x or later (NOTE the space — modern syntax)
node --version                # v18 or later
python3 --version             # Python 3.8 or later
```

---

## Step 1 — Put the four folders in one place

Extract or move all four folders so they're **siblings** under one parent. The exact parent name doesn't matter — I'll use `~/aeronetb` below.

```
~/aeronetb/
├── aeronetb-phase1/
├── aeronetb-phase2/
├── aeronetb-phase3/
└── aeronetb-run/
```

`docker-compose.yml` uses **relative paths** to find the Phase 1 SQL/Mongo files (`../aeronetb-phase1/sql` and `../aeronetb-phase1/mongo`). If you put them somewhere else, edit those paths in `docker-compose.yml`.

---

## Step 2 — Start the databases

```bash
cd ~/aeronetb/aeronetb-run
chmod +x bootstrap.sh reset.sh verify.sh         # one-time on Mac/Linux
docker compose up -d
```

That brings up two containers:

- `aeronetb-postgres` on `localhost:5432`
- `aeronetb-mongo` on `localhost:27017`

**On the first start only**, Postgres auto-runs `01_schema.sql → 04_sample_data.sql` from the Phase 1 folder, and Mongo auto-runs `01_setup.js → 02_sample_data.js`. This takes 10-20 seconds. Subsequent starts skip the init.

Watch the load progress:
```bash
docker compose logs -f postgres        # Ctrl+C to stop watching
```
Look for `database system is ready to accept connections` then `PostgreSQL init process complete`.

Verify the load worked:
```bash
./verify.sh
```
Expected output ends with **`=== ALL CHECKS PASSED ===`**. If something failed, see Troubleshooting at the end.

---

## Step 3 — Configure and start the API

The API needs an `.env` file pointing at the two databases. I pre-made one matching the Docker setup:

```bash
cp ~/aeronetb/aeronetb-run/api.env ~/aeronetb/aeronetb-phase2/.env
```

Then install dependencies and start:

```bash
cd ~/aeronetb/aeronetb-phase2
npm install                       # first time only, ~30 seconds
npm run dev                       # leaves it running with auto-reload
```

You should see:
```
[boot] mongo connected
[boot] postgres connected
[boot] AeroNetB API listening on :3000 (development)
```

In a separate terminal, quick check:
```bash
curl http://localhost:3000/health
# → {"status":"ok","pg":true,"mongo":true,"env":"development"}
```

If both `pg` and `mongo` say `true`, the API is wired to both databases.

---

## Step 4 — Serve the dashboard

In a third terminal:

```bash
cd ~/aeronetb/aeronetb-phase3
python3 -m http.server 5500
```

That serves the static files on `http://localhost:5500`. The dashboard's API base URL is already set to `http://localhost:3000` (the API from Step 3) in `login.html` and `index.html`.

**Open in your browser:** http://localhost:5500/login.html

Click any of the demo account hints (they auto-fill email + `Demo123!`):
- `alice@aeronetb.demo` — Procurement Officer
- `bob@aeronetb.demo` — Quality Inspector
- `carol@aeronetb.demo` — Supply Chain Manager
- `dave@aeronetb.demo` — Equipment Engineer
- `eve@aeronetb.demo` — Auditor

You should land on a tab nav that **differs per role** — that's the RBAC working end-to-end.

---

## Step 5 — End-to-end smoke test

With everything running, from `aeronetb-run/`:

```bash
./verify.sh                       # Checks DBs + API health + login round-trip
cd ../aeronetb-phase2
./smoke-test.sh                   # Exercises 10 defendable API behaviours
```

If both pass, every layer is talking to every other layer. **You're ready to demo.**

---

## Daily workflow

Once you've done the steps above once, your daily routine is just:

```bash
# Morning:
cd ~/aeronetb/aeronetb-run     && docker compose up -d         # databases
cd ~/aeronetb/aeronetb-phase2  && npm run dev                  # API
cd ~/aeronetb/aeronetb-phase3  && python3 -m http.server 5500  # dashboard

# Evening:
# Ctrl+C the npm and python3 terminals.
cd ~/aeronetb/aeronetb-run && docker compose stop              # stops without deleting data
```

The databases keep their data between `stop`/`start` cycles. Use `reset.sh` if you want a fresh load.

---

## What's running where

```
┌─────────────────────────────────────────────────────────────┐
│  http://localhost:5500/login.html                           │
│  Phase 3 dashboard (Python's http.server)                   │
│  - serves index.html, JS, CSS                               │
│  - JS calls window.AERONETB_API_BASE = localhost:3000       │
└──────────────────────────┬──────────────────────────────────┘
                           │ fetch + JWT
                           ▼
┌─────────────────────────────────────────────────────────────┐
│  http://localhost:3000                                      │
│  Phase 2 REST API (Node + Express, in-process)              │
│  - JWT auth, RBAC, audit logging                            │
│  - reads/writes both DBs                                    │
└──────────────────────────┬──────────────────────────────────┘
                           │ pg + mongo drivers
              ┌────────────┴────────────┐
              ▼                         ▼
┌──────────────────────────┐  ┌──────────────────────────┐
│  localhost:5432          │  │  localhost:27017         │
│  Postgres 16 (Docker)    │  │  Mongo 7 (Docker)        │
│  Phase 1 schema + seed   │  │  Phase 1 collections     │
└──────────────────────────┘  └──────────────────────────┘
```

---

## Troubleshooting

### Verify says "users only 0" right after `docker compose up`

The init scripts haven't finished yet. Wait 20 seconds and re-run `./verify.sh`. Or watch the logs: `docker compose logs -f postgres` and wait for `database system is ready`.

### Verify says "users only 0" minutes after up, even after waiting

The init scripts didn't run. This happens when the data volume already had a database in it from a previous attempt — Postgres skips init on existing volumes. Nuke and retry:
```bash
./reset.sh
docker compose up -d
sleep 20
./verify.sh
```

### API says `[boot] startup failed: connect ECONNREFUSED`

Databases aren't up yet, or your `.env` is wrong. Confirm with `docker compose ps` that both containers say `healthy`. If they do, check that `PG_CONNECTION_STRING` and `MONGO_URI` in `.env` point at `localhost` (not `aeronetb-postgres` — that hostname only resolves inside Docker).

### Browser console: `Access to fetch at ... blocked by CORS policy`

The dashboard is served from a port the API doesn't trust. Check `CORS_ORIGINS` in `.env` includes the dashboard's URL (`http://localhost:5500`). Restart the API after editing `.env`.

### Browser: login works but tabs don't load

Open browser DevTools → Network tab. Look for the first failing request. Common causes:
- API down — restart it
- Token expired — sign out and back in
- Permission denied (403) — check the user has the right role

### Postgres port 5432 already in use

You have another Postgres running. Either stop it (Mac: `brew services stop postgresql`), or edit `docker-compose.yml` to map `"5433:5432"` and update `PG_CONNECTION_STRING` accordingly.

### Mongo port 27017 already in use

Same fix: change the host-side port mapping in `docker-compose.yml` and update `MONGO_URI` in the API's `.env`.

### Want to start completely fresh

```bash
cd ~/aeronetb/aeronetb-run
./reset.sh                     # Stops containers, wipes data volumes
docker compose up -d           # Re-loads everything from Phase 1
sleep 20
./verify.sh
```

---

## I don't want to use Docker

You can install Postgres and Mongo natively. Briefly:

**macOS (Homebrew):**
```bash
brew install postgresql@16 mongodb-community node
brew services start postgresql@16
brew services start mongodb-community

# Create the DB
createdb aeronetb

# Load Phase 1
cd ~/aeronetb/aeronetb-phase1
psql aeronetb -f sql/01_schema.sql
psql aeronetb -f sql/02_triggers.sql
psql aeronetb -f sql/03_seed.sql
psql aeronetb -f sql/04_sample_data.sql
mongosh aeronetb mongo/01_setup.js
mongosh aeronetb mongo/02_sample_data.js
```

Then in `api.env`, change:
- `PG_CONNECTION_STRING=postgresql://$USER@localhost:5432/aeronetb` (Homebrew uses your username, no password)
- Everything else stays the same.

**Ubuntu/Debian:** `sudo apt install postgresql mongodb-org nodejs`, same pattern. Postgres on Linux defaults to `peer` auth — easiest is to switch the `postgres` user's password and use the standard connection string.

The rest of the runbook (Steps 3-5) is identical.

---

## Recording your video demo

Once everything works, the recommended 15-minute video flow:

1. **Show the architecture** (sketch on paper or screen-share this README's diagram)
2. **Open three terminals side by side**: Docker logs, API logs, browser DevTools open on Network
3. **Walk through each role** following the demo flow in `aeronetb-phase3/README.md`
4. **Show the immutability defence** at the database level: `docker exec -it aeronetb-postgres psql -U postgres -d aeronetb` then `UPDATE certifications SET certification_doc_ref = 'tampered.pdf' WHERE certification_id = 1;` → the trigger rejects it
5. **Show the audit log** in the Auditor tab — every action you just performed is recorded

Save the video as `100775813_videoDemo.mp4` for inclusion in the final ZIP.
