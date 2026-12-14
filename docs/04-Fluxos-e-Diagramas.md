# 04 — Fluxos Críticos e Diagramas de Sequência e Estados

Todos os fluxos abaixo descrevem o comportamento alvo validado 100% no backend da plataforma **Gestão de Serviços AE Potenza**.

---

## 1. Login Corporativo + Refresh Token com Rotação e Detecção de Reuso

```mermaid
sequenceDiagram
    autonumber
    participant U as Navegador (Vue 3)
    participant API as NestJS AuthModule
    participant DB as PostgreSQL (users / refresh_tokens / audit_logs)

    U->>API: POST /api/v1/auth/login (cpfOuEmail, password)
    API->>DB: Busca usuario ativo por cpf normalizado ou email lowercase
    API->>API: Verifica senha com Argon2id e checa lockout
    alt Credenciais invalidas
        API->>DB: Incrementa failed_login_attempts + grava audit_logs
        API-->>U: 401 Unauthorized (RFC 7807)
    else Credenciais validas
        API->>API: Gera Access JWT (15m) + Refresh Token opaco + family_id
        API->>DB: Transaction: grava hash SHA-256 em refresh_tokens + audit_logs
        API-->>U: 200 OK (accessToken + mustChangePassword + Set-Cookie HttpOnly Refresh)
        opt mustChangePassword = true (1o acesso ou reset)
            U->>API: POST /api/v1/auth/change-password (currentPassword, newPassword)
            API->>DB: Transaction: atualiza Argon2id, must_change_password=false, revoga demais sessoes + audit_logs
            API-->>U: 200 OK (novo accessToken liberado)
        end
    end

    Note over U,API: Apos expiracao do Access Token (15 min)
    U->>API: POST /api/v1/auth/refresh (Cookie HttpOnly)
    API->>DB: Busca refresh_token por token_hash
    alt Token ja revogado (Reuso detectado!)
        API->>DB: Transaction: revoga TODA a family_id + grava alerta de seguranca em audit_logs
        API-->>U: 401 AUTH_REFRESH_REUSE_DETECTED (limpa cookie)
    else Token valido e ativo
        API->>DB: Transaction: revoga token atual, cria novo token na mesma family_id (replaced_by_id)
        API-->>U: 200 OK (novo accessToken + novo Set-Cookie HttpOnly)
    end
```

---

## 2. Abertura de O.S. com Prazo `< 36h` → Aprovação via Web Push → Entrada na Fila

```mermaid
sequenceDiagram
    autonumber
    participant V as Vendedor (PWA)
    participant API as NestJS Orders / Approvals
    participant DB as PostgreSQL (ACID)
    participant WS as Socket.IO + Redis Adapter
    participant PUSH as Web Push (VAPID)
    participant G as Gestor (PWA / Mobile)
    participant TV as Oficina (Kanban / Modo TV)

    V->>API: POST /api/v1/orders (Idempotency-Key + payload)
    API->>API: StoreScopeGuard valida acesso a storeId
    API->>API: Valida datas (America/Sao_Paulo), hora >= 08:00 e calcula valor_rc/margem em centavos
    API->>API: Detecta prazo < 36h e exige urgencyJustification
    API->>DB: Transaction: cria service_order (AGUARDANDO_APROVACAO) + items + order_approval (PENDENTE) + audit_logs + idempotency_key
    DB-->>API: Commit OK

    par Notificacao em Tempo Real + Push
        API->>WS: Emite approval.created para room:store:<storeId>:managers
        WS-->>G: Atualiza badge Inbox em tempo real
        API->>PUSH: Envia Web Push (VAPID) para subscriptions dos gestores da loja
        PUSH-->>G: Notificacao nativa (Desktop / Android / iOS PWA)
    end

    API-->>V: 201 Created (DTO sem valor_rc e sem margem)

    Note over G,API: Gestor abre notificacao e aprova em 1 clique
    G->>API: POST /api/v1/approvals/:id/approve (Idempotency-Key)
    API->>API: RolesGuard(GESTOR) + StoreScopeGuard
    API->>DB: Transaction: order_approval=APROVADO + service_order=AGENDADO + audit_logs
    DB-->>API: Commit OK
    API->>WS: Emite order.created / order.status_changed para room:store:<storeId>
    WS-->>TV: Card aparece instantaneamente na fila GERAL ou INSULFILM
    API-->>G: 200 OK (Aprovacao concluida)
```

---

## 3. Ciclo de Vida (Máquina de Estados) da Ordem de Serviço

