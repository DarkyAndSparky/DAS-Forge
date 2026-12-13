# syntax=docker/dockerfile:1
#
# DAS-Forge workshop (reference app) image.
#
# NOT BUILT OR RUN by its author - the development sandbox has no Docker and
# no network. Treat the first `docker build` as the real test. Known things
# to check on first build:
#   * the Node 26 tag below actually exists on Docker Hub (it is pinned to a digest
#     already: Dependabot keeps it current);
#   * argon2 / sharp native binaries load on this base (glibc, Debian slim);
#     npm >= 11 may block argon2's install script: see the `install-scripts
#     approve` line;
#   * package-lock.json is committed (the build needs it: `npm ci`).

# Base image pinned by digest (OpenSSF Scorecard); Dependabot (docker) bumps tag and digest together.
ARG NODE_IMAGE=node:26-bookworm-slim@sha256:c54438ba7af5c051f986abcbd084d07111a0c442343f3c27941806a4dddcb57c
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
# The lock file is required: `npm ci` installs exactly what it pins (hashes included). There is no `npm install` fallback - it would not be reproducible.
COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/
COPY examples/workshop/package.json examples/workshop/
RUN npm ci --omit=dev
RUN npm install-scripts approve argon2 \
 && npm rebuild argon2 \
 && rm -rf node_modules/typescript node_modules/@typescript
# typescript is a development tool that npm keeps as an optional dependency: the app never loads it, and its Go compiler binary only adds scanner findings

FROM ${NODE_IMAGE}
ENV NODE_ENV=production \
    DAS_ENV=production \
    UV_THREADPOOL_SIZE=8 \
    DAS_HOST=0.0.0.0 \
    DAS_PORT=9002 \
    DAS_HTTPS_MODE=reverse-proxy \
    DAS_TRUST_PROXY=true \
    DAS_DB_FILE=data/workshop.db
RUN apt-get update \
 && apt-get upgrade -y --no-install-recommends \
 && apt-get install -y --no-install-recommends tini \
 && rm -rf /var/lib/apt/lists/* \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/lib/node_modules/corepack
# `apt-get upgrade` pulls the security fixes Debian published after the Node image was built (the Trivy gate fails on fixed HIGH findings)
# the running app does not need npm; the copy that ships with the Node image carries its own (often outdated) undici and brace-expansion
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY packages ./packages
COPY examples ./examples
# Everything the app writes (database, backups, uploads, certs) lives under
# examples/workshop/data: mount ONE volume there.
RUN mkdir -p examples/workshop/data && chown -R node:node examples/workshop/data
VOLUME ["/app/examples/workshop/data"]
USER node
WORKDIR /app/examples/workshop
EXPOSE 9002
STOPSIGNAL SIGTERM
# /health answers 503 as soon as shutdown starts, so orchestrators stop routing early.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.DAS_PORT||9002)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "src/server.js"]
