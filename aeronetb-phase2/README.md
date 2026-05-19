# AeroNetB SCMS — Phase 2: REST API

Node.js + Express API serving both the PostgreSQL relational database
and the MongoDB document store, with JWT authentication, RBAC, audit
logging, and immutability enforcement.

**Prerequisites:** Phase 1 must be loaded (schema, triggers, seed, sample
data, Mongo collections + sample). The API talks to those exact tables.

## Running locally

```bash
cd phase2-api
npm install

# Copy and edit the env template
cp .env.example .env
nano .env       # set PG_CONNECTION_STRING, MONGO_URI, JWT_SECRET

npm run dev     # http://localhost:3000
```

Then check it's alive:

```bash
curl http://localhost:3000/health
# { "status": "ok", "pg": true, "mongo": true, "env": "development" }
```

Log in as Alice (Procurement Officer):

```bash
curl -X POST http://localhost:3000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"alice@aeronetb.demo","password":"Demo123!"}'
```

Copy the `token` from the response — every subsequent call uses it:

```bash
TOKEN=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
curl -H "Authorization: Bearer $TOKEN" http://localhost:3000/api/suppliers
```

## Project layout

```
phase2-api/
├── package.json
├── .env.example
├── src/
│   ├── index.js           Wires middleware + routes + starts server
│   ├── config.js          Reads env vars; fails fast if missing
│   ├── db.js              Postgres pool + Mongo client
│   ├── middleware/
│   │   ├── auth.js        JWT verify, requirePermission, requireAnyPermission
│   │   ├── audit.js       Post-response audit log writer
│   │   └── error.js       Maps DB errors to HTTP statuses
│   └── routes/
│       ├── auth.js        Login, /me
│       ├── suppliers.js   CRUD
│       ├── parts.js       Read + supplier offerings
│       ├── orders.js      CRUD + approve (transactional)
│       ├── shipments.js   CRUD + events
│       ├── deliveries.js  Full traceability endpoint
│       ├── qc.js          Hybrid: Postgres header + Mongo payload
│       ├── certifications.js  Issue + approve/seal (NFR2 demo)
│       ├── iot.js         Hybrid: device registry + Mongo readings
│       ├── audit.js       Read-only audit log + non-compliance flag
│       ├── users.js       Directory listing
│       └── dashboard.js   Analytics endpoints (views + aggregations)
```

## Endpoint catalogue (drop straight into Logbook §4)

| Method | Endpoint URI | Description | Permission | Data sources |
|---|---|---|---|---|
| POST | `/api/auth/login` | Exchange email + password for a JWT | (public) | users |
| GET  | `/api/auth/me` | Get the current user's identity + permissions | authenticated | users, v_user_permissions |
| GET  | `/api/suppliers` | List suppliers (filter by `?status=`, `?search=`) | SUPPLIER_READ | suppliers |
| GET  | `/api/suppliers/:id` | Get supplier + on-time delivery metrics | SUPPLIER_READ | suppliers, v_supplier_performance |
| POST | `/api/suppliers` | Create supplier | SUPPLIER_WRITE | suppliers |
| PUT  | `/api/suppliers/:id` | Update supplier | SUPPLIER_WRITE | suppliers |
| GET  | `/api/parts` | List parts with supplier counts | PART_READ | parts, supplier_part_offerings |
| GET  | `/api/parts/:id` | Get part + baseline spec + all supplier offerings | PART_READ | parts, part_baseline_specs, supplier_part_offerings, supplier_part_features |
| GET  | `/api/orders` | List purchase orders (filter by `?status=`, `?supplierId=`) | ORDER_READ | purchase_orders, purchase_order_lines, suppliers |
| GET  | `/api/orders/:id` | Get order + lines + shipments | ORDER_READ | purchase_orders, purchase_order_lines, shipments, parts |
| POST | `/api/orders` | Create order + lines atomically (transaction) | ORDER_WRITE | purchase_orders, purchase_order_lines |
| PUT  | `/api/orders/:id` | Update order status / actual delivery date | ORDER_WRITE | purchase_orders |
| POST | `/api/orders/:id/approve` | Approve order: PLACED → CONFIRMED | ORDER_APPROVE | purchase_orders |
| GET  | `/api/shipments` | List shipments (filter by `?status=`, `?orderId=`) | SHIPMENT_READ | shipments, purchase_orders |
| GET  | `/api/shipments/:id` | Get shipment + events + delivered items | SHIPMENT_READ | shipments, shipment_events, delivered_items |
| POST | `/api/shipments` | Create shipment | SHIPMENT_WRITE | shipments |
| POST | `/api/shipments/:id/events` | Add checkpoint / customs / delivery event | SHIPMENT_WRITE | shipment_events, shipments |
| GET  | `/api/delivered-items` | List delivered items (filter by `?serialNumber=`, `?shipmentId=`) | SHIPMENT_READ or QC_READ or AUDIT_READ | delivered_items, purchase_order_lines, parts |
| GET  | `/api/delivered-items/:id/trace` | **Full end-to-end traceability** (FR6) | SHIPMENT_READ or QC_READ or AUDIT_READ | delivered_items, material_batches, qc_reports, certifications, parts, suppliers |
| GET  | `/api/qc/reports` | List QC report headers (filter by `?status=`, `?deliveredItemId=`) | QC_READ | qc_reports, qc_report_versions, parts |
| GET  | `/api/qc/reports/:id` | **Hybrid:** header + Mongo payload + all versions | QC_READ | qc_reports, qc_report_versions, dim_ndt_reports OR environmental_reports |
| POST | `/api/qc/reports` | **Hybrid:** create header + Mongo payload (compensating delete on failure) | QC_WRITE | qc_reports, qc_report_versions, dim_ndt_reports OR environmental_reports |
| PUT  | `/api/qc/reports/:id` | Change status; APPROVED/REJECTED need QC_APPROVE | QC_WRITE (+QC_APPROVE) | qc_reports, dim_ndt_reports OR environmental_reports |
| GET  | `/api/certifications` | List certifications | CERT_READ | certifications, delivered_items |
| GET  | `/api/certifications/:id` | Get one certification | CERT_READ | certifications |
| POST | `/api/certifications` | Issue (draft) certification | CERT_WRITE | certifications |
| POST | `/api/certifications/:id/approve` | **Approve + seal (NFR2 enforced by triggers)** | CERT_APPROVE | certifications |
| GET  | `/api/iot/devices` | List IoT devices | IOT_READ | iot_devices, equipment |
| GET  | `/api/iot/devices/:id` | Device + its latest reading (from Mongo) | IOT_READ | iot_devices, iot_readings |
| GET  | `/api/iot/readings` | Stream readings (filter by `?deviceId=`, `?sinceMinutes=`, `?limit=`) | IOT_READ | iot_readings |
| POST | `/api/iot/readings` | Ingest a reading (verifies device exists) | IOT_WRITE | iot_devices, iot_readings |
| GET  | `/api/audit-logs` | List audit entries (filterable) | AUDIT_READ | audit_logs, users |
| POST | `/api/audit-logs/flag` | Flag non-compliance | COMPLIANCE_FLAG | audit_logs |
| GET  | `/api/users` | User directory + roles | USER_READ | users, user_roles, roles |
| GET  | `/api/users/:id` | User detail + permissions | USER_READ | users, v_user_permissions |
| GET  | `/api/dashboard/supplier-performance` | On-time delivery % by supplier (view) | SUPPLIER_READ or AUDIT_READ | v_supplier_performance |
| GET  | `/api/dashboard/qc-pass-rate` | QC pass/fail rates by supplier & category (view) | QC_READ or AUDIT_READ | v_qc_pass_rate |
| GET  | `/api/dashboard/order-pipeline` | Order count + value by status | ORDER_READ or AUDIT_READ | purchase_orders, purchase_order_lines |
| GET  | `/api/dashboard/recent-activity` | Last N audit entries | AUDIT_READ | audit_logs, users |
| GET  | `/api/dashboard/iot-overview` | Per-device latest reading + alert count (Mongo aggregation) | IOT_READ or AUDIT_READ | iot_readings |

