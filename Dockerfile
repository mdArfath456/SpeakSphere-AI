# SpeakSphere AI — Production Container for Google Cloud Run
# Uses existing bun.lock for reproducible installs and Node 22 for Express runtime.

FROM oven/bun:1-alpine AS deps
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

FROM node:22-alpine AS build
WORKDIR /app
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY package.json bun.lock index.html vite.config.ts tsconfig.json firebase-applet-config.json ./
COPY src ./src
COPY public ./public
RUN npm run build

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080

# Non-root user for container hardening
RUN addgroup -S appgroup && adduser -S appuser -G appgroup

COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json server.js firebase-applet-config.json ./
COPY server ./server
COPY src/lib ./src/lib
COPY src/data ./src/data

RUN mkdir -p /app/story-assets && chown -R appuser:appgroup /app/story-assets
USER appuser

EXPOSE 8080

CMD ["node", "server.js"]
