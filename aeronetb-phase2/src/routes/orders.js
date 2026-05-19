// =========================================================================
// AeroNetB API - src/routes/orders.js
// =========================================================================
// GET    /api/orders                 - list (ORDER_READ)
// GET    /api/orders/:id             - get one + lines + shipments (ORDER_READ)
// POST   /api/orders                 - create order + lines (ORDER_WRITE)
// PUT    /api/orders/:id             - update status (ORDER_WRITE)
// POST   /api/orders/:id/approve     - approve and move to CONFIRMED (ORDER_APPROVE)
// =========================================================================

const express = require('express');
const { pgPool, pgQuery } = require('../db');
const { requireAuth, requirePermission } = require('../middleware/auth');
const { httpError } = require('../middleware/error');

const router = express.Router();
router.use(requireAuth);


// -------------------------------------------------------------------------
// GET /api/orders
// -------------------------------------------------------------------------
router.get('/', requirePermission('ORDER_READ'), async (req, res, next) => {
    try {
        const { status, supplierId } = req.query;
        const conds = [];
        const params = [];

        if (status) {
            params.push(status.toUpperCase());
            conds.push(`po.status = $${params.length}`);
        }
        if (supplierId) {
            params.push(parseInt(supplierId, 10));
            conds.push(`po.supplier_id = $${params.length}`);
        }

        const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
        const r = await pgQuery(`
            SELECT po.order_id, po.supplier_id, s.business_name AS supplier_name,
                   po.order_date, po.desired_delivery_date, po.actual_delivery_date,
                   po.status, po.created_by_emp_id, po.created_at, po.updated_at,
                   COUNT(pol.order_line_id) AS line_count,
                   COALESCE(SUM(pol.quantity * pol.unit_price), 0) AS total_value
            FROM   purchase_orders po
            JOIN   suppliers s ON s.supplier_id = po.supplier_id
            LEFT JOIN purchase_order_lines pol ON pol.order_id = po.order_id
            ${where}
            GROUP BY po.order_id, s.business_name
            ORDER BY po.order_date DESC
        `, params);

        res.json({ orders: r.rows });
    } catch (err) { next(err); }
});


// -------------------------------------------------------------------------
// GET /api/orders/:id
// -------------------------------------------------------------------------
router.get('/:id', requirePermission('ORDER_READ'), async (req, res, next) => {
    try {
        const id = parseInt(req.params.id, 10);
        if (Number.isNaN(id)) throw httpError(400, 'invalid id');

        const order = await pgQuery(`
            SELECT po.*, s.business_name AS supplier_name
            FROM   purchase_orders po
            JOIN   suppliers s ON s.supplier_id = po.supplier_id
            WHERE  po.order_id = $1
        `, [id]);
        if (order.rowCount === 0) throw httpError(404, 'order not found');

        const lines = await pgQuery(`
            SELECT pol.*, spo.supplier_part_code, spo.customisation_summary,
                   p.part_name, p.part_category
            FROM   purchase_order_lines pol
            JOIN   supplier_part_offerings spo ON spo.supplier_part_id = pol.supplier_part_id
            JOIN   parts p                     ON p.part_id = spo.part_id
            WHERE  pol.order_id = $1
            ORDER BY pol.order_line_id
        `, [id]);

        const shipments = await pgQuery(`
            SELECT shipment_id, tracking_number, port_of_entry,
                   shipment_status, eta, created_at
            FROM   shipments
            WHERE  order_id = $1
            ORDER BY created_at
        `, [id]);

        res.json({
            order:     order.rows[0],
            lines:     lines.rows,
            shipments: shipments.rows
        });
    } catch (err) { next(err); }
});


