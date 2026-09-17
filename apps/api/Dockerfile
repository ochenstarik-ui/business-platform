FROM node:22-bookworm-slim AS build
WORKDIR /workspace
COPY package.json package-lock.json* tsconfig.base.json tsconfig.json ./
COPY locales ./locales
COPY packages ./packages
COPY apps/api ./apps/api
COPY apps/admin ./apps/admin

RUN bash apps/api/scripts/prepare-runtime.sh \
  && npm ci --workspace=@krona/admin --include-workspace-root --prefer-offline --no-audit \
  && (cd apps/admin && npm exec -- vite build)

FROM caddy:2.10-alpine AS caddy
COPY --from=build /workspace/apps/admin/dist /srv
COPY apps/api/Caddyfile /etc/caddy/Caddyfile

FROM node:22-bookworm-slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends postgresql-client \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /workspace
COPY --from=build /workspace/apps/api/dist ./apps/api/dist
COPY --from=build /workspace/apps/api/migrations ./apps/api/migrations
COPY --from=build /workspace/apps/api/runtime ./apps/api/runtime
COPY --from=build /workspace/apps/api/.docker/core ./apps/api/node_modules/@krona/core
COPY --from=build /workspace/apps/api/.docker/contracts ./apps/api/node_modules/@krona/contracts
COPY --from=build /workspace/apps/api/.docker/db ./apps/api/node_modules/@krona/db
COPY --from=build /workspace/apps/api/.docker/config ./apps/api/node_modules/@krona/config
COPY --from=build /workspace/apps/admin/dist ./apps/admin/dist
ENV NODE_ENV=production
CMD ["node", "apps/api/dist/index.js"]
