import { describe, expect, it } from 'vitest';
import {
  normalizeCopySkipReason,
  simulateCopyPreviousWeek,
  translateShiftByDaysRome,
} from './copyWeekChecks';
import { computeShiftBoundsIso, shiftDurationHours } from './dates';
import type { Profile, Shift, Unavailability } from '../types/domain';

function makeProfile(overrides: Partial<Profile> = {}): Profile {
  return {
    id: 'emp-1',
    fullName: 'Mario Rossi',
    email: 'mario@example.com',
    appRole: 'employee',
    departmentId: 'dept-sala',
    jobRole: 'Cameriere',
    contractWeeklyHours: 40,
    maxWeeklyHours: 48,
    minRestHours: 11,
    isActive: true,
    createdAt: '2026-04-01T10:00:00.000Z',
    ...overrides,
  };
}

function makeShift(
  id: string,
  employeeId: string,
  dateIso: string,
  startHm: string,
  endHm: string,
): Shift {
  const bounds = computeShiftBoundsIso(dateIso, startHm, endHm);
  return {
    id,
    employeeId,
    startsAt: bounds.startsAt,
    endsAt: bounds.endsAt,
    roleLabel: 'Turno',
    notes: null,
    createdBy: 'mgr-1',
  };
}

function makeUnavailability(overrides: Partial<Unavailability> = {}): Unavailability {
  return {
    id: 'u-1',
    employeeId: 'emp-1',
    kind: 'ferie',
    startDate: '2026-05-11',
    endDate: '2026-05-11',
    startTime: null,
    endTime: null,
    reason: null,
    status: 'approved',
    reviewNote: null,
    reviewedBy: 'mgr-1',
    reviewedAt: '2026-05-01T10:00:00.000Z',
    createdAt: '2026-04-30T10:00:00.000Z',
    ...overrides,
  };
}

describe('translateShiftByDaysRome', () => {
  it('mantiene invariato orario wall-clock Europe/Rome attraverso il cambio ora legale (primavera e autunno)', () => {
    // Primavera 2026: ora legale scatta domenica 29 marzo 2026 (22:00-06:00 dura 7h)
    const beforeSpring = makeShift('s-spring', 'emp-1', '2026-03-21', '22:00', '06:00');
    const shiftedSpring = translateShiftByDaysRome(beforeSpring, 7);
    expect(shiftedSpring).not.toBeNull();
    if (!shiftedSpring) return;
    expect(shiftDurationHours(beforeSpring)).toBe(8);
    expect(shiftDurationHours(shiftedSpring)).toBe(7);

    // Autunno 2026: ritorno ora solare domenica 25 ottobre 2026 (22:00-06:00 dura 9h)
    const beforeAutumn = makeShift('s-autumn', 'emp-1', '2026-10-17', '22:00', '06:00');
    const shiftedAutumn = translateShiftByDaysRome(beforeAutumn, 7);
    expect(shiftedAutumn).not.toBeNull();
    if (!shiftedAutumn) return;
    expect(shiftDurationHours(beforeAutumn)).toBe(8);
    expect(shiftDurationHours(shiftedAutumn)).toBe(9);
  });

  it('restituisce null se i timestamp sono invalidi', () => {
    expect(translateShiftByDaysRome({ startsAt: 'invalid', endsAt: 'invalid' }, 7)).toBeNull();
  });
});

describe('normalizeCopySkipReason', () => {
  it('traduce in italiano i principali sqlerrm PostgreSQL restituiti dalla RPC', () => {
    expect(
      normalizeCopySkipReason(
        'conflicting key value violates exclusion constraint "shifts_no_overlap_excl"',
      ),
    ).toContain('sovrappone');
    expect(normalizeCopySkipReason('new row violates check constraint "shifts_max_duration"')).toContain(
      '13 ore',
    );
    expect(normalizeCopySkipReason('REST_PERIOD_VIOLATION: minimo 11 ore')).toContain('Riposo minimo');
    expect(normalizeCopySkipReason('WEEKLY_HOURS_EXCEEDED: limite superato')).toContain(
      'tetto massimo',
    );
    expect(normalizeCopySkipReason('UNAVAILABILITY_CONFLICT: ferie')).toContain('ferie');
    expect(normalizeCopySkipReason('EMPLOYEE_INACTIVE: profilo disattivato')).toContain(
      'disattivato',
    );
    expect(normalizeCopySkipReason('   ')).toBe('Vincolo database non soddisfatto.');
  });
});

