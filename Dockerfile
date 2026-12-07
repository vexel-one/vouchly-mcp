# syntax=docker/dockerfile:1

FROM node:22-alpine AS builder
WORKDIR /app

COPY packages/mcp-server/package*.json ./
COPY packages/mcp-server/tsconfig.json ./
RUN npm ci

COPY packages/mcp-server/src ./src
RUN npm run build

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production

COPY packages/mcp-server/package*.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

COPY --from=builder /app/dist ./dist

USER node
ENTRYPOINT ["node", "dist/index.js"]
