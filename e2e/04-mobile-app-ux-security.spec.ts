import { expect, type Page, test } from '@playwright/test';
import { expectZeroSeriousA11yViolations } from './helpers/a11y';
import {
  E2E_ADMIN_CPF,
  E2E_ADMIN_NEW_PASSWORD,
  E2E_API_URL,
  getAdminAccessToken,
  loginViaUi,
} from './helpers/api';

const VENDEDOR_EMAIL = 'vendedor.e2e@aepotenza.com.br';
const VENDEDOR_PASS = 'Potenza@Vend1';
const INSTALADOR_EMAIL = 'instalador.e2e@aepotenza.com.br';
const INSTALADOR_PASS = 'Potenza@Inst1';

async function expectNoHorizontalOverflow(page: Page, screenLabel: string): Promise<void> {
  await expect
    .poll(
      () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
      { message: `Overflow horizontal detectado em "${screenLabel}"` },
    )
    .toBe(true);
}

async function expectZeroBrowserStorageTokens(page: Page): Promise<void> {
  const storageKeys = await page.evaluate(() => ({
    local: Object.keys(window.localStorage),
    session: Object.keys(window.sessionStorage),
  }));
  expect(storageKeys.local).toEqual([]);
  expect(storageKeys.session).toEqual([]);
}

