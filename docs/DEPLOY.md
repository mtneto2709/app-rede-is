# Deploy da API e do portal web — cliente `rede-is`

Guia para colocar no ar a **API** (`apps/api`, NestJS) e o **portal web**
(`apps/web`, Next.js) do Rede IS, configurados para o cliente `rede-is`.

**O que precisamos de volta ao final:**

1. A **URL pública da API** (ex.: `https://api.redeis.app.br`). Ela é gravada no
   build do app Android, que não pode ser publicado sem ela.
2. A **URL pública do portal web** (ex.: `https://rede-is.redeis.app.br`).
3. Confirmação de que `GET <URL da API>/api/health` responde `{"status":"ok"}`
   por HTTPS com certificado válido.

> A URL da API fica **fixa dentro do app publicado na Play Store**. Trocar
> depois exige novo build e nova revisão do Google, então escolha um
> domínio definitivo.

---

## 1. Visão geral

```
            Internet (HTTPS)
                  │
          ┌───────┴────────┐  proxy reverso (Caddy/Nginx/LB) — TLS
          │                │
   api.SEU-DOMINIO   rede-is.SEU-DOMINIO
          │                │
   ┌──────▼─────┐   ┌──────▼─────┐
   │ api :3000  │◄──│ web :3001  │  (o web chama a API server-to-server)
   └──┬───┬───┬─┘   └────────────┘
      │   │   │
      │   │   └── Postgres de CONTROLE (leitura/escrita) — próprio da app
      │   └────── Sistema IS + e-SUS PEC + Tables (somente leitura, externos)
      └────────── provedores de OTP (SMS / WhatsApp / e-mail)
```

| Componente | Imagem / origem | Porta | Observação |
|---|---|---|---|
| API | `deploy/api.Dockerfile` | 3000 | prefixo de rotas `/api`; health em `/api/health` |
| Portal web | `deploy/web.Dockerfile` | 3001 | identifica o cliente pelo **subdomínio** |
| Banco de controle | Postgres 14+ (gerenciado ou o do compose) | 5432 | sessões, usuários, OTP, tenant |
| Bancos de leitura | Sistema IS, e-SUS PEC, Tables | 5432 | já existem, **somente SELECT** |

Requisitos mínimos sugeridos: 2 vCPU, 2 GB de RAM (API + web juntos), Docker 24+
com Compose v2.20+.

## 2. Antes de começar — o que pedir ao responsável do projeto

A API **não sobe** se algum item obrigatório faltar (há validação na
inicialização). Junte isto antes:

- [ ] **Credenciais de leitura do Sistema IS** (host, porta, banco, usuário só-SELECT, senha, schema).
- [ ] **Credenciais de leitura do e-SUS PEC** (idem).
- [ ] **Credenciais de leitura da base Tables** (alertas; idem).
- [ ] Liberação de rede/firewall do servidor da API até esses três bancos.
- [ ] **Pelo menos um provedor de OTP** (WhatsApp Cloud API, SMS ou e-mail). Sem
      isso o app abre, mas ninguém consegue fazer login.
- [ ] Domínio definitivo e acesso ao DNS.

Segredos **nunca** vão para o git: use `deploy/*.env` (já ignorados) ou o
secret manager da plataforma.

## 3. Domínios e DNS

- **Portal web:** o subdomínio **precisa ser exatamente `rede-is`**, por exemplo
  `rede-is.redeis.app.br`. O portal lê o primeiro pedaço do host para saber qual
  cliente carregar. Com outro subdomínio, ele carrega o cliente errado ou dá
  erro.
- **API:** qualquer nome, por exemplo `api.redeis.app.br`. A API identifica o
  cliente pelo header `x-tenant-slug`, que o app e o portal já enviam.
- Os dois precisam de **HTTPS válido**. O Android bloqueia HTTP sem TLS.

Crie os registros A/AAAA (ou CNAME) apontando para o servidor ou load balancer.

## 4. Obter o código

O deploy usa a branch `deploy/rede-is`, que contém
`clients/rede-is/`, `deploy/` e este guia.

```bash
git clone https://github.com/mtneto2709/app-rede-is.git
cd app-rede-is
git checkout deploy/rede-is
```

Os comandos abaixo rodam a partir da **raiz do repositório**.

## 5. Configurar variáveis

```bash
cp deploy/api.env.example deploy/api.env
cp deploy/web.env.example deploy/web.env
cp deploy/compose.env.example deploy/compose.env   # só se for usar o Postgres do compose
```

Preencha `deploy/api.env`. Todas as variáveis estão descritas em
`ENVIRONMENT.md`. Pontos de atenção:

| Variável | Valor |
|---|---|
| `NODE_ENV` | `production` (desliga os atalhos de desenvolvimento) |
| `API_BASE_URL` | `https://api.SEU-DOMINIO` |
| `WEB_BASE_URL` | `https://rede-is.SEU-DOMINIO` |
| `CORS_ALLOWED_ORIGINS` | `https://rede-is.SEU-DOMINIO` (separe por vírgula se houver mais) |
| `CONTROL_DATABASE_URL` | `postgresql://usuario:senha@host:5432/banco`. Com o Postgres do compose: `postgresql://redeis:<CONTROL_DB_PASSWORD>@control-db:5432/redeis_control`. Senha com `@ : /` precisa de URL-encode. |
| `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` | Dois valores **diferentes**, mín. 32 caracteres: `openssl rand -base64 48` |
| `*_DB_SSL` | `true`, salvo se o banco não aceitar TLS |

Em `deploy/web.env`, `API_BASE_URL=http://api:3000` funciona dentro do compose.
Em plataformas onde os serviços ficam separados, use a URL pública da API.

## 6. Subir com Docker Compose (uma máquina)

