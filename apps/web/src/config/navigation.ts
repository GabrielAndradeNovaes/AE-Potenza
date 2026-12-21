import {
  mdiAccountGroupOutline,
  mdiAccountTieOutline,
  mdiBellAlertOutline,
  mdiCarWash,
  mdiCashMultiple,
  mdiClipboardListOutline,
  mdiClipboardTextClockOutline,
  mdiDomain,
  mdiFileDocumentMultipleOutline,
  mdiHistory,
  mdiShieldAccountOutline,
  mdiTelevision,
  mdiViewDashboardOutline,
  mdiWindowClosedVariant,
  mdiWrenchOutline,
} from '@mdi/js';
import { UserRole } from '@potenza/shared';

export interface NavItemConfig {
  id: string;
  title: string;
  to: string;
  icon: string;
  roles: UserRole[];
  section: 'operacao' | 'gestao';
}

/**
 * Resolve a rota inicial (Home) segura conforme o perfil RBAC autenticado.
 * Garante que perfis nao-GESTOR jamais sejam direcionados para /dashboard.
 */
export function getHomeRouteForRole(role?: UserRole | null): string {
  if (role === UserRole.GESTOR) {
    return '/dashboard';
  }
  return '/';
}

export const NAV_ITEMS: NavItemConfig[] = [
  {
    id: 'dashboard',
    title: 'Dashboard Executivo',
    to: '/dashboard',
    icon: mdiViewDashboardOutline,
    roles: [UserRole.GESTOR],
    section: 'operacao',
  },
  {
    id: 'home',
    title: 'Visao Geral',
    to: '/',
    icon: mdiViewDashboardOutline,
    roles: [UserRole.VENDEDOR, UserRole.INSTALADOR, UserRole.CONSULTOR],
    section: 'operacao',
  },
  {
    id: 'approvals',
    title: 'Aprovacoes < 36h',
    to: '/approvals',
    icon: mdiBellAlertOutline,
    roles: [UserRole.GESTOR],
    section: 'operacao',
  },
  {
    id: 'orders',
    title: 'Ordens de Servico',
    to: '/orders',
    icon: mdiClipboardListOutline,
    roles: [UserRole.GESTOR, UserRole.VENDEDOR],
    section: 'operacao',
  },
  {
    id: 'board-geral',
    title: 'Patio & Agenda Geral',
    to: '/board/geral',
    icon: mdiCarWash,
    roles: [UserRole.GESTOR, UserRole.VENDEDOR, UserRole.INSTALADOR, UserRole.CONSULTOR],
    section: 'operacao',
  },
  {
    id: 'board-insulfilm',
    title: 'Agenda Insulfilm',
    to: '/board/insulfilm',
    icon: mdiWindowClosedVariant,
    roles: [UserRole.GESTOR, UserRole.VENDEDOR, UserRole.INSTALADOR, UserRole.CONSULTOR],
    section: 'operacao',
  },
  {
    id: 'tv',
    title: 'Modo TV Oficina',
    to: '/tv',
    icon: mdiTelevision,
    roles: [UserRole.GESTOR, UserRole.INSTALADOR],
    section: 'operacao',
  },
  {
    id: 'commissions',
    title: 'Comissoes & Pix',
    to: '/commissions',
    icon: mdiCashMultiple,
    roles: [UserRole.GESTOR],
    section: 'gestao',
  },
  {
    id: 'stores',
    title: 'Empresas & Lojas',
    to: '/stores',
    icon: mdiDomain,
    roles: [UserRole.GESTOR],
    section: 'gestao',
  },
  {
    id: 'vendors',
    title: 'Vendedores & Pix',
    to: '/vendors',
    icon: mdiAccountTieOutline,
    roles: [UserRole.GESTOR],
    section: 'gestao',
  },
  {
    id: 'catalog',
    title: 'Catalogo (27 Servicos)',
    to: '/catalog',
    icon: mdiFileDocumentMultipleOutline,
    roles: [UserRole.GESTOR],
    section: 'gestao',
  },
  {
    id: 'users',
    title: 'Usuarios & Permissoes',
    to: '/users',
    icon: mdiAccountGroupOutline,
    roles: [UserRole.GESTOR],
    section: 'gestao',
  },
  {
    id: 'audit',
    title: 'Trilha de Auditoria',
    to: '/audit',
    icon: mdiHistory,
    roles: [UserRole.GESTOR],
    section: 'gestao',
  },
];

export interface RoleMeta {
  label: string;
  color: string;
  icon: string;
  description: string;
}

export const ROLE_META: Record<UserRole, RoleMeta> = {
  [UserRole.GESTOR]: {
    label: 'Gestor',
    color: 'primary',
    icon: mdiShieldAccountOutline,
    description: 'Governanca executiva, aprovacoes < 36h, comissoes, usuarios e auditoria',
  },
  [UserRole.VENDEDOR]: {
    label: 'Vendedor',
    color: 'info',
    icon: mdiAccountTieOutline,
    description: 'Abertura e acompanhamento de O.S. nas lojas vinculadas (sem valor RC/margem)',
  },
  [UserRole.INSTALADOR]: {
    label: 'Instalador',
    color: 'warning',
    icon: mdiWrenchOutline,
    description: 'Execucao no Patio Kanban e Modo TV (sem acesso a valores financeiros)',
  },
  [UserRole.CONSULTOR]: {
    label: 'Consultor',
    color: 'secondary',
    icon: mdiClipboardTextClockOutline,
    description: 'Acompanhamento somente leitura das agendas e entregas das lojas vinculadas',
  },
};
