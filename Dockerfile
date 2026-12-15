ARG BUN_IMAGE=oven/bun:1.4.5-slim
# The dashboard and production dependencies are architecture-independent JS.
FROM --platform=$BUILDPLATFORM ${BUN_IMAGE} AS base
WORKDIR /app
COPY package.json bun.lock ./

FROM base AS build
RUN bun install --frozen-lockfile
COPY tsconfig.json ./
COPY src ./src
RUN bun run build

FROM base AS deps
RUN bun install --production --frozen-lockfile && mkdir /data

FROM ${BUN_IMAGE}
WORKDIR /app
COPY --from=deps --chown=bun:bun /data /data
COPY --from=deps /app/node_modules ./node_modules
COPY package.json LICENSE.kurz ./
COPY --from=build /app/dist ./dist
COPY src/server ./src/server
COPY src/shared ./src/shared
ENV NODE_ENV=production BIND_ADDRESS=0.0.0.0 PORT=3000 DATABASE_PATH=/data/pop.sqlite
USER bun
VOLUME ["/data"]
EXPOSE 3000
CMD ["bun", "src/server/index.ts"]
