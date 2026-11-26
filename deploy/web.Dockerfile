# syntax=docker/dockerfile:1

# The public web tier: Caddy serving the built client and proxying /api to the server.
# Build from the repository root: docker build -f deploy/web.Dockerfile .
FROM node:24-bookworm-slim AS build
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN npm install --global pnpm@10.34.9
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY shared/package.json shared/
COPY client/package.json client/
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter "@barz/client..."
COPY shared/ shared/
COPY client/ client/
RUN pnpm --filter "@barz/client..." build

FROM caddy:2.10.2
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/client/dist /srv
