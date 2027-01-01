# The same pinned Node release builds and runs the application.
ARG NODE_IMAGE=node:24-alpine@sha256:0b019592717d952c939500c73f855a8441f7b6d0b9ad4b4cdcaf086c7de477c4
FROM ${NODE_IMAGE} AS build
WORKDIR /build
COPY package.json package-lock.json ./
RUN --mount=type=cache,id=kite-studio-npm,target=/root/.npm \
    npm ci --ignore-scripts --prefer-offline --no-audit --no-fund --maxsockets=8 --fetch-timeout=60000 --fetch-retry-mintimeout=2000
COPY . .
RUN npm run build && npm test && \
    node --input-type=module -e "import {bundleServer} from './scripts/bundle-server.mjs'; await bundleServer('outputs/server/index.mjs')"

FROM ${NODE_IMAGE} AS runtime
WORKDIR /app
ENV NODE_ENV=production PORT=5174 KITE_DATA_DIR=/data
RUN mkdir -p /data && chown node:node /data
COPY --from=build /build/dist ./dist
COPY --from=build /build/outputs/server/index.mjs ./server/index.mjs
USER node
EXPOSE 5174
HEALTHCHECK --interval=15s --timeout=4s --start-period=15s --start-interval=2s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/settings',{headers:{'X-Kite-Client':'studio'}}).then(r=>r.json()).then(s=>{if(s.product!=='kite-app-studio')process.exit(1)}).catch(()=>process.exit(1))"
CMD ["node","server/index.mjs","--container"]
