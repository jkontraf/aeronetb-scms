// =========================================================================
// AeroNetB API - src/middleware/error.js
// =========================================================================
// Centralised error handler. Mount LAST so it catches every other route's
// thrown errors. Maps known database error codes to friendly HTTP statuses.
// =========================================================================

const config = require('../config');

/**
 * Postgres error codes we know about.
 *   23505 - unique_violation
 *   23503 - foreign_key_violation
 *   23514 - check_violation   (also used by our immutability trigger)
 *   23502 - not_null_violation
 *   22P02 - invalid_text_representation (e.g. bad int)
 */
const PG_CODES = {
    '23505': { status: 409, message: 'Duplicate value violates a unique constraint' },
    '23503': { status: 409, message: 'Reference to a non-existent row (foreign key violation)' },
    '23514': { status: 422, message: 'Constraint violated' },   // includes NFR2 trigger
    '23502': { status: 400, message: 'Required field missing' },
    '22P02': { status: 400, message: 'Invalid value type' }
};

function errorHandler(err, req, res, next) {
    // Express convention: if headers already sent, delegate to default handler.
    if (res.headersSent) return next(err);

    // Postgres-specific handling.
    if (err.code && PG_CODES[err.code]) {
        const mapped = PG_CODES[err.code];
        return res.status(mapped.status).json({
            error:   mapped.message,
            detail:  err.detail || err.message,
            pgCode:  err.code,
            constraint: err.constraint || undefined
        });
    }

    // Postgres trigger errors (NFR2 immutability) come through with message
    // "Certification X is immutable...". Surface them clearly.
    if (err.message && err.message.includes('immutable')) {
        return res.status(422).json({
            error:  'Immutable resource — modification denied',
            detail: err.message
        });
    }

    // Validation/utility errors we throw ourselves use err.status.
    if (err.status && err.status < 500) {
        return res.status(err.status).json({
            error:  err.message,
            detail: err.detail
        });
    }

    // Anything else is a 500. Log full stack in dev, just message in prod.
    console.error('[error]', err);
    res.status(500).json({
        error:  'Internal server error',
        detail: config.nodeEnv === 'development' ? err.message : undefined
    });
}

/**
 * Tiny helper for throwing typed errors from route handlers.
 *
 *   throw httpError(400, 'quantity must be > 0');
 */
function httpError(status, message, detail) {
    const e = new Error(message);
    e.status = status;
    if (detail) e.detail = detail;
    return e;
}

module.exports = { errorHandler, httpError };
