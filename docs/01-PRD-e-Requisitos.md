# 01 — PRD e Especificação de Requisitos (Gestão de Serviços AE Potenza)

| Metadado | Valor |
| :--- | :--- |
| **Produto** | Gestão de Serviços AE Potenza |
| **Fase** | Fase 0 — Fundação, Documentação e Arquitetura |
| **Escopo Organizacional** | 7 Bandeiras Automotivas · 16 Concessionárias · 27 Serviços |
| **Timezone Oficial** | `America/Sao_Paulo` (BRT/BRST) |
| **Status** | Aprovado — Em execução (Sprint 1) |

---

## 1. Visão do Produto e Contexto Corporativo

A plataforma **Gestão de Serviços AE Potenza** é um sistema interno B2B multi-loja projetado para padronizar, auditar e acelerar a operação de serviços automotivos (estética, proteção veicular e linha de películas/insulfilm) em todas as **16 concessionárias** distribuídas nas **7 bandeiras** do grupo.

O sistema resolve cinco dores estruturais comuns em grupos de concessionárias:

1. **Perda de visibilidade operacional entre vendas e oficina**: agendamentos informais geram gargalos no pátio, atrasos na entrega ao cliente e retrabalho.
2. **Descontrole de prazos urgentes (< 36 horas)**: encaixes sem aprovação formal sobrecarregam instaladores e comprometem entregas já agendadas.
3. **Vazamento de margem e distorção em cortesias**: ausência de separação rigorosa entre `VENDA` (custo RC 70%, margem bruta 30%) e `CORTESIA` (custo RC 100%, margem 0%) dificulta o controle de rentabilidade por bandeira e por loja.
4. **Risco de exposição de dados financeiros e PII**: planilhas ou ferramentas sem segregação de perfil expõem `valor_rc`, margens e chaves Pix para perfis não autorizados.
5. **Fechamento manual de comissões e Pix**: alterações cadastrais de vendedores quebram o histórico de repasses quinzenais/periódicos.

---

## 2. Estrutura Organizacional Oficial (Seed Base)

### 2.1 Bandeiras e Concessionárias (7 Bandeiras · 16 Lojas)

| Bandeira | Código | Concessionárias (Lojas) | Qtd |
| :--- | :--- | :--- | :---: |
| **FIAT** | `FIAT` | `FIAT NP`, `FIAT SG`, `FIAT NC`, `FIAT DC`, `FIAT VR` | 5 |
| **JEEP** | `JEEP` | `JEEP SG`, `JEEP CG`, `JEEP VR` | 3 |
| **RAM** | `RAM` | `RAM VR` | 1 |
| **LEAP** | `LEAP` | `LEAP NC`, `LEAP BT` | 2 |
| **OMODA** | `OMODA` | `OMODA NI`, `OMODA VR`, `OMODA CF` | 3 |
| **MG** | `MG` | `MG RC` | 1 |
| **KIA** | `KIA` | `KIA NI` | 1 |
| **Total** | **7** | **16 Concessionárias** | **16** |

### 2.2 Roteamento de Filas Operacionais (27 Serviços)

Cada serviço do catálogo oficial pertence a exatamente uma categoria operacional (`ServiceCategory`):

- **`GERAL`** → direciona a O.S. para **Pátio & Agenda Geral** (estética, lavagem, polimento, vitrificação, higienização e impermeabilização).
- **`INSULFILM`** → direciona a O.S. para **Agenda Insulfilm** (Poliéster, Nano Cerâmica e Retirada de Insulfilm).

---

## 3. Personas e Perfis de Acesso (RBAC + Escopo Multi-Loja)

Cada usuário autenticado possui **um perfil (`UserRole`)** e um **escopo multi-loja N:N** definido por `all_stores = true` (acesso às 16 concessionárias) ou por registros na tabela `user_stores`.

