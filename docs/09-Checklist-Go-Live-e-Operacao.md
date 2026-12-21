# 09 — Checklist de Go-Live, Deploy em Produção e Runbook Operacional (AE Potenza)

Este runbook consolida todos os requisitos de infraestrutura, segurança, observabilidade, backup/restore e implantação assistida para o lançamento em produção da plataforma **Gestão de Serviços AE Potenza** (7 bandeiras / 16 concessionárias / 27 serviços oficiais).

---

## 1. Matriz de Variáveis de Ambiente Obrigatórias (Produção)

> [!CAUTION]
> **Nunca** reutilize segredos de desenvolvimento (`.env.example`) e **nunca** versione arquivos `.env` no Git. Todos os segredos devem ser gerados criptograficamente e armazenados no Cofre de Segredos do provedor (ou arquivo `/etc/potenza/api.env` com permissão `chmod 600` em VPS).

| Variável | Obrigatória | Exemplo / Regra de Produção | Observação de Segurança |
| :--- | :---: | :--- | :--- |
| `NODE_ENV` | Sim | `production` | Bloqueia fallback de `JWT_ACCESS_SECRET` e oculta stack traces no `ProblemDetailsFilter`. |
| `TZ` | Sim | `America/Sao_Paulo` | Alinha logs e runtime ao fuso oficial (regras de domínio já forçam SP independente do SO). |
| `API_PORT` | Sim | `3000` | Porta interna atrás do Nginx/Load Balancer (não expor diretamente na internet). |
| `DATABASE_URL` | Sim | `postgresql://potenza_app:***@db-host:5432/potenza_prod?schema=public&sslmode=require&connection_limit=20&pool_timeout=15` | Usar TLS (`sslmode=require`), pool controlado (`connection_limit`, `pool_timeout`) e usuário sem `SUPERUSER`. Em produção, boot aborta (fail-fast) se contiver senha placeholder. |
| `REDIS_URL` | Sim | `redis://:***@redis-host:6379` (ou `rediss://`) | Obrigatório para `@socket.io/redis-adapter` (escalabilidade horizontal de WebSockets). |
| `JWT_ACCESS_SECRET` | Sim | `openssl rand -base64 48` (>= 32 chars) | Assina Access Tokens JWT (15 min, apenas em memória no frontend). Boot aborta em produção se ausente, < 32 chars ou placeholder. |
| `JWT_REFRESH_SECRET` | Sim | `openssl rand -base64 48` (>= 32 chars) | Obrigatório e distinto de `JWT_ACCESS_SECRET` em produção (fail-fast no boot). Refresh tokens opacos rotacionados com detecção de reuso por `family_id`. |
| `CORS_ORIGINS` | Sim | `https://servicos.aepotenza.com.br` | Origem exata HTTPS; boot aborta em produção se vazio, contiver `*` ou `localhost`/`127.0.0.1`. |
| `HOUSEKEEPING_ENABLED` / `HOUSEKEEPING_INTERVAL_HOURS` | Opcional | `true` / `6` | Limpeza automática apenas de `refresh_tokens` expirados/revogados, `idempotency_keys` vencidos e `notification_deliveries` > 90 dias (`audit_logs` nunca é alterado). Também executável sob demanda via `pnpm prisma:cleanup`. |
| `COOKIE_SECURE` | Sim | `true` | Exige HTTPS para trafegar o cookie de Refresh Token (`HttpOnly; Secure; SameSite=Lax`). |
| `COOKIE_SAME_SITE` | Sim | `lax` | Use `strict` ou `lax` quando API e Web compartilham domínio/subdomínio; `none` apenas com HTTPS + domínios distintos. |
| `COOKIE_DOMAIN` | Opcional | `.aepotenza.com.br` | Necessário somente se API (`api.aepotenza.com.br`) e Web (`servicos.aepotenza.com.br`) estiverem em subdomínios diferentes. |
| `VAPID_SUBJECT` | Sim | `mailto:ti@aepotenza.com.br` | Identidade técnica exigida pelos serviços Push (FCM/APNs/Mozilla). |
| `VAPID_PUBLIC_KEY` | Sim | Gerada via `pnpm --filter @potenza/api vapid:generate` | Exposta ao PWA via `GET /api/v1/notifications/vapid-public-key`. |
| `VAPID_PRIVATE_KEY` | Sim | Gerada via `pnpm --filter @potenza/api vapid:generate` | **Sigilo máximo** — nunca expor em frontend ou logs. |
| `LOG_LEVEL` | Sim | `info` | JSON estruturado via `nestjs-pino` com redação automática de PII/segredos. |
| `THROTTLE_TTL_MS` / `THROTTLE_LIMIT` | Sim | `60000` / `120` | Proteção anti-abuso e força bruta em rotas autenticadas e login. |
| `VITE_API_BASE_URL` | Build Web | `/api/v1` (mesmo domínio via Nginx) ou `https://api.aepotenza.com.br/api/v1` | Injetada em tempo de build do Docker (`infra/Dockerfile.web`). |
| `VITE_WS_URL` | Build Web | `""` (mesmo domínio) ou `https://api.aepotenza.com.br` | Namespace `/realtime` sobre WSS (`wss://`). |

