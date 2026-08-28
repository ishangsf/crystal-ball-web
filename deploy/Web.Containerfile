# syntax=docker/dockerfile:1
ARG NODE_IMAGE=node:22-bookworm-slim

FROM ${NODE_IMAGE} AS build
WORKDIR /opt/cbw
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
COPY package.json pnpm-lock.yaml ./
RUN corepack enable && pnpm install --frozen-lockfile
COPY . .
RUN pnpm exec vite build

FROM ${NODE_IMAGE} AS runtime
WORKDIR /opt/cbw
ENV NODE_ENV=production
ENV CBW_WEB_HOST=0.0.0.0
ENV CBW_WEB_PORT=5173
COPY --from=build /opt/cbw/dist ./dist
COPY --from=build /opt/cbw/deploy/static-server.mjs ./deploy/static-server.mjs
EXPOSE 5173
USER node
CMD ["node", "deploy/static-server.mjs"]
