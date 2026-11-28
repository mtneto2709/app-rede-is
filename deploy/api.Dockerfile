# Imagem da API (NestJS). Contexto de build = raiz do monorepo:
#   docker build -f deploy/api.Dockerfile -t rede-is-api .
FROM node:22-bookworm-slim

# openssl: exigido pelo engine do Prisma em runtime
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
RUN corepack enable && corepack prepare pnpm@10.33.0 --activate

WORKDIR /app

# 1) Dependências (camada cacheável)
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY packages/config/package.json packages/config/
COPY packages/shared-types/package.json packages/shared-types/
COPY packages/theme-tokens/package.json packages/theme-tokens/
RUN pnpm install --frozen-lockfile --filter "@rede-is/api..."

# 2) Código + configuração dos clientes (theme.json lido em runtime)
COPY tsconfig.base.json ./
COPY packages packages
COPY apps/api apps/api
COPY clients clients

RUN pnpm --filter @rede-is/api run prisma:generate \
  && pnpm --filter @rede-is/api build

ENV NODE_ENV=production \
    API_PORT=3000 \
    TS_NODE_TRANSPILE_ONLY=true

WORKDIR /app/apps/api
EXPOSE 3000
USER node

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.API_PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# Os pacotes internos (packages/*) são publicados como TypeScript puro;
# o ts-node (modo transpile-only) os transpila em runtime. Ver docs/DEPLOY.md.
CMD ["node", "-r", "ts-node/register/transpile-only", "dist/main.js"]
