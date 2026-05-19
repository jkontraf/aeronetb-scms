// =========================================================================
// AeroNetB Dashboard — js/app.js
// =========================================================================
// Bootstraps the page: validates the session, paints the header, builds
// the tab nav based on what the user is allowed to see, and mounts the
// active view.
// =========================================================================

// All available tabs and the permissions/roles that gate each one.
// The order here is the display order.
const TABS = [
    // tab-id        title              perms (user needs ANY)        view module global
    { id: 'manager',     title: 'Operations',     perms: ['ORDER_APPROVE', 'AUDIT_READ'],         view: 'managerView'     },
    { id: 'procurement', title: 'Procurement',    perms: ['SUPPLIER_WRITE', 'ORDER_WRITE'],       view: 'procurementView' },
    { id: 'quality',     title: 'Quality',        perms: ['QC_WRITE', 'CERT_WRITE'],              view: 'qualityView'     },
    { id: 'engineer',    title: 'Equipment & IoT', perms: ['IOT_READ', 'EQUIPMENT_READ'],         view: 'engineerView'    },
    { id: 'auditor',     title: 'Audit & Trace',  perms: ['AUDIT_READ'],                          view: 'auditorView'     }
];

const app = (() => {
    let activeTabId = null;
    let activeCleanup = null;

    const $tabnav = document.getElementById('tabnav');
    const $main   = document.getElementById('main');

    function buildTabs(user) {
        $tabnav.innerHTML = '';
        const allowed = TABS.filter(t => t.perms.some(p => user.permissions.includes(p)));
        if (allowed.length === 0) {
            $main.innerHTML = `
                <div class="card" style="max-width: 480px; margin: 80px auto;">
                    <h3>No accessible views</h3>
                    <p class="muted">Your account has no permissions that match any dashboard tab.
                       Contact your administrator.</p>
                </div>`;
            return;
        }

        allowed.forEach(tab => {
            const b = document.createElement('button');
            b.textContent = tab.title;
            b.dataset.tab = tab.id;
            b.addEventListener('click', () => switchTab(tab.id));
            $tabnav.appendChild(b);
        });

        // Default: pick the highest-priority tab the user has.
        // (Manager > Procurement > Quality > Engineer > Auditor.)
        switchTab(allowed[0].id);
    }

    function switchTab(tabId) {
        if (tabId === activeTabId) return;

        // Tear down previous view if it had a cleanup hook
        // (e.g. stop the engineer polling timer).
        if (typeof activeCleanup === 'function') {
            try { activeCleanup(); } catch (e) { console.error('view cleanup error', e); }
            activeCleanup = null;
        }

        activeTabId = tabId;
        $tabnav.querySelectorAll('button').forEach(b => {
            b.classList.toggle('active', b.dataset.tab === tabId);
        });

        const tab = TABS.find(t => t.id === tabId);
        if (!tab) return;

        const viewModule = window[tab.view];
        if (!viewModule || typeof viewModule.render !== 'function') {
            $main.innerHTML = `<div class="card">View "${tab.id}" not found.</div>`;
            return;
        }

        // Each view's render() may return a cleanup function.
        $main.innerHTML = '';
        try {
            const result = viewModule.render($main);
            if (typeof result === 'function') activeCleanup = result;
        } catch (err) {
            console.error(err);
            $main.innerHTML = `<div class="card">Failed to render view: ${err.message}</div>`;
        }
    }


    // ---------------------------------------------------------------------
    // Boot
    // ---------------------------------------------------------------------
    async function boot() {
        if (!auth.getToken() || !auth.getUser()) {
            location.href = 'login.html';
            return;
        }

        // Validate the session against the server. Catches stale tokens
        // and renews the user payload (in case roles changed since login).
        let me;
        try {
            const r = await api.auth.me();
            me = r.user;
            auth.setSession(auth.getToken(), me);
        } catch (err) {
            // api.js redirects on 401; only other errors land here.
            console.error('boot /me failed:', err);
            // Fall back to cached user if server is briefly unreachable.
            me = auth.getUser();
            if (!me) {
                location.href = 'login.html';
                return;
            }
        }

        // Paint header
        document.getElementById('userName').textContent = me.fullName || me.email;
        document.getElementById('userRole').textContent = (me.roles || []).join(' · ') || 'No roles';

        document.getElementById('logoutBtn').addEventListener('click', () => {
            if (confirm('Sign out?')) auth.logout();
        });

        // Reveal the shell
        document.getElementById('app').hidden = false;

        // Wait for Chart.js (deferred load) before any view that needs it.
        await waitForChart();

        buildTabs(me);
    }

    function waitForChart(timeoutMs = 3000) {
        return new Promise(resolve => {
            const start = Date.now();
            (function poll() {
                if (window.Chart) return resolve();
                if (Date.now() - start > timeoutMs) {
                    console.warn('Chart.js did not load in time — charts will be blank.');
                    return resolve();
                }
                setTimeout(poll, 50);
            })();
        });
    }

    return { boot, switchTab };
})();


