# Guia Completo de Instalação e Execução — Gestão de Serviços AE Potenza

Este guia contém o passo a passo exato e verificado para clonar, configurar, subir o banco de dados e executar a plataforma **Gestão de Serviços AE Potenza** em outra máquina (**Windows PowerShell**, **Linux** ou **macOS**), tanto em **modo demonstração** quanto em **modo operacional limpo** ou **build de produção**.

---

## 1. Visão Geral dos Serviços e Portas Locais

| Serviço                            | Tecnologia                    | Porta Padrão | Endereço / Verificação                             |
| ---------------------------------- | ----------------------------- | ------------ | -------------------------------------------------- |
| **PostgreSQL 16**                  | Docker (`postgres:16-alpine`) | `5432`       | `localhost:5432` (banco `potenza_dev`)             |
| **Redis 7**                        | Docker (`redis:7-alpine`)     | `6379`       | `localhost:6379` (WebSocket Adapter + healthcheck) |
| **Backend API**                    | NestJS + Prisma + Socket.IO   | `3000`       | `http://localhost:3000/api/v1/health/ready`        |
| **Frontend Web / PWA**             | Vue 3 + Vite + Vuetify 3      | `5173`       | `http://localhost:5173`                            |
| **Preview de Produção (opcional)** | Vite Preview                  | `4173`       | `http://127.0.0.1:4173`                            |

---

## 2. Pré-requisitos Obrigatórios na Nova Máquina

Instale os 4 softwares abaixo antes de começar:

1. **Git** (`>= 2.40`):
   - Windows: https://git-scm.com/download/win
   - Linux (Ubuntu/Debian): `sudo apt update && sudo apt install -y git`
   - macOS: `xcode-select --install`
2. **Node.js 22 LTS** (`>= 22.0.0`):
   - Download oficial: https://nodejs.org/ (escolha a versão **22 LTS**).
   - O Node.js 22 já inclui o **Corepack**, usado para ativar exatamente o `pnpm@10.6.5` declarado em `package.json`.
3. **pnpm 10.6.5 via Corepack**:
   - No **Windows (PowerShell como Administrador)** ou **Linux/macOS**:
     ```bash
     corepack enable
     corepack prepare pnpm@10.6.5 --activate
     ```
   - _Observação no Windows:_ se você não abrir o terminal como Administrador e o comando `pnpm` não for reconhecido depois, **basta substituir `pnpm` por `corepack pnpm`** em todos os comandos deste guia — funciona sem privilégios administrativos.
