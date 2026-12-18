# 07 — Design System Enterprise e Acessibilidade (WCAG 2.1 AA)

## 1. Direção Visual Corporativa (AE Potenza)

A interface da plataforma **Gestão de Serviços AE Potenza** segue uma estética **corporativa B2B de alta legibilidade**, sóbria e sem distrações:
- **Zero Emojis**: Proibido o uso de emojis em títulos, badges, botões, notificações ou mensagens de sistema. Utilizar exclusivamente ícones vetoriais padronizados (`@mdi/js` SVG via Vuetify 3).
- **Superfícies Limpas e Baixa Elevação**: Fundo claro `slate-50` (`#F8FAFC`), cards brancos (`#FFFFFF`) com bordas sutis de `1px solid #E2E8F0` (`slate-200`) e `elevation="0"` (sombras reservadas apenas a overlays, menus e drawers).
- **Hierarquia Cromática Controlada**: Sidebar institucional fixa escura `slate-950` (`#020617`) e destaque de marca laranja (`orange-600`/`orange-700`) reservado **exclusivamente** a CTAs primários, foco ativo e indicadores de ação principal.

---

## 2. Tokens de Tema (Vuetify 3) e Verificação de Contraste WCAG 2.1 AA

### 2.1 Paleta Oficial (Tema Claro Corporativo)

| Token | Hex | Uso Principal | Contraste Verificado (WCAG AA) |
| :--- | :--- | :--- | :--- |
| `sidebar` (`slate-950`) | `#020617` | Sidebar fixa lateral e Modo TV (fundo escuro) | Texto `#F8FAFC` sobre `#020617` = **19.4:1** (AAA) |
| `background` (`slate-50`) | `#F8FAFC` | Fundo geral da aplicação | Texto `#0F172A` sobre `#F8FAFC` = **17.1:1** (AAA) |
| `surface` | `#FFFFFF` | Cards, tabelas, drawers e topbar | Texto `#0F172A` sobre `#FFFFFF` = **17.8:1** (AAA) |
| `border` (`slate-200`) | `#E2E8F0` | Bordas 1px de cards, inputs e divisores | — |
| `text-secondary` (`slate-600`) | `#475569` | Labels, subtítulos, metadados | `#475569` sobre `#FFFFFF` = **7.5:1** (AAA) |
| `primary-accent` (`orange-600`) | `#EA580C` | Ícones de destaque, bordas ativas, indicadores >= 3:1 | `#EA580C` sobre `#FFFFFF` = **3.55:1** (AA para UI/ícones e texto grande bold) |
| `primary` (`orange-700`) | `#C2410C` | **CTAs Primários com texto branco 14px** (hover `#9A3412`) | `#FFFFFF` sobre `#C2410C` = **5.18:1** (**AA garantido para texto normal >= 4.5:1**) |
| `success` (`emerald-700`) | `#047857` | Status `CONCLUIDO`, `APROVADO`, `PAGO` | `#FFFFFF` sobre `#047857` = **5.48:1** (AA) |
| `warning` (`amber-800`) | `#92400E` | Status `AGUARDANDO_APROVACAO`, prazo `< 36h` | `#92400E` sobre `#FEF3C7` = **7.7:1** (AAA) |
| `info` (`sky-700`) | `#0369A1` | Status `AGENDADO`, `EM_EXECUCAO` | `#FFFFFF` sobre `#0369A1` = **5.9:1** (AA) |
| `error` (`red-700`) | `#B91C1C` | Status `CANCELADO`, `RECUSADO`, erros de validação | `#FFFFFF` sobre `#B91C1C` = **6.4:1** (AA) |

> **Nota Arquitetural de Contraste**: `#EA580C` (`orange-600`) com texto branco possui razão ~3.55:1, aprovada apenas para texto grande (>= 18.66px bold) e elementos gráficos (>= 3:1). Por isso, o tema Vuetify aplica `#C2410C` (`orange-700`, contraste 5.18:1) no preenchimento de botões primários de tamanho padrão e preserva `#EA580C` (`orange-600`) em acentos gráficos, bordas ativas e badges de marca, cumprindo **100% WCAG 2.1 AA sem concessões**.

### 2.2 Paleta Oficial (Tema Escuro Corporativo — `potenzaDark`)

O segundo tema oficial da plataforma utiliza base Slate profunda (evitando preto `#000000` chapado para reduzir fadiga visual) com alternância em tempo real (`Claro` / `Escuro` / `Sistema`) na Topbar, Menu da Conta, Drawer Mobile, Tela de Login/1º Acesso e Modo TV Oficina:

