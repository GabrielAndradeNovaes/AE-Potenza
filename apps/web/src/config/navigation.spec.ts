import { UserRole } from '@potenza/shared';
import { describe, expect, it } from 'vitest';
import { NAV_ITEMS, getHomeRouteForRole } from './navigation';

describe('Sidebar navigation RBAC filtering', () => {
  it('restricts Dashboard, Stores, Users, Commissions, Vendors, Catalog and Audit exclusively to GESTOR', () => {
    const gestorOnlyIds = [
      'dashboard',
      'stores',
      'users',
      'commissions',
      'vendors',
      'catalog',
      'audit',
    ];
    for (const id of gestorOnlyIds) {
      const item = NAV_ITEMS.find((entry) => entry.id === id);
      expect(item).toBeDefined();
      expect(item?.roles).toEqual([UserRole.GESTOR]);
    }
  });

  it('allows INSTALADOR and CONSULTOR to access operational queues without financial menus', () => {
    const installerItems = NAV_ITEMS.filter((i) => i.roles.includes(UserRole.INSTALADOR)).map(
      (i) => i.id,
    );
    expect(installerItems).toContain('board-geral');
    expect(installerItems).toContain('board-insulfilm');
    expect(installerItems).toContain('tv');
    expect(installerItems).not.toContain('users');
    expect(installerItems).not.toContain('commissions');
    expect(installerItems).not.toContain('orders');

    const consultantItems = NAV_ITEMS.filter((i) => i.roles.includes(UserRole.CONSULTOR)).map(
      (i) => i.id,
    );
    expect(consultantItems).toContain('board-geral');
    expect(consultantItems).toContain('board-insulfilm');
    expect(consultantItems).not.toContain('users');
    expect(consultantItems).not.toContain('commissions');
  });

  it('resolves safe RBAC home route for every profile without redirecting non-GESTOR to /dashboard', () => {
    expect(getHomeRouteForRole(UserRole.GESTOR)).toBe('/dashboard');
    expect(getHomeRouteForRole(UserRole.VENDEDOR)).toBe('/');
    expect(getHomeRouteForRole(UserRole.INSTALADOR)).toBe('/');
    expect(getHomeRouteForRole(UserRole.CONSULTOR)).toBe('/');
    expect(getHomeRouteForRole(null)).toBe('/');
    expect(getHomeRouteForRole(undefined)).toBe('/');
  });
});
