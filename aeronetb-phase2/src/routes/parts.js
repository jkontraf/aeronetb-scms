// =========================================================================
// AeroNetB API - src/routes/parts.js
// =========================================================================
// GET    /api/parts                   - list parts
// GET    /api/parts/:id               - get a part + its baseline spec + suppliers
// =========================================================================

const express = require('express');
const { pgQuery } = require('../db');
const { requireAuth, requirePermission } = require('../middleware/auth');
const { httpError } = require('../middleware/error');

const router = express.Router();
router.use(requireAuth);


router.get('/', requirePermission('PART_READ'), async (req, res, next) => {
    try {
        const r = await pgQuery(`
            SELECT p.part_id, p.part_name, p.description, p.part_category,
                   p.created_at,
                   COUNT(DISTINCT spo.supplier_id) AS supplier_count
            FROM   parts p
            LEFT JOIN supplier_part_offerings spo ON spo.part_id = p.part_id
            GROUP BY p.part_id
            ORDER BY p.part_name
        `);
        res.json({ parts: r.rows });
    } catch (err) { next(err); }
});


// GET /api/parts/:id
// Returns the part + its baseline spec + the list of suppliers who offer it.
// This is the FR1 ("same part, multiple suppliers, different customisations")
// endpoint.
router.get('/:id', requirePermission('PART_READ'), async (req, res, next) => {
    try {
        const id = parseInt(req.params.id, 10);
        if (Number.isNaN(id)) throw httpError(400, 'invalid id');

        const part = await pgQuery(`
            SELECT p.*, ps.mechanical_properties, ps.process_details,
                   ps.cad_model_ref, ps.engineering_drawing_ref,
                   ps.prototype_media_ref, ps.baseline_notes
            FROM   parts p
            LEFT JOIN part_baseline_specs ps ON ps.part_id = p.part_id
            WHERE  p.part_id = $1
        `, [id]);

        if (part.rowCount === 0) throw httpError(404, 'part not found');

        // The supplier offerings — each with its customisation summary and features.
        const offerings = await pgQuery(`
            SELECT  spo.supplier_part_id, spo.supplier_part_code,
                    spo.customisation_summary, spo.status, spo.active_flag,
                    s.supplier_id, s.business_name, s.accreditation_status,
                    COALESCE(
                        JSON_AGG(
                            JSONB_BUILD_OBJECT(
                                'featureId',          f.feature_id,
                                'featureType',        f.feature_type,
                                'featureDescription', f.feature_description,
                                'featureDataRef',     f.feature_data_ref
                            )
                        ) FILTER (WHERE f.feature_id IS NOT NULL),
                        '[]'::json
                    ) AS features
            FROM    supplier_part_offerings spo
            JOIN    suppliers s              ON s.supplier_id = spo.supplier_id
            LEFT JOIN supplier_part_features f ON f.supplier_part_id = spo.supplier_part_id
            WHERE   spo.part_id = $1
            GROUP BY spo.supplier_part_id, s.supplier_id
            ORDER BY s.business_name
        `, [id]);

        res.json({
            part: part.rows[0],
            offerings: offerings.rows
        });
    } catch (err) { next(err); }
});


module.exports = router;
