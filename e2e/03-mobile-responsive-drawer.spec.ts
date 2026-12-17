import { expect, test } from '@playwright/test';
import { expectZeroSeriousA11yViolations } from './helpers/a11y';
import {
  E2E_ADMIN_CPF,
  E2E_ADMIN_NEW_PASSWORD,
  getAdminAccessToken,
  loginViaUi,
} from './helpers/api';

test.use({
  viewport: { width: 390, height: 844 },
});

test.describe('03 — Responsividade Mobile (390x844), Topbar sem Sobreposicao e Scroll Lock', () => {
  test('garante zero sobreposicao na Topbar, drawer com overscroll contain e scroll lock no mobile', async ({
    page,
    request,
  }) => {
    await getAdminAccessToken(request);
    await loginViaUi(page, E2E_ADMIN_CPF, E2E_ADMIN_NEW_PASSWORD);
    await page.waitForURL('**/dashboard', { timeout: 15_000 });

    // 1. Zero overflow horizontal no viewport 390x844
    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(hasHorizontalOverflow).toBe(false);

    // 2. Verificar que os elementos interativos na Topbar nao se sobrepoem
    const topbarOverlap = await page.evaluate(() => {
      const header = document.querySelector('header[role="banner"]');
      if (!header) return 'Header nao encontrado';
      const items = Array.from(header.querySelectorAll('button, a')).filter((el) => {
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      });
      for (let i = 0; i < items.length; i += 1) {
        const a = items[i]!.getBoundingClientRect();
        for (let j = i + 1; j < items.length; j += 1) {
          const b = items[j]!.getBoundingClientRect();
          const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (overlapX > 2 && overlapY > 2) {
            return `Sobreposicao detectada entre ${i} e ${j}`;
          }
        }
      }
      return null;
    });
    expect(topbarOverlap).toBeNull();

    // 3. Abrir menu lateral mobile e validar overscroll-behavior: contain + scroll lock
    await page.getByRole('button', { name: /Abrir menu de navegacao/i }).click();
    const drawer = page.locator('nav[aria-label="Navegacao principal AE Potenza"]');
    await expect(drawer).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            document.body.classList.contains('potenza-scroll-locked') &&
            document.documentElement.classList.contains('potenza-scroll-locked'),
        ),
      )
      .toBe(true);

    const overscroll = await drawer.evaluate((el) => getComputedStyle(el).overscrollBehaviorY);
    expect(['contain', 'none']).toContain(overscroll);

    // Fechar drawer clicando no link Ordens de Servico e confirmar liberacao do scroll lock
    await drawer.getByText(/Ordens de Servico/i).click();
    await page.waitForURL('**/orders', { timeout: 15_000 });
    await expect
      .poll(() => page.evaluate(() => document.body.classList.contains('potenza-scroll-locked')))
      .toBe(false);
    await expectZeroSeriousA11yViolations(page, 'Ordens de Servico (Mobile 390x844)');

    // 4. Se houver O.S. real listada (card mobile ou linha desktop), abrir Slide-Over Drawer e verificar trava de rolagem
    const firstOrderCard = page.locator('.mobile-order-card').first();
    const firstOrderRow = page
      .locator('tbody tr:not(.v-data-table-rows-no-data):not(.v-data-table-rows-loading)')
      .first();
    const firstOrderTarget = (await firstOrderCard.isVisible({ timeout: 5_000 }).catch(() => false))
      ? firstOrderCard
      : firstOrderRow;

    if (await firstOrderTarget.isVisible({ timeout: 3_000 }).catch(() => false)) {
      await firstOrderTarget.click();
      await expect
        .poll(() =>
          page.evaluate(
            () =>
              document.body.classList.contains('potenza-scroll-locked') &&
              document.documentElement.classList.contains('potenza-scroll-locked'),
          ),
        )
        .toBe(true);

      await page.getByRole('button', { name: /Fechar painel de detalhes/i }).click();
      await expect
        .poll(() => page.evaluate(() => document.body.classList.contains('potenza-scroll-locked')))
        .toBe(false);
    }
  });
});
