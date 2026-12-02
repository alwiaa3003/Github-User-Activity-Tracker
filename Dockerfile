# syntax=docker/dockerfile:1
# Production image for GitHub User Activity Tracker (Next.js standalone output).
#
#   docker build -t activity-tracker .                     # the web app (target: runner)
#   docker build -t activity-tracker-migrate --target migrator .   # one-shot migrations
#
# No secrets are baked into the image: all configuration comes from environment
# variables at runtime (see .env.example).

ARG NODE_VERSION=22

# ---- base: shared settings -------------------------------------------------
FROM node:${NODE_VERSION}-alpine AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# ---- deps: install all dependencies from the lockfile ----------------------
FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci

# ---- builder: compile the app ------------------------------------------------
FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

# ---- migrator: runs `npm run migrate` once, then exits -----------------------
# Needs the full dependencies (tsx, pg) plus the migration files and script.
FROM base AS migrator
COPY --from=deps /app/node_modules ./node_modules
COPY package.json tsconfig.json ./
COPY migrations ./migrations
COPY scripts ./scripts
COPY src/server/db/config.ts ./src/server/db/config.ts
CMD ["npm", "run", "migrate"]

# ---- runner: the small production image (default target) ---------------------
FROM base AS runner
ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0

# Run as an unprivileged user.
RUN addgroup -S -g 1001 nodejs && adduser -S -u 1001 -G nodejs nextjs

# The standalone folder contains server.js and only the node_modules it needs.
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/public ./public

USER nextjs
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server.js"]
