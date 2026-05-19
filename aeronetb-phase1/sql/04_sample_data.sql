-- =========================================================================
-- AeroNetB Aerospace SCMS - Sample / Dummy Data
-- File: 04_sample_data.sql
-- =========================================================================
-- Populates demo business data for end-to-end testing of the dashboard
-- and APIs. Runs AFTER 03_seed.sql (depends on roles/permissions).
--
-- All demo users share the password "Demo123!" — the bcrypt hashes below
-- were generated with bcryptjs (cost 10). Do NOT use these hashes in any
-- system that is not a closed demo. Change passwords before any wider
-- exposure.
-- =========================================================================


-- -------------------------------------------------------------------------
-- USERS  (one per role + an extra inspector to demonstrate multi-user QC)
-- -------------------------------------------------------------------------
-- Password for every user below: Demo123!
-- bcrypt hash below was generated for "Demo123!" with cost factor 10.

INSERT INTO users (full_name, job_title, department, email, phone, auth_id, password_hash) VALUES
    ('Alice Procurement',  'Senior Procurement Officer', 'Procurement',  'alice@aeronetb.demo',  '+44 7700 900001', 'auth-001', '$2b$10$kuSWpOY1W8HtD5ydfOE0G.8Wd3XoP5h8k0Rw3Ygw7C0e5/nPm2hxu'),
    ('Bob Inspector',      'Quality Inspector',          'Quality',      'bob@aeronetb.demo',    '+44 7700 900002', 'auth-002', '$2b$10$kuSWpOY1W8HtD5ydfOE0G.8Wd3XoP5h8k0Rw3Ygw7C0e5/nPm2hxu'),
    ('Carol Manager',      'Supply Chain Manager',       'Operations',   'carol@aeronetb.demo',  '+44 7700 900003', 'auth-003', '$2b$10$kuSWpOY1W8HtD5ydfOE0G.8Wd3XoP5h8k0Rw3Ygw7C0e5/nPm2hxu'),
    ('Dave Engineer',      'Equipment Engineer',         'Engineering',  'dave@aeronetb.demo',   '+44 7700 900004', 'auth-004', '$2b$10$kuSWpOY1W8HtD5ydfOE0G.8Wd3XoP5h8k0Rw3Ygw7C0e5/nPm2hxu'),
    ('Eve Auditor',        'Compliance Auditor',         'Regulatory',   'eve@aeronetb.demo',    '+44 7700 900005', 'auth-005', '$2b$10$kuSWpOY1W8HtD5ydfOE0G.8Wd3XoP5h8k0Rw3Ygw7C0e5/nPm2hxu'),
    ('Frank Inspector',    'Quality Inspector',          'Quality',      'frank@aeronetb.demo',  '+44 7700 900006', 'auth-006', '$2b$10$kuSWpOY1W8HtD5ydfOE0G.8Wd3XoP5h8k0Rw3Ygw7C0e5/nPm2hxu');

-- Assign each user to their role.
INSERT INTO user_roles (emp_id, role_id)
SELECT u.emp_id, r.role_id
FROM users u
JOIN roles r ON r.role_name = CASE u.email
    WHEN 'alice@aeronetb.demo' THEN 'PROCUREMENT_OFFICER'
    WHEN 'bob@aeronetb.demo'   THEN 'QUALITY_INSPECTOR'
    WHEN 'carol@aeronetb.demo' THEN 'SUPPLY_CHAIN_MANAGER'
    WHEN 'dave@aeronetb.demo'  THEN 'EQUIPMENT_ENGINEER'
    WHEN 'eve@aeronetb.demo'   THEN 'AUDITOR'
    WHEN 'frank@aeronetb.demo' THEN 'QUALITY_INSPECTOR'
END;


