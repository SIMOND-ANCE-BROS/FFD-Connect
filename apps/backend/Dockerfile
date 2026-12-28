# ================================================================
# Stage 1 — deps: install all dependencies (cached when manifests unchanged)
# ================================================================
FROM node:22-alpine AS deps

WORKDIR /app

RUN npm install -g pnpm@10.30.0

# Copy only dependency manifests — this layer is cached until a manifest changes
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/backend/package.json ./apps/backend/
COPY apps/client/package.json ./apps/client/
COPY apps/landing/package.json ./apps/landing/
COPY apps/admin/package.json ./apps/admin/
COPY packages/shared/package.json packages/shared/tsconfig.json ./packages/shared/
COPY packages/shared/src ./packages/shared/src
COPY packages/jest-config ./packages/jest-config
COPY patches ./patches
COPY scripts ./scripts

# --frozen-lockfile: install exactly what pnpm-lock.yaml pins, and fail rather
# than rewrite it. The deploy stage below reads this same lockfile, so a
# rewritten one would make the image drift from what CI tested (#692).
RUN pnpm install --frozen-lockfile

# ================================================================
# Stage 2 — build: compile TypeScript + generate Prisma client
# ================================================================
FROM deps AS build

COPY apps/backend ./apps/backend

WORKDIR /app/apps/backend
RUN pnpm exec prisma generate && pnpm build

# ================================================================
# Stage 3 — deploy: prune to the backend's OWN dependency tree
# `pnpm deploy --prod` resolves only the backend package (+ its workspace dep
# @ffd-connect/shared) and installs prod deps only, dropping both the ~2 GB of
# client/landing/docs deps hoisted into the root node_modules AND the backend's
# own devDeps (jest, stryker, nest-cli, eslint, typescript...). The Prisma CLI
# comes along, then moves to the migration image (split below, ADR-0025).
#
# Reproducible (#692): the deploy follows pnpm-lock.yaml. `--legacy` must NOT
# come back: with node-linker=hoisted (.npmrc) the legacy implementation
# installs WITHOUT the lockfile and re-resolves every range (measured: 136 of
# 655 package versions in the bundle were not the locked ones). The default
# implementation (pnpm 10) builds a lockfile for the deployed project from the
# shared one and installs it frozen, injecting @ffd-connect/shared as a copy.
# It refuses to run unless inject-workspace-packages is true; the flag is set
# for this command only, not in pnpm-workspace.yaml, because the deploy turns
# workspace links into injected copies itself (the shared lockfile does not
# need to be injected) and setting it globally would make local installs copy
# packages/shared instead of linking it.
# ================================================================
FROM build AS deploy

# Build the shared package so pnpm injects its dist into the bundle.
WORKDIR /app/packages/shared
RUN pnpm exec tsc

WORKDIR /app
# The bundle also gets its own pnpm-lock.yaml (subset of the shared one), which
# ships in the image. docker-build-check (ci.yml) verifies that every package
# in the image's node_modules is pinned by the repository's pnpm-lock.yaml.
RUN pnpm --filter=backend --prod --config.inject-workspace-packages=true deploy /app/out

# The fresh install ships @prisma/client but not the schema-specific generated
# client — regenerate it inside the pruned bundle (no DB connection needed).
WORKDIR /app/out
RUN DATABASE_URL="postgresql://build:build@localhost:5432/build" \
    pnpm exec prisma generate --schema=./prisma/schema

# The Prisma CLI only serves the deployment (ADR-0025 phase 3): it goes, with
# what only it needs, to /app/migrate (stage 4) and leaves the app bundle.
RUN node /app/scripts/split-prisma-cli.mjs /app/out /app/migrate && \
    cp -r prisma prisma.config.ts /app/migrate/

