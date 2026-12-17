import {
  mdiAlertCircleOutline,
  mdiAlertOutline,
  mdiCheckCircleOutline,
  mdiInformationOutline,
} from '@mdi/js';
import { defineStore } from 'pinia';
import { ref } from 'vue';

export type ToastTone = 'success' | 'error' | 'warning' | 'info';

export interface ToastAction {
  label: string;
  to: string;
}

export const useUiStore = defineStore('ui', () => {
  const mobileDrawerOpen = ref(false);
  const scrollLockOwners = new Set<string>();
  const snackbar = ref<{
    visible: boolean;
    message: string;
    tone: ToastTone;
    icon: string;
    action: ToastAction | null;
  }>({
    visible: false,
    message: '',
    tone: 'info',
    icon: mdiInformationOutline,
    action: null,
  });

  function syncDocumentScrollLock(): void {
    if (typeof document === 'undefined') return;
    const locked = scrollLockOwners.size > 0;
    document.body.classList.toggle('potenza-scroll-locked', locked);
    document.documentElement.classList.toggle('potenza-scroll-locked', locked);
  }

  function setScrollLock(owner: string, locked: boolean): void {
    if (locked) {
      scrollLockOwners.add(owner);
    } else {
      scrollLockOwners.delete(owner);
    }
    syncDocumentScrollLock();
  }

  function setMobileDrawer(open: boolean): void {
    mobileDrawerOpen.value = open;
    setScrollLock('mobile-nav-drawer', open);
  }

  function toggleMobileDrawer(): void {
    setMobileDrawer(!mobileDrawerOpen.value);
  }

  function notify(
    message: string,
    tone: ToastTone = 'info',
    action: ToastAction | null = null,
  ): void {
    const iconMap: Record<ToastTone, string> = {
      success: mdiCheckCircleOutline,
      error: mdiAlertCircleOutline,
      warning: mdiAlertOutline,
      info: mdiInformationOutline,
    };
    snackbar.value = {
      visible: true,
      message,
      tone,
      icon: iconMap[tone],
      action,
    };
  }

  function closeSnackbar(): void {
    snackbar.value.visible = false;
    snackbar.value.action = null;
  }

  return {
    mobileDrawerOpen,
    snackbar,
    setScrollLock,
    setMobileDrawer,
    toggleMobileDrawer,
    notify,
    closeSnackbar,
  };
});
