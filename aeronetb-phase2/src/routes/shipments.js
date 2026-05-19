// =========================================================================
// AeroNetB API - src/routes/shipments.js
// =========================================================================
// GET    /api/shipments              - list
// GET    /api/shipments/:id          - get one + events + delivered items
// POST   /api/shipments              - create
// POST   /api/shipments/:id/events   - log a checkpoint / customs / delivery event
// =========================================================================

const express = require('express');
const { pgQuery } = require('../db');
const { requireAuth, requirePermission } = require('../middleware/auth');
const { httpError } = require('../middleware/error');

const router = express.Router();
router.use(requireAuth);


router.get('/', requirePermission('SHIPMENT_READ'), async (req, res, next) => {
    try {
        const { status, orderId } = req.query;
        const conds = [];
        const params = [];
        if (status) {
            params.push(status.toUpperCase());
            conds.push(`s.shipment_status = $${params.length}`);
        }
        if (orderId) {
            params.push(parseInt(orderId, 10));
            conds.push(`s.order_id = $${params.length}`);
        }
        const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';

        const r = await pgQuery(`
            SELECT s.shipment_id, s.order_id, s.tracking_number, s.port_of_entry,
                   s.shipment_status, s.eta, s.created_at,
                   po.supplier_id, sup.business_name AS supplier_name
            FROM   shipments s
            JOIN   purchase_orders po ON po.order_id = s.order_id
            JOIN   suppliers sup      ON sup.supplier_id = po.supplier_id
            ${where}
            ORDER BY s.created_at DESC
        `, params);
        res.json({ shipments: r.rows });
    } catch (err) { next(err); }
});


router.get('/:id', requirePermission('SHIPMENT_READ'), async (req, res, next) => {
    try {
        const id = parseInt(req.params.id, 10);
        if (Number.isNaN(id)) throw httpError(400, 'invalid id');

        const sh = await pgQuery(`
            SELECT s.*, po.supplier_id, sup.business_name AS supplier_name
            FROM   shipments s
            JOIN   purchase_orders po ON po.order_id = s.order_id
            JOIN   suppliers sup      ON sup.supplier_id = po.supplier_id
            WHERE  s.shipment_id = $1
        `, [id]);
        if (sh.rowCount === 0) throw httpError(404, 'shipment not found');

        const events = await pgQuery(`
            SELECT * FROM shipment_events
            WHERE  shipment_id = $1
            ORDER BY event_timestamp DESC
        `, [id]);

        const items = await pgQuery(`
            SELECT di.delivered_item_id, di.serial_number, di.batch_number,
                   di.delivery_timestamp
            FROM   delivered_items di
            WHERE  di.shipment_id = $1
            ORDER BY di.delivered_item_id
        `, [id]);

        res.json({
            shipment: sh.rows[0],
            events:   events.rows,
            deliveredItems: items.rows
        });
    } catch (err) { next(err); }
});


router.post('/', requirePermission('SHIPMENT_WRITE'), async (req, res, next) => {
    try {
        const { orderId, trackingNumber, portOfEntry, eta } = req.body || {};
        if (!orderId || !trackingNumber) {
            throw httpError(400, 'orderId and trackingNumber are required');
        }
        const r = await pgQuery(`
            INSERT INTO shipments (order_id, tracking_number, port_of_entry, eta, shipment_status)
            VALUES ($1, $2, $3, $4, 'PREPARING')
            RETURNING *
        `, [orderId, trackingNumber, portOfEntry || null, eta || null]);

        res.locals.auditEntityId = r.rows[0].shipment_id;
        res.status(201).json({ shipment: r.rows[0] });
    } catch (err) { next(err); }
});


// Add an event (checkpoint, customs, delivery)
router.post('/:id/events', requirePermission('SHIPMENT_WRITE'), async (req, res, next) => {
    try {
        const id = parseInt(req.params.id, 10);
        if (Number.isNaN(id)) throw httpError(400, 'invalid id');

        const { eventType, eventTimestamp, gpsLocation, conditionData } = req.body || {};
        if (!eventType) throw httpError(400, 'eventType is required');

        const r = await pgQuery(`
            INSERT INTO shipment_events
                (shipment_id, event_timestamp, event_type, gps_location, condition_data)
            VALUES ($1, COALESCE($2, CURRENT_TIMESTAMP), $3, $4, $5)
            RETURNING *
        `, [
            id,
            eventTimestamp || null,
            eventType.toUpperCase(),
            gpsLocation || null,
            conditionData ? (typeof conditionData === 'string' ? conditionData : JSON.stringify(conditionData)) : null
        ]);

        // If the event is DELIVERY, also flip the shipment status.
        if (eventType.toUpperCase() === 'DELIVERY') {
            await pgQuery(
                "UPDATE shipments SET shipment_status = 'DELIVERED' WHERE shipment_id = $1",
                [id]
            );
        }

        res.locals.auditEntityId = id;
        res.locals.auditAction   = 'EVENT';
        res.status(201).json({ event: r.rows[0] });
    } catch (err) { next(err); }
});


module.exports = router;
