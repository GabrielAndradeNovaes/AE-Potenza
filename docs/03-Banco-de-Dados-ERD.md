# 03 — Banco de Dados, ERD, Índices, LGPD e Seeds (PostgreSQL 16 + Prisma)

## 1. Diagrama Entidade-Relacionamento (ERD)

```mermaid
erDiagram
    brands ||--o{ stores : "possui"
    stores ||--o{ user_stores : "escopo"
    users ||--o{ user_stores : "vinculado"
    users ||--o{ refresh_tokens : "sessoes"
    users ||--o{ push_subscriptions : "dispositivos"
    users ||--o{ notification_deliveries : "recebe"
    users ||--o{ idempotency_keys : "requisicoes"

    stores ||--o{ vendor_stores : "atua_em"
    vendors ||--o{ vendor_stores : "vinculado"

    stores ||--o{ service_orders : "origina"
    users ||--o{ service_orders : "cria_ou_executa"
    vendors ||--o{ service_orders : "vendedor_ac_ou_veic"
    service_orders ||--|{ service_order_items : "contem"
    service_catalog ||--o{ service_order_items : "referenciado"

    service_orders ||--o{ order_approvals : "solicita_aprovacao"
    users ||--o{ order_approvals : "decide"

    stores ||--o{ commission_closings : "escopo_opcional"
    commission_closings ||--o{ commission_entries : "consolida"
    service_orders ||--o{ commission_entries : "gera_comissao"
    vendors ||--o{ commission_entries : "beneficiario"

    users ||--o{ commission_settings : "configura"

    stores ||--o{ audit_logs : "contexto"
    users ||--o{ audit_logs : "ator"

    brands {
        uuid id PK
        varchar code UK
        varchar name
        boolean is_active
    }

    stores {
        uuid id PK
        uuid brand_id FK
        varchar code UK
        varchar name
        varchar legal_name
        varchar cnpj UK
        varchar state_registration
        varchar address
        varchar phone
        varchar manager_name
        varchar timezone
        boolean is_active
    }

    users {
        uuid id PK
        varchar full_name
        varchar cpf UK
        varchar email UK
        varchar password_hash
        enum role
        boolean all_stores
        boolean must_change_password
        boolean is_active
        timestamp deleted_at
    }

    user_stores {
        uuid user_id PK,FK
        uuid store_id PK,FK
    }

    refresh_tokens {
        uuid id PK
        uuid user_id FK
        varchar token_hash UK
        uuid family_id
        timestamp expires_at
        timestamp revoked_at
        uuid replaced_by_id
    }

    service_catalog {
        uuid id PK
        varchar code UK
        varchar name
        enum category
        decimal default_price
        int estimated_minutes
        boolean is_active
    }

    vendors {
        uuid id PK
        varchar name
        varchar cpf UK
        enum role_type
        enum pix_key_type
        varchar pix_key
        enum commission_mode
        decimal commission_rate_pct
        decimal commission_fixed_amount
        boolean all_stores
        boolean is_active
    }

    vendor_stores {
        uuid vendor_id PK,FK
        uuid store_id PK,FK
    }

    service_orders {
        uuid id PK
        int order_number UK
        uuid order_group_id
        varchar external_order_ref
        varchar rc_reference
        uuid store_id FK
        enum service_category
        enum order_type
        enum status
        varchar vehicle_model
        varchar vehicle_plate
        varchar vehicle_chassis
        varchar customer_name
        varchar customer_phone
        date service_date
        varchar service_time
        date delivery_date
        varchar delivery_time
        boolean is_urgent
        text urgency_justification
        decimal gross_amount
        decimal rc_amount
        decimal margin_amount
        uuid vendor_ac_id FK
        varchar vendor_ac_pix_key_snapshot
        uuid vendor_veic_id FK
        varchar vendor_veic_pix_key_snapshot
        text technical_notes
        text cancellation_reason
        int version
    }

    service_order_items {
        uuid id PK
        uuid order_id FK
        uuid service_id FK
        varchar service_name_snapshot
        decimal unit_price
        int quantity
        decimal total_price
    }

    order_approvals {
        uuid id PK
        uuid order_id FK
        uuid store_id FK
        enum status
        uuid requested_by_id FK
        text urgency_justification
        decimal hours_to_delivery
        uuid decided_by_id FK
        text decision_reason
        timestamp decided_at
    }

    commission_settings {
        uuid id PK
        varchar scope_key UK
        decimal ac_rate_percent
        decimal veic_rate_percent
        boolean courtesy_applies_commission
        uuid updated_by_id FK
    }

    commission_closings {
        uuid id PK
        varchar reference_code UK
        uuid brand_id FK
        uuid store_id FK
        date period_start
        date period_end
        enum status
        decimal total_amount
        decimal ac_rate_percent_snapshot
        decimal veic_rate_percent_snapshot
        timestamp paid_at
    }

    commission_entry_orders {
        uuid id PK
        uuid entry_id FK
        uuid closing_id FK
        uuid order_id FK
        uuid store_id FK
        uuid vendor_id FK
        enum vendor_role
        decimal order_gross_amount
        enum commission_mode_snapshot
        decimal commission_rate_snapshot
        decimal commission_fixed_amount_snapshot
        varchar rule_label_snapshot
        decimal commission_amount
    }

    commission_entries {
        uuid id PK
        uuid closing_id FK
        uuid order_id FK
        uuid store_id FK
        uuid vendor_id FK
        enum vendor_role
        varchar pix_key_snapshot
        decimal commission_amount
        enum payout_status
        timestamp paid_at
    }

    push_subscriptions {
        uuid id PK
        uuid user_id FK
        text endpoint UK
        text p256dh_key
        text auth_secret
        boolean is_active
    }

    notification_deliveries {
        uuid id PK
        uuid user_id FK
        uuid store_id FK
        enum channel
        varchar event_type
        enum status
        timestamp sent_at
    }

    idempotency_keys {
        uuid id PK
        varchar key
        uuid user_id FK
        varchar route
        varchar request_hash
        int response_status
        jsonb response_body
        timestamp expires_at
    }

    audit_logs {
        uuid id PK
        varchar entity
        varchar entity_id
        varchar action
        uuid actor_id FK
        enum actor_role
        uuid store_id FK
        jsonb before_json
        jsonb after_json
        varchar correlation_id
        timestamp created_at
    }
```

