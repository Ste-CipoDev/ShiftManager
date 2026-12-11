import { describe, expect, it } from 'vitest';
import {
  computeEmployeeWeekHours,
  computeShiftBoundsIso,
  getIsoWeekMonday,
  shiftDurationHours,
  toRomeIsoTimestamp,
} from '../dates';

describe('dates Europe/Rome helpers', () => {
  it('calcola correttamente il lunedi ISO anche da domenica', () => {
    expect(getIsoWeekMonday('2026-12-13')).toBe('2026-12-07');
    expect(getIsoWeekMonday('2026-12-07')).toBe('2026-12-07');
    expect(getIsoWeekMonday('2026-12-11')).toBe('2026-12-07');
  });

  it('converte correttamente orari Europe/Rome in inverno (CET +1) ed estate (CEST +2)', () => {
    expect(toRomeIsoTimestamp('2026-12-11', '08:00')).toBe('2026-12-11T07:00:00.000Z');
    expect(toRomeIsoTimestamp('2026-07-15', '08:00')).toBe('2026-07-15T06:00:00.000Z');
  });

  it('gestisce i turni notturni a cavallo di mezzanotte', () => {
    const bounds = computeShiftBoundsIso('2026-12-11', '22:00', '06:00');
    expect(bounds.crossesMidnight).toBe(true);
    expect(bounds.startsAt).toBe('2026-12-11T21:00:00.000Z');
    expect(bounds.endsAt).toBe('2026-12-12T05:00:00.000Z');
    expect(shiftDurationHours(bounds)).toBe(8);
  });

  it('contabilizza un turno notturno domenicale nella settimana di starts_at', () => {
    const sundayNight = computeShiftBoundsIso('2026-12-13', '22:00', '06:00');
    const hours = computeEmployeeWeekHours(
      [
        {
          id: 's1',
          employeeId: 'e1',
          startsAt: sundayNight.startsAt,
          endsAt: sundayNight.endsAt,
          roleLabel: null,
          notes: null,
          createdBy: null,
        },
      ],
      'e1',
      '2026-12-07',
    );
    expect(hours).toBe(8);
  });
});
