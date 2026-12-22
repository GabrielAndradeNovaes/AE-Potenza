<script setup lang="ts">
import {
  mdiAccountCircleOutline,
  mdiBellAlertOutline,
  mdiCarWash,
  mdiClipboardListOutline,
  mdiMenu,
  mdiPlusCircleOutline,
  mdiViewDashboardOutline,
  mdiWindowClosedVariant,
} from '@mdi/js';
import { UserRole } from '@potenza/shared';
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAuthStore } from '@/stores/auth.store';
import { useRealtimeStore } from '@/stores/realtime.store';
import { useUiStore } from '@/stores/ui.store';

interface BottomNavTab {
  id: string;
  label: string;
  icon: string;
  to?: string;
  action?: 'drawer';
  accent?: boolean;
  badgeCount?: number;
}

const route = useRoute();
const router = useRouter();
const authStore = useAuthStore();
const realtimeStore = useRealtimeStore();
const uiStore = useUiStore();

const tabs = computed<BottomNavTab[]>(() => {
  const role = authStore.user?.role;
  if (!role) return [];

  if (role === UserRole.GESTOR) {
    return [
      {
        id: 'dashboard',
        label: 'Dashboard',
        icon: mdiViewDashboardOutline,
        to: '/dashboard',
      },
      {
        id: 'approvals',
        label: 'Aprovações',
        icon: mdiBellAlertOutline,
        to: '/approvals',
        badgeCount: realtimeStore.pendingApprovalsCount,
      },
      {
        id: 'board-geral',
        label: 'Pátio',
        icon: mdiCarWash,
        to: '/board/geral',
      },
      {
        id: 'orders',
        label: 'Ordens',
        icon: mdiClipboardListOutline,
        to: '/orders',
      },
      {
        id: 'menu',
        label: 'Menu',
        icon: mdiMenu,
        action: 'drawer',
      },
    ];
  }

  if (role === UserRole.VENDEDOR) {
    return [
      {
        id: 'orders-new',
        label: 'Agendar',
        icon: mdiPlusCircleOutline,
        to: '/orders/new',
        accent: true,
      },
      {
        id: 'orders',
        label: 'Ordens',
        icon: mdiClipboardListOutline,
        to: '/orders',
      },
      {
        id: 'board-geral',
        label: 'Pátio',
        icon: mdiCarWash,
        to: '/board/geral',
      },
      {
        id: 'board-insulfilm',
        label: 'Insulfilm',
        icon: mdiWindowClosedVariant,
        to: '/board/insulfilm',
      },
      {
        id: 'menu',
        label: 'Menu',
        icon: mdiMenu,
        action: 'drawer',
      },
    ];
  }

  // INSTALADOR e CONSULTOR
  return [
    {
      id: 'board-geral',
      label: 'Pátio Geral',
      icon: mdiCarWash,
      to: '/board/geral',
    },
    {
      id: 'board-insulfilm',
      label: 'Insulfilm',
      icon: mdiWindowClosedVariant,
      to: '/board/insulfilm',
    },
    {
      id: 'account',
      label: 'Conta',
      icon: mdiAccountCircleOutline,
      action: 'drawer',
    },
  ];
});

function isTabActive(tab: BottomNavTab): boolean {
  if (tab.action === 'drawer') {
    return uiStore.mobileDrawerOpen;
  }
  if (!tab.to) return false;
  if (tab.to === '/orders' && route.path === '/orders/new') {
    return false;
  }
  return route.path === tab.to || route.path.startsWith(`${tab.to}/`);
}

function handleTabClick(tab: BottomNavTab): void {
  if (tab.action === 'drawer') {
    uiStore.toggleMobileDrawer();
    return;
  }
  if (tab.to) {
    uiStore.setMobileDrawer(false);
    void router.push(tab.to);
  }
}
</script>

<template>
  <nav v-if="tabs.length > 0" class="potenza-bottom-nav" aria-label="Navegação inferior mobile">
    <button
      v-for="tab in tabs"
      :key="tab.id"
      type="button"
      class="potenza-bottom-nav-btn"
      :class="{
        'is-active': isTabActive(tab),
        'is-accent': tab.accent,
      }"
      :aria-current="isTabActive(tab) && tab.to ? 'page' : undefined"
      @click="handleTabClick(tab)"
    >
      <span class="potenza-bottom-nav-icon-wrap" aria-hidden="true">
        <v-icon :icon="tab.icon" size="22" aria-hidden="true" />
        <span
          v-if="tab.badgeCount && tab.badgeCount > 0"
          class="potenza-bottom-badge tabular-nums"
          aria-hidden="true"
        >
          {{ tab.badgeCount > 99 ? '99+' : tab.badgeCount }}
        </span>
      </span>
      <span class="potenza-bottom-nav-label">{{ tab.label }}</span>
      <span v-if="tab.badgeCount && tab.badgeCount > 0" class="sr-only">
        ({{ tab.badgeCount }} pendentes)
      </span>
    </button>
  </nav>
</template>

<style scoped>
.potenza-bottom-nav {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 1005;
  display: flex;
  align-items: stretch;
  justify-content: space-around;
  background-color: var(--potenza-surface);
  border-top: 1px solid var(--potenza-border);
  box-shadow: var(--potenza-shadow-top);
  padding-bottom: env(safe-area-inset-bottom, 0px);
  min-height: var(--potenza-bottom-nav-height);
}

.potenza-bottom-nav-btn {
  flex: 1 1 0;
  min-width: 48px;
  min-height: 56px;
  padding: 6px 4px;
  border: 0;
  background: transparent;
  color: var(--potenza-text-muted);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  cursor: pointer;
  position: relative;
  transition: color 0.15s ease;
}

.potenza-bottom-nav-btn.is-active {
  color: var(--potenza-accent-text);
  font-weight: 700;
}

.potenza-bottom-nav-btn.is-active::before {
  content: '';
  position: absolute;
  top: 0;
  left: 20%;
  right: 20%;
  height: 3px;
  border-radius: 0 0 3px 3px;
  background-color: var(--potenza-accent-text);
}

.potenza-bottom-nav-btn.is-accent:not(.is-active) {
  color: var(--potenza-accent-text);
}

.potenza-bottom-nav-icon-wrap {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.potenza-bottom-badge {
  position: absolute;
  top: -5px;
  right: -12px;
  min-width: 18px;
  height: 18px;
  padding: 0 4px;
  border-radius: 9999px;
  background-color: #c2410c;
  color: #ffffff;
  font-size: 10px;
  font-weight: 700;
  line-height: 18px;
  text-align: center;
}

.potenza-bottom-nav-label {
  font-size: 11px;
  line-height: 1.2;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;
}
</style>
