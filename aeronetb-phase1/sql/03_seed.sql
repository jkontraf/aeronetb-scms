-- =========================================================================
-- AeroNetB Aerospace SCMS - Reference Data Seed
-- File: 03_seed.sql
-- =========================================================================
-- Populates roles, permissions, and the role_permissions mapping that
-- implements the stakeholder access matrix from DDD section 2.3.
--
-- These are NOT business records — they are RBAC scaffolding required
-- before any user can log in. They must be loaded after the schema.
-- =========================================================================


-- -------------------------------------------------------------------------
-- ROLES  (5 roles per DDD section 2.3)
-- -------------------------------------------------------------------------
INSERT INTO roles (role_name, description) VALUES
    ('PROCUREMENT_OFFICER',     'Manages supplier master data and purchase orders.'),
    ('QUALITY_INSPECTOR',       'Creates QC reports and validates certifications.'),
    ('SUPPLY_CHAIN_MANAGER',    'Oversees shipments, analyses KPIs, approves orders.'),
    ('EQUIPMENT_ENGINEER',      'Monitors IoT sensor data and schedules maintenance.'),
    ('AUDITOR',                 'Read-only access plus the ability to flag non-compliance.');


-- -------------------------------------------------------------------------
-- PERMISSIONS  (granular permissions scoped to data domains, DDD FR8)
-- -------------------------------------------------------------------------
-- Naming convention: {SCOPE}_{ACTION}. Action ∈ {READ, WRITE, APPROVE, FLAG}.
INSERT INTO permissions (permission_name, scope, description) VALUES
    -- Suppliers
    ('SUPPLIER_READ',           'SUPPLIERS',        'View supplier master data'),
    ('SUPPLIER_WRITE',          'SUPPLIERS',        'Create / update suppliers'),
    -- Parts
    ('PART_READ',               'PARTS',            'View parts and baseline specs'),
    ('PART_WRITE',              'PARTS',            'Create / update parts and specs'),
    -- Orders
    ('ORDER_READ',              'ORDERS',           'View purchase orders'),
    ('ORDER_WRITE',             'ORDERS',           'Create / update purchase orders'),
    ('ORDER_APPROVE',           'ORDERS',           'Approve purchase orders'),
    -- Shipments
    ('SHIPMENT_READ',           'SHIPMENTS',        'View shipments and events'),
    ('SHIPMENT_WRITE',          'SHIPMENTS',        'Create / update shipments and events'),
    -- QC reports
    ('QC_READ',                 'QC',               'View QC reports'),
    ('QC_WRITE',                'QC',               'Create / update QC reports'),
    ('QC_APPROVE',              'QC',               'Approve / reject QC reports'),
    -- Certifications
    ('CERT_READ',               'CERTIFICATIONS',   'View certifications'),
    ('CERT_WRITE',              'CERTIFICATIONS',   'Create / update certifications (pre-seal)'),
    ('CERT_APPROVE',            'CERTIFICATIONS',   'Approve and seal certifications'),
    -- Material traceability
    ('MATERIAL_READ',           'MATERIALS',        'View material batches and traceability'),
    ('MATERIAL_WRITE',          'MATERIALS',        'Create / update material batches'),
    -- Equipment & IoT
    ('EQUIPMENT_READ',          'EQUIPMENT',        'View equipment register'),
    ('EQUIPMENT_WRITE',         'EQUIPMENT',        'Create / update equipment'),
    ('IOT_READ',                'IOT',              'View IoT devices and sensor readings'),
    ('IOT_WRITE',               'IOT',              'Register / manage IoT devices and ingest readings'),
    -- Users
    ('USER_READ',               'USERS',            'View user directory'),
    ('USER_WRITE',              'USERS',            'Create / update users'),
    -- Audit & compliance
    ('AUDIT_READ',              'AUDIT',            'View audit log entries'),
    ('COMPLIANCE_FLAG',         'COMPLIANCE',       'Flag instances of non-compliance');


-- -------------------------------------------------------------------------
-- ROLE_PERMISSIONS  (the access matrix from DDD section 2.3)
-- -------------------------------------------------------------------------
-- For maintainability, this is written using JOINs rather than hardcoded IDs.
-- Each block below corresponds to one row of the DDD stakeholder table.

-- ---- PROCUREMENT OFFICER ------------------------------------------------
-- DDD: "Read/Write: Suppliers, Orders. Read: Shipments."
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.role_id, p.permission_id
FROM roles r CROSS JOIN permissions p
WHERE r.role_name = 'PROCUREMENT_OFFICER'
  AND p.permission_name IN (
        'SUPPLIER_READ','SUPPLIER_WRITE',
        'PART_READ',
        'ORDER_READ','ORDER_WRITE',
        'SHIPMENT_READ'
      );

-- ---- QUALITY INSPECTOR --------------------------------------------------
-- DDD: "Read/Write: QC Reports, Certifications. Read: Parts, Delivered Items."
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.role_id, p.permission_id
FROM roles r CROSS JOIN permissions p
WHERE r.role_name = 'QUALITY_INSPECTOR'
  AND p.permission_name IN (
        'PART_READ',
        'QC_READ','QC_WRITE',
        'CERT_READ','CERT_WRITE',
        'SHIPMENT_READ',
        'MATERIAL_READ'
      );

-- ---- SUPPLY CHAIN MANAGER ----------------------------------------------
-- DDD: "Read: All domains. Write: Shipments. Approve: Orders."
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.role_id, p.permission_id
FROM roles r CROSS JOIN permissions p
WHERE r.role_name = 'SUPPLY_CHAIN_MANAGER'
  AND p.permission_name IN (
        'SUPPLIER_READ',
        'PART_READ',
        'ORDER_READ','ORDER_APPROVE',
        'SHIPMENT_READ','SHIPMENT_WRITE',
        'QC_READ','QC_APPROVE',
        'CERT_READ',
        'MATERIAL_READ',
        'EQUIPMENT_READ',
        'IOT_READ'
      );

-- ---- EQUIPMENT ENGINEER -------------------------------------------------
-- DDD: "Read/Write: Equipment, IoT Devices, Sensor Readings."
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.role_id, p.permission_id
FROM roles r CROSS JOIN permissions p
WHERE r.role_name = 'EQUIPMENT_ENGINEER'
  AND p.permission_name IN (
        'EQUIPMENT_READ','EQUIPMENT_WRITE',
        'IOT_READ','IOT_WRITE'
      );

-- ---- AUDITOR ------------------------------------------------------------
-- DDD: "Read-Only: All domains. Flag: Non-compliance cases."
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.role_id, p.permission_id
FROM roles r CROSS JOIN permissions p
WHERE r.role_name = 'AUDITOR'
  AND p.permission_name IN (
        'SUPPLIER_READ',
        'PART_READ',
        'ORDER_READ',
        'SHIPMENT_READ',
        'QC_READ',
        'CERT_READ',
        'MATERIAL_READ',
        'EQUIPMENT_READ',
        'IOT_READ',
        'USER_READ',
        'AUDIT_READ',
        'COMPLIANCE_FLAG'
      );


-- -------------------------------------------------------------------------
-- Sanity check: print the seeded permission counts per role.
-- -------------------------------------------------------------------------
-- Run manually after seed:
--   SELECT r.role_name, COUNT(*) AS perms
--   FROM roles r
--   JOIN role_permissions rp ON rp.role_id = r.role_id
--   GROUP BY r.role_name
--   ORDER BY r.role_name;
