# Squawk web — build with the REPO ROOT as context:
#   docker build -f apps/web/Dockerfile .
# Railway: RAILWAY_DOCKERFILE_PATH=apps/web/Dockerfile (service variables named in ARG below are passed as build args).

FROM node:22-slim AS build
WORKDIR /repo
ENV NEXT_TELEMETRY_DISABLED=1 CI=1
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate

ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_WS_URL
ARG NEXT_PUBLIC_STAGE=1
ARG NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID
ARG NEXT_PUBLIC_RPC_URL
ARG NEXT_PUBLIC_EXPLORER_URL
ARG NEXT_PUBLIC_SITE_URL
ARG NEXT_PUBLIC_MCP_URL
ARG NEXT_PUBLIC_STREAMS_URL
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_PUBLIC_WS_URL=$NEXT_PUBLIC_WS_URL \
    NEXT_PUBLIC_STAGE=$NEXT_PUBLIC_STAGE \
    NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID=$NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID \
    NEXT_PUBLIC_RPC_URL=$NEXT_PUBLIC_RPC_URL \
    NEXT_PUBLIC_EXPLORER_URL=$NEXT_PUBLIC_EXPLORER_URL \
    NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL \
    NEXT_PUBLIC_MCP_URL=$NEXT_PUBLIC_MCP_URL \
    NEXT_PUBLIC_STREAMS_URL=$NEXT_PUBLIC_STREAMS_URL

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml* ./
COPY packages/ ./packages/
COPY apps/web/ ./apps/web/
RUN pnpm install --filter "@squawk/web..." --no-frozen-lockfile
RUN pnpm --filter @squawk/web build

# Standalone output nests the app under apps/web in a monorepo.
RUN mkdir -p /out && cp -r apps/web/.next/standalone/. /out/ \
 && mkdir -p /out/apps/web/.next && cp -r apps/web/.next/static /out/apps/web/.next/static \
 && cp -r apps/web/public /out/apps/web/public

FROM node:22-slim AS run
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=8080
# Runtime copies so the server can re-read them without a rebuild (see /api/runtime-config).
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_WS_URL
ARG NEXT_PUBLIC_STAGE=1
ARG NEXT_PUBLIC_MCP_URL
ARG NEXT_PUBLIC_STREAMS_URL
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL NEXT_PUBLIC_WS_URL=$NEXT_PUBLIC_WS_URL NEXT_PUBLIC_STAGE=$NEXT_PUBLIC_STAGE \
    NEXT_PUBLIC_MCP_URL=$NEXT_PUBLIC_MCP_URL NEXT_PUBLIC_STREAMS_URL=$NEXT_PUBLIC_STREAMS_URL
COPY --from=build --chown=node:node /out/ ./
USER node
EXPOSE 8080
CMD ["node", "apps/web/server.js"]
