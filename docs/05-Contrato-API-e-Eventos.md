# 05 — Contrato de API REST, Eventos WebSocket e Web Push

## 1. Convenções Globais da API

### 1.1 Versionamento e Base URL
- Prefixo global obrigatório: `/api/v1` (via URI versioning nativo do NestJS).
- Mudanças quebradoras (*breaking changes*) exigem criação de `/api/v2` mantendo compatibilidade controlada.

### 1.2 Headers Padronizados
| Header | Obrigatório | Uso |
| :--- | :---: | :--- |
| `Authorization: Bearer <accessToken>` | Sim (exceto login/refresh/health) | Autenticação JWT (expiração 15 min). |
| `Idempotency-Key: <uuid-v4>` | Obrigatório em `POST /orders`, `POST /approvals/:id/*` e `POST /commissions/closings` | Previne duplicação por duplo clique ou retry de rede mobile. |
| `X-Correlation-Id: <uuid>` | Opcional (gerado pela API se ausente) | Rastreamento distribuído de ponta a ponta nos logs JSON. |

### 1.3 Paginação e Filtros Obrigatórios
Nenhuma rota de listagem pode retornar uma tabela inteira sem paginação:
- Query params padrão: `?page=1&limit=20&sortBy=createdAt&sortOrder=desc` (`limit` máximo: `100`).
- Envelope padrão de lista:
```json
{
  "data": [],
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 142,
    "totalPages": 8
  }
}
```

### 1.4 Formato de Erros — RFC 7807 (`application/problem+json`)
Todas as respostas `4xx`/`5xx` seguem **RFC 7807**, sem vazar stack trace ou nomes internos de banco em produção:

```json
{
  "type": "https://api.potenza.internal/errors/ORDER_URGENCY_JUSTIFICATION_REQUIRED",
  "title": "Justificativa de urgencia obrigatoria",
  "status": 422,
  "detail": "Agendamentos com entrega em menos de 36 horas exigem justificativa de urgencia.",
  "instance": "/api/v1/orders",
  "code": "ORDER_URGENCY_JUSTIFICATION_REQUIRED",
  "correlationId": "a9d7f5bc-9f1f-4d1c-91dc-9c1234567890",
  "timestamp": "2026-12-14T13:30:00-03:00",
  "errors": [
    {
      "field": "urgencyJustification",
      "message": "Informe a justificativa de urgencia (minimo 10 caracteres)."
    }
  ]
}
```

#### Catálogo Inicial de Códigos de Erro de Domínio
| HTTP | Código | Cenário |
| :-: | :--- | :--- |
| `401` | `AUTH_INVALID_CREDENTIALS` | CPF/e-mail ou senha inválidos. |
| `401` | `AUTH_ACCOUNT_LOCKED` | Conta temporariamente bloqueada após tentativas excessivas. |
| `401` | `AUTH_REFRESH_REUSE_DETECTED` | Refresh Token já rotacionado reapresentado (família revogada). |
| `403` | `AUTH_PASSWORD_CHANGE_REQUIRED` | Usuário precisa alterar a senha obrigatória no 1º acesso antes de usar outras rotas. |
| `403` | `AUTH_INSUFFICIENT_ROLE` | Perfil não possui permissão para o endpoint. |
| `403` | `STORE_SCOPE_FORBIDDEN` | Usuário tentou acessar `storeId` fora do seu escopo (Anti-IDOR). |
| `409` | `ORDER_VERSION_CONFLICT` | Conflito de concorrência otimista no Kanban (`version` desatualizada). |
| `409` | `IDEMPOTENCY_CONFLICT` | Mesma `Idempotency-Key` reutilizada com payload diferente. |
| `422` | `ORDER_PAST_SERVICE_DATE` | `serviceDate` anterior à data atual em `America/Sao_Paulo`. |
| `422` | `ORDER_DELIVERY_BEFORE_SERVICE` | `deliveryDate` anterior a `serviceDate`. |
| `422` | `ORDER_DELIVERY_TIME_BEFORE_0800` | `deliveryTime` anterior às `08:00`. |
| `422` | `ORDER_MIXED_SERVICE_CATEGORIES` | Serviços de categorias `GERAL` e `INSULFILM` misturados na mesma O.S. |
| `422` | `ORDER_URGENCY_JUSTIFICATION_REQUIRED` | Prazo `< 36h` sem `urgencyJustification`. |
| `422` | `ORDER_CANCELLATION_REASON_REQUIRED` | Cancelamento sem motivo obrigatório (>= 10 caracteres). |
| `422` | `ORDER_INVALID_STATUS_TRANSITION` | Transição fora da máquina de estados permitida. |