---

## 2. Dicionário de Dados e Decisões de Modelagem

### 2.1 Tabelas Principais

| Tabela | Propósito | Chave Primária & Constraints Críticas |
| :--- | :--- | :--- |
| `brands` | 7 bandeiras automotivas do grupo. | `id` (UUID), `code` UNIQUE (`FIAT`, `JEEP`, `RAM`, `LEAP`, `OMODA`, `MG`, `KIA`). |
| `stores` | 16 concessionárias vinculadas às bandeiras. | `id` (UUID), `code` UNIQUE (`FIAT_NP`, etc.), `brand_id` FK (`RESTRICT`). |
| `users` | Usuários autenticáveis com perfil RBAC, `all_stores` e flag `must_change_password`. | `id` (UUID), `cpf` UNIQUE (11 dígitos normalizados), `email` UNIQUE (lowercase), `deleted_at` (soft delete). |
| `user_stores` | Associação N:N de escopo multi-loja. | PK composta `(user_id, store_id)`. |
| `refresh_tokens` | Controle de rotação e detecção de reuso de sessão. | `token_hash` UNIQUE (SHA-256), `family_id` indexado para revogação em lote. |
| `service_catalog` | Catálogo oficial dos 27 serviços com categoria de fila. | `code` UNIQUE, `category` (`GERAL` \| `INSULFILM`), `default_price` `DECIMAL(12,2)`. |
| `vendors` | Cadastro dedicado de vendedores automotivos (`AC`, `VEIC`, `AMBOS`) e Pix. | `cpf` UNIQUE (nullable caso cadastro legado temporário, recomendado obrigatório na importação CSV), `pix_key_type`, `pix_key`. |
| `vendor_stores` | Associação N:N entre vendedores e concessionárias onde atuam. | PK composta `(vendor_id, store_id)`. |
| `service_orders` | Entidade central de O.S., cálculo financeiro exato, `order_group_id` (para split automático GERAL+INSULFILM), snapshots de Pix e controle de ciclo de vida. | `order_number` autoincrement UNIQUE; `order_group_id` indexado; `gross_amount`, `rc_amount`, `margin_amount` em `DECIMAL(12,2)`; `version` para controle de concorrência otimista no Kanban; `cancellation_reason` obrigatório quando `status = CANCELADO`. |
| `service_order_items` | Itens de serviço de uma O.S. (1..N itens da mesma `service_category`). | FK `order_id` (`RESTRICT`), FK `service_id` (`RESTRICT`), snapshots de código/nome e preços `DECIMAL(12,2)`. |
| `order_approvals` | Histórico de solicitações e decisões de prazo urgente `< 36h`. | FK `order_id`, `store_id`, `hours_to_delivery` `DECIMAL(6,2)`, `status` (`PENDENTE`, `APROVADO`, `RECUSADO`). |
| `commission_settings` | Parâmetros configuráveis de comissionamento pelo `GESTOR` (padrão inicial `5.00%` AC, `2.00%` Veic sobre `grossAmount`, `0%` em `CORTESIA`). | `scope_key` UNIQUE (`DEFAULT`), percentuais em `DECIMAL(5,2)`. |
| `commission_closings` | Lote de fechamento quinzenal/periódico de comissões (consolidado multi-loja por padrão, filtrável por bandeira/loja). | `reference_code` UNIQUE (ex.: `COM-2026-12-Q1`), `period_start`, `period_end`, `total_amount` `DECIMAL(12,2)`. |
| `commission_entries` | Lançamentos individuais de repasse Pix vinculados a fechamento, O.S. e vendedor. | UNIQUE `(order_id, vendor_id, vendor_role)` impedindo duplicidade de pagamento de comissão para a mesma O.S. e papel; snapshot imutável da chave Pix. |
| `push_subscriptions` | Assinaturas W3C Web Push dos dispositivos dos usuários. | `endpoint` UNIQUE, `user_id` FK. |
| `notification_deliveries` | Log de envios e abstração multicanal (`WEBSOCKET`, `WEB_PUSH`, `EMAIL`, `WHATSAPP`). | Permite auditoria de entrega e reprocessamento futuro sem alterar o core de domínio. |
| `idempotency_keys` | Proteção contra envios duplicados em criação de O.S. e aprovações. | UNIQUE `(user_id, route, key)`, `expires_at` para limpeza periódica. |
| `audit_logs` | Trilha imutável (*append-only*) de todas as ações críticas. | Sem `updated_at` ou `deleted_at`; `before_json` e `after_json` em `JSONB`. |

