#!/bin/sh
set -eu

echo "[athenaeum-api] Synchronizing PostgreSQL schema..."
./node_modules/.bin/prisma db push --schema=prisma/schema.postgresql.prisma --skip-generate

if [ "${SEED_ON_BOOT:-false}" = "true" ]; then
  echo "[athenaeum-api] Running idempotent database seed (SEED_ON_BOOT=true)..."
  ./node_modules/.bin/tsx prisma/seed.ts
fi

echo "[athenaeum-api] Starting Fastify API server..."
exec node dist/index.js
