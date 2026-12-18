import 'vuetify/styles';
import { createVuetify } from 'vuetify';
import { aliases, mdi } from 'vuetify/iconsets/mdi-svg';
import { potenzaDarkTheme, potenzaLightTheme, potenzaTvDarkTheme } from './theme';

export type PotenzaVuetifyThemeName = 'potenzaLight' | 'potenzaDark';

export function resolveInitialVuetifyTheme(): PotenzaVuetifyThemeName {
  if (typeof document !== 'undefined') {
    const attr = document.documentElement.dataset.theme;
    if (attr === 'dark') return 'potenzaDark';
    if (attr === 'light') return 'potenzaLight';
  }
  return 'potenzaLight';
}

export const vuetify = createVuetify({
  theme: {
    defaultTheme: resolveInitialVuetifyTheme(),
    themes: {
      potenzaLight: potenzaLightTheme,
      potenzaDark: potenzaDarkTheme,
      potenzaTvDark: potenzaTvDarkTheme,
    },
  },
  icons: {
    defaultSet: 'mdi',
    aliases,
    sets: { mdi },
  },
  defaults: {
    VCard: {
      elevation: 0,
      border: true,
      rounded: 'lg',
    },
    VBtn: {
      elevation: 0,
      rounded: 'md',
    },
    VTextField: {
      variant: 'outlined',
      density: 'comfortable',
      color: 'primary',
    },
    VSelect: {
      variant: 'outlined',
      density: 'comfortable',
      color: 'primary',
    },
  },
});
