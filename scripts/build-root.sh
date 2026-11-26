#!/usr/bin/env bash
# KK Chicken — root build script for the hosting platform pipeline.
#
# The actual application lives in kk-chicken/ (React 18 + Vite + TS).
# This script lets the platform build from the repo root (bun run build /
# npm run build) without restructuring the project:
#   1. install kk-chicken dependencies if they are missing (fresh container)
#   2. run the production build there (tsc -b && vite build)
#   3. publish the output to the repo-root dist/ as well, so a pipeline that
#      serves <root>/dist finds it
#
# Vite automatically loads kk-chicken/.env, so the public VITE_* variables
# (VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, VITE_RAZORPAY_KEY_ID) are baked
# in at build time. Secrets NEVER live here (edge-function secrets only).
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_DIR="$ROOT_DIR/kk-chicken"

cd "$APP_DIR"

if [ ! -d node_modules ] || [ ! -x node_modules/.bin/vite ]; then
  echo "[root-build] installing app dependencies…"
  npm install --no-audit --no-fund
fi

echo "[root-build] building kk-chicken (tsc -b && vite build)…"
npm run build

echo "[root-build] publishing build output to repo-root dist/…"
cd "$ROOT_DIR"
rm -rf dist
cp -r kk-chicken/dist dist

echo "[root-build] done — dist/ is ready."