-- -------------------------------------------------------------------------
-- SUPPLIERS
-- -------------------------------------------------------------------------
INSERT INTO suppliers (business_name, address, contact_name, contact_email, contact_phone, accreditation_status) VALUES
    ('AeroParts Manchester Ltd',     '12 Industrial Way, Manchester, M1 1AA, UK',          'James Smith',   'sales@aeroparts.demo',    '+44 161 555 0001', 'CERTIFIED'),
    ('Titan Composites GmbH',        'Industriestraße 42, 80331 München, Germany',          'Klaus Müller',  'kontakt@titan.demo',      '+49 89 555 0002',  'CERTIFIED'),
    ('Pacific Aerospace Co.',        '500 Wing Drive, Seattle, WA 98109, USA',              'Sarah Johnson', 'orders@pacific.demo',     '+1 206 555 0003',  'CERTIFIED'),
    ('Nordic Precision AS',          'Storgata 100, 0184 Oslo, Norway',                     'Erik Hansen',   'sales@nordic.demo',       '+47 22 555 0004',  'PENDING'),
    ('Shanghai Aviation Components', '888 Aerospace Blvd, Pudong, Shanghai 200120, China',  'Li Wei',        'export@shanghai-av.demo', '+86 21 555 0005',  'CERTIFIED');


-- -------------------------------------------------------------------------
-- PARTS  (baseline definitions — the master record)
-- -------------------------------------------------------------------------
INSERT INTO parts (part_name, description, part_category) VALUES
    ('Fuselage Panel Type A',     'Outer skin panel, mid-fuselage, 1.2m × 0.8m, aluminium-lithium alloy.', 'Fuselage'),
    ('Wing Spar Section L-42',    'Primary load-bearing wing spar section, titanium alloy.',              'Wing Assembly'),
    ('Engine Mount Bracket M-7',  'Forged engine pylon mount bracket, high-strength steel.',              'Propulsion'),
    ('Avionics Bay Cover',        'Composite panel covering forward avionics bay.',                       'Avionics'),
    ('Landing Gear Strut Sleeve', 'Hydraulic strut sleeve, chromium-plated steel.',                       'Landing Gear'),
    ('Cabin Air Duct Section',    'Pressurised cabin air distribution duct, 2.5m length.',                'Environmental Control');


-- -------------------------------------------------------------------------
-- PART BASELINE SPECS  (one per part — 1:1 cardinality)
-- -------------------------------------------------------------------------
INSERT INTO part_baseline_specs (part_id, mechanical_properties, process_details, cad_model_ref, engineering_drawing_ref, prototype_media_ref, baseline_notes) VALUES
    (1, 'Tensile strength: 480 MPa. Density: 2.55 g/cm³. Yield: 425 MPa.',  'Hot-rolled, T6 heat-treated, surface-anodised.',           's3://aero-cad/fuselage-panel-a.step',      's3://aero-dwg/FP-A-rev3.pdf',  's3://aero-media/FP-A-prototype.mp4', 'Must conform to EASA CS-25 §25.305.'),
    (2, 'Yield strength: 880 MPa. Modulus: 114 GPa. Density: 4.43 g/cm³.',  'Investment cast, solution-treated, machined to spec.',     's3://aero-cad/wing-spar-l42.step',         's3://aero-dwg/WS-L42-rev2.pdf', NULL,                                  'Critical part — full traceability required.'),
    (3, 'Ultimate tensile: 1240 MPa. Hardness: HRC 38-42.',                 'Closed-die forged, normalised, shot-peened.',              's3://aero-cad/em-bracket-m7.step',         's3://aero-dwg/EM-M7-rev1.pdf', NULL,                                  'NDT inspection mandatory.'),
    (4, 'Tensile: 600 MPa fibre direction. Density: 1.55 g/cm³.',           'Autoclave-cured CFRP, vacuum-bagged.',                     's3://aero-cad/avi-cover.step',             's3://aero-dwg/AVI-rev1.pdf',   NULL,                                  'Carbon fibre composite.'),
    (5, 'Yield: 750 MPa. Surface hardness: HV 850.',                        'Hard chrome electroplated, ground to ISO h6.',             's3://aero-cad/lg-sleeve.step',             's3://aero-dwg/LG-rev2.pdf',    NULL,                                  'Operates at 200 bar hydraulic pressure.'),
    (6, 'Tensile: 270 MPa. Operating temp: -40 °C to +85 °C.',              'Roll-formed aluminium, internally insulated.',             's3://aero-cad/cabin-duct.step',            's3://aero-dwg/CD-rev1.pdf',    NULL,                                  'Pressurised to 0.8 bar differential.');


