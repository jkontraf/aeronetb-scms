// =========================================================================
// AeroNetB API - src/routes/audit.js
// =========================================================================
// AUDIT_READ permission only. The audit log is append-only by design;
// there is no DELETE endpoint and the only writers are middleware + login.
//
// GET    /api/audit-logs       - filterable list
// POST   /api/audit-logs/flag  - flag non-compliance (COMPLIANCE_FLAG)
// =========================================================================

const express = require('express');
const { pgQuery } = require('../db');
const { requireAuth, requirePermission } = require('../middleware/auth');
const { auditExplicit } = require('../middleware/audit');
const { httpError } = require('../middleware/error');

const router = express.Router();
router.use(requireAuth);


router.get('/', requirePermission('AUDIT_READ'), async (req, res, next) => {
    try {
        const { empId, entityType, action, outcome, sinceHours } = req.query;
        const limit = Math.min(parseInt(req.query.limit || '200', 10), 1000);

        const conds = [];
        const params = [];
        if (empId) {
            params.push(parseInt(empId, 10));
            conds.push(`al.emp_id = $${params.length}`);
        }
        if (entityType) {
            params.push(entityType);
            conds.push(`al.entity_type = $${params.length}`);
        }
        if (action) {
            params.push(action.toUpperCase());
            conds.push(`al.action_type = $${params.length}`);
        }
        if (outcome) {
            params.push(outcome.toUpperCase());
            conds.push(`al.outcome = $${params.length}`);
        }
        if (sinceHours) {
            params.push(parseInt(sinceHours, 10));
            conds.push(`al.timestamp >= NOW() - ($${params.length}::int * INTERVAL '1 hour')`);
        }
        const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';

        params.push(limit);
        const r = await pgQuery(`
            SELECT al.audit_id, al.emp_id, u.email AS emp_email,
                   al.action_type, al.entity_type, al.entity_id,
                   al.timestamp, al.outcome, al.details, al.ip_address
            FROM   audit_logs al
            LEFT JOIN users u ON u.emp_id = al.emp_id
            ${where}
            ORDER BY al.timestamp DESC
            LIMIT $${params.length}
        `, params);

        res.json({ logs: r.rows, count: r.rowCount });
    } catch (err) { next(err); }
});


// -------------------------------------------------------------------------
// POST /api/audit-logs/flag
// -------------------------------------------------------------------------
// Auditor explicitly flags a non-compliance event. Stored as a special
// audit_log entry with action_type=FLAG.
router.post('/flag', requirePermission('COMPLIANCE_FLAG'), async (req, res, next) => {
    try {
        const { entityType, entityId, reason } = req.body || {};
        if (!entityType || !entityId || !reason) {
            throw httpError(400, 'entityType, entityId, and reason are required');
        }

        await auditExplicit({
            empId: req.user.empId,
            action: 'FLAG',
            entityType,
            entityId,
            outcome: 'SUCCESS',
            details: { reason, flaggedBy: req.user.email },
            ipAddress: req.ip
        });

        res.status(201).json({ flagged: true, entityType, entityId, reason });
    } catch (err) { next(err); }
});


module.exports = router;