| Perfil | Escopo Típico | Objetivo Principal no Sistema | Restrições Críticas |
| :--- | :--- | :--- | :--- |
| **`GESTOR`** | 1..16 lojas (ou `all_stores = true`) | Governança de prazos `< 36h`, análise de margem/cortesias, gestão de comissões/Pix, catálogo, usuários e auditoria. | Gestor com `all_stores = false` visualiza e opera estritamente suas lojas vinculadas; gestão global de catálogo e escopo `all_stores` exige Gestor Global (`all_stores = true`). |
| **`VENDEDOR`** | 1..N lojas vinculadas | Abrir O.S., consultar agenda de entrega, gerar requisição eletrônica de WhatsApp e acompanhar status dos veículos vendidos. | **NUNCA** recebe ou visualiza `valor_rc`, `margem_bruta`, `margem_percentual`, relatórios gerenciais, fechamento de comissões ou gestão de usuários. |
| **`INSTALADOR`** | 1..N lojas vinculadas | Operar filas do Pátio/Kanban e Modo TV (`GERAL` e `INSULFILM`), avançar status (`AGENDADO -> EM_EXECUCAO -> CONCLUIDO`) e registrar observações técnicas. | Não cria, edita ou cancela O.S.; **NUNCA** visualiza qualquer dado financeiro (`valor`, `valor_rc`, `margem`, comissões, Pix). |
| **`CONSULTOR`** | 1..N lojas vinculadas | Acompanhar agendas e previsão de entrega ao cliente em modo somente leitura. | Acesso estritamente **read-only**; sem mutações de estado e sem acesso a dados financeiros sigilosos (`valor_rc`, margem, comissões, Pix). |

---

## 4. Requisitos Funcionais (RF)

### 4.1 Autenticação, Sessão e Governança de Acesso

- **RF-001 — Login Corporativo e Primeiro Acesso**: Permitir autenticação via **CPF** (com ou sem máscara) **ou E-mail** + Senha, sem exigir digitação exata de nome completo. Contas criadas pelo bootstrap ou por `GESTOR`/reset de senha nascem com `must_change_password = true`, exigindo troca obrigatória de senha no primeiro login.
- **RF-002 — Sessão Segura com Rotação**: Emitir Access Token JWT (15 min) e Refresh Token em cookie `HttpOnly` com rotação automática e revogação por família em caso de reuso detectado.
- **RF-003 — Escopo Multi-Loja (N:N)**: Permitir vincular qualquer usuário a 1, várias ou todas as 16 lojas (`all_stores = true`), aplicando filtragem obrigatória em todas as leituras e escritas.
- **RF-004 — Gestão de Usuários e Permissões**: Permitir ao `GESTOR` criar, editar, atribuir perfil/lojas, redefinir senha e desativar logicamente usuários dentro do seu escopo de lojas (sem exclusão física).

### 4.2 Estrutura, Catálogo e Vendedores (Pix)

- **RF-005 — Gestão de Bandeiras e Lojas**: Expor catálogo das 7 bandeiras e 16 concessionárias (seed oficial), filtrando as opções apresentadas na UI conforme o escopo do usuário autenticado.
- **RF-006 — Gestão do Catálogo de Serviços**: Manter os 27 serviços oficiais classificados em `GERAL` ou `INSULFILM`, com código único, preço sugerido (`DECIMAL(12,2)`), tempo estimado e flag de ativação lógica (`is_active`).
- **RF-007 — Cadastro de Vendedores e Chaves Pix**: Manter cadastro dedicado de vendedores automotivos (`AC`, `VEIC` ou `AMBOS`), vinculados a 1..N lojas, contendo tipo de chave Pix (`CPF`, `CNPJ`, `EMAIL`, `PHONE`, `EVP`) e valor da chave.
- **RF-008 — Importação em Lote de Vendedores via CSV**: Permitir ao `GESTOR` importar vendedores e chaves Pix via CSV com modo de pré-validação (*dry-run*), validação de CPF/Pix/lojas, relatório linha a linha de sucessos/erros e execução idempotente (upsert por CPF/identificador dentro do escopo).

### 4.3 Ordens de Serviço (O.S.) e Regras de Negócio no Backend

