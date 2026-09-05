FROM node:22-bookworm-slim AS build
WORKDIR /workspace

# Copy root workspace configurations
COPY package.json package-lock.json turbo.json tsconfig.base.json tsconfig.json ./
COPY packages/ ./packages/
COPY locales/ ./locales/
COPY apps/admin/ ./apps/admin/
COPY apps/api/package.json ./apps/api/package.json
COPY apps/worker/package.json ./apps/worker/package.json

# Install dependencies and build Admin SPA
RUN npm ci \
  && npx turbo run build --filter=@krona/admin...

FROM nginxinc/nginx-unprivileged:1.27-alpine
COPY apps/admin/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /workspace/apps/admin/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://127.0.0.1:8080/healthz || exit 1
CMD ["nginx", "-g", "daemon off;"]