---

## 2. Especificação dos Endpoints REST (`/api/v1`)

### 2.1 `health` (Público / Infraestrutura)
| Método | Rota | Guards | Descrição |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/health/live` | `@Public()` | Liveness probe (processo Node saudável). |
| `GET` | `/api/v1/health/ready` | `@Public()` | Readiness probe via `@nestjs/terminus` (valida PostgreSQL + Redis). |

### 2.2 `auth`
| Método | Rota | Guards | Payload / Resposta |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/auth/login` | `@Public()` + Throttle restrito | Body: `{ identifier (cpf\|email), password }`. Resposta: `{ accessToken, expiresInSeconds, user: { id, fullName, email, cpfMasked, role, allStores, mustChangePassword, storeIds, stores } }` + cookie `HttpOnly` de refresh. |
| `POST` | `/api/v1/auth/refresh` | `@Public()` (Cookie HttpOnly) | Rotaciona Refresh Token e devolve novo `accessToken`. |
| `POST` | `/api/v1/auth/logout` | `JwtAuthGuard` | Revoga sessão atual, limpa cookie e registra auditoria. |
| `POST` | `/api/v1/auth/change-password` | `JwtAuthGuard` (`@AllowPasswordChangeRequired`) | Body: `{ currentPassword, newPassword }`. Troca senha (Argon2id), limpa `mustChangePassword`, revoga outras sessões e devolve novo `accessToken`. |
| `GET` | `/api/v1/auth/me` | `JwtAuthGuard` (`@AllowPasswordChangeRequired`) | Retorna perfil, permissões efetivas e lista de lojas autorizadas. |

### 2.3 `stores` & `users`
| Método | Rota | Guards / Roles | Descrição |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/stores` | `JwtAuthGuard` | Lista bandeiras e lojas (incluindo dados fiscais: `legalName`, `cnpj`, `cnpjFormatted`, `stateRegistration`, `address`, `phone`, `managerName`) filtradas pelo escopo do usuário autenticado. |
| `POST` | `/api/v1/stores` | `GESTOR` Global (`allStores=true`) | Cadastra nova empresa/concessionária (com bandeira existente ou nova) validando CNPJ Módulo 11 + registro em `audit_logs`. |
| `PATCH` | `/api/v1/stores/:id` | `GESTOR` + `StoreScopeGuard` | Atualiza nome e dados fiscais da unidade no escopo do gestor + `audit_logs`. |
| `PATCH` | `/api/v1/stores/:id/status` | `GESTOR` Global (`allStores=true`) | Ativa ou desativa logicamente uma concessionária (zero hard delete) + `audit_logs`. |
| `GET` | `/api/v1/users` | `GESTOR` + `StoreScopeGuard` | Lista paginada de usuários do escopo (CPF mascarado, sem `passwordHash`). |
| `GET` | `/api/v1/users/:id` | `GESTOR` + `StoreScopeGuard` | Retorna detalhe do usuário e lojas vinculadas (respeitando escopo do gestor). |
| `POST` | `/api/v1/users` | `GESTOR` + `StoreScopeGuard` | Cria usuário com `mustChangePassword = true` por padrão (atribuição `allStores=true` exige `GESTOR` global). |
| `PATCH` | `/api/v1/users/:id` | `GESTOR` + `StoreScopeGuard` | Atualiza nome, e-mail, perfil e lojas vinculadas (sem hard delete). |
| `PATCH` | `/api/v1/users/:id/status` | `GESTOR` + `StoreScopeGuard` | Ativa ou desativa logicamente o usuário (revogando refresh tokens ao desativar). |
| `POST` | `/api/v1/users/:id/reset-password` | `GESTOR` + `StoreScopeGuard` | Redefine senha temporária (`mustChangePassword = true`) e revoga todos os `refresh_tokens` ativos do usuário. |

### 2.4 `catalog` (27 Serviços)
| Método | Rota | Guards / Roles | Descrição |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/catalog/services` | `GESTOR`, `VENDEDOR` | Lista paginada/filtrável por `category` (`GERAL` \| `INSULFILM`), `active` e busca (`VENDEDOR` vê apenas ativos). |
| `POST` | `/api/v1/catalog/services` | `GESTOR` | Cria novo serviço no catálogo com preço decimal exato e auditoria. |
| `PATCH` | `/api/v1/catalog/services/:id` | `GESTOR` | Atualiza nome, categoria, preço sugerido ou tempo estimado. |
| `PATCH` | `/api/v1/catalog/services/:id/status` | `GESTOR` | Ativa ou desativa logicamente um serviço (zero hard delete). |

