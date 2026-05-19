// =========================================================================
// AeroNetB API - src/routes/deliveries.js
// =========================================================================
// GET    /api/delivered-items                 - list with filters
// GET    /api/delivered-items/:id/trace       - FULL end-to-end traceability
//                                                (material → part → supplier
//                                                 → order → shipment → QC → cert)
// =========================================================================

const express = require('express');
const { pgQuery } = require('../db');
const { requireAuth, requireAnyPermission } = require('../middleware/auth');
const { httpError } = require('../middleware/error');

const router = express.Router();
router.use(requireAuth);


router.get('/', requireAnyPermission('SHIPMENT_READ', 'QC_READ', 'AUDIT_READ'), async (req, res, next) => {
    try {
        const { serialNumber, shipmentId } = req.query;
        const conds = [];
        const params = [];
        if (serialNumber) {
            params.push(serialNumber);
            conds.push(`di.serial_number = $${params.length}`);
        }
        if (shipmentId) {
            params.push(parseInt(shipmentId, 10));
            conds.push(`di.shipment_id = $${params.length}`);
        }
        const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';

        const r = await pgQuery(`
            SELECT di.delivered_item_id, di.serial_number, di.batch_number,
                   di.delivery_timestamp, di.shipment_id, di.order_line_id,
                   p.part_name, p.part_category
            FROM   delivered_items di
            JOIN   purchase_order_lines pol    ON pol.order_line_id = di.order_line_id
            JOIN   supplier_part_offerings spo ON spo.supplier_part_id = pol.supplier_part_id
            JOIN   parts p                     ON p.part_id = spo.part_id
            ${where}
            ORDER BY di.delivery_timestamp DESC
            LIMIT 200
        `, params);

        res.json({ deliveredItems: r.rows });
    } catch (err) { next(err); }
});


// -------------------------------------------------------------------------
// GET /api/delivered-items/:id/trace
// -------------------------------------------------------------------------
// THE traceability endpoint. Returns a single document with every entity
// the delivered item is connected to. This is the FR6 / traceability story.
router.get('/:id/trace', requireAnyPermission('SHIPMENT_READ', 'QC_READ', 'AUDIT_READ'), async (req, res, next) => {
    try {
        const id = parseInt(req.params.id, 10);
        if (Number.isNaN(id)) throw httpError(400, 'invalid id');

        const head = await pgQuery(`
            SELECT  di.*,
                    pol.quantity, pol.unit_price,
                    spo.supplier_part_code, spo.customisation_summary,
                    p.part_id, p.part_name, p.part_category,
                    sup.supplier_id, sup.business_name AS supplier_name,
                    po.order_id, po.order_date, po.status AS order_status,
                    sh.shipment_id, sh.tracking_number, sh.shipment_status,
                    sh.port_of_entry
            FROM    delivered_items di
            JOIN    purchase_order_lines pol    ON pol.order_line_id = di.order_line_id
            JOIN    supplier_part_offerings spo ON spo.supplier_part_id = pol.supplier_part_id
            JOIN    parts p                     ON p.part_id = spo.part_id
            JOIN    purchase_orders po          ON po.order_id = pol.order_id
            JOIN    suppliers sup               ON sup.supplier_id = po.supplier_id
            JOIN    shipments sh                ON sh.shipment_id = di.shipment_id
            WHERE   di.delivered_item_id = $1
        `, [id]);

        if (head.rowCount === 0) throw httpError(404, 'delivered item not found');

        const materials = await pgQuery(`
            SELECT mb.material_batch_id, mb.origin_supplier_name,
                   mb.material_type, mb.traceability_data_ref, mb.received_at
            FROM   delivered_item_materials dim_
            JOIN   material_batches mb ON mb.material_batch_id = dim_.material_batch_id
            WHERE  dim_.delivered_item_id = $1
        `, [id]);

        const qc = await pgQuery(`
            SELECT qr.qc_report_id, qr.report_type, qr.current_status,
                   qr.mongo_report_ref, qr.created_at,
                   (SELECT MAX(version_no) FROM qc_report_versions WHERE qc_report_id = qr.qc_report_id) AS latest_version
            FROM   qc_reports qr
            WHERE  qr.delivered_item_id = $1
            ORDER BY qr.created_at DESC
        `, [id]);

        const certs = await pgQuery(`
            SELECT certification_id, issued_at, approved_at, approved_by_emp_id,
                   certification_doc_ref, is_immutable
            FROM   certifications
            WHERE  delivered_item_id = $1
            ORDER BY issued_at DESC
        `, [id]);

        res.json({
            deliveredItem:   head.rows[0],
            materials:       materials.rows,
            qcReports:       qc.rows,
            certifications:  certs.rows
        });
    } catch (err) { next(err); }
});


module.exports = router;
