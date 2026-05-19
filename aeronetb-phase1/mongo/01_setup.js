// =========================================================================
// AeroNetB Aerospace SCMS - MongoDB Collection Setup
// File: mongo/01_setup.js
// =========================================================================
// Creates the three collections defined in DDD section 4.3:
//   1. dim_ndt_reports        (Dimensional + NDT inspection reports)
//   2. environmental_reports  (Environmental stress test reports)
//   3. iot_readings           (Manufacturing equipment IoT time-series)
//
// Each collection has:
//   - $jsonSchema validator (data integrity at the database level)
//   - Indexes on the cross-DB linkage fields (partId, deliveredItemId,
//     inspector.employeeId, timestamp) for fast joins with Postgres
//
// Run with:
//   mongosh "<connection-string>/aeronetb" --file 01_setup.js
//
// Refinements vs. DDD section 4.3:
//   M1: Collection names snake_case to match Mongo convention.
//   M2: Added $jsonSchema validators (DDD only described structures).
//   M3: Added time-series-friendly indexes for the IoT collection.
//   M4: Added bsonType assertions for the cross-DB linkage fields so a
//       broken FK to Postgres can't be inserted silently.
// =========================================================================

// Use the aeronetb database (creates it on first write).
// In mongosh, `db` refers to the current database.
db = db.getSiblingDB('aeronetb');

print('=== AeroNetB MongoDB Setup ===');
print('Database: ' + db.getName());

// -------------------------------------------------------------------------
// Collection 1: dim_ndt_reports
// -------------------------------------------------------------------------
// Stores Dimensional and Non-Destructive Testing reports. The structure
// matches the DDD-described Dim_NDT_report.json shape.
print('\n[1/3] dim_ndt_reports');

db.dim_ndt_reports.drop();   // dev only — re-runnable

db.createCollection('dim_ndt_reports', {
    validator: {
        $jsonSchema: {
            bsonType: 'object',
            required: ['reportId', 'reportType', 'partId', 'deliveredItemId', 'inspector', 'createdAt', 'results'],
            properties: {
                reportId: {
                    bsonType: 'string',
                    description: 'Stable business identifier, e.g. QC-DIM-2026-0001'
                },
                reportType: {
                    enum: ['DIMENSIONAL', 'NDT', 'DIMENSIONAL_NDT'],
                    description: 'One of the QC types this collection supports'
                },
                // Cross-DB linkage. These are FKs to the relational world.
                partId: {
                    bsonType: 'int',
                    description: 'Matches parts.part_id in Postgres'
                },
                deliveredItemId: {
                    bsonType: 'int',
                    description: 'Matches delivered_items.delivered_item_id in Postgres (traceability anchor)'
                },
                supplierPartId: {
                    bsonType: ['int', 'null'],
                    description: 'Matches supplier_part_offerings.supplier_part_id'
                },
                inspector: {
                    bsonType: 'object',
                    required: ['employeeId', 'name'],
                    properties: {
                        employeeId: { bsonType: 'int',    description: 'Matches users.emp_id' },
                        name:       { bsonType: 'string' },
                        certificationId: { bsonType: ['string', 'null'] }
                    }
                },
                createdAt: { bsonType: 'date' },
                status:    { enum: ['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED'] },
                versionNo: { bsonType: 'int', minimum: 1 },

                // The nested results object — this is what makes the document
                // model worth the trouble. Schema-flexible by design.
                results: {
                    bsonType: 'object',
                    properties: {
                        visualInspection: {
                            bsonType: 'object',
                            properties: {
                                outcome: { enum: ['PASS', 'FAIL'] },
                                notes:   { bsonType: 'string' }
                            }
                        },
                        dimensionalTolerance: {
                            bsonType: 'object',
                            properties: {
                                result:     { enum: ['PASS', 'FAIL'] },
                                deviationMm:{ bsonType: 'double' }
                            }
                        },
                        measurements: {
                            bsonType: 'array',
                            items: {
                                bsonType: 'object',
                                required: ['name', 'expected', 'actual', 'unit'],
                                properties: {
                                    name:     { bsonType: 'string' },
                                    expected: { bsonType: 'double' },
                                    actual:   { bsonType: 'double' },
                                    unit:     { bsonType: 'string' },
                                    tolerance:{ bsonType: 'double' },
                                    pass:     { bsonType: 'bool' }
                                }
                            }
                        },
                        ndt: {
                            bsonType: 'object',
                            properties: {
                                method: { bsonType: 'string', description: 'e.g. ULTRASONIC, X_RAY, DYE_PENETRANT' },
                                result: { enum: ['PASS', 'FAIL'] },
                                defectsFound: { bsonType: 'array' }
                            }
                        }
                    }
                },
                // Approved-only sub-document (NFR2 awareness — copied here
                // for offline records; the canonical immutable record lives
                // in Postgres certifications table).
                certification: {
                    bsonType: ['object', 'null'],
                    properties: {
                        certificationId:  { bsonType: 'string' },
                        approvedByEmpId:  { bsonType: 'int' },
                        approvedAt:       { bsonType: 'date' },
                        digitalStampRef:  { bsonType: 'string' }
                    }
                }
            }
        }
    },
    validationLevel: 'strict',
    validationAction: 'error'   // refuse non-conforming docs outright
});

