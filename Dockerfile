# syntax=docker/dockerfile:1.7
# One file, two images:
#   docker build --target web    -t witness-web .
#   docker build --target worker -t witness-worker .
# See docs/deploy.md.

FROM node:22-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=1
RUN corepack enable && apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app

# Dependencies first, so code changes don't reinstall them. packages/db's postinstall generates
# the Prisma client, which needs the schema.
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/
COPY apps/worker/package.json apps/worker/
COPY packages/db/package.json packages/db/
COPY packages/db/prisma packages/db/prisma
COPY packages/schema/package.json packages/schema/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile

FROM deps AS source
COPY . .

# Web: Next.js on port 3201. NEXT_PUBLIC_* values are built into the browser code, so pass them
# as build arguments.
FROM source AS web-build
ARG NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=""
ARG NEXT_PUBLIC_CLERK_SIGN_IN_URL="/sign-in"
ARG NEXT_PUBLIC_CLERK_SIGN_UP_URL="/sign-up"
ENV NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=$NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY \
    NEXT_PUBLIC_CLERK_SIGN_IN_URL=$NEXT_PUBLIC_CLERK_SIGN_IN_URL \
    NEXT_PUBLIC_CLERK_SIGN_UP_URL=$NEXT_PUBLIC_CLERK_SIGN_UP_URL \
    NEXT_TELEMETRY_DISABLED=1
RUN pnpm --filter web build

FROM web-build AS web
ENV NODE_ENV=production
RUN chown -R node:node /app/apps/web/.next
USER node
WORKDIR /app/apps/web
EXPOSE 3201
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3201/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["pnpm", "start"]

# Worker: Playwright with Chromium and its ffmpeg (run videos), plus the system libraries they need.
FROM source AS worker
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
RUN pnpm --filter worker exec playwright install --with-deps chromium && chmod -R a+rX /ms-playwright
ENV NODE_ENV=production WITNESS_HEARTBEAT_FILE=/tmp/witness-worker-heartbeat
USER node
WORKDIR /app/apps/worker
# Healthy while the worker has written its heartbeat in the last two minutes.
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD node -e "const fs=require('fs');const t=fs.statSync(process.env.WITNESS_HEARTBEAT_FILE).mtimeMs;process.exit(Date.now()-t<120000?0:1)"
CMD ["pnpm", "start"]

# Migrations: run once per release, before the new web and worker start.
FROM source AS migrate
WORKDIR /app/packages/db
CMD ["pnpm", "exec", "prisma", "migrate", "deploy"]
