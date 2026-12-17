# Build context: repository root (Railway: RAILWAY_DOCKERFILE_PATH=apps/streams/Dockerfile)
FROM node:22-slim

ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH

RUN corepack enable

WORKDIR /app

# Workspace manifests (lockfile optional)
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml* ./
COPY packages/ packages/
COPY apps/streams/ apps/streams/

# Remove any host node_modules that slipped into the context, then install only what this service needs
RUN find . -name node_modules -type d -prune -exec rm -rf {} + \
 && pnpm install --filter @squawk/streams... --no-frozen-lockfile --prod=false

ENV NODE_ENV=production \
    PORT=8080

WORKDIR /app/apps/streams
EXPOSE 8080

# tsx runs the TypeScript sources directly (workspace packages are source-only)
CMD ["node", "--import", "tsx", "src/index.ts"]