## Security model in one paragraph

Every authenticated endpoint runs through `requireAuth` (verifies the JWT,
loads user + permissions from `v_user_permissions`), then through
`requirePermission(<name>)` which 403s unless the named permission is in
the user's set. Audit logging happens in `auditMiddleware` after the
response is sent so it doesn't slow the user's request — the entry
includes who, what method, what entity, what outcome (SUCCESS / FAILURE /
DENIED) and the request IP. NFR2 (certification immutability) is enforced
in three layers: an `is_immutable` flag on the row, a `BEFORE UPDATE/DELETE`
trigger that blocks any mutation on sealed rows, and an approve/seal gate
trigger that prevents sealing an unapproved cert. The API uses these — it
doesn't override them.

## Test it end-to-end (your viva will probably ask this)

There's a `smoke-test.sh` next to this README that exercises the seven
most defensible behaviours. Run it after `npm start`:

```bash
chmod +x smoke-test.sh
./smoke-test.sh http://localhost:3000
```

Or step through manually:

```bash
# 1. Login as Carol (Supply Chain Manager)
TOKEN=$(curl -s -X POST http://localhost:3000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"carol@aeronetb.demo","password":"Demo123!"}' \
  | jq -r .token)

# 2. Approve a placed order (manager can; procurement cannot)
curl -X POST -H "Authorization: Bearer $TOKEN" \
  http://localhost:3000/api/orders/6/approve
# → 200 with status: CONFIRMED

# 3. Try to seal the already-sealed certification → NFR2 trigger blocks it
curl -X POST -H "Authorization: Bearer $TOKEN" \
  http://localhost:3000/api/certifications/1/approve
# → 409 "certification is already sealed"

# 4. Login as Alice and try to approve an order — RBAC denies
ALICE_TOKEN=$(curl -s -X POST http://localhost:3000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"alice@aeronetb.demo","password":"Demo123!"}' \
  | jq -r .token)

curl -X POST -H "Authorization: Bearer $ALICE_TOKEN" \
  http://localhost:3000/api/orders/6/approve
# → 403 "Forbidden: missing required permission"

# 5. Full traceability of a delivered item — material origin to certification
curl -H "Authorization: Bearer $TOKEN" \
  http://localhost:3000/api/delivered-items/1/trace | jq .

# 6. Live IoT readings (last 60 min for device 1)
curl -H "Authorization: Bearer $TOKEN" \
  "http://localhost:3000/api/iot/readings?deviceId=1&sinceMinutes=60" | jq .

# 7. Auditor view of recent activity
EVE_TOKEN=$(curl -s -X POST http://localhost:3000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"eve@aeronetb.demo","password":"Demo123!"}' \
  | jq -r .token)

curl -H "Authorization: Bearer $EVE_TOKEN" \
  http://localhost:3000/api/dashboard/recent-activity | jq .
```

## What's coming in Phase 3

The frontend dashboard. It will hit these endpoints to render five
role-specific views:

- **Procurement Officer** (Alice): supplier list/edit, place new orders
- **Quality Inspector** (Bob): create QC reports (hybrid write), draft certs
- **Supply Chain Manager** (Carol): approve orders, dashboard analytics
- **Equipment Engineer** (Dave): live IoT charts, device status
- **Auditor** (Eve): read-only across all domains, flag non-compliance, view audit log