// ---------------------------------------------------------------------------
// Shared UI helpers exported on window.ui for the view files.
// ---------------------------------------------------------------------------
window.ui = (() => {
    function toast(message, type = 'ok', ttl = 3500) {
        const el = document.createElement('div');
        el.className = `toast ${type}`;
        el.textContent = message;
        document.getElementById('toasts').appendChild(el);
        setTimeout(() => {
            el.style.transition = 'opacity 200ms';
            el.style.opacity = '0';
            setTimeout(() => el.remove(), 200);
        }, ttl);
    }

    function showModal({ title, body, footer }) {
        const mount = document.getElementById('modalMount');
        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay';
        overlay.innerHTML = `
            <div class="modal">
                <div class="modal-head">
                    <h3>${escapeHtml(title)}</h3>
                    <button class="btn-text" data-close>×</button>
                </div>
                <div class="modal-body"></div>
                <div class="modal-foot"></div>
            </div>`;
        overlay.querySelector('.modal-body').append(typeof body === 'string' ? document.createTextNode(body) : body);
        if (footer) overlay.querySelector('.modal-foot').append(footer);
        mount.appendChild(overlay);

        function close() { overlay.remove(); }
        overlay.querySelector('[data-close]').addEventListener('click', close);
        overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
        return { close, el: overlay };
    }

    function escapeHtml(s) {
        if (s === null || s === undefined) return '';
        return String(s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    function fmtDate(s) {
        if (!s) return '—';
        const d = new Date(s);
        if (Number.isNaN(d.getTime())) return s;
        return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
    }
    function fmtDateOnly(s) {
        if (!s) return '—';
        const d = new Date(s);
        if (Number.isNaN(d.getTime())) return s;
        return d.toLocaleDateString(undefined, { dateStyle: 'medium' });
    }
    function fmtNumber(n, opts = {}) {
        if (n === null || n === undefined || n === '') return '—';
        const num = Number(n);
        if (Number.isNaN(num)) return n;
        return num.toLocaleString(undefined, opts);
    }
    function fmtCurrency(n) {
        return fmtNumber(n, { style: 'currency', currency: 'GBP', maximumFractionDigits: 0 });
    }

    function statusBadge(status) {
        if (!status) return '<span class="badge mute">—</span>';
        const u = status.toUpperCase();
        const className =
            ['APPROVED','COMPLETED','DELIVERED','CERTIFIED','SUCCESS','ACTIVE','PASS'].includes(u) ? 'ok' :
            ['PLACED','CONFIRMED','DRAFT','SUBMITTED','PENDING','IN_TRANSIT','INFO'].includes(u) ? 'info' :
            ['DISPATCHED','CUSTOMS','WARNING'].includes(u) ? 'warn' :
            ['REJECTED','CANCELLED','EXPIRED','SUSPENDED','LOST','FAILURE','DENIED','CRITICAL','FAIL'].includes(u) ? 'bad' :
            'mute';
        return `<span class="badge ${className}">${escapeHtml(u)}</span>`;
    }

    function loading(text = 'Loading') {
        const el = document.createElement('div');
        el.className = 'card';
        el.innerHTML = `<div class="row"><span class="dot live"></span><span class="muted">${escapeHtml(text)}…</span></div>`;
        return el;
    }

    function errorCard(err) {
        const el = document.createElement('div');
        el.className = 'card';
        el.innerHTML = `
            <h3 style="color:var(--status-bad)">Failed to load</h3>
            <p class="mono-small">${escapeHtml(err.message || err)}</p>`;
        return el;
    }

    return {
        toast, showModal, escapeHtml,
        fmtDate, fmtDateOnly, fmtNumber, fmtCurrency,
        statusBadge, loading, errorCard
    };
})();


// Boot the app once the DOM is ready.
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => app.boot());
} else {
    app.boot();
}
