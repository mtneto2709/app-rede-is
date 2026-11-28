# Imagem do portal web (Next.js). Contexto de build = raiz do monorepo:
#   docker build -f deploy/web.Dockerfile -t rede-is-web .
FROM node:22-bookworm-slim

RUN corepack enable && corepack prepare pnpm@10.33.0 --activate

WORKDIR /app

# 1) Dependências (camada cacheável)
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/
COPY packages/config/package.json packages/config/
COPY packages/shared-types/package.json packages/shared-types/
COPY packages/theme-tokens/package.json packages/theme-tokens/
RUN pnpm install --frozen-lockfile --filter "@rede-is/web..."

# 2) Código + configuração dos clientes (lida de ../../clients em runtime)
COPY tsconfig.base.json ./
COPY packages packages
COPY apps/web apps/web
COPY clients clients

ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm --filter @rede-is/web build && chown -R node:node /app/apps/web/.next

ENV NODE_ENV=production
WORKDIR /app/apps/web
EXPOSE 3001
USER node

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3001/login').then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))"

CMD ["node_modules/.bin/next", "start", "-p", "3001"]
