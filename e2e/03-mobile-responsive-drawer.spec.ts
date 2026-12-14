import { expect, test } from '@playwright/test';
import { expectZeroSeriousA11yViolations } from './helpers/a11y';
import { E2E_ADMIN_CPF, E2E_ADMIN_NEW_PASSWORD, loginViaUi } from './helpers/api';

test.use({
  viewport: { width: 390, height: 844 },
});

test.describe('03 — Responsividade Mobile (390x844), Topbar sem Sobreposicao e Scroll Lock', () => {
  test('garante zero sobreposicao na Topbar, drawer com overscroll contain e scroll lock no mobile', async ({
    page,
  }) => {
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

    // 3. Abrir menu lateral mobile e validar overscroll-behavior: contain
    await page.getByRole('button', { name: /Abrir menu de navegacao/i }).click();
    const drawer = page.locator('nav[aria-label="Navegacao principal AE Potenza"]');
    await expect(drawer).toBeVisible();
    const overscroll = await drawer.evaluate((el) => getComputedStyle(el).overscrollBehaviorY);
    expect(['contain', 'none']).toContain(overscroll);

    // Fechar drawer clicando no link Ordens de Servico
    await drawer.getByText(/Ordens de Servico/i).click();
    await page.waitForURL('**/orders', { timeout: 15_000 });
    await expectZeroSeriousA11yViolations(page, 'Ordens de Servico (Mobile 390x844)');

    // 4. Se houver O.S. listada, abrir Slide-Over Drawer e verificar trava de rolagem do body
    const firstRow = page.locator('tbody tr').first();
    if (await firstRow.isVisible().catch(() => false)) {
      await firstRow.click();
      await page.waitForTimeout(300);
      const locked = await page.evaluate(() =>
        document.body.classList.contains('potenza-scroll-locked'),
      );
      expect(locked).toBe(true);
    }
  });
});
