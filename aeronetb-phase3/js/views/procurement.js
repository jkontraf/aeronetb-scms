// =========================================================================
// AeroNetB Dashboard — js/views/procurement.js
// =========================================================================
// Procurement Officer view: supplier management + order creation.
// Used by anyone with SUPPLIER_WRITE or ORDER_WRITE.
// =========================================================================

window.procurementView = (() => {

    async function render(root) {
        root.innerHTML = `
            <div class="section-head">
                <div>
                    <h2>Procurement</h2>
                    <p>Manage suppliers and place purchase orders.</p>
                </div>
                <div class="row">
                    <button class="btn" id="newSupplierBtn">+ New supplier</button>
                    <button class="btn primary" id="newOrderBtn">+ New order</button>
                </div>
            </div>

            <div class="card mb24">
                <div class="card-head">
                    <h3>Suppliers</h3>
                    <span class="sub" id="supplierCount">—</span>
                </div>
                <div id="suppliersBox"><div class="loading"></div></div>
            </div>

            <div class="card">
                <div class="card-head">
                    <h3>Recent purchase orders</h3>
                    <span class="sub">last 50</span>
                </div>
                <div id="ordersBox"><div class="loading"></div></div>
            </div>
        `;

        document.getElementById('newSupplierBtn').addEventListener('click', openSupplierModal);
        document.getElementById('newOrderBtn').addEventListener('click', openOrderModal);

        await Promise.all([renderSuppliers(), renderOrders()]);
    }

    // ---------------------------------------------------------------------
    // Suppliers table
    // ---------------------------------------------------------------------
    async function renderSuppliers() {
        const box = document.getElementById('suppliersBox');
        try {
            const r = await api.suppliers.list();
            document.getElementById('supplierCount').textContent = `${r.suppliers.length} total`;
            if (r.suppliers.length === 0) {
                box.innerHTML = '<p class="empty muted">No suppliers yet.</p>';
                return;
            }
            box.innerHTML = `
                <div class="scrollx"><table class="t">
                    <thead><tr>
                        <th>ID</th><th>Business name</th><th>Address</th><th>Contact</th><th>Accreditation</th>
                    </tr></thead>
                    <tbody>
                        ${r.suppliers.map(s => `
                            <tr>
                                <td class="mono">${s.supplier_id}</td>
                                <td><strong>${ui.escapeHtml(s.business_name)}</strong></td>
                                <td class="muted tiny">${ui.escapeHtml(s.address)}</td>
                                <td class="muted tiny">${ui.escapeHtml(s.contact_name || '—')}<br>${ui.escapeHtml(s.contact_email || '')}</td>
                                <td>${ui.statusBadge(s.accreditation_status)}</td>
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
    // Orders table
    // ---------------------------------------------------------------------
    async function renderOrders() {
        const box = document.getElementById('ordersBox');
        try {
            const r = await api.orders.list();
            if (r.orders.length === 0) {
                box.innerHTML = '<p class="empty muted">No orders placed yet.</p>';
                return;
            }
            box.innerHTML = `
                <div class="scrollx"><table class="t">
                    <thead><tr>
                        <th>Order #</th><th>Supplier</th><th>Ordered</th><th>Wanted by</th>
                        <th>Status</th><th class="num">Lines</th><th class="num">Value</th>
                    </tr></thead>
                    <tbody>
                        ${r.orders.map(o => `
                            <tr>
                                <td class="mono">#${o.order_id}</td>
                                <td>${ui.escapeHtml(o.supplier_name)}</td>
                                <td class="mono">${ui.fmtDateOnly(o.order_date)}</td>
                                <td class="mono">${ui.fmtDateOnly(o.desired_delivery_date)}</td>
                                <td>${ui.statusBadge(o.status)}</td>
                                <td class="num mono">${o.line_count}</td>
                                <td class="num mono">${ui.fmtCurrency(o.total_value)}</td>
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
    // New supplier modal
    // ---------------------------------------------------------------------
    function openSupplierModal() {
        const body = document.createElement('div');
        body.innerHTML = `
            <div class="form-grid">
                <div class="field full">
                    <label>Business name *</label>
                    <input id="f-name" required>
                </div>
                <div class="field full">
                    <label>Address *</label>
                    <input id="f-addr" required>
                </div>
                <div class="field">
                    <label>Contact name</label>
                    <input id="f-contact">
                </div>
                <div class="field">
                    <label>Contact email</label>
                    <input id="f-email" type="email">
                </div>
                <div class="field">
                    <label>Contact phone</label>
                    <input id="f-phone">
                </div>
                <div class="field">
                    <label>Accreditation status *</label>
                    <select id="f-status">
                        <option value="CERTIFIED">Certified</option>
                        <option value="PENDING">Pending</option>
                        <option value="SUSPENDED">Suspended</option>
                        <option value="EXPIRED">Expired</option>
                    </select>
                </div>
            </div>
        `;

        const footer = document.createElement('div');
        footer.innerHTML = `
            <button class="btn ghost" data-cancel>Cancel</button>
            <button class="btn primary" data-submit>Create supplier</button>
        `;

        const modal = ui.showModal({ title: 'New supplier', body, footer });

        footer.querySelector('[data-cancel]').addEventListener('click', modal.close);
        footer.querySelector('[data-submit]').addEventListener('click', async () => {
            const payload = {
                businessName:        body.querySelector('#f-name').value.trim(),
                address:             body.querySelector('#f-addr').value.trim(),
                contactName:         body.querySelector('#f-contact').value.trim() || null,
                contactEmail:        body.querySelector('#f-email').value.trim() || null,
                contactPhone:        body.querySelector('#f-phone').value.trim() || null,
                accreditationStatus: body.querySelector('#f-status').value
            };
            if (!payload.businessName || !payload.address) {
                ui.toast('Business name and address are required', 'bad');
                return;
            }
            try {
                const r = await api.suppliers.create(payload);
                ui.toast(`Supplier "${r.supplier.business_name}" created`, 'ok');
                modal.close();
                await renderSuppliers();
            } catch (err) {
                ui.toast(err.message, 'bad');
            }
        });
    }

    // ---------------------------------------------------------------------
    // New order modal — pick supplier, then pick parts from that supplier's
    // catalogue (i.e. their supplier_part_offerings).
    // ---------------------------------------------------------------------
    async function openOrderModal() {
        // Pre-fetch suppliers and parts to populate the pickers.
        let suppliers, parts;
        try {
            [suppliers, parts] = await Promise.all([
                api.suppliers.list({ status: 'CERTIFIED' }),
                api.parts.list()
            ]);
        } catch (err) {
            ui.toast('Failed to load supplier list: ' + err.message, 'bad');
            return;
        }

        const body = document.createElement('div');
        body.innerHTML = `
            <div class="form-grid">
                <div class="field">
                    <label>Supplier *</label>
                    <select id="f-supplier">
                        <option value="">— select —</option>
                        ${suppliers.suppliers.map(s => `<option value="${s.supplier_id}">${ui.escapeHtml(s.business_name)}</option>`).join('')}
                    </select>
                </div>
                <div class="field">
                    <label>Order date *</label>
                    <input id="f-order-date" type="date" value="${new Date().toISOString().substring(0,10)}">
                </div>
                <div class="field">
                    <label>Desired delivery *</label>
                    <input id="f-delivery-date" type="date">
                </div>
                <div class="full">
                    <label class="mono-small" style="text-transform:uppercase;letter-spacing:0.06em;color:var(--text-tertiary);font-size:10px">Order lines</label>
                    <div id="lines" style="display:flex;flex-direction:column;gap:8px;margin-top:8px"></div>
                    <button class="btn small ghost mt16" id="addLineBtn" type="button">+ Add line</button>
                </div>
            </div>
        `;
        const footer = document.createElement('div');
        footer.innerHTML = `
            <button class="btn ghost" data-cancel>Cancel</button>
            <button class="btn primary" data-submit>Place order</button>
        `;

        const modal = ui.showModal({ title: 'New purchase order', body, footer });

        // Default desired delivery to +30 days.
        const future = new Date(); future.setDate(future.getDate() + 30);
        body.querySelector('#f-delivery-date').value = future.toISOString().substring(0, 10);

        // Cached list of supplier-part offerings for the selected supplier.
        let availableOfferings = [];

        body.querySelector('#f-supplier').addEventListener('change', async (e) => {
            const sid = parseInt(e.target.value, 10);
            availableOfferings = [];
            body.querySelector('#lines').innerHTML = '';
            if (!sid) return;
            // The /api/parts/:id endpoint returns offerings per part. We need
            // all offerings for the selected supplier. Aggregate by walking parts.
            // (For a production system you'd add a dedicated endpoint; for the
            // demo this is fine — there are ~6 parts.)
            for (const p of parts.parts) {
                try {
                    const pr = await api.parts.get(p.part_id);
                    pr.offerings.forEach(o => {
                        if (o.supplier_id === sid) {
                            availableOfferings.push({
                                supplierPartId: o.supplier_part_id,
                                code:           o.supplier_part_code,
                                partName:       p.part_name,
                                customisation:  o.customisation_summary
                            });
                        }
                    });
                } catch { /* ignore individual failures */ }
            }
            addLine();
        });

        function addLine() {
            const row = document.createElement('div');
            row.style.cssText = 'display:grid;grid-template-columns:1fr 80px 100px 30px;gap:8px;align-items:end';
            row.innerHTML = `
                <div class="field">
                    <label>Part</label>
                    <select class="line-part">
                        <option value="">— select —</option>
                        ${availableOfferings.map(o => `
                            <option value="${o.supplierPartId}">${ui.escapeHtml(o.partName)} · ${ui.escapeHtml(o.code)}</option>
                        `).join('')}
                    </select>
                </div>
                <div class="field"><label>Qty</label><input class="line-qty" type="number" min="1" value="1"></div>
                <div class="field"><label>Unit £</label><input class="line-price" type="number" min="0" step="100"></div>
                <button class="btn small ghost" type="button" data-remove style="height:36px">×</button>
            `;
            row.querySelector('[data-remove]').addEventListener('click', () => row.remove());
            body.querySelector('#lines').appendChild(row);
        }

        body.querySelector('#addLineBtn').addEventListener('click', addLine);

        footer.querySelector('[data-cancel]').addEventListener('click', modal.close);
        footer.querySelector('[data-submit]').addEventListener('click', async () => {
            const supplierId = parseInt(body.querySelector('#f-supplier').value, 10);
            const orderDate = body.querySelector('#f-order-date').value;
            const desiredDeliveryDate = body.querySelector('#f-delivery-date').value;
            const lineEls = body.querySelectorAll('#lines > div');
            const lines = Array.from(lineEls).map(r => ({
                supplierPartId: parseInt(r.querySelector('.line-part').value, 10),
                quantity:       parseInt(r.querySelector('.line-qty').value, 10),
                unitPrice:      parseFloat(r.querySelector('.line-price').value) || null
            })).filter(l => l.supplierPartId && l.quantity > 0);

            if (!supplierId || !orderDate || !desiredDeliveryDate || lines.length === 0) {
                ui.toast('Pick supplier, dates, and at least one line', 'bad');
                return;
            }

            try {
                const r = await api.orders.create({ supplierId, orderDate, desiredDeliveryDate, lines });
                ui.toast(`Order #${r.order.order_id} placed`, 'ok');
                modal.close();
                await renderOrders();
            } catch (err) {
                ui.toast('Order failed: ' + err.message, 'bad');
            }
        });
    }

    return { render };
})();
