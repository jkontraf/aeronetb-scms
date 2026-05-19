// =========================================================================
// AeroNetB API - src/routes/auth.js
// =========================================================================
// POST /api/auth/login   - exchange credentials for a JWT
// GET  /api/auth/me      - return the current user + their permissions
// =========================================================================

const express = require('express');
const bcrypt = require('bcryptjs');
const { pgQuery } = require('../db');
const { signToken, requireAuth } = require('../middleware/auth');
const { auditExplicit } = require('../middleware/audit');
const { httpError } = require('../middleware/error');

const router = express.Router();


// -------------------------------------------------------------------------
// POST /api/auth/login
// -------------------------------------------------------------------------
// Body: { email, password }
// Returns: { token, user: { empId, email, fullName, roles[], permissions[] } }
//
// Audit: every attempt (success and failure) is logged. Failed attempts
// for valid emails are visible to AUDITORs and indicate brute-force.
router.post('/login', async (req, res, next) => {
    try {
        const { email, password } = req.body || {};
        if (!email || !password) {
            throw httpError(400, 'email and password are required');
        }

        // Look up user including the password hash.
        const r = await pgQuery(`
            SELECT u.emp_id, u.email, u.full_name, u.password_hash, u.is_active
            FROM   users u
            WHERE  u.email = $1
        `, [email]);

        if (r.rowCount === 0) {
            // Same response shape for unknown user as wrong password — no
            // info leakage about which emails exist.
            await auditExplicit({
                action: 'LOGIN', entityType: 'User', entityId: null,
                outcome: 'FAILURE',
                details: { email, reason: 'unknown_email' },
                ipAddress: req.ip
            });
            throw httpError(401, 'Invalid credentials');
        }

        const user = r.rows[0];

        if (!user.is_active) {
            await auditExplicit({
                empId: user.emp_id, action: 'LOGIN', entityType: 'User',
                entityId: user.emp_id, outcome: 'DENIED',
                details: { reason: 'account_disabled' },
                ipAddress: req.ip
            });
            throw httpError(401, 'Account disabled');
        }

        const passwordOk = await bcrypt.compare(password, user.password_hash);
        if (!passwordOk) {
            await auditExplicit({
                empId: user.emp_id, action: 'LOGIN', entityType: 'User',
                entityId: user.emp_id, outcome: 'FAILURE',
                details: { reason: 'bad_password' },
                ipAddress: req.ip
            });
            throw httpError(401, 'Invalid credentials');
        }

        // Update last_login (best effort; don't fail login if this errors).
        pgQuery('UPDATE users SET last_login = CURRENT_TIMESTAMP WHERE emp_id = $1', [user.emp_id])
            .catch(err => console.error('[auth] last_login update failed:', err.message));

        // Look up roles + permissions for the response payload.
        const permRows = await pgQuery(`
            SELECT  ARRAY_AGG(DISTINCT role_name)       FILTER (WHERE role_name IS NOT NULL) AS roles,
                    ARRAY_AGG(DISTINCT permission_name) FILTER (WHERE permission_name IS NOT NULL) AS permissions
            FROM    v_user_permissions
            WHERE   emp_id = $1
        `, [user.emp_id]);

        const token = signToken(user.emp_id);

        await auditExplicit({
            empId: user.emp_id, action: 'LOGIN', entityType: 'User',
            entityId: user.emp_id, outcome: 'SUCCESS',
            details: { method: 'password' },
            ipAddress: req.ip
        });

        res.json({
            token,
            user: {
                empId:       user.emp_id,
                email:       user.email,
                fullName:    user.full_name,
                roles:       permRows.rows[0].roles       || [],
                permissions: permRows.rows[0].permissions || []
            }
        });
    } catch (err) {
        next(err);
    }
});


// -------------------------------------------------------------------------
// GET /api/auth/me
// -------------------------------------------------------------------------
// Returns the authenticated user's identity + permissions. Used by the
// frontend on page load to render the right view for the role.
router.get('/me', requireAuth, (req, res) => {
    res.json({ user: req.user });
});


module.exports = router;
