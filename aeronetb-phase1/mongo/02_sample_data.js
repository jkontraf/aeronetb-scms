// =========================================================================
// AeroNetB Aerospace SCMS - MongoDB Sample Data
// File: mongo/02_sample_data.js
// =========================================================================
// Inserts sample documents into the three collections. IDs are aligned
// with 04_sample_data.sql so the cross-DB linkage works:
//
//   - dim_ndt_reports.deliveredItemId  ↔ Postgres delivered_items.delivered_item_id
//   - dim_ndt_reports.partId           ↔ Postgres parts.part_id
//   - dim_ndt_reports.inspector.employeeId ↔ Postgres users.emp_id
//   - iot_readings.deviceId            ↔ Postgres iot_devices.device_id
//
// Run AFTER 01_setup.js:
//   mongosh "<connection-string>/aeronetb" --file 02_sample_data.js
// =========================================================================

db = db.getSiblingDB('aeronetb');
print('=== AeroNetB Sample Data Load ===');


// -------------------------------------------------------------------------
// dim_ndt_reports
// -------------------------------------------------------------------------
// IDs from 04_sample_data.sql:
//   - QC report 1 (approved): deliveredItem 1, part 1, inspector Bob (emp_id=2)
//   - QC report 2 (submitted): deliveredItem 2, part 1, inspector Frank (emp_id=6)
//   - QC report 4 (approved): deliveredItem 5, part 2, inspector Frank (emp_id=6)

db.dim_ndt_reports.insertMany([
    {
        _id: ObjectId('6740a1f0e3b1c2d4e5f60001'),
        reportId: 'QC-DIM-2026-0001',
        reportType: 'DIMENSIONAL_NDT',
        partId: 1,
        deliveredItemId: 1,
        supplierPartId: 1,
        inspector: {
            employeeId: 2,
            name: 'Bob Inspector',
            certificationId: 'QI-CERT-UK-1234'
        },
        createdAt: new Date('2026-04-14T11:00:00Z'),
        status: 'APPROVED',
        versionNo: 2,
        results: {
            visualInspection: {
                outcome: 'PASS',
                notes: 'Surface finish excellent. No visible defects after re-inspection.'
            },
            dimensionalTolerance: {
                result: 'PASS',
                deviationMm: 0.03
            },
            measurements: [
                { name: 'Length',    expected: 1200.00, actual: 1199.98, unit: 'mm', tolerance: 0.05, pass: true },
                { name: 'Width',     expected:  800.00, actual:  800.02, unit: 'mm', tolerance: 0.05, pass: true },
                { name: 'Thickness', expected:    2.50, actual:    2.51, unit: 'mm', tolerance: 0.02, pass: true }
            ],
            ndt: {
                method: 'ULTRASONIC',
                result: 'PASS',
                defectsFound: []
            }
        },
        certification: {
            certificationId: 'CERT-2026-0001',
            approvedByEmpId: 3,                                  // Carol (manager)
            approvedAt: new Date('2026-04-15T14:00:00Z'),
            digitalStampRef: 's3://aero-stamps/CERT-2026-0001.png'
        }
    },
    {
        _id: ObjectId('6740a1f0e3b1c2d4e5f60002'),
        reportId: 'QC-DIM-2026-0002',
        reportType: 'DIMENSIONAL_NDT',
        partId: 1,
        deliveredItemId: 2,
        supplierPartId: 1,
        inspector: {
            employeeId: 6,
            name: 'Frank Inspector',
            certificationId: 'QI-CERT-UK-5678'
        },
        createdAt: new Date('2026-04-14T13:30:00Z'),
        status: 'SUBMITTED',
        versionNo: 1,
        results: {
            visualInspection: { outcome: 'PASS', notes: 'No surface anomalies.' },
            dimensionalTolerance: { result: 'PASS', deviationMm: 0.04 },
            measurements: [
                { name: 'Length',    expected: 1200.00, actual: 1200.04, unit: 'mm', tolerance: 0.05, pass: true },
                { name: 'Width',     expected:  800.00, actual:  799.97, unit: 'mm', tolerance: 0.05, pass: true },
                { name: 'Thickness', expected:    2.50, actual:    2.49, unit: 'mm', tolerance: 0.02, pass: true }
            ],
            ndt: { method: 'ULTRASONIC', result: 'PASS', defectsFound: [] }
        },
        certification: null
    },
    {
        _id: ObjectId('6740a200e3b1c2d4e5f60011'),
        reportId: 'QC-DIM-2026-0004',
        reportType: 'DIMENSIONAL_NDT',
        partId: 2,
        deliveredItemId: 5,
        supplierPartId: 4,
        inspector: {
            employeeId: 6,
            name: 'Frank Inspector',
            certificationId: 'QI-CERT-UK-5678'
        },
        createdAt: new Date('2026-04-26T10:00:00Z'),
        status: 'APPROVED',
        versionNo: 1,
        results: {
            visualInspection: { outcome: 'PASS', notes: 'Forged surface, machine-finished. Pass.' },
            dimensionalTolerance: { result: 'PASS', deviationMm: 0.08 },
            measurements: [
                { name: 'OverallLength', expected: 4200.00, actual: 4199.95, unit: 'mm', tolerance: 0.10, pass: true },
                { name: 'BoreDiameter',  expected:   85.00, actual:   85.02, unit: 'mm', tolerance: 0.03, pass: true }
            ],
            ndt: {
                method: 'ULTRASONIC',
                result: 'PASS',
                defectsFound: [
                    { location: '320mm from datum A', size: '0.4mm', severity: 'ACCEPTABLE' }
                ]
            }
        },
        certification: null    // not yet sealed (cert 3 in Postgres is in draft)
    }
]);
print('  inserted ' + db.dim_ndt_reports.countDocuments() + ' dim/NDT reports');


