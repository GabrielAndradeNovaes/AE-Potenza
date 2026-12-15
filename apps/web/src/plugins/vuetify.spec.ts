import { describe, expect, it } from 'vitest';
import { potenzaLightTheme, potenzaTvDarkTheme } from './theme';

describe('AE Potenza Design System tokens', () => {
  it('defines corporate slate-950 sidebar, slate-50 background and WCAG AA primary CTA', () => {
    expect(potenzaLightTheme.colors?.sidebar).toBe('#020617');
    expect(potenzaLightTheme.colors?.background).toBe('#F8FAFC');
    expect(potenzaLightTheme.colors?.primary).toBe('#C2410C');
    expect(potenzaLightTheme.colors?.['primary-accent']).toBe('#EA580C');
    expect(Number(potenzaLightTheme.variables?.['medium-emphasis-opacity'])).toBeGreaterThanOrEqual(
      0.75,
    );
  });

  it('defines high-contrast dark theme for TV workshop mode', () => {
    expect(potenzaTvDarkTheme.dark).toBe(true);
    expect(potenzaTvDarkTheme.colors?.background).toBe('#020617');
  });
});
