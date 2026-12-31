# Production Multi-Stage Dockerfile for Google Cloud Run
# Tailored for Niaz Cloth House (React 19 + Vite 8 + Express Backend)

# Pinned Bun binary source for reproducible frozen lockfile installs
FROM oven/bun:1.4-alpine AS bunbin

# Stage 1: Build Frontend & Dependencies
FROM node:22-alpine AS builder

WORKDIR /app
COPY --from=bunbin /usr/local/bin/bun /usr/local/bin/bun

# Copy authoritative package manifest and committed lockfile
COPY package.json bun.lock ./

# Install all dependencies reproducibly from bun.lock
RUN bun install --frozen-lockfile

# Copy application code
COPY . .

# Build Vite frontend assets (outputs to /app/dist)
RUN bun run build

# Stage 2: Production Runtime
FROM node:22-alpine AS runner

WORKDIR /app
COPY --from=bunbin /usr/local/bin/bun /usr/local/bin/bun

ENV NODE_ENV=production
ENV PORT=8080

# Install production dependencies only from committed bun.lock (includes pinned local tsx)
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production && rm -f /usr/local/bin/bun

# Copy built frontend assets and required runtime server files from builder
COPY --chown=node:node --from=builder /app/dist ./dist
COPY --chown=node:node --from=builder /app/server.ts ./server.ts
COPY --chown=node:node --from=builder /app/server ./server
COPY --chown=node:node --from=builder /app/data ./data
COPY --chown=node:node --from=builder /app/src ./src
COPY --chown=node:node --from=builder /app/public ./public
COPY --chown=node:node --from=builder /app/firebase-applet-config.json ./firebase-applet-config.json
COPY --chown=node:node --from=builder /app/tsconfig.json ./tsconfig.json
COPY --chown=node:node --from=builder /app/metadata.json ./metadata.json

# Ensure writable runtime directories exist and are owned by non-root user
RUN mkdir -p /app/data /app/backups /app/public/images && chown -R node:node /app/data /app/backups /app/public/images

# Run as unprivileged user
USER node

# Expose standard Cloud Run port
EXPOSE 8080

# Health check against /api/health
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT}/api/health >/dev/null || exit 1

# Run Express server using locally pinned tsx binary (never global unpinned install)
CMD ["./node_modules/.bin/tsx", "server.ts"]
