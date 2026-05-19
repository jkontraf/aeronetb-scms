// =========================================================================
// AeroNetB API - src/routes/suppliers.js
// =========================================================================
// GET    /api/suppliers          - list (SUPPLIER_READ)
// GET    /api/suppliers/:id      - get one + performance metrics (SUPPLIER_READ)
// POST   /api/suppliers          - create (SUPPLIER_WRITE)
// PUT    /api/suppliers/:id      - update (SUPPLIER_WRITE)
// =========================================================================

const express = require('express');
const { pgQuery } = require('../db');
const { requireAuth, requirePermission } = require('../middleware/auth');
const { httpError } = require('../middleware/error');

const router = express.Router();

// Every route in this file requires auth.
router.use(requireAuth);


// -------------------------------------------------------------------------
// GET /api/suppliers
// -------------------------------------------------------------------------
// Optional query: ?status=CERTIFIED, ?search=titan
router.get('/', requirePermission('SUPPLIER_READ'), async (req, res, next) => {
    try {
        const { status, search } = req.query;
        const conds = [];
        const params = [];

        if (status) {
            params.push(status.toUpperCase());
            conds.push(`accreditation_status = $${params.length}`);
        }
        if (search) {
            params.push(`%${search}%`);
            conds.push(`business_name ILIKE $${params.length}`);
        }

        const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
        const r = await pgQuery(`
            SELECT supplier_id, business_name, address, contact_name,
                   contact_email, contact_phone, accreditation_status,
                   created_at, updated_at
            FROM   suppliers
            ${where}
            ORDER BY business_name
        `, params);

        res.json({ suppliers: r.rows });
    } catch (err) { next(err); }
});


// -------------------------------------------------------------------------
// GET /api/suppliers/:id
// -------------------------------------------------------------------------
// Returns the supplier + their performance metrics from v_supplier_performance.
router.get('/:id', requirePermission('SUPPLIER_READ'), async (req, res, next) => {
    try {
        const id = parseInt(req.params.id, 10);
        if (Number.isNaN(id)) throw httpError(400, 'invalid id');

        const r = await pgQuery(`
            SELECT s.*,
                   vp.total_orders,
                   vp.on_time_orders,
                   vp.on_time_rate_pct
            FROM   suppliers s
            LEFT JOIN v_supplier_performance vp ON vp.supplier_id = s.supplier_id
            WHERE  s.supplier_id = $1
        `, [id]);

        if (r.rowCount === 0) throw httpError(404, 'supplier not found');
        res.json({ supplier: r.rows[0] });
    } catch (err) { next(err); }
});


// -------------------------------------------------------------------------
// POST /api/suppliers
// -------------------------------------------------------------------------
router.post('/', requirePermission('SUPPLIER_WRITE'), async (req, res, next) => {
    try {
        const {
            businessName, address, contactName, contactEmail, contactPhone,
            accreditationStatus
        } = req.body || {};

        if (!businessName || !address || !accreditationStatus) {
            throw httpError(400, 'businessName, address, and accreditationStatus are required');
        }

        const r = await pgQuery(`
            INSERT INTO suppliers
                (business_name, address, contact_name, contact_email, contact_phone, accreditation_status)
            VALUES ($1, $2, $3, $4, $5, $6)
            RETURNING *
        `, [businessName, address, contactName, contactEmail, contactPhone, accreditationStatus.toUpperCase()]);

        res.locals.auditEntityId = r.rows[0].supplier_id;
        res.status(201).json({ supplier: r.rows[0] });
    } catch (err) { next(err); }
});


// -------------------------------------------------------------------------
// PUT /api/suppliers/:id
// -------------------------------------------------------------------------
// Partial update — only fields supplied in body are touched.
router.put('/:id', requirePermission('SUPPLIER_WRITE'), async (req, res, next) => {
    try {
        const id = parseInt(req.params.id, 10);
        if (Number.isNaN(id)) throw httpError(400, 'invalid id');

        const allowed = {
            businessName:        'business_name',
            address:             'address',
            contactName:         'contact_name',
            contactEmail:        'contact_email',
            contactPhone:        'contact_phone',
            accreditationStatus: 'accreditation_status'
        };

        const sets = [];
        const params = [];
        for (const [k, col] of Object.entries(allowed)) {
            if (req.body && req.body[k] !== undefined) {
                params.push(k === 'accreditationStatus' ? req.body[k].toUpperCase() : req.body[k]);
                sets.push(`${col} = $${params.length}`);
            }
        }
        if (sets.length === 0) throw httpError(400, 'no updatable fields provided');

        params.push(id);
        const r = await pgQuery(`
            UPDATE suppliers SET ${sets.join(', ')}
            WHERE  supplier_id = $${params.length}
            RETURNING *
        `, params);

        if (r.rowCount === 0) throw httpError(404, 'supplier not found');
        res.locals.auditEntityId = id;
        res.json({ supplier: r.rows[0] });
    } catch (err) { next(err); }
});


module.exports = router;