### 2.2 Constraints de Integridade Recomendadas em Migration SQL

Além das validações de aplicação e constraints geradas pelo Prisma, a migration inicial de produção deve incluir `CHECK` constraints no PostgreSQL (camada de defesa em profundidade):

- `service_orders`:
  - `CHECK (gross_amount >= 0 AND rc_amount >= 0 AND margin_amount >= 0)`
  - `CHECK (delivery_date >= service_date)`
  - `CHECK (status <> 'CANCELADO' OR (cancellation_reason IS NOT NULL AND length(trim(cancellation_reason)) >= 10))`
  - `CHECK (delivery_time ~ '^(0[8-9]|1[0-9]|2[0-3]):[0-5][0-9]$')` (garante `>= 08:00` no nível do banco)
- `commission_entries`:
  - `CHECK (commission_amount >= 0)`
- `audit_logs`:
  - Permissão do role de aplicação no PostgreSQL: `GRANT SELECT, INSERT ON audit_logs TO potenza_app; REVOKE UPDATE, DELETE, TRUNCATE ON audit_logs FROM potenza_app;`

---

## 3. Índices Compostos Planejados (Escalabilidade)

| Tabela | Índice Composto | Consulta Quente Atendida |
| :--- | :--- | :--- |
| `service_orders` | `(store_id, status, service_date)` | Listagem operacional por loja, filtros de agenda e contagem por status. |
| `service_orders` | `(store_id, service_category, status)` | Pátio Kanban e Modo TV (`GERAL` vs `INSULFILM`) por loja em tempo real. |
| `service_orders` | `(delivery_date, status)` | Painel de entregas do dia/próximas entregas e detecção de atrasos. |
| `service_orders` | `(store_id, order_type, service_date)` | Agregações do Dashboard Executivo (faturamento `VENDA` vs custo `CORTESIA`). |
| `service_orders` | `(store_id, created_at DESC)` | Listagens paginadas recentes sem `filesort`. |
| `order_approvals` | `(store_id, status, created_at DESC)` | Inbox de Aprovações `< 36h` e badge de pendências por loja. |
| `commission_entries` | `(closing_id, payout_status)` | Tela de baixa de repasses Pix por fechamento. |
| `commission_entries` | `(vendor_id, payout_status, created_at DESC)` | Extrato de comissões por vendedor. |
| `audit_logs` | `(entity, entity_id, created_at DESC)` | Histórico completo de uma O.S. ou fechamento específico. |
| `audit_logs` | `(store_id, created_at DESC)` | Trilha de auditoria filtrada pelo escopo de lojas do Gestor. |
| `refresh_tokens` | `(family_id)` e `(user_id, revoked_at)` | Detecção de reuso e revogação instantânea de sessões. |
| `idempotency_keys` | `(expires_at)` | Rotina periódica de expiração/limpeza de chaves antigas. |