test.describe('04 — Mobile App-like PWA UX, BottomNav RBAC, Seguranca e WCAG (iPhone 390x844 & Android 360x800)', () => {
  test('iPhone (390x844): valida autofill biometrico, anti-Open Redirect, BottomNav GESTOR, Scope Sheet, Kanban mobile, zero overflow e WCAG AA', async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await getAdminAccessToken(request);

    // 1. Login mobile com tentativa de Open Redirect (`//evil.com/phish`)
    await page.goto('/login?redirect=//evil.com/phish');
    await expectNoHorizontalOverflow(page, 'Login Mobile 390x844');
    await expectZeroSeriousA11yViolations(page, 'Login Mobile 390x844');

    const identifierInput = page.locator('#potenza-login-identifier');
    const passwordInput = page.locator('#potenza-login-password');
    await expect(identifierInput).toHaveAttribute('autocomplete', 'username');
    await expect(passwordInput).toHaveAttribute('autocomplete', 'current-password');

    await identifierInput.fill(E2E_ADMIN_CPF);
    await passwordInput.fill(E2E_ADMIN_NEW_PASSWORD);
    await page.getByRole('button', { name: /Entrar/i }).click();

    // Deve ignorar //evil.com e pousar em /dashboard
    await page.waitForURL('**/dashboard', { timeout: 15_000 });
    expect(page.url()).not.toContain('evil.com');
    await expectZeroBrowserStorageTokens(page);

    // 2. Validar Bottom Navigation exclusiva de GESTOR e alvos de toque >= 48px
    const bottomNav = page.locator('nav[aria-label="Navegação inferior mobile"]');
    await expect(bottomNav).toBeVisible();
    const gestorLabels = await bottomNav
      .locator('button .potenza-bottom-nav-label')
      .allTextContents();
    expect(gestorLabels.map((s) => s.trim())).toEqual([
      'Dashboard',
      'Aprovações',
      'Pátio',
      'Ordens',
      'Menu',
    ]);

    const minButtonHeight = await bottomNav
      .locator('button')
      .evaluateAll((buttons) =>
        Math.min(...buttons.map((btn) => btn.getBoundingClientRect().height)),
      );
    expect(minButtonHeight).toBeGreaterThanOrEqual(48);

    // 3. Dashboard Mobile: zero overflow + selo "Ao vivo" oculto quando conectado + WCAG AA
    await expect(page.getByTestId('mobile-connection-status')).toHaveCount(0);
    await expect(page.locator('header[role="banner"]').getByText(/Ao vivo/i)).toHaveCount(0);
    await expectNoHorizontalOverflow(page, 'Dashboard Mobile 390x844');
    await expectZeroSeriousA11yViolations(page, 'Dashboard Mobile 390x844');

    // 4. Bottom Sheet de Escopo de Loja na Topbar Mobile (com scroll lock)
    const scopeChipBtn = page.getByRole('button', { name: /Filtrar loja ativa/i });
    await expect(scopeChipBtn).toBeVisible();
    await scopeChipBtn.click();
    await expect(page.getByText(/Filtrar Bandeira & Loja/i)).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            document.body.classList.contains('potenza-scroll-locked') &&
            document.documentElement.classList.contains('potenza-scroll-locked'),
        ),
      )
      .toBe(true);
    await page.getByRole('button', { name: /Aplicar Filtro/i }).click();
    await expect
      .poll(() => page.evaluate(() => document.body.classList.contains('potenza-scroll-locked')))
      .toBe(false);

    // 5. Aprovacoes Mobile
    await bottomNav.getByRole('button', { name: /Aprovações/i }).click();
    await page.waitForURL('**/approvals', { timeout: 15_000 });
    await expectNoHorizontalOverflow(page, 'Aprovacoes Mobile 390x844');

    // 6. Patio Kanban Mobile: abas segmentadas (Aguardando / Em Aplicacao / Pronto) + WCAG AA
    await bottomNav.getByRole('button', { name: /^Pátio$/i }).click();
    await page.waitForURL('**/board/geral', { timeout: 15_000 });
    await expectNoHorizontalOverflow(page, 'Patio Kanban Mobile 390x844');
    const mobileTabs = page.getByRole('tablist', { name: /Filtrar fila do pátio por status/i });
    await expect(mobileTabs).toBeVisible();
    await mobileTabs.getByRole('tab', { name: /Em Aplicação/i }).click();
    await mobileTabs.getByRole('tab', { name: /Pronto/i }).click();
    await mobileTabs.getByRole('tab', { name: /Aguardando/i }).click();
    await expectZeroSeriousA11yViolations(page, 'Patio Kanban Mobile 390x844');

    // 7. Ordens de Servico Mobile + Novo Agendamento Mobile (inputmode + barra fixa)
    await bottomNav.getByRole('button', { name: /^Ordens$/i }).click();
    await page.waitForURL('**/orders', { timeout: 15_000 });
    await expectNoHorizontalOverflow(page, 'Ordens Mobile 390x844');

    await page.goto('/orders/new');
    await expectNoHorizontalOverflow(page, 'Novo Agendamento Mobile 390x844');
    await expect(page.getByRole('button', { name: /Registrar Agendamento/i })).toBeVisible();
    await expectZeroSeriousA11yViolations(page, 'Novo Agendamento Mobile 390x844');

    // 8. Comissoes Mobile via Menu Drawer
    await bottomNav.getByRole('button', { name: /^Menu$/i }).click();
    const drawer = page.locator('nav[aria-label="Navegação principal AE Potenza"]');
    await expect(drawer).toBeVisible();
    await drawer.getByText(/Comissões & Pix/i).click();
    await page.waitForURL('**/commissions', { timeout: 15_000 });
    await expectNoHorizontalOverflow(page, 'Comissoes Mobile 390x844');
    await expectZeroSeriousA11yViolations(page, 'Comissoes Mobile 390x844');

    // 9. Logout limpo pelo menu mobile (aparelho compartilhado)
    await bottomNav.getByRole('button', { name: /^Menu$/i }).click();
    await drawer.getByText(/Sair do sistema/i).click();
    await page.waitForURL('**/login', { timeout: 15_000 });
    await expectZeroBrowserStorageTokens(page);
  });

  test('Android (360x800): valida BottomNav RBAC de VENDEDOR e INSTALADOR com zero overflow e WCAG AA', async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });

    const adminToken = await getAdminAccessToken(request);
    const authHeaders = { Authorization: `Bearer ${adminToken}` };

    const scopeRes = await request.get(`${E2E_API_URL}/stores`, { headers: authHeaders });
    expect(scopeRes.ok()).toBeTruthy();
    const scopeData = (await scopeRes.json()) as {
      stores: Array<{ id: string; code: string }>;
    };
    const fiatNp = scopeData.stores.find((s) => s.code === 'FIAT_NP') ?? scopeData.stores[0];
    expect(fiatNp).toBeDefined();

    const usersRes = await request.get(`${E2E_API_URL}/users?limit=100`, { headers: authHeaders });
    const usersList = ((await usersRes.json()) as { data: Array<{ email: string }> }).data;

    if (!usersList.some((u) => u.email === VENDEDOR_EMAIL)) {
      const res = await request.post(`${E2E_API_URL}/users`, {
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
      expect(res.status()).toBe(201);
    }

    if (!usersList.some((u) => u.email === INSTALADOR_EMAIL)) {
      const res = await request.post(`${E2E_API_URL}/users`, {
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
      expect(res.status()).toBe(201);
    }

    // 1. VENDEDOR em Android 360x800
    await loginViaUi(page, VENDEDOR_EMAIL, VENDEDOR_PASS);
    await page.waitForURL((url) => !url.pathname.includes('/login'), { timeout: 15_000 });
    await expectNoHorizontalOverflow(page, 'Vendedor Home Android 360x800');

    const bottomNav = page.locator('nav[aria-label="Navegação inferior mobile"]');
    await expect(bottomNav).toBeVisible();
    const vendorLabels = await bottomNav
      .locator('button .potenza-bottom-nav-label')
      .allTextContents();
    expect(vendorLabels.map((s) => s.trim())).toEqual([
      'Agendar',
      'Ordens',
      'Pátio',
      'Insulfilm',
      'Menu',
    ]);

    await bottomNav.getByRole('button', { name: /^Agendar$/i }).click();
    await page.waitForURL('**/orders/new', { timeout: 15_000 });
    await expectNoHorizontalOverflow(page, 'Vendedor Agendar Android 360x800');

    // Clique na logo AE Potenza dentro do drawer mobile deve levar VENDEDOR para Home ('/', nunca /dashboard) e fechar o drawer
    await bottomNav.getByRole('button', { name: /^Menu$/i }).click();
    const vendorDrawer = page.locator('nav[aria-label="Navegação principal AE Potenza"]');
    await vendorDrawer.getByTestId('sidebar-brand-home-link').click();
    await page.waitForURL((url) => url.pathname === '/', { timeout: 15_000 });
    await expect
      .poll(() => page.evaluate(() => document.body.classList.contains('potenza-scroll-locked')))
      .toBe(false);

    await bottomNav.getByRole('button', { name: /^Menu$/i }).click();
    await vendorDrawer.getByText(/Sair do sistema/i).click();
    await page.waitForURL('**/login', { timeout: 15_000 });

    // 2. INSTALADOR em Android 360x800 (zero menus financeiros)
    await loginViaUi(page, INSTALADOR_EMAIL, INSTALADOR_PASS);
    await page.waitForURL((url) => !url.pathname.includes('/login'), { timeout: 15_000 });
    await expectNoHorizontalOverflow(page, 'Instalador Home Android 360x800');

    const installerLabels = await bottomNav
      .locator('button .potenza-bottom-nav-label')
      .allTextContents();
    expect(installerLabels.map((s) => s.trim())).toEqual(['Pátio Geral', 'Insulfilm', 'Conta']);

    await bottomNav.getByRole('button', { name: /^Pátio Geral$/i }).click();
    await page.waitForURL('**/board/geral', { timeout: 15_000 });
    await expectNoHorizontalOverflow(page, 'Instalador Patio Android 360x800');
    await expectZeroSeriousA11yViolations(page, 'Instalador Patio Android 360x800');
    await expectZeroBrowserStorageTokens(page);
  });
});
