FROM node:22-bookworm-slim AS build
WORKDIR /workspace
COPY package.json package-lock.json* tsconfig.base.json tsconfig.json ./
COPY locales ./locales
COPY packages ./packages
COPY apps/api ./apps/api
COPY apps/worker ./apps/worker

# Те же шаги, что apps/api/scripts/prepare-runtime.sh, плюс сборка работника
# тем же tsc до того, как runtime-набор очищен от сборочных зависимостей.
RUN npm ci --prefix apps/api/runtime \
  && apps/api/runtime/node_modules/.bin/tsc --project apps/api/tsconfig.core-docker.json \
  && apps/api/runtime/node_modules/.bin/tsc --project apps/api/tsconfig.contracts-docker.json \
  && apps/api/runtime/node_modules/.bin/tsc --project apps/api/tsconfig.db-docker.json \
  && apps/api/runtime/node_modules/.bin/tsc --project apps/worker/tsconfig.docker.json \
  && npm prune --omit=dev --prefix apps/api/runtime \
  && mkdir -p apps/api/.docker/core apps/api/.docker/contracts apps/api/.docker/db \
  && cp apps/api/core-runtime-package.json apps/api/.docker/core/package.json \
  && cp apps/api/contracts-runtime-package.json apps/api/.docker/contracts/package.json \
  && cp apps/api/db-runtime-package.json apps/api/.docker/db/package.json

FROM node:22-bookworm-slim
WORKDIR /workspace
COPY --from=build /workspace/apps/worker/dist ./apps/worker/dist
COPY --from=build /workspace/apps/api/runtime ./apps/api/runtime
COPY --from=build /workspace/apps/api/.docker/core ./apps/worker/node_modules/@krona/core
COPY --from=build /workspace/apps/api/.docker/contracts ./apps/worker/node_modules/@krona/contracts
COPY --from=build /workspace/apps/api/.docker/db ./apps/worker/node_modules/@krona/db
ENV NODE_ENV=production
CMD ["node", "apps/worker/dist/index.js"]
