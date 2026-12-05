FROM node:22-alpine@sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a AS dependencies
WORKDIR /app
COPY server/package*.json ./server/
RUN npm ci --prefix server --omit=dev --ignore-scripts

FROM alpine:3.24.4@sha256:f59abe656b692d901e184be3445e084786602108599d2a51d229c0f5a48c71bf
# The runtime uses Alpine's maintained Node and shared crypto libraries.
RUN apk upgrade --no-cache \
 && apk add --no-cache 'nodejs>=22.12.0' 'busybox>=1.37.0-r32' 'libcrypto3>=3.5.10-r0' 'libssl3>=3.5.10-r0' 'zlib>=1.4-r0'
WORKDIR /app
COPY package.json ./
COPY --from=dependencies /app/server ./server
COPY server/*.mjs ./server/
COPY src/club/shared ./src/club/shared
COPY src/club/personal/catalog.js ./src/club/personal/
ENV DUDU_HOST=0.0.0.0 DUDU_PORT=8787 DUDU_STATIC_DIR=""
USER 1000:1000
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=4s CMD node -e "fetch('http://127.0.0.1:8787/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node","server/index.mjs"]
