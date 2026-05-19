// =========================================================================
// AeroNetB API - src/routes/qc.js
// =========================================================================
// THE hybrid endpoint. QC reports have a relational header (in qc_reports)
// and a flexible payload (in MongoDB). Both must stay consistent.
//
// GET    /api/qc/reports                 - list headers
// GET    /api/qc/reports/:id             - header + Mongo payload (joined)
// POST   /api/qc/reports                 - create header AND Mongo doc
// PUT    /api/qc/reports/:id             - change status (APPROVED, REJECTED)
//
// Cross-DB write strategy (no real 2-phase commit):
//   1. Insert Mongo document, capture _id.
//   2. Insert Postgres rows in a transaction, referencing the _id.
//   3. If Postgres fails, DELETE the Mongo document as compensation.
//   4. Return both IDs.
// =========================================================================

const express = require('express');
const { pgPool, pgQuery, mongoCol, ObjectId } = require('../db');
const { requireAuth, requirePermission } = require('../middleware/auth');
const { httpError } = require('../middleware/error');

const router = express.Router();
router.use(requireAuth);


// Map report_type to its Mongo collection.
function collectionFor(reportType) {
    switch (reportType) {
        case 'ENVIRONMENTAL':
            return 'environmental_reports';
        case 'DIMENSIONAL':
        case 'NDT':
        case 'DIMENSIONAL_NDT':
            return 'dim_ndt_reports';
        default:
            return null;
    }
}

// Parse "mongo:<coll>:<oid>" reference back into pieces.
function parseRef(ref) {
    if (!ref) return null;
    const m = /^mongo:([^:]+):(.+)$/.exec(ref);
    if (!m) return null;
    return { collection: m[1] === 'env' ? 'environmental_reports' : 'dim_ndt_reports', oid: m[2] };
}


// -------------------------------------------------------------------------
// GET /api/qc/reports
// -------------------------------------------------------------------------
// List the relational headers. Mongo payloads are fetched per-row on detail.
router.get('/reports', requirePermission('QC_READ'), async (req, res, next) => {
    try {
        const { status, deliveredItemId } = req.query;
        const conds = [];
        const params = [];
        if (status) {
            params.push(status.toUpperCase());
            conds.push(`qr.current_status = $${params.length}`);
        }
        if (deliveredItemId) {
            params.push(parseInt(deliveredItemId, 10));
            conds.push(`qr.delivered_item_id = $${params.length}`);
        }
        const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';

        const r = await pgQuery(`
            SELECT  qr.qc_report_id, qr.report_type, qr.current_status,
                    qr.mongo_report_ref, qr.created_at,
                    qr.delivered_item_id, di.serial_number,
                    p.part_name, p.part_category,
                    (SELECT MAX(version_no) FROM qc_report_versions
                     WHERE qc_report_id = qr.qc_report_id) AS latest_version
            FROM    qc_reports qr
            JOIN    delivered_items di         ON di.delivered_item_id = qr.delivered_item_id
            JOIN    purchase_order_lines pol   ON pol.order_line_id = di.order_line_id
            JOIN    supplier_part_offerings spo ON spo.supplier_part_id = pol.supplier_part_id
            JOIN    parts p                    ON p.part_id = spo.part_id
            ${where}
            ORDER BY qr.created_at DESC
        `, params);

        res.json({ reports: r.rows });
    } catch (err) { next(err); }
});


// -------------------------------------------------------------------------
// GET /api/qc/reports/:id
// -------------------------------------------------------------------------
// Joins Postgres header + Mongo payload + all versions.
router.get('/reports/:id', requirePermission('QC_READ'), async (req, res, next) => {
    try {
        const id = parseInt(req.params.id, 10);
        if (Number.isNaN(id)) throw httpError(400, 'invalid id');

        const head = await pgQuery(`
            SELECT qr.*, di.serial_number
            FROM   qc_reports qr
            JOIN   delivered_items di ON di.delivered_item_id = qr.delivered_item_id
            WHERE  qr.qc_report_id = $1
        `, [id]);
        if (head.rowCount === 0) throw httpError(404, 'qc report not found');

        const versions = await pgQuery(`
            SELECT qrv.qc_report_version_id, qrv.version_no, qrv.created_at,
                   qrv.created_by_emp_id, u.full_name AS created_by_name,
                   qrv.result_summary, qrv.report_payload_ref
            FROM   qc_report_versions qrv
            JOIN   users u ON u.emp_id = qrv.created_by_emp_id
            WHERE  qrv.qc_report_id = $1
            ORDER BY qrv.version_no DESC
        `, [id]);

        // Pull the Mongo payload using mongo_report_ref.
        let payload = null;
        const ref = parseRef(head.rows[0].mongo_report_ref);
        if (ref) {
            try {
                payload = await mongoCol(ref.collection).findOne({ _id: new ObjectId(ref.oid) });
            } catch (err) {
                // Don't 500 the whole request if Mongo is unreachable —
                // return what we have and flag the missing payload.
                console.error('[qc] mongo payload fetch failed:', err.message);
            }
        }

        res.json({
            report:   head.rows[0],
            versions: versions.rows,
            payload                                // may be null
        });
    } catch (err) { next(err); }
});


