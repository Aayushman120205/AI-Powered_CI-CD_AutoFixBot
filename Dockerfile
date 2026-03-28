# ── Base image ────────────────────────────────────────────────
FROM node:20-alpine

# Install git (needed to clone repos in sandbox phase)
RUN apk add --no-cache git openssl

WORKDIR /app

# Install dependencies first (better Docker layer caching)
COPY package*.json ./
RUN npm ci --only=production

# Copy source
COPY . .

# Create persistent data directory for SQLite
RUN mkdir -p /data

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=10s --start-period=5s --retries=3 \
  CMD wget -qO- http://localhost:3000/health || exit 1

CMD ["node", "server.js"]