### 2.5 `vendors` (Vendedores AC/VEIC & Chaves Pix)
| Método | Rota | Guards / Roles | Descrição |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/vendors` | `GESTOR` + `StoreScopeGuard` | Lista paginada de vendedores, chaves Pix e regra de comissão (`DEFAULT`, `PERCENT`, `FIXED_PER_ORDER`) no escopo do gestor. |
| `GET` | `/api/v1/vendors/lookup` | `GESTOR`, `VENDEDOR` + `StoreScopeGuard` | Autocomplete para O.S. (`storeId`, `type=AC\|VEIC`, `q`): retorna `hasPix` e `pixMasked` sem expor Pix completo (`commissionLabel` incluso apenas para `GESTOR`). |
| `POST` | `/api/v1/vendors/quick-create` | `GESTOR`, `VENDEDOR` + `StoreScopeGuard` | Cadastro rápido na tela de O.S. Para `VENDEDOR`: força `allStores=false` na loja autorizada e `commissionMode=DEFAULT`, retornando apenas lookup LGPD mascarado (`409 VENDOR_ALREADY_EXISTS` em duplicidade). |
| `POST` | `/api/v1/vendors` | `GESTOR` + `StoreScopeGuard` | Cadastra vendedor vinculado a 1..N lojas ou `allStores=true`, chave Pix e regra personalizada de comissão. |
| `PATCH` | `/api/v1/vendors/:id` | `GESTOR` + `StoreScopeGuard` | Atualiza dados, lojas, regra de comissão ou chave Pix (sem alterar snapshots de O.S. ou lotes passados). |
| `PATCH` | `/api/v1/vendors/:id/status` | `GESTOR` + `StoreScopeGuard` | Ativação/desativação lógica (zero hard delete). |
| `POST` | `/api/v1/vendors/import-csv` | `GESTOR` + `StoreScopeGuard` | Importação CSV em lote (`Nome;Categoria;Chave Pix;Loja[;Modelo Comissao;Valor Comissao]` ou `Nome;Chave Pix`) com upsert e relatório por linha. |
| `GET` | `/api/v1/vendors/template-csv` | `GESTOR` | Baixa modelo CSV UTF-8 padronizado. |
| `GET` | `/api/v1/vendors/export-csv` | `GESTOR` + `StoreScopeGuard` | Exporta vendedores (incluindo regra de comissão) em CSV protegido contra Formula Injection. |

### 2.6 `orders` (Ordens de Serviço & Filas Operacionais)
| Método | Rota | Guards / Roles | Descrição |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/orders` | `JwtAuthGuard` + `StoreScopeGuard` | Lista paginada com filtros (`storeId`, `category`, `status`, `startDate/endDate`, `type`, `search`) e `summary` agregado no PostgreSQL separado em `sales` vs. `courtesy`. **Payload stripped por perfil.** |
| `GET` | `/api/v1/orders/board` | `JwtAuthGuard` + `StoreScopeGuard` | Visão otimizada para Kanban e Modo TV (`storeId`, `category: GERAL\|INSULFILM`). |
| `GET` | `/api/v1/orders/:id` | `JwtAuthGuard` + `StoreScopeGuard` | Detalhe da O.S. com itens, histórico de aprovação e stripping rigoroso por perfil. |
| `POST` | `/api/v1/orders` | `GESTOR`, `VENDEDOR` + `StoreScopeGuard` + `Idempotency` | Cria O.S. validando datas/hora (`America/Sao_Paulo`), regra `< 36h`, cálculo financeiro em centavos e snapshot de Pix. |
| `PATCH` | `/api/v1/orders/:id` | `GESTOR` + `StoreScopeGuard` | Edição controlada de O.S. não concluída/cancelada (recalcula RC/margem e audita). |
| `POST` | `/api/v1/orders/:id/transition` | `INSTALADOR`, `GESTOR` + `StoreScopeGuard` | Transição estrita de status (`AGENDADO -> EM_EXECUCAO -> CONCLUIDO`; reabertura restrita a `GESTOR` com `reason >= 10` chars), `version` otimista e emissão WebSocket pós-commit. |
| `GET` | `/api/v1/orders/export/csv` | `GESTOR`, `VENDEDOR`, `CONSULTOR` + `StoreScopeGuard` | Exportação CSV filtrada com Payload Stripping e anti-Formula Injection. |
| `GET` | `/api/v1/orders/export/pdf` | `GESTOR`, `VENDEDOR` + `StoreScopeGuard` | Relatório Oficial PDF **A4 Paisagem** com cabeçalho fiscal da unidade/grupo, Nº RC, CNPJ por unidade, Vendedores & Chave Pix (completa para `GESTOR`, mascarada para `VENDEDOR`), separação explícita em 2 blocos (**Vendas** vs. **Cortesias** + subtotais + quadro consolidado) e Payload Stripping rigoroso (`INSTALADOR`/`CONSULTOR` retornam `403`). |
| `POST` | `/api/v1/orders/:id/cancel` | `GESTOR`, `VENDEDOR` + `StoreScopeGuard` | Cancelamento lógico obrigatório com `reason` (>= 10 chars) e `version` otimista (`VENDEDOR` apenas em `AGUARDANDO_APROVACAO`). |
| `GET` | `/api/v1/orders/:id/whatsapp-message` | `GESTOR`, `VENDEDOR`, `CONSULTOR` + `StoreScopeGuard` | Retorna texto padronizado de requisição eletrônica respeitando visibilidade do perfil. |

