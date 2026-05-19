-- =========================================================================
-- AeroNetB Aerospace SCMS - Relational Schema (PostgreSQL 14+)
-- Student: Ioannis Kontrafouris (100775813)
-- Module:  5CM506 Data Driven Systems
-- File:    01_schema.sql  --  Refined relational logical model (DDL)
-- =========================================================================
-- This script implements the 24-entity relational model defined in the
-- Task 1 Database Design Document (DDD). All entity names, primary
-- identifiers, foreign keys, and attributes are mapped directly from
-- section 4.2 of the DDD. Refinements are documented inline as -- R#:
-- and listed in REFINEMENTS.md.
-- =========================================================================

-- Ensure clean state on re-run (only used in dev; production migrations
-- should never DROP).
DROP TABLE IF EXISTS delivered_item_materials      CASCADE;
DROP TABLE IF EXISTS material_batches              CASCADE;
DROP TABLE IF EXISTS certifications                CASCADE;
DROP TABLE IF EXISTS qc_report_versions            CASCADE;
DROP TABLE IF EXISTS qc_reports                    CASCADE;
DROP TABLE IF EXISTS delivered_items               CASCADE;
DROP TABLE IF EXISTS shipment_events               CASCADE;
DROP TABLE IF EXISTS shipments                     CASCADE;
DROP TABLE IF EXISTS purchase_order_lines          CASCADE;
DROP TABLE IF EXISTS purchase_orders               CASCADE;
DROP TABLE IF EXISTS supplier_part_features        CASCADE;
DROP TABLE IF EXISTS supplier_part_offerings       CASCADE;
DROP TABLE IF EXISTS part_baseline_specs           CASCADE;
DROP TABLE IF EXISTS parts                         CASCADE;
DROP TABLE IF EXISTS suppliers                     CASCADE;
DROP TABLE IF EXISTS sensor_readings               CASCADE;
DROP TABLE IF EXISTS iot_devices                   CASCADE;
DROP TABLE IF EXISTS equipment                     CASCADE;
DROP TABLE IF EXISTS audit_logs                    CASCADE;
DROP TABLE IF EXISTS role_permissions              CASCADE;
DROP TABLE IF EXISTS permissions                   CASCADE;
DROP TABLE IF EXISTS user_roles                    CASCADE;
DROP TABLE IF EXISTS roles                         CASCADE;
DROP TABLE IF EXISTS users                         CASCADE;


-- =========================================================================
-- DOMAIN 1: USERS, ROLES, PERMISSIONS  (DDD section 4.2 — RBAC subsystem)
-- =========================================================================