| Token | Hex | Uso Principal | Contraste Verificado (WCAG AA) |
| :--- | :--- | :--- | :--- |
| `background` | `#0B1120` | Fundo geral da aplicação (Slate 950 profundo) | Texto `#F1F5F9` sobre `#0B1120` = **17.4:1** (AAA) |
| `surface` | `#111827` | Cards, tabelas, drawers e topbar | Texto `#F1F5F9` sobre `#111827` = **15.8:1** (AAA) |
| `surface-variant` | `#1E293B` | Cabeçalhos de tabela, blocos sutis e elevação secundária | Texto `#F1F5F9` sobre `#1E293B` = **12.9:1** (AAA) |
| `border` | `#263348` | Bordas sutis `1px` de cards, tabelas e divisores | — |
| `text-secondary` / labels | `#CBD5E1` (`opacity: 1`) | `.v-label`, `.v-field-label`, subtítulos, hints e `.text-medium-emphasis` | `#CBD5E1` sobre `#111827` = **11.7:1** / sobre `#1E293B` = **9.6:1** (AAA) |
| `primary` (CTA sólido) | `#C2410C` + `#FFFFFF` | Botões primários sólidos e badges de contagem | `#FFFFFF` sobre `#C2410C` = **5.18:1** (AA) |
| `primary-accent` (texto/foco) | `#FB923C` | Links, ícones, botões `text`/`outlined`/`tonal` e foco no escuro | `#FB923C` sobre `#111827` = **7.9:1** (AAA) / sobre `#1E293B` = **6.5:1** (AA+) |
| `secondary` | `#94A3B8` | Botões secundários (`outlined`/`text`) e ações neutras | `#94A3B8` sobre `#111827` = **6.8:1** (AA+) |
| `success` / `warning` / `error` / `info` | `#4ADE80` / `#FBBF24` / `#F87171` / `#60A5FA` | Badges, alertas e indicadores semânticos com texto escuro de alto contraste nos sólidos e texto claro (`#86EFAC`, `#FCD34D`, `#FCA5A5`, `#93C5FD`) nos tonais | **>= 5.4:1** em todos os pares (AA/AAA) |

- **Persistência Segura sem `localStorage`:** a preferência de tema é salva exclusivamente no cookie simples de UI `potenza_theme=light|dark|system; Path=/; Max-Age=31536000; SameSite=Lax` (e `Secure` sob HTTPS), preservando `localStorage.length === 0` e `sessionStorage.length === 0` em aparelhos compartilhados.
- **Anti-FOUC & Controles Nativos:** `<meta name="color-scheme" content="light dark">`, script síncrono mínimo no `index.html` e `color-scheme: light | dark` no `:root` adaptam instantaneamente `<input type="date">`, `<input type="time">`, scrollbars e `<meta name="theme-color">` (`#0F172A` claro / `#0B1120` escuro).
- **Gráficos & PDFs:** gráficos Chart.js do Dashboard Executivo reagem em tempo real ao tema ativo; os PDFs oficiais gerados no backend permanecem sempre em fundo branco A4 Paisagem para impressão fiel.

### 2.3 Tipografia e Espaçamento
- **Fonte UI**: `Inter`, fallback `system-ui, -apple-system, Segoe UI, Roboto, sans-serif`.
- **Números Tabulares**: `font-variant-numeric: tabular-nums` obrigatório em valores monetários (`R$`), contadores, placas, horários e KPIs de tabelas/dashboard para alinhamento perfeito de colunas.
- **Raio de Borda**: `6px` (botões/inputs), `8px` (cards/painéis), `9999px` (pills de status).

---

## 3. Padrões de Componentes Corporativos

### 3.1 Shell Principal (Sidebar Fixa + Topbar Responsiva)
- **Desktop (`>= 1280px`)**: Sidebar fixa de `256px` em `slate-950` (`#020617`) com itens agrupados por perfil (itens sem permissão nunca são renderizados no menu, além da proteção no Router e API).
- **Mobile/Tablet (`< 1280px`)**: Sidebar transforma-se em Navigation Drawer temporário com:
  - `overscroll-behavior: contain` no container rolável do drawer;
  - trava de rolagem no `<body>` enquanto aberto;
  - fechamento via `Esc`, clique no backdrop ou botão explícito com `aria-label`.
- **Topbar (`64px`)**:
  - Seletor de Loja/Escopo (mostra apenas lojas vinculadas ao usuário, ou opção "Todas as Lojas" quando possui múltiplas);
  - Badge clicável da **Inbox de Aprovações `< 36h`** (somente `GESTOR`, com `aria-live="polite"`);
  - Indicador de conexão em tempo real (WebSocket conectado/reconectando);
  - Menu do usuário (perfil, status de Web Push e Sair).

### 3.2 Badges de Status (Nunca Apenas Cor)
Todo status operacional ou financeiro deve combinar **Cor Semântica + Ícone Vetorial + Texto Explícito**:

| Status | Ícone (`@mdi/js`) | Estilo (Fundo / Texto / Borda) |
| :--- | :--- | :--- |
| `AGUARDANDO_APROVACAO` | `mdiClockAlertOutline` | `#FEF3C7` / `#92400E` / `#F59E0B` |
| `AGENDADO` | `mdiCalendarClock` | `#E0F2FE` / `#075985` / `#0284C7` |
| `EM_EXECUCAO` | `mdiWrenchClock` | `#FFEDD5` / `#9A3412` / `#EA580C` |
| `CONCLUIDO` | `mdiCheckCircleOutline` | `#D1FAE5` / `#065F46` / `#10B981` |
| `CANCELADO` | `mdiCancel` | `#FEE2E2` / `#991B1B` / `#EF4444` |

