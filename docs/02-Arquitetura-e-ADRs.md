# 02 — Arquitetura de Software e ADRs (AE Potenza)

## 1. Estilo Arquitetural: Monólito Modular Enterprise

A plataforma **Gestão de Serviços AE Potenza** adota uma arquitetura de **Monólito Modular** no backend (`NestJS + TypeScript Strict`) acoplada a uma **SPA/PWA Vue 3 + Vuetify 3** no frontend, organizados em um **monorepo `pnpm`**.

Esse modelo oferece o equilíbrio ideal para o grupo AE Potenza (16 concessionárias, 7 bandeiras, forte consistência transacional financeira e tempo real de pátio):
- **Transações ACID nativas** no PostgreSQL sem complexidade de Sagas distribuídas.
- **Fronteiras de domínio rígidas** (12 módulos NestJS isolados) que evitam acoplamento acidental e permitem extração futura de workers/serviços se necessário.
- **Contrato tipado compartilhado** via `@potenza/shared` garantindo consistência de enums, schemas e regras puras entre API e Frontend.

---

## 2. Diagramas C4 (Mermaid)

### 2.1 Nível 1 — Diagrama de Contexto

```mermaid
flowchart LR
    GESTOR["Gestor (Web / Mobile PWA)"]
    VENDEDOR["Vendedor (Web / Mobile PWA)"]
    INSTALADOR["Instalador (Mobile PWA / Modo TV)"]
    CONSULTOR["Consultor (Web / Read-Only)"]

    POTENZA["Plataforma Gestao de Servicos AE Potenza"]

    WEBPUSH["Servicos Web Push (FCM / Mozilla / Apple Push)"]
    WHATSAPP["WhatsApp (Deep Link wa.me / Cloud API futuro)"]

    GESTOR -->|"Dashboard, Aprovacoes, Comissoes, Auditoria"| POTENZA
    VENDEDOR -->|"Abertura e acompanhamento de O.S."| POTENZA
    INSTALADOR -->|"Kanban de Patio e Modo TV"| POTENZA
    CONSULTOR -->|"Consulta de Agendas e Entregas"| POTENZA

    POTENZA -->|"Alertas Push VAPID (< 36h)"| WEBPUSH
    WEBPUSH -->|"Notificacao nativa no navegador/PWA"| GESTOR
    POTENZA -->|"Mensagem padronizada de Requisicao"| WHATSAPP
```

### 2.2 Nível 2 — Diagrama de Containers

```mermaid
flowchart TB
    CLIENT["Navegador / PWA / TV Oficina"]

    subgraph EDGE["Camada de Entrada"]
        PROXY["Reverse Proxy (Nginx / TLS 1.3)"]
    end

    subgraph APP["Aplicacao AE Potenza"]
        WEB["Frontend SPA/PWA (Vue 3 + Vite + Vuetify 3 + Pinia + TanStack Query)"]
        API["Backend API & Realtime (NestJS Modular Monolith + Socket.IO)"]
    end

    subgraph DATA["Camada de Dados e Mensageria"]
        PG[("PostgreSQL 16 (Transacional + Auditoria)")]
        REDIS[("Redis 7 (Socket.IO Adapter + Rate Limit + Cache)")]
    end

    PUSH["Web Push Endpoints (VAPID)"]

    CLIENT -->|"HTTPS / WSS"| PROXY
    PROXY -->|"Assets estaticos + SW"| WEB
    PROXY -->|"/api/v1/* e /socket.io"| API
    API -->|"Prisma ORM (ACID)"| PG
    API -->|"Pub/Sub + Throttler"| REDIS
    API -->|"web-push (VAPID)"| PUSH
```

### 2.3 Nível 3 — Diagrama de Componentes da API (`apps/api`)