-- -------------------------------------------------------------------------
-- SUPPLIER PART OFFERINGS
-- -------------------------------------------------------------------------
-- Demonstrates the M:N: Fuselage Panel A is sourced from THREE suppliers,
-- each with different customisations (DDD FR1 example).
INSERT INTO supplier_part_offerings (supplier_id, part_id, supplier_part_code, customisation_summary, status) VALUES
    (1, 1, 'AP-FP-A-001',   'Serialised RFID tags + anti-corrosion coating.',                 'ACTIVE'),
    (2, 1, 'TC-FP-A-002',   'Integrated shock sensors + reinforced composite layering.',      'ACTIVE'),
    (3, 1, 'PA-FP-A-003',   'Digital twin simulation data + optimised heat treatment.',       'ACTIVE'),
    (2, 2, 'TC-WS-L42-001', 'Titanium grade 5, pre-machined attachment points.',              'ACTIVE'),
    (1, 3, 'AP-EM-M7-001',  'High-temp coating for engine-zone use.',                         'ACTIVE'),
    (4, 4, 'NP-AVI-001',    'Lightweight carbon fibre layup.',                                'ACTIVE'),
    (5, 5, 'SAC-LG-001',    'Extended chromium plating + hydraulic seal kit included.',       'ACTIVE'),
    (3, 6, 'PA-CD-001',     'FAA Boeing standard, fire-retardant insulation.',                'ACTIVE');


-- -------------------------------------------------------------------------
-- SUPPLIER PART FEATURES  (the actual customisation features per offering)
-- -------------------------------------------------------------------------
INSERT INTO supplier_part_features (supplier_part_id, feature_type, feature_description, feature_data_ref) VALUES
    (1, 'RFID',              'Passive UHF tag, serialised per panel.',                  's3://aero-features/AP-FP-A-001-rfid.json'),
    (1, 'COATING',           'Two-stage epoxy primer + polyurethane topcoat.',          's3://aero-features/AP-FP-A-001-coating.pdf'),
    (2, 'SHOCK_SENSOR',      'MEMS accelerometer embedded in panel skin.',              's3://aero-features/TC-FP-A-002-sensor.json'),
    (2, 'COMPOSITE_LAYERING','Reinforced 8-ply composite sandwich.',                    's3://aero-features/TC-FP-A-002-layup.pdf'),
    (3, 'DIGITAL_TWIN',      'Live digital twin synced via MQTT.',                      's3://aero-features/PA-FP-A-003-dt.json'),
    (3, 'HEAT_TREATMENT',    'Optimised T6 heat treatment recipe.',                     's3://aero-features/PA-FP-A-003-ht.pdf');


-- -------------------------------------------------------------------------
-- PURCHASE ORDERS  (various lifecycle states for dashboard demo)
-- -------------------------------------------------------------------------
INSERT INTO purchase_orders (supplier_id, order_date, desired_delivery_date, actual_delivery_date, status, created_by_emp_id) VALUES
    (1, '2026-03-01', '2026-04-15', '2026-04-14', 'COMPLETED',  1),  -- on time
    (2, '2026-03-10', '2026-04-20', '2026-04-25', 'COMPLETED',  1),  -- 5 days late
    (3, '2026-03-15', '2026-05-01', '2026-04-28', 'DELIVERED',  1),  -- on time
    (2, '2026-04-01', '2026-05-20',  NULL,        'DISPATCHED', 1),  -- in flight
    (5, '2026-04-15', '2026-06-01',  NULL,        'CONFIRMED',  1),  -- not yet shipped
    (4, '2026-05-01', '2026-06-15',  NULL,        'PLACED',     1);  -- brand new


-- -------------------------------------------------------------------------
-- PURCHASE ORDER LINES
-- -------------------------------------------------------------------------
INSERT INTO purchase_order_lines (order_id, supplier_part_id, quantity, unit_price) VALUES
    (1, 1, 20,  4500.00),    -- 20× fuselage panels from AeroParts
    (1, 5, 5,   2200.00),    -- 5× engine brackets (same supplier, same order)
    (2, 2, 10,  6800.00),    -- 10× fuselage panels from Titan
    (2, 4, 4,  18500.00),    -- 4× wing spar sections from Titan
    (3, 3,  8,  5100.00),    -- 8× fuselage panels from Pacific
    (3, 8, 12,  1200.00),    -- 12× cabin air ducts from Pacific
    (4, 4, 6,  18900.00),    -- 6× wing spars from Titan (in transit)
    (5, 7, 2,  31000.00),    -- 2× landing gear sleeves from Shanghai
    (6, 6, 30,   850.00);    -- 30× avionics bay covers from Nordic


