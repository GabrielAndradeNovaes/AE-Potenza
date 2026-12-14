# 08 — Roadmap Incremental (Sprints) e Estratégia de Testes

## 1. Roadmap de Entrega (Fase 0 até Go-Live)

```mermaid
flowchart LR
    F0["Fase 0: Fundacao, Docs, Schema & Scaffolding"] --> S1["Sprint 1: Auth, RBAC, Lojas & Usuarios"]
    S1 --> S2["Sprint 2: Catalogo, Vendedores/Pix & Core O.S."]
    S2 --> S3["Sprint 3: Fluxo < 36h, Inbox, WebSocket & Web Push"]
    S3 --> S4["Sprint 4: Kanban, Modo TV & WhatsApp"]
    S4 --> S5["Sprint 5: Comissoes/Pix & Auditoria UI"]
    S5 --> S6["Sprint 6: Dashboard Executivo & Exports CSV/PDF"]
    S6 --> S7["Sprint 7: E2E, Hardening WCAG/Sec & Rollout 16 Lojas"]
```

### Detalhamento por Sprint

| Fase / Sprint | Escopo Principal | Entregáveis Validados |
| :--- | :--- | :--- |
| **Fase 0 (Atual)** | Fundação, Documentação e Arquitetura | 8 documentos em `docs/`, `AGENTS.md`, monorepo `pnpm`, `infra/docker-compose.yml`, `schema.prisma` validado, `seed.ts` (7 bandeiras, 16 lojas, 27 serviços), esqueletos executáveis `api`, `web` e `shared`. |
| **Sprint 1** | Autenticação, RBAC, Lojas & Usuários | Login CPF/E-mail + Argon2id, JWT + Refresh Token HttpOnly com rotação/reuso, `JwtAuthGuard`, `RolesGuard`, `StoreScopeGuard`, `AuditService` transacional, CRUD de Usuários com escopo N:N, telas Login + AppShell + Gestão de Usuários. |
| **Sprint 2** | Catálogo, Vendedores/Pix & Core O.S. | CRUD Catálogo (27 serviços), CRUD Vendedores + Importação CSV (`dry-run` + relatório), abertura e listagem paginada de O.S., cálculo financeiro exato (`70/30` e `100/0`), travas `America/Sao_Paulo`, snapshots Pix, Payload Stripping por perfil e Cancelamento Lógico. |
| **Sprint 3** | Aprovações `< 36h`, WebSocket & Web Push | Detecção `< 36h` (`AGUARDANDO_APROVACAO`), Inbox de Aprovações 1 clique, Socket.IO Gateway com Redis Adapter (`room:store:<storeId>` e `:managers`), Service Worker PWA + Web Push VAPID (Desktop, Android, iOS 16.4+). |
| **Sprint 4** | Pátio Kanban, Modo TV & WhatsApp | Filas independentes `GERAL` e `INSULFILM`, avanço de status pelo `INSTALADOR` com concorrência otimista (`version`) e observações técnicas, Modo TV Oficina em alto contraste, gerador de Requisição Eletrônica WhatsApp. |
| **Sprint 5** | Comissões & Pix + Trilha de Auditoria | Prévia e fechamento de comissões por período/quinzena, controle de repasse `PENDENTE`/`PAGO` individual e em lote, visualizador paginado da Trilha de Auditoria para `GESTOR`. |
| **Sprint 6** | Dashboard Executivo & Exportações | Queries agregadas no Postgres (faturamento, RC, margem, cortesias por bandeira/loja, SLA `< 36h`), gráficos Chart.js, exportações CSV (anti-Formula Injection) e PDF A4 Paisagem com sigilo por perfil. |
| **Sprint 7** | Hardening, E2E, Piloto & Go-Live | Suite Playwright + `axe-core` WCAG 2.1 AA, pentest interno focado em Anti-IDOR/Payload Stripping, teste de backup/restore Postgres, piloto em 2 lojas (ex.: `FIAT NP` + `JEEP SG`) e rollout controlado para as 16 concessionárias. |

---

## 2. Estratégia de Testes (Pirâmide de Qualidade)

```mermaid
flowchart TB
    E2E["E2E (Playwright + axe-core WCAG) — Fluxos criticos multi-perfil e Modo TV"]
    INT["Integracao API (Supertest + PostgreSQL 16 + Redis 7 reais) — Anti-IDOR, Payload Stripping, Transacoes"]
    UNIT["Unitarios (Vitest) — Calculo financeiro em centavos, Regras de data America/Sao_Paulo, Mascaramento LGPD, Maquina de Estados"]

    UNIT --> INT --> E2E
```

