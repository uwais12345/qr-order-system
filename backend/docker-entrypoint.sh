#!/bin/sh
set -eu

echo "[startup] Applying Prisma migrations"
prisma migrate deploy
echo "[startup] Migrations completed. Starting HTTP server"
exec node dist/server.js
