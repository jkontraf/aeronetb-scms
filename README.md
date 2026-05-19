# AeroNetB SCMS

Task 2 for 5CM506 Data Driven Systems.

Hybrid SCMS for AeroNetB Aerospace. Relational data in PostgreSQL,
flexible-schema data (QC reports, IoT readings) in MongoDB. Node/Express
backend, vanilla JS frontend with five role-specific views.

## Live URLs

- Dashboard: https://aeronetb-dashboard.onrender.com
- API health: https://aeronetb-api-87pg.onrender.com/health

Demo accounts (password `Demo123!`):

| Email | Role |
|---|---|
| alice@aeronetb.demo | Procurement Officer |
| bob@aeronetb.demo | Quality Inspector |
| carol@aeronetb.demo | Supply Chain Manager |
| dave@aeronetb.demo | Equipment Engineer |
| eve@aeronetb.demo | Auditor |
| frank@aeronetb.demo | Quality Inspector |

Render free tier sleeps after 15 min — first request may take 30–60 s.

## Layout

```
backend/        Node + Express API
frontend/       HTML / CSS / JS dashboard
database/
├── sql/        PostgreSQL DDL, triggers, seed, sample data
└── mongo/      MongoDB setup + sample data
```

## Run locally

Need Node 18+.

Load `database/sql/01_schema.sql` through `04_sample_data.sql` into
an empty Postgres database (in order).

Load `database/mongo/01_setup.js` and `02_sample_data.js` into
MongoDB (`use aeronetb` first).

Backend:

```
cd backend
cp .env.example .env       # fill in connection strings
npm install
npm start
```

Frontend:

```
cd frontend
npx serve -p 5500
```

Open http://localhost:5500/login.html

If your API isn't on localhost:3000, edit `window.AERONETB_API_BASE`
in `login.html` and `index.html`.

## Deployment

Deployed on Render free tier + MongoDB Atlas M0.

Backend env vars:

```
PG_CONNECTION_STRING, PG_SSL=true
MONGO_URI, MONGO_DB_NAME=aeronetb
JWT_SECRET, JWT_EXPIRES_IN=8h
CORS_ORIGINS (dashboard URL)
```

Don't set `PORT` — Render does that.
