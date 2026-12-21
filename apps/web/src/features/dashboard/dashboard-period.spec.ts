import { describe, expect, it } from 'vitest';
import {
  getDefaultCustomDateRange,
  getPresetDateRange,
  isValidIsoCalendarDate,
  validateDashboardDateRange,
} from './dashboard-period';

describe('Dashboard period presets and custom date range validation', () => {
  it('validates multi-day and single-day ISO calendar ranges', () => {
    expect(validateDashboardDateRange('2026-12-01', '2026-12-21')).toEqual({
      valid: true,
      error: null,
    });
    expect(validateDashboardDateRange('2026-12-15', '2026-12-15')).toEqual({
      valid: true,
      error: null,
    });
  });

  it('blocks empty, incomplete, non-existent or inverted ranges without hitting API', () => {
    expect(validateDashboardDateRange('', '2026-12-21').valid).toBe(false);
    expect(validateDashboardDateRange('2026-12-01', '').valid).toBe(false);
    expect(validateDashboardDateRange('2026-02-30', '2026-03-01').valid).toBe(false);
    expect(isValidIsoCalendarDate('2026-02-28')).toBe(true);
    expect(isValidIsoCalendarDate('2026-02-29')).toBe(false);

    const inverted = validateDashboardDateRange('2026-12-25', '2026-12-10');
    expect(inverted.valid).toBe(false);
    expect(inverted.error).toContain('posterior');
  });

  it('computes month, first-half, second-half and default custom range in America/Sao_Paulo', () => {
    const ref = new Date('2026-12-21T15:00:00.000Z'); // 12:00 SP
    expect(getPresetDateRange('month', ref)).toEqual({
      startDate: '2026-12-01',
      endDate: '2026-12-31',
    });
    expect(getPresetDateRange('first-half', ref)).toEqual({
      startDate: '2026-12-01',
      endDate: '2026-12-15',
    });
    expect(getPresetDateRange('second-half', ref)).toEqual({
      startDate: '2026-12-16',
      endDate: '2026-12-31',
    });
    expect(getDefaultCustomDateRange(ref)).toEqual({
      startDate: '2026-12-01',
      endDate: '2026-12-21',
    });
  });
});