- **RF-009 — Abertura de O.S. com Roteamento e Split Automático**: Ao selecionar serviços de mesma categoria operacional (`GERAL` ou `INSULFILM`), o backend define automaticamente `service_category` e direciona para a fila correspondente. Se a mesma venda misturar serviços `GERAL` e `INSULFILM`, o backend realiza **split automático dentro da mesma `prisma.$transaction`**, gerando 2 O.S. vinculadas pelo mesmo `order_group_id` (uma para cada fila da oficina).
- **RF-010 — Cálculo Financeiro Exato (Valor RC e Margem)**:
  - Campo obrigatório `order_type`: `VENDA` ou `CORTESIA`.
  - Se `VENDA`: `rc_amount = gross_amount * 0.70` e `margin_amount = gross_amount - rc_amount` (margem bruta de 30%).
  - Se `CORTESIA`: `rc_amount = gross_amount * 1.00` e `margin_amount = 0.00` (margem 0%, custo absorvido).
  - Cálculos executados **exclusivamente no backend** com precisão decimal exata (`DECIMAL(12,2)` / aritmética inteira em centavos).
- **RF-011 — Payload Stripping por Perfil**: A API deve omitir fisicamente `rcAmount`, `marginAmount` e `marginPercent` de todas as respostas JSON para perfis diferentes de `GESTOR`, e omitir também `grossAmount` e dados de comissão/Pix para `INSTALADOR` e `CONSULTOR`.
- **RF-012 — Travas Temporais (`America/Sao_Paulo`)**:
  - Proibir `service_date < hoje` (data calendário em `America/Sao_Paulo`).
  - Proibir `delivery_date < service_date`.
  - Proibir `delivery_time < "08:00"`.
- **RF-013 — Vínculo e Snapshot Histórico de Vendedor/Pix**: Ao associar `Vendedor AC` e/ou `Vendedor Veic` na O.S., o backend valida o vínculo do vendedor com a loja da O.S. e grava snapshot imutável de nome, tipo de chave e chave Pix no registro da O.S.
- **RF-014 — Cancelamento Lógico Obrigatório**: Permitir cancelamento de O.S. apenas via mudança de status para `CANCELADO`, exigindo `cancellation_reason` obrigatório (mínimo 10 caracteres) e registrando `canceled_by_id`, `canceled_at` e log de auditoria. Proibido `DELETE` físico.

### 4.4 Governança de Prazos Urgentes (< 36 horas)

- **RF-015 — Detecção de Prazo Urgente (`< 36h`)**: Medida entre `service_date + service_time` (fallback padrão `08:00` em `America/Sao_Paulo`) e `delivery_date + delivery_time`:
  - Quando um `VENDEDOR` criar O.S. com diferença inferior a **36 horas**: o backend exige `urgency_justification` obrigatória, cria a O.S. em `AGUARDANDO_APROVACAO` (modo somente leitura para o vendedor — podendo apenas cancelar logicamente com motivo e abrir outra), gera registro pendente em `order_approvals` e dispara WebSocket + Web Push (VAPID) aos `GESTOR`es da loja.
  - Quando o próprio `GESTOR` criar O.S. com prazo `< 36 horas`: a O.S. entra diretamente como `AGENDADO` (auto-aprovada), registrando obrigatoriamente o evento de auto-aprovação em `audit_logs`.
- **RF-016 — Inbox de Aprovações (1 Clique)**: Permitir ao `GESTOR` visualizar fila de aprovações pendentes das suas lojas e, em 1 clique:
  - **Aprovar**: transita O.S. para `AGENDADO`, disponibiliza instantaneamente na fila da oficina (`GERAL` ou `INSULFILM`) via WebSocket e registra auditoria.
  - **Recusar**: exige motivo, transita O.S. para `CANCELADO` e notifica o solicitante.

### 4.5 Operação em Oficina (Kanban & Modo TV)

- **RF-017 — Filas Independentes (Pátio Geral e Insulfilm)**: Exibir duas visões independentes (`GERAL` e `INSULFILM`) filtráveis por loja e período, atualizadas em tempo real via WebSocket (`room:store:<storeId>`).
- **RF-018 — Execução pelo Instalador**: Permitir ao `INSTALADOR` (e `GESTOR`) avançar status na sequência válida `AGENDADO -> EM_EXECUCAO -> CONCLUIDO`, registrar `technical_notes` e gravar timestamps `started_at` / `completed_at` com controle de concorrência otimista (`version`).
- **RF-019 — Modo TV Oficina**: Disponibilizar tela otimizada em alto contraste, tipografia ampliada e leitura à distância para monitores de oficina, com atualização em tempo real, indicador de conectividade e reconexão automática.