```mermaid
flowchart TB
    REQ["Requisicao HTTP / WebSocket"]

    subgraph PIPELINE["Pipeline Transversal (src/common)"]
        CORR["CorrelationId Middleware + Pino Logger"]
        THROTTLE["ThrottlerGuard (Rate Limit)"]
        AUTH["JwtAuthGuard"]
        ROLES["RolesGuard (RBAC)"]
        SCOPE["StoreScopeGuard (Anti-IDOR)"]
        VAL["ValidationPipe (Whitelist Strict)"]
        IDEMP["IdempotencyInterceptor"]
        ERR["ProblemDetailsFilter (RFC 7807)"]
    end

    subgraph MODULES["Modulos de Dominio (src/modules)"]
        M_AUTH["auth"]
        M_STORES["stores"]
        M_USERS["users"]
        M_CATALOG["catalog"]
        M_VENDORS["vendors"]
        M_ORDERS["orders"]
        M_APPROVALS["approvals"]
        M_COMM["commissions"]
        M_NOTIF["notifications (WS + Web Push)"]
        M_REPORTS["reports (KPIs, CSV, PDF A4)"]
        M_AUDIT["audit (Append-Only)"]
        M_HEALTH["health (Terminus)"]
    end

    subgraph INFRA["Adaptadores de Infraestrutura"]
        PRISMA["PrismaService (PostgreSQL 16)"]
        REDIS["RedisService (ioredis)"]
    end

    REQ --> CORR --> THROTTLE --> AUTH --> ROLES --> SCOPE --> VAL --> IDEMP --> MODULES
    MODULES --> PRISMA
    MODULES --> REDIS
    MODULES -.->|"Excecoes"| ERR
```

---

## 3. Estrutura de Pastas do Monorepo

```text
potenza/
├── AGENTS.md                        # Regras persistentes de governanca para agentes
├── package.json                     # Scripts raiz do monorepo (pnpm workspaces)
├── pnpm-workspace.yaml              # Declaracao de apps/* e packages/*
├── tsconfig.base.json               # Configuracao TypeScript strict compartilhada
├── eslint.config.mjs                # Lint unificado (TS + Vue + regras de seguranca)
├── .prettierrc.json                 # Formatacao padronizada
├── .editorconfig                    # Padrao de indentacao e EOL
├── .env.example                     # Variaveis de ambiente documentadas (sem segredos)
├── docs/                            # Suite completa de engenharia (01 a 08)
├── infra/
│   ├── docker-compose.yml           # PostgreSQL 16 + Redis 7 (dev/homolog)
│   ├── Dockerfile.api               # Build multi-stage otimizado para NestJS
│   ├── Dockerfile.web               # Build multi-stage Vue 3 + Nginx SPA/PWA
│   ├── nginx.web.conf               # Headers de seguranca + fallback SPA
│   └── postgres/init/               # Scripts de inicializacao e extensoes do banco
├── packages/
│   └── shared/                      # @potenza/shared: enums, DTO types, regras puras
│       └── src/
│           ├── constants/           # Timezone, SLA 36h, margens (70/30 e 100/0)
│           ├── enums/               # Roles, Status, Categorias, Pix, Notificacoes
│           ├── domain/              # Calculo financeiro em centavos + regras de data
│           ├── schemas/             # Schemas Zod compartilhados
│           └── utils/               # Mascaramento LGPD, formatacao BRL/CPF/Pix
├── apps/
│   ├── api/                         # @potenza/api: NestJS Monolito Modular
│   │   ├── prisma/
│   │   │   ├── schema.prisma        # Schema completo validado (models, enums, indices)
│   │   │   └── seed.ts              # Seed idempotente (7 bandeiras, 16 lojas, 27 servicos)
│   │   └── src/
│   │       ├── config/              # Validacao de env (Zod) e configuracoes tipadas
│   │       ├── common/              # Guards, decorators, RFC 7807 filter, logger, pipes
│   │       ├── prisma/              # PrismaModule / PrismaService
│   │       ├── redis/               # RedisModule / RedisService
│   │       └── modules/             # 12 dominios isolados
│   │           ├── auth/
│   │           ├── stores/
│   │           ├── users/
│   │           ├── catalog/
│   │           ├── vendors/
│   │           ├── orders/
│   │           ├── approvals/
│   │           ├── commissions/
│   │           ├── notifications/
│   │           ├── reports/
│   │           ├── audit/
│   │           └── health/
│   └── web/                         # @potenza/web: Vue 3 + Vuetify 3 + PWA
│       └── src/
│           ├── plugins/             # Vuetify 3 theme, Pinia, Vue Query, Router
│           ├── layouts/             # AppShell (Sidebar/Topbar), AuthLayout, TvLayout
│           ├── stores/              # Pinia stores (auth, storeScope, ui)
│           ├── services/            # HTTP client (Axios/Fetch com refresh), Socket client
│           ├── features/            # Modulos funcionais alinhados aos dominios da API
│           └── styles/              # Tokens globais, acessibilidade, Modo TV
```

