FROM node:24-alpine@sha256:705813e7dd798f8a69a2b0d8fb958ecafe5fc3b2a52139ae03a0379246301c4a AS base

WORKDIR /app

# Brotli 11 is slow and Blender geometry plus the vendor bundles are most of its
# input, so their copies get a stage of their own: it stays cached until one of
# those files or the compressor changes.
FROM base AS precompress
RUN echo '{"type":"module"}' > package.json
COPY server/precompressed.js ./server/
COPY public/assets/blender/*.bin public/assets/blender/*.gltf ./public/assets/blender/
COPY public/js/vendor ./public/js/vendor
RUN node server/precompressed.js public

FROM base

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY server ./server
COPY shared ./shared
COPY public ./public
# Add the copies for everything else; only files without one are compressed.
COPY --from=precompress /app/precompressed ./precompressed
RUN node server/precompressed.js public shared

ENV NODE_ENV=production
ENV PORT=8070
# libuv's pool runs permessage-deflate and the scrypt key derivations (logins,
# room passwords). Four threads let two logins and two password joins stall
# every snapshot deflate; it must be set before node starts, not from JS.
ENV UV_THREADPOOL_SIZE=8

EXPOSE 8070

# Retain the legacy data mount until existing deployments complete migration.
RUN mkdir -p /app/data && chown node:node /app/data
VOLUME ["/app/data"]

USER node

HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8070) + '/healthz').then(r => { if (!r.ok) process.exit(1); }).catch(() => process.exit(1))"

CMD ["node", "server/index.js"]
