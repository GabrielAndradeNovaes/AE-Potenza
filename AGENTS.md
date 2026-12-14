# AGENTS.md — Governança de Engenharia (Gestão de Serviços AE Potenza)

Este arquivo define regras **obrigatórias e inegociáveis** para qualquer agente ou engenheiro trabalhando neste repositório. Antes de implementar qualquer feature, consulte os documentos de referência em `docs/`.

---

## 1. Mapa Rápido do Monorepo

- `apps/api`: Backend NestJS + TypeScript (`strict: true`), Monólito Modular (12 módulos: `auth`, `stores`, `users`, `catalog`, `vendors`, `orders`, `approvals`, `commissions`, `notifications`, `reports`, `audit`, `health`), Prisma ORM (PostgreSQL 16), Redis 7, Socket.IO e `web-push`.
- `apps/web`: Frontend Vue 3 (`<script setup lang="ts">`), Vite, Vuetify 3, Pinia, Vue Router, TanStack Query, Chart.js e Vite PWA.
- `packages/shared`: Pacote `@potenza/shared` com enums, tipos de contrato, constantes de domínio, regras puras (dinheiro/datas/LGPD) e schemas Zod.
- `infra/`: Docker Compose (PostgreSQL 16 + Redis 7), Dockerfiles multi-stage e configuração Nginx.
- `docs/`: Especificação completa (`01` a `09`). Mantenha os contratos em `docs/` sincronizados com qualquer alteração de API ou schema.
- `.github/workflows/ci.yml` e `commitlint.config.mjs`: Pipeline de CI/CD no GitHub Actions e validação de Conventional Commits.

---

## 2. Proibições Explícitas (Bloqueantes em Review e CI)

1. **PROIBIDO Hard Delete**: Nunca execute `DELETE` (Prisma `delete`/`deleteMany`) em `service_orders`, `order_approvals`, `commission_closings`, `commission_entries`, `audit_logs`, `users`, `vendors`, `stores` ou `service_catalog`. Use cancelamento lógico (`status = CANCELADO` + `cancellation_reason` obrigatório >= 10 chars) ou desativação lógica (`is_active = false` / `deleted_at`).
2. **PROIBIDO Expor Dados Financeiros Sigilosos fora de `GESTOR`**: `rcAmount` (`valor_rc`), `marginAmount`, `marginPercent` e chaves Pix completas **NUNCA** podem existir no payload JSON, evento WebSocket, notificação Web Push, CSV ou PDF retornado para `VENDEDOR`, `INSTALADOR` ou `CONSULTOR`. Para `INSTALADOR` e `CONSULTOR`, omita também `grossAmount`.
3. **PROIBIDO `any` em TypeScript**: Proibido usar `any`, `@ts-ignore` ou desabilitar regras de tipagem sem justificativa documentada. Use `unknown` + validação/narrowing estrito.
4. **PROIBIDO Ponto Flutuante em Dinheiro**: Nunca calcule valores monetários usando `float`/`number` decimal (`valor * 0.7`). Use exclusivamente `DECIMAL(12,2)` no PostgreSQL e os utilitários em centavos inteiros de `@potenza/shared`.
5. **PROIBIDO Confiar no Frontend para Regras Críticas**: Cálculo de `valor_rc`/margem, travas de data/hora (`America/Sao_Paulo`), exigência de aprovação `< 36h`, RBAC e escopo de loja devem ser validados 100% no backend.
6. **PROIBIDO Listagens Sem Paginação ou Agregações em Memória**: Toda rota de listagem exige paginação server-side (`limit <= 100`). KPIs e gráficos do Dashboard devem agregar no PostgreSQL (`groupBy`/`aggregate`/SQL parametrizado), nunca carregando tabelas inteiras no Node.js.
7. **PROIBIDO Mutação sem Auditoria Atômica**: Toda mudança de estado de negócio (O.S., aprovação, avanço no Kanban, cancelamento, fechamento/baixa de comissão, gestão de usuários) deve gravar `audit_logs` dentro da **mesma** `prisma.$transaction`.
8. **PROIBIDO Emojis na UI**: Nenhum emoji em textos, botões, badges, títulos, toasts ou notificações. Utilize apenas ícones vetoriais padronizados (`@mdi/js`).
9. **PROIBIDO Logar PII ou Segredos**: Nunca logue `password`, `cpf`, `pixKey`, `authorization`, `cookie` ou tokens. Preserve sempre a configuração de `redact` no `nestjs-pino`.
10. **PROIBIDO Retornar Entidades Prisma Diretamente**: Sempre serialize respostas através de DTO Mappers explícitos por perfil (`toOrderDto(entity, actor.role)`).

