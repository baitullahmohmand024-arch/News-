# syntax=docker/dockerfile:1

# ---------- Stage 1: Install dependencies & build Vite React SPA ----------
FROM node:22-bookworm-slim AS builder

WORKDIR /app

# Native build toolchain for optional native addons (e.g. better-sqlite3 / sharp fallback)
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    make \
    g++ \
  && rm -rf /var/lib/apt/lists/*

COPY package.json ./
RUN npm install --no-audit --no-fund

COPY . .

# Type-check and compile the production frontend into /app/dist
RUN npm run lint && npm run build

# Remove dev-only packages for a leaner production runtime
RUN npm prune --omit=dev

# ---------- Stage 2: Minimal hardened Cloud Run runtime ----------
FROM node:22-bookworm-slim AS runtime

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080

# Install English & Urdu/Arabic Noto fonts + fontconfig so sharp renders
# server-side editorial graphics crisply in both LTR (English) and RTL (Urdu).
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    fontconfig \
    fonts-dejavu-core \
    fonts-noto-core \
  && fc-cache -f \
  && rm -rf /var/lib/apt/lists/*

# Copy pruned runtime dependencies, compiled frontend, and server source
COPY --from=builder --chown=node:node /app/package.json ./package.json
COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/dist ./dist
COPY --from=builder --chown=node:node /app/server.ts ./server.ts
COPY --from=builder --chown=node:node /app/server ./server
COPY --from=builder --chown=node:node /app/src/types.ts ./src/types.ts
COPY --from=builder --chown=node:node /app/firebase-applet-config.json ./firebase-applet-config.json

USER node

EXPOSE 8080

# Matches package.json "start": "node server.ts" (Node 22 native TS execution)
CMD ["node", "server.ts"]
