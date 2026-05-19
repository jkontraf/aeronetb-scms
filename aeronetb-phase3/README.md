# AeroNetB SCMS — Phase 3: Dashboard

Single-page HTML + vanilla JS dashboard, no build step. Renders five
role-specific views by reading the user's permissions from the API and
hiding tabs they can't access. Designed to look like an aerospace
operations console: refined, dense with data, instrument-panel typography.

**Prerequisites:** Phases 1 and 2 must be running. The dashboard hits the
Phase 2 API at `window.AERONETB_API_BASE` (default `http://localhost:3000`).

## Running locally

The dashboard is plain static files — no build, no framework, no npm
install. Serve the folder with anything. Easiest:

```bash
cd phase3-dashboard
python3 -m http.server 5500          # or any port
# → http://localhost:5500/login.html
```

If port 5500 is in use, try 8000 or 8080 — just update the API's
`CORS_ORIGINS` to match.

## CORS configuration (important!)

The API needs to allow the dashboard's origin. In `phase2-api/.env`,
ensure `CORS_ORIGINS` contains the URL where you're serving the dashboard:

```
CORS_ORIGINS=http://localhost:5500,http://127.0.0.1:5500,http://localhost:8000
```

For production (Render), set it to your dashboard's deployed URL.

## Configuring the API endpoint

Edit the `window.AERONETB_API_BASE` line at the top of both `login.html`
and `index.html`:

```html
<script>
    window.AERONETB_API_BASE = 'https://aeronetb-api.onrender.com';
</script>
```

For local development the default `http://localhost:3000` is correct.

## File layout

```
phase3-dashboard/
├── README.md             ← you are here
├── login.html            ← sign-in screen with demo account hints
├── index.html            ← main shell (app bar + tabnav + main)
├── css/
│   └── styles.css        ← all styling. CSS variables for theming
└── js/
    ├── api.js            ← fetch wrapper grouped by API domain
    ├── auth.js           ← token + user storage (localStorage)
    ├── app.js            ← boot, tab routing, shared UI helpers (ui.*)
    └── views/
        ├── manager.js     ← Supply Chain Manager view (KPIs + charts)
        ├── procurement.js ← Procurement Officer view (suppliers + orders)
        ├── quality.js     ← Quality Inspector view (QC + certs)
        ├── engineer.js    ← Equipment Engineer view (LIVE IoT chart, 5s poll)
        └── auditor.js     ← Auditor view (trace + audit log + flag)
```

## What each role sees

The tab nav in `app.js` declares which permissions gate each tab. When a
user logs in, their permissions (from `/api/auth/me`) decide which tabs
appear; the rest are not rendered at all.

| Tab | Permission gate | Default users | Key features |
|---|---|---|---|
| Operations | `ORDER_APPROVE` ∨ `AUDIT_READ` | Carol, Eve | 4 KPI tiles, order-pipeline bar chart, supplier on-time-% chart, approval queue with one-click approve |
| Procurement | `SUPPLIER_WRITE` ∨ `ORDER_WRITE` | Alice | Supplier table, recent orders table, "new supplier" modal, "new order" modal with multi-line picker |
| Quality | `QC_WRITE` ∨ `CERT_WRITE` | Bob, Frank | QC reports table (click row to see the Mongo payload joined), "new QC report" modal (**hybrid write**), certifications table with seal action |
| Equipment & IoT | `IOT_READ` ∨ `EQUIPMENT_READ` | Dave, Carol | Device tiles with latest reading + live status dot, **live line chart polling every 5s**, recent alerts |
| Audit & Trace | `AUDIT_READ` | Eve | Trace-by-serial input → full traceability tree, recent activity feed, filterable audit log, non-compliance flag form |

A user with no matching permissions sees a friendly empty state.

## Things to defend in the demo

### 1. "How does the dashboard know what to show each user?"

Three layers:
- On login, `POST /api/auth/login` returns a JWT and the user's roles + permissions. `js/auth.js` caches these in `localStorage`.
- `js/app.js` declares a `TABS` array mapping each tab to required permissions (e.g. Quality requires `QC_WRITE` OR `CERT_WRITE`). It filters TABS by `user.permissions` and only renders the allowed ones.
- Even within an allowed tab, individual buttons check `auth.can('PERMISSION')` before showing — e.g. the "Approve" button only appears for users with `ORDER_APPROVE`.
- But: **frontend gating is UX, not security.** A malicious user could remove the `disabled` attribute or call `api.orders.approve(5)` directly. The API still re-checks every permission via `requirePermission` middleware (Phase 2). The frontend is a courtesy; the API is the enforcer.

