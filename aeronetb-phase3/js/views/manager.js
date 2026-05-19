// =========================================================================
// AeroNetB Dashboard — js/views/manager.js
// =========================================================================
// Supply Chain Manager view: KPIs, charts, pending approval queue.
// Used by anyone with ORDER_APPROVE or AUDIT_READ.
// =========================================================================

window.managerView = (() => {

    async function render(root) {
        // Build the static skeleton first, then fetch and fill in.
        root.innerHTML = `
            <div class="section-head">
                <div>
                    <h2>Operations Overview</h2>
                    <p>Live KPIs across procurement, quality, and shipments.</p>
                </div>
                <div class="meta">Updated <span id="updatedAt">just now</span></div>
            </div>

            <div class="grid grid-4 mb24" id="kpis">
                ${kpiCardHTML('Active Suppliers',    'suppliers')}
                ${kpiCardHTML('Open Orders',         'openOrders')}
                ${kpiCardHTML('Pending QC',          'pendingQC')}
                ${kpiCardHTML('Sealed Certifications', 'sealedCerts')}
            </div>

            <div class="grid grid-2 mb24">
                <div class="card">
                    <div class="card-head">
                        <h3>Order pipeline</h3>
                        <span class="sub">by status</span>
                    </div>
                    <div class="chart-wrap"><canvas id="pipelineChart"></canvas></div>
                </div>
                <div class="card">
                    <div class="card-head">
                        <h3>Supplier on-time delivery</h3>
                        <span class="sub">% on or before desired date</span>
                    </div>
                    <div class="chart-wrap"><canvas id="supplierChart"></canvas></div>
                </div>
            </div>

            <div class="card">
                <div class="card-head">
                    <h3>Awaiting approval</h3>
                    <span class="sub">PLACED → CONFIRMED</span>
                </div>
                <div id="approvalQueue"><div class="loading"></div></div>
            </div>
        `;

        try {
            await loadAll(root);
        } catch (err) {
            root.appendChild(ui.errorCard(err));
        }
    }

    function kpiCardHTML(label, valueId) {
        return `
            <div class="kpi">
                <div class="kpi-label">${label}</div>
                <div class="kpi-value" id="kpi-${valueId}">—</div>
                <div class="kpi-sub" id="kpi-${valueId}-sub"></div>
            </div>
        `;
    }

    async function loadAll(root) {
        // Fire all dashboard queries in parallel for speed.
        const [pipeline, supplierPerf, qcRates, suppliers, qcList, certs] = await Promise.all([
            api.dashboard.orderPipeline(),
            api.dashboard.supplierPerformance(),
            api.dashboard.qcPassRate().catch(() => ({ rows: [] })),
            api.suppliers.list().catch(() => ({ suppliers: [] })),
            api.qc.list().catch(() => ({ reports: [] })),
            api.certifications.list().catch(() => ({ certifications: [] }))
        ]);

        // --- KPIs ---
        const activeSuppliers = suppliers.suppliers.filter(s => s.accreditation_status === 'CERTIFIED').length;
        const openStatuses = ['PLACED','CONFIRMED','DISPATCHED'];
        const openOrders = pipeline.rows.filter(r => openStatuses.includes(r.status)).reduce((s, r) => s + Number(r.order_count), 0);
        const pendingQC  = qcList.reports.filter(r => r.current_status === 'SUBMITTED' || r.current_status === 'DRAFT').length;
        const sealedCerts = certs.certifications.filter(c => c.is_immutable).length;

        document.getElementById('kpi-suppliers').textContent  = activeSuppliers;
        document.getElementById('kpi-openOrders').textContent = openOrders;
        document.getElementById('kpi-pendingQC').textContent  = pendingQC;
        document.getElementById('kpi-sealedCerts').textContent = sealedCerts;

        document.getElementById('kpi-suppliers-sub').innerHTML  = `of ${suppliers.suppliers.length} total`;
        document.getElementById('kpi-openOrders-sub').innerHTML = `<span class="dot live"></span>across ${openStatuses.length} states`;
        document.getElementById('kpi-pendingQC-sub').innerHTML  = pendingQC > 0
            ? `<span style="color:var(--status-warn)">awaiting review</span>` : 'all caught up';
        document.getElementById('kpi-sealedCerts-sub').innerHTML = `<span class="dot"></span>NFR2 immutable`;

        // --- Pipeline chart (horizontal bar) ---
        const pipelineLabels = pipeline.rows.map(r => r.status);
        const pipelineCounts = pipeline.rows.map(r => Number(r.order_count));
        const pipelineColors = pipeline.rows.map(r => statusColor(r.status));

        if (window.Chart) {
            new Chart(document.getElementById('pipelineChart').getContext('2d'), {
                type: 'bar',
                data: {
                    labels: pipelineLabels,
                    datasets: [{
                        data: pipelineCounts,
                        backgroundColor: pipelineColors,
                        borderRadius: 2,
                        borderWidth: 0
                    }]
                },
                options: chartBase({ indexAxis: 'y', legend: false })
            });

            // --- Supplier performance chart ---
            const perfRows = supplierPerf.rows.filter(r => r.on_time_rate_pct !== null).slice(0, 8);
            new Chart(document.getElementById('supplierChart').getContext('2d'), {
                type: 'bar',
                data: {
                    labels: perfRows.map(r => truncate(r.business_name, 18)),
                    datasets: [{
                        data: perfRows.map(r => Number(r.on_time_rate_pct)),
                        backgroundColor: perfRows.map(r => Number(r.on_time_rate_pct) >= 90 ? 'rgb(21, 128, 61)' :
                                                          Number(r.on_time_rate_pct) >= 75 ? 'rgb(217, 119, 6)' :
                                                          'rgb(185, 28, 28)'),
                        borderRadius: 2,
                        borderWidth: 0
                    }]
                },
                options: chartBase({
                    legend: false,
                    yMax: 100,
                    yLabel: '%'
                })
            });
        }

        // --- Approval queue ---
        await renderApprovalQueue();
        document.getElementById('updatedAt').textContent = ui.fmtDate(new Date()).replace(/^.*?,\s*/, '');
    }

    async function renderApprovalQueue() {
        const container = document.getElementById('approvalQueue');
        const r = await api.orders.list({ status: 'PLACED' });
        const orders = r.orders;
        const canApprove = auth.can('ORDER_APPROVE');

        if (orders.length === 0) {
            container.innerHTML = '<p class="muted">No orders awaiting approval.</p>';
            return;
        }

        container.innerHTML = `
            <div class="scrollx"><table class="t">
                <thead><tr>
                    <th>Order #</th><th>Supplier</th><th>Ordered</th><th>Wanted by</th>
                    <th class="num">Lines</th><th class="num">Value</th><th class="actions">Action</th>
                </tr></thead>
                <tbody>
                    ${orders.map(o => `
                        <tr>
                            <td class="mono">#${o.order_id}</td>
                            <td>${ui.escapeHtml(o.supplier_name)}</td>
                            <td class="mono">${ui.fmtDateOnly(o.order_date)}</td>
                            <td class="mono">${ui.fmtDateOnly(o.desired_delivery_date)}</td>
                            <td class="num mono">${o.line_count}</td>
                            <td class="num mono">${ui.fmtCurrency(o.total_value)}</td>
                            <td class="actions">
                                ${canApprove
                                    ? `<button class="btn small primary" data-approve="${o.order_id}">Approve</button>`
                                    : `<span class="badge mute">view only</span>`}
                            </td>
                        </tr>
                    `).join('')}
                </tbody>
            </table></div>`;

        container.querySelectorAll('[data-approve]').forEach(btn => {
            btn.addEventListener('click', async () => {
                const id = btn.dataset.approve;
                btn.disabled = true;
                btn.textContent = 'Approving…';
                try {
                    await api.orders.approve(id);
                    ui.toast(`Order #${id} approved`, 'ok');
                    await renderApprovalQueue();
                } catch (err) {
                    ui.toast(err.message, 'bad');
                    btn.disabled = false;
                    btn.textContent = 'Approve';
                }
            });
        });
    }

    function statusColor(s) {
        return {
            PLACED:     'rgb(30, 90, 138)',
            CONFIRMED:  'rgb(15, 59, 107)',
            DISPATCHED: 'rgb(217, 119, 6)',
            DELIVERED:  'rgb(21, 128, 61)',
            COMPLETED:  'rgb(21, 128, 61)',
            CANCELLED:  'rgb(185, 28, 28)'
        }[s] || 'rgb(107, 114, 128)';
    }

    function truncate(s, n) {
        return s.length > n ? s.substring(0, n - 1) + '…' : s;
    }

    /** Common Chart.js options */
    function chartBase({ indexAxis = 'x', legend = true, yMax, yLabel } = {}) {
        return {
            responsive: true,
            maintainAspectRatio: false,
            indexAxis,
            plugins: {
                legend: { display: legend, position: 'bottom' },
                tooltip: { backgroundColor: '#0A0E1A', padding: 10, titleFont: { family: 'JetBrains Mono' }, bodyFont: { family: 'JetBrains Mono' } }
            },
            scales: {
                x: {
                    grid: { color: '#E6E4DE', drawBorder: false },
                    ticks: { font: { family: 'JetBrains Mono', size: 10 }, color: '#7A8499' },
                    max: indexAxis === 'x' ? undefined : yMax
                },
                y: {
                    grid: { color: '#E6E4DE', drawBorder: false },
                    ticks: { font: { family: 'JetBrains Mono', size: 10 }, color: '#7A8499' },
                    max: indexAxis === 'y' ? undefined : yMax,
                    title: yLabel ? { display: true, text: yLabel, color: '#7A8499', font: { family: 'JetBrains Mono', size: 10 } } : undefined
                }
            }
        };
    }

    return { render };
})();
