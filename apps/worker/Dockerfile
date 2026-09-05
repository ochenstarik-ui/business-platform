# ==============================================================================
# Business Platform Worker - Production Container
# Multi-stage build: Node 22 build + slim runner
# ==============================================================================

FROM node:22-bookworm-slim AS build
WORKDIR /workspace

# Copy manifests and source files
COPY package.json package-lock.json turbo.json tsconfig.base.json tsconfig.json ./
COPY packages/ ./packages/
COPY apps/worker/ ./apps/worker/
COPY apps/api/package.json ./apps/api/package.json
COPY apps/admin/package.json ./apps/admin/package.json

# Install dependencies and build worker
RUN npm ci \
  && npm run build --workspace @krona/worker \
  && npm prune --omit=dev

# Stage 2: Runtime
FROM node:22-bookworm-slim
WORKDIR /workspace
ENV NODE_ENV=production

COPY --from=build /workspace/package.json /workspace/package-lock.json ./
COPY --from=build /workspace/packages ./packages
COPY --from=build /workspace/apps/worker/dist ./apps/worker/dist
COPY --from=build /workspace/apps/worker/package.json ./apps/worker/package.json
COPY --from=build /workspace/node_modules ./node_modules

USER node
CMD ["node", "apps/worker/dist/index.js"]
