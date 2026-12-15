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
    'primary-accent': '#EA580C',
    secondary: '#334155',
    success: '#047857',
    warning: '#92400E',
    info: '#0369A1',
    error: '#B91C1C',
  },
  variables: {
    'high-emphasis-opacity': 0.94,
    'medium-emphasis-opacity': 0.78,
    'disabled-opacity': 0.45,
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
