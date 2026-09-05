# ==============================================================================
# Business Platform Admin SPA - Production Container
# Multi-stage build: Node 22 TypeScript/Vite build + Nginx unprivileged serve
# ==============================================================================

FROM node:22-bookworm-slim AS build
WORKDIR /workspace

# Copy dependency manifests and configuration
COPY package.json package-lock.json turbo.json tsconfig.base.json tsconfig.json ./
COPY packages/ ./packages/
COPY apps/admin/ ./apps/admin/
COPY apps/api/package.json ./apps/api/package.json
COPY apps/worker/package.json ./apps/worker/package.json

# Install dependencies and build Admin SPA
RUN npm ci \
  && npm run build --workspace @krona/admin

# Stage 2: Serve static files with unprivileged Nginx (UID 101)
FROM nginxinc/nginx-unprivileged:1.27-alpine
COPY --from=build /workspace/apps/admin/dist /usr/share/nginx/html
COPY apps/admin/nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 8080
STOPSIGNAL SIGQUIT
CMD ["nginx", "-g", "daemon off;"]
