// =========================================================================
// AeroNetB API - src/middleware/auth.js
// =========================================================================
// Two middlewares:
//
//   requireAuth         - Verifies the JWT and attaches user info to req.
//   requirePermission   - Factory that returns a middleware checking
//                         whether req.user has the named permission.
//
// Permissions are looked up from the v_user_permissions view that the
// schema defined. We cache the result per request (it's already a single
// indexed SELECT, so this is more about avoiding double-fetch than perf).
// =========================================================================

const jwt = require('jsonwebtoken');
const config = require('../config');
const { pgQuery } = require('../db');

/**
 * Sign a JWT for an authenticated user.
 * Payload is intentionally minimal — permissions are looked up per request
 * so a revoked role takes effect immediately on the next call.
 */
function signToken(empId) {
    return jwt.sign({ empId }, config.jwt.secret, {
        expiresIn: config.jwt.expiresIn
    });
}

/**
 * requireAuth: middleware that verifies the bearer token in the
 * Authorization header. On success, req.user = { empId, email, roles[], permissions[] }.
 */
async function requireAuth(req, res, next) {
    const header = req.headers.authorization || '';
    const [scheme, token] = header.split(' ');
    if (scheme !== 'Bearer' || !token) {
        return res.status(401).json({ error: 'Missing or malformed Authorization header' });
    }

    let payload;
    try {
        payload = jwt.verify(token, config.jwt.secret);
    } catch (err) {
        return res.status(401).json({
            error: err.name === 'TokenExpiredError'
                ? 'Token expired'
                : 'Invalid token'
        });
    }

    // Load user identity and permissions from the database.
    // The view v_user_permissions flattens user → role → permission, and
    // also filters inactive users out at the view level.
    const r = await pgQuery(`
        SELECT  u.emp_id,
                u.email,
                u.full_name,
                ARRAY_AGG(DISTINCT vup.role_name)       FILTER (WHERE vup.role_name IS NOT NULL) AS roles,
                ARRAY_AGG(DISTINCT vup.permission_name) FILTER (WHERE vup.permission_name IS NOT NULL) AS permissions
        FROM    users u
        LEFT JOIN v_user_permissions vup ON vup.emp_id = u.emp_id
        WHERE   u.emp_id = $1
          AND   u.is_active = TRUE
        GROUP BY u.emp_id, u.email, u.full_name
    `, [payload.empId]);

    if (r.rowCount === 0) {
        return res.status(401).json({ error: 'User no longer active' });
    }

    req.user = {
        empId:       r.rows[0].emp_id,
        email:       r.rows[0].email,
        fullName:    r.rows[0].full_name,
        roles:       r.rows[0].roles       || [],
        permissions: r.rows[0].permissions || []
    };
    next();
}

/**
 * requirePermission: factory returning middleware that allows the request
 * only if req.user.permissions contains the named permission.
 *
 * Usage:
 *   router.post('/', requireAuth, requirePermission('SUPPLIER_WRITE'), handler);
 */
function requirePermission(permissionName) {
    return (req, res, next) => {
        if (!req.user) {
            return res.status(401).json({ error: 'Not authenticated' });
        }
        if (!req.user.permissions.includes(permissionName)) {
            return res.status(403).json({
                error: 'Forbidden: missing required permission',
                required: permissionName,
                roles: req.user.roles
            });
        }
        next();
    };
}

/**
 * requireAnyPermission: passes if the user has AT LEAST ONE of the given
 * permissions. Useful for endpoints where multiple roles converge.
 */
function requireAnyPermission(...permissionNames) {
    return (req, res, next) => {
        if (!req.user) {
            return res.status(401).json({ error: 'Not authenticated' });
        }
        const has = permissionNames.some(p => req.user.permissions.includes(p));
        if (!has) {
            return res.status(403).json({
                error: 'Forbidden: missing required permission',
                requiredAny: permissionNames,
                roles: req.user.roles
            });
        }
        next();
    };
}

module.exports = {
    signToken,
    requireAuth,
    requirePermission,
    requireAnyPermission
};
