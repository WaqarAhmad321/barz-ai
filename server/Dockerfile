# syntax=docker/dockerfile:1

# Build from the repository root: docker build -f server/Dockerfile .
FROM node:24-bookworm-slim AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN npm install --global pnpm@10.34.9
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY shared/package.json shared/
COPY server/package.json server/

FROM base AS prod-deps
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --prod --filter "@barz/server..."

FROM base AS build
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter "@barz/server..."
COPY tsconfig.base.json ./
COPY shared/ shared/
COPY server/ server/
RUN pnpm --filter "@barz/server..." build

FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3000
RUN groupadd --gid 10001 app \
    && useradd --uid 10001 --gid 10001 --no-create-home --shell /usr/sbin/nologin app \
    && mkdir -p /data/storage \
    && chown 10001:10001 /data/storage
WORKDIR /app
COPY --from=prod-deps /repo/node_modules ./node_modules
COPY --from=prod-deps /repo/shared/node_modules ./shared/node_modules
COPY --from=prod-deps /repo/server/node_modules ./server/node_modules
COPY --from=build /repo/shared/package.json ./shared/package.json
COPY --from=build /repo/shared/dist ./shared/dist
COPY --from=build /repo/shared/data/dist ./shared/data/dist
COPY --from=build /repo/server/package.json ./server/package.json
COPY --from=build /repo/server/migrations ./server/migrations
COPY --from=build /repo/server/dist ./server/dist
WORKDIR /app/server
USER 10001
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.PORT + '/api/v1/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "dist/main.js"]