-- -------------------------------------------------------------------------
-- SHIPMENTS
-- -------------------------------------------------------------------------
INSERT INTO shipments (order_id, tracking_number, port_of_entry, shipment_status, eta) VALUES
    (1, 'AP-MANCH-2026-0001',  'Heathrow Air Cargo (LHR)',   'DELIVERED',  '2026-04-14 10:00:00'),
    (2, 'TC-MUC-2026-0002',    'Frankfurt Air Cargo (FRA)',  'DELIVERED',  '2026-04-25 14:00:00'),
    (3, 'PA-SEA-2026-0003',    'Heathrow Air Cargo (LHR)',   'DELIVERED',  '2026-04-28 09:30:00'),
    (4, 'TC-MUC-2026-0004',    'Frankfurt Air Cargo (FRA)',  'IN_TRANSIT', '2026-05-20 16:00:00');


-- -------------------------------------------------------------------------
-- SHIPMENT EVENTS  (location checkpoints + container conditions)
-- -------------------------------------------------------------------------
INSERT INTO shipment_events (shipment_id, event_timestamp, event_type, gps_location, condition_data) VALUES
    -- Shipment 4: still moving — populated densely so a dashboard map has data
    (4, '2026-05-15 08:00:00', 'CHECKPOINT', '48.1351,11.5820',  '{"temp":22.5,"humidity":45,"shock":false}'),
    (4, '2026-05-16 12:30:00', 'CHECKPOINT', '50.1109,8.6821',   '{"temp":23.1,"humidity":48,"shock":false}'),
    (4, '2026-05-17 06:15:00', 'CUSTOMS',    '50.1109,8.6821',   '{"clearance":"PENDING"}'),
    (4, '2026-05-17 14:00:00', 'CHECKPOINT', '50.0379,8.5622',   '{"temp":22.8,"humidity":46,"shock":false}'),
    (4, '2026-05-18 09:00:00', 'CHECKPOINT', '51.4700,-0.4543',  '{"temp":21.0,"humidity":50,"shock":false}'),
    -- Shipment 1: delivered, condensed history
    (1, '2026-04-10 10:00:00', 'CHECKPOINT', '53.4808,-2.2426',  '{"status":"departed-mfg"}'),
    (1, '2026-04-12 18:00:00', 'CHECKPOINT', '51.4700,-0.4543',  '{"status":"arrived-LHR"}'),
    (1, '2026-04-14 10:00:00', 'DELIVERY',   '51.4700,-0.4543',  '{"signedBy":"AeroNetB receiving"}');


-- -------------------------------------------------------------------------
-- DELIVERED ITEMS  (traceability anchors)
-- -------------------------------------------------------------------------
INSERT INTO delivered_items (order_line_id, shipment_id, serial_number, batch_number, delivery_timestamp) VALUES
    (1, 1, 'SN-FP-A-2026-00001', 'BATCH-AP-2026-A1', '2026-04-14 10:00:00'),
    (1, 1, 'SN-FP-A-2026-00002', 'BATCH-AP-2026-A1', '2026-04-14 10:00:00'),
    (2, 1, 'SN-EM-M7-2026-0001', 'BATCH-AP-2026-EM', '2026-04-14 10:00:00'),
    (3, 2, 'SN-FP-A-2026-00010', 'BATCH-TC-2026-F1', '2026-04-25 14:00:00'),
    (4, 2, 'SN-WS-L42-2026-001', 'BATCH-TC-2026-W1', '2026-04-25 14:00:00'),
    (5, 3, 'SN-FP-A-2026-00020', 'BATCH-PA-2026-F1', '2026-04-28 09:30:00');


