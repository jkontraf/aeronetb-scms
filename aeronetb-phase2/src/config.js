// =========================================================================
// AeroNetB API - src/config.js
// =========================================================================
// Central environment-variable loader. Fails fast (throws on import) if a
// required variable is missing — this is preferable to crashing midway
// through a request with a confusing TypeError.
// =========================================================================

require('dotenv').config();

function required(name) {
    const v = process.env[name];
    if (v === undefined || v === '') {
        throw new Error(`Missing required environment variable: ${name}`);
    }
    return v;
}

function optional(name, defaultValue) {
    const v = process.env[name];
    return (v === undefined || v === '') ? defaultValue : v;
}

const config = {
    port:        parseInt(optional('PORT', '3000'), 10),
    nodeEnv:     optional('NODE_ENV', 'development'),

    pg: {
        connectionString: required('PG_CONNECTION_STRING'),
        // Render's managed Postgres requires SSL; local dev usually doesn't.
        // When ssl is enabled, rejectUnauthorized:false is used because
        // Render uses a self-signed CA chain.
        ssl: optional('PG_SSL', 'false').toLowerCase() === 'true'
            ? { rejectUnauthorized: false }
            : false
    },

    mongo: {
        uri:    required('MONGO_URI'),
        dbName: optional('MONGO_DB_NAME', 'aeronetb')
    },

    jwt: {
        secret:    required('JWT_SECRET'),
        expiresIn: optional('JWT_EXPIRES_IN', '8h')
    },

    cors: {
        origins: optional('CORS_ORIGINS', '*').split(',').map(s => s.trim())
    }
};

module.exports = config;
