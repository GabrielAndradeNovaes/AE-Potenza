import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

/**
 * Executa auditoria WCAG 2.1 AA via axe-core e falha o teste caso exista
 * qualquer violacao de impacto "critical" ou "serious".
 */
export async function expectZeroSeriousA11yViolations(
  page: Page,
  screenLabel: string,
): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();

  const blocking = results.violations.filter(
    (v) => v.impact === 'critical' || v.impact === 'serious',
  );

  expect(
    blocking,
    `Violacoes WCAG 2.1 AA (critical/serious) em "${screenLabel}":\n${JSON.stringify(
      blocking.map((v) => ({
        id: v.id,
        impact: v.impact,
        description: v.description,
        nodes: v.nodes.map((n) => n.target),
      })),
      null,
      2,
    )}`,
  ).toEqual([]);
}