### 3.1 Regras de Acoplamento entre Módulos (NestJS)

1. **Dependência apenas via Services públicos**: um módulo nunca importa `Prisma` para alterar tabelas pertencentes a outro domínio sem passar pelo serviço/contrato daquele domínio (exceto leituras agregadas em `reports`).
2. **Auditabilidade centralizada**: `AuditService` expõe `record(tx, entry)` aceitando o `Prisma.TransactionClient` para que mutação + auditoria rodem sempre na mesma transação atômica.
3. **Notificações desacopladas**: `orders` e `approvals` disparam eventos tipados para `notifications` após o commit da transação (nunca enviar WebSocket/Push antes do commit no PostgreSQL para evitar notificações fantasmas em caso de rollback).
4. **Mappers por Perfil obrigatórios**: todo retorno de `orders`, `reports` e `vendors` passa por um mapper explícito que recebe `actor.role` e omite campos financeiros/PII proibidos.

---

## 4. Architecture Decision Records (ADRs)

### ADR-001 — Monólito Modular NestJS em vez de Microsserviços

- **Status**: Aceito
- **Contexto**: O sistema atende 16 concessionárias com forte necessidade de consistência transacional entre O.S., aprovações `< 36h`, comissões e auditoria imutável.
- **Decisão**: Adotar **Monólito Modular em NestJS** com 12 módulos de domínio desacoplados e banco PostgreSQL único.
- **Alternativas Descartadas**: Microsserviços distribuídos (alto overhead operacional, transações distribuídas complexas, duplicação de RBAC/escopo de lojas e latência desnecessária para ~200 usuários simultâneos).
- **Consequências**: Deploy simplificado, transações ACID nativas, tipagem end-to-end e fronteiras limpas que permitem extrair `notifications` ou `reports` para workers futuros sem reescrita.

### ADR-002 — PostgreSQL 16 + Prisma ORM com Migrations Versionadas

- **Status**: Aceito
- **Contexto**: Necessidade de tipos decimais exatos, constraints relacionais fortes, índices compostos para consultas quentes de agenda/Kanban e histórico auditável.
- **Decisão**: Usar **PostgreSQL 16** com **Prisma ORM**, migrations SQL versionadas no Git e seed 100% idempotente (`upsert`).
- **Alternativas Descartadas**: MongoDB/NoSQL (fraco para integridade referencial financeira e agregações relacionais de comissões); TypeORM (menor previsibilidade de tipagem gerada e histórico de regressões em migrations).
- **Consequências**: Tipagem estática garantida na compilação, suporte nativo a `@db.Decimal(12, 2)`, `@db.Date`, `JsonB` para snapshots de auditoria e fácil uso de SQL parametrizado em agregações pesadas de dashboard.

### ADR-003 — PWA + Web Push (VAPID) em vez de App Nativo/Híbrido (Ionic/Capacitor)

