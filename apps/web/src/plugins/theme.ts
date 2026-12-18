import type { ThemeDefinition } from 'vuetify';

export const potenzaLightTheme: ThemeDefinition = {
  dark: false,
  colors: {
    background: '#F8FAFC',
    surface: '#FFFFFF',
    'surface-variant': '#F1F5F9',
    'on-surface': '#0F172A',
    'on-background': '#0F172A',
    sidebar: '#020617',
    border: '#E2E8F0',
    primary: '#C2410C',
    'on-primary': '#FFFFFF',
    'primary-accent': '#EA580C',
    'on-primary-accent': '#FFFFFF',
    secondary: '#334155',
    'on-secondary': '#FFFFFF',
    success: '#047857',
    'on-success': '#FFFFFF',
    warning: '#92400E',
    'on-warning': '#FFFFFF',
    info: '#0369A1',
    'on-info': '#FFFFFF',
    error: '#B91C1C',
    'on-error': '#FFFFFF',
  },
  variables: {
    'high-emphasis-opacity': 0.94,
    'medium-emphasis-opacity': 0.78,
    'disabled-opacity': 0.45,
    'border-color': '#CBD5E1',
    'border-opacity': 0.85,
  },
};

/**
 * Tema Escuro Corporativo oficial da AE Potenza.
 * Base Slate profunda (#0B1120 / #111827 / #1E293B) sem preto chapado,
 * CTA primario solido #C2410C + #FFFFFF (5.18:1) e acentos/semantica claros (>= 5.4:1 WCAG AA).
 */
export const potenzaDarkTheme: ThemeDefinition = {
  dark: true,
  colors: {
    background: '#0B1120',
    surface: '#111827',
    'surface-variant': '#1E293B',
    'on-surface': '#F1F5F9',
    'on-background': '#F1F5F9',
    sidebar: '#020617',
    border: '#263348',
    primary: '#C2410C',
    'on-primary': '#FFFFFF',
    'primary-accent': '#FB923C',
    'on-primary-accent': '#0B1120',
    secondary: '#94A3B8',
    'on-secondary': '#0B1120',
    success: '#4ADE80',
    'on-success': '#052E16',
    warning: '#FBBF24',
    'on-warning': '#1C1003',
    info: '#60A5FA',
    'on-info': '#0B1120',
    error: '#F87171',
    'on-error': '#1F0404',
  },
  variables: {
    'high-emphasis-opacity': 0.96,
    'medium-emphasis-opacity': 0.84,
    'disabled-opacity': 0.48,
    'border-color': '#94A3B8',
    'border-opacity': 0.22,
  },
};

export const potenzaTvDarkTheme: ThemeDefinition = {
  dark: true,
  colors: {
    background: '#020617',
    surface: '#0F172A',
    'on-surface': '#F8FAFC',
    'on-background': '#F8FAFC',
    border: '#334155',
    primary: '#EA580C',
    success: '#10B981',
    warning: '#F59E0B',
    info: '#38BDF8',
    error: '#F87171',
  },
};