# Drop files nothing reads at runtime: the image is pulled and unpacked at every
# scale-from-zero wake, so its size is waiting time for the user.
# - source maps, type declarations and Markdown docs of the dependencies;
# - the glibc ffmpeg binary (unusable on Alpine, FFMPEG_PATH is set below);
# - Prisma query compilers of the databases we do not use (the generated client
#   carries its own PostgreSQL one).
# package.json and licence files stay: docker-build-check reads the former.
RUN find node_modules -type f \( -name '*.map' -o -name '*.d.ts' -o -name '*.d.mts' \
      -o -name '*.d.cts' -o -name '*.md' \) ! -iname 'licen[cs]e*' ! -iname 'notice*' -delete && \
    rm -f node_modules/@ffmpeg-installer/*/ffmpeg && \
    find node_modules/@prisma/client/runtime -type f \( -name '*.sqlserver.*' \
      -o -name '*.cockroachdb.*' -o -name '*.mysql.*' -o -name '*.sqlite.*' \) -delete

# ================================================================
# Base of the two shipped images (their common layers are stored once in ACR)
# ================================================================
FROM node:22-alpine AS runtime-base

# The node:22-alpine base still ships npm, npx, corepack and yarn: nothing runs
# them at runtime, and their bundled deps carried every HIGH the Trivy gate
# found in the first scan (#486: brace-expansion, pacote, sigstore,
# ip-address, picomatch inside npm). Removed rather than patched or ignored.
# `apk upgrade`: the node:22-alpine base lags behind Alpine security fixes and
# the Trivy gate blocks on them (#1066: OpenSSL CVE-2026-124709, then
# CVE-2026-107494 and busybox CVE-2026-140044 within a day). Upgrading every
# OS package of the base, rather than a hand-kept list, picks up each fix the
# Alpine 3.24 repo has published at build time. Same Alpine release, so no
# major version change.
RUN apk upgrade --no-cache && \
    rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
      /usr/local/bin/yarn /usr/local/bin/yarnpkg /opt/yarn-v*

# ================================================================
# Stage 4 — migrate: the Prisma CLI, the schema and its migrations, nothing else
# (ADR-0025). Pushed as ffd-connect-backend-migrate:<sha>, run once per
# deployment by the Container Apps job, before the app switches image.
# ================================================================
FROM runtime-base AS migrate

WORKDIR /app
COPY --from=deploy /app/migrate ./

USER node
ENTRYPOINT ["node", "/app/node_modules/prisma/build/index.js"]
CMD ["migrate", "deploy", "--schema=./prisma/schema"]

# ================================================================
# Stage 5 — production: minimal runtime image (backend deps only). Must stay the
# last stage: it is what a build without `--target` produces.
# ================================================================
FROM runtime-base AS production

WORKDIR /app/apps/backend

# ffmpeg: BPM analysis + test-track seeds need it. The @ffmpeg-installer npm
# binary is glibc-linked and does NOT run on Alpine/musl, so we install the
# system (musl) ffmpeg instead.
RUN apk add --no-cache ffmpeg

ENV FFMPEG_PATH=/usr/bin/ffmpeg \
    NODE_ENV=production

# Non-root runtime user, created BEFORE the copies so they can set ownership
# themselves (#717). A trailing `chown -R /app` rewrote every file of the
# bundle into a new layer, storing it twice (~190 MB compressed, ~40 % of the
# image, pulled on every scale-from-zero wake). The chown here only touches
# empty directories: the working directories and the local uploads directory
# (track media fallback + TTS cache; documents live in blob storage, #293),
# the only place the app writes besides os.tmpdir().
RUN addgroup -S appgroup && adduser -S appuser -G appgroup && \
    mkdir -p /app/apps/backend/uploads && \
    chown appuser:appgroup /app /app/apps /app/apps/backend /app/apps/backend/uploads

# Self-contained bundle: package.json, dist, prisma schema+migrations (/health
# compares their names with the database), the
# generated client, and a pruned node_modules (backend + shared only).
COPY --from=deploy --chown=appuser:appgroup /app/out ./

# Compiled code of the app and its dependencies, baked into the image: Node reads
# it back at boot instead of compiling thousands of files on 0.5 vCPU. Built in
# this stage and AS THE RUNTIME USER: the cache is keyed by file path, Node
# version and uid, so one written by root would be ignored. The variables only
# satisfy env validation while the modules load; they are not kept in the image.
USER appuser
ENV NODE_COMPILE_CACHE=/app/compile-cache
RUN mkdir "$NODE_COMPILE_CACHE" && \
    DATABASE_URL="postgresql://build:build@localhost:5432/build" \
    JWT_SECRET="build-time-placeholder-not-a-real-secret" \
    node dist/scripts/warm-compile-cache.js

# Entrypoint
COPY --chown=appuser:appgroup --chmod=755 apps/backend/docker-entrypoint.sh /app/docker-entrypoint.sh

EXPOSE 3000

CMD ["/app/docker-entrypoint.sh"]
