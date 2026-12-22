import { expect, type Locator, test } from '@playwright/test';
import { expectZeroSeriousA11yViolations } from './helpers/a11y';
import {
  E2E_ADMIN_EMAIL,
  E2E_ADMIN_NEW_PASSWORD,
  getAdminAccessToken,
  loginViaUi,
} from './helpers/api';

async function simulatePaste(locator: Locator, text: string): Promise<void> {
  await locator.click();
  await locator.fill('');
  await locator.evaluate((el, pasted) => {
    const dt = new DataTransfer();
    dt.setData('text/plain', pasted);
    const event = new ClipboardEvent('paste', {
      clipboardData: dt,
      bubbles: true,
      cancelable: true,
    });
    el.dispatchEvent(event);
  }, text);
}

test.describe('06 — Endurecimento de Formularios, Mascaras e Login por E-mail', () => {
  test('permite login por e-mail corporativo e bloqueia letras em digitacao e colagem de CPF, Preco-Base, CNPJ e Telefone sem bloquear Chave Pix', async ({
    page,
    request,
  }) => {
    // Garante senha definitiva ja configurada (caso rode isolado)
    await getAdminAccessToken(request);

    // 1. Login por E-mail corporativo (campo "CPF ou E-mail" NAO pode bloquear letras)
    await loginViaUi(page, E2E_ADMIN_EMAIL, E2E_ADMIN_NEW_PASSWORD);
    await page.waitForURL('**/dashboard', { timeout: 15_000 });

    // 2. Usuarios -> Novo Colaborador: CPF bloqueia letras em digitacao e colagem suja (> maxlength)
    await page.goto('/users');
    await page.getByRole('button', { name: /Novo Colaborador/i }).click();
    const cpfInput = page.getByRole('dialog').getByLabel(/^CPF/i);
    await expect(cpfInput).toBeVisible();
    await cpfInput.click();
    await cpfInput.pressSequentially('abc529.xyz982-247!!25999');
    await expect(cpfInput).toHaveValue('529.982.247-25');

    // Colagem suja com prefixo "CPF: " acima de 14 caracteres nao trunca digitos finais
    await simulatePaste(cpfInput, 'CPF: 529.982.247-25 (copia)');
    await expect(cpfInput).toHaveValue('529.982.247-25');
    await expectZeroSeriousA11yViolations(page, 'Dialog Novo Colaborador (Mascaras CPF)');
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /Cancelar/i })
      .click();

    // 3. Catalogo -> Novo Servico: Preco-Base e Minutos bloqueiam letras, negativos e notacao cientifica
    await page.goto('/catalog');
    await page.getByRole('button', { name: /Novo Serviço/i }).click();
    const dialog = page.getByRole('dialog');
    const priceInput = dialog.getByLabel(/Preço-Base/i);
    await expect(priceInput).toBeVisible();
    await priceInput.fill('');
    await priceInput.pressSequentially('abc-12e5,999');
    await expect(priceInput).toHaveValue('125,99');
    await priceInput.blur();
    await expect(priceInput).toHaveValue('125.99');

    // Colagem com prefixo BRL "R$ 1.250,50"
    await simulatePaste(priceInput, 'R$ 1.250,50');
    await expect(priceInput).toHaveValue('1250,50');
    await priceInput.blur();
    await expect(priceInput).toHaveValue('1250.50');

    const minutesInput = dialog.getByLabel(/Minutos/i);
    await minutesInput.fill('');
    await minutesInput.pressSequentially('abc90min');
    await expect(minutesInput).toHaveValue('90');
    await dialog.getByRole('button', { name: /Cancelar/i }).click();

    // 4. Empresas -> Nova Empresa / Loja: CNPJ e Telefone bloqueiam letras em digitacao e colagem, sem jargao "Modulo 11"
    await page.goto('/stores');
    await page.getByRole('button', { name: /Nova Empresa/i }).click();
    const storeDialog = page.getByRole('dialog');
    await expect(storeDialog.getByText(/m[oó]dulo\s*11/i)).toHaveCount(0);
    const cnpjInput = storeDialog.getByLabel(/^CNPJ/i);
    await expect(cnpjInput).toBeVisible();
    await cnpjInput.click();
    await cnpjInput.pressSequentially('xx06.990.590/0001-23zz');
    await expect(cnpjInput).toHaveValue('06.990.590/0001-23');

    await simulatePaste(cnpjInput, 'CNPJ: 06.990.590/0001-23');
    await expect(cnpjInput).toHaveValue('06.990.590/0001-23');

    const phoneInput = storeDialog.getByLabel(/Telefone/i);
    await phoneInput.click();
    await phoneInput.pressSequentially('tel 21988887777abc');
    await expect(phoneInput).toHaveValue('(21) 98888-7777');

    await simulatePaste(phoneInput, '+55 (21) 98888-7777');
    await expect(phoneInput).toHaveValue('(21) 98888-7777');
    await storeDialog.getByRole('button', { name: /Cancelar/i }).click();

    // 5. Vendedores -> Novo Vendedor: Chave Pix preserva e-mail/letras integralmente
    await page.goto('/vendors');
    await page.getByRole('button', { name: /Novo Vendedor/i }).click();
    const vendorDialog = page.getByRole('dialog');
    const pixInput = vendorDialog.getByRole('textbox', { name: 'Chave Pix', exact: true });
    await expect(pixInput).toBeVisible();
    await pixInput.fill('vendedor.pix@aepotenza.com.br');
    await expect(pixInput).toHaveValue('vendedor.pix@aepotenza.com.br');
    await vendorDialog.getByRole('button', { name: /Cancelar/i }).click();
  });
});
