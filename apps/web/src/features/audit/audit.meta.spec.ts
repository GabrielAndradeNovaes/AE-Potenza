import { AuditAction, AuditEntity } from '@potenza/shared';
import { describe, expect, it } from 'vitest';
import {
  buildAuditDiffRows,
  formatAuditDateTimeBr,
  getAuditActionMeta,
  getAuditEntityMeta,
} from './audit.meta';

describe('Audit Trail UI metadata and diff helpers', () => {
  it('computes added, removed, changed and unchanged fields between beforeJson and afterJson', () => {
    const rows = buildAuditDiffRows(
      { status: 'AGENDADO', grossAmount: '400.00', removedField: 'old' },
      { status: 'CANCELADO', grossAmount: '400.00', cancellationReason: 'Cliente desistiu' },
    );

    expect(rows).toEqual([
      {
        key: 'status',
        beforeValue: 'AGENDADO',
        afterValue: 'CANCELADO',
        status: 'changed',
      },
      {
        key: 'grossAmount',
        beforeValue: '400.00',
        afterValue: '400.00',
        status: 'unchanged',
      },
      {
        key: 'removedField',
        beforeValue: 'old',
        afterValue: '—',
        status: 'removed',
      },
      {
        key: 'cancellationReason',
        beforeValue: '—',
        afterValue: 'Cliente desistiu',
        status: 'added',
      },
    ]);
  });

  it('formats timestamps explicitly in America/Sao_Paulo timezone', () => {
    // 2026-12-21T02:30:15.000Z em UTC equivale a 20/12/2026 23:30:15 em America/Sao_Paulo (-03:00)
    expect(formatAuditDateTimeBr('2026-12-21T02:30:15.000Z')).toBe('20/12/2026 23:30:15');
  });

  it('resolves accessible icons and labels for known actions and entities', () => {
    expect(getAuditActionMeta(AuditAction.ORDER_CANCELED).color).toBe('error');
    expect(getAuditEntityMeta(AuditEntity.ServiceOrder).label).toBe('Ordem de Serviço');
  });
});
