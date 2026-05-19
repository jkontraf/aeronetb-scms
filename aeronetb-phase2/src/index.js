// =========================================================================
// AeroNetB API - src/index.js
// =========================================================================
// Application entry point. Wires up middleware, mounts route modules,
// and starts the HTTP server.
//
// Run with:
//   npm start
//
// Or for hot reloading during development:
//   npm run dev
// =========================================================================

const express = require('express');
const cors = require('cors');
const config = require('./config');
const { mongoConnect, pingPg, pingMongo, shutdown } = require('./db');
const { auditMiddleware } = require('./middleware/audit');
const { errorHandler } = require('./middleware/error');

// Route modules
const authRoutes        = require('./routes/auth');
const suppliersRoutes   = require('./routes/suppliers');
const partsRoutes       = require('./routes/parts');
const ordersRoutes      = require('./routes/orders');
const shipmentsRoutes   = require('./routes/shipments');
const deliveriesRoutes  = require('./routes/deliveries');
const qcRoutes          = require('./routes/qc');
const certRoutes        = require('./routes/certifications');
const iotRoutes         = require('./routes/iot');
const auditRoutes       = require('./routes/audit');
const usersRoutes       = require('./routes/users');
const dashboardRoutes   = require('./routes/dashboard');


const app = express();

// -------------------------------------------------------------------------
// Global middleware
// -------------------------------------------------------------------------

// CORS — restrict to known origins (from env).
app.use(cors({
    origin: (origin, callback) => {
        // Allow non-browser clients (no Origin header) and listed origins.
        if (!origin || config.cors.origins.includes('*') || config.cors.origins.includes(origin)) {
            callback(null, true);
        } else {
            callback(new Error(`Origin ${origin} not allowed by CORS`));
        }
    },
    credentials: false
}));

// JSON body parsing. 1MB limit is plenty; QC payloads aren't huge.
app.use(express.json({ limit: '1mb' }));

// Trust X-Forwarded-For when behind Render's load balancer
// (so req.ip captures the client IP, not the load balancer).
app.set('trust proxy', 1);

// Tiny request logger for dev.
if (config.nodeEnv === 'development') {
    app.use((req, _res, next) => {
        console.log(`[${new Date().toISOString()}] ${req.method} ${req.path}`);
        next();
    });
}


// -------------------------------------------------------------------------
// Public routes (no auth)
// -------------------------------------------------------------------------

// Health check — useful for Render's health probe.
app.get('/health', async (req, res) => {
    try {
        const pg = await pingPg();
        const mongo = await pingMongo();
        res.json({ status: 'ok', pg, mongo, env: config.nodeEnv });
    } catch (err) {
        res.status(503).json({ status: 'degraded', error: err.message });
    }
});

// Auth lives at /api/auth.
app.use('/api/auth', authRoutes);


// -------------------------------------------------------------------------
// Authenticated routes — audit middleware runs for all of these.
// requireAuth is applied within each route module so 401 happens before audit.
// -------------------------------------------------------------------------
app.use('/api', auditMiddleware);

app.use('/api/suppliers',        suppliersRoutes);
app.use('/api/parts',            partsRoutes);
app.use('/api/orders',           ordersRoutes);
app.use('/api/shipments',        shipmentsRoutes);
app.use('/api/delivered-items',  deliveriesRoutes);
app.use('/api/qc',               qcRoutes);
app.use('/api/certifications',   certRoutes);
app.use('/api/iot',              iotRoutes);
app.use('/api/audit-logs',       auditRoutes);
app.use('/api/users',            usersRoutes);
app.use('/api/dashboard',        dashboardRoutes);


// 404 for anything else under /api
app.use('/api', (req, res) => {
    res.status(404).json({ error: `No route for ${req.method} ${req.path}` });
});


// Error handler MUST be last.
app.use(errorHandler);


// -------------------------------------------------------------------------
// Server start-up
// -------------------------------------------------------------------------
async function start() {
    try {
        await mongoConnect();
        console.log('[boot] mongo connected');

        const ok = await pingPg();
        if (!ok) throw new Error('Postgres ping failed');
        console.log('[boot] postgres connected');

        app.listen(config.port, () => {
            console.log(`[boot] AeroNetB API listening on :${config.port} (${config.nodeEnv})`);
        });
    } catch (err) {
        console.error('[boot] startup failed:', err);
        process.exit(1);
    }
}

// Graceful shutdown: close DB connections on SIGTERM (Render sends this).
async function gracefulShutdown(signal) {
    console.log(`[shutdown] received ${signal}`);
    try {
        await shutdown();
    } catch (err) {
        console.error('[shutdown] error:', err.message);
    }
    process.exit(0);
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT',  () => gracefulShutdown('SIGINT'));

start();