- **Status**: Aceito
- **Contexto**: Usuários operam em computadores da concessionária, tablets/celulares no pátio, smart TVs na oficina e dispositivos pessoais de gestores (Android e iOS). Gestores precisam receber alertas imediatos para aprovações `< 36h`.
- **Decisão**: Entregar **Vue 3 PWA (`vite-plugin-pwa`)** com **Web Push padrão W3C (VAPID via `web-push`)** e abstração `NotificationChannelPort` preparada para plugar E-mail transacional ou WhatsApp Cloud API futuramente.
- **Alternativas Descartadas**: Ionic/Capacitor ou React Native (custo de manutenção de builds nativos, aprovação em App Store/Play Store, fricção de atualização em 16 lojas).
- **Consequências**: Distribuição instantânea via URL corporativa, atualização atômica, suporte a Push no Desktop, Android e iOS 16.4+ (quando instalado na Tela de Início). **Mitigação iOS**: exibir banner orientativo de instalação na Tela de Início para gestores em Safari iOS e manter fallback visual/sonoro via WebSocket na sessão ativa.

### ADR-004 — Cancelamento Lógico Obrigatório (Zero Hard Delete)

- **Status**: Aceito
- **Contexto**: O.S., aprovações e comissões têm impacto financeiro, fiscal interno e trabalhista/comercial (repasse de comissões via Pix).
- **Decisão**: Proibir fisicamente qualquer exclusão (`DELETE`) em `service_orders`, `order_approvals`, `commission_closings`, `commission_entries` e `audit_logs`. Cancelamentos exigem motivo obrigatório e metadados de autor/timestamp; cadastros usam `is_active = false` / `deleted_at`.
- **Consequências**: Rastreabilidade completa de ponta a ponta e proteção contra perda acidental ou fraude interna. Requer que todas as consultas operacionais filtrem corretamente `status != CANCELADO` ou `is_active = true` conforme o caso de uso.

### ADR-005 — Precisão Decimal (`DECIMAL(12,2)`) e Aritmética em Centavos Inteiros

- **Status**: Aceito
- **Contexto**: Cálculos em ponto flutuante binário (`IEEE 754`) produzem erros de arredondamento (`19.99 * 0.70 = 13.992999999999999`) inaceitáveis em relatórios financeiros e fechamento de comissões.
- **Decisão**: Persistir todos os valores monetários como `DECIMAL(12,2)` no PostgreSQL e executar cálculos no domínio via aritmética inteira de **centavos** (`SafeInt` em `@potenza/shared`) com arredondamento `HALF_UP` determinístico.
- **Consequências**: Zero discrepância entre banco, API, CSV e PDF A4; payloads trafegam valores monetários como strings decimais canônicas (ex.: `"1250.00"`) ou centavos explícitos, evitando coerção insegura de float.

### ADR-006 — Redis 7 para Escalabilidade de WebSockets e Proteção de API

- **Status**: Aceito
- **Contexto**: A atualização em tempo real do Kanban, Modo TV e badges de aprovação precisa suportar múltiplas réplicas da API sem perda de eventos entre instâncias, além de rate limiting consistente.
- **Decisão**: Incluir **Redis 7** desde a Fase 0, preparando `@socket.io/redis-adapter` para pub/sub entre nós da API e armazenamento compartilhado para `@nestjs/throttler`.
- **Consequências**: Escalabilidade horizontal pronta sem refatoração futura; adiciona dependência de infraestrutura monitorada em `/api/v1/health/ready`.

### ADR-007 — Dual-Token Auth com Refresh Token em Cookie HttpOnly e Detecção de Reuso

- **Status**: Aceito
- **Contexto**: Armazenar JWT de longa duração em `localStorage` expõe sessões a ataques XSS, especialmente em terminais compartilhados de concessionárias.
- **Decisão**: Access Token JWT curto (15 min) mantido apenas em memória no frontend + Refresh Token persistido em hash SHA-256 no banco (`refresh_tokens`) entregue exclusivamente em cookie `HttpOnly`, `Secure`, `SameSite=Lax`, com rotação a cada uso e revogação de toda a família (`family_id`) se um token antigo for reapresentado.
- **Consequências**: Mitiga roubo silencioso de sessão, permite revogação imediata ao desativar um funcionário e mantém UX contínua via refresh transparente.