---

## 4. Classificação LGPD das Colunas (PII e Sigilo Corporativo)

| Tabela | Coluna | Classificação | Tratamento Obrigatório |
| :--- | :--- | :--- | :--- |
| `users` | `cpf`, `email`, `full_name` | **PII (Pessoal)** | Redact em logs (`cpf`); `cpf` mascarado em listas (`***.456.789-**`); acesso restrito a `GESTOR`. |
| `users` | `password_hash` | **Credencial Crítica** | Argon2id; nunca selecionada fora de `auth`; nunca serializada em DTO ou `audit_logs`. |
| `vendors` | `cpf`, `pix_key`, `name` | **PII + Financeiro** | Redact em logs (`cpf`, `pix_key`); `pix_key` oculta para perfis não-`GESTOR`; criptografia de disco + TLS; mascaramento em listagens. |
| `service_orders` | `customer_name`, `customer_phone` | **PII (Cliente Final)** | Acesso restrito ao escopo da loja; `customer_phone` mascarado/omitido para `INSTALADOR`; elegível à anonimização após período de retenção fiscal. |
| `service_orders` | `vehicle_plate`, `vehicle_chassis` | **Dado Identificável** | Necessário para identificação operacional no pátio e requisição WhatsApp. |
| `service_orders` | `rc_amount`, `margin_amount` | **Sigilo Comercial** | Stripping rigoroso na API para qualquer perfil diferente de `GESTOR`. |
| `service_orders` | `vendor_*_pix_key_snapshot` | **PII + Financeiro** | Stripping rigoroso fora de `GESTOR`; preservado para integridade de repasse contábil. |
| `push_subscriptions` | `p256dh_key`, `auth_secret` | **Segredo de Canal** | Nunca expostos em respostas da API ou logs; removidos ao revogar dispositivo. |
| `audit_logs` | `ip_address`, `user_agent`, `before_json`, `after_json` | **Auditoria / PII indireta** | Sanitizar `password_hash` e segredos antes de gravar snapshots; acesso restrito a `GESTOR`. |

---

## 5. Plano de Seeds Oficiais (Idempotente)

