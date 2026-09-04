FROM node:22-bookworm-slim AS build
WORKDIR /workspace
COPY . .
# The DEV-01 root lockfile is currently incomplete (yaml@2.9.0 is absent).
# Keep the workaround isolated to the image layer; it must be replaced with
# `npm ci` when the scaffold owner repairs the root lockfile.
RUN npm install --no-package-lock --ignore-scripts --no-audit --no-fund \
  && npx tsc --build apps/api/tsconfig.json --force

FROM node:22-bookworm-slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends postgresql-client \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /workspace
COPY --from=build /workspace/apps/api/dist ./apps/api/dist
COPY --from=build /workspace/apps/api/migrations ./apps/api/migrations
ENV NODE_ENV=production
CMD ["node", "apps/api/dist/index.js"]
