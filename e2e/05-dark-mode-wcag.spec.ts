import { expect, type Page, test } from '@playwright/test';
import { expectZeroSeriousA11yViolations } from './helpers/a11y';
import {
  E2E_ADMIN_CPF,
  E2E_ADMIN_NEW_PASSWORD,
  getAdminAccessToken,
  loginViaUi,
} from './helpers/api';

async function expectZeroBrowserStorage(page: Page): Promise<void> {
  const storage = await page.evaluate(() => ({
    local: Object.keys(window.localStorage),
    session: Object.keys(window.sessionStorage),
  }));
  expect(storage.local).toEqual([]);
  expect(storage.session).toEqual([]);
}

async function expectDarkModeActive(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(() => ({
        theme: document.documentElement.dataset.theme,
        themeColor: document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.content,
        hasVuetifyDark: document.querySelector('.v-theme--potenzaDark') !== null,
      })),
    )
    .toEqual({
      theme: 'dark',
      themeColor: '#0B1120',
      hasVuetifyDark: true,
    });
}

test.describe('05 — Tema Escuro Corporativo (potenzaDark), Persistencia via Cookie e WCAG 2.1 AA', () => {
  test('alterna para tema escuro, persiste apos reload sem localStorage e passa axe-core WCAG AA em Desktop e Mobile', async ({
    page,
    request,
  }) => {
    await getAdminAccessToken(request);

    // 1. Login: alterna para Tema Escuro na tela de entrada e valida WCAG AA
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/login');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    await page.getByTestId('auth-theme-toggle-btn').click();
    await expectDarkModeActive(page);
    await expectZeroBrowserStorage(page);

    const cookies = await page.context().cookies();
    expect(cookies.some((c) => c.name === 'potenza_theme' && c.value === 'dark')).toBe(true);
    await expectZeroSeriousA11yViolations(page, 'Login — Tema Escuro Desktop');

    // 2. Reload deve preservar Tema Escuro sem flash e sem localStorage
    await page.reload();
    await expectDarkModeActive(page);
    await expectZeroBrowserStorage(page);

    // 3. Autentica como GESTOR e audita Dashboard Executivo (com graficos Chart.js) no Escuro
    await loginViaUi(page, E2E_ADMIN_CPF, E2E_ADMIN_NEW_PASSWORD);
    await page.waitForURL('**/dashboard', { timeout: 15_000 });
    await expectDarkModeActive(page);
    await expectZeroBrowserStorage(page);
    await expect(page.getByRole('heading', { name: /Dashboard Executivo/i })).toBeVisible();
    // Quando conectado, o selo "Ao vivo" fica oculto na Topbar para reduzir ruido visual
    await expect(page.getByTestId('topbar-connection-status')).toHaveCount(0);
    await expect(page.locator('header[role="banner"]').getByText(/Ao vivo/i)).toHaveCount(0);
    await expectZeroSeriousA11yViolations(page, 'Dashboard Executivo — Tema Escuro Desktop');

    // 3b. Valida filtro Personalizado no Dashboard: mantem ativo, bloqueia data invertida sem chamar API, aplica periodo customizado valido
    const invalidDashboardRequests: string[] = [];
    const dashboardReqListener = (req: { url(): string }) => {
      if (!req.url().includes('/reports/dashboard')) return;
      const parsed = new URL(req.url());
      const reqStart = parsed.searchParams.get('startDate') ?? '';
      const reqEnd = parsed.searchParams.get('endDate') ?? '';
      if (!reqStart || !reqEnd || reqStart > reqEnd) {
        invalidDashboardRequests.push(req.url());
      }
    };
    page.on('request', dashboardReqListener);

    const customPresetBtn = page.getByTestId('dashboard-preset-custom');
    await customPresetBtn.click();
    await expect(customPresetBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('dashboard-custom-range-panel')).toBeVisible();

    const startInput = page.getByTestId('dashboard-start-date').locator('input');
    const endInput = page.getByTestId('dashboard-end-date').locator('input');

    // Intervalo invertido -> exibe alerta inline WCAG AA e NAO dispara requisicao invalida
    await startInput.fill('2026-12-25');
    await endInput.fill('2026-12-10');
    await expect(page.getByTestId('dashboard-date-error')).toBeVisible();
    await expect(page.getByTestId('dashboard-custom-apply-btn')).toBeDisabled();
    expect(invalidDashboardRequests).toEqual([]);
    await expectZeroSeriousA11yViolations(
      page,
      'Dashboard Filtro Personalizado Erro — Tema Escuro',
    );

    // Intervalo customizado valido de 1 dia (startDate === endDate) -> dispara GET /reports/dashboard?startDate=2026-12-15&endDate=2026-12-15
    const customResponsePromise = page.waitForResponse(
      (res) =>
        res.url().includes('/reports/dashboard') &&
        res.url().includes('startDate=2026-12-15') &&
        res.url().includes('endDate=2026-12-15') &&
        res.status() === 200,
    );
    await startInput.fill('2026-12-15');
    await endInput.fill('2026-12-15');
    await customResponsePromise;
    await expect(customPresetBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('dashboard-date-error')).toBeHidden();
    await expect(page.getByTestId('dashboard-active-period-label')).toContainText(
      '15/12/2026 a 15/12/2026',
    );
    page.off('request', dashboardReqListener);

    // 4. Inbox de Aprovacoes no Escuro
    await page.goto('/approvals');
    await expect(page.getByRole('heading', { name: /Aprovações/i })).toBeVisible();
    await expectZeroSeriousA11yViolations(page, 'Inbox Aprovacoes — Tema Escuro Desktop');

    // 5. Ordens de Servico + Drawer de Detalhes no Escuro
    await page.goto('/orders');
    await expect(page.getByRole('heading', { name: /Ordens de Serviço/i })).toBeVisible();
    await expectZeroSeriousA11yViolations(page, 'Ordens de Servico — Tema Escuro Desktop');

    const detailBtn = page.getByRole('button', { name: /Ver detalhes da O\.S\./i }).first();
    if ((await detailBtn.count()) > 0) {
      await detailBtn.click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await expectZeroSeriousA11yViolations(page, 'Drawer Detalhe O.S. — Tema Escuro Desktop');
      await page.keyboard.press('Escape');
    }

    // 6. Patio Kanban no Escuro (Desktop): selo oculto no modo normal, visivel exclusivamente no Modo TV Oficina
    await page.goto('/board/geral');
    await expect(page.getByRole('heading', { name: /Pátio/i })).toBeVisible();
    await expect(page.locator('.v-btn--loading')).toHaveCount(0);
    await expect(page.getByTestId('board-connection-status')).toHaveCount(0);
    await expect(page.getByTestId('topbar-connection-status')).toHaveCount(0);
    await expectZeroSeriousA11yViolations(page, 'Patio Kanban — Tema Escuro Desktop');

    // Modo TV Oficina: mantem o selo "Ao vivo" visivel e acessivel
    await page.getByRole('button', { name: /Modo TV Oficina/i }).click();
    const tvStatusChip = page.getByTestId('tv-connection-status');
    await expect(tvStatusChip).toBeVisible();
    await expect(tvStatusChip).toContainText(/Ao vivo/i);
    await expectZeroSeriousA11yViolations(page, 'Modo TV Oficina — Tema Escuro Desktop');
    await page.getByRole('button', { name: /Sair do Modo TV/i }).click();
    await expect(page.getByTestId('tv-connection-status')).toHaveCount(0);

    // 6b. Trilha de Auditoria Imutavel + Drawer de Inspecao no Escuro (Desktop)
    await page.goto('/audit');
    await expect(
      page.getByRole('heading', { name: /Trilha de Auditoria Imutável/i }),
    ).toBeVisible();
    await expect(page.locator('.v-btn--loading')).toHaveCount(0);
    await expectZeroSeriousA11yViolations(page, 'Trilha de Auditoria — Tema Escuro Desktop');

    const inspectBtnDark = page.getByRole('button', { name: /Inspecionar evento/i }).first();
    await expect(inspectBtnDark).toBeVisible({ timeout: 10_000 });
    await inspectBtnDark.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(
      page.getByRole('heading', { name: /Inspeção de Evento de Auditoria/i }),
    ).toBeVisible();
    await expectZeroSeriousA11yViolations(page, 'Drawer Inspecao Auditoria — Tema Escuro Desktop');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();

    // 7. Mobile (390x844) no Escuro: Dashboard (com Personalizado aberto) + Patio Kanban + zero overflow + WCAG AA
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/dashboard');
    await expectDarkModeActive(page);
    await expect(page.getByRole('heading', { name: /Dashboard Executivo/i })).toBeVisible();
    await page.getByTestId('dashboard-preset-custom').click();
    await expect(page.getByTestId('dashboard-custom-range-panel')).toBeVisible();
    await expect(page.locator('.v-btn--loading')).toHaveCount(0);
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
      )
      .toBe(true);
    await expectZeroSeriousA11yViolations(page, 'Dashboard Mobile 390x844 — Tema Escuro');

    await page.goto('/board/geral');
    await expect(page.getByRole('heading', { name: /Pátio/i })).toBeVisible();
    await expect(page.locator('.v-btn--loading')).toHaveCount(0);
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
      )
      .toBe(true);
    await expectZeroSeriousA11yViolations(page, 'Patio Kanban Mobile 390x844 — Tema Escuro');

    // 7b. Trilha de Auditoria Mobile (390x844) no Escuro: cards + zero overflow + WCAG AA
    await page.goto('/audit');
    await expect(
      page.getByRole('heading', { name: /Trilha de Auditoria Imutável/i }),
    ).toBeVisible();
    await expect(page.locator('.v-btn--loading')).toHaveCount(0);
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
      )
      .toBe(true);
    await expectZeroSeriousA11yViolations(page, 'Trilha de Auditoria Mobile 390x844 — Tema Escuro');

    // 8. Alterna de volta para Tema Claro pela Topbar e confirma cookie/meta atualizados + WCAG AA na Auditoria em Tema Claro
    await page.getByTestId('theme-toggle-btn').click();
    await expect
      .poll(() =>
        page.evaluate(() => ({
          theme: document.documentElement.dataset.theme,
          themeColor: document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.content,
          hasVuetifyLight: document.querySelector('.v-theme--potenzaLight') !== null,
        })),
      )
      .toEqual({
        theme: 'light',
        themeColor: '#0F172A',
        hasVuetifyLight: true,
      });
    await expectZeroBrowserStorage(page);
    await expectZeroSeriousA11yViolations(page, 'Trilha de Auditoria Mobile 390x844 — Tema Claro');

    // Desktop Tema Claro na Trilha de Auditoria + Drawer de Inspecao
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(
      page.getByRole('heading', { name: /Trilha de Auditoria Imutável/i }),
    ).toBeVisible();
    await expectZeroSeriousA11yViolations(page, 'Trilha de Auditoria — Tema Claro Desktop');
    const inspectBtnLight = page.getByRole('button', { name: /Inspecionar evento/i }).first();
    await inspectBtnLight.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expectZeroSeriousA11yViolations(page, 'Drawer Inspecao Auditoria — Tema Claro Desktop');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();

    // 9. Clique na logo/nome AE Potenza (Sidebar Desktop e Topbar) retorna para a Home do GESTOR (/dashboard)
    await page.getByTestId('sidebar-brand-home-link').click();
    await page.waitForURL('**/dashboard', { timeout: 15_000 });
    await expect(page.getByRole('heading', { name: /Dashboard Executivo/i })).toBeVisible();

    await page.goto('/audit');
    await page.getByTestId('topbar-brand-home-link').click();
    await page.waitForURL('**/dashboard', { timeout: 15_000 });
  });
});
