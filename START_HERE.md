# START HERE

You just unzipped this. **Read this file, run the commands, done.**

If anything below fails, open `aeronetb-run/RUN.md` for full troubleshooting.

---

## What's in this folder

```
aeronetb/
├── START_HERE.md         ← you are reading this
├── aeronetb-phase1/      ← database files (loaded automatically)
├── aeronetb-phase2/      ← REST API (Node.js)
├── aeronetb-phase3/      ← dashboard (HTML/JS)
└── aeronetb-run/         ← scripts that glue it all together
```

---

## Before you start — install these (one time)

1. **Docker Desktop** — https://docs.docker.com/get-docker/
   (After installing, OPEN Docker Desktop and wait for the whale icon to stop animating before continuing.)
2. **Node.js LTS** — https://nodejs.org/

Verify both are installed by opening a terminal and running:
```
docker --version
node --version
```
Both should print a version. If either says "command not found", install it and restart your terminal.

---

## Run it (the 4 commands)

Open a terminal and `cd` into this folder (the one with `START_HERE.md` in it).

### Terminal 1 — start the databases

```bash
cd aeronetb-run
chmod +x *.sh
docker compose up -d
sleep 25
./verify.sh
```

You should see `=== ALL CHECKS PASSED ===` at the bottom. If not, wait 20 more seconds and re-run `./verify.sh` — the database init scripts may still be running.

### Terminal 2 — start the API

```bash
cd aeronetb-run
cp api.env ../aeronetb-phase2/.env
cd ../aeronetb-phase2
npm install
npm run dev
```

You'll see "AeroNetB API listening on :3000". **Leave this terminal open**.

### Terminal 3 — start the dashboard

```bash
cd aeronetb-phase3
python3 -m http.server 5500
```

**Leave this terminal open too**.

(If `python3` isn't installed: on macOS run `xcode-select --install`, on Windows install Python from python.org. Or use any other static file server — `npx http-server -p 5500` works if you have Node.)

### Browser — open the app

Go to **http://localhost:5500/login.html**

Click any of the demo account buttons (they auto-fill the password `Demo123!`):

- **alice@aeronetb.demo** — Procurement Officer
- **bob@aeronetb.demo** — Quality Inspector
- **carol@aeronetb.demo** — Supply Chain Manager
- **dave@aeronetb.demo** — Equipment Engineer
- **eve@aeronetb.demo** — Auditor

---

## What you should see

Each role sees a different set of tabs based on their permissions. That's the RBAC working end-to-end across all three layers (database, API, dashboard).

Try this for an instant "wow" moment:
1. Log in as **Dave** → click "Equipment & IoT" → watch the live chart update every 5 seconds with fresh sensor data.
2. Log in as **Carol** → click "Operations" → see KPIs and the order pipeline chart, approve a pending order.
3. Log in as **Eve** → click "Audit & Trace" → enter `SN-FP-A-2026-00001` → see the full traceability tree of one delivered part.

---

## When you're done

Stop the API (Ctrl+C in terminal 2) and the dashboard server (Ctrl+C in terminal 3).
The databases keep running in the background. To stop them too:

```bash
cd aeronetb-run
docker compose stop
```

To restart everything later, just repeat the three "run it" commands above. The databases remember their state.

---

## Something broke?

The most common fixes, in order of likelihood:

| Symptom | Fix |
|---|---|
| Verify says "users only 0" | Wait 20s and re-run `./verify.sh` — init not finished yet |
| API: "ECONNREFUSED" on startup | Databases aren't up. `docker compose ps` should show both "healthy" |
| Browser: "CORS error" | API isn't trusting your browser's origin. Check `.env` has `CORS_ORIGINS=http://localhost:5500,...` |
| "port already in use" | Something else is using 3000/5432/5500/27017. See `aeronetb-run/RUN.md` for port remapping |
| Want to start completely fresh | `cd aeronetb-run && ./reset.sh && docker compose up -d && sleep 25 && ./verify.sh` |

Full troubleshooting + a no-Docker alternative is in `aeronetb-run/RUN.md`.