// Indexes for cross-DB joins and dashboard queries.
db.dim_ndt_reports.createIndex({ deliveredItemId: 1 });
db.dim_ndt_reports.createIndex({ partId: 1 });
db.dim_ndt_reports.createIndex({ 'inspector.employeeId': 1 });
db.dim_ndt_reports.createIndex({ status: 1, createdAt: -1 });
db.dim_ndt_reports.createIndex({ reportId: 1 }, { unique: true });
print('  created with validator + 5 indexes');


// -------------------------------------------------------------------------
// Collection 2: environmental_reports
// -------------------------------------------------------------------------
// DDD: "Rather it has a whole distinct environmentalTest object with
//       fields for humidity and temperature."  — note the different shape
// from dim_ndt_reports, which is exactly why we chose a document store.
print('\n[2/3] environmental_reports');

db.environmental_reports.drop();

db.createCollection('environmental_reports', {
    validator: {
        $jsonSchema: {
            bsonType: 'object',
            required: ['reportId', 'reportType', 'partId', 'deliveredItemId', 'inspector', 'createdAt', 'environmentalTest'],
            properties: {
                reportId:        { bsonType: 'string' },
                reportType:      { enum: ['ENVIRONMENTAL'] },
                partId:          { bsonType: 'int' },
                deliveredItemId: { bsonType: 'int' },
                inspector: {
                    bsonType: 'object',
                    required: ['employeeId', 'name'],
                    properties: {
                        employeeId: { bsonType: 'int' },
                        name:       { bsonType: 'string' },
                        certificationId: { bsonType: ['string', 'null'] }
                    }
                },
                createdAt: { bsonType: 'date' },
                status:    { enum: ['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED'] },
                versionNo: { bsonType: 'int', minimum: 1 },

                environmentalTest: {
                    bsonType: 'object',
                    required: ['outcome', 'temperatureRangeC', 'humidityExposurePct'],
                    properties: {
                        outcome: { enum: ['PASS', 'FAIL'] },
                        temperatureRangeC: {
                            bsonType: 'object',
                            required: ['min', 'max'],
                            properties: {
                                min: { bsonType: 'double' },
                                max: { bsonType: 'double' }
                            }
                        },
                        humidityExposurePct: {
                            bsonType: 'object',
                            required: ['min', 'max'],
                            properties: {
                                min: { bsonType: 'double' },
                                max: { bsonType: 'double' }
                            }
                        },
                        durationHours: { bsonType: 'double' },
                        notes:         { bsonType: 'string' }
                    }
                }
            }
        }
    },
    validationLevel: 'strict',
    validationAction: 'error'
});

db.environmental_reports.createIndex({ deliveredItemId: 1 });
db.environmental_reports.createIndex({ partId: 1 });
db.environmental_reports.createIndex({ 'inspector.employeeId': 1 });
db.environmental_reports.createIndex({ status: 1, createdAt: -1 });
db.environmental_reports.createIndex({ reportId: 1 }, { unique: true });
print('  created with validator + 5 indexes');


// -------------------------------------------------------------------------
// Collection 3: iot_readings
// -------------------------------------------------------------------------
// High-volume time-series collection. DDD says these are "received in
// continuous time series streams" — Mongo handles nested JSON natively.
// NOTE: For real production use, MongoDB's time-series collection type
// (introduced in 5.0) would be ideal. We use a standard collection for
// portability with Cosmos DB and older Mongo deployments.
print('\n[3/3] iot_readings');

db.iot_readings.drop();

db.createCollection('iot_readings', {
    validator: {
        $jsonSchema: {
            bsonType: 'object',
            required: ['deviceId', 'timestamp', 'readings'],
            properties: {
                deviceId:  { bsonType: 'int', description: 'Matches iot_devices.device_id in Postgres' },
                deviceType:{ bsonType: 'string' },
                equipmentId: { bsonType: ['int', 'null'] },
                assignedToType: { enum: ['EQUIPMENT', 'SHIPMENT', 'CONTAINER'] },
                assignedToId:   { bsonType: 'string' },
                timestamp: { bsonType: 'date' },

                // Free-form readings sub-doc — different sensor types record
                // different fields. This is a key justification for Mongo
                // (DDD section 4.1: "IoT logs contain embedded ... in nested
                // structures").
                readings: {
                    bsonType: 'object',
                    properties: {
                        temperatureC: { bsonType: 'double' },
                        vibrationMm:  { bsonType: 'double' },
                        pressureBar:  { bsonType: 'double' },
                        humidityPct:  { bsonType: 'double' },
                        gps: {
                            bsonType: 'object',
                            properties: {
                                lat: { bsonType: 'double' },
                                lon: { bsonType: 'double' }
                            }
                        }
                    }
                },
                alerts: {
                    bsonType: 'array',
                    items: {
                        bsonType: 'object',
                        properties: {
                            type:     { bsonType: 'string' },
                            severity: { enum: ['INFO', 'WARNING', 'CRITICAL'] },
                            message:  { bsonType: 'string' }
                        }
                    }
                }
            }
        }
    },
    validationLevel: 'strict',
    validationAction: 'error'
});

// Critical: compound index for time-series queries
//   "give me last 5 minutes of readings for device X"
db.iot_readings.createIndex({ deviceId: 1, timestamp: -1 });
db.iot_readings.createIndex({ assignedToType: 1, assignedToId: 1, timestamp: -1 });
db.iot_readings.createIndex({ timestamp: -1 });   // global recent activity
print('  created with validator + 3 indexes');


// -------------------------------------------------------------------------
print('\n=== Setup complete ===');
print('Collections in this DB:');
db.getCollectionNames().forEach(n => print('  - ' + n));
