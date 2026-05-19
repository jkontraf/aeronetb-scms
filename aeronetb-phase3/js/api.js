// =========================================================================
// AeroNetB Dashboard — js/api.js
// =========================================================================
// Thin fetch wrapper around the Phase 2 REST API. Handles:
//   - JWT token attachment (from auth.getToken())
//   - JSON encoding / decoding
//   - HTTP error → thrown error mapping
//   - Auto-redirect to login on 401
// =========================================================================

// API base URL is set in index.html (and login.html) via window.AERONETB_API_BASE.
// Default if the page didn't set one:
const API_BASE = (typeof window !== 'undefined' && window.AERONETB_API_BASE) || 'http://localhost:3000';


// -------------------------------------------------------------------------
// Low-level request helper
// -------------------------------------------------------------------------
async function request(method, path, { body, query, skipAuth, expectStatus } = {}) {
    const url = new URL(API_BASE + path);
    if (query) {
        for (const [k, v] of Object.entries(query)) {
            if (v !== undefined && v !== null && v !== '') {
                url.searchParams.set(k, v);
            }
        }
    }

    const headers = { 'Accept': 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    if (!skipAuth) {
        const token = auth.getToken();
        if (token) headers['Authorization'] = `Bearer ${token}`;
    }

    const resp = await fetch(url, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined
    });

    // 204 No Content
    if (resp.status === 204) return null;

    // Try to parse JSON. If it fails (e.g. server error returned HTML),
    // synthesise an error payload.
    let payload;
    try {
        payload = await resp.json();
    } catch {
        payload = { error: `Non-JSON response (status ${resp.status})` };
    }

    if (!resp.ok) {
        // Auto-redirect to login if our token is gone/expired.
        if (resp.status === 401 && !skipAuth && location.pathname !== '/login.html') {
            auth.clear();
            location.href = 'login.html';
            // Throw something so calling code stops cleanly.
            throw new Error('Session expired');
        }
        const err = new Error(payload.error || `HTTP ${resp.status}`);
        err.status = resp.status;
        err.detail = payload.detail;
        err.payload = payload;
        throw err;
    }

    if (expectStatus && resp.status !== expectStatus) {
        console.warn(`expected status ${expectStatus}, got ${resp.status}`);
    }
    return payload;
}


// -------------------------------------------------------------------------
// Public API object — grouped by domain to match the route files.
// -------------------------------------------------------------------------
const api = {
    base: API_BASE,

    health()  { return request('GET',  '/health', { skipAuth: true }); },

    auth: {
        login(email, password) {
            return request('POST', '/api/auth/login', { body: { email, password }, skipAuth: true });
        },
        me() { return request('GET', '/api/auth/me'); }
    },

    suppliers: {
        list(query)        { return request('GET',  '/api/suppliers', { query }); },
        get(id)            { return request('GET',  `/api/suppliers/${id}`); },
        create(body)       { return request('POST', '/api/suppliers', { body }); },
        update(id, body)   { return request('PUT',  `/api/suppliers/${id}`, { body }); }
    },

    parts: {
        list()             { return request('GET', '/api/parts'); },
        get(id)            { return request('GET', `/api/parts/${id}`); }
    },

    orders: {
        list(query)        { return request('GET',  '/api/orders', { query }); },
        get(id)            { return request('GET',  `/api/orders/${id}`); },
        create(body)       { return request('POST', '/api/orders', { body }); },
        update(id, body)   { return request('PUT',  `/api/orders/${id}`, { body }); },
        approve(id)        { return request('POST', `/api/orders/${id}/approve`); }
    },

    shipments: {
        list(query)        { return request('GET', '/api/shipments', { query }); },
        get(id)            { return request('GET', `/api/shipments/${id}`); }
    },

    deliveries: {
        list(query)        { return request('GET', '/api/delivered-items', { query }); },
        trace(id)          { return request('GET', `/api/delivered-items/${id}/trace`); }
    },

    qc: {
        list(query)        { return request('GET',  '/api/qc/reports', { query }); },
        get(id)            { return request('GET',  `/api/qc/reports/${id}`); },
        create(body)       { return request('POST', '/api/qc/reports', { body }); },
        update(id, body)   { return request('PUT',  `/api/qc/reports/${id}`, { body }); }
    },

    certifications: {
        list(query)        { return request('GET',  '/api/certifications', { query }); },
        get(id)            { return request('GET',  `/api/certifications/${id}`); },
        create(body)       { return request('POST', '/api/certifications', { body }); },
        approve(id)        { return request('POST', `/api/certifications/${id}/approve`); }
    },

    iot: {
        devices()          { return request('GET', '/api/iot/devices'); },
        device(id)         { return request('GET', `/api/iot/devices/${id}`); },
        readings(query)    { return request('GET', '/api/iot/readings', { query }); },
        ingest(body)       { return request('POST','/api/iot/readings', { body }); }
    },

    audit: {
        list(query)        { return request('GET',  '/api/audit-logs', { query }); },
        flag(body)         { return request('POST', '/api/audit-logs/flag', { body }); }
    },

    users: {
        list()             { return request('GET', '/api/users'); },
        get(id)            { return request('GET', `/api/users/${id}`); }
    },

    dashboard: {
        supplierPerformance() { return request('GET', '/api/dashboard/supplier-performance'); },
        qcPassRate()          { return request('GET', '/api/dashboard/qc-pass-rate'); },
        orderPipeline()       { return request('GET', '/api/dashboard/order-pipeline'); },
        recentActivity(limit) { return request('GET', '/api/dashboard/recent-activity', { query: { limit } }); },
        iotOverview()         { return request('GET', '/api/dashboard/iot-overview'); }
    }
};
