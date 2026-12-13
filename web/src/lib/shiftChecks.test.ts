import { describe, expect, it } from 'vitest';
import { computeShiftBoundsIso } from './dates';
import { evaluateShiftDraft } from './shiftChecks';
import type { Profile, Shift, Unavailability } from '../types/domain';

function makeEmployee(overrides: Partial<Profile> = {}): Profile {
  return {
    id: 'emp-1',
    fullName: 'Mario Rossi',
    email: 'mario@example.com',
    appRole: 'employee',
    jobRole: 'Cassa',
    departmentId: 'dept-1',
    contractWeeklyHours: 40,
    maxWeeklyHours: 48,
    minRestHours: 11,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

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
    id: 'unavail-1',
    employeeId: 'emp-1',
    startDate: '2026-12-09',
    endDate: '2026-12-09',
    startTime: null,
    endTime: null,
    kind: 'ferie',
    reason: null,
    status: 'approved',
    reviewedBy: 'mgr-1',
    reviewedAt: '2026-12-01T10:00:00.000Z',
    reviewNote: null,
    createdAt: '2026-12-01T09:00:00.000Z',
    ...overrides,
  };
}

describe('evaluateShiftDraft', () => {
  const loadedWeekMonday = '2026-12-07';

  it('restituisce ok quando il turno rispetta contratto, riposo e non ha conflitti', () => {
    const employee = makeEmployee({ contractWeeklyHours: 40, maxWeeklyHours: 48 });
    const shifts = [
      makeShift('s1', 'emp-1', '2026-12-07', '08:00', '16:00'),
      makeShift('s2', 'emp-1', '2026-12-08', '08:00', '16:00'),
    ];

    const res = evaluateShiftDraft({
      employee,
      dateIso: '2026-12-09',
      startTime: '08:00',
      endTime: '16:00',
      editingShiftId: null,
      shifts,
      approvedUnavailabilities: [],
      loadedWeekMonday,
    });

    expect(res.severity).toBe('ok');
    expect(res.inLoadedWeek).toBe(true);
    expect(res.draftDurationHours).toBe(8);
    expect(res.currentWeekHours).toBe(16);
    expect(res.projectedWeekHours).toBe(24);
    expect(res.issues).toEqual([]);
  });

  it('restituisce warn OVER_CONTRACT quando supera contractWeeklyHours restando entro maxWeeklyHours', () => {
    const employee = makeEmployee({ contractWeeklyHours: 20, maxWeeklyHours: 30 });
    const shifts = [
      makeShift('s1', 'emp-1', '2026-12-07', '08:00', '16:00'),
      makeShift('s2', 'emp-1', '2026-12-08', '08:00', '16:00'),
    ];

    const res = evaluateShiftDraft({
      employee,
      dateIso: '2026-12-09',
      startTime: '08:00',
      endTime: '14:00',
      editingShiftId: null,
      shifts,
      approvedUnavailabilities: [],
      loadedWeekMonday,
    });

    expect(res.severity).toBe('warn');
    expect(res.currentWeekHours).toBe(16);
    expect(res.projectedWeekHours).toBe(22);
    expect(res.issues.map((i) => i.code)).toEqual(['OVER_CONTRACT']);
  });

  it('restituisce danger WEEKLY_HOURS_EXCEEDED quando supera maxWeeklyHours', () => {
    const employee = makeEmployee({ contractWeeklyHours: 40, maxWeeklyHours: 48 });
    const shifts = [
      makeShift('s1', 'emp-1', '2026-12-07', '08:00', '16:00'),
      makeShift('s2', 'emp-1', '2026-12-08', '08:00', '16:00'),
      makeShift('s3', 'emp-1', '2026-12-09', '08:00', '16:00'),
      makeShift('s4', 'emp-1', '2026-12-10', '08:00', '16:00'),
      makeShift('s5', 'emp-1', '2026-12-11', '08:00', '16:00'),
    ];

    const res = evaluateShiftDraft({
      employee,
      dateIso: '2026-12-12',
      startTime: '08:00',
      endTime: '17:00',
      editingShiftId: null,
      shifts,
      approvedUnavailabilities: [],
      loadedWeekMonday,
    });

    expect(res.severity).toBe('danger');
    expect(res.currentWeekHours).toBe(40);
    expect(res.projectedWeekHours).toBe(49);
    expect(res.issues.map((i) => i.code)).toEqual(['WEEKLY_HOURS_EXCEEDED']);
  });

  it('rileva OVERLAP con intervallo semi-aperto [) e distingue adiacenza esatta come REST_VIOLATION', () => {
    const employee = makeEmployee();
    const shifts = [makeShift('s1', 'emp-1', '2026-12-09', '08:00', '16:00')];

    const overlapping = evaluateShiftDraft({
      employee,
      dateIso: '2026-12-09',
      startTime: '15:59',
      endTime: '22:00',
      editingShiftId: null,
      shifts,
      approvedUnavailabilities: [],
      loadedWeekMonday,
    });
    expect(overlapping.severity).toBe('danger');
    expect(overlapping.issues.map((i) => i.code)).toContain('OVERLAP');
    expect(overlapping.issues.map((i) => i.code)).not.toContain('REST_VIOLATION');

    const adjacent = evaluateShiftDraft({
      employee,
      dateIso: '2026-12-09',
      startTime: '16:00',
      endTime: '22:00',
      editingShiftId: null,
      shifts,
      approvedUnavailabilities: [],
      loadedWeekMonday,
    });
    expect(adjacent.severity).toBe('danger');
    expect(adjacent.issues.map((i) => i.code)).not.toContain('OVERLAP');
    expect(adjacent.issues.map((i) => i.code)).toContain('REST_VIOLATION');
  });

  it('verifica il riposo minimo custom (12h), il margine domenica/lunedi e il limite esatto >= minRestHours', () => {
    const employee = makeEmployee({ minRestHours: 12 });
    const sundayNightPrevWeek = makeShift('s-prev', 'emp-1', '2026-12-06', '22:00', '06:00');
    const mondayNight = makeShift('s-next', 'emp-1', '2026-12-07', '22:00', '06:00');

    // Lunedi 17:00 -> 11h dopo 06:00 (< 12h minRestHours) -> REST_VIOLATION
    const tooEarlyAfterPrev = evaluateShiftDraft({
      employee,
      dateIso: '2026-12-07',
      startTime: '17:00',
      endTime: '21:00',
      editingShiftId: null,
      shifts: [sundayNightPrevWeek],
      approvedUnavailabilities: [],
      loadedWeekMonday,
    });
    expect(tooEarlyAfterPrev.severity).toBe('danger');
    expect(tooEarlyAfterPrev.issues.map((i) => i.code)).toEqual(['REST_VIOLATION']);
    expect(tooEarlyAfterPrev.issues[0]?.message).toContain('11h');
    expect(tooEarlyAfterPrev.issues[0]?.message).toContain('12h');

    // Lunedi 18:00 -> esattamente 12h dopo 06:00 -> ok
    const exactMinAfterPrev = evaluateShiftDraft({
      employee,
      dateIso: '2026-12-07',
      startTime: '18:00',
      endTime: '22:00',
      editingShiftId: null,
      shifts: [sundayNightPrevWeek],
      approvedUnavailabilities: [],
      loadedWeekMonday,
    });
    expect(exactMinAfterPrev.severity).toBe('ok');

    // Lunedi 08:00–10:00 esattamente 12h prima di 22:00 -> ok; 08:00–11:00 (11h prima) -> REST_VIOLATION
    const exactMinBeforeNext = evaluateShiftDraft({
      employee,
      dateIso: '2026-12-07',
      startTime: '08:00',
      endTime: '10:00',
      editingShiftId: null,
      shifts: [mondayNight],
      approvedUnavailabilities: [],
      loadedWeekMonday,
    });
    expect(exactMinBeforeNext.severity).toBe('ok');

    const tooCloseBeforeNext = evaluateShiftDraft({
      employee,
      dateIso: '2026-12-07',
      startTime: '08:00',
      endTime: '11:00',
      editingShiftId: null,
      shifts: [mondayNight],
      approvedUnavailabilities: [],
      loadedWeekMonday,
    });
    expect(tooCloseBeforeNext.severity).toBe('danger');
    expect(tooCloseBeforeNext.issues.map((i) => i.code)).toEqual(['REST_VIOLATION']);
  });

  it('contabilizza il turno notturno 22:00-06:00 nella settimana di startsAt e controlla assenze su entrambi i giorni', () => {
    const employee = makeEmployee();
    // Domenica 2026-12-13 22:00 -> Lunedi 2026-12-14 06:00
    const nextMondayHoliday = makeUnavailability({
      startDate: '2026-12-14',
      endDate: '2026-12-14',
      kind: 'ferie',
    });

    const withHolidayConflict = evaluateShiftDraft({
      employee,
      dateIso: '2026-12-13',
      startTime: '22:00',
      endTime: '06:00',
      editingShiftId: null,
      shifts: [],
      approvedUnavailabilities: [nextMondayHoliday],
      loadedWeekMonday,
    });

    expect(withHolidayConflict.severity).toBe('danger');
    expect(withHolidayConflict.draftDurationHours).toBe(8);
    expect(withHolidayConflict.projectedWeekHours).toBe(8);
    expect(withHolidayConflict.issues.map((i) => i.code)).toEqual(['UNAVAILABILITY_CONFLICT']);

    // Turno notturno domenica precedente non entra nel monte ore della settimana corrente
    const prevSundayNight = makeShift('s-prev', 'emp-1', '2026-12-06', '22:00', '06:00');
    const currentWeekCheck = evaluateShiftDraft({
      employee,
      dateIso: '2026-12-13',
      startTime: '22:00',
      endTime: '06:00',
      editingShiftId: null,
      shifts: [prevSundayNight],
      approvedUnavailabilities: [],
      loadedWeekMonday,
    });
    expect(currentWeekCheck.severity).toBe('ok');
    expect(currentWeekCheck.currentWeekHours).toBe(0);
    expect(currentWeekCheck.projectedWeekHours).toBe(8);
  });

  it('non segnala falso conflitto per turno 16:00-00:00 prima di un giorno di ferie (endsMs - 1)', () => {
    const employee = makeEmployee();
    const holidayNextDay = makeUnavailability({
      startDate: '2026-12-10',
      endDate: '2026-12-10',
      kind: 'ferie',
    });

    const res = evaluateShiftDraft({
      employee,
      dateIso: '2026-12-09',
      startTime: '16:00',
      endTime: '00:00',
      editingShiftId: null,
      shifts: [],
      approvedUnavailabilities: [holidayNextDay],
      loadedWeekMonday,
    });

    expect(res.severity).toBe('ok');
    expect(res.draftDurationHours).toBe(8);
    expect(res.issues).toEqual([]);
  });

  it('gestisce correttamente i permessi orari (blocca 10:00-14:00, consente 14:00-22:00 con permesso 09:00-12:00)', () => {
    const employee = makeEmployee();
    const hourlyPerm = makeUnavailability({
      kind: 'permesso',
      startDate: '2026-12-09',
      endDate: '2026-12-09',
      startTime: '09:00',
      endTime: '12:00',
    });

    const blocked = evaluateShiftDraft({
      employee,
      dateIso: '2026-12-09',
      startTime: '10:00',
      endTime: '14:00',
      editingShiftId: null,
      shifts: [],
      approvedUnavailabilities: [hourlyPerm],
      loadedWeekMonday,
    });
    expect(blocked.severity).toBe('danger');
    expect(blocked.issues.map((i) => i.code)).toEqual(['UNAVAILABILITY_CONFLICT']);

    const allowed = evaluateShiftDraft({
      employee,
      dateIso: '2026-12-09',
      startTime: '14:00',
      endTime: '22:00',
      editingShiftId: null,
      shifts: [],
      approvedUnavailabilities: [hourlyPerm],
      loadedWeekMonday,
    });
    expect(allowed.severity).toBe('ok');
    expect(allowed.issues).toEqual([]);
  });

  it('esclude editingShiftId dai controlli e supporta la riassegnazione ad altro dipendente', () => {
    const emp1 = makeEmployee({ id: 'emp-1' });
    const emp2 = makeEmployee({ id: 'emp-2', fullName: 'Laura Bianchi' });
    const existing = makeShift('s-edit', 'emp-1', '2026-12-09', '08:00', '16:00');
    const emp2OtherShift = makeShift('s-other', 'emp-2', '2026-12-08', '08:00', '16:00');

    // Modifica sullo stesso dipendente: s-edit non fa overlap su se stesso e non raddoppia le ore
    const sameEmpEdit = evaluateShiftDraft({
      employee: emp1,
      dateIso: '2026-12-09',
      startTime: '09:00',
      endTime: '17:00',
      editingShiftId: 's-edit',
      shifts: [existing, emp2OtherShift],
      approvedUnavailabilities: [],
      loadedWeekMonday,
    });
    expect(sameEmpEdit.severity).toBe('ok');
    expect(sameEmpEdit.currentWeekHours).toBe(0);
    expect(sameEmpEdit.projectedWeekHours).toBe(8);

    // Riassegnazione a emp-2: s-edit viene escluso comunque e vengono contate solo le ore di emp-2
    const reassignedEdit = evaluateShiftDraft({
      employee: emp2,
      dateIso: '2026-12-09',
      startTime: '08:00',
      endTime: '16:00',
      editingShiftId: 's-edit',
      shifts: [existing, emp2OtherShift],
      approvedUnavailabilities: [],
      loadedWeekMonday,
    });
    expect(reassignedEdit.severity).toBe('ok');
    expect(reassignedEdit.currentWeekHours).toBe(8);
    expect(reassignedEdit.projectedWeekHours).toBe(16);
  });

  it('calcola correttamente la durata 22:00-06:00 nei cambi ora legale DST primavera (7h) e autunno (9h)', () => {
    const employee = makeEmployee();

    // Primavera 2026 (29 marzo): 22:00 CET -> 06:00 CEST = 7h
    const springDst = evaluateShiftDraft({
      employee,
      dateIso: '2026-03-28',
      startTime: '22:00',
      endTime: '06:00',
      editingShiftId: null,
      shifts: [],
      approvedUnavailabilities: [],
      loadedWeekMonday: '2026-03-23',
    });
    expect(springDst.severity).toBe('ok');
    expect(springDst.draftDurationHours).toBe(7);

    // Autunno 2026 (25 ottobre): 22:00 CEST -> 06:00 CET = 9h
    const autumnDst = evaluateShiftDraft({
      employee,
      dateIso: '2026-10-24',
      startTime: '22:00',
      endTime: '06:00',
      editingShiftId: null,
      shifts: [],
      approvedUnavailabilities: [],
      loadedWeekMonday: '2026-10-19',
    });
    expect(autumnDst.severity).toBe('ok');
    expect(autumnDst.draftDurationHours).toBe(9);
  });

  it('segnala OUT_OF_LOADED_WEEK con severity info se la data e fuori dalla settimana caricata', () => {
    const employee = makeEmployee();
    const res = evaluateShiftDraft({
      employee,
      dateIso: '2026-12-14',
      startTime: '08:00',
      endTime: '16:00',
      editingShiftId: null,
      shifts: [],
      approvedUnavailabilities: [],
      loadedWeekMonday,
    });

    expect(res.severity).toBe('info');
    expect(res.inLoadedWeek).toBe(false);
    expect(res.draftDurationHours).toBe(8);
    expect(res.issues.map((i) => i.code)).toEqual(['OUT_OF_LOADED_WEEK']);
  });

  it('gestisce input malformati o vuoti (INVALID_INPUT) e durata > 13h (INVALID_DURATION)', () => {
    const employee = makeEmployee();

    const emptyTime = evaluateShiftDraft({
      employee,
      dateIso: '2026-12-09',
      startTime: '',
      endTime: '16:00',
      editingShiftId: null,
      shifts: [],
      approvedUnavailabilities: [],
      loadedWeekMonday,
    });
    expect(emptyTime.severity).toBe('info');
    expect(emptyTime.issues.map((i) => i.code)).toEqual(['INVALID_INPUT']);

    const invalidCalendarDate = evaluateShiftDraft({
      employee,
      dateIso: '2026-02-30',
      startTime: '08:00',
      endTime: '16:00',
      editingShiftId: null,
      shifts: [],
      approvedUnavailabilities: [],
      loadedWeekMonday,
    });
    expect(invalidCalendarDate.severity).toBe('info');
    expect(invalidCalendarDate.issues.map((i) => i.code)).toEqual(['INVALID_INPUT']);

    const overMaxDuration = evaluateShiftDraft({
      employee,
      dateIso: '2026-12-09',
      startTime: '08:00',
      endTime: '22:00',
      editingShiftId: null,
      shifts: [],
      approvedUnavailabilities: [],
      loadedWeekMonday,
    });
    expect(overMaxDuration.severity).toBe('danger');
    expect(overMaxDuration.draftDurationHours).toBe(14);
    expect(overMaxDuration.issues.map((i) => i.code)).toEqual(['INVALID_DURATION']);
  });

  it('segnala EMPLOYEE_UNAVAILABLE se il dipendente manca o non e attivo', () => {
    const inactive = makeEmployee({ isActive: false });
    const res = evaluateShiftDraft({
      employee: inactive,
      dateIso: '2026-12-09',
      startTime: '08:00',
      endTime: '16:00',
      editingShiftId: null,
      shifts: [],
      approvedUnavailabilities: [],
      loadedWeekMonday,
    });

    expect(res.severity).toBe('danger');
    expect(res.issues.map((i) => i.code)).toEqual(['EMPLOYEE_UNAVAILABLE']);
  });
});