---

## 3. Regras Obrigatórias de Segurança (RBAC + Anti-IDOR + LGPD)

- **Guards em Toda Rota**: Toda rota da API é protegida por padrão (`JwtAuthGuard`, `RolesGuard`, `StoreScopeGuard`). Rotas públicas exigem `@Public()` explícito (`health`, `auth/login`, `auth/refresh`).
- **Prevenção de IDOR em 3 Camadas**:
  1. `StoreScopeGuard` valida `storeId`/`storeIds` recebidos em `params`, `query` e `body`.
  2. Queries Prisma filtram obrigatoriamente por `storeId: { in: actor.storeIds }` quando `!actor.allStores`.
  3. WebSocket valida o vínculo da loja antes de `client.join("room:store:<storeId>")` e exige `GESTOR` para `room:store:<storeId>:managers`.
- **Autenticação**: Login por CPF (normalizado em 11 dígitos) ou E-mail (lowercase) + senha com **Argon2id**. Access Token JWT (15 min) apenas em memória no frontend; Refresh Token em cookie `HttpOnly`, `Secure`, `SameSite=Lax` com rotação e detecção de reuso por `family_id`.
- **Proteção de Entrada e Idempotência**: `ValidationPipe` global (`whitelist: true`, `forbidNonWhitelisted: true`, `transform: true`); `Idempotency-Key` obrigatória em criação de O.S., aprovações `< 36h` e geração de fechamento de comissões.
- **Erros Padronizados**: Toda resposta de erro deve seguir **RFC 7807** (`application/problem+json`) via `ProblemDetailsFilter`, com código de domínio estável e sem stack trace em produção.
- **CSV Seguro**: Sanitize células iniciadas com `=`, `+`, `-`, `@`, `\t` ou `\r` contra CSV Formula Injection.

---

## 4. Regras Obrigatórias de Dinheiro, Datas e Domínio

- **Dinheiro**:
  - Persistência: `@db.Decimal(12, 2)` no Prisma / PostgreSQL.
  - Cálculo (`@potenza/shared/domain/financial`): `VENDA` → `rc = 70%`, `margem = 30%`; `CORTESIA` → `rc = 100%`, `margem = 0%`, usando aritmética inteira em centavos com arredondamento `HALF_UP`.
  - Transporte JSON: strings decimais canônicas com 2 casas (ex.: `"1250.00"`).
- **Datas e Horários (`America/Sao_Paulo`)**:
  - Toda validação de data usa explicitamente o fuso `America/Sao_Paulo` via `@potenza/shared/domain/schedule` — nunca dependa do fuso do servidor/container.
  - `service_date >= hoje` (calendário SP), `delivery_date >= service_date`, `delivery_time >= "08:00"`.
  - Regra `< 36h`: para `VENDEDOR`, intervalo inferior a 36h exige `urgency_justification` (>= 10 chars) e cria O.S. em `AGUARDANDO_APROVACAO` + registro em `order_approvals` + disparo de WebSocket e Web Push após commit.
- **Snapshots Imutáveis**:
  - Ao criar O.S., copie snapshot de nome/código do serviço (`service_order_items`) e nome/tipo/chave Pix dos vendedores AC/Veic (`service_orders`) para preservar integridade histórica mesmo se o cadastro mudar depois.
- **Concorrência no Kanban**:
  - Atualizações de status (`AGENDADO -> EM_EXECUCAO -> CONCLUIDO`) devem validar `version` (otimista) e retornar `409 ORDER_VERSION_CONFLICT` em caso de corrida.
- **Notificações Pós-Commit**:
  - Emita eventos WebSocket e Web Push **somente após** a `prisma.$transaction` concluir com sucesso.

