# 06 — Segurança, LGPD, Observabilidade e Hardening

## 1. Matriz de Ameaças (STRIDE Simplificado — AE Potenza)

| Ameaça (STRIDE) | Vetor no Contexto AE Potenza | Mitigação Arquitetural Obrigatória |
| :--- | :--- | :--- |
| **S — Spoofing** (Falsificação) | Tentativa de login por força bruta com CPF/e-mail ou roubo de token em terminal compartilhado da concessionária. | Hash Argon2id; rate limiting por IP e conta + lockout progressivo; Access Token curto (15m) apenas em memória; Refresh Token em cookie `HttpOnly`/`Secure`/`SameSite=Lax` com rotação e detecção de reuso por família. |
| **T — Tampering** (Adulteração) | Vendedor manipulando `valor_rc`, `status` ou `serviceDate` no payload, ou alteração/exclusão de histórico de comissão. | Cálculo financeiro e travas de data 100% no backend; `ValidationPipe` (`whitelist` + `forbidNonWhitelisted`); `audit_logs` append-only (`REVOKE UPDATE, DELETE`); zero hard delete; `version` otimista no Kanban. |
| **R — Repudiation** (Repúdio) | Disputa sobre quem aprovou prazo `< 36h`, quem cancelou O.S. ou quem marcou comissão como paga. | Toda mutação grava `audit_logs` na mesma `prisma.$transaction` com `actor_id`, `actor_role`, `before_json`, `after_json`, `ip_address`, `user_agent`, `correlation_id` e timestamp UTC. |
| **I — Information Disclosure** (Vazamento) | `VENDEDOR`/`INSTALADOR` vendo `valor_rc`/margem/Pix; acesso cruzado entre lojas (IDOR); dados PII vazando em logs ou CSV/PDF. | `StoreScopeGuard` + `RolesGuard` obrigatórios; Payload Stripping via DTO Mappers dedicados por perfil; `nestjs-pino` redact; isolamento de salas WebSocket; mascaramento de PII. |
| **D — Denial of Service** (Indisponibilidade) | Exportações massivas, listagens sem paginação, flood de requisições ou conexões WebSocket abusivas. | Paginação obrigatória (`limit <= 100`); `@nestjs/throttler` com Redis; índices compostos no Postgres; limites de payload JSON e upload CSV (ex.: 2 MB); timeouts de query. |
| **E — Elevation of Privilege** (Escalação) | `GESTOR` regional tentando criar usuário `all_stores=true`, ou `INSTALADOR` tentando aprovar O.S. | Verificação explícita de hierarquia de escopo em `UsersService` (somente `GESTOR` com `all_stores=true` pode conceder `all_stores=true` ou gerenciar catálogo global); guards declarativos em 100% das rotas. |

---

## 2. Checklist Anti-IDOR e Isolamento Multi-Loja

O isolamento entre as 16 concessionárias é reforçado em **três camadas independentes** (Defesa em Profundidade):

1. **Camada de Rota (`StoreScopeGuard`)**:
   - Extrai `storeId` / `storeIds` de `params`, `query` e `body`.
   - Se `user.allStores === false`, valida se todos os `storeId`s informados pertencem a `user.storeIds`; caso contrário, lança `403 STORE_SCOPE_FORBIDDEN`.
2. **Camada de Consulta (Repository / Prisma Where)**:
   - Toda consulta de leitura ou busca por ID (`GET /orders/:id`, `PATCH /orders/:id/status`, `POST /approvals/:id/approve`) **DEVE** incluir filtro explícito `storeId: { in: allowedStoreIds }` quando `!user.allStores`, em vez de apenas buscar por `id` e checar depois.
3. **Camada de Tempo Real (WebSocket Gateway)**:
   - Ao receber `store.subscribe`, o servidor valida contra o banco/sessão se o `storeId` pertence ao usuário antes de executar `client.join("room:store:<storeId>")`.
   - Inscrição em `room:store:<storeId>:managers` exige adicionalmente `role === GESTOR`.

---

## 3. Governança LGPD e Proteção de Dados Pessoais

### 3.1 Inventário de Dados Sensíveis e Regras de Tratamento
- **Titulares abrangidos**: colaboradores (`users`), vendedores automotivos (`vendors`) e clientes finais da concessionária (`service_orders.customer_*`).
- **Base legal principal**: Execução de contrato / obrigação legal e regulatória (controles fiscais e trabalhistas/comerciais de repasse) e legítimo interesse operacional.
- **Minimização**: Coletar apenas campos estritamente necessários à operação de oficina e faturamento.

### 3.2 Redação, Mascaramento e Criptografia
- **Em trânsito**: TLS 1.3 obrigatório no reverse proxy (HTTPS e WSS) + conexão PostgreSQL com `sslmode=require` em produção.
- **Em repouso**: Criptografia de volume no banco/backups (AES-256) e opção de criptografia em nível de aplicação (`AES-256-GCM`) para chaves sensíveis de Push (`auth_secret`/`p256dh_key`) e segredos.
- **Mascaramento de exibição** (`@potenza/shared`):
  - CPF: `12345678901` → `***.456.789-**`
  - E-mail: `joao.silva@potenza.com.br` → `jo***@potenza.com.br`
  - Chave Pix em listagens: mascaramento parcial conforme tipo (`CPF`, `EMAIL`, `PHONE`, `EVP`), exibindo chave integral apenas sob demanda auditada para `GESTOR` na tela de repasse.

