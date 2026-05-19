# AeroNetB SCMS — Phase 1: Database Foundation

Refined relational + document model implementation for the Task 1 design.
Built for **PostgreSQL 14+** and **MongoDB 6+** (compatible with MongoDB
Atlas M0 free tier).

## What's in this folder

```
aeronetb/
├── README.md                  ← you are here
├── REFINEMENTS.md             ← drop-in for Logbook §3 ("Refined Models")
├── sql/
│   ├── 01_schema.sql          ← DDL: all 24 tables, FKs, CHECK, indexes, views
│   ├── 02_triggers.sql        ← Certification immutability (NFR2), updated_at
│   ├── 03_seed.sql            ← Roles, permissions, role-permission grid (RBAC)
│   └── 04_sample_data.sql     ← Suppliers, parts, orders, deliveries, QC, IoT
└── mongo/
    ├── 01_setup.js            ← 3 collections with $jsonSchema validators + indexes
    └── 02_sample_data.js      ← Sample QC reports + 60min of IoT readings
```

Run the SQL files in order, then the Mongo files in order. Re-running is
idempotent for development — `01_schema.sql` drops tables first and
`01_setup.js` drops collections first.

## Demo users

All six demo users share password **`Demo123!`** (bcrypt-hashed in
`04_sample_data.sql`, cost factor 10). Change them in any wider deployment.

| Email | Role | Use for testing |
|---|---|---|
| alice@aeronetb.demo | Procurement Officer | Create suppliers, place orders |
| bob@aeronetb.demo | Quality Inspector | Create QC reports, draft certs |
| carol@aeronetb.demo | Supply Chain Manager | Approve orders, view dashboards |
| dave@aeronetb.demo | Equipment Engineer | Manage IoT, view sensor charts |
| eve@aeronetb.demo | Auditor | Read-only, flag non-compliance |
| frank@aeronetb.demo | Quality Inspector | Second inspector (multi-author QC) |

## Running locally (Postgres)

Assuming you have Postgres installed:

```bash
createdb aeronetb
psql -d aeronetb -f sql/01_schema.sql
psql -d aeronetb -f sql/02_triggers.sql
psql -d aeronetb -f sql/03_seed.sql
psql -d aeronetb -f sql/04_sample_data.sql
```

Verify:

```sql
SELECT COUNT(*) FROM users;                    -- 6
SELECT COUNT(*) FROM purchase_orders;          -- 6
SELECT * FROM v_supplier_performance;          -- 5 rows
SELECT * FROM v_qc_pass_rate;                  -- a few rows
SELECT role_name, COUNT(*) AS perms
FROM roles r JOIN role_permissions rp USING (role_id)
GROUP BY role_name;                            -- per-role permission counts
```

## Running locally (Mongo)

```bash
mongosh "mongodb://localhost:27017" --file mongo/01_setup.js
mongosh "mongodb://localhost:27017" --file mongo/02_sample_data.js
```

Verify:

```javascript
use aeronetb
db.dim_ndt_reports.countDocuments()            // 3
db.environmental_reports.countDocuments()      // 1
db.iot_readings.countDocuments()               // ~50
db.iot_readings.find().sort({timestamp:-1}).limit(1)
```

## Running on Render (Postgres)

1. In Render dashboard → New → PostgreSQL → free tier
2. Wait for provisioning; copy the **External Database URL**
3. From your terminal:
   ```bash
   psql "$RENDER_DB_URL" -f sql/01_schema.sql
   psql "$RENDER_DB_URL" -f sql/02_triggers.sql
   psql "$RENDER_DB_URL" -f sql/03_seed.sql
   psql "$RENDER_DB_URL" -f sql/04_sample_data.sql
   ```

Render's free tier expires the database after 90 days — fine for the
demo window, but **document the creation date in your logbook** so you
know when to refresh it before the viva.

## Running on MongoDB Atlas (free M0)

1. Atlas → Create → M0 free cluster (pick the AWS/Azure region closest)
2. Network Access → Add IP `0.0.0.0/0` (demo only; restrict for prod)
3. Database Access → create user `aeronetb_app` with read/write to `aeronetb`
4. Connect → "Drivers" → copy the connection string, replace `<password>`
5. Run:
   ```bash
   mongosh "$ATLAS_URI" --file mongo/01_setup.js
   mongosh "$ATLAS_URI" --file mongo/02_sample_data.js
   ```

## Things that prove the design works (use these in the demo)

1. **NFR2 — certification immutability.**
   Approve and seal certification 1, then try to tamper with it:
   ```sql
   UPDATE certifications SET certification_doc_ref = 'tampered.pdf'
   WHERE certification_id = 1;
   -- ERROR:  Certification 1 is immutable and cannot be modified (NFR2).
   ```

2. **FR1 — same part from multiple suppliers.**
   ```sql
   SELECT s.business_name, spo.supplier_part_code, spo.customisation_summary
   FROM   parts p
   JOIN   supplier_part_offerings spo ON spo.part_id = p.part_id
   JOIN   suppliers s                 ON s.supplier_id = spo.supplier_id
   WHERE  p.part_id = 1;
   -- Returns 3 rows: AeroParts, Titan, Pacific — each with a different
   --   customisation, exactly the FR1 example.
   ```

3. **End-to-end traceability** (raw material → delivered part → QC):
   ```sql
   SELECT  di.serial_number,
           mb.material_type,
           mb.origin_supplier_name,
           qr.report_type,
           qr.current_status
   FROM    delivered_items di
   JOIN    delivered_item_materials dim_ ON dim_.delivered_item_id = di.delivered_item_id
   JOIN    material_batches mb           ON mb.material_batch_id   = dim_.material_batch_id
   LEFT JOIN qc_reports qr               ON qr.delivered_item_id   = di.delivered_item_id
   WHERE   di.delivered_item_id = 1;
   ```

4. **Cross-DB linkage** (Mongo report → Postgres delivered item):
   ```javascript
   // In mongosh:
   db.dim_ndt_reports.findOne({reportId: 'QC-DIM-2026-0001'}).deliveredItemId
   // → 1
   ```
   ```sql
   -- In psql:
   SELECT serial_number FROM delivered_items WHERE delivered_item_id = 1;
   ```

5. **NFR7 dashboard-ready views:**
   ```sql
   SELECT * FROM v_supplier_performance;   -- per-supplier on-time %
   SELECT * FROM v_qc_pass_rate;           -- pass/fail by category
   ```

## What comes next

Phase 1 is the foundation. Still to build:

- **Phase 2** — Node.js + Express API with JWT auth, RBAC middleware,
  audit logging middleware, and CRUD endpoints across both databases.
- **Phase 3** — HTML/JS dashboard with role-specific views, live IoT
  charts, QC trend visualisations.
- **Phase 4** — Render + MongoDB Atlas deployment guide with
  environment variable setup and screenshots checklist.
- **Phase 5** — The Logbook document (`100775813_Logbook.docx`)
  pulling everything together per the D-II spec.
