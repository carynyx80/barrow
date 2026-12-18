# Build context: repository root. One image, two Railway cron services (backup, health) with different start commands.
FROM node:22-bookworm-slim

ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH

# pg_dump/pg_restore 18 from the PostgreSQL apt repo (dumps any server from 9.2 to 18)
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl gnupg \
 && install -d /usr/share/keyrings \
 && curl -fsSL https://www.postgresql.org/media/keys/ACCC4CF8.asc | gpg --dearmor -o /usr/share/keyrings/pgdg.gpg \
 && echo "deb [signed-by=/usr/share/keyrings/pgdg.gpg] http://apt.postgresql.org/pub/repos/apt bookworm-pgdg main" > /etc/apt/sources.list.d/pgdg.list \
 && apt-get update \
 && apt-get install -y --no-install-recommends postgresql-client-18 \
 && apt-get purge -y curl gnupg && apt-get autoremove -y && rm -rf /var/lib/apt/lists/*

RUN corepack enable
WORKDIR /app
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml* ./
COPY packages/ packages/
COPY apps/ops/ apps/ops/
RUN find . -name node_modules -type d -prune -exec rm -rf {} + \
 && pnpm install --filter @squawk/ops... --no-frozen-lockfile --prod=false

ENV NODE_ENV=production
WORKDIR /app/apps/ops
# Default: health. The backup service overrides the start command.
CMD ["node", "--import", "tsx", "src/health.ts"]
