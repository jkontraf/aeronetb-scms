// =========================================================================
// AeroNetB API - src/middleware/audit.js
// =========================================================================
// Logs each authenticated, state-changing request to the audit_logs table
// AFTER the response has been sent. We use the 'finish' event on res so
// the audit write happens in the background and does not slow down the
// user-visible response.
//
// Only POST/PUT/PATCH/DELETE are audited by default — GETs are read-only
// and would otherwise flood the audit log. Specific endpoints can still
// audit reads (e.g. AUDITOR exporting a sensitive list) by calling
// auditExplicit() directly.
// =========================================================================

const { pgQuery } = require('../db');

/**
 * Maps HTTP method → action_type stored in the audit log.
 */
const METHOD_TO_ACTION = {
    POST:   'CREATE',
    PUT:    'UPDATE',
    PATCH:  'UPDATE',
    DELETE: 'DELETE'
};

/**
 * Infer the entity type from the URL path.
 * /api/orders/123/approve → entity = PurchaseOrder, id = 123, sub = approve
 * /api/qc/reports         → entity = QCReport,     id = (from body)
 */
function inferEntity(path) {
    const parts = path.replace(/^\/api\//, '').split('/');
    const map = {
        suppliers:        'Supplier',
        parts:            'Part',
        orders:           'PurchaseOrder',
        shipments:        'Shipment',
        'delivered-items':'DeliveredItem',
        qc:               'QCReport',
        certifications:   'Certification',
        iot:              'IotDevice',
        users:            'User'
    };
    return {
        entityType: map[parts[0]] || parts[0] || 'Unknown',
        entityId:   parts[1] || null,
        action:     parts[2] || null
    };
}

/**
 * Audit middleware. Mount globally AFTER requireAuth so req.user is set.
 * Routes that need auditing AND don't need auth (none in this app) would
 * skip this.
 */
function auditMiddleware(req, res, next) {
    const action = METHOD_TO_ACTION[req.method];

    // GETs are not audited by this middleware (would create huge volumes).
    if (!action) return next();

    res.on('finish', () => {
        try {
            const { entityType, entityId, action: subAction } = inferEntity(req.path);
            const outcome = res.statusCode < 400 ? 'SUCCESS'
                          : res.statusCode === 403 ? 'DENIED'
                          : 'FAILURE';

            // If a route handler determined a more specific action (e.g.
            // APPROVE), it can set res.locals.auditAction.
            const finalAction = res.locals.auditAction || (subAction ? subAction.toUpperCase() : action);

            // Best-effort logging — never throw out of the finish handler.
            pgQuery(`
                INSERT INTO audit_logs (emp_id, action_type, entity_type, entity_id, outcome, details, ip_address)
                VALUES ($1, $2, $3, $4, $5, $6, $7)
            `, [
                req.user ? req.user.empId : null,
                finalAction.substring(0, 50),
                entityType.substring(0, 50),
                (res.locals.auditEntityId || entityId || '').toString().substring(0, 100),
                outcome,
                JSON.stringify({
                    method: req.method,
                    path:   req.path,
                    status: res.statusCode,
                    ...(res.locals.auditDetails || {})
                }),
                (req.ip || '').substring(0, 45)
            ]).catch(err => {
                // Never let an audit-log failure bubble to the user.
                console.error('[audit] insert failed:', err.message);
            });
        } catch (err) {
            console.error('[audit] middleware error:', err.message);
        }
    });

    next();
}

/**
 * Explicit audit entry — for cases the middleware can't infer (e.g.
 * a LOGIN attempt, or a sensitive READ).
 */
async function auditExplicit({ empId, action, entityType, entityId, outcome, details, ipAddress }) {
    try {
        await pgQuery(`
            INSERT INTO audit_logs (emp_id, action_type, entity_type, entity_id, outcome, details, ip_address)
            VALUES ($1, $2, $3, $4, $5, $6, $7)
        `, [
            empId || null,
            (action || 'UNKNOWN').substring(0, 50),
            (entityType || 'Unknown').substring(0, 50),
            entityId ? entityId.toString().substring(0, 100) : null,
            outcome || 'SUCCESS',
            details ? JSON.stringify(details) : null,
            ipAddress ? ipAddress.substring(0, 45) : null
        ]);
    } catch (err) {
        console.error('[audit] explicit log failed:', err.message);
    }
}

module.exports = { auditMiddleware, auditExplicit };
