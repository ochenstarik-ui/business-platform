FROM node:22-bookworm-slim AS build
WORKDIR /workspace
COPY . .
RUN npm ci --prefix apps/api/runtime \
  && apps/api/runtime/node_modules/.bin/tsc --project apps/api/tsconfig.core-docker.json \
  && apps/api/runtime/node_modules/.bin/tsc --project apps/api/tsconfig.docker.json \
  && npm prune --omit=dev --prefix apps/api/runtime \
  && cp apps/api/core-runtime-package.json apps/api/.docker/core/package.json \
  && if [ ! -d node_modules ]; then npm ci --workspace=@krona/admin --include-workspace-root; fi \
  && npm --prefix apps/admin run build

FROM node:22-bookworm-slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends postgresql-client \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /workspace
COPY --from=build /workspace/apps/api/dist ./apps/api/dist
COPY --from=build /workspace/apps/api/migrations ./apps/api/migrations
COPY --from=build /workspace/apps/api/runtime ./apps/api/runtime
COPY --from=build /workspace/apps/api/.docker/core ./apps/api/node_modules/@krona/core
COPY --from=build /workspace/apps/admin/dist ./apps/admin/dist
ENV NODE_ENV=production
CMD ["node", "apps/api/dist/index.js"]
