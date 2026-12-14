import 'vuetify/styles';
import { createVuetify } from 'vuetify';
import { aliases, mdi } from 'vuetify/iconsets/mdi-svg';
import { potenzaLightTheme, potenzaTvDarkTheme } from './theme';

export const vuetify = createVuetify({
  theme: {
    defaultTheme: 'potenzaLight',
    themes: {
      potenzaLight: potenzaLightTheme,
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
