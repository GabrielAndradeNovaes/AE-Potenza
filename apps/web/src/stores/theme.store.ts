import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { vuetify, type PotenzaVuetifyThemeName } from '@/plugins/vuetify';

export type ThemePreference = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

export const THEME_COOKIE_NAME = 'potenza_theme';
export const THEME_COLOR_LIGHT = '#0F172A';
export const THEME_COLOR_DARK = '#0B1120';
const THEME_COOKIE_MAX_AGE_SECONDS = 31_536_000; // 1 ano

function isValidThemePreference(value: string | null | undefined): value is ThemePreference {
  return value === 'light' || value === 'dark' || value === 'system';
}

export function readThemeCookie(cookieSource?: string): ThemePreference {
  const rawCookie = cookieSource ?? (typeof document !== 'undefined' ? document.cookie : '');
  if (!rawCookie) return 'light';

  for (const part of rawCookie.split(';')) {
    const trimmed = part.trim();
    if (!trimmed.startsWith(`${THEME_COOKIE_NAME}=`)) continue;
    const rawValue = trimmed.slice(THEME_COOKIE_NAME.length + 1).trim();
    let decoded = rawValue;
    try {
      decoded = decodeURIComponent(rawValue);
    } catch {
      decoded = rawValue;
    }
    if (isValidThemePreference(decoded)) {
      return decoded;
    }
  }
  return 'light';
}

export function writeThemeCookie(preference: ThemePreference): void {
  if (typeof document === 'undefined') return;
  const secureFlag =
    typeof window !== 'undefined' && window.location?.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${THEME_COOKIE_NAME}=${encodeURIComponent(preference)}; Path=/; Max-Age=${THEME_COOKIE_MAX_AGE_SECONDS}; SameSite=Lax${secureFlag}`;
}

function detectSystemDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export const useThemeStore = defineStore('theme', () => {
  const preference = ref<ThemePreference>(readThemeCookie());
  const systemPrefersDark = ref<boolean>(detectSystemDark());
  let mediaQueryList: MediaQueryList | null = null;
  let mediaListenerBound = false;

  const resolvedTheme = computed<ResolvedTheme>(() => {
    if (preference.value === 'system') {
      return systemPrefersDark.value ? 'dark' : 'light';
    }
    return preference.value;
  });

  const isDark = computed<boolean>(() => resolvedTheme.value === 'dark');

  const vuetifyThemeName = computed<PotenzaVuetifyThemeName>(() =>
    isDark.value ? 'potenzaDark' : 'potenzaLight',
  );

  function syncDomAndVuetify(): void {
    const resolved = resolvedTheme.value;
    const vuetifyName = vuetifyThemeName.value;

    if (vuetify.theme?.global?.name) {
      vuetify.theme.global.name.value = vuetifyName;
    }

    if (typeof document === 'undefined') return;

    document.documentElement.dataset.theme = resolved;
    document.documentElement.dataset.themePreference = preference.value;

    const colorSchemeMeta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
    if (colorSchemeMeta) {
      colorSchemeMeta.content = resolved;
    }

    const themeColorMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (themeColorMeta) {
      themeColorMeta.content = resolved === 'dark' ? THEME_COLOR_DARK : THEME_COLOR_LIGHT;
    }
  }

  function handleSystemSchemeChange(event: MediaQueryListEvent): void {
    systemPrefersDark.value = event.matches;
    if (preference.value === 'system') {
      syncDomAndVuetify();
    }
  }

  function init(): void {
    preference.value = readThemeCookie();
    systemPrefersDark.value = detectSystemDark();

    if (
      !mediaListenerBound &&
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function'
    ) {
      mediaQueryList = window.matchMedia('(prefers-color-scheme: dark)');
      systemPrefersDark.value = mediaQueryList.matches;
      mediaQueryList.addEventListener('change', handleSystemSchemeChange);
      mediaListenerBound = true;
    }

    syncDomAndVuetify();
  }

  function setPreference(next: ThemePreference): void {
    preference.value = next;
    writeThemeCookie(next);
    syncDomAndVuetify();
  }

  function toggleQuick(): void {
    setPreference(isDark.value ? 'light' : 'dark');
  }

  function dispose(): void {
    if (mediaQueryList && mediaListenerBound) {
      mediaQueryList.removeEventListener('change', handleSystemSchemeChange);
      mediaListenerBound = false;
      mediaQueryList = null;
    }
  }

  return {
    preference,
    systemPrefersDark,
    resolvedTheme,
    isDark,
    vuetifyThemeName,
    init,
    setPreference,
    toggleQuick,
    dispose,
  };
});