### Geração Rápida de Segredos e Chaves VAPID
```bash
# Segredos JWT (executar em terminal seguro)
openssl rand -base64 48
openssl rand -base64 48

# Par de chaves VAPID para Web Push (Android, Desktop e iOS 16.4+ PWA)
pnpm --filter @potenza/api vapid:generate
```

---

## 2. Arquitetura de Deploy Recomendada (CNPJ do Cliente)

Para total soberania de dados (LGPD) e previsibilidade de custos para o Grupo AE Potenza, provisionar a infraestrutura diretamente sob a conta/CNPJ do cliente em um de dois modelos:

### Opção A — Nuvem Gerenciada (Recomendada para Alta Disponibilidade)
- **Computação**: Google Cloud Run / AWS ECS Fargate / Azure Container Apps rodando as imagens multi-stage `infra/Dockerfile.api` (mínimo 2 réplicas para zero-downtime) e `infra/Dockerfile.web` (ou CDN + Storage).
- **Banco de Dados**: PostgreSQL 16 gerenciado (Cloud SQL / Amazon RDS) com backup automatizado, Point-in-Time Recovery (PITR) de 7 dias e armazenamento criptografado em repouso.
- **Redis**: Redis 7 gerenciado (Memorystore / ElastiCache) em VPC privada para `@socket.io/redis-adapter`.

### Opção B — VPS Linux Dedicada (Custo Fixo Previsível)
- **Especificação mínima**: 4 vCPU, 8 GB RAM, 100 GB SSD NVMe, Ubuntu 24.04 LTS, firewall UFW liberando apenas `80/tcp`, `443/tcp` e SSH restrito por chave/VPN.
- **Containers**: Docker Engine + Docker Compose v2 executando `postgres:16-alpine`, `redis:7-alpine`, `potenza-api` e `potenza-web` em rede bridge interna (sem expor portas `5432` ou `6379` para a internet).

### Opção C — Railway (PaaS com Rede Privada IPv6)
- **Serviço API (`infra/Dockerfile.api`)**:
  - Escuta automaticamente em `HOST=::` (dual-stack IPv6 + IPv4) em `NODE_ENV=production` e aceita `PORT` (ou `API_PORT`, padrão `3000`), respondendo na rede privada `*.railway.internal`.
  - **Pre-deploy Command**: `pnpm --filter @potenza/api prisma:migrate:deploy`.
  - **Seeds via `railway ssh` / `railway run`**:
    - Oficial: `pnpm --filter @potenza/api prisma:seed` e `pnpm --filter @potenza/api prisma:bootstrap-admin`.
    - Homologação/Demo (somente fora de produção real): `ALLOW_DEMO_SEED=true pnpm --filter @potenza/api prisma:seed:demo` (ou `NODE_ENV=development pnpm --filter @potenza/api prisma:seed:demo`).
