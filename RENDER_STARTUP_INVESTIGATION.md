# Render startup investigation

## Observed

Render deployment 3ce073d (main, auto-deploy) failed after 18m 24s. Image build and Prisma migration completed. The last application-related line was "No pending migrations to apply." Render later reported no open ports and an internal health timeout at port 5000 /health. No Node listening message or exception appeared in the failed deployment log.

The service settings show Docker, root directory backend, Dockerfile ./Dockerfile, build context ., no Docker command override, and health path /health. The existing production /health returned UP and CONNECTED during this investigation.

The observed failure is after the migration output and before a successful HTTP listener. The logs do not establish whether Prisma failed to exit, the Node process stalled before listening, or another platform condition occurred. The exact root cause remains unconfirmed.

## Local mitigation and verification

The isolated patch adds explicit startup milestones, uses exec for the Node process, disables Prisma CLI checkpoint telemetry, binds HTTP to 0.0.0.0, logs bind failures, and makes the Docker health check follow PORT. Migrations remain mandatory and errors stop startup.

A production-mode Docker image passed local migrations and /health on port 10000 without Resend. The same image passed on port 5000 with a dummy Resend configuration and no pending migrations. Docker reported healthy. A separate local test mocked Resend and verified reset request, OTP dispatch, invalid-code rejection, successful reset, replay rejection and password verification.

These results establish local behavior only. No production deployment or configuration was changed. The Render environment contains entries named RESEND_API_KEY and OTP_EMAIL_FROM. Their values and validity were not exposed or verified. A real provider delivery test requires a verified sender and an authorized test account.

## Release follow-up

Review the patch and deploy through the normal approved release process. Check for the new migration-completed and listener messages. If the completion marker is absent, investigate Prisma process termination on Render. If the marker appears without a listener, inspect Node startup errors and resource metrics. Preserve the healthy existing instance. Verify the real email flow using an explicitly designated test account after deployment.