### 4.6 Comissões, Dashboard, WhatsApp e Exportações

- **RF-020 — Fechamento de Comissões por Período/Quinzena (Parametrizável)**: Permitir ao `GESTOR` configurar os percentuais de comissão em banco (`commission_settings`; padrão inicial `5.00%` Vendedor AC e `2.00%` Vendedor Veic sobre `grossAmount`, e `0%` para `CORTESIA`) e gerar lotes consolidados **multi-loja por padrão** (com filtros opcionais por Bandeira e por Loja) para O.S. concluídas no período, preservando os snapshots de chave Pix.
- **RF-021 — Controle de Repasse Pix (`PENDENTE` / `PAGO`)**: Permitir dar baixa individual ou em lote nos lançamentos de comissão (`PENDENTE -> PAGO`), registrando autor, timestamp e referência de pagamento, tudo em transação atômica com auditoria.
- **RF-022 — Dashboard Executivo**: Disponibilizar visão gerencial exclusiva para `GESTOR` com KPIs agregados no banco de dados: faturamento bruto, custo RC, margem bruta/percentual, volume e custo de **cortesias**, comparativo por bandeira e por loja, e SLA de aprovações `< 36h`.
- **RF-023 — Requisição Eletrônica WhatsApp**: Gerar mensagem padronizada (copiável / deep-link `wa.me`) com os dados operacionais da O.S. (loja, veículo, placa/chassi, serviços, data/hora de serviço e entrega, vendedor), omitindo dados financeiros restritos conforme o perfil.
- **RF-024 — Exportação CSV e PDF A4 Paisagem**: Exportar listagens e relatórios em CSV (com mitigação contra Formula Injection) e PDF padronizado em formato **A4 paisagem (`landscape`)**, aplicando estritamente o filtro de lojas e o mascaramento/remoção de colunas financeiras por perfil.

---

## 5. Requisitos Não Funcionais (RNF)

| Código | Categoria | Requisito Mensurável |
| :--- | :--- | :--- |
| **RNF-001** | Segurança / Auth | Senhas com hash **Argon2id** (OWASP baseline); Access Token JWT (15 min); Refresh Token em cookie `HttpOnly`, `Secure`, `SameSite=Lax` com rotação e detecção de reuso. |
| **RNF-002** | Segurança / Anti-IDOR | `JwtAuthGuard` + `RolesGuard` + `StoreScopeGuard` ativos em todas as rotas autenticadas; zero confiança em `storeId` enviado sem validação de vínculo do usuário. |
| **RNF-003** | Segurança / API | `ValidationPipe` global (`whitelist: true`, `forbidNonWhitelisted: true`, `transform: true`), `helmet`, CORS restritivo, rate limiting (`@nestjs/throttler`) e `Idempotency-Key` em criação de O.S. e aprovações. |
| **RNF-004** | LGPD & Sigilo | Classificação formal de colunas PII; redação automática em logs (`nestjs-pino`); mascaramento em telas/exports quando aplicável; política de retenção e anonimização documentada. |
| **RNF-005** | Integridade Financeira | Armazenamento exclusivo em `DECIMAL(12,2)` no PostgreSQL; zero operações em `float`/`double` para valores monetários. |
| **RNF-006** | Integridade Transacional | Toda mutação de estado (O.S., aprovação, status Kanban, baixa de comissão) deve persistir a alteração e o registro em `audit_logs` dentro da mesma `prisma.$transaction`. |
| **RNF-007** | Escalabilidade / DB | Índices compostos obrigatórios em consultas quentes; paginação server-side obrigatória (`limit <= 100`); agregações de Dashboard executadas no PostgreSQL (nunca em memória no Node.js). |
| **RNF-008** | Performance | P95 de latência de leitura paginada `< 250ms` e mutações transacionais `< 400ms` sob carga de 16 concessionárias simultâneas (~200 usuários concorrentes). |
| **RNF-009** | Tempo Real | Socket.IO segmentado por sala de loja (`room:store:<storeId>`) com suporte nativo a `@socket.io/redis-adapter` para escalabilidade horizontal. |
| **RNF-010** | PWA & Push | Aplicação instalável (Manifest + Service Worker) com Web Push (VAPID) compatível com Android, Desktop e iOS 16.4+ (Tela de Início), com abstração de provedor para E-mail/WhatsApp Cloud API futuros. |
| **RNF-011** | Observabilidade | Logs estruturados JSON (`nestjs-pino`) com `correlationId`, `userId`, `storeId`, `durationMs`; health checks `/api/v1/health/live` e `/api/v1/health/ready` (PostgreSQL + Redis). |
| **RNF-012** | Erros Padronizados | Todas as falhas HTTP seguem **RFC 7807 (Problem Details)** com código de domínio estável e sem vazamento de stack trace em produção. |
| **RNF-013** | Acessibilidade | Conformidade rigorosa **WCAG 2.1 AA**: contraste mínimo 4.5:1 (texto normal) / 3:1 (UI e texto grande), navegação total por teclado, ARIA em Drawers/Modais/Kanban, badges com cor+ícone+texto, alvos >= 44x44px no mobile. |
| **RNF-014** | Design Corporativo | Zero emojis na interface; uso exclusivo de ícones vetoriais padronizados, paleta corporativa `slate-950` / `slate-50` / `orange-600/700`, elevação baixa e bordas 1px. |
| **RNF-015** | Manutenibilidade | TypeScript `strict: true` em todo o monorepo, proibição de `any`, lint/format/testes automatizados em CI e cobertura mínima >= 80% nas regras críticas de domínio. |