-- -------------------------------------------------------------------------
-- MATERIAL BATCHES  (raw material origin tracking — DDD FR6)
-- -------------------------------------------------------------------------
INSERT INTO material_batches (origin_supplier_name, material_type, traceability_data_ref) VALUES
    ('Alcoa Aluminium Plant 7',     'Aluminium-Lithium Alloy 2099-T8', 's3://aero-mat/alcoa-batch-2026-001.pdf'),
    ('VSMPO-AVISMA Titanium',       'Titanium Grade 5 (Ti-6Al-4V)',    's3://aero-mat/vsmpo-batch-2026-022.pdf'),
    ('Carpenter Technology Steel',  'AISI 4340 High-Strength Steel',   's3://aero-mat/carp-batch-2026-008.pdf'),
    ('Toray Carbon Fibres',         'Toray T800S Carbon Fibre',        's3://aero-mat/toray-batch-2026-015.pdf');


-- -------------------------------------------------------------------------
-- DELIVERED ITEM ↔ MATERIAL BATCH  (the M:N traceability)
-- -------------------------------------------------------------------------
-- Fuselage panel 1 was made from one aluminium batch.
-- Engine bracket was made from a steel batch.
-- Wing spar was made from two titanium batches blended.
INSERT INTO delivered_item_materials (delivered_item_id, material_batch_id) VALUES
    (1, 1),    -- panel ← aluminium
    (2, 1),    -- panel ← aluminium (same batch)
    (3, 3),    -- bracket ← steel
    (4, 1),    -- panel ← aluminium
    (5, 2),    -- spar ← titanium
    (6, 1);    -- panel ← aluminium


-- -------------------------------------------------------------------------
-- QC REPORTS + VERSIONS
-- -------------------------------------------------------------------------
-- The detailed payloads live in MongoDB. Here we record the relational
-- header + the cross-DB linkage (mongo_report_ref).
INSERT INTO qc_reports (delivered_item_id, report_type, current_status, mongo_report_ref) VALUES
    (1, 'DIMENSIONAL_NDT', 'APPROVED',  'mongo:dim_ndt:6740a1f0e3b1c2d4e5f60001'),
    (2, 'DIMENSIONAL_NDT', 'SUBMITTED', 'mongo:dim_ndt:6740a1f0e3b1c2d4e5f60002'),
    (3, 'ENVIRONMENTAL',   'APPROVED',  'mongo:env:6740a200e3b1c2d4e5f60010'),
    (5, 'DIMENSIONAL_NDT', 'APPROVED',  'mongo:dim_ndt:6740a200e3b1c2d4e5f60011');

INSERT INTO qc_report_versions (qc_report_id, version_no, created_by_emp_id, result_summary, report_payload_ref) VALUES
    (1, 1, 2, 'Initial inspection: all dimensions within tolerance. NDT pass.',     'mongo:dim_ndt:6740a1f0e3b1c2d4e5f60001:v1'),
    (1, 2, 2, 'Re-inspected after minor surface mark review. Pass.',                'mongo:dim_ndt:6740a1f0e3b1c2d4e5f60001:v2'),
    (2, 1, 6, 'Initial inspection awaiting senior sign-off.',                       'mongo:dim_ndt:6740a1f0e3b1c2d4e5f60002:v1'),
    (3, 1, 2, 'Environmental stress test passed: temp -40 to +85 °C.',              'mongo:env:6740a200e3b1c2d4e5f60010:v1'),
    (4, 1, 6, 'Wing spar dimensional + ultrasonic NDT: pass.',                      'mongo:dim_ndt:6740a200e3b1c2d4e5f60011:v1');


-- -------------------------------------------------------------------------
-- CERTIFICATIONS  (mix of pending and sealed)
-- -------------------------------------------------------------------------
-- One sealed (is_immutable = TRUE) certification demonstrates NFR2 in the
-- demo: try to UPDATE it and the trigger blocks the change.
INSERT INTO certifications (delivered_item_id, issued_at, approved_at, approved_by_emp_id, certification_doc_ref, is_immutable) VALUES
    (1, '2026-04-15 10:00:00', '2026-04-15 14:00:00', 3, 's3://aero-cert/CERT-2026-0001.pdf', TRUE),   -- sealed
    (3, '2026-04-16 09:00:00', '2026-04-16 11:30:00', 3, 's3://aero-cert/CERT-2026-0002.pdf', TRUE),   -- sealed
    (5, '2026-04-28 13:00:00',  NULL,                  NULL, NULL,                            FALSE);   -- draft