describe('simulateCopyPreviousWeek', () => {
  const targetWeekMonday = '2026-05-11';

  it('restituisce zeri quando la settimana precedente è vuota', () => {
    const res = simulateCopyPreviousWeek({
      targetWeekMonday,
      departmentId: null,
      employees: [makeProfile()],
      previousWeekShifts: [],
      targetWeekShifts: [],
      approvedUnavailabilities: [],
    });

    expect(res.sourceCount).toBe(0);
    expect(res.copyableCount).toBe(0);
    expect(res.skippedCount).toBe(0);
    expect(res.overContractCount).toBe(0);
  });

  it('filtra per reparto, esclude dipendenti inattivi ed esclude margini -1d/+7d', () => {
    const empSala = makeProfile({ id: 'emp-sala', departmentId: 'dept-sala', fullName: 'Anna' });
    const empBar = makeProfile({ id: 'emp-bar', departmentId: 'dept-bar', fullName: 'Bruno' });
    const empOff = makeProfile({
      id: 'emp-off',
      departmentId: 'dept-sala',
      isActive: false,
      fullName: 'Clara',
    });

    const previousWeekShifts = [
      // Margine domenica precedente (2026-05-03) -> escluso
      makeShift('m-prev', 'emp-sala', '2026-05-03', '08:00', '16:00'),
      // Valido in sala (2026-05-04) -> incluso
      makeShift('ok-sala', 'emp-sala', '2026-05-04', '08:00', '16:00'),
      // Altra sede (bar) -> escluso con departmentId='dept-sala'
      makeShift('ok-bar', 'emp-bar', '2026-05-04', '08:00', '16:00'),
      // Disattivato -> escluso
      makeShift('off', 'emp-off', '2026-05-04', '08:00', '16:00'),
      // Margine lunedi target (2026-05-11) -> escluso
      makeShift('m-next', 'emp-sala', '2026-05-11', '08:00', '16:00'),
    ];

    const res = simulateCopyPreviousWeek({
      targetWeekMonday,
      departmentId: 'dept-sala',
      employees: [empSala, empBar, empOff],
      previousWeekShifts,
      targetWeekShifts: [],
      approvedUnavailabilities: [],
    });

    expect(res.sourceCount).toBe(1);
    expect(res.copyableCount).toBe(1);
    expect(res.skippedCount).toBe(0);
  });

  it('rileva overlap, conflitto ferie/permessi orari, riposo insufficiente e accumulo ore fino al tetto max', () => {
    const emp = makeProfile({
      id: 'emp-1',
      contractWeeklyHours: 16,
      maxWeeklyHours: 24,
      minRestHours: 11,
    });

    const previousWeekShifts = [
      // Lun 08-16 -> copia ok (8h)
      makeShift('p-1', 'emp-1', '2026-05-04', '08:00', '16:00'),
      // Mar 08-16 -> overlap con target Mar 10-18 -> skip
      makeShift('p-2', 'emp-1', '2026-05-05', '08:00', '16:00'),
      // Mer 08-16 -> conflitto con permesso orario 09-12 -> skip
      makeShift('p-3', 'emp-1', '2026-05-06', '08:00', '16:00'),
      // Gio 14-22 -> copia ok (8h target Mar + 8h Lun + 8h Gio = 24h <= 24h, ma > 16h contratto -> warn)
      makeShift('p-4', 'emp-1', '2026-05-07', '14:00', '22:00'),
      // Ven 08-16 -> solo 10h riposo dopo Gio 14-22 (e comunque supererebbe 24h) -> skip
      makeShift('p-5', 'emp-1', '2026-05-08', '08:00', '16:00'),
    ];

    const targetWeekShifts = [makeShift('t-1', 'emp-1', '2026-05-12', '10:00', '18:00')];

    const approvedUnavailabilities = [
      makeUnavailability({
        id: 'u-perm',
        employeeId: 'emp-1',
        kind: 'permesso',
        startDate: '2026-05-13',
        endDate: '2026-05-13',
        startTime: '09:00',
        endTime: '12:00',
        status: 'approved',
      }),
    ];

    const res = simulateCopyPreviousWeek({
      targetWeekMonday,
      departmentId: null,
      employees: [emp],
      previousWeekShifts,
      targetWeekShifts,
      approvedUnavailabilities,
    });

    expect(res.sourceCount).toBe(5);
    expect(res.copyableCount).toBe(2);
    expect(res.skippedCount).toBe(3);
    expect(res.overContractCount).toBe(1);
    expect(res.skippedItems[0]?.reason).toContain('Sovrapposizione');
    expect(res.skippedItems[1]?.reason).toContain('permesso');
    expect(res.skippedItems[2]?.reason).toContain('Riposo insufficiente');
  });
});
