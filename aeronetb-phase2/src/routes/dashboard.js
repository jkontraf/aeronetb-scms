// =========================================================================
// AeroNetB API - src/routes/dashboard.js
// =========================================================================
// Read-only analytics endpoints used by the dashboard (Phase 3).
// Most just expose the views defined in 01_schema.sql.
//
// GET    /api/dashboard/supplier-performance  - v_supplier_performance
// GET    /api/dashboard/qc-pass-rate          - v_qc_pass_rate
// GET    /api/dashboard/order-pipeline        - orders grouped by status
// GET    /api/dashboard/recent-activity       - recent audit entries
// GET    /api/dashboard/iot-overview          - per-device latest reading + alert count
// =========================================================================

const express = require('express');
const { pgQuery, mongoCol } = require('../db');
const { requireAuth, requireAnyPermission } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);


// Supplier performance: feeds NFR7 "supplier performance analytics".
router.get('/supplier-performance',
    requireAnyPermission('SUPPLIER_READ', 'AUDIT_READ'),
    async (req, res, next) => {
        try {
            const r = await pgQuery('SELECT * FROM v_supplier_performance ORDER BY on_time_rate_pct DESC NULLS LAST');
            res.json({ rows: r.rows });
        } catch (err) { next(err); }
    });


// QC pass rate: feeds NFR7 "QC trend analysis".
router.get('/qc-pass-rate',
    requireAnyPermission('QC_READ', 'AUDIT_READ'),
    async (req, res, next) => {
        try {
            const r = await pgQuery('SELECT * FROM v_qc_pass_rate ORDER BY total_reports DESC');
            res.json({ rows: r.rows });
        } catch (err) { next(err); }
    });


// Order pipeline: count + value by status. Used by the manager view.
router.get('/order-pipeline',
    requireAnyPermission('ORDER_READ', 'AUDIT_READ'),
    async (req, res, next) => {
        try {
            const r = await pgQuery(`
                SELECT  po.status,
                        COUNT(po.order_id) AS order_count,
                        COALESCE(SUM(pol.quantity * pol.unit_price), 0) AS total_value
                FROM    purchase_orders po
                LEFT JOIN purchase_order_lines pol ON pol.order_id = po.order_id
                GROUP BY po.status
                ORDER BY CASE po.status
                    WHEN 'PLACED'     THEN 1
                    WHEN 'CONFIRMED'  THEN 2
                    WHEN 'DISPATCHED' THEN 3
                    WHEN 'DELIVERED'  THEN 4
                    WHEN 'COMPLETED'  THEN 5
                    WHEN 'CANCELLED'  THEN 6
                END
            `);
            res.json({ rows: r.rows });
        } catch (err) { next(err); }
    });


// Recent activity (last N audit entries) — useful for the auditor dashboard.
router.get('/recent-activity',
    requireAnyPermission('AUDIT_READ'),
    async (req, res, next) => {
        try {
            const limit = Math.min(parseInt(req.query.limit || '20', 10), 200);
            const r = await pgQuery(`
                SELECT  al.audit_id, al.timestamp, al.action_type,
                        al.entity_type, al.entity_id, al.outcome,
                        u.full_name AS emp_name
                FROM    audit_logs al
                LEFT JOIN users u ON u.emp_id = al.emp_id
                ORDER BY al.timestamp DESC
                LIMIT $1
            `, [limit]);
            res.json({ rows: r.rows });
        } catch (err) { next(err); }
    });


// IoT overview: per device, the latest reading + count of recent alerts.
// Read from Mongo only — Postgres has no readings.
router.get('/iot-overview', requireAnyPermission('IOT_READ', 'AUDIT_READ'), async (req, res, next) => {
    try {
        // Aggregation pipeline: latest doc per deviceId.
        const pipeline = [
            { $sort: { timestamp: -1 } },
            {
                $group: {
                    _id: '$deviceId',
                    latest: { $first: '$$ROOT' },
                    recentAlerts: { $push: '$alerts' }
                }
            },
            {
                $project: {
                    deviceId: '$_id',
                    _id: 0,
                    latest: 1,
                    alertCount: {
                        $size: {
                            $filter: {
                                input: { $reduce: {
                                    input: '$recentAlerts',
                                    initialValue: [],
                                    in: { $concatArrays: ['$$value', '$$this'] }
                                }},
                                as: 'a',
                                cond: { $ne: ['$$a', null] }
                            }
                        }
                    }
                }
            },
            { $sort: { deviceId: 1 } }
        ];

        const rows = await mongoCol('iot_readings').aggregate(pipeline).toArray();
        res.json({ rows });
    } catch (err) { next(err); }
});


module.exports = router;
