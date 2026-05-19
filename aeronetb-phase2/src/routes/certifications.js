// =========================================================================
// AeroNetB API - src/routes/certifications.js
// =========================================================================
// GET    /api/certifications              - list
// GET    /api/certifications/:id          - get one
// POST   /api/certifications              - issue (CERT_WRITE)
// POST   /api/certifications/:id/approve  - approve + seal in one step
//                                            (CERT_APPROVE). After this,
//                                            the row is immutable at the DB
//                                            level (triggers in 02_triggers.sql)
// =========================================================================

const express = require('express');
const { pgPool, pgQuery } = require('../db');
const { requireAuth, requirePermission } = require('../middleware/auth');
const { httpError } = require('../middleware/error');

const router = express.Router();
router.use(requireAuth);


router.get('/', requirePermission('CERT_READ'), async (req, res, next) => {
    try {
        const { sealedOnly } = req.query;
        const where = sealedOnly === 'true' ? 'WHERE c.is_immutable = TRUE' : '';
        const r = await pgQuery(`
            SELECT  c.certification_id, c.delivered_item_id,
                    c.issued_at, c.approved_at, c.approved_by_emp_id,
                    u.full_name AS approved_by_name,
                    c.certification_doc_ref, c.is_immutable,
                    di.serial_number
            FROM    certifications c
            LEFT JOIN users u           ON u.emp_id = c.approved_by_emp_id
            JOIN    delivered_items di  ON di.delivered_item_id = c.delivered_item_id
            ${where}
            ORDER BY c.issued_at DESC
        `);
        res.json({ certifications: r.rows });
    } catch (err) { next(err); }
});


router.get('/:id', requirePermission('CERT_READ'), async (req, res, next) => {
    try {
        const id = parseInt(req.params.id, 10);
        if (Number.isNaN(id)) throw httpError(400, 'invalid id');
        const r = await pgQuery(`
            SELECT  c.*, u.full_name AS approved_by_name,
                    di.serial_number
            FROM    certifications c
            LEFT JOIN users u           ON u.emp_id = c.approved_by_emp_id
            JOIN    delivered_items di  ON di.delivered_item_id = c.delivered_item_id
            WHERE   c.certification_id = $1
        `, [id]);
        if (r.rowCount === 0) throw httpError(404, 'certification not found');
        res.json({ certification: r.rows[0] });
    } catch (err) { next(err); }
});


// Issue a new (draft, unsealed) certification.
router.post('/', requirePermission('CERT_WRITE'), async (req, res, next) => {
    try {
        const { deliveredItemId, certificationDocRef } = req.body || {};
        if (!deliveredItemId) throw httpError(400, 'deliveredItemId is required');

        const r = await pgQuery(`
            INSERT INTO certifications
                (delivered_item_id, certification_doc_ref)
            VALUES ($1, $2)
            RETURNING *
        `, [deliveredItemId, certificationDocRef || null]);

        res.locals.auditEntityId = r.rows[0].certification_id;
        res.status(201).json({ certification: r.rows[0] });
    } catch (err) { next(err); }
});


// -------------------------------------------------------------------------
// POST /api/certifications/:id/approve
// -------------------------------------------------------------------------
// Approves AND seals (is_immutable = TRUE) in a single atomic operation.
// We use a transaction so the gate trigger sees the approval and the seal
// in the same UPDATE — otherwise sealing would fail because approved_at
// is set in the same statement.
//
// After this returns 200, the row is immutable at the DB level. Any
// subsequent UPDATE/DELETE will be rejected by fn_enforce_certification_immutability.
router.post('/:id/approve', requirePermission('CERT_APPROVE'), async (req, res, next) => {
    const client = await pgPool.connect();
    try {
        const id = parseInt(req.params.id, 10);
        if (Number.isNaN(id)) throw httpError(400, 'invalid id');

        await client.query('BEGIN');

        // Check current state.
        const cur = await client.query(
            'SELECT certification_id, is_immutable FROM certifications WHERE certification_id = $1 FOR UPDATE',
            [id]
        );
        if (cur.rowCount === 0) throw httpError(404, 'certification not found');
        if (cur.rows[0].is_immutable) throw httpError(409, 'certification is already sealed');

        // Approve + seal in one UPDATE so the gate trigger's NEW row sees
        // both fields set.
        const r = await client.query(`
            UPDATE certifications
            SET    approved_at        = CURRENT_TIMESTAMP,
                   approved_by_emp_id = $1,
                   is_immutable       = TRUE
            WHERE  certification_id = $2
            RETURNING *
        `, [req.user.empId, id]);

        await client.query('COMMIT');

        res.locals.auditEntityId = id;
        res.locals.auditAction   = 'APPROVE';
        res.locals.auditDetails  = { sealed: true };
        res.json({ certification: r.rows[0] });
    } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        next(err);
    } finally {
        client.release();
    }
});


module.exports = router;
