#!/usr/bin/env bash
# =========================================================================
# AeroNetB API — Smoke Test
# =========================================================================
# Exercises the 7 most defendable behaviours. Each step prints a heading
# and the relevant response so you can see the system working.
#
# Usage:
#   ./smoke-test.sh                       (defaults to http://localhost:3000)
#   ./smoke-test.sh https://your.onrender.com
#
# Requires: curl, jq.
# =========================================================================

set -e
BASE=${1:-http://localhost:3000}
PASSWORD="Demo123!"

print_step() {
    echo ""
    echo "============================================================"
    echo "  $1"
    echo "============================================================"
}

# Login helper.
login() {
    curl -sf -X POST "$BASE/api/auth/login" \
         -H 'Content-Type: application/json' \
         -d "{\"email\":\"$1\",\"password\":\"$PASSWORD\"}" | jq -r .token
}

# Auth GET helper.
authget() {
    curl -sf -H "Authorization: Bearer $1" "$BASE$2"
}

# Auth POST helper.
authpost() {
    curl -s -X POST -H "Authorization: Bearer $1" -H 'Content-Type: application/json' \
         -d "${3:-{}}" -w "\nHTTP %{http_code}\n" "$BASE$2"
}


# -------------------------------------------------------------------------
print_step "0. Health check"
# -------------------------------------------------------------------------
curl -sf "$BASE/health" | jq .


# -------------------------------------------------------------------------
print_step "1. Login as each role"
# -------------------------------------------------------------------------
ALICE=$(login alice@aeronetb.demo); echo "Alice (Procurement)  token: ${ALICE:0:30}..."
BOB=$(login bob@aeronetb.demo);     echo "Bob   (QC Inspector) token: ${BOB:0:30}..."
CAROL=$(login carol@aeronetb.demo); echo "Carol (SC Manager)   token: ${CAROL:0:30}..."
DAVE=$(login dave@aeronetb.demo);   echo "Dave  (Engineer)     token: ${DAVE:0:30}..."
EVE=$(login eve@aeronetb.demo);     echo "Eve   (Auditor)      token: ${EVE:0:30}..."


# -------------------------------------------------------------------------
print_step "2. Carol approves an order — should succeed (200)"
# -------------------------------------------------------------------------
# Pick a placed order; the seed data leaves order 6 in status PLACED.
authpost "$CAROL" "/api/orders/6/approve" | jq .


# -------------------------------------------------------------------------
print_step "3. Alice tries to approve an order — RBAC denies (403)"
# -------------------------------------------------------------------------
# Order 5 is CONFIRMED already; doesn't matter — Alice should be blocked
# before any state check.
RESP=$(authpost "$ALICE" "/api/orders/5/approve")
echo "$RESP"
echo "$RESP" | grep -q "HTTP 403" && echo "PASS: RBAC denied" || echo "FAIL: expected 403"


# -------------------------------------------------------------------------
print_step "4. Carol tries to re-seal sealed certification — 409 conflict"
# -------------------------------------------------------------------------
# Cert 1 was seeded as already sealed. Approve should refuse.
authpost "$CAROL" "/api/certifications/1/approve" | jq .


# -------------------------------------------------------------------------
print_step "5. Bob creates a QC report (hybrid: Postgres + Mongo)"
# -------------------------------------------------------------------------
QC_BODY='{
    "deliveredItemId": 6,
    "reportType": "DIMENSIONAL_NDT",
    "payload": {
        "reportId": "QC-DIM-2026-9999",
        "results": {
            "visualInspection": { "outcome": "PASS", "notes": "Smoke test report" },
            "dimensionalTolerance": { "result": "PASS", "deviationMm": 0.02 },
            "measurements": [
                { "name": "Length", "expected": 1200.0, "actual": 1199.99, "unit": "mm", "tolerance": 0.05, "pass": true }
            ],
            "ndt": { "method": "ULTRASONIC", "result": "PASS", "defectsFound": [] }
        }
    }
}'
curl -s -X POST -H "Authorization: Bearer $BOB" -H 'Content-Type: application/json' \
     -d "$QC_BODY" "$BASE/api/qc/reports" | jq .


# -------------------------------------------------------------------------
print_step "6. Eve (Auditor) reads everything (200) + recent activity"
# -------------------------------------------------------------------------
echo "-- Suppliers (Eve can read):"
authget "$EVE" "/api/suppliers" | jq '.suppliers | length'
echo "-- QC reports (Eve can read):"
authget "$EVE" "/api/qc/reports" | jq '.reports | length'
echo "-- Recent activity (last 5):"
authget "$EVE" "/api/dashboard/recent-activity?limit=5" | jq '.rows'


# -------------------------------------------------------------------------
print_step "7. Eve tries to write a supplier — RBAC denies (403)"
# -------------------------------------------------------------------------
RESP=$(curl -s -X POST -H "Authorization: Bearer $EVE" -H 'Content-Type: application/json' \
            -d '{"businessName":"hack","address":"x","accreditationStatus":"CERTIFIED"}' \
            -w "\nHTTP %{http_code}\n" "$BASE/api/suppliers")
echo "$RESP"
echo "$RESP" | grep -q "HTTP 403" && echo "PASS: Auditor cannot write" || echo "FAIL: expected 403"


# -------------------------------------------------------------------------
print_step "8. End-to-end traceability (FR6)"
# -------------------------------------------------------------------------
authget "$CAROL" "/api/delivered-items/1/trace" | jq '{
    serial: .deliveredItem.serial_number,
    part:   .deliveredItem.part_name,
    supplier: .deliveredItem.supplier_name,
    materials: [.materials[] | .material_type],
    qc_count: (.qcReports | length),
    cert_count: (.certifications | length),
    cert_sealed: [.certifications[] | .is_immutable]
}'


# -------------------------------------------------------------------------
print_step "9. Dave reads live IoT for device 1 (CNC mill)"
# -------------------------------------------------------------------------
authget "$DAVE" "/api/iot/readings?deviceId=1&sinceMinutes=60&limit=5" | jq '{
    count: .count,
    most_recent: .readings[0],
    alerts: .alerts
}'


# -------------------------------------------------------------------------
print_step "10. Final audit log check — Eve sees what just happened"
# -------------------------------------------------------------------------
authget "$EVE" "/api/audit-logs?limit=10" | jq '.logs | map({
    when: .timestamp,
    who: .emp_email,
    what: .action_type,
    entity: .entity_type,
    outcome: .outcome
})'


echo ""
echo "============================================================"
echo "  Smoke test complete"
echo "============================================================"
