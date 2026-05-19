# Refinements to the Task 1 Logical Model

**Student:** Ioannis Kontrafouris (100775813)
**Module:** 5CM506 Data Driven Systems

This document records every change made to the logical model presented in
the Task 1 Database Design Document (DDD), and the reasoning for each
change. It populates **Section 3 of the Logbook** ("Refined Logical
Models") and provides the basis for defending each decision in the demo.

---

## A. Relational model refinements (PostgreSQL)

| # | Refinement | Reason | DDD reference |
|---|------------|--------|---------------|
| R1 | Table `User` renamed to `users` (and all tables to snake_case plural) | `user` is a reserved word in PostgreSQL; the snake_case convention avoids identifier quoting and is the universal Postgres style | §4.2 (User table) |
| R2 | DBMS migrated from SQL Server to PostgreSQL | Permitted by the brief's "Technology Equivalence Note". PostgreSQL has a free hobby tier on Render (Render does not host SQL Server) | §4.1 (relational choice) |
| R3 | `SERIAL` / `BIGSERIAL` replace SQL Server `IDENTITY` | Postgres' native auto-increment | §4.2 |
| R4 | `TIMESTAMP` replaces `DATETIME` | Postgres convention; same semantics | §4.2 |
| R5 | `TEXT` used for free-form fields (no Postgres `VARCHAR(MAX)`) | Postgres has no MAX; `TEXT` has no length limit | §4.2 |
| R6 | Added `password_hash`, `is_active`, `last_login` to `users` | The DDD assumed an external IdP via `auth_id`; the demo needs local credentials for login | §4.2 (auth_id) |
| R7 | Added `created_at` / `updated_at` to lifecycle tables | Supports NFR3 (audit logging) and dashboard freshness; `updated_at` is auto-maintained by trigger `fn_set_updated_at` | NFR3 |
| R8 | `CHECK` constraints encode all status enums (e.g. `purchase_orders.status IN ('PLACED','CONFIRMED','DISPATCHED','DELIVERED','COMPLETED','CANCELLED')`) | Replaces free-form `VARCHAR(50)` with database-level domain integrity; matches the lifecycle states named verbatim in FR2/FR3 | FR2, FR3 |
| R9 | `UNIQUE` constraints on natural keys: `users.email`, `roles.role_name`, `suppliers.business_name`, `shipments.tracking_number`, `delivered_items.serial_number`, `supplier_part_offerings.supplier_part_code`, `parts.part_id ↔ part_baseline_specs.part_id` (1:1) | Domain integrity. Two suppliers cannot share a business name; one user cannot have two emails; tracking numbers are globally unique by carrier convention | §3.3 (1:1), §4.2 |
| R10 | Indexes on every foreign key column and on time-series fields (`sensor_readings(device_id, timestamp DESC)`, `shipment_events(shipment_id, event_timestamp DESC)`) | Postgres auto-indexes PKs/UNIQUE but **not** FKs. Without these indexes, JOINs scan whole tables — fine for 100 rows, fatal at 100k | NFR4 (scalability) |
| R11 | `IsImmutable` enforced by trigger `fn_enforce_certification_immutability` (blocks UPDATE/DELETE on rows where `is_immutable = TRUE`) | NFR2 said "via application logic or database level constraints". Database-level enforcement is defence in depth — even a compromised API account cannot tamper with sealed certifications | NFR2 |
| R12 | Trigger `fn_gate_certification_seal` prevents sealing an unapproved certification (the FALSE→TRUE transition requires `approved_at IS NOT NULL`) | Prevents accidentally locking a draft. Composes with R11: once sealed it cannot be unsealed | NFR2 |
| R13 | Added view `v_user_permissions` flattening user → role → permission | Single-query RBAC lookups; used by the API middleware in Phase 2 | FR8, NFR1 |
| R14 | Added view `v_supplier_performance` (on-time delivery %) | Pre-computes the metric NFR7 lists explicitly ("supplier performance analytics with on time delivery rates") | NFR7 |
| R15 | Added view `v_qc_pass_rate` (pass/fail counts by supplier and part category) | Pre-computes the metric NFR7 lists ("QC trend analysis with pass fail trends by supplier and part category") | NFR7 |
| R16 | `audit_logs` adds `details JSONB` and `ip_address VARCHAR(45)` | Structured detail (old/new values, request context) is more queryable than VARCHAR concatenation; IPv6 needs 45 chars | NFR3 |
| R17 | `audit_logs.audit_id` and `sensor_readings.reading_id` use `BIGSERIAL` instead of `SERIAL` | Both are high-volume tables; INT4 max (2.1B) is reachable in production IoT scenarios. INT8 future-proofs them | NFR4 |
| R18 | `purchase_order_lines.quantity > 0` and `qc_report_versions.version_no > 0` enforced via `CHECK` | Domain integrity (can't order zero of something) | §4.2 |
| R19 | `qc_reports` gains `mongo_report_ref` column | Concrete cross-DB linkage. The DDD said "shared identifiers" — this is where the identifier physically lives | §4.4 |
| R20 | `purchase_orders.created_by_emp_id` (FK to users) added | Attribution for NFR3 — every order must be linkable to the officer who placed it | FR8, NFR3 |

### Tables not in the original model
None. All 24 entities from the DDD are present.

### Entity name reconciliation
- "Auditor" (FR8, §3.2) and "Regulator" (§2.3 stakeholder table) refer to
  the same role. I have used `AUDITOR` consistently throughout. This is
  worth flagging in the demo as an inconsistency identified during
  refinement.

---

## B. Document model refinements (MongoDB)

| # | Refinement | Reason | DDD reference |
|---|------------|--------|---------------|
| M1 | Collection names `dim_ndt_reports`, `environmental_reports`, `iot_readings` (snake_case) | Mongo convention; aligns with PostgreSQL naming so devs don't have to context-switch | §4.3 |
| M2 | `$jsonSchema` validators added to all three collections with `validationAction: error` | DDD described structures but didn't constrain them. Validators turn the design into enforced rules — bad documents are rejected at insert time. Critical for NFR5 (heterogeneous data still needs *some* integrity) | §4.3, NFR5 |
| M3 | Compound index `{ deviceId: 1, timestamp: -1 }` on `iot_readings` | Time-series queries ("last 5 minutes of readings for device X") are the dominant access pattern. Without this index every chart query scans the whole collection | NFR4, NFR7 |
| M4 | Singular indexes on `deliveredItemId`, `partId`, `inspector.employeeId` in QC collections | These are the cross-DB linkage fields. Indexing them makes Mongo→Postgres lookups (and the reverse) cheap | §4.4 |
| M5 | Unique index on `reportId` | A report's business identifier (e.g. `QC-DIM-2026-0001`) is human-meaningful and must be unique. The Mongo `_id` is internal | §4.3 |
| M6 | `dim_ndt_reports.certification` sub-document is optional (`['object','null']`) | A report exists before it is approved. Approval/sealing fires only after sign-off (corresponds to certification state transitions in Postgres) | §4.3, NFR2 |
| M7 | Cross-DB linkage fields (`partId`, `deliveredItemId`, `supplierPartId`, `inspector.employeeId`, `deviceId`) are typed as `int` in the validator | Catches the most common cross-DB bug (storing a stringified ID in Mongo that won't match a Postgres int) at insert time | §4.4 |

### Why not switch QC reports to relational?
The DDD section 4.1 makes the case explicitly: Dim_NDT reports and
Environmental reports have **structurally different** payloads
(`measurements` array + `ndt` sub-doc vs. `temperatureRangeC` /
`humidityExposurePct`). Relational equivalents would be either sparse
columns or class-table inheritance — both worse than a document store for
this access pattern. This refinement choice was reviewed and rejected.

### Why not switch IoT to a relational time-series table?
PostgreSQL 14+ + TimescaleDB *would* handle this. But (a) the DDD design
already justifies Mongo for IoT (nested JSON in incoming streams), (b)
Render and free PG hosts don't enable TimescaleDB by default, and (c)
this would add an unnecessary technology. The hybrid stays as designed.

---

## C. Cross-database consistency strategy

DDD section 4.4 lists four mechanisms; the implementation reflects each:

| DDD mechanism | How it is enforced in this implementation |
|---|---|
| Common identifiers | Mongo collections include `partId`, `deliveredItemId`, `inspector.employeeId`, `deviceId` — all `int` matching Postgres PKs. Validator catches type mismatches |
| Application-level referential integrity | The API (Phase 2) will validate the existence of any referenced Postgres ID before inserting a Mongo document |
| Naming conventions | Postgres: `snake_case`. Mongo: `camelCase` (JSON convention). Mapping is mechanical: `delivered_item_id` ↔ `deliveredItemId` |
| Data ownership boundaries | Postgres = source of truth for users, suppliers, parts, orders, certifications (the *fact* a cert was sealed). Mongo = source of truth for QC payloads and IoT readings (the *content*). The `mongo_report_ref` column in `qc_reports` is the bridge |

---

## D. Items deferred (not in Phase 1)

These were considered but pushed to later phases for scope reasons:

1. **Row-level security in Postgres** — could use `CREATE POLICY` but RBAC
   is enforced in the API layer instead. Defensible because the brief
   asks for RBAC at the application level.
2. **MongoDB time-series collection** — would be ideal for `iot_readings`
   but requires Mongo 5.0+ and isn't supported on every free tier the
   student might switch to. Standard collection + compound index handles
   the demo load fine.
3. **Soft deletes** — no `deleted_at` column. Defensible because
   aerospace traceability prefers hard records: nothing is deleted, just
   superseded by new versions (which we already model).
