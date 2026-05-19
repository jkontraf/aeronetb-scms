#!/usr/bin/env bash
# =========================================================================
# AeroNetB — verify.sh
# =========================================================================
# Checks both databases are populated and the API can talk to them.
# Run this after `docker compose up -d`. Exit code 0 = good to go.
# =========================================================================

set -e

cd "$(dirname "$0")"

PG_CONTAINER="${PG_CONTAINER:-aeronetb-postgres}"
MONGO_CONTAINER="${MONGO_CONTAINER:-aeronetb-mongo}"
API_URL="${API_URL:-http://localhost:3000}"

ok()   { echo "  ✓ $*"; }
fail() { echo "  ✗ $*"; FAILED=1; }
FAILED=0

# -------------------------------------------------------------------------
echo ""
echo "=== PostgreSQL ==="
# -------------------------------------------------------------------------

if ! docker exec -i "$PG_CONTAINER" psql -U postgres -d aeronetb -tAc "SELECT 1" >/dev/null 2>&1; then
    fail "Cannot reach Postgres container ($PG_CONTAINER)"
else
    ok "Container reachable"
fi

USERS=$(docker exec -i "$PG_CONTAINER" psql -U postgres -d aeronetb -tAc "SELECT COUNT(*) FROM users" 2>/dev/null || echo 0)
SUPPLIERS=$(docker exec -i "$PG_CONTAINER" psql -U postgres -d aeronetb -tAc "SELECT COUNT(*) FROM suppliers" 2>/dev/null || echo 0)
ORDERS=$(docker exec -i "$PG_CONTAINER" psql -U postgres -d aeronetb -tAc "SELECT COUNT(*) FROM purchase_orders" 2>/dev/null || echo 0)
CERTS_SEALED=$(docker exec -i "$PG_CONTAINER" psql -U postgres -d aeronetb -tAc "SELECT COUNT(*) FROM certifications WHERE is_immutable" 2>/dev/null || echo 0)
VIEWS=$(docker exec -i "$PG_CONTAINER" psql -U postgres -d aeronetb -tAc "SELECT COUNT(*) FROM pg_views WHERE schemaname='public' AND viewname LIKE 'v_%'" 2>/dev/null || echo 0)

[ "$USERS"     -ge 6 ] && ok "$USERS users seeded"           || fail "users only $USERS (expected >=6)"
[ "$SUPPLIERS" -ge 5 ] && ok "$SUPPLIERS suppliers"          || fail "suppliers only $SUPPLIERS"
[ "$ORDERS"    -ge 6 ] && ok "$ORDERS purchase orders"       || fail "orders only $ORDERS"
[ "$CERTS_SEALED" -ge 2 ] && ok "$CERTS_SEALED sealed certs (NFR2 demo data)" || fail "sealed certs only $CERTS_SEALED"
[ "$VIEWS"     -ge 3 ] && ok "$VIEWS analytical views"       || fail "views only $VIEWS"

# Verify NFR2 trigger actually exists
TRIG=$(docker exec -i "$PG_CONTAINER" psql -U postgres -d aeronetb -tAc \
    "SELECT COUNT(*) FROM pg_trigger WHERE tgname LIKE '%immutab%'" 2>/dev/null || echo 0)
[ "$TRIG" -ge 1 ] && ok "Immutability trigger installed" || fail "Immutability trigger missing"

# -------------------------------------------------------------------------
echo ""
echo "=== MongoDB ==="
# -------------------------------------------------------------------------

if ! docker exec -i "$MONGO_CONTAINER" mongosh --quiet --eval "db.adminCommand('ping').ok" >/dev/null 2>&1; then
    fail "Cannot reach Mongo container ($MONGO_CONTAINER)"
else
    ok "Container reachable"
fi

DIM=$(docker exec -i "$MONGO_CONTAINER" mongosh --quiet aeronetb --eval "db.dim_ndt_reports.countDocuments()" 2>/dev/null || echo 0)
ENV=$(docker exec -i "$MONGO_CONTAINER" mongosh --quiet aeronetb --eval "db.environmental_reports.countDocuments()" 2>/dev/null || echo 0)
IOT=$(docker exec -i "$MONGO_CONTAINER" mongosh --quiet aeronetb --eval "db.iot_readings.countDocuments()" 2>/dev/null || echo 0)

[ "$DIM" -ge 2  ] && ok "$DIM dim_ndt_reports"     || fail "dim_ndt_reports only $DIM"
[ "$ENV" -ge 1  ] && ok "$ENV environmental_reports" || fail "environmental_reports only $ENV"
[ "$IOT" -ge 10 ] && ok "$IOT iot_readings"        || fail "iot_readings only $IOT (expected ~50)"

# -------------------------------------------------------------------------
echo ""
echo "=== API (if running) ==="
# -------------------------------------------------------------------------

if command -v curl >/dev/null && curl -sf "$API_URL/health" >/dev/null 2>&1; then
    HEALTH=$(curl -s "$API_URL/health")
    ok "API health: $HEALTH"

    # Try a login as Alice
    if command -v jq >/dev/null; then
        TOKEN=$(curl -s -X POST "$API_URL/api/auth/login" \
                -H 'Content-Type: application/json' \
                -d '{"email":"alice@aeronetb.demo","password":"Demo123!"}' \
                | jq -r .token 2>/dev/null)
        if [ -n "$TOKEN" ] && [ "$TOKEN" != "null" ]; then
            ok "Login as alice@aeronetb.demo works"
        else
            fail "Login failed (server reachable but /api/auth/login refused credentials)"
        fi
    else
        ok "(install jq for the login check)"
    fi
else
    echo "  - API not running at $API_URL. Skipping API checks."
    echo "    Start it with: cd ../aeronetb-phase2 && npm run dev"
fi

# -------------------------------------------------------------------------
echo ""
if [ $FAILED -eq 0 ]; then
    echo "=== ALL CHECKS PASSED ==="
    exit 0
else
    echo "=== SOME CHECKS FAILED ==="
    echo "If this is right after 'docker compose up', wait 10-20s for init to complete and retry."
    exit 1
fi