```mermaid
stateDiagram-v2
    [*] --> AGUARDANDO_APROVACAO: Vendedor cria O.S. com prazo < 36h (justificativa obrigatoria; split automatico via order_group_id se misto)
    [*] --> AGENDADO: Prazo >= 36h ou Gestor cria (< 36h auto-aprovada com audit_logs)

    AGUARDANDO_APROVACAO --> AGENDADO: Gestor aprova (1 clique + audit_logs)
    AGUARDANDO_APROVACAO --> CANCELADO: Gestor recusa ou Vendedor cancela logicamente com motivo (read-only para edicao)

    AGENDADO --> EM_EXECUCAO: Instalador ou Gestor inicia servico (started_at)
    AGENDADO --> CANCELADO: Gestor cancela (motivo obrigatorio)

    EM_EXECUCAO --> CONCLUIDO: Instalador ou Gestor finaliza servico (completed_at)
    EM_EXECUCAO --> CANCELADO: Gestor cancela excepcionalmente (motivo obrigatorio)

    CONCLUIDO --> [*]: Elegivel para fechamento de comissoes (imutavel)
    CANCELADO --> [*]: Registro preservado logicamente (zero hard delete)
```

### Regras de Transição (Validadas no Backend)

| Origem | Destino | Perfis Autorizados | Pré-Condições |
| :--- | :--- | :--- | :--- |
| *(novo)* | `AGUARDANDO_APROVACAO` | `VENDEDOR` | Diferença `< 36h` e `urgencyJustification` preenchida. |
| *(novo)* | `AGENDADO` | `VENDEDOR` (`>= 36h`), `GESTOR` | Datas/hora válidas em `America/Sao_Paulo`. |
| `AGUARDANDO_APROVACAO` | `AGENDADO` | `GESTOR` (escopo da loja) | Registro `order_approvals` pendente; gera auditoria. |
| `AGUARDANDO_APROVACAO` | `CANCELADO` | `GESTOR` (escopo da loja), `VENDEDOR` (autor da O.S. pendente) | `decisionReason` / `cancellationReason` >= 10 chars (edição bloqueada enquanto pendente). |
| `AGENDADO` | `EM_EXECUCAO` | `INSTALADOR`, `GESTOR` | Controle de versão otimista (`version`) válido; grava `started_at`. |
| `EM_EXECUCAO` | `CONCLUIDO` | `INSTALADOR`, `GESTOR` | Controle de versão otimista (`version`) válido; grava `completed_at`. |
| `AGENDADO` / `EM_EXECUCAO` | `CANCELADO` | `GESTOR` | `cancellationReason` >= 10 chars; nunca permitido em `CONCLUIDO` já pago em comissão. |

---

## 4. Atualização em Tempo Real do Kanban / Modo TV Oficina (Socket.IO + Redis)

```mermaid
sequenceDiagram
    autonumber
    participant TV as Modo TV / Kanban (Loja FIAT NP)
    participant INST as Instalador Mobile (Loja FIAT NP)
    participant API1 as API Node A (Socket.IO)
    participant REDIS as Redis 7 (Pub/Sub Adapter)
    participant API2 as API Node B (Socket.IO)
    participant DB as PostgreSQL

    TV->>API2: Connect WSS (Bearer Access JWT)
    API2->>API2: Valida JWT e escopo de lojas do usuario
    TV->>API2: emit("store.subscribe", { storeId: "FIAT_NP" })
    API2->>API2: Verifica vinculo FIAT_NP -> join("room:store:<FIAT_NP_ID>")
    API2-->>TV: ack({ subscribed: true })

    INST->>API1: PATCH /api/v1/orders/:id/status { status: "EM_EXECUCAO", version: 1, technicalNotes }
    API1->>DB: Transaction: UPDATE service_orders WHERE id=:id AND version=1 (+ audit_logs)
    DB-->>API1: Commit OK (version=2)
    API1->>REDIS: Publish "order.status_changed" -> room:store:<FIAT_NP_ID> (payload sem campos financeiros)
    REDIS->>API2: Fan-out evento para sockets da sala
    API2-->>TV: event("order.status_changed", { orderId, category, status, version })
    TV->>TV: Atualiza card no Kanban / Modo TV sem reload
```

---

## 5. Fechamento de Comissões & Repasse Pix por Quinzena/Período

```mermaid
sequenceDiagram
    autonumber
    participant G as Gestor (Modulo Comissoes)
    participant API as NestJS CommissionsModule
    participant DB as PostgreSQL (ACID)

    G->>API: POST /api/v1/commissions/closings/preview (storeIds, periodStart, periodEnd)
    API->>API: RolesGuard(GESTOR) + StoreScopeGuard
    API->>DB: Consulta O.S. CONCLUIDO no periodo ainda sem commission_entry ativa
    API-->>G: 200 OK (previa agrupada por vendedor + snapshot Pix + totais em centavos)

    G->>API: POST /api/v1/commissions/closings (Idempotency-Key + periodo + lojas)
    API->>DB: Transaction: cria commission_closing (FECHADO) + commission_entries (PENDENTE com snapshot Pix da O.S.) + audit_logs
    DB-->>API: Commit OK
    API-->>G: 201 Created (Lote gerado com referenceCode)

    Note over G,API: Apos transferencia Pix bancaria
    G->>API: PATCH /api/v1/commissions/entries/:id/pay { paymentReference }
    API->>DB: Transaction: atualiza entry para PAGO (paid_at, paid_by_id) + recalcula status do closing + audit_logs
    DB-->>API: Commit OK
    API-->>G: 200 OK (Repasse confirmado e auditado)
```
