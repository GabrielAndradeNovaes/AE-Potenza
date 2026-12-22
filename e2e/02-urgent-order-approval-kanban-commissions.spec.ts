import { expect, test } from '@playwright/test';
import { expectZeroSeriousA11yViolations } from './helpers/a11y';
import {
  E2E_ADMIN_CPF,
  E2E_ADMIN_NEW_PASSWORD,
  E2E_API_URL,
  getAdminAccessToken,
  getSaoPauloIsoDate,
  loginViaUi,
} from './helpers/api';

const VENDEDOR_EMAIL = 'vendedor.e2e@aepotenza.com.br';
const VENDEDOR_PASS = 'Potenza@Vend1';
const INSTALADOR_EMAIL = 'instalador.e2e@aepotenza.com.br';
const INSTALADOR_PASS = 'Potenza@Inst1';
const VEHICLE_TAG = 'Fiat Fastback E2E-S4';

test.describe('02 — Fluxo Ponta a Ponta: O.S. < 36h -> Aprovacao -> Kanban -> Dashboard & Comissoes', () => {
  test('executa ciclo completo da O.S. com validacao de sigilo, auditoria WCAG e fechamento Pix', async ({
    page,
    request,
  }) => {
    const adminToken = await getAdminAccessToken(request);
    const authHeaders = { Authorization: `Bearer ${adminToken}` };

    // 1. Descobrir loja FIAT NP via API
    const scopeRes = await request.get(`${E2E_API_URL}/stores`, { headers: authHeaders });
    expect(scopeRes.ok()).toBeTruthy();
    const scopeData = (await scopeRes.json()) as {
      stores: Array<{ id: string; code: string; name: string }>;
    };
    const fiatNp = scopeData.stores.find((s) => s.code === 'FIAT_NP') ?? scopeData.stores[0];
    expect(fiatNp).toBeDefined();

    // 2. Garantir usuarios VENDEDOR e INSTALADOR na FIAT NP (idempotente)
    const usersRes = await request.get(`${E2E_API_URL}/users?limit=100`, { headers: authHeaders });
    const usersList = ((await usersRes.json()) as { data: Array<{ email: string }> }).data;

    if (!usersList.some((u) => u.email === VENDEDOR_EMAIL)) {
      const createVendorUser = await request.post(`${E2E_API_URL}/users`, {
        headers: authHeaders,
        data: {
          fullName: 'Vendedor E2E Fiat NP',
          cpf: '11144477735',
          email: VENDEDOR_EMAIL,
          password: VENDEDOR_PASS,
          role: 'VENDEDOR',
          allStores: false,
          storeIds: [fiatNp!.id],
          mustChangePassword: false,
        },
      });
      expect(createVendorUser.status()).toBe(201);
    }

    if (!usersList.some((u) => u.email === INSTALADOR_EMAIL)) {
      const createInstallerUser = await request.post(`${E2E_API_URL}/users`, {
        headers: authHeaders,
        data: {
          fullName: 'Instalador E2E Fiat NP',
          cpf: '39053344705',
          email: INSTALADOR_EMAIL,
          password: INSTALADOR_PASS,
          role: 'INSTALADOR',
          allStores: false,
          storeIds: [fiatNp!.id],
          mustChangePassword: false,
        },
      });
      expect(createInstallerUser.status()).toBe(201);
    }

    // 3. Garantir vendedor AC com chave Pix na FIAT NP
    const vendorsRes = await request.get(`${E2E_API_URL}/vendors?limit=100`, {
      headers: authHeaders,
    });
    const existingVendors = (
      (await vendorsRes.json()) as { data: Array<{ id: string; name: string }> }
    ).data;
    if (!existingVendors.some((v) => v.name === 'Carlos E2E AC')) {
      const createCommercialVendor = await request.post(`${E2E_API_URL}/vendors`, {
        headers: authHeaders,
        data: {
          name: 'Carlos E2E AC',
          roleType: 'AC',
          pixKeyType: 'EMAIL',
          pixKey: 'carlos.e2e.pix@aepotenza.com.br',
          allStores: false,
          storeIds: [fiatNp!.id],
        },
      });
      expect(createCommercialVendor.status()).toBe(201);
    }

    // 4. VENDEDOR abre O.S. urgente (< 36h) pela interface web
    await loginViaUi(page, VENDEDOR_EMAIL, VENDEDOR_PASS);
    await page.waitForURL((url) => !url.pathname.includes('/login'), { timeout: 15_000 });
    await page.goto('/orders/new');

    const today = getSaoPauloIsoDate(0);
    const tomorrow = getSaoPauloIsoDate(1);
    await page.getByLabel(/Data do Serviço/i).fill(today);
    await page.getByLabel(/Data de Entrega/i).fill(tomorrow);
    await page.getByLabel(/Hora de Entrega/i).fill('09:00');

    // Alerta < 36h visivel e justificativa obrigatoria
    await expect(page.getByText(/Aguardando Aprovação/i)).toBeVisible();
    await page
      .getByLabel(/Justificativa de Urgência/i)
      .fill('Cliente retirara o veiculo amanha cedo conforme compromisso comercial');

    // Sigilo: VENDEDOR nunca pode ver bloco de Valor RC ou Margem Liquida
    await expect(page.getByText(/Valor RC/i)).toHaveCount(0);

    await page.getByLabel(/Modelo do Veículo/i).fill(VEHICLE_TAG);

    // Selecionar 1 servico GERAL
    const serviceInput = page.getByRole('combobox', { name: /Buscar serviço/i });
    await serviceInput.click();
    await serviceInput.fill('VITRIFICACAO + LAVAGEM GERAL');
    await page
      .locator('.v-overlay--active .v-list-item', { hasText: /VITRIFICACAO \+ LAVAGEM GERAL/i })
      .first()
      .click();
    await page.getByRole('button', { name: /^Adicionar$/i }).click();

    // Vincular Vendedor AC com Pix
    const vendorAcInput = page.getByRole('combobox', { name: /Vendedor AC/i });
    await vendorAcInput.click();
    await vendorAcInput.fill('Carlos E2E AC');
    await page
      .locator('.v-overlay--active .v-list-item', { hasText: /Carlos E2E AC/i })
      .first()
      .click();

    await page
      .getByRole('button', {
        name: /Salvar|Confirmar Agendamento|Registrar Agendamento|Criar O\.S\./i,
      })
      .click();
    await page.waitForURL('**/orders', { timeout: 15_000 });
    await expect(page.getByText(VEHICLE_TAG).first()).toBeVisible();

    // 5. GESTOR acessa Inbox de Aprovacoes (< 36h) e aprova a O.S.
    await page.context().clearCookies();
    await loginViaUi(page, E2E_ADMIN_CPF, E2E_ADMIN_NEW_PASSWORD);
    await page.waitForURL('**/dashboard', { timeout: 15_000 });

    await page.goto('/approvals');
    await expect(page.getByText(VEHICLE_TAG).first()).toBeVisible();
    await expectZeroSeriousA11yViolations(page, 'Inbox de Aprovacoes < 36h');

    const approvalCard = page.locator('article', { hasText: VEHICLE_TAG }).first();
    await approvalCard.getByRole('button', { name: /Aprovar Prazo/i }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /Confirmar|Aprovar/i })
      .click();
    await expect(page.getByText(/aprovada e enviada para a fila/i)).toBeVisible();

    // 6. INSTALADOR acessa Kanban Geral, verifica sigilo financeiro e conclui a O.S.
    await page.context().clearCookies();
    await loginViaUi(page, INSTALADOR_EMAIL, INSTALADOR_PASS);
    await page.waitForURL((url) => !url.pathname.includes('/login'), { timeout: 15_000 });
    await page.goto('/board/geral');

    await expect(page.getByText(VEHICLE_TAG).first()).toBeVisible();
    await expect(page.getByText(/Valor RC/i)).toHaveCount(0);
    await expectZeroSeriousA11yViolations(page, 'Patio Kanban (Instalador)');

    // AGENDADO -> EM_EXECUCAO
    const startBtn = page
      .locator('.v-card', { hasText: VEHICLE_TAG })
      .getByRole('button', { name: /Iniciar Aplicação/i })
      .first();
    await startBtn.click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /Confirmar|Iniciar/i })
      .click();

    // EM_EXECUCAO -> CONCLUIDO
    const finishBtn = page
      .locator('.v-card', { hasText: VEHICLE_TAG })
      .getByRole('button', { name: /Concluir Serviço/i })
      .first();
    await expect(finishBtn).toBeVisible();
    await finishBtn.click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /Confirmar|Concluir/i })
      .click();

    // 7. GESTOR visualiza Dashboard Executivo atualizado e fecha Comissoes & Pix
    await page.context().clearCookies();
    await loginViaUi(page, E2E_ADMIN_CPF, E2E_ADMIN_NEW_PASSWORD);
    await page.waitForURL('**/dashboard', { timeout: 15_000 });
    await expect(page.getByRole('heading', { name: /Dashboard Executivo/i })).toBeVisible();
    await expect(page.getByText(/Faturamento vs\. Lucro Líquido/i)).toBeVisible();

    await page.goto('/commissions');
    await expect(page.getByRole('heading', { name: /Central de Comissões/i })).toBeVisible();
    await expect(page.getByText('Carlos E2E AC').first()).toBeVisible();
    await expectZeroSeriousA11yViolations(page, 'Central de Comissoes & Pix');

    // Gerar fechamento de comissoes
    await page.getByRole('button', { name: /Gerar Fechamento/i }).click();
    await expect(page.getByText(/Exportar Planilha Pix/i)).toBeVisible();

    // Marcar repasse como PAGO
    const carlosRow = page.locator('tr', { hasText: 'Carlos E2E AC' }).first();
    await carlosRow.getByRole('button', { name: /Marcar como Pago/i }).click();
    await page.getByLabel(/Comprovante \/ Referência Pix/i).fill('PIX-E2E-FINAL-01');
    await page.getByRole('button', { name: /Confirmar Pagamento/i }).click();

    await expect(carlosRow.getByText(/^Pago$/i)).toBeVisible();
  });
});