// -------------------------------------------------------------------------
// POST /api/orders
// -------------------------------------------------------------------------
// Creates an order AND its lines atomically in a single transaction.
// Body:
//   {
//     supplierId, orderDate, desiredDeliveryDate,
//     lines: [{ supplierPartId, quantity, unitPrice }, ...]
//   }
router.post('/', requirePermission('ORDER_WRITE'), async (req, res, next) => {
    const client = await pgPool.connect();
    try {
        const { supplierId, orderDate, desiredDeliveryDate, lines } = req.body || {};
        if (!supplierId || !orderDate || !desiredDeliveryDate || !Array.isArray(lines) || lines.length === 0) {
            throw httpError(400, 'supplierId, orderDate, desiredDeliveryDate, and at least one line are required');
        }

        await client.query('BEGIN');

        const orderResult = await client.query(`
            INSERT INTO purchase_orders
                (supplier_id, order_date, desired_delivery_date, status, created_by_emp_id)
            VALUES ($1, $2, $3, 'PLACED', $4)
            RETURNING *
        `, [supplierId, orderDate, desiredDeliveryDate, req.user.empId]);

        const orderId = orderResult.rows[0].order_id;
        const createdLines = [];

        for (const line of lines) {
            if (!line.supplierPartId || !line.quantity) {
                throw httpError(400, 'each line needs supplierPartId and quantity');
            }
            const lr = await client.query(`
                INSERT INTO purchase_order_lines
                    (order_id, supplier_part_id, quantity, unit_price)
                VALUES ($1, $2, $3, $4)
                RETURNING *
            `, [orderId, line.supplierPartId, line.quantity, line.unitPrice || null]);
            createdLines.push(lr.rows[0]);
        }

        await client.query('COMMIT');

        res.locals.auditEntityId = orderId;
        res.locals.auditDetails  = { lineCount: createdLines.length };
        res.status(201).json({
            order: orderResult.rows[0],
            lines: createdLines
        });
    } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        next(err);
    } finally {
        client.release();
    }
});


// -------------------------------------------------------------------------
// PUT /api/orders/:id
// -------------------------------------------------------------------------
// Updates status / actual_delivery_date. Cannot edit the order's lines via
// this endpoint (aerospace traceability: once placed, line items shouldn't
// mutate — create a new order or a credit).
router.put('/:id', requirePermission('ORDER_WRITE'), async (req, res, next) => {
    try {
        const id = parseInt(req.params.id, 10);
        if (Number.isNaN(id)) throw httpError(400, 'invalid id');

        const { status, actualDeliveryDate } = req.body || {};
        const sets = [];
        const params = [];
        if (status !== undefined) {
            params.push(status.toUpperCase());
            sets.push(`status = $${params.length}`);
        }
        if (actualDeliveryDate !== undefined) {
            params.push(actualDeliveryDate);
            sets.push(`actual_delivery_date = $${params.length}`);
        }
        if (sets.length === 0) throw httpError(400, 'no updatable fields provided');

        params.push(id);
        const r = await pgQuery(`
            UPDATE purchase_orders SET ${sets.join(', ')}
            WHERE  order_id = $${params.length}
            RETURNING *
        `, params);

        if (r.rowCount === 0) throw httpError(404, 'order not found');
        res.locals.auditEntityId = id;
        res.json({ order: r.rows[0] });
    } catch (err) { next(err); }
});


// -------------------------------------------------------------------------
// POST /api/orders/:id/approve
// -------------------------------------------------------------------------
// Distinct from PUT: requires ORDER_APPROVE permission and moves the order
// from PLACED → CONFIRMED. This is the manager's button.
router.post('/:id/approve', requirePermission('ORDER_APPROVE'), async (req, res, next) => {
    try {
        const id = parseInt(req.params.id, 10);
        if (Number.isNaN(id)) throw httpError(400, 'invalid id');

        const r = await pgQuery(`
            UPDATE purchase_orders
            SET    status = 'CONFIRMED'
            WHERE  order_id = $1 AND status = 'PLACED'
            RETURNING *
        `, [id]);

        if (r.rowCount === 0) {
            // Either not found or not in the right state.
            const check = await pgQuery('SELECT status FROM purchase_orders WHERE order_id = $1', [id]);
            if (check.rowCount === 0) throw httpError(404, 'order not found');
            throw httpError(409, `cannot approve order in status ${check.rows[0].status}`);
        }

        res.locals.auditEntityId = id;
        res.locals.auditAction = 'APPROVE';
        res.json({ order: r.rows[0] });
    } catch (err) { next(err); }
});


module.exports = router;