// -------------------------------------------------------------------------
// POST /api/qc/reports
// -------------------------------------------------------------------------
// Body:
//   {
//     deliveredItemId, reportType, payload: { ... full Mongo document ... }
//   }
//
// The payload should already conform to the collection's $jsonSchema —
// we delegate validation to Mongo's validator. partId/deliveredItemId/
// inspector are auto-injected so the caller can't get them wrong.
router.post('/reports', requirePermission('QC_WRITE'), async (req, res, next) => {
    let mongoInsertedId = null;
    let mongoCollName = null;

    const client = await pgPool.connect();
    try {
        const { deliveredItemId, reportType, payload } = req.body || {};
        if (!deliveredItemId || !reportType || !payload) {
            throw httpError(400, 'deliveredItemId, reportType, and payload are required');
        }

        mongoCollName = collectionFor(reportType);
        if (!mongoCollName) throw httpError(400, `unknown reportType: ${reportType}`);

        // Resolve part_id from delivered item — needed for Mongo cross-DB linkage.
        const linkRow = await client.query(`
            SELECT di.delivered_item_id, p.part_id, spo.supplier_part_id
            FROM   delivered_items di
            JOIN   purchase_order_lines pol    ON pol.order_line_id = di.order_line_id
            JOIN   supplier_part_offerings spo ON spo.supplier_part_id = pol.supplier_part_id
            JOIN   parts p                     ON p.part_id = spo.part_id
            WHERE  di.delivered_item_id = $1
        `, [deliveredItemId]);
        if (linkRow.rowCount === 0) throw httpError(404, 'delivered item not found');

        const { part_id: partId, supplier_part_id: supplierPartId } = linkRow.rows[0];

        // Generate a stable business identifier.
        const reportId = payload.reportId || `QC-${reportType.substring(0,3)}-${Date.now()}`;

        // Build the Mongo doc with server-enforced fields.
        const mongoDoc = {
            ...payload,
            reportId,
            reportType,
            partId,
            deliveredItemId,
            supplierPartId,
            inspector: {
                ...(payload.inspector || {}),
                employeeId: req.user.empId,
                name:       req.user.fullName
            },
            createdAt: new Date(),
            status:    'DRAFT',
            versionNo: 1
        };

        // ---- Step 1: insert Mongo first ----
        const mongoResult = await mongoCol(mongoCollName).insertOne(mongoDoc);
        mongoInsertedId = mongoResult.insertedId;

        // ---- Step 2: Postgres transaction ----
        await client.query('BEGIN');

        const refKey = mongoCollName === 'environmental_reports' ? 'env' : 'dim_ndt';
        const mongoRef = `mongo:${refKey}:${mongoInsertedId.toString()}`;

        const headerInsert = await client.query(`
            INSERT INTO qc_reports
                (delivered_item_id, report_type, current_status, mongo_report_ref)
            VALUES ($1, $2, 'DRAFT', $3)
            RETURNING *
        `, [deliveredItemId, reportType, mongoRef]);

        const versionInsert = await client.query(`
            INSERT INTO qc_report_versions
                (qc_report_id, version_no, created_by_emp_id, result_summary, report_payload_ref)
            VALUES ($1, 1, $2, $3, $4)
            RETURNING *
        `, [
            headerInsert.rows[0].qc_report_id,
            req.user.empId,
            payload.resultSummary || 'Initial submission',
            `${mongoRef}:v1`
        ]);

        await client.query('COMMIT');

        res.locals.auditEntityId = headerInsert.rows[0].qc_report_id;
        res.status(201).json({
            report:    headerInsert.rows[0],
            version:   versionInsert.rows[0],
            mongoId:   mongoInsertedId.toString(),
            mongoRef
        });
    } catch (err) {
        // Compensating delete: if Postgres failed but Mongo succeeded, the
        // orphaned Mongo doc would be inconsistent. Best-effort delete.
        await client.query('ROLLBACK').catch(() => {});
        if (mongoInsertedId && mongoCollName) {
            try {
                await mongoCol(mongoCollName).deleteOne({ _id: mongoInsertedId });
            } catch (cleanupErr) {
                console.error('[qc] compensating delete failed:', cleanupErr.message);
            }
        }
        next(err);
    } finally {
        client.release();
    }
});


// -------------------------------------------------------------------------
// PUT /api/qc/reports/:id
// -------------------------------------------------------------------------
// Status transitions: DRAFT → SUBMITTED → APPROVED | REJECTED
// Note: approving a QC report does NOT auto-create a certification —
// that's a separate workflow (POST /api/certifications).
router.put('/reports/:id', requirePermission('QC_WRITE'), async (req, res, next) => {
    try {
        const id = parseInt(req.params.id, 10);
        if (Number.isNaN(id)) throw httpError(400, 'invalid id');

        const { status } = req.body || {};
        if (!status) throw httpError(400, 'status is required');

        const normalised = status.toUpperCase();

        // APPROVE/REJECT need QC_APPROVE permission
        if ((normalised === 'APPROVED' || normalised === 'REJECTED')
            && !req.user.permissions.includes('QC_APPROVE')) {
            throw httpError(403, 'QC_APPROVE permission required to approve/reject');
        }

        const r = await pgQuery(`
            UPDATE qc_reports SET current_status = $1
            WHERE  qc_report_id = $2
            RETURNING *
        `, [normalised, id]);

        if (r.rowCount === 0) throw httpError(404, 'qc report not found');

        // Sync the status to the Mongo doc as well so list views over Mongo
        // are also consistent.
        const ref = parseRef(r.rows[0].mongo_report_ref);
        if (ref) {
            mongoCol(ref.collection).updateOne(
                { _id: new ObjectId(ref.oid) },
                { $set: { status: normalised } }
            ).catch(err => console.error('[qc] mongo status sync failed:', err.message));
        }

        res.locals.auditEntityId = id;
        res.locals.auditAction = normalised === 'APPROVED' ? 'APPROVE'
                              : normalised === 'REJECTED' ? 'REJECT'
                              : 'UPDATE';
        res.json({ report: r.rows[0] });
    } catch (err) { next(err); }
});


module.exports = router;