```bash
# Com Postgres de controle no próprio compose:
docker compose -f deploy/docker-compose.yml --env-file deploy/compose.env --profile with-db up -d --build

# Com Postgres gerenciado (sem o serviço control-db):
docker compose -f deploy/docker-compose.yml up -d --build
```

### 6.1 Criar as tabelas do banco de controle (primeiro deploy e após mudanças de schema)

O projeto ainda **não tem migrations versionadas**: o schema é aplicado com
`prisma db push`.

```bash
docker compose -f deploy/docker-compose.yml run --rm api \
  node_modules/.bin/prisma db push --schema=./prisma/schema.prisma --skip-generate
```

> Se o `db push` avisar que uma mudança apagaria dados, **pare** e fale com o
> responsável do projeto. Não use `--accept-data-loss` em produção.

Não é preciso cadastrar o cliente manualmente: a linha `rede-is` na tabela
`Tenant` é criada na primeira requisição. Se quiser antecipar:

```bash
docker compose -f deploy/docker-compose.yml run --rm api \
  node -r ts-node/register/transpile-only prisma/seed.ts rede-is
```

### 6.2 Proxy reverso com HTTPS

As portas 3000 e 3001 ficam expostas só em `127.0.0.1`. Coloque um proxy com
TLS na frente. Exemplo com **Caddy**, que emite o certificado sozinho:

```caddyfile
api.SEU-DOMINIO {
    reverse_proxy 127.0.0.1:3000
}

rede-is.SEU-DOMINIO {
    reverse_proxy 127.0.0.1:3001
}
```

Exemplo com **Nginx** (certificado via certbot):

```nginx
server {
    listen 443 ssl http2;
    server_name api.SEU-DOMINIO;
    # ssl_certificate / ssl_certificate_key ...
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
# bloco equivalente para rede-is.SEU-DOMINIO -> 127.0.0.1:3001
```

O `X-Forwarded-For` é importante: a API confia em **um** salto de proxy para
saber o IP real do usuário, usado no limite de requisições por IP. Se houver
mais de uma camada (CDN + LB + proxy), avise, porque o ajuste fica em
`apps/api/src/main.ts` (`trust proxy`).

## 7. Outras plataformas (ECS, Cloud Run, Kubernetes, Render etc.)

As imagens funcionam em qualquer orquestrador de containers:

- Build: `docker build -f deploy/api.Dockerfile -t <registry>/rede-is-api:<tag> .` e
  `docker build -f deploy/web.Dockerfile -t <registry>/rede-is-web:<tag> .`, **sempre
  com a raiz do repositório como contexto**.
- Variáveis: as mesmas de `deploy/api.env.example` e `deploy/web.env.example`.
- Health checks: API em `GET /api/health` (200); web em `GET /login` (200).
- Rode o passo 6.1 (`prisma db push`) como job único antes de liberar o tráfego.
- Plataformas que injetam `PORT`: a API escuta em `API_PORT` (padrão 3000) e o web
  em 3001 fixo. Mapeie as portas ou defina `API_PORT`.
- A API é stateless e pode ter mais de uma réplica. O rate limit é em memória,
  então cada réplica conta separadamente.

## 8. Verificação (checklist de aceite)

```bash
# 1. API viva, via HTTPS
curl -s https://api.SEU-DOMINIO/api/health
# → {"status":"ok","timestamp":"..."}

# 2. API lê a configuração do cliente rede-is (usa o banco de controle)
curl -s -H "x-tenant-slug: rede-is" https://api.SEU-DOMINIO/api/tenants/current/theme | head -c 300
# → JSON com "slug":"rede-is"

# 3. Portal carrega com a marca do cliente
curl -s -o /dev/null -w "%{http_code}\n" https://rede-is.SEU-DOMINIO/login
# → 200
```

- [ ] Os 3 testes acima passam.
- [ ] `docker compose logs api` mostra `[boot] NODE_ENV=production ... inativo | ... inativo`.
- [ ] Login de teste com um CPF real recebe o código (OTP) pelo canal configurado.
- [ ] Backup diário do banco de controle configurado.

Envie ao responsável do projeto as **duas URLs** e o resultado do checklist.

## 9. Atualizações

```bash
git pull
docker compose -f deploy/docker-compose.yml up -d --build
# se o schema do Prisma mudou (apps/api/prisma/schema.prisma), repita o passo 6.1
```

## 10. Problemas comuns

| Sintoma | Causa provável |
|---|---|
| API reinicia em loop, log com erro do `zod` | Variável obrigatória vazia ou inválida em `api.env` (o log diz qual). |
| `Cliente "rede-is" não encontrado` | A imagem foi gerada sem `clients/rede-is/theme.json`. Confira a branch. |
| Portal mostra a marca errada | O subdomínio do portal não é `rede-is`. |
| `P1001 Can't reach database server` | Firewall ou rede até o Postgres de controle ou um dos bancos de leitura. |
| Login não chega SMS/WhatsApp | Provedor de OTP não configurado ou template do WhatsApp não aprovado. |
| Usuários recebendo 429 (muitas requisições) | Proxy sem `X-Forwarded-For`, ou mais de um salto de proxy (ver 6.2). |

## Notas técnicas

- Os pacotes internos (`packages/*`) são publicados como TypeScript. A API roda
  `dist/main.js` com `ts-node` em modo *transpile-only*, que transpila esses
  pacotes em runtime. Funciona, mas a imagem leva as devDependencies.
  Melhoria futura: compilar `packages/*` para JS.
- O portal faz as chamadas à API pelo próprio servidor (BFF). Para o rate limit
  da API, todo o tráfego do portal sai de um único IP, o do container web.
- O banco de controle não tem migrations versionadas (`prisma db push`).
  Melhoria futura: adotar `prisma migrate`.
