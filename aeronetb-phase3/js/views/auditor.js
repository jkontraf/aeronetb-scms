// =========================================================================
// AeroNetB Dashboard — js/views/auditor.js
// =========================================================================
// Auditor view: cross-cutting read access, traceability lookup, audit
// log filtering, non-compliance flagging.
// Used by anyone with AUDIT_READ.
// =========================================================================

window.auditorView = (() => {

    async function render(root) {
        root.innerHTML = `
            <div class="section-head">
                <div>
                    <h2>Audit &amp; Traceability</h2>
                    <p>Cross-cutting read access. Investigate any delivered item end-to-end and review all system actions.</p>
                </div>
            </div>

            <div class="grid grid-2 mb24">
                <div class="card">
                    <div class="card-head">
                        <h3>Trace by serial number</h3>
                        <span class="sub">FR6 end-to-end</span>
                    </div>
                    <div class="row" style="gap:8px">
                        <input id="serialInput" placeholder="e.g. SN-FP-A-2026-00001" style="flex:1;height:36px;padding:0 10px;border:1px solid var(--border-medium);font-family:var(--ff-mono);font-size:12px">
                        <button class="btn primary" id="traceBtn">Trace</button>
                    </div>
                    <div id="traceResult" class="mt16"></div>
                </div>

                <div class="card">
                    <div class="card-head">
                        <h3>Flag non-compliance</h3>
                        <span class="sub">COMPLIANCE_FLAG</span>
                    </div>
                    <div class="form-grid">
                        <div class="field">
                            <label>Entity type</label>
                            <select id="flag-entity">
                                <option>PurchaseOrder</option><option>Shipment</option>
                                <option>QCReport</option><option>Certification</option>
                                <option>Supplier</option><option>DeliveredItem</option>
                            </select>
                        </div>
                        <div class="field">
                            <label>Entity ID</label>
                            <input id="flag-id" type="number" min="1">
                        </div>
                        <div class="field full">
                            <label>Reason</label>
                            <textarea id="flag-reason" placeholder="Describe the non-compliance."></textarea>
                        </div>
                    </div>
                    <button class="btn danger mt16" id="flagBtn" ${auth.can('COMPLIANCE_FLAG') ? '' : 'disabled'}>Submit flag</button>
                    ${!auth.can('COMPLIANCE_FLAG') ? '<p class="mono-small mt16">Sign in as an auditor to flag.</p>' : ''}
                </div>
            </div>

            <div class="card mb24">
                <div class="card-head">
                    <h3>Recent activity</h3>
                    <span class="sub" id="activitySub">last 20</span>
                </div>
                <div id="activityBox"><div class="loading"></div></div>
            </div>

            <div class="card">
                <div class="card-head">
                    <h3>Audit log</h3>
                    <span class="sub">filter and inspect</span>
                </div>
                <div class="form-grid mb16" style="grid-template-columns: repeat(4, 1fr)">
                    <div class="field">
                        <label>Action</label>
                        <select id="filter-action">
                            <option value="">any</option>
                            <option>LOGIN</option><option>CREATE</option><option>UPDATE</option>
                            <option>APPROVE</option><option>REJECT</option><option>DELETE</option>
                            <option>FLAG</option><option>INGEST</option>
                        </select>
                    </div>
                    <div class="field">
                        <label>Outcome</label>
                        <select id="filter-outcome">
                            <option value="">any</option>
                            <option>SUCCESS</option><option>FAILURE</option><option>DENIED</option>
                        </select>
                    </div>
                    <div class="field">
                        <label>Hours back</label>
                        <input id="filter-hours" type="number" min="1" value="24">
                    </div>
                    <div class="field" style="justify-content:flex-end">
                        <button class="btn" id="filter-go" style="margin-top:auto">Apply filter</button>
                    </div>
                </div>
                <div id="auditBox"><div class="loading"></div></div>
            </div>
        `;

        document.getElementById('traceBtn').addEventListener('click', doTrace);
        document.getElementById('serialInput').addEventListener('keydown', (e) => {
            if (e.key === 'Enter') doTrace();
        });
        document.getElementById('flagBtn').addEventListener('click', doFlag);
        document.getElementById('filter-go').addEventListener('click', () => loadAudit());

        await Promise.all([loadActivity(), loadAudit()]);
    }


    // ---------------------------------------------------------------------
    // Traceability lookup
    // ---------------------------------------------------------------------
    async function doTrace() {
        const serial = document.getElementById('serialInput').value.trim();
        const box = document.getElementById('traceResult');
        if (!serial) {
            box.innerHTML = '<p class="muted">Enter a serial number.</p>';
            return;
        }
        box.innerHTML = '<div class="loading"></div>';

        try {
            const listing = await api.deliveries.list({ serialNumber: serial });
            if (!listing.deliveredItems || listing.deliveredItems.length === 0) {
                box.innerHTML = `<p class="muted">No delivered item with serial <code>${ui.escapeHtml(serial)}</code>.</p>`;
                return;
            }
            const item = listing.deliveredItems[0];
            const trace = await api.deliveries.trace(item.delivered_item_id);

            const sealedCerts = trace.certifications.filter(c => c.is_immutable).length;
            box.innerHTML = `
                <div class="trace-tree">
                    <div class="row" style="gap:8px;margin-bottom:8px">
                        <strong>${ui.escapeHtml(trace.deliveredItem.serial_number)}</strong>
                        ${ui.statusBadge(trace.deliveredItem.order_status)}
                    </div>

                    <div class="branch">
                        <div><span class="node-label">Part</span> ${ui.escapeHtml(trace.deliveredItem.part_name)} <span class="muted">/ ${ui.escapeHtml(trace.deliveredItem.part_category)}</span></div>
                        <div><span class="node-label">Supplier</span> ${ui.escapeHtml(trace.deliveredItem.supplier_name)}</div>
                        <div><span class="node-label">Order</span> #${trace.deliveredItem.order_id} of ${ui.fmtDateOnly(trace.deliveredItem.order_date)}</div>
                        <div><span class="node-label">Shipment</span> ${ui.escapeHtml(trace.deliveredItem.tracking_number)} via ${ui.escapeHtml(trace.deliveredItem.port_of_entry || '—')}</div>

                        <div class="mt16"><span class="node-label">Material batches (${trace.materials.length})</span></div>
                        <div class="branch">
                            ${trace.materials.length === 0 ? '<span class="muted">none recorded</span>' :
                              trace.materials.map(m => `<div>· ${ui.escapeHtml(m.material_type)} (origin: ${ui.escapeHtml(m.origin_supplier_name)})</div>`).join('')}
                        </div>

                        <div class="mt16"><span class="node-label">QC reports (${trace.qcReports.length})</span></div>
                        <div class="branch">
                            ${trace.qcReports.length === 0 ? '<span class="muted">none</span>' :
                              trace.qcReports.map(q => `<div>· #${q.qc_report_id} · ${ui.escapeHtml(q.report_type)} · ${ui.statusBadge(q.current_status)} <span class="muted">(v${q.latest_version})</span></div>`).join('')}
                        </div>

                        <div class="mt16"><span class="node-label">Certifications (${trace.certifications.length})</span> · sealed: ${sealedCerts}</div>
                        <div class="branch">
                            ${trace.certifications.length === 0 ? '<span class="muted">none</span>' :
                              trace.certifications.map(c => `<div>· #${c.certification_id} · ${c.is_immutable ? '<span class="badge ok">SEALED</span> NFR2 immutable' : '<span class="badge warn">DRAFT</span>'}</div>`).join('')}
                        </div>
                    </div>
                </div>
            `;
        } catch (err) {
            box.innerHTML = '';
            box.appendChild(ui.errorCard(err));
        }
    }


    // ---------------------------------------------------------------------
    // Recent activity
    // ---------------------------------------------------------------------
    async function loadActivity() {
        const box = document.getElementById('activityBox');
        try {
            const r = await api.dashboard.recentActivity(20);
            if (r.rows.length === 0) {
                box.innerHTML = '<p class="muted">No recent activity.</p>';
                return;
            }
            box.innerHTML = `
                <div class="scrollx"><table class="t">
                    <thead><tr>
                        <th>When</th><th>Who</th><th>Action</th><th>Entity</th><th>Outcome</th>
                    </tr></thead>
                    <tbody>
                        ${r.rows.map(a => `
                            <tr>
                                <td class="mono tiny">${ui.fmtDate(a.timestamp)}</td>
                                <td>${ui.escapeHtml(a.emp_name || '—')}</td>
                                <td><span class="badge ${actionColor(a.action_type)}">${ui.escapeHtml(a.action_type)}</span></td>
                                <td class="tiny">${ui.escapeHtml(a.entity_type)} ${a.entity_id ? '#' + ui.escapeHtml(a.entity_id) : ''}</td>
                                <td>${ui.statusBadge(a.outcome)}</td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table></div>`;
        } catch (err) {
            box.innerHTML = '';
            box.appendChild(ui.errorCard(err));
        }
    }


    // ---------------------------------------------------------------------
    // Audit log (filterable)
    // ---------------------------------------------------------------------
    async function loadAudit() {
        const box = document.getElementById('auditBox');
        box.innerHTML = '<div class="loading"></div>';

        const action     = document.getElementById('filter-action').value;
        const outcome    = document.getElementById('filter-outcome').value;
        const sinceHours = document.getElementById('filter-hours').value;

        try {
            const r = await api.audit.list({ action, outcome, sinceHours, limit: 200 });
            if (r.logs.length === 0) {
                box.innerHTML = '<p class="muted">No matching entries.</p>';
                return;
            }
            box.innerHTML = `
                <div class="scrollx"><table class="t">
                    <thead><tr>
                        <th>ID</th><th>When</th><th>Who</th><th>Action</th><th>Entity</th>
                        <th>Outcome</th><th>IP</th>
                    </tr></thead>
                    <tbody>
                        ${r.logs.map(l => `
                            <tr>
                                <td class="mono tiny">#${l.audit_id}</td>
                                <td class="mono tiny">${ui.fmtDate(l.timestamp)}</td>
                                <td class="tiny">${ui.escapeHtml(l.emp_email || '—')}</td>
                                <td><span class="badge ${actionColor(l.action_type)}">${ui.escapeHtml(l.action_type)}</span></td>
                                <td class="tiny">${ui.escapeHtml(l.entity_type)} ${l.entity_id ? '#' + ui.escapeHtml(l.entity_id) : ''}</td>
                                <td>${ui.statusBadge(l.outcome)}</td>
                                <td class="mono tiny">${ui.escapeHtml(l.ip_address || '—')}</td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table></div>
                <p class="mono-small mt16">Showing ${r.logs.length} entries.</p>`;
        } catch (err) {
            box.innerHTML = '';
            box.appendChild(ui.errorCard(err));
        }
    }


    async function doFlag() {
        const entityType = document.getElementById('flag-entity').value;
        const entityId   = document.getElementById('flag-id').value;
        const reason     = document.getElementById('flag-reason').value.trim();
        if (!entityId || !reason) {
            ui.toast('Entity ID and reason are required', 'bad');
            return;
        }
        try {
            await api.audit.flag({ entityType, entityId, reason });
            ui.toast('Non-compliance flagged', 'ok');
            document.getElementById('flag-id').value = '';
            document.getElementById('flag-reason').value = '';
            loadActivity();
            loadAudit();
        } catch (err) {
            ui.toast(err.message, 'bad');
        }
    }


    function actionColor(a) {
        const u = (a || '').toUpperCase();
        if (['CREATE','INGEST'].includes(u)) return 'info';
        if (['APPROVE','LOGIN'].includes(u)) return 'ok';
        if (['UPDATE'].includes(u))          return 'mute';
        if (['REJECT','DELETE','FLAG'].includes(u)) return 'bad';
        return 'mute';
    }


    return { render };
})();
