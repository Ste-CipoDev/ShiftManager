import { describe, expect, it } from 'vitest';
import { computeShiftBoundsIso, diffDaysIso, formatMinutesLabel, isDatePeriodCovered } from './dates';
import {
  doUnavailabilitiesOverlap,
  evaluateUnavailabilityDraft,
  findConflictingShiftsForUnavailability,
} from './unavailabilityChecks';
import type { Shift, Unavailability } from '../types/domain';

function makeShift(
  id: string,
  employeeId: string,
  dateIso: string,
  startTime: string,
  endTime: string,
): Shift {
  const bounds = computeShiftBoundsIso(dateIso, startTime, endTime);
  return {
    id,
    employeeId,
    startsAt: bounds.startsAt,
    endsAt: bounds.endsAt,
    roleLabel: 'Cassa',
    notes: null,
    createdBy: 'mgr-1',
  };
}

function makeUnavailability(overrides: Partial<Unavailability> = {}): Unavailability {
  return {
    id: 'u-1',
    employeeId: 'emp-1',
    startDate: '2026-12-10',
    endDate: '2026-12-10',
    startTime: null,
    endTime: null,
    kind: 'ferie',
    reason: null,
    status: 'pending',
    reviewedBy: null,
    reviewedAt: null,
    reviewNote: null,
    createdAt: '2026-12-05T09:00:00.000Z',
    ...overrides,
  };
}

describe('unavailabilityChecks — durata e DST', () => {
  it('calcola giorni di calendario, minuti e label incluse transizioni DST Europe/Rome', () => {
    const singleDay = evaluateUnavailabilityDraft({
      employeeId: 'emp-1',
      kind: 'ferie',
      startDate: '2026-12-10',
      endDate: '2026-12-10',
      useTimeSlot: false,
      startTime: '09:00',
      endTime: '12:00',
      editingId: null,
      existingUnavailabilities: [],
      employeeShifts: [],
      loadedRanges: [{ startDate: '2026-12-09', endDate: '2026-12-12' }],
    });
    expect(singleDay.calendarDays).toBe(1);
    expect(singleDay.durationMinutes).toBeNull();
    expect(singleDay.durationLabel).toBe('1 giorno');

    const fiveDays = evaluateUnavailabilityDraft({
      employeeId: 'emp-1',
      kind: 'ferie',
      startDate: '2026-12-10',
      endDate: '2026-12-14',
      useTimeSlot: false,
      startTime: '09:00',
      endTime: '12:00',
      editingId: null,
      existingUnavailabilities: [],
      employeeShifts: [],
      loadedRanges: [{ startDate: '2026-12-09', endDate: '2026-12-14' }],
    });
    expect(fiveDays.calendarDays).toBe(5);
    expect(fiveDays.durationLabel).toBe('5 giorni');

    const perm45m = evaluateUnavailabilityDraft({
      employeeId: 'emp-1',
      kind: 'permesso',
      startDate: '2026-12-10',
      endDate: '2026-12-10',
      useTimeSlot: true,
      startTime: '09:00',
      endTime: '09:45',
      editingId: null,
      existingUnavailabilities: [],
      employeeShifts: [],
      loadedRanges: [{ startDate: '2026-12-09', endDate: '2026-12-10' }],
    });
    expect(perm45m.durationMinutes).toBe(45);
    expect(perm45m.durationLabel).toBe('1 giorno · 45 min');

    const permSpringDst = evaluateUnavailabilityDraft({
      employeeId: 'emp-1',
      kind: 'permesso',
      startDate: '2026-03-29',
      endDate: '2026-03-29',
      useTimeSlot: true,
      startTime: '01:00',
      endTime: '04:00',
      editingId: null,
      existingUnavailabilities: [],
      employeeShifts: [],
      loadedRanges: [{ startDate: '2026-03-28', endDate: '2026-03-29' }],
    });
    expect(permSpringDst.durationMinutes).toBe(120);
    expect(permSpringDst.durationLabel).toBe('1 giorno · 2h');

    const permAutumnDst = evaluateUnavailabilityDraft({
      employeeId: 'emp-1',
      kind: 'permesso',
      startDate: '2026-10-25',
      endDate: '2026-10-25',
      useTimeSlot: true,
      startTime: '01:00',
      endTime: '04:00',
      editingId: null,
      existingUnavailabilities: [],
      employeeShifts: [],
      loadedRanges: [{ startDate: '2026-10-24', endDate: '2026-10-25' }],
    });
    expect(permAutumnDst.durationMinutes).toBe(240);
    expect(permAutumnDst.durationLabel).toBe('1 giorno · 4h');
    expect(formatMinutesLabel(90)).toBe('1h 30min');
  });

  it('verifica isDatePeriodCovered con intervalli contigui adiacenti', () => {
    const ranges = [
      { startDate: '2026-12-09', endDate: '2026-12-12' },
      { startDate: '2026-12-13', endDate: '2026-12-15' },
    ];
    expect(isDatePeriodCovered('2026-12-10', '2026-12-15', ranges)).toBe(true);
    expect(isDatePeriodCovered('2026-12-10', '2026-12-16', ranges)).toBe(false);
  });
});

