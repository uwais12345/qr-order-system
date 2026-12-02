# ServeQR — CI/CD Deployment Handover Guide

## 1. Prerequisites on Target Server / Team Machine
- **Docker** & **Docker Compose** (`postgres:16-alpine`, `node:22-alpine`, `nginx:1.27-alpine`)
- **Node.js 22.x** & **npm** (for local/CI checks)
- **PostgreSQL 16** (or the `postgres` service in `docker-compose.yml`)
- **Single-Node Guard:** Keep backend `replicas: 1` until Redis is added for Socket.IO/token revocation.

## 2. Required Environment Variable Names (Set Securely on Server — Never Commit Values)

### Backend (`backend/.env` or Docker Compose environment)
- `NODE_ENV` (`production`)
- `PORT` (`5000`)
- `API_PREFIX` (`/api/v1`)
- `CLIENT_ORIGIN` (comma-separated HTTPS origins, no `*` in production)
- `ENFORCE_HTTPS` (`true` in production)
- `ALLOW_INSECURE_LOCAL_DB` (`false` in production; `true` only for local Docker Postgres without SSL)
- `DATABASE_URL` (PostgreSQL connection string; production requires >=12-char password & `?sslmode=require`)
- `JWT_ACCESS_SECRET`, `JWT_ACCESS_EXPIRES_IN`
- `JWT_REFRESH_SECRET`, `JWT_REFRESH_EXPIRES_IN`
- `QR_TOKEN_PEPPER`
- `GUEST_TOKEN_SECRET`
- `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`
- `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` *(optional; required together for direct signed Cloudinary uploads)*

### Frontend (Build-time / Compose)
- `VITE_USE_BACKEND_API`
- `VITE_API_BASE_URL`
- `VITE_BACKEND_ORIGIN`
- `VITE_SOCKET_URL`

## 3. Using Jenkins Artifacts (Manual Production Deployment)
1. Download `serveqr-backend-<BUILD_NUMBER>.tar` and `serveqr-frontend-<BUILD_NUMBER>.tar` from **Jenkins Build Artifacts**.
2. Load images on the target server:
   ```bash
   docker load -i serveqr-backend-<BUILD_NUMBER>.tar
   docker load -i serveqr-frontend-<BUILD_NUMBER>.tar
   ```
3. Start/update services manually with production env vars configured:
   ```bash
   docker compose up -d
   ```
   *(Backend container startup automatically runs `prisma migrate deploy && node dist/server.js`.)*
4. Verify health: `GET /health` on backend (`:5000`) and frontend (`:80` / `:3000`).
