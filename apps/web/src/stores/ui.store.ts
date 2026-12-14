import {
  mdiAlertCircleOutline,
  mdiAlertOutline,
  mdiCheckCircleOutline,
  mdiInformationOutline,
} from '@mdi/js';
import { defineStore } from 'pinia';
import { ref } from 'vue';

export type ToastTone = 'success' | 'error' | 'warning' | 'info';

export const useUiStore = defineStore('ui', () => {
  const mobileDrawerOpen = ref(false);
  const snackbar = ref<{
    visible: boolean;
    message: string;
    tone: ToastTone;
    icon: string;
  }>({
    visible: false,
    message: '',
    tone: 'info',
    icon: mdiInformationOutline,
  });

  function setMobileDrawer(open: boolean): void {
    mobileDrawerOpen.value = open;
    if (typeof document !== 'undefined') {
      document.body.classList.toggle('potenza-scroll-locked', open);
    }
  }

  function toggleMobileDrawer(): void {
    setMobileDrawer(!mobileDrawerOpen.value);
  }

  function notify(message: string, tone: ToastTone = 'info'): void {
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
    };
  }

  function closeSnackbar(): void {
    snackbar.value.visible = false;
  }

  return {
    mobileDrawerOpen,
    snackbar,
    setMobileDrawer,
    toggleMobileDrawer,
    notify,
    closeSnackbar,
  };
});
