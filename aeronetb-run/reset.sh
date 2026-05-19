#!/usr/bin/env bash
# =========================================================================
# AeroNetB — reset.sh
# =========================================================================
# Stops the containers AND deletes their data volumes. After this,
# `docker compose up -d` will re-run all the Phase 1 init scripts.
#
# Use when:
#   - You've edited a Phase 1 SQL or Mongo file and want it re-loaded.
#   - The previous load failed partway and the DB is in a bad state.
#   - You want a clean demo state before recording your video.
#
# Will NOT touch the API or the dashboard.
# =========================================================================

set -e

cd "$(dirname "$0")"

echo "Stopping containers..."
docker compose down

echo "Deleting volumes (this wipes ALL DB data)..."
docker volume rm aeronetb-run_aeronetb-pg    2>/dev/null || true
docker volume rm aeronetb-run_aeronetb-mongo 2>/dev/null || true

echo ""
echo "Clean. Run 'docker compose up -d' to start fresh."