O arquivo [seed.ts](file:///c:/projetos/potenza/apps/api/prisma/seed.ts) executa via `upsert` (100% seguro para reexecução em qualquer ambiente):

### 5.1 Bandeiras (7) e Concessionárias (16)

| Bandeira | Lojas (`code` → `name`) |
| :--- | :--- |
| `FIAT` | `FIAT_NP` (FIAT NP), `FIAT_SG` (FIAT SG), `FIAT_NC` (FIAT NC), `FIAT_DC` (FIAT DC), `FIAT_VR` (FIAT VR) |
| `JEEP` | `JEEP_SG` (JEEP SG), `JEEP_CG` (JEEP CG), `JEEP_VR` (JEEP VR) |
| `RAM` | `RAM_VR` (RAM VR) |
| `LEAP` | `LEAP_NC` (LEAP NC), `LEAP_BT` (LEAP BT) |
| `OMODA` | `OMODA_NI` (OMODA NI), `OMODA_VR` (OMODA VR), `OMODA_CF` (OMODA CF) |
| `MG` | `MG_RC` (MG RC) |
| `KIA` | `KIA_NI` (KIA NI) |

### 5.2 Catálogo Oficial de 27 Serviços (22 `GERAL` + 5 `INSULFILM`)

> **Confirmado na Revisão da Fase 0**: Lista oficial exata dos 27 serviços da AE Potenza, com preços-base iniciais editáveis pelo `GESTOR` na Sprint 2.

| # | Código | Serviço | Categoria (Fila) |
| :-: | :--- | :--- | :---: |
| 1 | `GER-01` | LAVAGEM ( LAVAGEM + SECAGEM + ASPIRAÇÃO ) | `GERAL` |
| 2 | `GER-02` | LAVAGEM GERAL (LAVAGEM + SECAGEM + ASPIRAÇÃO + MOTOR) | `GERAL` |
| 3 | `GER-03` | ENCERAMENTO + LAVAGEM GERAL | `GERAL` |
| 4 | `GER-04` | ESPELHAMENTO DA PINTURA + LAVAGEM GERAL | `GERAL` |
| 5 | `GER-05` | POLIMENTO + LAVAGEM GERAL | `GERAL` |
| 6 | `GER-06` | POLIMENTO COM CRISTALIZAÇÃO + LAVAGEM GERAL | `GERAL` |
| 7 | `GER-07` | POLIMENTO DE FAROIS DIANTEIROS | `GERAL` |
| 8 | `GER-08` | VITRIFICACAO + LAVAGEM GERAL | `GERAL` |
| 9 | `GER-09` | MANUTENÇÃO VITRIFICAÇÃO | `GERAL` |
| 10 | `GER-10` | VITRIFICACAO - VIDRO | `GERAL` |
| 11 | `GER-11` | VITRIFICAÇÃO BANCO DE COURO + HIGIENIZAÇÃO DOS BANCOS | `GERAL` |
| 12 | `GER-12` | VITRIFICAÇÃO FARÓIS E LANTERNAS | `GERAL` |
| 13 | `GER-13` | POLIMENTO DE FAROIS + CRISTALIZAÇÃO DE PARABRISAS | `GERAL` |
| 14 | `GER-14` | POLIMENTO DE FAROIS + CRISTALIZAÇÃO DOS VIDROS LATERAIS | `GERAL` |
| 15 | `GER-15` | REMOÇÃO DE CHUVA ÁCIDA | `GERAL` |
| 16 | `GER-16` | REMOÇÃO DE CHUVA ÁCIDA + CRISTALIZAÇÃO | `GERAL` |
| 17 | `GER-17` | DESCONTAMINAÇÃO DE PINTURA | `GERAL` |
| 18 | `GER-18` | HIGIENIZAÇÃO DE INTERIOR | `GERAL` |
| 19 | `GER-19` | HIDRATACAO DE BANCOS DE COURO | `GERAL` |
| 20 | `GER-20` | IMPERMEABILIZAÇÃO DOS BANCOS (TECIDO) | `GERAL` |
| 21 | `GER-21` | SUPER PROT. DE COURO + HIDRATAÇÃO + HIG. INTERIOR + BIOHIGIENIZAÇÃO | `GERAL` |
| 22 | `GER-22` | HIGIENIZAÇÃO DE INTERIOR COM LIMPEZA DE CARPETE | `GERAL` |
| 23 | `INS-01` | INSULFILM POLIÉSTER TRAS E LATERAIS | `INSULFILM` |
| 24 | `INS-02` | INSULFILM NANO CERÂMICA PARABRISA | `INSULFILM` |
| 25 | `INS-03` | INSULFILM POLIESTER PARA BRISA | `INSULFILM` |
| 26 | `INS-04` | INSULFILM NANO CERÂMICA TRAS E LATERAIS | `INSULFILM` |
| 27 | `INS-05` | RETIRADA DE INSULFILM | `INSULFILM` |
