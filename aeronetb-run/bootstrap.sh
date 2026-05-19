#!/usr/bin/env bash
# =========================================================================
# AeroNetB — bootstrap.sh
# =========================================================================
# Manually loads the Phase 1 SQL + JS files into the running containers.
#
# When to use:
#   - You started Postgres/Mongo NATIVELY (not via Docker) and need to
#     load the data.
#   - The Docker auto-init didn't run for some reason and you don't want
#     to nuke the volumes.
#   - You want to re-load a specific file after editing it.
#
# Customise via env vars:
#   PHASE1=../aeronetb-phase1         (path to phase1 folder)
#   PG_CONTAINER=aeronetb-postgres    (or set PG_HOST/PG_USER/PG_DB for native)
#   MONGO_CONTAINER=aeronetb-mongo
# =========================================================================

set -e

PHASE1="${PHASE1:-../aeronetb-phase1}"
PG_CONTAINER="${PG_CONTAINER:-aeronetb-postgres}"
MONGO_CONTAINER="${MONGO_CONTAINER:-aeronetb-mongo}"

cd "$(dirname "$0")"

if [ ! -d "$PHASE1" ]; then
    echo "ERROR: Phase 1 folder not found at $PHASE1"
    echo "Set PHASE1 env var or place this script next to aeronetb-phase1/"
    exit 1
fi

# --- POSTGRES ---
echo ""
echo "=== Loading PostgreSQL ==="
for f in 01_schema.sql 02_triggers.sql 03_seed.sql 04_sample_data.sql; do
    echo "  → $f"
    docker exec -i "$PG_CONTAINER" psql -U postgres -d aeronetb -q -v ON_ERROR_STOP=1 \
        < "$PHASE1/sql/$f"
done

# --- MONGO ---
echo ""
echo "=== Loading MongoDB ==="
for f in 01_setup.js 02_sample_data.js; do
    echo "  → $f"
    docker exec -i "$MONGO_CONTAINER" mongosh --quiet aeronetb < "$PHASE1/mongo/$f"
done

echo ""
echo "Done. Run ./verify.sh to confirm both DBs are populated."
