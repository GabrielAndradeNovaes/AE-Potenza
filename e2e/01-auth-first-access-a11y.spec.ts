import { expect, test } from '@playwright/test';
import { expectZeroSeriousA11yViolations } from './helpers/a11y';
import {
  E2E_ADMIN_CPF,
  E2E_ADMIN_INITIAL_PASSWORD,
  E2E_ADMIN_NEW_PASSWORD,
  loginViaUi,
} from './helpers/api';

test.describe('01 — Login Corporativo, Primeiro Acesso e Auditoria WCAG 2.1 AA', () => {
  test('valida login, troca obrigatoria de senha no 1o acesso e zero violacoes criticas/serias no axe-core', async ({
    page,
  }) => {
    await page.goto('/login');
    await expect(page.getByRole('button', { name: /Entrar na Plataforma/i })).toBeVisible();
    await expectZeroSeriousA11yViolations(page, 'Login Corporativo');

    // Tenta entrar com a senha inicial do bootstrap; se o ambiente ja trocou antes, usa a definitiva
    await loginViaUi(page, E2E_ADMIN_CPF, E2E_ADMIN_INITIAL_PASSWORD);

    const landedFirstAccess = await page
      .waitForURL('**/first-access', { timeout: 6_000 })
      .then(() => true)
      .catch(() => false);

    if (landedFirstAccess) {
      await expect(page.getByText(/Primeiro Acesso/i)).toBeVisible();
      await expectZeroSeriousA11yViolations(page, 'Primeiro Acesso (Troca Obrigatoria)');

      await page.getByLabel(/Senha temporária atual/i).fill(E2E_ADMIN_INITIAL_PASSWORD);
      await page.getByLabel(/Nova senha definitiva/i).fill(E2E_ADMIN_NEW_PASSWORD);
      await page.getByLabel(/Confirmar nova senha/i).fill(E2E_ADMIN_NEW_PASSWORD);
      await page.getByRole('button', { name: /Atualizar Senha|Salvar|Definir|Continuar/i }).click();

      await page.waitForURL('**/dashboard', { timeout: 15_000 });
    } else {
      await loginViaUi(page, E2E_ADMIN_CPF, E2E_ADMIN_NEW_PASSWORD);
      await page.waitForURL('**/dashboard', { timeout: 15_000 });
    }

    await expect(page.getByRole('heading', { name: /Dashboard Executivo/i })).toBeVisible();
    await expectZeroSeriousA11yViolations(page, 'Dashboard Executivo (Desktop)');
  });
});
