// =========================================================================
// AeroNetB API - src/routes/users.js
// =========================================================================
// GET    /api/users           - directory (USER_READ)
// GET    /api/users/:id       - one user + their roles + permissions
// =========================================================================

const express = require('express');
const { pgQuery } = require('../db');
const { requireAuth, requirePermission } = require('../middleware/auth');
const { httpError } = require('../middleware/error');

const router = express.Router();
router.use(requireAuth);


router.get('/', requirePermission('USER_READ'), async (req, res, next) => {
    try {
        const r = await pgQuery(`
            SELECT u.emp_id, u.full_name, u.job_title, u.department,
                   u.email, u.is_active, u.last_login, u.created_at,
                   COALESCE(
                       ARRAY_AGG(r.role_name) FILTER (WHERE r.role_name IS NOT NULL),
                       ARRAY[]::VARCHAR[]
                   ) AS roles
            FROM   users u
            LEFT JOIN user_roles ur ON ur.emp_id = u.emp_id
            LEFT JOIN roles r       ON r.role_id = ur.role_id
            GROUP BY u.emp_id
            ORDER BY u.full_name
        `);
        res.json({ users: r.rows });
    } catch (err) { next(err); }
});


router.get('/:id', requirePermission('USER_READ'), async (req, res, next) => {
    try {
        const id = parseInt(req.params.id, 10);
        if (Number.isNaN(id)) throw httpError(400, 'invalid id');

        const r = await pgQuery(`
            SELECT u.emp_id, u.full_name, u.job_title, u.department,
                   u.email, u.is_active, u.last_login, u.created_at,
                   COALESCE(
                       ARRAY_AGG(DISTINCT vup.role_name)       FILTER (WHERE vup.role_name IS NOT NULL),
                       ARRAY[]::VARCHAR[]
                   ) AS roles,
                   COALESCE(
                       ARRAY_AGG(DISTINCT vup.permission_name) FILTER (WHERE vup.permission_name IS NOT NULL),
                       ARRAY[]::VARCHAR[]
                   ) AS permissions
            FROM   users u
            LEFT JOIN v_user_permissions vup ON vup.emp_id = u.emp_id
            WHERE  u.emp_id = $1
            GROUP BY u.emp_id
        `, [id]);

        if (r.rowCount === 0) throw httpError(404, 'user not found');
        res.json({ user: r.rows[0] });
    } catch (err) { next(err); }
});


module.exports = router;
