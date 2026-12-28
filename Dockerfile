# syntax=docker/dockerfile:1
# ubiPos sunucusu. Kullanımı: docs/docker.md
FROM node:24-bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates && rm -rf /var/lib/apt/lists/* && npm install -g pnpm@12.31.0
WORKDIR /src
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
RUN pnpm fetch
COPY . .
RUN git config --global --add safe.directory /src && pnpm install --frozen-lockfile --offline && node scripts/build.ts --docker

FROM node:24-bookworm-slim
LABEL org.opencontainers.image.title="ubiPos" \
      org.opencontainers.image.description="Local, open source cafe and restaurant POS" \
      org.opencontainers.image.source="https://github.com/ubden/ubiPos" \
      org.opencontainers.image.vendor="Ubden®" \
      org.opencontainers.image.licenses="AGPL-3.0-or-later"
# cups-client: ağdaki bir CUPS sunucusunun USB yazıcıları (CUPS_SERVER). Ağ yazıcıları için gerekmez.
RUN apt-get update && apt-get install -y --no-install-recommends cups-client && rm -rf /var/lib/apt/lists/* && mkdir /data && chown node:node /data
COPY --from=build /src/installer/build /app
WORKDIR /app
USER node
ENV NODE_ENV=production UBIPOS_DATA_DIR=/data UBIPOS_LAN_ADDRESS=
VOLUME /data
EXPOSE 4100 4143 4180 4181
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.UBIPOS_PORT||4100)+'/api/health').then((r)=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "--disable-warning=ExperimentalWarning", "server.js"]