### 2. "Walk me through the hybrid write."

Open the Quality tab as Bob, click "+ New QC report". The modal collects:
- A delivered item (from `/api/delivered-items`)
- Report type (DIMENSIONAL_NDT or ENVIRONMENTAL)
- Payload as JSON (measurements array or environmental object)

On submit, the dashboard POSTs to `/api/qc/reports`. The API (Phase 2 `routes/qc.js`):
1. Resolves `partId` and `supplierPartId` from the delivered item.
2. Inserts the full payload (with server-injected `partId`, `deliveredItemId`, `inspector`) into the correct Mongo collection. Gets back an `_id`.
3. Opens a Postgres transaction. Inserts `qc_reports` with `mongo_report_ref = mongo:<coll>:<oid>`. Inserts `qc_report_versions`.
4. COMMITs.
5. If steps 3-4 throw, rolls back Postgres and issues a compensating `deleteOne` on the Mongo doc.

The dashboard's toast shows both IDs so the demo audience can see the link is real.

### 3. "Show me real-time visualisation."

Switch to the Equipment & IoT tab as Dave. Watch the countdown ("next refresh in 5s") tick down. Every 5 seconds it calls `GET /api/iot/readings?deviceId=1&sinceMinutes=30` and `chart.update('none')` — the line slides without re-animating. The pulsing green dot in the top-right is a CSS-only `pulse` keyframe.

Click a different device tile and the chart re-targets. The y-axis automatically scales because each device type reports different metrics (CNC mill: temp + vibration; autoclave: high temp only; CMM: pressure + ambient temp).

The polling timer is stored in a variable in the view's closure. The `render()` function returns a cleanup function that `app.js` calls when you switch tabs — so the timer is cancelled and doesn't leak. (This is the most common bug in dashboards built this way; flag it as a thing you got right.)

### 4. "Explain the traceability tree."

Auditor tab → enter `SN-FP-A-2026-00001` → Trace. The dashboard calls:
- `GET /api/delivered-items?serialNumber=SN-FP-A-2026-00001` → finds the delivered_item_id
- `GET /api/delivered-items/:id/trace` → server-side multi-table JOIN: delivered_item → part → supplier → order → shipment → material_batches → qc_reports → certifications

It renders a tree showing each branch. The certifications branch shows which are SEALED vs DRAFT — the sealed ones are the NFR2 immutable records. The tree is built with hairline left-borders, not a heavyweight tree component — keeps it readable.

### 5. "How does the live status dot work?"

CSS only — `@keyframes pulse` in `styles.css`. The pulse stays green when the most recent API call succeeded and turns to "stale" if any call failed. The countdown is a separate `setInterval` so it ticks every second even while the data fetches every 5.

## Screenshots checklist for Logbook §5

D-II requires a screenshot of "the implemented GUI for each requirement". Take these in order:

1. **Login screen** with demo-account hints visible.
2. **Manager (Operations)** showing 4 KPI tiles + both charts + approval queue.
3. **Procurement** — supplier table.
4. **New order modal** with at least 2 lines configured and a supplier selected.
5. **Quality** — QC reports table with mixed statuses (DRAFT / SUBMITTED / APPROVED).
6. **New QC report modal** mid-fill, showing the measurements JSON.
7. **QC detail modal** — must show the measurements table and Mongo reference (proves the hybrid).
8. **Certifications** — at least one row with the SEALED badge.
9. **Equipment & IoT** — device tiles + live chart with multiple metrics.
10. **Audit & Trace** — a populated trace tree for an item with QC + cert.
11. **Audit log** filtered to OUTCOME=DENIED — proves RBAC denials are recorded.
12. **403 example** — log in as Eve, try clicking something she can't do (the buttons are hidden, but you can show the audit log entry for a DENIED outcome generated when Alice tried to approve an order, etc).

## What's coming in Phase 4

Deployment guide for Render (API + dashboard as a static site) + MongoDB
Atlas. Includes the screenshots checklist for proving "Implementation
Details" in Logbook §2 (URLs, credentials, working access).
