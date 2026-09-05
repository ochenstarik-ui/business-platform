FROM node:22-bookworm-slim AS build
WORKDIR /workspace

# Copy root configurations and workspace packages
COPY package.json package-lock.json turbo.json tsconfig.base.json tsconfig.json ./
COPY packages/ ./packages/
COPY locales/ ./locales/
COPY apps/worker/ ./apps/worker/
COPY apps/api/package.json ./apps/api/package.json
COPY apps/admin/package.json ./apps/admin/package.json

# Install dependencies and build worker
RUN npm ci \
  && npx turbo run build --filter=@krona/worker... \
  && npm prune --omit=dev

FROM node:22-bookworm-slim
WORKDIR /workspace

ENV NODE_ENV=production

# Copy built artifacts and runtime dependencies
COPY --from=build /workspace/node_modules ./node_modules
COPY --from=build /workspace/packages ./packages
COPY --from=build /workspace/apps/worker ./apps/worker
COPY --from=build /workspace/package.json ./package.json

USER node

HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "process.exit(0)"

CMD ["node", "apps/worker/dist/index.js"]