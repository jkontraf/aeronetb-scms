// =========================================================================
// AeroNetB Dashboard — js/views/quality.js
// =========================================================================
// Quality Inspector view: QC reports (relational + document hybrid) and
// certifications. Used by anyone with QC_WRITE or CERT_WRITE.
// =========================================================================

window.qualityView = (() => {

    async function render(root) {
        root.innerHTML = `
            <div class="section-head">
                <div>
                    <h2>Quality Control</h2>
                    <p>QC reports and certifications. Each report writes a relational header in PostgreSQL and a flexible payload in MongoDB.</p>
                </div>
                <div class="row">
                    <button class="btn primary" id="newQCBtn">+ New QC report</button>
                </div>
            </div>

            <div class="card mb24">
                <div class="card-head">
                    <h3>QC reports</h3>
                    <span class="sub">click a row to view payload</span>
                </div>
                <div id="qcBox"><div class="loading"></div></div>
            </div>

            <div class="card">
                <div class="card-head">
                    <h3>Certifications</h3>
                    <span class="sub">sealed certifications are immutable (NFR2)</span>
                </div>
                <div id="certBox"><div class="loading"></div></div>
            </div>
        `;

        document.getElementById('newQCBtn').addEventListener('click', openQCModal);

        await Promise.all([renderQC(), renderCerts()]);
    }


    // ---------------------------------------------------------------------
    // QC report list (Postgres headers)
    // ---------------------------------------------------------------------
    async function renderQC() {
        const box = document.getElementById('qcBox');
        try {
            const r = await api.qc.list();
            if (r.reports.length === 0) {
                box.innerHTML = '<p class="empty muted">No QC reports yet.</p>';
                return;
            }
            box.innerHTML = `
                <div class="scrollx"><table class="t">
                    <thead><tr>
                        <th>QC #</th><th>Type</th><th>Part</th><th>Serial</th>
                        <th>Status</th><th class="num">Ver.</th><th>Created</th><th class="actions"></th>
                    </tr></thead>
                    <tbody>
                        ${r.reports.map(q => `
                            <tr style="cursor:pointer" data-id="${q.qc_report_id}">
                                <td class="mono">#${q.qc_report_id}</td>
                                <td><span class="badge info">${ui.escapeHtml(q.report_type)}</span></td>
                                <td>${ui.escapeHtml(q.part_name || '')}</td>
                                <td class="mono tiny">${ui.escapeHtml(q.serial_number || '')}</td>
                                <td>${ui.statusBadge(q.current_status)}</td>
                                <td class="num mono">${q.latest_version}</td>
                                <td class="mono tiny">${ui.fmtDate(q.created_at)}</td>
                                <td class="actions">
                                    ${q.current_status === 'SUBMITTED' && auth.can('QC_APPROVE') ? `
                                        <button class="btn small primary" data-approve="${q.qc_report_id}">Approve</button>
                                        <button class="btn small" data-reject="${q.qc_report_id}">Reject</button>
                                    ` : ''}
                                </td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table></div>`;

            // Row click → open detail with Mongo payload
            box.querySelectorAll('tbody tr').forEach(tr => {
                tr.addEventListener('click', (e) => {
                    if (e.target.closest('button')) return;
                    openQCDetail(parseInt(tr.dataset.id, 10));
                });
            });

            box.querySelectorAll('[data-approve]').forEach(btn => {
                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    changeStatus(btn.dataset.approve, 'APPROVED');
                });
            });
            box.querySelectorAll('[data-reject]').forEach(btn => {
                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    changeStatus(btn.dataset.reject, 'REJECTED');
                });
            });

        } catch (err) {
            box.innerHTML = '';
            box.appendChild(ui.errorCard(err));
        }
    }

    async function changeStatus(id, status) {
        try {
            await api.qc.update(id, { status });
            ui.toast(`Report #${id} → ${status}`, 'ok');
            renderQC();
        } catch (err) {
            ui.toast(err.message, 'bad');
        }
    }


    // ---------------------------------------------------------------------
    // QC report detail modal — joins Postgres + Mongo
    // ---------------------------------------------------------------------
    async function openQCDetail(id) {
        const body = document.createElement('div');
        body.innerHTML = '<div class="loading"></div>';
        const modal = ui.showModal({ title: `QC Report #${id}`, body });

        try {
            const r = await api.qc.get(id);
            const measurementsHtml = r.payload?.results?.measurements ? `
                <div class="card-head" style="margin-top:18px"><h3>Measurements</h3></div>
                <table class="t"><thead><tr>
                    <th>Dimension</th><th class="num">Expected</th><th class="num">Actual</th><th class="num">Tolerance</th><th>Pass</th>
                </tr></thead><tbody>
                ${r.payload.results.measurements.map(m => `
                    <tr>
                        <td>${ui.escapeHtml(m.name)}</td>
                        <td class="num mono">${m.expected} ${ui.escapeHtml(m.unit || '')}</td>
                        <td class="num mono">${m.actual} ${ui.escapeHtml(m.unit || '')}</td>
                        <td class="num mono">±${m.tolerance}</td>
                        <td>${ui.statusBadge(m.pass ? 'PASS' : 'FAIL')}</td>
                    </tr>
                `).join('')}
                </tbody></table>` : '';

            const ndtHtml = r.payload?.results?.ndt ? `
                <div class="row" style="margin-top:14px"><span class="mono-small">NDT method:</span>
                    <strong class="mono">${ui.escapeHtml(r.payload.results.ndt.method)}</strong>
                    ${ui.statusBadge(r.payload.results.ndt.result)}</div>` : '';

            const envHtml = r.payload?.environmentalTest ? `
                <div class="card-head" style="margin-top:18px"><h3>Environmental test</h3></div>
                <div class="grid grid-2">
                    <div class="kpi"><div class="kpi-label">Temperature range</div>
                        <div class="kpi-value mono" style="font-size:18px">${r.payload.environmentalTest.temperatureRangeC.min}°C → ${r.payload.environmentalTest.temperatureRangeC.max}°C</div></div>
                    <div class="kpi"><div class="kpi-label">Humidity range</div>
                        <div class="kpi-value mono" style="font-size:18px">${r.payload.environmentalTest.humidityExposurePct.min}% → ${r.payload.environmentalTest.humidityExposurePct.max}%</div></div>
                </div>
                <p class="mono-small mt16">${ui.escapeHtml(r.payload.environmentalTest.notes || '')}</p>` : '';

            body.innerHTML = `
                <div class="row gap16 mb16">
                    <div>
                        <div class="mono-small">Status</div>
                        ${ui.statusBadge(r.report.current_status)}
                    </div>
                    <div>
                        <div class="mono-small">Mongo reference</div>
                        <code class="tiny">${ui.escapeHtml(r.report.mongo_report_ref || '—')}</code>
                    </div>
                    <div>
                        <div class="mono-small">Delivered item</div>
                        <strong>${ui.escapeHtml(r.report.serial_number || '')}</strong>
                    </div>
                </div>

                ${measurementsHtml}
                ${ndtHtml}
                ${envHtml}

                <div class="card-head" style="margin-top:18px"><h3>Version history</h3></div>
                <table class="t"><thead><tr>
                    <th class="num">Ver.</th><th>Created</th><th>Author</th><th>Summary</th>
                </tr></thead><tbody>
                    ${r.versions.map(v => `
                        <tr>
                            <td class="num mono">${v.version_no}</td>
                            <td class="mono tiny">${ui.fmtDate(v.created_at)}</td>
                            <td>${ui.escapeHtml(v.created_by_name)}</td>
                            <td class="muted tiny">${ui.escapeHtml(v.result_summary || '')}</td>
                        </tr>
                    `).join('')}
                </tbody></table>
            `;
        } catch (err) {
            body.innerHTML = '';
            body.appendChild(ui.errorCard(err));
        }
    }


    // ---------------------------------------------------------------------
    // New QC report modal — hybrid write
    // ---------------------------------------------------------------------
    async function openQCModal() {
        // Load delivered items so the inspector can pick one.
        let items;
        try {
            const r = await api.deliveries.list();
            items = r.deliveredItems;
        } catch (err) {
            ui.toast('Failed to load delivered items: ' + err.message, 'bad');
            return;
        }

        const body = document.createElement('div');
        body.innerHTML = `
            <div class="form-grid">
                <div class="field full">
                    <label>Delivered item *</label>
                    <select id="f-item">
                        <option value="">— select —</option>
                        ${items.map(i => `<option value="${i.delivered_item_id}">${ui.escapeHtml(i.serial_number)} · ${ui.escapeHtml(i.part_name)}</option>`).join('')}
                    </select>
                </div>
                <div class="field">
                    <label>Report type *</label>
                    <select id="f-type">
                        <option value="DIMENSIONAL_NDT">Dimensional + NDT</option>
                        <option value="ENVIRONMENTAL">Environmental</option>
                    </select>
                </div>
                <div class="field">
                    <label>Overall outcome</label>
                    <select id="f-outcome">
                        <option value="PASS">Pass</option>
                        <option value="FAIL">Fail</option>
                    </select>
                </div>
                <div class="field full">
                    <label>Visual inspection notes</label>
                    <textarea id="f-notes" placeholder="Surface finish good, no visible defects."></textarea>
                </div>
                <div class="field full" id="dim-section">
                    <label>Measurements (JSON array)</label>
                    <textarea id="f-measurements" placeholder='[{"name":"Length","expected":1200,"actual":1199.98,"unit":"mm","tolerance":0.05,"pass":true}]'>[
  {"name":"Length","expected":1200.0,"actual":1199.98,"unit":"mm","tolerance":0.05,"pass":true},
  {"name":"Width","expected":800.0,"actual":800.02,"unit":"mm","tolerance":0.05,"pass":true}
]</textarea>
                </div>
                <div class="field full hidden" id="env-section">
                    <label>Environmental test (JSON)</label>
                    <textarea id="f-env">{
  "temperatureRangeC": {"min": -40, "max": 85},
  "humidityExposurePct": {"min": 5, "max": 95},
  "durationHours": 240,
  "notes": "Cycled per RTCA DO-160G Section 4."
}</textarea>
                </div>
            </div>
            <p class="mono-small mt16" style="background:var(--status-info-bg);padding:8px 12px;border-radius:2px">
                On submit, the system writes a header row to <code>qc_reports</code> in PostgreSQL and a payload document to the matching MongoDB collection.
                Both writes are linked by the Mongo <code>_id</code>.
            </p>
        `;

        const footer = document.createElement('div');
        footer.innerHTML = `
            <button class="btn ghost" data-cancel>Cancel</button>
            <button class="btn primary" data-submit>Submit report</button>
        `;
        const modal = ui.showModal({ title: 'New QC report (hybrid write)', body, footer });

        // Toggle the dimensional vs environmental sections.
        body.querySelector('#f-type').addEventListener('change', (e) => {
            const isEnv = e.target.value === 'ENVIRONMENTAL';
            body.querySelector('#dim-section').classList.toggle('hidden', isEnv);
            body.querySelector('#env-section').classList.toggle('hidden', !isEnv);
        });

        footer.querySelector('[data-cancel]').addEventListener('click', modal.close);
        footer.querySelector('[data-submit]').addEventListener('click', async () => {
            const deliveredItemId = parseInt(body.querySelector('#f-item').value, 10);
            const reportType = body.querySelector('#f-type').value;
            const outcome = body.querySelector('#f-outcome').value;
            const notes = body.querySelector('#f-notes').value.trim();
            if (!deliveredItemId) { ui.toast('Select a delivered item', 'bad'); return; }

            let payload = {};
            try {
                if (reportType === 'ENVIRONMENTAL') {
                    const env = JSON.parse(body.querySelector('#f-env').value);
                    payload = {
                        environmentalTest: { outcome, ...env }
                    };
                } else {
                    const measurements = JSON.parse(body.querySelector('#f-measurements').value);
                    payload = {
                        results: {
                            visualInspection: { outcome, notes: notes || 'No notes provided.' },
                            dimensionalTolerance: { result: outcome, deviationMm: 0.0 },
                            measurements,
                            ndt: { method: 'ULTRASONIC', result: outcome, defectsFound: [] }
                        }
                    };
                }
            } catch (err) {
                ui.toast('JSON payload is not valid: ' + err.message, 'bad');
                return;
            }

            try {
                const r = await api.qc.create({ deliveredItemId, reportType, payload });
                ui.toast(`QC #${r.report.qc_report_id} created. Mongo _id: ${r.mongoId.substring(0,8)}…`, 'ok', 5000);
                modal.close();
                await renderQC();
            } catch (err) {
                ui.toast('Hybrid write failed: ' + err.message, 'bad');
            }
        });
    }


    // ---------------------------------------------------------------------
    // Certifications list
    // ---------------------------------------------------------------------
    async function renderCerts() {
        const box = document.getElementById('certBox');
        try {
            const r = await api.certifications.list();
            if (r.certifications.length === 0) {
                box.innerHTML = '<p class="empty muted">No certifications issued.</p>';
                return;
            }
            const canApprove = auth.can('CERT_APPROVE');
            box.innerHTML = `
                <div class="scrollx"><table class="t">
                    <thead><tr>
                        <th>Cert #</th><th>Serial</th><th>Issued</th><th>Approved by</th>
                        <th>Status</th><th class="actions"></th>
                    </tr></thead>
                    <tbody>
                        ${r.certifications.map(c => `
                            <tr>
                                <td class="mono">#${c.certification_id}</td>
                                <td class="mono tiny">${ui.escapeHtml(c.serial_number)}</td>
                                <td class="mono tiny">${ui.fmtDate(c.issued_at)}</td>
                                <td class="tiny">${ui.escapeHtml(c.approved_by_name || '—')}<br><span class="mono-small">${c.approved_at ? ui.fmtDate(c.approved_at) : ''}</span></td>
                                <td>
                                    ${c.is_immutable
                                        ? '<span class="badge ok"><span class="dot" style="background:var(--status-ok)"></span> Sealed</span>'
                                        : '<span class="badge warn">Draft</span>'}
                                </td>
                                <td class="actions">
                                    ${!c.is_immutable && canApprove
                                        ? `<button class="btn small primary" data-seal="${c.certification_id}">Approve &amp; seal</button>`
                                        : c.is_immutable ? '<span class="mono-small">NFR2</span>' : ''}
                                </td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table></div>`;

            box.querySelectorAll('[data-seal]').forEach(btn => {
                btn.addEventListener('click', async () => {
                    if (!confirm('Seal this certification? Once sealed it becomes immutable and cannot be modified.')) return;
                    btn.disabled = true; btn.textContent = 'Sealing…';
                    try {
                        await api.certifications.approve(btn.dataset.seal);
                        ui.toast(`Cert #${btn.dataset.seal} sealed (NFR2 enforced)`, 'ok');
                        await renderCerts();
                    } catch (err) {
                        ui.toast(err.message, 'bad');
                        btn.disabled = false;
                        btn.textContent = 'Approve & seal';
                    }
                });
            });
        } catch (err) {
            box.innerHTML = '';
            box.appendChild(ui.errorCard(err));
        }
    }


    return { render };
})();