describe('unavailabilityChecks — limite 60 giorni (max 61 giorni di calendario)', () => {
  it('consente diffDaysIso === 60 e blocca diffDaysIso === 61 senza falsi ok', () => {
    // 2026-01-01 -> 2026-03-02 = 60 giorni di differenza (61 giorni di calendario)
    expect(diffDaysIso('2026-01-01', '2026-03-02')).toBe(60);
    const okSpan = evaluateUnavailabilityDraft({
      employeeId: 'emp-1',
      kind: 'ferie',
      startDate: '2026-01-01',
      endDate: '2026-03-02',
      useTimeSlot: false,
      startTime: '09:00',
      endTime: '12:00',
      editingId: null,
      existingUnavailabilities: [],
      employeeShifts: [],
      loadedRanges: [{ startDate: '2025-12-31', endDate: '2026-03-02' }],
    });
    expect(okSpan.severity).toBe('ok');
    expect(okSpan.calendarDays).toBe(61);
    expect(okSpan.issues).toEqual([]);

    // 2026-01-01 -> 2026-03-03 = 61 giorni di differenza (62 giorni di calendario)
    expect(diffDaysIso('2026-01-01', '2026-03-03')).toBe(61);
    const overSpan = evaluateUnavailabilityDraft({
      employeeId: 'emp-1',
      kind: 'ferie',
      startDate: '2026-01-01',
      endDate: '2026-03-03',
      useTimeSlot: false,
      startTime: '09:00',
      endTime: '12:00',
      editingId: null,
      existingUnavailabilities: [
        makeUnavailability({
          id: 'u-ov',
          startDate: '2026-02-01',
          endDate: '2026-02-02',
          status: 'approved',
        }),
      ],
      employeeShifts: [],
      loadedRanges: [{ startDate: '2025-12-31', endDate: '2026-03-03' }],
    });
    expect(overSpan.severity).toBe('danger');
    expect(overSpan.inLoadedWindow).toBe(false);
    expect(overSpan.issues.map((i) => i.code)).toEqual(['OVER_MAX_SPAN', 'UNAVAILABILITY_OVERLAP']);
    expect(overSpan.overlappingRequests.map((u) => u.id)).toEqual(['u-ov']);
  });
});

describe('unavailabilityChecks — sovrapposizioni (UNAVAILABILITY_OVERLAP)', () => {
  it('gestisce intervalli [), editingId, stati pending/approved/rejected e altri dipendenti', () => {
    expect(
      doUnavailabilitiesOverlap(
        { startDate: '2026-12-10', endDate: '2026-12-10', startTime: '09:00', endTime: '12:00' },
        { startDate: '2026-12-10', endDate: '2026-12-10', startTime: '12:00', endTime: '14:00' },
      ),
    ).toBe(false);

    expect(
      doUnavailabilitiesOverlap(
        { startDate: '2026-12-10', endDate: '2026-12-10', startTime: '09:00', endTime: '12:00' },
        { startDate: '2026-12-10', endDate: '2026-12-10', startTime: '11:30', endTime: '14:00' },
      ),
    ).toBe(true);

    const existing = [
      makeUnavailability({
        id: 'u-self',
        startDate: '2026-12-10',
        endDate: '2026-12-10',
        startTime: '09:00',
        endTime: '12:00',
        kind: 'permesso',
        status: 'pending',
      }),
      makeUnavailability({
        id: 'u-adj',
        startDate: '2026-12-10',
        endDate: '2026-12-10',
        startTime: '12:00',
        endTime: '15:00',
        kind: 'permesso',
        status: 'approved',
      }),
      makeUnavailability({
        id: 'u-rej',
        startDate: '2026-12-10',
        endDate: '2026-12-10',
        status: 'rejected',
      }),
      makeUnavailability({
        id: 'u-other-emp',
        employeeId: 'emp-2',
        startDate: '2026-12-10',
        endDate: '2026-12-10',
        status: 'approved',
      }),
      makeUnavailability({
        id: 'u-overlap',
        startDate: '2026-12-10',
        endDate: '2026-12-10',
        startTime: '11:00',
        endTime: '13:00',
        kind: 'permesso',
        status: 'pending',
      }),
    ];

    const res = evaluateUnavailabilityDraft({
      employeeId: 'emp-1',
      kind: 'permesso',
      startDate: '2026-12-10',
      endDate: '2026-12-10',
      useTimeSlot: true,
      startTime: '09:00',
      endTime: '12:00',
      editingId: 'u-self',
      existingUnavailabilities: existing,
      employeeShifts: [],
      loadedRanges: [{ startDate: '2026-12-09', endDate: '2026-12-10' }],
    });

    expect(res.severity).toBe('danger');
    expect(res.issues.map((i) => i.code)).toEqual(['UNAVAILABILITY_OVERLAP']);
    expect(res.overlappingRequests.map((u) => u.id)).toEqual(['u-overlap']);
  });
});