#### Exemplo de Resposta `GET /api/v1/orders/:id` por Perfil (Payload Stripping)

- **`GESTOR`**:
```json
{
  "id": "uuid",
  "orderNumber": 1042,
  "storeId": "uuid-fiat-np",
  "serviceCategory": "INSULFILM",
  "orderType": "VENDA",
  "status": "AGENDADO",
  "serviceDate": "2026-12-15",
  "deliveryDate": "2026-12-17",
  "deliveryTime": "14:00",
  "grossAmount": "1000.00",
  "rcAmount": "700.00",
  "marginAmount": "300.00",
  "marginPercent": "30.00",
  "vendorAc": { "id": "uuid", "name": "Carlos Silva", "pixKeyMasked": "***.456.789-**" },
  "version": 1
}
```
- **`VENDEDOR`** *(chaves `rcAmount`, `marginAmount`, `marginPercent` e `pixKey*` fisicamente ausentes)*:
```json
{
  "id": "uuid",
  "orderNumber": 1042,
  "storeId": "uuid-fiat-np",
  "serviceCategory": "INSULFILM",
  "orderType": "VENDA",
  "status": "AGENDADO",
  "serviceDate": "2026-12-15",
  "deliveryDate": "2026-12-17",
  "deliveryTime": "14:00",
  "grossAmount": "1000.00",
  "vendorAc": { "id": "uuid", "name": "Carlos Silva" },
  "version": 1
}
```
- **`INSTALADOR` / `CONSULTOR`** *(nenhum valor financeiro ou Pix presente)*:
```json
{
  "id": "uuid",
  "orderNumber": 1042,
  "storeId": "uuid-fiat-np",
  "serviceCategory": "INSULFILM",
  "status": "AGENDADO",
  "serviceDate": "2026-12-15",
  "deliveryDate": "2026-12-17",
  "deliveryTime": "14:00",
  "technicalNotes": null,
  "version": 1
}
```

