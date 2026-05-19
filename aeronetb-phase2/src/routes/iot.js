// =========================================================================
// AeroNetB API - src/routes/iot.js
// =========================================================================
// The second hybrid endpoint. IoT device registry is in Postgres; the
// high-volume sensor stream is in MongoDB.
//
// GET    /api/iot/devices                  - device registry
// GET    /api/iot/devices/:id              - one device + its latest reading
// GET    /api/iot/readings                 - readings, filterable
//                                            ?deviceId=, ?sinceMinutes=, ?limit=
// POST   /api/iot/readings                 - ingest one reading (IOT_WRITE)
// =========================================================================

const express = require('express');
const { pgQuery, mongoCol } = require('../db');
const { requireAuth, requirePermission } = require('../middleware/auth');
const { httpError } = require('../middleware/error');

const router = express.Router();
router.use(requireAuth);


// -------------------------------------------------------------------------
// Devices
// -------------------------------------------------------------------------
router.get('/devices', requirePermission('IOT_READ'), async (req, res, next) => {
    try {
        const r = await pgQuery(`
            SELECT d.device_id, d.device_type, d.assigned_to_type,
                   d.assigned_to_id, d.is_active, d.registered_at,
                   CASE WHEN d.assigned_to_type = 'EQUIPMENT'
                        THEN e.equipment_name
                        ELSE NULL END AS equipment_name,
                   CASE WHEN d.assigned_to_type = 'EQUIPMENT'
                        THEN e.facility
                        ELSE NULL END AS equipment_facility
            FROM   iot_devices d
            LEFT JOIN equipment e
                   ON d.assigned_to_type = 'EQUIPMENT'
                  AND d.assigned_to_id = e.equipment_id::text
            ORDER BY d.device_id
        `);
        res.json({ devices: r.rows });
    } catch (err) { next(err); }
});


router.get('/devices/:id', requirePermission('IOT_READ'), async (req, res, next) => {
    try {
        const id = parseInt(req.params.id, 10);
        if (Number.isNaN(id)) throw httpError(400, 'invalid id');

        const dev = await pgQuery('SELECT * FROM iot_devices WHERE device_id = $1', [id]);
        if (dev.rowCount === 0) throw httpError(404, 'device not found');

        // Latest reading from Mongo.
        const latest = await mongoCol('iot_readings').findOne(
            { deviceId: id },
            { sort: { timestamp: -1 } }
        );

        res.json({
            device: dev.rows[0],
            latestReading: latest
        });
    } catch (err) { next(err); }
});


// -------------------------------------------------------------------------
// Readings (from Mongo)
// -------------------------------------------------------------------------
// Query params:
//   deviceId      - filter to one device
//   sinceMinutes  - look-back window (default 60)
//   limit         - max records (default 200, max 1000)
router.get('/readings', requirePermission('IOT_READ'), async (req, res, next) => {
    try {
        const deviceId = req.query.deviceId ? parseInt(req.query.deviceId, 10) : null;
        const sinceMinutes = parseInt(req.query.sinceMinutes || '60', 10);
        const limit = Math.min(parseInt(req.query.limit || '200', 10), 1000);

        const filter = {
            timestamp: { $gte: new Date(Date.now() - sinceMinutes * 60_000) }
        };
        if (deviceId !== null && !Number.isNaN(deviceId)) {
            filter.deviceId = deviceId;
        }

        const readings = await mongoCol('iot_readings')
            .find(filter)
            .sort({ timestamp: -1 })
            .limit(limit)
            .toArray();

        // Detect any alerts in the recent window — useful for dashboard badge.
        const recentAlerts = readings.flatMap(r =>
            (r.alerts || []).map(a => ({
                deviceId: r.deviceId,
                timestamp: r.timestamp,
                ...a
            }))
        );

        res.json({
            readings,
            alerts: recentAlerts,
            count: readings.length,
            window: { sinceMinutes, limit }
        });
    } catch (err) { next(err); }
});


// -------------------------------------------------------------------------
// POST /api/iot/readings (ingest)
// -------------------------------------------------------------------------
// Body:
//   { deviceId, timestamp?, readings: {...}, alerts?: [...] }
//
// We verify the device exists in Postgres (referential integrity at the
// application level, per the DDD cross-DB strategy), then insert into Mongo.
router.post('/readings', requirePermission('IOT_WRITE'), async (req, res, next) => {
    try {
        const { deviceId, timestamp, readings, alerts } = req.body || {};
        if (!deviceId || !readings) throw httpError(400, 'deviceId and readings are required');

        // Verify the device exists (and pull its metadata for the Mongo doc).
        const dev = await pgQuery(`
            SELECT device_id, device_type, assigned_to_type, assigned_to_id
            FROM   iot_devices
            WHERE  device_id = $1 AND is_active = TRUE
        `, [deviceId]);
        if (dev.rowCount === 0) throw httpError(404, 'device not found or inactive');

        const d = dev.rows[0];
        const doc = {
            deviceId:        d.device_id,
            deviceType:      d.device_type,
            assignedToType:  d.assigned_to_type,
            assignedToId:    d.assigned_to_id,
            equipmentId:     d.assigned_to_type === 'EQUIPMENT' ? parseInt(d.assigned_to_id, 10) : null,
            timestamp:       timestamp ? new Date(timestamp) : new Date(),
            readings,
            alerts:          alerts || []
        };

        const result = await mongoCol('iot_readings').insertOne(doc);

        res.locals.auditEntityId = deviceId;
        res.locals.auditAction   = 'INGEST';
        res.status(201).json({
            mongoId: result.insertedId.toString(),
            reading: doc
        });
    } catch (err) { next(err); }
});


module.exports = router;
