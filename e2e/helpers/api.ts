import type { APIRequestContext, Page } from '@playwright/test';

export const E2E_API_URL = process.env.E2E_API_URL ?? 'http://127.0.0.1:3000/api/v1';

export const E2E_ADMIN_CPF = process.env.BOOTSTRAP_ADMIN_CPF ?? '52998224725';
export const E2E_ADMIN_EMAIL = process.env.BOOTSTRAP_ADMIN_EMAIL ?? 'gestor.e2e@aepotenza.com.br';
export const E2E_ADMIN_INITIAL_PASSWORD = process.env.BOOTSTRAP_ADMIN_PASSWORD ?? 'Potenza@E2E1';
export const E2E_ADMIN_NEW_PASSWORD = process.env.E2E_ADMIN_NEW_PASSWORD ?? 'Potenza@2026!';

export async function loginViaUi(page: Page, identifier: string, password: string): Promise<void> {
  await page.goto('/login');
  await page.getByLabel(/CPF ou E-mail/i).fill(identifier);
  await page.getByLabel(/^Senha$/i).fill(password);
  await page.getByRole('button', { name: /Entrar/i }).click();
}

export async function apiLogin(
  request: APIRequestContext,
  identifier: string,
  password: string,
): Promise<{ accessToken: string; user: { id: string; mustChangePassword: boolean } }> {
  const res = await request.post(`${E2E_API_URL}/auth/login`, {
    data: { identifier, password },
  });
  if (!res.ok()) {
    throw new Error(`API login failed (${res.status()}): ${await res.text()}`);
  }
  return (await res.json()) as {
    accessToken: string;
    user: { id: string; mustChangePassword: boolean };
  };
}

export async function getAdminAccessToken(request: APIRequestContext): Promise<string> {
  try {
    const login = await apiLogin(request, E2E_ADMIN_CPF, E2E_ADMIN_NEW_PASSWORD);
    return login.accessToken;
  } catch {
    const initial = await apiLogin(request, E2E_ADMIN_CPF, E2E_ADMIN_INITIAL_PASSWORD);
    if (initial.user.mustChangePassword) {
      await request.post(`${E2E_API_URL}/auth/change-password`, {
        headers: { Authorization: `Bearer ${initial.accessToken}` },
        data: {
          currentPassword: E2E_ADMIN_INITIAL_PASSWORD,
          newPassword: E2E_ADMIN_NEW_PASSWORD,
        },
      });
      const updated = await apiLogin(request, E2E_ADMIN_CPF, E2E_ADMIN_NEW_PASSWORD);
      return updated.accessToken;
    }
    return initial.accessToken;
  }
}

export function getSaoPauloIsoDate(offsetDays = 0): string {
  const target = new Date(Date.now() + offsetDays * 24 * 60 * 60 * 1000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(target);
}
