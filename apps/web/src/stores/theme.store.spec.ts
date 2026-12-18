import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockVuetifyThemeName } = vi.hoisted(() => ({
  mockVuetifyThemeName: { value: 'potenzaLight' as 'potenzaLight' | 'potenzaDark' },
}));

vi.mock('@/plugins/vuetify', () => ({
  vuetify: {
    theme: {
      global: {
        name: mockVuetifyThemeName,
      },
    },
  },
}));

import {
  THEME_COLOR_DARK,
  THEME_COLOR_LIGHT,
  THEME_COOKIE_NAME,
  readThemeCookie,
  useThemeStore,
} from './theme.store';

describe('theme.store — alternancia Claro/Escuro/Sistema, cookie seguro e zero localStorage', () => {
  let cookieJar = '';
  let dataset: Record<string, string> = {};
  let colorSchemeMeta = { content: 'light dark' };
  let themeColorMeta = { content: THEME_COLOR_LIGHT };
  let mediaMatches = false;
  let mediaChangeListeners: Array<(ev: MediaQueryListEvent) => void> = [];
  let localStorageSetSpy: ReturnType<typeof vi.fn>;
  let sessionStorageSetSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    setActivePinia(createPinia());
    mockVuetifyThemeName.value = 'potenzaLight';
    cookieJar = '';
    dataset = {};
    colorSchemeMeta = { content: 'light dark' };
    themeColorMeta = { content: THEME_COLOR_LIGHT };
    mediaMatches = false;
    mediaChangeListeners = [];
    localStorageSetSpy = vi.fn();
    sessionStorageSetSpy = vi.fn();

    const docMock = {
      get cookie() {
        return cookieJar;
      },
      set cookie(value: string) {
        cookieJar = value;
      },
      documentElement: {
        dataset,
      },
      querySelector: (selector: string) => {
        if (selector === 'meta[name="color-scheme"]') return colorSchemeMeta;
        if (selector === 'meta[name="theme-color"]') return themeColorMeta;
        return null;
      },
    };

    const winMock = {
      location: { protocol: 'https:' },
      localStorage: {
        length: 0,
        setItem: localStorageSetSpy,
      },
      sessionStorage: {
        length: 0,
        setItem: sessionStorageSetSpy,
      },
      matchMedia: vi.fn().mockImplementation(() => ({
        get matches() {
          return mediaMatches;
        },
        addEventListener: (_event: string, listener: (ev: MediaQueryListEvent) => void) => {
          mediaChangeListeners.push(listener);
        },
        removeEventListener: (_event: string, listener: (ev: MediaQueryListEvent) => void) => {
          mediaChangeListeners = mediaChangeListeners.filter((l) => l !== listener);
        },
      })),
    };

    vi.stubGlobal('document', docMock);
    vi.stubGlobal('window', winMock);
  });

  afterEach(() => {
    useThemeStore().dispose();
    vi.unstubAllGlobals();
  });

  it('inicia no tema claro por padrao, alterna para escuro e persiste apenas em cookie (zero localStorage)', () => {
    const store = useThemeStore();
    store.init();

    expect(store.preference).toBe('light');
    expect(store.resolvedTheme).toBe('light');
    expect(store.isDark).toBe(false);
    expect(mockVuetifyThemeName.value).toBe('potenzaLight');
    expect(dataset.theme).toBe('light');
    expect(themeColorMeta.content).toBe(THEME_COLOR_LIGHT);
    expect(colorSchemeMeta.content).toBe('light');

    store.toggleQuick();

    expect(store.preference).toBe('dark');
    expect(store.resolvedTheme).toBe('dark');
    expect(store.isDark).toBe(true);
    expect(mockVuetifyThemeName.value).toBe('potenzaDark');
    expect(dataset.theme).toBe('dark');
    expect(themeColorMeta.content).toBe(THEME_COLOR_DARK);
    expect(colorSchemeMeta.content).toBe('dark');
    expect(cookieJar).toContain(`${THEME_COOKIE_NAME}=dark`);
    expect(cookieJar).toContain('SameSite=Lax');
    expect(cookieJar).toContain('Secure');

    // Garantia estrita de seguranca mobile: nunca grava em localStorage ou sessionStorage
    expect(localStorageSetSpy).not.toHaveBeenCalled();
    expect(sessionStorageSetSpy).not.toHaveBeenCalled();
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);

    // Leitura do cookie persiste preferencia apos recarregamento
    expect(readThemeCookie(cookieJar)).toBe('dark');
  });

  it('reage ao modo sistema e atualiza dinamicamente quando o SO muda de claro para escuro', () => {
    mediaMatches = false;
    const store = useThemeStore();
    store.init();

    store.setPreference('system');
    expect(store.resolvedTheme).toBe('light');
    expect(mockVuetifyThemeName.value).toBe('potenzaLight');
    expect(cookieJar).toContain(`${THEME_COOKIE_NAME}=system`);

    // Simula mudanca da preferencia do sistema operacional para escuro
    mediaMatches = true;
    for (const listener of mediaChangeListeners) {
      listener({ matches: true } as MediaQueryListEvent);
    }

    expect(store.resolvedTheme).toBe('dark');
    expect(store.isDark).toBe(true);
    expect(mockVuetifyThemeName.value).toBe('potenzaDark');
    expect(dataset.theme).toBe('dark');
    expect(themeColorMeta.content).toBe(THEME_COLOR_DARK);
  });

  it('faz fallback seguro para claro quando o cookie contem valor invalido', () => {
    expect(readThemeCookie('other=1; potenza_theme=invalid_value')).toBe('light');
    expect(readThemeCookie('')).toBe('light');
  });
});