### 3.3 Retenção e Anonimização (Compatível com Zero Hard Delete)
- Registros financeiros e O.S. são retidos pelo prazo fiscal/contábil corporativo (ex.: **5 anos**).
- Após o prazo de retenção ou solicitação válida de titular (quando não houver impedimento legal), executa-se **anonimização irreversível in-place** apenas nas colunas PII de cliente (`customer_name = "TITULAR ANONIMIZADO"`, `customer_phone = null`) preservando integridade financeira (`gross_amount`, `rc_amount`, `margin_amount`) e estatísticas históricas sem realizar `DELETE`.

---

## 4. Observabilidade, Logs Estruturados e Auditoria Imutável

### 4.1 Configuração Obrigatória do `nestjs-pino`
Todos os logs de produção são emitidos em **JSON estruturado** contendo:
- `correlationId` (`requestId`)
- `method`, `url`, `statusCode`, `durationMs`
- `userId`, `userRole`, `storeId` (quando autenticado)
- `service: "potenza-api"`, `env`

**Caminhos de Redação (`redact.paths`) obrigatórios**:
```ts
[
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  '*.password',
  '*.passwordHash',
  '*.currentPassword',
  '*.newPassword',
  '*.cpf',
  '*.pixKey',
  '*.pix_key',
  '*.vendorAcPixKeySnapshot',
  '*.vendorVeicPixKeySnapshot',
  '*.refreshToken',
  '*.token',
  '*.authSecret',
  '*.p256dhKey',
]
```

### 4.2 Trilha de Auditoria (`audit_logs`)
- Tabela **append-only**: toda ação crítica (`AUTH_LOGIN`, `AUTH_REFRESH_REUSE`, `ORDER_CREATED`, `ORDER_STATUS_CHANGED`, `ORDER_CANCELED`, `APPROVAL_APPROVED`, `APPROVAL_REJECTED`, `COMMISSION_CLOSED`, `COMMISSION_PAID`, `USER_UPDATED`, `VENDOR_IMPORTED`) grava entrada atômica na mesma transação.
- Antes de gravar `before_json` / `after_json`, um sanitizador remove `passwordHash` e segredos de token.
- No PostgreSQL de produção, o usuário da aplicação não possui privilégios de `UPDATE`, `DELETE` ou `TRUNCATE` sobre `audit_logs`.

### 4.3 Health Checks e Métricas
- `GET /api/v1/health/live`: responde `200 OK` se o event loop e processo estão saudáveis.
- `GET /api/v1/health/ready`: valida conectividade real com PostgreSQL (`SELECT 1`) e Redis (`PING`) via `@nestjs/terminus`.

---

## 5. Hardening de Produção e Proteção de Exportações

1. **Headers HTTP (`helmet` + Nginx)**: `Content-Security-Policy` estrito, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Strict-Transport-Security` (HSTS).
2. **CORS Restritivo**: Lista explícita em `CORS_ORIGINS` com `credentials: true` apenas para origens autorizadas (proibido `*` com cookies).
3. **Parâmetros Argon2id (OWASP)**: `type: argon2id`, `memoryCost: 19456` (19 MiB mínimo), `timeCost: 2`, `parallelism: 1`.
4. **CSV Formula Injection**: Toda célula textual exportada em CSV iniciada com `=`, `+`, `-`, `@`, `\t` ou `\r` recebe prefixo seguro (`'`) antes da serialização RFC 4180.
5. **Upload CSV de Vendedores**: Limite de tamanho (2 MB), validação de MIME/conteúdo UTF-8, limite de linhas por lote (ex.: 2.000 linhas) e parsing estrito sem execução dinâmica.
6. **Containers sem Root**: `Dockerfile.api` e `Dockerfile.web` executam com usuário não-privilegiado (`node` / `nginx`), builds multi-stage e imagem final enxuta.

---

## 6. Estratégia de Backup, PITR e Restore (PostgreSQL 16)

| Parâmetro | Meta Corporativa | Mecanismo |
| :--- | :--- | :--- |
| **RPO (Perda Máxima)** | ≤ 5 minutos | Arquivamento contínuo de WAL (*Write-Ahead Logging*) para PITR (*Point-in-Time Recovery*). |
| **RTO (Recuperação)** | ≤ 30 minutos | Base backup diário automatizado (`pg_basebackup` / snapshot gerenciado) + replay de WAL. |
| **Retenção de Backups** | 30 dias diários + 12 mensais | Storage criptografado fora do host principal (região/conta segregada). |
| **Teste de Restore** | Mensal automatizado | Job restaura o backup mais recente em ambiente efêmero, executa contagem de integridade em `service_orders`, `commission_entries` e `audit_logs`, e registra evidência de sucesso. |