### 3.3 Kanban de Pátio (`GERAL` e `INSULFILM`)
- Colunas padronizadas: **Agendado** (`AGENDADO`), **Em Execução** (`EM_EXECUCAO`) e **Concluído Hoje** (`CONCLUIDO`).
- Cards enxutos com foco operacional: número da O.S., placa/modelo, serviço(s), horário de entrega em destaque (`tabular-nums`), indicador de urgência `< 36h` e botão explícito de avanço de etapa (além de acessibilidade por teclado — **nunca** depender apenas de drag-and-drop).
- Seletor por abas acessível (`role="tablist"`) alternando entre **Pátio & Agenda Geral** e **Agenda Insulfilm**.

### 3.4 Drawer Lateral de Detalhe/Criação de O.S.
- Largura `520px` no desktop e tela cheia no mobile.
- Gerenciamento de foco: move foco ao abrir, mantém *focus trap* dentro do drawer e retorna foco ao elemento disparador ao fechar (`Esc` ou botão Fechar).
- `overscroll-behavior: contain` no corpo rolável e rodapé fixo com ações claras.

### 3.5 Tabelas Enxutas (Server-Side)
- Paginação obrigatória, ordenação por cabeçalho acessível (`aria-sort`), filtros persistidos na URL (`query string`) e estados explícitos para *Loading* (skeleton), *Vazio* (ação sugerida) e *Erro* (botão tentar novamente com `correlationId`).

---

## 4. Diretrizes Mobile (Oficina) e Modo TV Oficina

### 4.1 Mobile na Oficina (Instaladores e Vendedores)
- **Alvos de toque mínimos**: `>= 44x44px` (`min-height: 44px; min-width: 44px`) em todos os botões de ação, checkboxes, filtros e abas.
- **Uso com uma mão**: Ações primárias do instalador ("Iniciar Serviço", "Concluir Serviço") posicionadas na área inferior alcançável ou em destaque com confirmação simples contra toque acidental.
- **PWA Instalável**: Manifest com `display: standalone`, ícones padronizados e banner de instrução para gestores em Safari iOS 16.4+ ativarem Web Push após adicionar à Tela de Início.

### 4.2 Modo TV Oficina (`/tv/:storeId/:category`)
- **Alto Contraste Escuro**: Fundo `#020617` (`slate-950`), cards `#0F172A` (`slate-900`) com bordas `#334155` (`slate-700`) e texto `#F8FAFC`.
- **Leitura à Distância (3 a 6 metros)**:
  - Placa / Modelo do Veículo: `>= 28px` bold;
  - Horário de Entrega: `>= 32px` bold `tabular-nums`;
  - Nome do Serviço e Status: `>= 20px` semibold.
- **Resiliência 24/7**:
  - Sem sidebar nem navegação distrativa;
  - Relógio local (`America/Sao_Paulo`) e indicador discreto de status WebSocket;
  - Reconexão automática com *exponential backoff* + ressincronização silenciosa via REST após reconectar;
  - **Zero exposição financeira**: tela projeta estritamente dados operacionais.

---

## 5. Checklist Obrigatório WCAG 2.1 AA e Suporte a Navegadores

- **Política de Suporte a Navegadores**: Chrome/Edge (últimas 2 versões), Firefox (últimas 2 versões), Safari 16.4+ (macOS/iOS PWA) — recursos **Baseline Widely Available** sem polyfills pesados.
- **Checklist por Componente (Verificado em Code Review e E2E com `axe-core`)**:
  - [ ] Contraste >= `4.5:1` para texto normal e >= `3:1` para texto grande/ícones/bordas de input.
  - [ ] Toda funcionalidade operável 100% via teclado (`Tab`, `Shift+Tab`, `Enter`, `Space`, `Esc`, setas em abas/menus).
  - [ ] Foco visível de alto contraste (`:focus-visible` com outline `2px solid #EA580C` e `outline-offset: 2px`) nunca removido com `outline: none`.
  - [ ] Link "Pular para o conteúdo principal" (*Skip to content*) no topo do `AppShell`.
  - [ ] Landmarks semânticos (`<header>`, `<nav>`, `<main>`, `<aside>`) e hierarquia de headings (`h1` único por página).
  - [ ] Drawers e modais com `role="dialog"`, `aria-modal="true"`, `aria-labelledby`, focus trap e restauração de foco.
  - [ ] Formulários com `<label>` associado, `aria-invalid`, `aria-describedby` ligando mensagens de erro e `autocomplete` apropriado.
  - [ ] Badges e alertas nunca comunicam informação exclusivamente pela cor (sempre cor + ícone SVG + texto).
  - [ ] Regiões dinâmicas (toasts, badges de aprovação, erros de formulário) com `aria-live="polite"` ou `role="alert"`.
  - [ ] Respeito a `@media (prefers-reduced-motion: reduce)` desabilitando transições não essenciais.
  - [ ] Alvos interativos >= `44x44px` em viewports touch/mobile e `overscroll-behavior: contain` em drawers.