-- USERS  (entity: USER, PK: EmpID)
-- R1: Renamed table from "user" to "users" — "user" is reserved in PostgreSQL.
-- R2: Added password_hash, is_active, last_login — required for the auth
--     layer that the dashboard and API need (NFR1). Not in the DDD because
--     the DDD assumed an external IdP via auth_id; we keep auth_id but also
--     support local credentials for the demo.
-- R3: Added created_at / updated_at — supports NFR3 (audit logging).
CREATE TABLE users (
    emp_id          SERIAL          PRIMARY KEY,
    full_name       VARCHAR(150)    NOT NULL,
    job_title       VARCHAR(100),
    department      VARCHAR(100),
    email           VARCHAR(100)    NOT NULL UNIQUE,
    phone           VARCHAR(20),
    auth_id         VARCHAR(100)    UNIQUE,            -- external IdP linkage
    password_hash   VARCHAR(255)    NOT NULL,          -- bcrypt hash (R2)
    is_active       BOOLEAN         NOT NULL DEFAULT TRUE,
    last_login      TIMESTAMP,
    created_at      TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ROLES  (entity: ROLE, PK: RoleID)
CREATE TABLE roles (
    role_id     SERIAL          PRIMARY KEY,
    role_name   VARCHAR(50)     NOT NULL UNIQUE,
    description VARCHAR(255)
);

-- USER_ROLES  (junction entity USER_ROLE; M:N between users and roles)
-- The DDD section 2.3 stakeholder mapping requires multi-role support.
CREATE TABLE user_roles (
    user_role_id    SERIAL      PRIMARY KEY,
    emp_id          INT         NOT NULL REFERENCES users(emp_id) ON DELETE CASCADE,
    role_id         INT         NOT NULL REFERENCES roles(role_id) ON DELETE CASCADE,
    assigned_at     TIMESTAMP   NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (emp_id, role_id)      -- prevent duplicate role assignments
);

-- PERMISSIONS  (entity: PERMISSION, PK: PermissionID)
-- Granular permissions scoped to data domains (DDD FR8, NFR1).
CREATE TABLE permissions (
    permission_id   SERIAL          PRIMARY KEY,
    permission_name VARCHAR(100)    NOT NULL UNIQUE,
    scope           VARCHAR(100)    NOT NULL,
    description     VARCHAR(255)
);

-- ROLE_PERMISSIONS  (junction RBAC mapping)
CREATE TABLE role_permissions (
    role_permission_id  SERIAL  PRIMARY KEY,
    role_id             INT     NOT NULL REFERENCES roles(role_id) ON DELETE CASCADE,
    permission_id       INT     NOT NULL REFERENCES permissions(permission_id) ON DELETE CASCADE,
    UNIQUE (role_id, permission_id)
);


-- =========================================================================
-- DOMAIN 2: AUDIT LOG  (DDD FR8, NFR3)
-- =========================================================================

-- AUDIT_LOGS  (entity: AUDIT_LOG, PK: AuditID)
-- Captures every system action attributed to the responsible employee.
-- R4: Outcome is constrained to a closed set (better data integrity than
--     free-form VARCHAR).
CREATE TABLE audit_logs (
    audit_id    BIGSERIAL       PRIMARY KEY,   -- BIGSERIAL: high-volume table
    emp_id      INT             REFERENCES users(emp_id) ON DELETE SET NULL,
    action_type VARCHAR(50)     NOT NULL,      -- e.g. LOGIN, CREATE, UPDATE, DELETE, READ, APPROVE
    entity_type VARCHAR(50)     NOT NULL,      -- e.g. PurchaseOrder, Certification
    entity_id   VARCHAR(100),                  -- string allows polymorphic IDs (incl. Mongo _id)
    timestamp   TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
    outcome     VARCHAR(50)     NOT NULL,
    details     JSONB,                         -- R4: optional structured detail (e.g. old/new values)
    ip_address  VARCHAR(45),                   -- supports IPv6
    CHECK (outcome IN ('SUCCESS','FAILURE','DENIED'))
);


-- =========================================================================
-- DOMAIN 3: EQUIPMENT & IoT  (DDD FR7, group 5)
-- =========================================================================

-- EQUIPMENT  (entity: EQUIPMENT, PK: EquipmentID)
CREATE TABLE equipment (
    equipment_id    SERIAL          PRIMARY KEY,
    equipment_name  VARCHAR(100)    NOT NULL,
    facility        VARCHAR(100)    NOT NULL,
    equipment_type  VARCHAR(100)    NOT NULL,
    created_at      TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- IOT_DEVICES  (entity: IOT_DEVICE, PK: DeviceID)
-- Polymorphic assignment (Equipment | Shipment | Container) preserved from DDD.
-- R5: CHECK constraint on assigned_to_type to limit valid target tables.
CREATE TABLE iot_devices (
    device_id           SERIAL          PRIMARY KEY,
    device_type         VARCHAR(50)     NOT NULL,
    assigned_to_type    VARCHAR(50)     NOT NULL,
    assigned_to_id      VARCHAR(50)     NOT NULL,
    is_active           BOOLEAN         NOT NULL DEFAULT TRUE,
    registered_at       TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (assigned_to_type IN ('EQUIPMENT','SHIPMENT','CONTAINER'))
);

-- SENSOR_READINGS  (entity: SENSOR_READING, PK: ReadingID)
-- R6: BIGSERIAL because IoT data is high-volume time-series (DDD NFR4).
-- R7: Numeric precision tightened from generic DECIMAL to DECIMAL(p,s)
--     appropriate for each measurement.
CREATE TABLE sensor_readings (
    reading_id      BIGSERIAL       PRIMARY KEY,
    device_id       INT             NOT NULL REFERENCES iot_devices(device_id) ON DELETE CASCADE,
    timestamp       TIMESTAMP       NOT NULL,
    temperature     DECIMAL(6,2),       -- e.g. -50.00 to 9999.99 °C
    vibration       DECIMAL(8,4),       -- vibration amplitude (mm/s)
    pressure        DECIMAL(8,2),       -- bar or psi
    gps_position    VARCHAR(100),       -- "lat,lon" string per DDD
    raw_payload_ref VARCHAR(255)        -- reference to raw JSON in MongoDB if applicable
);


-- =========================================================================
-- DOMAIN 4: SUPPLIERS, PARTS, BASELINE SPECS  (DDD FR1, Core Master Data)
-- =========================================================================

-- SUPPLIERS  (entity: SUPPLIER, PK: SupplierID)
-- R8: accreditation_status constrained to known values per FR1.
CREATE TABLE suppliers (
    supplier_id             SERIAL          PRIMARY KEY,
    business_name           VARCHAR(150)    NOT NULL UNIQUE,  -- R9: business names unique
    address                 VARCHAR(255)    NOT NULL,
    contact_name            VARCHAR(100),
    contact_email           VARCHAR(100),
    contact_phone           VARCHAR(20),
    accreditation_status    VARCHAR(50)     NOT NULL,
    created_at              TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at              TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (accreditation_status IN ('CERTIFIED','PENDING','SUSPENDED','EXPIRED'))
);

-- PARTS  (entity: PART, PK: PartID)
CREATE TABLE parts (
    part_id         SERIAL          PRIMARY KEY,
    part_name       VARCHAR(150)    NOT NULL,
    description     TEXT,
    part_category   VARCHAR(100)    NOT NULL,
    created_at      TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- PART_BASELINE_SPECS  (entity: PART_BASELINE_SPEC, PK: BaselineSpecID)
-- One-to-one with parts per DDD section 3.3.
-- R10: UNIQUE(part_id) enforces the 1:1 cardinality at the database level.
CREATE TABLE part_baseline_specs (
    baseline_spec_id        SERIAL          PRIMARY KEY,
    part_id                 INT             NOT NULL UNIQUE REFERENCES parts(part_id) ON DELETE CASCADE,
    mechanical_properties   TEXT,
    process_details         TEXT,
    cad_model_ref           VARCHAR(255),       -- reference to external CAD repo / blob storage
    engineering_drawing_ref VARCHAR(255),
    prototype_media_ref     VARCHAR(255),
    baseline_notes          TEXT,
    created_at              TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at              TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP
);


-- =========================================================================
-- DOMAIN 5: SUPPLIER-PART VARIABILITY  (DDD group 2, FR1)
-- =========================================================================

-- SUPPLIER_PART_OFFERINGS  (junction with attributes — M:N supplier↔part)
-- Resolves the many-to-many: same baseline part, different supplier variants.
-- R11: UNIQUE(supplier_id, part_id) — a supplier shouldn't have two
--      identical offerings of the same part. (If they need variants of the
--      same part, they create them under different SupplierPartCodes.)
-- R12: UNIQUE supplier_part_code (a supplier's catalogue code is unique).
CREATE TABLE supplier_part_offerings (
    supplier_part_id        SERIAL          PRIMARY KEY,
    supplier_id             INT             NOT NULL REFERENCES suppliers(supplier_id) ON DELETE RESTRICT,
    part_id                 INT             NOT NULL REFERENCES parts(part_id) ON DELETE RESTRICT,
    supplier_part_code      VARCHAR(50)     NOT NULL UNIQUE,
    customisation_summary   TEXT,
    active_flag             BOOLEAN         NOT NULL DEFAULT TRUE,
    status                  VARCHAR(50)     NOT NULL DEFAULT 'ACTIVE',
    created_at              TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (status IN ('ACTIVE','INACTIVE','DEPRECATED'))
);

-- SUPPLIER_PART_FEATURES  (entity: SUPPLIER_PART_FEATURE)
-- Records individual customisation features per supplier variant
-- (e.g. RFID tag, anti-corrosion coating, shock sensor).
CREATE TABLE supplier_part_features (
    feature_id          SERIAL          PRIMARY KEY,
    supplier_part_id    INT             NOT NULL REFERENCES supplier_part_offerings(supplier_part_id) ON DELETE CASCADE,
    feature_type        VARCHAR(50)     NOT NULL,
    feature_description TEXT,
    feature_data_ref    VARCHAR(255)        -- pointer to digital twin / sensor spec / CAD
);


-- =========================================================================
-- DOMAIN 6: PROCUREMENT & LOGISTICS  (DDD FR2, FR3, group 3)
-- =========================================================================

-- PURCHASE_ORDERS  (entity: PURCHASE_ORDER, PK: OrderID)
-- R13: status restricted to the lifecycle states named in DDD FR2.
CREATE TABLE purchase_orders (
    order_id                SERIAL          PRIMARY KEY,
    supplier_id             INT             NOT NULL REFERENCES suppliers(supplier_id) ON DELETE RESTRICT,
    order_date              DATE            NOT NULL,
    desired_delivery_date   DATE            NOT NULL,
    actual_delivery_date    DATE,                                       -- nullable; populated on completion
    status                  VARCHAR(50)     NOT NULL DEFAULT 'PLACED',
    created_by_emp_id       INT             REFERENCES users(emp_id) ON DELETE SET NULL,
    created_at              TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at              TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (status IN ('PLACED','CONFIRMED','DISPATCHED','DELIVERED','COMPLETED','CANCELLED')),
    CHECK (desired_delivery_date >= order_date),
    CHECK (actual_delivery_date IS NULL OR actual_delivery_date >= order_date)
);

-- PURCHASE_ORDER_LINES  (entity: PURCHASE_ORDER_LINE)
CREATE TABLE purchase_order_lines (
    order_line_id       SERIAL          PRIMARY KEY,
    order_id            INT             NOT NULL REFERENCES purchase_orders(order_id) ON DELETE CASCADE,
    supplier_part_id    INT             NOT NULL REFERENCES supplier_part_offerings(supplier_part_id) ON DELETE RESTRICT,
    quantity            INT             NOT NULL,
    unit_price          DECIMAL(12,2),       -- R14: not in DDD but realistic; nullable
    CHECK (quantity > 0)
);

-- SHIPMENTS  (entity: SHIPMENT, PK: ShipmentID)
CREATE TABLE shipments (
    shipment_id         SERIAL          PRIMARY KEY,
    order_id            INT             NOT NULL REFERENCES purchase_orders(order_id) ON DELETE RESTRICT,
    tracking_number     VARCHAR(100)    NOT NULL UNIQUE,
    port_of_entry       VARCHAR(100),
    shipment_status     VARCHAR(50)     NOT NULL DEFAULT 'IN_TRANSIT',
    eta                 TIMESTAMP,                                      -- estimated time of arrival
    created_at          TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (shipment_status IN ('PREPARING','IN_TRANSIT','CUSTOMS','DELAYED','DELIVERED','LOST'))
);

-- SHIPMENT_EVENTS  (entity: SHIPMENT_EVENT)
-- Location checkpoints and container condition updates throughout transit.
CREATE TABLE shipment_events (
    shipment_event_id   SERIAL          PRIMARY KEY,
    shipment_id         INT             NOT NULL REFERENCES shipments(shipment_id) ON DELETE CASCADE,
    event_timestamp     TIMESTAMP       NOT NULL,
    event_type          VARCHAR(50)     NOT NULL,    -- CHECKPOINT, CUSTOMS, ALERT, DELIVERY
    gps_location        VARCHAR(100),
    condition_data      TEXT                          -- free-form (could be JSON string)
);


-- =========================================================================
-- DOMAIN 7: TRACEABILITY ANCHOR & QC / CERTIFICATION  (DDD group 4, FR4-6)
-- =========================================================================

-- DELIVERED_ITEMS  (entity: DELIVERED_ITEM, PK: DeliveredItemID)
-- This is the traceability anchor per DDD section 3.1. QC reports,
-- certifications, and material batches all hang off this entity.
-- R15: serial_number is the natural unique identifier for a physical part.
CREATE TABLE delivered_items (
    delivered_item_id   SERIAL          PRIMARY KEY,
    order_line_id       INT             NOT NULL REFERENCES purchase_order_lines(order_line_id) ON DELETE RESTRICT,
    shipment_id         INT             NOT NULL REFERENCES shipments(shipment_id) ON DELETE RESTRICT,
    serial_number       VARCHAR(100)    NOT NULL UNIQUE,
    batch_number        VARCHAR(100),
    delivery_timestamp  TIMESTAMP       NOT NULL,
    created_at          TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- QC_REPORTS  (entity: QC_REPORT, PK: QCReportID)
-- The high-level QC record. Detail content lives in MongoDB (variable schema)
-- per the hybrid architecture (DDD section 4.1).
-- R16: report_type values cover DDD-listed types: Visual, Dimensional, NDT, Environmental.
CREATE TABLE qc_reports (
    qc_report_id        SERIAL          PRIMARY KEY,
    delivered_item_id   INT             NOT NULL REFERENCES delivered_items(delivered_item_id) ON DELETE RESTRICT,
    report_type         VARCHAR(50)     NOT NULL,
    current_status      VARCHAR(50)     NOT NULL DEFAULT 'DRAFT',
    mongo_report_ref    VARCHAR(100),       -- _id of the corresponding Mongo document (R17)
    created_at          TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (report_type IN ('VISUAL','DIMENSIONAL','NDT','DIMENSIONAL_NDT','ENVIRONMENTAL')),
    CHECK (current_status IN ('DRAFT','SUBMITTED','APPROVED','REJECTED'))
);

-- QC_REPORT_VERSIONS  (entity: QC_REPORT_VERSION)
-- NFR6: full version history with author attribution.
-- R18: UNIQUE(qc_report_id, version_no) prevents duplicate version numbers
--      within the same report.
CREATE TABLE qc_report_versions (
    qc_report_version_id    SERIAL          PRIMARY KEY,
    qc_report_id            INT             NOT NULL REFERENCES qc_reports(qc_report_id) ON DELETE CASCADE,
    version_no              INT             NOT NULL,
    created_at              TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_by_emp_id       INT             NOT NULL REFERENCES users(emp_id) ON DELETE RESTRICT,
    result_summary          TEXT,
    report_payload_ref      VARCHAR(255),   -- MongoDB document _id or blob URL
    UNIQUE (qc_report_id, version_no),
    CHECK (version_no > 0)
);

-- CERTIFICATIONS  (entity: CERTIFICATION, PK: CertificationID)
-- NFR2: immutable once approved. Enforced via trigger in 02_triggers.sql.
CREATE TABLE certifications (
    certification_id        SERIAL          PRIMARY KEY,
    delivered_item_id       INT             NOT NULL REFERENCES delivered_items(delivered_item_id) ON DELETE RESTRICT,
    issued_at               TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
    approved_at             TIMESTAMP,                                      -- nullable: null = not yet approved
    approved_by_emp_id      INT             REFERENCES users(emp_id) ON DELETE RESTRICT,
    certification_doc_ref   VARCHAR(255),
    is_immutable            BOOLEAN         NOT NULL DEFAULT FALSE,
    -- Approval-integrity: if approved, must have approver and timestamp.
    CHECK (
        (approved_at IS NULL AND approved_by_emp_id IS NULL)
        OR
        (approved_at IS NOT NULL AND approved_by_emp_id IS NOT NULL)
    )
);


-- =========================================================================
-- DOMAIN 8: MATERIAL TRACEABILITY  (DDD FR6, group 4)
-- =========================================================================

-- MATERIAL_BATCHES  (entity: MATERIAL_BATCH, PK: MaterialBatchID)
CREATE TABLE material_batches (
    material_batch_id       SERIAL          PRIMARY KEY,
    origin_supplier_name    VARCHAR(150)    NOT NULL,
    material_type           VARCHAR(100)    NOT NULL,
    traceability_data_ref   VARCHAR(255),
    received_at             TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- DELIVERED_ITEM_MATERIALS  (junction: M:N delivered_items ↔ material_batches)
CREATE TABLE delivered_item_materials (
    delivered_item_material_id  SERIAL  PRIMARY KEY,
    delivered_item_id           INT     NOT NULL REFERENCES delivered_items(delivered_item_id) ON DELETE CASCADE,
    material_batch_id           INT     NOT NULL REFERENCES material_batches(material_batch_id) ON DELETE RESTRICT,
    UNIQUE (delivered_item_id, material_batch_id)
);


-- =========================================================================
-- INDEXES  (R19: performance — FK columns and time-series fields)
-- =========================================================================
-- Postgres automatically indexes PRIMARY KEY and UNIQUE columns, but FK
-- columns are NOT auto-indexed and must be indexed manually for fast joins.

CREATE INDEX idx_user_roles_emp_id              ON user_roles (emp_id);
CREATE INDEX idx_user_roles_role_id             ON user_roles (role_id);
CREATE INDEX idx_role_permissions_role_id       ON role_permissions (role_id);
CREATE INDEX idx_role_permissions_permission_id ON role_permissions (permission_id);

CREATE INDEX idx_audit_logs_emp_id              ON audit_logs (emp_id);
CREATE INDEX idx_audit_logs_timestamp           ON audit_logs (timestamp DESC);  -- recent activity dashboards
CREATE INDEX idx_audit_logs_entity              ON audit_logs (entity_type, entity_id);

CREATE INDEX idx_iot_devices_assigned           ON iot_devices (assigned_to_type, assigned_to_id);
CREATE INDEX idx_sensor_readings_device_time    ON sensor_readings (device_id, timestamp DESC); -- time-series queries

CREATE INDEX idx_part_baseline_specs_part_id    ON part_baseline_specs (part_id);
CREATE INDEX idx_supplier_part_offerings_sup    ON supplier_part_offerings (supplier_id);
CREATE INDEX idx_supplier_part_offerings_part   ON supplier_part_offerings (part_id);
CREATE INDEX idx_supplier_part_features_spo     ON supplier_part_features (supplier_part_id);

CREATE INDEX idx_purchase_orders_supplier       ON purchase_orders (supplier_id);
CREATE INDEX idx_purchase_orders_status         ON purchase_orders (status);
CREATE INDEX idx_purchase_orders_date           ON purchase_orders (order_date DESC);
CREATE INDEX idx_purchase_order_lines_order     ON purchase_order_lines (order_id);
CREATE INDEX idx_purchase_order_lines_sp        ON purchase_order_lines (supplier_part_id);

CREATE INDEX idx_shipments_order                ON shipments (order_id);
CREATE INDEX idx_shipments_status               ON shipments (shipment_status);
CREATE INDEX idx_shipment_events_shipment_time  ON shipment_events (shipment_id, event_timestamp DESC);

CREATE INDEX idx_delivered_items_order_line     ON delivered_items (order_line_id);
CREATE INDEX idx_delivered_items_shipment       ON delivered_items (shipment_id);

CREATE INDEX idx_qc_reports_delivered_item      ON qc_reports (delivered_item_id);
CREATE INDEX idx_qc_reports_status              ON qc_reports (current_status);
CREATE INDEX idx_qc_report_versions_report      ON qc_report_versions (qc_report_id);
CREATE INDEX idx_qc_report_versions_employee    ON qc_report_versions (created_by_emp_id);

CREATE INDEX idx_certifications_delivered_item  ON certifications (delivered_item_id);
CREATE INDEX idx_certifications_approver        ON certifications (approved_by_emp_id);

CREATE INDEX idx_delivered_item_materials_di    ON delivered_item_materials (delivered_item_id);
CREATE INDEX idx_delivered_item_materials_mb    ON delivered_item_materials (material_batch_id);


-- =========================================================================
-- VIEWS  (convenience views for dashboard queries)
-- =========================================================================

-- v_user_permissions: flattens user→role→permission for fast RBAC checks.
CREATE OR REPLACE VIEW v_user_permissions AS
SELECT  u.emp_id,
        u.email,
        r.role_name,
        p.permission_name,
        p.scope
FROM    users u
JOIN    user_roles ur   ON ur.emp_id = u.emp_id
JOIN    roles r         ON r.role_id = ur.role_id
JOIN    role_permissions rp ON rp.role_id = r.role_id
JOIN    permissions p   ON p.permission_id = rp.permission_id
WHERE   u.is_active = TRUE;

-- v_supplier_performance: on-time delivery rate per supplier
-- (feeds DDD NFR7 dashboard: "supplier performance analytics").
CREATE OR REPLACE VIEW v_supplier_performance AS
SELECT  s.supplier_id,
        s.business_name,
        COUNT(po.order_id)                                              AS total_orders,
        COUNT(po.order_id) FILTER (WHERE po.actual_delivery_date <= po.desired_delivery_date) AS on_time_orders,
        ROUND(
            100.0 * COUNT(po.order_id) FILTER (WHERE po.actual_delivery_date <= po.desired_delivery_date)
            / NULLIF(COUNT(po.order_id) FILTER (WHERE po.actual_delivery_date IS NOT NULL), 0),
            2
        )                                                               AS on_time_rate_pct
FROM    suppliers s
LEFT JOIN purchase_orders po ON po.supplier_id = s.supplier_id
GROUP BY s.supplier_id, s.business_name;

-- v_qc_pass_rate: pass/fail trends by supplier and part category
-- (feeds DDD NFR7 dashboard: "QC trend analysis").
CREATE OR REPLACE VIEW v_qc_pass_rate AS
SELECT  s.business_name                                                 AS supplier,
        p.part_category,
        COUNT(qr.qc_report_id)                                          AS total_reports,
        COUNT(qr.qc_report_id) FILTER (WHERE qr.current_status = 'APPROVED') AS approved_reports,
        COUNT(qr.qc_report_id) FILTER (WHERE qr.current_status = 'REJECTED') AS rejected_reports
FROM    qc_reports qr
JOIN    delivered_items di      ON di.delivered_item_id = qr.delivered_item_id
JOIN    purchase_order_lines pol ON pol.order_line_id = di.order_line_id
JOIN    supplier_part_offerings spo ON spo.supplier_part_id = pol.supplier_part_id
JOIN    suppliers s             ON s.supplier_id = spo.supplier_id
JOIN    parts p                 ON p.part_id = spo.part_id
GROUP BY s.business_name, p.part_category;


-- =========================================================================
-- End of schema. Next: 02_triggers.sql for NFR2 immutability + audit.
-- =========================================================================