- **Serviço Web (`infra/Dockerfile.web`)**:
  - Container não-root (UID 101, porta `8080` ou `${PORT}`) com template Nginx dinâmico (`/etc/nginx/templates/default.conf.template`).
  - Definir `API_UPSTREAM=<servico-api>.railway.internal:3000` (e opcionalmente `NGINX_DNS_RESOLVER=[fd12::10]`, já padrão) para proxy reverso dinâmico same-origin de `/api/` e `/socket.io/` (WebSockets + cookies `HttpOnly; Secure` no Safari iOS/Android).

---

## 3. Reverse Proxy Nginx + HTTPS (TLS 1.2/1.3) + WebSocket Upgrade

Configuração de borda pronta em `infra/nginx.edge.conf` (com Certbot/Let's Encrypt) servindo Web PWA (container não-root `nginxinc/nginx-unprivileged` na porta interna `8080` com `no-cache` em `sw.js`, `registerSW.js`, `manifest.webmanifest` e `index.html`), REST API (`/api/`) e Socket.IO (`/socket.io/`) sob o mesmo domínio HTTPS (`https://servicos.aepotenza.com.br`), eliminando complexidade de CORS cross-domain e maximizando compatibilidade de cookies `HttpOnly` no Safari iOS:

```nginx
map $http_upgrade $connection_upgrade {
    default upgrade;
    ''      close;
}

server {
    listen 80;
    server_name servicos.aepotenza.com.br;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name servicos.aepotenza.com.br;

    ssl_certificate     /etc/letsencrypt/live/servicos.aepotenza.com.br/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/servicos.aepotenza.com.br/privkey.pem;
    ssl_protocols       TLSv1.2 TLSv1.3;
    ssl_prefer_server_ciphers on;

    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
    add_header X-Frame-Options "DENY" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;

    client_max_body_size 5m;

    # Backend REST API
    location /api/ {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 60s;
    }

    # Socket.IO / Realtime WebSockets (Kanban, Modo TV, Badges < 36h)
    location /socket.io/ {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $connection_upgrade;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }

    # Frontend Vue 3 + PWA (Nginx container)
    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

---

## 4. Procedimento de Bootstrap Inicial (Zero-Erro)

Execute uma única vez na janela de implantação:

1. **Aplicar migrations versionadas (nunca usar `migrate dev` ou `db push` em produção):**
   ```bash
   pnpm --filter @potenza/api prisma:migrate:deploy
   ```
2. **Popular seed oficial idempotente (7 bandeiras, 16 concessionárias, 27 serviços e `commission_settings` padrão 5%/2%):**
   ```bash
   pnpm --filter @potenza/api prisma:seed
   ```
   > **DX Local (`.env` automático)**: todos os scripts Prisma (`seed.ts`, `bootstrap-admin.ts` e `seed-demo.ts`) importam `apps/api/prisma/load-env.ts`, carregando automaticamente `apps/api/.env` e, como fallback, o `.env` da raiz sem sobrescrever variáveis já definidas em CI/Docker.

   > [!WARNING]
   > **Ambiente de Demonstração / Homologação (`prisma:seed:demo`)**: exclusivamente fora de produção (`NODE_ENV !== 'production'`), é possível executar `pnpm --filter @potenza/api prisma:seed:demo` para popular dados fiscais fictícios realistas nas 16 lojas, 4 perfis de demonstração (`Potenza@2026`), 10 vendedores com os 3 modelos de comissão e 18 O.S. com datas dinâmicas (2 aprovações `< 36h`, 2 alertas de SLA crítico e O.S. concluídas prontas para Comissões). O script possui trava de segurança obrigatória e aborta imediatamente se `NODE_ENV=production`.
3. **Criar o 1º Gestor Global (`all_stores = true`, `must_change_password = true`):**
   ```bash
   BOOTSTRAP_ADMIN_NAME="Diretoria AE Potenza" \
   BOOTSTRAP_ADMIN_CPF="<CPF_11_DIGITOS>" \
   BOOTSTRAP_ADMIN_EMAIL="diretoria@aepotenza.com.br" \
   BOOTSTRAP_ADMIN_PASSWORD="<SENHA_TEMPORARIA_FORTE>" \
   pnpm --filter @potenza/api prisma:bootstrap-admin
   ```
4. **Higiene Pós-Bootstrap:**
   - Acessar `https://servicos.aepotenza.com.br/login`, efetuar o 1º login e concluir a troca obrigatória de senha (`/first-access`).
   - **Remover imediatamente** quaisquer variáveis `BOOTSTRAP_ADMIN_*` do ambiente de produção.
5. **Validação de Saúde Pós-Deploy:**
   - `curl -fsS https://servicos.aepotenza.com.br/api/v1/health/live` → `200 OK`
   - `curl -fsS https://servicos.aepotenza.com.br/api/v1/health/ready` → `200 OK` (PostgreSQL + Redis saudáveis, timeout 2,5s e erros sanitizados em produção)
   - Confirmar `https://servicos.aepotenza.com.br/sw.js`, `registerSW.js`, `manifest.webmanifest` e `index.html` servidos com `Cache-Control: no-cache, no-store, must-revalidate`.

---

## 5. Estratégia de Backup Automatizado e Teste de Restore (PostgreSQL 16)

- **Frequência**: Backup lógico completo diário às `03:00` (`America/Sao_Paulo`) via `pg_dump` em formato custom comprimido (`-Fc`), acrescido de snapshots de disco/PITR quando em nuvem gerenciada.
- **Retenção**: 30 dias diários + 12 backups mensais (retidos em bucket criptografado fora do servidor principal — ex.: S3/GCS com Object Lock/Versionamento).

### Script de Backup Diário (`/usr/local/bin/potenza-backup.sh`)
```bash
#!/usr/bin/env bash
set -euo pipefail
STAMP=$(TZ=America/Sao_Paulo date +"%Y%m%d-%H%M%S")
OUT_FILE="/var/backups/potenza/potenza_${STAMP}.dump"

mkdir -p /var/backups/potenza
pg_dump --format=custom --no-owner --no-privileges "$DATABASE_URL" -f "$OUT_FILE"
sha256sum "$OUT_FILE" > "${OUT_FILE}.sha256"

# Enviar para storage offsite (ajustar bucket do CNPJ AE Potenza)
# gcloud storage cp "$OUT_FILE" "${OUT_FILE}.sha256" gs://potenza-prod-backups/postgres/

# Remover arquivos locais com mais de 14 dias
find /var/backups/potenza -type f -mtime +14 -delete
```

### Protocolo Mensal de Teste de Restore (Obrigatório)
Backup não testado não é backup. No 1º dia útil de cada mês, restaurar o dump mais recente em um banco isolado de homologação e validar contagens críticas:
```bash
createdb potenza_restore_drill
pg_restore --clean --if-exists --no-owner -d potenza_restore_drill /var/backups/potenza/potenza_ULTIMO.dump
psql -d potenza_restore_drill -c "
  SELECT
    (SELECT count(*) FROM stores) AS stores,
    (SELECT count(*) FROM service_catalog) AS services,
    (SELECT count(*) FROM service_orders) AS orders,
    (SELECT count(*) FROM commission_closings) AS closings,
    (SELECT count(*) FROM audit_logs) AS audit_logs;
"
dropdb potenza_restore_drill
```

---

## 6. Monitoramento, Logs e Rotação de Segredos

### Health Checks e Alertas
- **Liveness**: `GET /api/v1/health/live` (intervalo 30s — reinicia container se falhar 3x consecutivas).
- **Readiness**: `GET /api/v1/health/ready` (intervalo 30s — verifica conectividade real com PostgreSQL e Redis; dispara alerta imediato ao TI em caso de falha).
- **Métricas de Alerta Recomendadas**:
  - Taxa de erros `5xx` > 1% em janela de 5 min.
  - Latência p95 de `GET /api/v1/reports/dashboard` > 800 ms.
  - Uso de disco do PostgreSQL > 75% ou RAM > 80%.
  - Falha no cron de backup diário (monitor via Dead Man's Switch / Healthchecks.io).

### Logs Estruturados e Conformidade LGPD
- Logs emitidos em JSON (`stdout`) via `nestjs-pino` com `requestId`, `durationMs` e redação obrigatória de `password`, `cpf`, `pixKey`, `authorization` e `cookie`.
- Ingestão recomendada para Grafana Loki / Cloud Logging / Datadog com retenção operacional de 90 dias (enquanto `audit_logs` no PostgreSQL mantém trilha de negócio imutável append-only).

### Rotação Periódica de Segredos
- **A cada 180 dias (ou imediatamente em suspeita de vazamento)**:
  - Rotacionar `JWT_ACCESS_SECRET` e `JWT_REFRESH_SECRET` (força re-login seguro de todas as sessões).
  - Rotacionar credenciais de `DATABASE_URL` e `REDIS_URL` com janela coordenada.
  - Chaves VAPID (`VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY`): rotacionar apenas em caso de comprometimento (exige re-assinatura de Web Push nos dispositivos dos gestores).

---

## 7. Checklist de Rollout e Treinamento das 16 Concessionárias

### Fase A — Pré-Implantação (D-3 a D-1)
- [ ] DNS configurado (`servicos.aepotenza.com.br`) com certificado HTTPS válido e renovação automática testada.
- [ ] Pipeline GitHub Actions (`CI — Gestao de Servicos AE Potenza`) 100% verde na branch `main` (commitlint, testes, build PWA, Docker build e E2E Playwright + axe-core).
- [ ] Migrations + Seed das 7 bandeiras / 16 concessionárias / 27 serviços aplicados e conferidos.
- [ ] Preços-base dos 27 serviços revisados pelo Gestor Master em **Catálogo (27 Serviços)**.
- [ ] Percentuais de comissão (`% AC` e `% Veic`) confirmados em **Comissões & Pix → Parâmetros**.
- [ ] Base inicial de vendedores AC/Veic e chaves Pix importada via CSV em **Vendedores & Pix** e conferida.
- [ ] Contas de `GESTOR`, `VENDEDOR`, `INSTALADOR` e `CONSULTOR` cadastradas com escopo exato de lojas (princípio do menor privilégio).

### Fase B — Piloto Controlado (Semana 1 — 2 Lojas Piloto, ex.: `FIAT NP` e `JEEP VR`)
- [ ] Validar abertura de O.S. normal, O.S. mista (`GERAL` + `INSULFILM` com split automático) e O.S. urgente `< 36h`.
- [ ] Instalar o PWA nos celulares dos Gestores (Android via Chrome; iPhone iOS 16.4+ via Safari → **Compartilhar → Adicionar à Tela de Início**), ativar alertas e validar recebimento real do **Push de Teste** e do alerta `< 36h`.
- [ ] Configurar monitor de oficina em tela cheia no **Modo TV Oficina** (`/tv`) e validar atualização instantânea via WebSocket ao avançar um card no Kanban.
- [ ] Validar conferência de sigilo: logar como `VENDEDOR`, `INSTALADOR` e `CONSULTOR` confirmando ausência absoluta de `Valor RC`, margem, lucro e chaves Pix completas.
- [ ] Simular 1º fechamento quinzenal em **Comissões & Pix**, exportar planilha CSV Pix e conferir integridade dos snapshots.

### Fase C — Expansão para as 16 Concessionárias (Semana 2 — Go-Live Full)
- [ ] Liberar acesso das demais 14 concessionárias por bandeira (`FIAT`, `JEEP`, `RAM`, `LEAP`, `OMODA`, `MG`, `KIA`).
- [ ] Sessão rápida de treinamento (20 min por perfil):
  - **Vendedores**: abertura de O.S., bloqueios de data/08:00, justificativa `< 36h`, Requisição WhatsApp.
  - **Instaladores**: uso mobile no pátio (`Iniciar Aplicação` / `Concluir Serviço` + observações técnicas).
  - **Consultores**: acompanhamento somente leitura de prazos e entregas.
  - **Gestores**: Dashboard Executivo, Inbox `< 36h`, exportações CSV/PDF A4 Paisagem e Fechamento de Comissões & Pix.
- [ ] Confirmar execução do 1º backup automático noturno e realizar o 1º restore drill documentado.