### 2.1 Testes Unitários (Execução rápida em `< 5s`)
- **Ferramenta**: `Vitest` em `@potenza/shared`, `@potenza/api` e `@potenza/web`.
- **Alvos Obrigatórios (Cobertura >= 90% em domínio puro)**:
  - Cálculo financeiro em centavos (`VENDA` 70%/30% e `CORTESIA` 100%/0%, casos de borda de arredondamento como `R$ 0,01`, `R$ 33,33`, `R$ 999.999,99`).
  - Regras temporais em `America/Sao_Paulo` (virada de dia UTC vs BRT, horário `07:59` bloqueado vs `08:00` permitido, janela exata de `35h59m` vs `36h00m`).
  - Transições válidas e inválidas da máquina de estados da O.S.
  - Mascaramento LGPD (CPF, E-mail, Pix) e sanitização anti-CSV Formula Injection.
  - Mappers de DTO garantindo ausência física de `rcAmount`/`marginAmount` fora de `GESTOR`.

### 2.2 Testes de Integração (Banco Real — Sem Mocks de Prisma)
- **Ambiente**: PostgreSQL 16 e Redis 7 efêmeros via Docker Compose/Testcontainers em CI.
- **Bateria Obrigatória de Segurança e Consistência**:
  1. **Anti-IDOR**: usuário da `FIAT NP` tentando acessar/editar/cancelar O.S. da `RAM VR` → deve receber `403 STORE_SCOPE_FORBIDDEN`.
  2. **Payload Stripping**: `VENDEDOR`, `INSTALADOR` e `CONSULTOR` consultando `GET /orders` e `GET /orders/:id` → `expect(body).not.toHaveProperty('rcAmount')`.
  3. **Atomicidade**: falha simulada durante gravação de `audit_logs` deve dar rollback completo na mutação da O.S.
  4. **Idempotência**: duas requisições idênticas com a mesma `Idempotency-Key` criam apenas 1 O.S.
  5. **Concorrência Otimista**: dois instaladores tentando avançar a mesma O.S. com `version: 1` → o primeiro vence (`200`), o segundo recebe `409 ORDER_VERSION_CONFLICT`.
  6. **Rotação e Reuso de Refresh Token**: reapresentação de refresh token antigo revoga toda a família e invalida novas renovações.

### 2.3 Testes End-to-End (Playwright + Acessibilidade `axe-core`)
- Fluxo completo: `VENDEDOR` cria O.S. `< 36h` → `GESTOR` recebe atualização na Inbox e aprova em 1 clique → `INSTALADOR` vê no Kanban, inicia e conclui → `GESTOR` fecha comissão e dá baixa no Pix.
- Validação automática `@axe-core/playwright` em todas as telas principais verificando zero violações críticas/sérias de **WCAG 2.1 AA**.
- Teste de regressão visual/responsiva (Desktop 1440px, Mobile 390px e Modo TV 1920x1080).

---

## 3. Definition of Done (DoD) — Obrigatória para Toda PR e Sprint

Uma tarefa ou Sprint só é considerada **CONCLUÍDA** quando atende a 100% dos critérios abaixo:

1. **Qualidade de Código**: `pnpm lint`, `pnpm format:check`, `pnpm typecheck` e `pnpm build` passam com zero erros e zero warnings bloqueantes; nenhum `any` introduzido.
2. **Segurança & RBAC**: Toda nova rota possui Guards explícitos (`JwtAuthGuard`, `RolesGuard`, `StoreScopeGuard` ou `@Public()` justificado), DTO validado com `class-validator`/Zod e teste negativo de acesso indevido.
3. **Sigilo & LGPD**: Nenhum campo `valor_rc`/`margem` vaza fora de `GESTOR`; nenhum dado PII novo fica fora do `redact` do Pino.
4. **Auditoria & Zero Hard Delete**: Toda mutação de domínio executa em `prisma.$transaction` com `audit_logs` e sem `DELETE` físico em entidades de negócio.
5. **Testes**: Testes unitários + integração passando com banco real para novos fluxos críticos.
6. **UI & Acessibilidade** *(quando houver frontend)*: Zero emojis, tokens oficiais Vuetify, navegável por teclado e verificado contra o checklist WCAG 2.1 AA.
7. **Documentação Atualizada**: Contratos em `docs/05-Contrato-API-e-Eventos.md` e `docs/03-Banco-de-Dados-ERD.md` refletem exatamente o código entregue.