4. **Docker + Docker Compose v2**:
   - Windows: instale o **Docker Desktop for Windows** (https://www.docker.com/products/docker-desktop/) com o backend **WSL 2** habilitado e **mantenha o Docker Desktop aberto** antes de executar o passo 5.
   - macOS: **Docker Desktop for Mac** aberto em execução.
   - Linux: **Docker Engine** + plugin `docker-compose-plugin` (usuário no grupo `docker`).

### Conferência rápida dos pré-requisitos

Execute no terminal da nova máquina e confirme que todos retornam versão válida:

```bash
git --version
node -v          # deve ser v22.x ou superior
corepack pnpm -v # deve retornar 10.6.5
docker --version
docker compose version
```

---

## 3. Passo 1 — Clonar o Repositório

Escolha uma pasta de projetos (ex.: `C:\projetos` no Windows ou `~/projetos` no Linux/macOS):

### Windows (PowerShell)

```powershell
mkdir C:\projetos -ErrorAction SilentlyContinue
cd C:\projetos
git clone https://github.com/GabrielAndradeNovaes/AE-Potenza.git potenza
cd C:\projetos\potenza
```

### Linux / macOS (Bash/Zsh)

```bash
mkdir -p ~/projetos
cd ~/projetos
git clone https://github.com/GabrielAndradeNovaes/AE-Potenza.git potenza
cd ~/projetos/potenza
```

---

## 4. Passo 2 — Instalar Dependências e Compilar `@potenza/shared`

Na raiz do projeto (`potenza/`):

```bash
corepack pnpm install --frozen-lockfile
corepack pnpm --filter @potenza/shared build
```

> **Por que compilar `@potenza/shared` agora?**
> O monorepo possui o pacote compartilhado `packages/shared`, consumido pela API (`apps/api`), pelo Frontend (`apps/web`) e pelos scripts Prisma (`seed-demo.ts` e `bootstrap-admin.ts`) a partir de `packages/shared/dist`. Compilá-lo imediatamente evita qualquer erro `Cannot find module '@potenza/shared'`.

---

## 5. Passo 3 — Configurar Variáveis de Ambiente (`.env`)

Entenda onde cada processo lê as variáveis de ambiente:

- **`.env` (raiz do projeto):** lido pelo Docker Compose (`docker compose --env-file .env ...`) e usado como fallback pelos scripts Prisma (`apps/api/prisma/load-env.ts`).
- **`apps/api/.env`:** lido diretamente pelo NestJS (`pnpm dev:api`) e pela CLI do Prisma (`prisma migrate`, `prisma generate`).
- **`apps/web/.env` (opcional):** em desenvolvimento local o Frontend já usa por padrão `http://localhost:3000/api/v1` e `http://localhost:3000`, então só precisa ser criado se você mudar a porta da API.

### 5.1 Copiar o modelo `.env.example` para `.env` e `apps/api/.env`

**Windows (PowerShell):**

```powershell
Copy-Item .env.example .env
Copy-Item .env.example apps\api\.env
```

**Linux / macOS (Bash/Zsh):**

```bash
cp .env.example .env
cp .env.example apps/api/.env
```

### 5.2 Conferir / ajustar os valores em `.env` e `apps/api/.env`

Mantenha os dois arquivos sincronizados (`.env` e `apps/api/.env`). Os valores abaixo funcionam imediatamente em ambiente local:

```dotenv
NODE_ENV=development
TZ=America/Sao_Paulo

API_PORT=3000
API_HOST=0.0.0.0
API_GLOBAL_PREFIX=api
CORS_ORIGINS=http://localhost:5173
LOG_LEVEL=info

# PostgreSQL 16 (a senha aqui precisa ser igual a da DATABASE_URL)
POSTGRES_DB=potenza_dev
POSTGRES_USER=potenza
POSTGRES_PASSWORD=troque_esta_senha_local
POSTGRES_PORT=5432
DATABASE_URL="postgresql://potenza:troque_esta_senha_local@localhost:5432/potenza_dev?schema=public"

# Redis 7 (a senha aqui precisa ser igual a da REDIS_URL)
REDIS_HOST=localhost
REDIS_PORT=6379
REDIS_PASSWORD=troque_esta_senha_redis
REDIS_URL="redis://:troque_esta_senha_redis@localhost:6379"

# Segredos JWT (minimo de 32 caracteres cada)
JWT_ACCESS_SECRET="potenza_local_access_secret_com_mais_de_32_caracteres_2026"
JWT_ACCESS_EXPIRES_IN=15m
JWT_REFRESH_SECRET="potenza_local_refresh_secret_com_mais_de_32_caracteres_2026"
JWT_REFRESH_EXPIRES_DAYS=7
COOKIE_SECURE=false
COOKIE_SAME_SITE=lax
COOKIE_DOMAIN=
AUTH_MAX_FAILED_ATTEMPTS=5
AUTH_LOCKOUT_MINUTES=15

# Opcional: usado apenas se escolher o Modo Limpo (prisma:bootstrap-admin)
BOOTSTRAP_ADMIN_NAME="Gestor Global AE Potenza"
BOOTSTRAP_ADMIN_CPF=""
BOOTSTRAP_ADMIN_EMAIL=""
BOOTSTRAP_ADMIN_PASSWORD=""

THROTTLE_TTL_MS=60000
THROTTLE_LIMIT=120

# Opcional: Web Push PWA (deixe vazio se nao for testar notificacoes push locais)
VAPID_SUBJECT="mailto:ti@aepotenza.com.br"
VAPID_PUBLIC_KEY=""
VAPID_PRIVATE_KEY=""

VITE_API_BASE_URL=http://localhost:3000/api/v1
VITE_WS_URL=http://localhost:3000
VITE_APP_NAME="Gestao de Servicos AE Potenza"
```

> **Opcional — Habilitar Web Push (PWA) localmente:**
> Para testar notificações push reais de aprovação `< 36h`, gere um par de chaves VAPID e cole `VAPID_PUBLIC_KEY` e `VAPID_PRIVATE_KEY` nos arquivos `.env` e `apps/api/.env`:
>
> ```bash
> corepack pnpm --filter @potenza/api vapid:generate
> ```

> **Segurança:** nunca adicione `.env` ou `apps/api/.env` ao Git (o `.gitignore` já bloqueia esses arquivos automaticamente).

---

## 6. Passo 4 — Subir PostgreSQL 16 e Redis 7 via Docker

Certifique-se de que o **Docker Desktop** (ou serviço Docker) está em execução e rode na raiz do projeto:

```bash
docker compose --env-file .env -f infra/docker-compose.yml up -d
```

Aguarde ~10 segundos e confirme que ambos os containers estão com status **`healthy`**:

```bash
docker compose -f infra/docker-compose.yml ps
```

Saída esperada:

- `potenza-postgres` — `Up ... (healthy)` na porta `5432`
- `potenza-redis` — `Up ... (healthy)` na porta `6379`

> **E se a porta `5432` ou `6379` já estiver ocupada na outra máquina?**
> Altere `POSTGRES_PORT=5433` (e a porta dentro de `DATABASE_URL` para `:5433`) e/ou `REDIS_PORT=6380` (e a porta dentro de `REDIS_URL` para `:6380`) em `.env` e `apps/api/.env`, e rode novamente o `docker compose --env-file .env -f infra/docker-compose.yml up -d`.

---

## 7. Passo 5 — Gerar Prisma Client, Aplicar Migrations e Popular o Banco

Execute na raiz do projeto:

```bash
corepack pnpm --filter @potenza/api prisma:generate
corepack pnpm --filter @potenza/api prisma:migrate:deploy
```

Agora escolha **UMA** das duas opções de carga inicial abaixo:

### Opção A — Ambiente de Demonstração Completo (Recomendado para Testes / Apresentação)

Popula de forma idempotente todas as 7 bandeiras, 16 concessionárias com dados fiscais e CNPJs Módulo 11 válidos, 27 serviços oficiais, 10 vendedores com os 3 modelos de comissão (`Padrão`, `% Personalizado`, `Valor Fixo/O.S.`), 18 O.S. com datas dinâmicas no fuso `America/Sao_Paulo` (2 pendências `< 36h`, veículos em SLA crítico no Kanban e 9 O.S. concluídas para Comissões & Pix) e 4 usuários prontos:

```bash
corepack pnpm --filter @potenza/api prisma:seed:demo
```

> **Trava de segurança:** este comando recusa execução automaticamente se `NODE_ENV=production`.

#### Credenciais prontas criadas pelo `prisma:seed:demo`

Senha padrão para todos os 4 perfis: **`Potenza@2026`** (sem troca obrigatória no 1º acesso). Você pode entrar usando **E-mail** ou **CPF** (com ou sem pontuação):

| Perfil              | E-mail                             | CPF              | Escopo de Concessionárias       |
| ------------------- | ---------------------------------- | ---------------- | ------------------------------- |
| **GESTOR** (Global) | `gestor.demo@aepotenza.com.br`     | `529.982.247-25` | Todas as 16 lojas (7 bandeiras) |
| **VENDEDOR**        | `vendedor.demo@aepotenza.com.br`   | `111.444.777-35` | `FIAT NP`, `FIAT SG`            |
| **INSTALADOR**      | `instalador.demo@aepotenza.com.br` | `390.533.447-05` | `FIAT NP`                       |
| **CONSULTOR**       | `consultor.demo@aepotenza.com.br`  | `714.287.938-60` | `JEEP VR`                       |

### Opção B — Ambiente Limpo (Apenas Catálogo Oficial + 1º Gestor Master)

Use esta opção se quiser começar com o banco limpo (sem O.S. ou vendedores fictícios):

1. Carregue as 7 bandeiras, 16 lojas, 27 serviços oficiais e parâmetros padrão de comissão (`5% AC / 2% Veic`):
   ```bash
   corepack pnpm --filter @potenza/api prisma:seed
   ```
2. Preencha `BOOTSTRAP_ADMIN_NAME`, `BOOTSTRAP_ADMIN_CPF` (CPF válido Módulo 11), `BOOTSTRAP_ADMIN_EMAIL` e `BOOTSTRAP_ADMIN_PASSWORD` (mín. 8 caracteres, maiúscula, minúscula e número) em `.env` e `apps/api/.env`.
3. Crie o 1º **GESTOR Global** (exigirá troca de senha obrigatória em `/first-access` no 1º login):
   ```bash
   corepack pnpm --filter @potenza/api prisma:bootstrap-admin
   ```

---

## 8. Passo 6 — Iniciar a Aplicação (Modo Desenvolvimento)

Abra **2 terminais separados** na pasta raiz do projeto (`potenza/`):

### Terminal 1 — Backend API (`http://localhost:3000`)

```bash
corepack pnpm --filter @potenza/api dev
```

Aguarde aparecer no log:

```text
AE Potenza API executando em http://0.0.0.0:3000/api/v1
```

**Teste rápido da API:** abra no navegador ou via `curl`:

- `http://localhost:3000/api/v1/health/live` -> deve retornar `{"status":"ok",...}`
- `http://localhost:3000/api/v1/health/ready` -> deve retornar `postgres: up` e `redis: up`

### Terminal 2 — Frontend Web / PWA (`http://localhost:5173`)

```bash
corepack pnpm --filter @potenza/web dev
```

Aguarde aparecer:

```text
Local: http://localhost:5173/
```

Abra **`http://localhost:5173`** no navegador e faça login com uma das credenciais do Passo 5.

> **Importante sobre Cookies e CORS local:** acesse sempre via **`http://localhost:5173`** (e não misture `http://127.0.0.1:5173` com `CORS_ORIGINS=http://localhost:5173`), para que o cookie `HttpOnly` de Refresh Token funcione corretamente.

---

## 9. Executar em Modo Produção Local (Opcional)

### 9.1 Via Build Compilado (Node + Vite Preview)

```bash
corepack pnpm --filter @potenza/shared build
corepack pnpm --filter @potenza/api build
corepack pnpm --filter @potenza/web build
```

Confirme que `apps/api/dist/main.js` e `apps/web/dist/sw.js` foram gerados e inicie em 2 terminais:

- **Terminal 1 (API):** `node apps/api/dist/main.js`
- **Terminal 2 (Web):** `corepack pnpm --filter @potenza/web preview --host 127.0.0.1 --port 4173 --strictPort`

_(Se usar a porta `4173`, lembre-se de incluir `http://127.0.0.1:4173` em `CORS_ORIGINS` no `.env` da API.)_

### 9.2 Via Imagens Docker de Produção

Para validar ou subir as imagens containerizadas (`infra/Dockerfile.api` e `infra/Dockerfile.web`):

```bash
docker build -f infra/Dockerfile.api -t potenza-api:local .
docker build -f infra/Dockerfile.web --build-arg VITE_API_BASE_URL=http://localhost:3000/api/v1 --build-arg VITE_WS_URL=http://localhost:3000 -t potenza-web:local .
```

Para deploy completo em servidor/nuvem com HTTPS, Nginx, backup automatizado e hardening, consulte [docs/09-Checklist-Go-Live-e-Operacao.md](docs/09-Checklist-Go-Live-e-Operacao.md).

---

## 10. Executar Validações, Testes Automatizados e E2E (Opcional)

```bash
# Formatação (Prettier) e Lint (ESLint)
corepack pnpm format:check
corepack pnpm lint

# Checagem estrita de tipos (compila @potenza/shared antes de checar api e web)
corepack pnpm --filter @potenza/shared typecheck
corepack pnpm --filter @potenza/shared build
corepack pnpm --filter @potenza/api typecheck
corepack pnpm --filter @potenza/web typecheck

# Testes unitários e de integração (Vitest + Supertest)
corepack pnpm -r test
```

### Suíte E2E (Playwright + Auditoria WCAG 2.1 AA `axe-core`)

1. Instale o navegador Chromium do Playwright (apenas uma vez na máquina):
   ```bash
   corepack pnpm exec playwright install chromium
   ```
2. Garanta que PostgreSQL e Redis estão rodando, migrations + seed + bootstrap foram aplicados e o build está atualizado (`shared`, `api`, `web`), com `CORS_ORIGINS=http://localhost:5173,http://127.0.0.1:4173`.
3. Execute os testes E2E:
   ```bash
   corepack pnpm test:e2e
   ```

---

## 11. Rotinas do Dia a Dia: Parar, Atualizar ou Zerar o Banco

### Parar o sistema (preservando todos os dados do banco)

1. Pressione `Ctrl + C` nos terminais da API e do Frontend.
2. Pare os containers Docker:
   ```bash
   docker compose -f infra/docker-compose.yml down
   ```

### Atualizar o código após `git pull`

1. **Pare** o servidor `dev:api` (`Ctrl + C`) antes de rodar comandos Prisma (no Windows o servidor aberto trava o arquivo `.dll.node` do Prisma).
2. Execute na raiz do projeto:
   ```bash
   git pull origin main
   corepack pnpm install --frozen-lockfile
   corepack pnpm --filter @potenza/shared build
   corepack pnpm --filter @potenza/api prisma:generate
   corepack pnpm --filter @potenza/api prisma:migrate:deploy
   ```
3. Reinicie `dev:api` e `dev:web`.

### Zerar o banco de dados completamente (reset limpo)

> **Atenção:** o comando abaixo apaga **todos os dados locais** dos volumes do PostgreSQL e Redis. Use apenas em ambiente de desenvolvimento/demonstração.

```bash
docker compose -f infra/docker-compose.yml down -v
docker compose --env-file .env -f infra/docker-compose.yml up -d
corepack pnpm --filter @potenza/api prisma:migrate:deploy
corepack pnpm --filter @potenza/api prisma:seed:demo
```

---

## 12. Solução de Problemas Comuns (Troubleshooting)

| Sintoma / Erro                                                             | Causa Provável                                                                     | Solução                                                                                                                                                                  |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `'pnpm' não é reconhecido...` (Windows)                                    | Corepack não ativou o shim global no PATH                                          | Rode `corepack enable` em PowerShell como Administrador **ou** use `corepack pnpm ...` em todos os comandos.                                                             |
| `EPERM: operation not permitted, rename ... query_engine-windows.dll.node` | A API (`dev:api`) está rodando e mantendo a DLL do Prisma aberta no Windows        | Pare `dev:api` (`Ctrl + C`), execute `corepack pnpm --filter @potenza/api prisma:generate` e reinicie `dev:api`.                                                         |
| `Cannot find module '@potenza/shared'`                                     | `packages/shared/dist` ainda não foi compilado                                     | Execute `corepack pnpm --filter @potenza/shared build`.                                                                                                                  |
| `Environment variable not found: DATABASE_URL`                             | Falta copiar `.env.example` para `.env` e `apps/api/.env`                          | Copie `.env.example` para `.env` e `apps/api/.env` e confirme a linha `DATABASE_URL`.                                                                                    |
| `P1001: Can't reach database server at localhost:5432`                     | Docker Desktop fechado ou container `potenza-postgres` parado                      | Abra o Docker Desktop, rode `docker compose --env-file .env -f infra/docker-compose.yml up -d` e aguarde status `healthy`.                                               |
| `password authentication failed for user "potenza"`                        | Senha do volume antigo do PostgreSQL difere de `POSTGRES_PASSWORD` no `.env`       | Ajuste a senha no `.env` para a mesma usada na criação do volume **ou** recrie o volume local com `docker compose -f infra/docker-compose.yml down -v` e suba novamente. |
| Login entra e desloga ao recarregar a página (F5)                          | Divergência de origem (`127.0.0.1` vs `localhost`) ou `COOKIE_SECURE=true` em HTTP | Use `COOKIE_SECURE=false` localmente, `CORS_ORIGINS=http://localhost:5173` e acesse sempre via `http://localhost:5173`.                                                  |
| `BLOQUEADO POR SEGURANCA: prisma:seed:demo`                                | Variável `NODE_ENV` está definida como `production`                                | Defina `NODE_ENV=development` no `.env` / shell antes de rodar o seed de demonstração.                                                                                   |
| `fatal: detected dubious ownership in repository` (Git no Windows)         | Pasta clonada por outro usuário/administrador no Windows                           | Execute `git config --global --add safe.directory C:/projetos/potenza` (ajustando para o caminho real da pasta).                                                         |