---

## 6. Matriz Completa de Permissões (Perfil × Recurso × Ação × Visibilidade)

> **Legenda**: `C` = Criar · `R` = Ler (escopo de lojas) · `U` = Atualizar · `X` = Cancelar/Desativar logicamente · `A` = Aprovar/Recusar · `—` = Proibido (HTTP 403)

| Recurso / Módulo | `GESTOR` (Global `all_stores=true`) | `GESTOR` (Regional `all_stores=false`) | `VENDEDOR` | `INSTALADOR` | `CONSULTOR` |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Bandeiras e Lojas** | `R` (todas 16) | `R` (suas lojas) | `R` (suas lojas) | `R` (suas lojas) | `R` (suas lojas) |
| **Usuários & Permissões** | `C R U X` (todas) | `C R U X` (não-globais, suas lojas) | `—` | `—` | `—` |
| **Catálogo de Serviços (27)** | `C R U X` | `R` | `R` (ativos) | `R` (ativos, sem preço) | `R` (ativos, sem preço) |
| **Vendedores & Chaves Pix** | `C R U X` + CSV | `C R U X` + CSV (suas lojas) | `R` (nome/tipo para seleção, **sem Pix completo**) | `—` | `—` |
| **Ordens de Serviço (O.S.)** | `C R U X` | `C R U X` (suas lojas) | `C R` (suas lojas) | `R` (fila `AGENDADO`..`CONCLUIDO`) | `R` (suas lojas) |
| **Avanço Kanban / Obs. Técnica** | `U` | `U` (suas lojas) | `—` | `U` (`AGENDADO→EM_EXECUCAO→CONCLUIDO` + `technical_notes`) | `—` |
| **Modo TV Oficina** | `R` | `R` (suas lojas) | `R` (suas lojas) | `R` (suas lojas) | `R` (suas lojas) |
| **Inbox Aprovações `< 36h`** | `R A` | `R A` (suas lojas) | `R` (próprias pendências) | `—` | `—` |
| **Comissões & Repasse Pix** | `C R U X` | `C R U X` (suas lojas) | `—` | `—` | `—` |
| **Dashboard Executivo** | `R` (todas) | `R` (suas lojas) | `—` | `—` | `—` |
| **Requisição WhatsApp** | `R` (gerar) | `R` (gerar) | `R` (gerar, sem RC/margem) | `—` | `R` (gerar, sem valores) |
| **Exportação CSV / PDF A4** | `R` (completo) | `R` (completo, suas lojas) | `R` (operacional, sem RC/margem) | `—` | `R` (agenda, sem valores) |
| **Trilha de Auditoria** | `R` (todas) | `R` (suas lojas) | `—` | `—` | `—` |

### 6.1 Visibilidade de Campos Sensíveis na Resposta da API (Payload Stripping)

