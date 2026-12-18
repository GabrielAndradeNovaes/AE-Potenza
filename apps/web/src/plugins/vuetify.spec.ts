import { describe, expect, it } from 'vitest';
import { potenzaDarkTheme, potenzaLightTheme, potenzaTvDarkTheme } from './theme';

describe('AE Potenza Design System tokens', () => {
  it('defines corporate slate-950 sidebar, slate-50 background and WCAG AA primary CTA in light theme', () => {
    expect(potenzaLightTheme.dark).toBe(false);
    expect(potenzaLightTheme.colors?.sidebar).toBe('#020617');
    expect(potenzaLightTheme.colors?.background).toBe('#F8FAFC');
    expect(potenzaLightTheme.colors?.primary).toBe('#C2410C');
    expect(potenzaLightTheme.colors?.['primary-accent']).toBe('#EA580C');
    expect(Number(potenzaLightTheme.variables?.['medium-emphasis-opacity'])).toBeGreaterThanOrEqual(
      0.75,
    );
  });

  it('defines corporate potenzaDark theme with deep slate surfaces and WCAG AA contrast tokens', () => {
    expect(potenzaDarkTheme.dark).toBe(true);
    expect(potenzaDarkTheme.colors?.background).toBe('#0B1120');
    expect(potenzaDarkTheme.colors?.surface).toBe('#111827');
    expect(potenzaDarkTheme.colors?.['surface-variant']).toBe('#1E293B');
    expect(potenzaDarkTheme.colors?.primary).toBe('#C2410C');
    expect(potenzaDarkTheme.colors?.['on-primary']).toBe('#FFFFFF');
    expect(potenzaDarkTheme.colors?.['primary-accent']).toBe('#FB923C');
    expect(potenzaDarkTheme.colors?.['on-surface']).toBe('#F1F5F9');
    expect(Number(potenzaDarkTheme.variables?.['medium-emphasis-opacity'])).toBeGreaterThanOrEqual(
      0.8,
    );
  });

  it('defines high-contrast dark theme for TV workshop mode', () => {
    expect(potenzaTvDarkTheme.dark).toBe(true);
    expect(potenzaTvDarkTheme.colors?.background).toBe('#020617');
  });
});