describe('unavailabilityChecks — conflitti turni (SHIFTS_EXIST_IN_PERIOD)', () => {
  it('include notturno precedente 22:00-06:00 ed esclude 16:00-00:00, con severita warn', () => {
    const prevNight = makeShift('sh-night', 'emp-1', '2026-12-09', '22:00', '06:00');
    const prevEndMidnight = makeShift('sh-midnight', 'emp-1', '2026-12-09', '16:00', '00:00');
    const sameDay = makeShift('sh-day', 'emp-1', '2026-12-10', '08:00', '16:00');
    const otherEmployee = makeShift('sh-emp2', 'emp-2', '2026-12-10', '08:00', '16:00');

    const conflicts = findConflictingShiftsForUnavailability(
      {
        employeeId: 'emp-1',
        startDate: '2026-12-10',
        endDate: '2026-12-10',
        startTime: null,
        endTime: null,
      },
      [sameDay, prevNight, prevEndMidnight, otherEmployee],
    );
    expect(conflicts.map((s) => s.id)).toEqual(['sh-night', 'sh-day']);

    const draftWithShifts = evaluateUnavailabilityDraft({
      employeeId: 'emp-1',
      kind: 'ferie',
      startDate: '2026-12-10',
      endDate: '2026-12-10',
      useTimeSlot: false,
      startTime: '09:00',
      endTime: '12:00',
      editingId: null,
      existingUnavailabilities: [],
      employeeShifts: [prevEndMidnight, prevNight],
      loadedRanges: [{ startDate: '2026-12-09', endDate: '2026-12-10' }],
    });
    expect(draftWithShifts.severity).toBe('warn');
    expect(draftWithShifts.inLoadedWindow).toBe(true);
    expect(draftWithShifts.issues.map((i) => i.code)).toEqual(['SHIFTS_EXIST_IN_PERIOD']);
    expect(draftWithShifts.conflictingShifts.map((s) => s.id)).toEqual(['sh-night']);
  });
});

describe('unavailabilityChecks — priorita severita e stati asincroni / input invalidi', () => {
  it('rispetta danger > warn > info > ok e gestisce loading, fetchError e input invalido', () => {
    const overlapAndShift = evaluateUnavailabilityDraft({
      employeeId: 'emp-1',
      kind: 'ferie',
      startDate: '2026-12-10',
      endDate: '2026-12-10',
      useTimeSlot: false,
      startTime: '09:00',
      endTime: '12:00',
      editingId: null,
      existingUnavailabilities: [makeUnavailability({ id: 'u-1', status: 'approved' })],
      employeeShifts: [makeShift('sh-1', 'emp-1', '2026-12-10', '08:00', '16:00')],
      loadedRanges: [{ startDate: '2026-12-09', endDate: '2026-12-10' }],
    });
    expect(overlapAndShift.severity).toBe('danger');
    expect(overlapAndShift.issues.map((i) => i.code)).toEqual([
      'UNAVAILABILITY_OVERLAP',
      'SHIFTS_EXIST_IN_PERIOD',
    ]);

    const loadingState = evaluateUnavailabilityDraft({
      employeeId: 'emp-1',
      kind: 'ferie',
      startDate: '2026-12-10',
      endDate: '2026-12-10',
      useTimeSlot: false,
      startTime: '09:00',
      endTime: '12:00',
      editingId: null,
      existingUnavailabilities: [],
      employeeShifts: [],
      loadedRanges: [],
      shiftsLoading: true,
    });
    expect(loadingState.severity).toBe('info');
    expect(loadingState.inLoadedWindow).toBe(false);
    expect(loadingState.issues.map((i) => i.code)).toEqual(['LOADING_SHIFTS']);

    const errorState = evaluateUnavailabilityDraft({
      employeeId: 'emp-1',
      kind: 'ferie',
      startDate: '2026-12-10',
      endDate: '2026-12-10',
      useTimeSlot: false,
      startTime: '09:00',
      endTime: '12:00',
      editingId: null,
      existingUnavailabilities: [],
      employeeShifts: [],
      loadedRanges: [{ startDate: '2026-12-09', endDate: '2026-12-10' }],
      shiftsFetchError: true,
    });
    expect(errorState.severity).toBe('info');
    expect(errorState.inLoadedWindow).toBe(false);
    expect(errorState.issues.map((i) => i.code)).toEqual(['OUT_OF_PREVIEW_WINDOW']);

    const invalidCalendarDate = evaluateUnavailabilityDraft({
      employeeId: 'emp-1',
      kind: 'ferie',
      startDate: '2026-02-30',
      endDate: '2026-03-01',
      useTimeSlot: false,
      startTime: '09:00',
      endTime: '12:00',
      editingId: null,
      existingUnavailabilities: [makeUnavailability({ id: 'u-1', status: 'approved' })],
      employeeShifts: [],
      loadedRanges: [{ startDate: '2026-02-01', endDate: '2026-03-10' }],
    });
    expect(invalidCalendarDate.severity).toBe('info');
    expect(invalidCalendarDate.inLoadedWindow).toBe(false);
    expect(invalidCalendarDate.overlappingRequests).toEqual([]);
    expect(invalidCalendarDate.conflictingShifts).toEqual([]);
    expect(invalidCalendarDate.issues.map((i) => i.code)).toEqual(['INVALID_INPUT']);
  });
});
