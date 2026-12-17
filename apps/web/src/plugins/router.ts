import { ServiceCategory, UserRole } from '@potenza/shared';
import { createRouter, createWebHistory } from 'vue-router';
import ApprovalsView from '@/features/approvals/ApprovalsView.vue';
import FirstAccessView from '@/features/auth/FirstAccessView.vue';
import LoginView from '@/features/auth/LoginView.vue';
import BoardView from '@/features/board/BoardView.vue';
import CatalogView from '@/features/catalog/CatalogView.vue';
import CommissionsView from '@/features/commissions/CommissionsView.vue';
import DashboardView from '@/features/dashboard/DashboardView.vue';
import HomeView from '@/features/home/HomeView.vue';
import UpcomingModuleView from '@/features/home/UpcomingModuleView.vue';
import OrderCreateView from '@/features/orders/OrderCreateView.vue';
import OrdersListView from '@/features/orders/OrdersListView.vue';
import StoresView from '@/features/stores/StoresView.vue';
import UsersView from '@/features/users/UsersView.vue';
import VendorsView from '@/features/vendors/VendorsView.vue';
import { useAuthStore } from '@/stores/auth.store';
import { useUiStore } from '@/stores/ui.store';
import { sanitizeRedirectPath } from '@/utils/redirect';

declare module 'vue-router' {
  interface RouteMeta {
    title?: string;
    public?: boolean;
    requiresAuth?: boolean;
    allowPasswordChangeRequired?: boolean;
    layout?: 'app' | 'auth';
    roles?: UserRole[];
    sprint?: string;
    category?: ServiceCategory;
  }
}

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/login',
      name: 'login',
      component: LoginView,
      meta: {
        title: 'Acesso Corporativo',
        public: true,
        layout: 'auth',
      },
    },
    {
      path: '/first-access',
      name: 'first-access',
      component: FirstAccessView,
      meta: {
        title: 'Primeiro Acesso — Troca de Senha',
        requiresAuth: true,
        allowPasswordChangeRequired: true,
        layout: 'auth',
      },
    },
    {
      path: '/',
      name: 'home',
      component: HomeView,
      meta: {
        title: 'Visao Geral',
        requiresAuth: true,
        layout: 'app',
      },
    },
    {
      path: '/dashboard',
      name: 'dashboard',
      component: DashboardView,
      meta: {
        title: 'Dashboard Executivo',
        requiresAuth: true,
        layout: 'app',
        roles: [UserRole.GESTOR],
      },
    },
    {
      path: '/users',
      name: 'users',
      component: UsersView,
      meta: {
        title: 'Usuarios & Permissoes',
        requiresAuth: true,
        layout: 'app',
        roles: [UserRole.GESTOR],
      },
    },
    {
      path: '/approvals',
      name: 'approvals',
      component: ApprovalsView,
      meta: {
        title: 'Inbox de Aprovacoes < 36h',
        requiresAuth: true,
        layout: 'app',
        roles: [UserRole.GESTOR],
      },
    },
    {
      path: '/orders',
      name: 'orders',
      component: OrdersListView,
      meta: {
        title: 'Ordens de Servico',
        requiresAuth: true,
        layout: 'app',
        roles: [UserRole.GESTOR, UserRole.VENDEDOR],
      },
    },
    {
      path: '/orders/new',
      name: 'orders-new',
      component: OrderCreateView,
      meta: {
        title: 'Novo Agendamento de O.S.',
        requiresAuth: true,
        layout: 'app',
        roles: [UserRole.GESTOR, UserRole.VENDEDOR],
      },
    },
    {
      path: '/board/geral',
      name: 'board-geral',
      component: BoardView,
      meta: {
        title: 'Patio & Agenda Geral',
        requiresAuth: true,
        layout: 'app',
        category: ServiceCategory.GERAL,
        roles: [UserRole.GESTOR, UserRole.VENDEDOR, UserRole.INSTALADOR, UserRole.CONSULTOR],
      },
    },
    {
      path: '/board/insulfilm',
      name: 'board-insulfilm',
      component: BoardView,
      meta: {
        title: 'Agenda Insulfilm',
        requiresAuth: true,
        layout: 'app',
        category: ServiceCategory.INSULFILM,
        roles: [UserRole.GESTOR, UserRole.VENDEDOR, UserRole.INSTALADOR, UserRole.CONSULTOR],
      },
    },
    {
      path: '/tv',
      name: 'tv',
      component: BoardView,
      meta: {
        title: 'Modo TV Oficina',
        requiresAuth: true,
        layout: 'app',
        roles: [UserRole.GESTOR, UserRole.INSTALADOR],
      },
    },
    {
      path: '/commissions',
      name: 'commissions',
      component: CommissionsView,
      meta: {
        title: 'Comissoes & Pix',
        requiresAuth: true,
        layout: 'app',
        roles: [UserRole.GESTOR],
      },
    },
    {
      path: '/stores',
      name: 'stores',
      component: StoresView,
      meta: {
        title: 'Empresas & Concessionarias',
        requiresAuth: true,
        layout: 'app',
        roles: [UserRole.GESTOR],
      },
    },
    {
      path: '/vendors',
      name: 'vendors',
      component: VendorsView,
      meta: {
        title: 'Vendedores & Pix',
        requiresAuth: true,
        layout: 'app',
        roles: [UserRole.GESTOR],
      },
    },
    {
      path: '/catalog',
      name: 'catalog',
      component: CatalogView,
      meta: {
        title: 'Catalogo Oficial (27 Servicos)',
        requiresAuth: true,
        layout: 'app',
        roles: [UserRole.GESTOR],
      },
    },
    {
      path: '/audit',
      name: 'audit',
      component: UpcomingModuleView,
      meta: {
        title: 'Trilha de Auditoria Imutavel',
        requiresAuth: true,
        layout: 'app',
        roles: [UserRole.GESTOR],
        sprint: 'Sprint 5',
      },
    },
    {
      path: '/:pathMatch(.*)*',
      redirect: '/',
    },
  ],
});

router.beforeEach(async (to) => {
  const authStore = useAuthStore();
  if (!authStore.initialized) {
    await authStore.bootstrapSession();
  }

  if (to.meta.title) {
    document.title = `${to.meta.title} · AE Potenza`;
  }

  const defaultRouteForUser = authStore.user?.role === UserRole.GESTOR ? '/dashboard' : '/';

  if (to.meta.public) {
    if (authStore.isAuthenticated) {
      return authStore.mustChangePassword ? '/first-access' : defaultRouteForUser;
    }
    return true;
  }

  if (!authStore.isAuthenticated) {
    const safeRedirect = sanitizeRedirectPath(to.fullPath, '');
    return {
      path: '/login',
      query: safeRedirect && safeRedirect !== '/' ? { redirect: safeRedirect } : undefined,
    };
  }

  if (authStore.mustChangePassword && !to.meta.allowPasswordChangeRequired) {
    return '/first-access';
  }

  if (!authStore.mustChangePassword && to.name === 'first-access') {
    return defaultRouteForUser;
  }

  if (to.name === 'home' && authStore.user?.role === UserRole.GESTOR) {
    return '/dashboard';
  }

  if (to.meta.roles && to.meta.roles.length > 0 && !authStore.hasAnyRole(to.meta.roles)) {
    const uiStore = useUiStore();
    uiStore.notify('Seu perfil nao possui permissao para acessar esta area.', 'warning');
    return defaultRouteForUser;
  }

  return true;
});