### 2.7 `approvals` (Inbox `< 36h`)
| Método | Rota | Guards / Roles | Descrição |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/approvals` | `GESTOR` + `StoreScopeGuard` | Lista paginada (`status=PENDENTE\|APROVADO\|RECUSADO`) + `pendingCount` no escopo de lojas do Gestor. |
| `POST` | `/api/v1/approvals/:orderId/approve` | `GESTOR` + `StoreScopeGuard` + `Idempotency` | Aprovação em 1 clique (`AGUARDANDO_APROVACAO -> AGENDADO`), valida `version`, audita e emite eventos WebSocket pós-commit. |
| `POST` | `/api/v1/approvals/:orderId/reject` | `GESTOR` + `StoreScopeGuard` + `Idempotency` | Recusa com `decisionNotes` obrigatório (>= 10 chars) (`AGUARDANDO_APROVACAO -> CANCELADO`, zero hard delete). |

### 2.8 `commissions` (Comissões & Pix — Exclusivo `GESTOR`)
| Método | Rota | Guards / Roles | Descrição |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/commissions/settings` | `GESTOR` | Consulta parâmetros vigentes de comissão (`acPercentage`, `veicPercentage`, política de cortesia `0%`). |
| `PATCH` | `/api/v1/commissions/settings` | `GESTOR` | Atualiza percentuais para futuros fechamentos com gravação em `audit_logs` (lotes antigos preservam snapshots). |
| `GET` | `/api/v1/commissions/preview` | `GESTOR` + `StoreScopeGuard` | Prévia consolidada multi-loja sobre O.S. `CONCLUIDO` + `VENDA` ainda não fechadas, aplicando regras individuais (`DEFAULT`, `PERCENT` ou `FIXED_PER_ORDER`) em centavos (`HALF_UP`) com `ruleLabel` e snapshots de Pix. |
| `GET` | `/api/v1/commissions/batches` | `GESTOR` + `StoreScopeGuard` | Lista paginada de lotes gerados no escopo do Gestor. |
| `POST` | `/api/v1/commissions/batches` | `GESTOR` + `StoreScopeGuard` + `Idempotency` | Gera fechamento oficial em `prisma.$transaction`, consolidando repasses por vendedor e vinculando cada O.S. em `commission_entry_orders` (impede pagamento duplicado). |
| `GET` | `/api/v1/commissions/batches/:id` | `GESTOR` + `StoreScopeGuard` | Detalhe do lote com KPIs (`totalAmount`, `pendingAmount`, `paidAmount`) e lançamentos Pix completos. |
| `GET` | `/api/v1/commissions/batches/:id/export/csv` | `GESTOR` + `StoreScopeGuard` | Exporta planilha CSV de repasse Pix (UTF-8 BOM, `;`) sanitizada contra CSV Formula Injection. |
| `GET` | `/api/v1/commissions/batches/:id/export/pdf` | `GESTOR` + `StoreScopeGuard` | Emite **Relatório Oficial PDF A4 Paisagem** de Comissões & Repasse Pix com cabeçalho fiscal (1 loja ou consolidado multi-loja Grupo AE Potenza), KPIs, Bloco 1 (Consolidado por Vendedor + Total Geral), Bloco 2 (Memória Analítica por O.S. com RC/CNPJ/Pix), bloco de conferência/assinaturas e paginação (`Cache-Control: no-store`). |
| `POST` | `/api/v1/commissions/entries/:id/mark-paid` | `GESTOR` + `StoreScopeGuard` | Marca repasse individual como `PAGO` (`paymentReference` opcional), atualiza status do lote e audita atomicamente. |
| `POST` | `/api/v1/commissions/entries/:id/reverse` | `GESTOR` + `StoreScopeGuard` | Estorna repasse `PAGO -> PENDENTE` exigindo `reason >= 10 caracteres`, gravando em `audit_logs` (zero hard delete). |

