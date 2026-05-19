// =========================================================================
// AeroNetB API - src/db.js
// =========================================================================
// Single place that owns both database connections.
//
//   pg   - node-postgres connection pool. Pool because every HTTP request
//          needs its own connection; opening a new one per request would
//          be wasteful and slow.
//   mongo - mongodb driver client. The driver maintains its own internal
//          pool so we just use one shared client.
// =========================================================================

// Force Node.js to use public DNS servers — bypasses broken OS/VPN DNS
// that often blocks MongoDB Atlas SRV record lookups on Windows.
const dns = require('dns');
dns.setServers(['8.8.8.8', '1.1.1.1', '8.8.4.4']);

const { Pool } = require('pg');
const { MongoClient, ObjectId } = require('mongodb');
const config = require('./config');

// -------------------------------------------------------------------------
// PostgreSQL
// -------------------------------------------------------------------------
const pgPool = new Pool({
    connectionString: config.pg.connectionString,
    ssl: config.pg.ssl,
    max: 10,                         // 10 connections is plenty for a demo
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000
});

pgPool.on('error', (err) => {
    // Will surface idle-client errors (e.g. server restart). Log and let
    // node-postgres reconnect on next acquire().
    console.error('[pg] idle client error:', err.message);
});

/**
 * Convenience wrapper. Use this for one-off queries; for transactions, use
 * pgPool.connect() directly and call BEGIN/COMMIT/ROLLBACK yourself.
 */
async function pgQuery(text, params) {
    const start = Date.now();
    try {
        const result = await pgPool.query(text, params);
        if (config.nodeEnv === 'development') {
            const ms = Date.now() - start;
            console.log(`[pg] ${ms}ms ${text.split('\n')[0].substring(0, 80)}`);
        }
        return result;
    } catch (err) {
        // Include the SQL in the error so failures are debuggable.
        err.sql = text;
        throw err;
    }
}

// -------------------------------------------------------------------------
// MongoDB
// -------------------------------------------------------------------------
const mongoClient = new MongoClient(config.mongo.uri, {
    // The driver picks sensible defaults; explicit options shown for clarity.
    maxPoolSize: 10,
    serverSelectionTimeoutMS: 30000
});

let mongoDb = null;

async function mongoConnect() {
    if (mongoDb) return mongoDb;
    await mongoClient.connect();
    mongoDb = mongoClient.db(config.mongo.dbName);
    return mongoDb;
}

function mongoCol(name) {
    if (!mongoDb) {
        throw new Error('Mongo not connected — call mongoConnect() during startup');
    }
    return mongoDb.collection(name);
}

// -------------------------------------------------------------------------
// Health checks
// -------------------------------------------------------------------------
async function pingPg() {
    const r = await pgQuery('SELECT 1 AS ok');
    return r.rows[0].ok === 1;
}

async function pingMongo() {
    const r = await mongoDb.admin().ping();
    return r.ok === 1;
}

async function shutdown() {
    await pgPool.end();
    await mongoClient.close();
}

module.exports = {
    pgPool,
    pgQuery,
    mongoConnect,
    mongoCol,
    pingPg,
    pingMongo,
    shutdown,
    ObjectId    // re-export so route files don't need to import mongodb directly
};