| Campo na Entidade | `GESTOR` | `VENDEDOR` | `INSTALADOR` | `CONSULTOR` |
| :--- | :---: | :---: | :---: | :---: |
| `grossAmount` (Valor da O.S.) | Visível | Visível | **Omitido** | **Omitido** |
| `rcAmount` (`valor_rc`) | Visível | **Omitido** | **Omitido** | **Omitido** |
| `marginAmount` (Lucro Bruto) | Visível | **Omitido** | **Omitido** | **Omitido** |
| `marginPercent` (% Margem) | Visível | **Omitido** | **Omitido** | **Omitido** |
| `vendor*PixKeySnapshot` (Chave Pix) | Visível (mascarada na lista, completa no detalhe/comissão) | **Omitido** | **Omitido** | **Omitido** |
| `customerPhone` | Visível | Visível | Mascarado/Omitido | Visível |
| `technicalNotes` | Visível | Visível | Visível + Editável | Visível |
| `urgencyJustification` | Visível | Visível | Visível (badge urgência) | Visível |

---

## 7. Critérios de Aceite das Regras Críticas (BDD)

### CA-01 — Cálculo Financeiro de Venda vs Cortesia
- **Dado** um `GESTOR` ou `VENDEDOR` criando uma O.S. com `grossAmount = "1000.00"` e `orderType = "VENDA"`,
- **Quando** a O.S. for persistida no banco,
- **Então** o backend deve gravar `rc_amount = 700.00` e `margin_amount = 300.00`, e se o solicitante for `VENDEDOR`, a resposta HTTP **não** deve conter as propriedades `rcAmount`, `marginAmount` ou `marginPercent`.
- **Dado** `orderType = "CORTESIA"` e `grossAmount = "1000.00"`,
- **Então** o backend deve gravar `rc_amount = 1000.00` e `margin_amount = 0.00`.

### CA-02 — Travas de Data e Hora em `America/Sao_Paulo`
- **Dado** que a data atual em `America/Sao_Paulo` é `2026-12-14`,
- **Quando** um usuário tentar agendar `serviceDate = "2026-12-13"`, ou `deliveryDate < serviceDate`, ou `deliveryTime = "07:59"`,
- **Então** a API deve rejeitar com HTTP `422 Unprocessable Entity` em formato RFC 7807 contendo código de domínio específico (`ORDER_PAST_SERVICE_DATE`, `ORDER_DELIVERY_BEFORE_SERVICE` ou `ORDER_DELIVERY_TIME_BEFORE_0800`).

### CA-03 — Aprovação Obrigatória `< 36 horas`
- **Dado** um `VENDEDOR` agendando entrega com intervalo `< 36h`,
- **Quando** omitir `urgencyJustification`, a API retorna HTTP `422` (`ORDER_URGENCY_JUSTIFICATION_REQUIRED`).
- **Quando** informar `urgencyJustification` válida, a API cria a O.S. com `status = AGUARDANDO_APROVACAO`, registra `order_approvals` como `PENDENTE`, grava `audit_logs` na mesma transação e emite eventos WebSocket + Web Push para os gestores da loja.
- **Quando** um `GESTOR` da loja aprovar em 1 clique, a O.S. muda para `AGENDADO` e aparece instantaneamente no Kanban/Modo TV da fila correspondente (`GERAL` ou `INSULFILM`).

### CA-04 — Isolamento Multi-Loja (Anti-IDOR)
- **Dado** um usuário vinculado apenas às lojas `FIAT NP` e `JEEP SG`,
- **Quando** tentar consultar, criar, alterar ou conectar-se via WebSocket usando o `storeId` de `RAM VR`,
- **Então** a API/Gateway deve bloquear com HTTP `403 Forbidden` (ou desconexão/erro WS) e registrar evento de acesso negado em log estruturado.

### CA-05 — Cancelamento Lógico e Zero Hard Delete
- **Dado** uma O.S. existente em status `AGENDADO`,
- **Quando** um `GESTOR` solicitar cancelamento sem motivo, a API rejeita com HTTP `422`.
- **Quando** informar motivo válido, o registro permanece no banco com `status = CANCELADO`, `canceled_at`, `canceled_by_id`, `cancellation_reason` e entrada imutável em `audit_logs`.