-- -------------------------------------------------------------------------
-- EQUIPMENT + IoT DEVICES + INITIAL SENSOR READINGS
-- -------------------------------------------------------------------------
INSERT INTO equipment (equipment_name, facility, equipment_type) VALUES
    ('CNC Mill #1',            'Manchester Plant', 'CNC Machining'),
    ('Autoclave Oven #2',      'Manchester Plant', 'Composite Curing'),
    ('Press Forge #3',         'Manchester Plant', 'Hot Forging'),
    ('Coordinate Measuring Machine #1', 'Quality Lab', 'Metrology');

INSERT INTO iot_devices (device_type, assigned_to_type, assigned_to_id) VALUES
    ('TEMP_VIBRATION',  'EQUIPMENT', '1'),
    ('TEMP_VIBRATION',  'EQUIPMENT', '2'),
    ('TEMP_VIBRATION',  'EQUIPMENT', '3'),
    ('PRESSURE_TEMP',   'EQUIPMENT', '4'),
    ('GPS_TEMP',        'SHIPMENT',  '4');   -- the in-transit shipment's container


-- A small batch of recent sensor readings. The dashboard will stream more.
-- Times use a recent window so charts look "live" on demo day.
INSERT INTO sensor_readings (device_id, timestamp, temperature, vibration, pressure, gps_position) VALUES
    (1, NOW() - INTERVAL '30 minutes', 42.5, 0.8120, NULL,    NULL),
    (1, NOW() - INTERVAL '25 minutes', 43.1, 0.8550, NULL,    NULL),
    (1, NOW() - INTERVAL '20 minutes', 43.8, 0.9210, NULL,    NULL),
    (1, NOW() - INTERVAL '15 minutes', 44.2, 1.0500, NULL,    NULL),  -- trending up
    (1, NOW() - INTERVAL '10 minutes', 45.0, 1.2200, NULL,    NULL),
    (1, NOW() - INTERVAL '5 minutes',  46.1, 1.4100, NULL,    NULL),  -- alert threshold near
    (2, NOW() - INTERVAL '30 minutes', 180.5, 0.2100, NULL,   NULL),
    (2, NOW() - INTERVAL '20 minutes', 182.0, 0.1980, NULL,   NULL),
    (2, NOW() - INTERVAL '10 minutes', 181.5, 0.2050, NULL,   NULL),
    (4, NOW() - INTERVAL '30 minutes', 21.0,  NULL,    1.0130, NULL),
    (4, NOW() - INTERVAL '15 minutes', 21.2,  NULL,    1.0125, NULL),
    (5, NOW() - INTERVAL '30 minutes', 22.5,  NULL,    NULL,    '50.1109,8.6821'),
    (5, NOW() - INTERVAL '15 minutes', 22.8,  NULL,    NULL,    '50.0379,8.5622'),
    (5, NOW() - INTERVAL '5 minutes',  21.0,  NULL,    NULL,    '51.4700,-0.4543');


-- -------------------------------------------------------------------------
-- AUDIT LOG  (seed with the demo login + a few sample actions)
-- -------------------------------------------------------------------------
INSERT INTO audit_logs (emp_id, action_type, entity_type, entity_id, outcome, details) VALUES
    (1, 'LOGIN',   'User',             '1', 'SUCCESS', '{"ip":"203.0.113.10"}'),
    (1, 'CREATE',  'PurchaseOrder',    '1', 'SUCCESS', NULL),
    (3, 'APPROVE', 'Certification',    '1', 'SUCCESS', '{"sealed":true}'),
    (2, 'CREATE',  'QCReport',         '1', 'SUCCESS', NULL),
    (2, 'UPDATE',  'QCReport',         '1', 'SUCCESS', '{"versionNo":2}'),
    (5, 'READ',    'AuditLog',         '*', 'SUCCESS', '{"reason":"Quarterly audit"}');


-- =========================================================================
-- Done. Verify with:
--   SELECT COUNT(*) FROM users;            -- expect 6
--   SELECT COUNT(*) FROM purchase_orders;  -- expect 6
--   SELECT * FROM v_supplier_performance;  -- expect 5 rows
--   SELECT * FROM v_qc_pass_rate;          -- expect a few rows
-- =========================================================================