---

## 5. Convenções de Código, Arquitetura e UI

- **Arquitetura NestJS**: Mantenha os 12 módulos isolados em `apps/api/src/modules/<dominio>`. Não importe repositórios internos entre módulos; comunique-se por serviços públicos ou eventos tipados.
- **Frontend Vue 3 + Vuetify 3**:
  - Use estritamente `<script setup lang="ts">` e Composition API.
  - Use Pinia apenas para estado global de sessão/escopo/UI e **TanStack Query** para cache e sincronização de dados do servidor.
  - Design System: sidebar `slate-950` (`#020617`), fundo `slate-50` (`#F8FAFC`), bordas `1px solid #E2E8F0`, baixa elevação, destaque `orange-600` (`#EA580C`) / CTAs `orange-700` (`#C2410C` para contraste WCAG >= 4.5:1).
  - Acessibilidade **WCAG 2.1 AA**: foco visível (`:focus-visible`), navegação por teclado completa, ARIA em Drawers/Modais/Kanban, badges com cor + ícone SVG + texto, alvos >= `44x44px` no mobile, `overscroll-behavior: contain` e scroll lock em drawers mobile.
- **Suporte a Navegadores**: Baseline Widely Available (Chrome/Edge/Firefox últimas 2 versões e Safari 16.4+ para PWA/Web Push iOS).

---

## 6. Padrão de Testes e Comandos de Verificação

Antes de concluir qualquer alteração, execute e verifique:

```bash
pnpm lint          # ESLint em todo o monorepo
pnpm format:check  # Prettier em todo o monorepo
pnpm typecheck     # tsc --noEmit (strict) em shared, api e web
pnpm test          # Suites unitarias (Vitest)
pnpm build         # Build completo de shared, api e web
```

Para alterações de banco de dados:

```bash
pnpm --filter @potenza/api prisma:validate
pnpm --filter @potenza/api prisma:generate
```

### Testes Obrigatórios por Feature

- Regras puras (financeiro, datas, LGPD, máquina de estados) → testes unitários em `packages/shared` e `apps/api`.
- Qualquer novo endpoint → testes de integração cobrindo: sucesso, validação `422` RFC 7807, tentativa Anti-IDOR (`403 STORE_SCOPE_FORBIDDEN`) e **Payload Stripping** por perfil.
- Fluxos críticos de UI → testes E2E Playwright + verificação de acessibilidade `@axe-core/playwright`.

---

## 7. Governança Git, Commits Semânticos e CI/CD (Obrigatório)

Toda alteração ou entrega concluída neste repositório **DEVE** obrigatoriamente seguir este fluxo antes de ser considerada finalizada:

1. **Validação Local Completa**: Executar e garantir exit code `0` em `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test` e `pnpm build` (além de `prisma:validate` e `prisma:generate` sempre que houver alteração de schema).
2. **Auditoria de Arquivos Sensíveis**: Conferir `git status` e `git diff --cached` para assegurar que **nenhum arquivo sensível** (`.env`, chaves privadas VAPID/JWT, dumps SQL, certificados ou artefatos temporários) seja adicionado ao controle de versão.
3. **Commits Semânticos (Conventional Commits)**: Toda mensagem de commit deve seguir estritamente o padrão `<tipo>(<escopo>): <descrição imperativa curta>`, validado por `commitlint.config.mjs` e pelo CI:
   - Tipos permitidos: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`.
   - Exemplos válidos:
     - `ci(github): configurar workflow de CI e validacao de commits semanticos`
     - `feat(reports): implementar dashboard executivo com agregacoes PostgreSQL`
     - `feat(commissions): implementar fechamento quinzenal de comissoes e repasse Pix`
     - `test(e2e): adicionar suite Playwright com auditoria WCAG axe-core`
4. **Push Obrigatório para o GitHub**: Após cada entrega validada e commitada, executar `git push` para o repositório remoto (`origin main` ou branch ativa em caso de PR) para acionar automaticamente o pipeline do **GitHub Actions** (`.github/workflows/ci.yml`).
   - **PROIBIDO** usar `git push --force` ou reescrever histórico na branch `main`.