### 2.9 `notifications`, `reports` & `audit`
| Método | Rota | Guards / Roles | Descrição |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/notifications/vapid-public-key` | `JwtAuthGuard` | Retorna chave pública VAPID (`enabled: true\|false`). |
| `POST` | `/api/v1/notifications/subscriptions` | `JwtAuthGuard` | Registra/atualiza assinatura Web Push (`endpoint`, `p256dh`, `auth`) do dispositivo atual. |
| `DELETE` | `/api/v1/notifications/subscriptions` | `JwtAuthGuard` | Remove assinatura Web Push ao desabilitar alertas ou deslogar. |
| `POST` | `/api/v1/notifications/test` | `GESTOR`, `VENDEDOR` | Envia Web Push de teste contextualizado por perfil para todos os dispositivos registrados do usuário autenticado (`INSTALADOR`/`CONSULTOR` retornam `403`). |
| `GET` | `/api/v1/reports/dashboard` | `GESTOR` + `StoreScopeGuard` | Dashboard Executivo 100% agregado no PostgreSQL (KPIs excluindo `CANCELADO`, `CORTESIA` = 0% lucro, delta vs. período anterior, séries `byBrand`/`byStore`, `topServices`, `topSellers`, `pendingApprovals` e `criticalSlaOrders`). |
| `GET` | `/api/v1/orders/export/csv` | `GESTOR`, `VENDEDOR`, `CONSULTOR` + `StoreScopeGuard` | Exportação CSV filtrada por escopo e perfil (protegida contra Formula Injection e Payload Stripping). |
| `GET` | `/api/v1/orders/export/pdf` | `GESTOR`, `VENDEDOR` + `StoreScopeGuard` | Exportação PDF **A4 Paisagem** com RC, CNPJ e Pix respeitando Payload Stripping (`INSTALADOR`/`CONSULTOR` bloqueados com `403`). |
| `GET` | `/api/v1/audit` | `GESTOR` + `StoreScopeGuard` | Consulta paginada server-side (`page`, `pageSize <= 100`, `createdAt DESC`) da trilha imutável de auditoria com filtros combináveis (`brandId`, `storeId`, `entity`, `action`, `category`, `actorRole`, `startDate`, `endDate` em `America/Sao_Paulo`, `search`), defesa Anti-IDOR (Regional restrito a `storeId IN allowedStoreIds`, bloqueando `storeId`/`brandId` fora do escopo com `403 STORE_SCOPE_FORBIDDEN`) e sanitização recursiva LGPD de `beforeJson`/`afterJson`/`metadataJson`. |
| `GET` | `/api/v1/audit/export/csv` | `GESTOR` + `StoreScopeGuard` | Exportação da auditoria filtrada em CSV (UTF-8 BOM, separador `;`, proteção anti-CSV Formula Injection, sanitização recursiva LGPD, teto Anti-OOM de `5.000` linhas retornando `422 AUDIT_CSV_EXPORT_LIMIT_EXCEEDED` se exceder e header `Cache-Control: no-store`). |

---

## 3. Catálogo de Eventos WebSocket (Socket.IO)

- **Namespace**: `/realtime`
- **Autenticação**: Handshake obrigatório com `auth: { token: "<accessToken>" }`. Tokens inválidos são desconectados antes de qualquer inscrição.
- **Salas (Rooms) — Inscrição 100% no Servidor (Anti-IDOR)**:
  - `room:user:<userId>`: sala pessoal do usuário autenticado (controlada exclusivamente pelo JWT no servidor) para notificações direcionadas ao solicitante da O.S.
  - `room:store:<storeId>`: eventos operacionais de Kanban e O.S. (inscrito automaticamente para cada loja do usuário autenticado).
  - `room:approvals:<storeId>`: eventos de aprovação `< 36h` e badges gerenciais (inscrito **exclusivamente** para `role === GESTOR` com escopo na loja).
- **Regra de Sigilo em Tempo Real**: Nenhum payload WebSocket transporta `grossAmount`, `rcAmount`, `netProfit`, `marginPct`, `cpf` ou `pixKey`; clientes recarregam detalhes restritos via REST quando necessário.

| Evento | Direção | Sala Alvo | Payload Mínimo |
| :--- | :--- | :--- | :--- |
| `order:created` | Server → Client | `room:store:<storeId>` | `{ orderId, orderNumber, storeId, serviceCategory, status, version, updatedAt }` |
| `order:updated` | Server → Client | `room:store:<storeId>` | `{ orderId, orderNumber, storeId, serviceCategory, status, version, updatedAt }` |
| `order:status_changed` | Server → Client | `room:store:<storeId>` | `{ orderId, orderNumber, storeId, serviceCategory, previousStatus, status, version, updatedAt }` |
| `order:cancelled` | Server → Client | `room:store:<storeId>` | `{ orderId, orderNumber, storeId, serviceCategory, status, version, updatedAt }` |
| `approval:requested` | Server → Client | `room:approvals:<storeId>` | `{ approvalId, orderId, orderNumber, storeId, storeName, status, hoursToDelivery, updatedAt }` |
| `approval:decided` | Server → Client | `room:approvals:<storeId>` | `{ approvalId, orderId, orderNumber, storeId, storeName, status, hoursToDelivery, updatedAt }` |
| `order:approval_decided` | Server → Client | `room:user:<requesterId>` | `{ orderId, orderNumber, storeId, storeCode, vehicleModel, decision, decisionNotes? }` |
| `order:ready_for_delivery` | Server → Client | `room:user:<requesterId>` | `{ orderId, orderNumber, storeId, storeCode, vehicleModel, category, completedAt }` |

---

## 4. Especificação de Web Push (VAPID)

Payloads enviados pelo backend (`web-push`, `TTL: 3600`, `urgency: 'high'`) ao Service Worker:

1. **Solicitação `< 36h` para `GESTOR`:**
```json
{
  "title": "Aprovacao < 36h — FIAT NP",
  "body": "O.S. #1042 (Fiat Fastback) com entrega em 18h aguarda aprovacao.",
  "tag": "approval-uuid",
  "data": {
    "url": "/approvals?orderId=order-uuid",
    "orderId": "order-uuid",
    "approvalId": "approval-uuid",
    "storeId": "store-uuid"
  }
}
```
2. **Decisão `< 36h` (Aprovado/Recusado) e Veículo Pronto para o solicitante (`VENDEDOR`):**
```json
{
  "title": "Veículo Pronto p/ Entrega — FIAT_NP",
  "body": "O.S. #1042 (Fiat Fastback) concluída pela oficina.",
  "tag": "order-ready-order-uuid",
  "data": {
    "url": "/orders?orderId=order-uuid",
    "orderId": "order-uuid",
    "storeId": "store-uuid"
  }
}
```
> **Segurança do Payload Push**: Push messages trafegam por servidores de terceiros (FCM/APNs/Mozilla) criptografadas ponta a ponta pelo protocolo Web Push, mas ainda assim **nunca** devem conter CPF, telefone do cliente, chave Pix ou valores financeiros sigilosos (`valor_rc`/margem).
