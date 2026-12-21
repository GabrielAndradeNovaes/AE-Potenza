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
    await expectZeroSeriousA11yViolations(page, 'Dashboard Executivo — Tema Escuro Desktop');

    // 4. Inbox de Aprovacoes no Escuro
    await page.goto('/approvals');
    await expect(page.getByRole('heading', { name: /Aprovacoes/i })).toBeVisible();
    await expectZeroSeriousA11yViolations(page, 'Inbox Aprovacoes — Tema Escuro Desktop');

    // 5. Ordens de Servico + Drawer de Detalhes no Escuro
    await page.goto('/orders');
    await expect(page.getByRole('heading', { name: /Ordens de Servico/i })).toBeVisible();
    await expectZeroSeriousA11yViolations(page, 'Ordens de Servico — Tema Escuro Desktop');

    const detailBtn = page.getByRole('button', { name: /Ver detalhes da O\.S\./i }).first();
    if ((await detailBtn.count()) > 0) {
      await detailBtn.click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await expectZeroSeriousA11yViolations(page, 'Drawer Detalhe O.S. — Tema Escuro Desktop');
      await page.keyboard.press('Escape');
    }

    // 6. Patio Kanban no Escuro (Desktop)
    await page.goto('/board/geral');
    await expect(page.getByRole('heading', { name: /Patio/i })).toBeVisible();
    await expect(page.locator('.v-btn--loading')).toHaveCount(0);
    await expectZeroSeriousA11yViolations(page, 'Patio Kanban — Tema Escuro Desktop');

    // 6b. Trilha de Auditoria Imutavel + Drawer de Inspecao no Escuro (Desktop)
    await page.goto('/audit');
    await expect(
      page.getByRole('heading', { name: /Trilha de Auditoria Imutavel/i }),
    ).toBeVisible();
    await expect(page.locator('.v-btn--loading')).toHaveCount(0);
    await expectZeroSeriousA11yViolations(page, 'Trilha de Auditoria — Tema Escuro Desktop');

    const inspectBtnDark = page.getByRole('button', { name: /Inspecionar evento/i }).first();
    await expect(inspectBtnDark).toBeVisible({ timeout: 10_000 });
    await inspectBtnDark.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(
      page.getByRole('heading', { name: /Inspecao de Evento de Auditoria/i }),
    ).toBeVisible();
    await expectZeroSeriousA11yViolations(page, 'Drawer Inspecao Auditoria — Tema Escuro Desktop');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();

    // 7. Mobile (390x844) no Escuro: Dashboard + Patio Kanban + zero overflow + WCAG AA
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/dashboard');
    await expectDarkModeActive(page);
    await expect(page.getByRole('heading', { name: /Dashboard Executivo/i })).toBeVisible();
    await expect(page.locator('.v-btn--loading')).toHaveCount(0);
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
      )
      .toBe(true);
    await expectZeroSeriousA11yViolations(page, 'Dashboard Mobile 390x844 — Tema Escuro');

    await page.goto('/board/geral');
    await expect(page.getByRole('heading', { name: /Patio/i })).toBeVisible();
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
      page.getByRole('heading', { name: /Trilha de Auditoria Imutavel/i }),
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
      page.getByRole('heading', { name: /Trilha de Auditoria Imutavel/i }),
    ).toBeVisible();
    await expectZeroSeriousA11yViolations(page, 'Trilha de Auditoria — Tema Claro Desktop');
    const inspectBtnLight = page.getByRole('button', { name: /Inspecionar evento/i }).first();
    await inspectBtnLight.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expectZeroSeriousA11yViolations(page, 'Drawer Inspecao Auditoria — Tema Claro Desktop');
    await page.keyboard.press('Escape');
  });
});
