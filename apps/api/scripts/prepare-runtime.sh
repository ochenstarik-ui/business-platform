#!/usr/bin/env bash
# Shared runtime prepare for Docker image build and `npm run test:isolation`.
# Must be run with repo root as cwd (Dockerfile WORKDIR /workspace).
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "$root"

npm ci --prefix apps/api/runtime
apps/api/runtime/node_modules/.bin/tsc --project apps/api/tsconfig.core-docker.json
apps/api/runtime/node_modules/.bin/tsc --project apps/api/tsconfig.contracts-docker.json
apps/api/runtime/node_modules/.bin/tsc --project apps/api/tsconfig.config-docker.json
cp apps/api/scripts/config-runtime-index.js apps/api/.docker/config/dist/index.js
cp apps/api/scripts/config-runtime-index.d.ts apps/api/.docker/config/dist/index.d.ts
apps/api/runtime/node_modules/.bin/tsc --project apps/api/tsconfig.db-docker.json
apps/api/runtime/node_modules/.bin/tsc --project apps/api/tsconfig.docker.json
npm prune --omit=dev --prefix apps/api/runtime
mkdir -p apps/api/.docker/core apps/api/.docker/contracts apps/api/.docker/config apps/api/.docker/db
cp apps/api/core-runtime-package.json apps/api/.docker/core/package.json
cp apps/api/contracts-runtime-package.json apps/api/.docker/contracts/package.json
cp apps/api/config-runtime-package.json apps/api/.docker/config/package.json
cp apps/api/db-runtime-package.json apps/api/.docker/db/package.json