// -------------------------------------------------------------------------
// environmental_reports
// -------------------------------------------------------------------------
// Different shape, same collection-pattern. Demonstrates DDD justification
// for the document model.

db.environmental_reports.insertMany([
    {
        _id: ObjectId('6740a200e3b1c2d4e5f60010'),
        reportId: 'QC-ENV-2026-0003',
        reportType: 'ENVIRONMENTAL',
        partId: 3,
        deliveredItemId: 3,
        supplierPartId: 5,
        inspector: {
            employeeId: 2,
            name: 'Bob Inspector',
            certificationId: 'QI-CERT-UK-1234'
        },
        createdAt: new Date('2026-04-16T09:00:00Z'),
        status: 'APPROVED',
        versionNo: 1,
        environmentalTest: {
            outcome: 'PASS',
            temperatureRangeC: { min: -40.0, max: 85.0 },
            humidityExposurePct: { min: 5.0, max: 95.0 },
            durationHours: 240.0,
            notes: 'Cycled per RTCA DO-160G Section 4. All electrical bonds intact. No discolouration or deformation.'
        }
    }
]);
print('  inserted ' + db.environmental_reports.countDocuments() + ' environmental reports');


// -------------------------------------------------------------------------
// iot_readings (time-series)
// -------------------------------------------------------------------------
// We generate a recent rolling window so dashboards have live-looking data
// on demo day. Devices 1-5 correspond to the iot_devices rows in Postgres.

const now = new Date();
const minutesAgo = (m) => new Date(now.getTime() - m * 60 * 1000);

const iotDocs = [];

// Device 1: CNC mill — temperature trending up, vibration creeping up
for (let i = 60; i >= 0; i -= 2) {
    const tempBase = 42 + ((60 - i) / 60) * 6;                // 42 → 48 °C
    const vibBase  = 0.8 + ((60 - i) / 60) * 0.7;             // 0.8 → 1.5 mm
    iotDocs.push({
        deviceId: 1,
        deviceType: 'TEMP_VIBRATION',
        equipmentId: 1,
        assignedToType: 'EQUIPMENT',
        assignedToId: '1',
        timestamp: minutesAgo(i),
        readings: {
            temperatureC: Math.round((tempBase + (Math.random() * 0.4 - 0.2)) * 10) / 10,
            vibrationMm:  Math.round((vibBase  + (Math.random() * 0.05 - 0.025)) * 1000) / 1000
        },
        alerts: vibBase > 1.3 ? [{
            type: 'VIBRATION_HIGH',
            severity: 'WARNING',
            message: 'Vibration approaching 1.5mm/s threshold — schedule inspection.'
        }] : []
    });
}

// Device 2: Autoclave oven — steady high temperature (cure cycle)
for (let i = 60; i >= 0; i -= 5) {
    iotDocs.push({
        deviceId: 2,
        deviceType: 'TEMP_VIBRATION',
        equipmentId: 2,
        assignedToType: 'EQUIPMENT',
        assignedToId: '2',
        timestamp: minutesAgo(i),
        readings: {
            temperatureC: 180 + Math.round((Math.random() * 4 - 2) * 10) / 10,
            vibrationMm:  0.2
        },
        alerts: []
    });
}

// Device 4: CMM (Coordinate Measuring Machine) — ambient + pressure
for (let i = 60; i >= 0; i -= 5) {
    iotDocs.push({
        deviceId: 4,
        deviceType: 'PRESSURE_TEMP',
        equipmentId: 4,
        assignedToType: 'EQUIPMENT',
        assignedToId: '4',
        timestamp: minutesAgo(i),
        readings: {
            temperatureC: 21 + Math.round((Math.random() * 0.6 - 0.3) * 10) / 10,
            pressureBar:  1.013
        },
        alerts: []
    });
}

// Device 5: GPS container tracker on Shipment #4 (in transit)
// Simulates a journey across Germany into the UK over the last 60 minutes.
const route = [
    { lat: 48.1351, lon: 11.5820 },   // Munich
    { lat: 49.4521, lon: 11.0767 },   // Nuremberg
    { lat: 50.1109, lon:  8.6821 },   // Frankfurt
    { lat: 50.9375, lon:  6.9603 },   // Cologne
    { lat: 51.4700, lon: -0.4543 }    // Heathrow
];
for (let i = 0; i < route.length; i++) {
    const ago = (route.length - 1 - i) * 15;
    iotDocs.push({
        deviceId: 5,
        deviceType: 'GPS_TEMP',
        equipmentId: null,
        assignedToType: 'SHIPMENT',
        assignedToId: '4',
        timestamp: minutesAgo(ago),
        readings: {
            temperatureC: 21 + Math.random() * 2,
            humidityPct:  45 + Math.random() * 10,
            gps: { lat: route[i].lat, lon: route[i].lon }
        },
        alerts: []
    });
}

db.iot_readings.insertMany(iotDocs);
print('  inserted ' + db.iot_readings.countDocuments() + ' IoT readings');


// -------------------------------------------------------------------------
print('\n=== Sample data load complete ===');
print('Quick checks:');
print('  QC pass rate (dim/NDT): ' +
    db.dim_ndt_reports.countDocuments({ 'results.dimensionalTolerance.result': 'PASS' }) +
    ' / ' + db.dim_ndt_reports.countDocuments());
print('  Latest IoT readings:    ' +
    db.iot_readings.countDocuments() + ' total, newest at ' +
    db.iot_readings.find().sort({ timestamp: -1 }).limit(1).toArray()[0].timestamp);
