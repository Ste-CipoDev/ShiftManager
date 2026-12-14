import { describe, expect, it } from 'vitest';
import { computeShiftBoundsIso } from './dates';
import {
  evaluateColleagueSwapPreview,
  evaluateIncomingSwapForEmployee,
} from './swapChecks';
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

describe('evaluateIncomingSwapForEmployee', () => {
  const nowMs = Date.parse('2026-12-07T06:00:00.000Z');
  const week1 = '2026-12-07';
  const week2 = '2026-12-14';

  it('valuta bacheca aperta / cessione senza outgoingShift (ok, OVER_CONTRACT, WEEKLY_HOURS_EXCEEDED)', () => {
    const employee = makeEmployee({ contractWeeklyHours: 20, maxWeeklyHours: 28 });
    const existing = [
      makeShift('e1', 'emp-1', '2026-12-07', '08:00', '16:00'),
      makeShift('e2', 'emp-1', '2026-12-08', '08:00', '16:00'),
    ];

    const okSwap = evaluateIncomingSwapForEmployee({
      employee,
      incomingShift: makeShift('inc-ok', 'emp-2', '2026-12-09', '08:00', '12:00'),
      outgoingShift: null,
      employeeShifts: existing,
      approvedUnavailabilities: [],
      loadedWeekMondays: [week1],
      nowMs,
    });
    expect(okSwap.severity).toBe('ok');
    expect(okSwap.isOneToOne).toBe(false);
    expect(okSwap.incomingHours).toBe(4);
    expect(okSwap.outgoingHours).toBeNull();
    expect(okSwap.targetWeekBeforeHours).toBe(16);
    expect(okSwap.targetWeekAfterHours).toBe(20);
    expect(okSwap.targetWeekDeltaHours).toBe(4);

    const warnSwap = evaluateIncomingSwapForEmployee({
      employee,
      incomingShift: makeShift('inc-warn', 'emp-2', '2026-12-09', '08:00', '16:00'),
      outgoingShift: undefined,
      employeeShifts: existing,
      approvedUnavailabilities: [],
      loadedWeekMondays: [week1],
      nowMs,
    });
    expect(warnSwap.severity).toBe('warn');
    expect(warnSwap.targetWeekAfterHours).toBe(24);
    expect(warnSwap.issues.map((i) => i.code)).toEqual(['OVER_CONTRACT']);

    const dangerSwap = evaluateIncomingSwapForEmployee({
      employee,
      incomingShift: makeShift('inc-danger', 'emp-2', '2026-12-09', '08:00', '21:00'),
      outgoingShift: null,
      employeeShifts: existing,
      approvedUnavailabilities: [],
      loadedWeekMondays: [week1],
      nowMs,
    });
    expect(dangerSwap.severity).toBe('danger');
    expect(dangerSwap.targetWeekAfterHours).toBe(29);
    expect(dangerSwap.issues.map((i) => i.code)).toEqual(['WEEKLY_HOURS_EXCEEDED']);
  });

  it('gestisce scambio 1:1 nella stessa settimana escludendo outgoingShift da overlap, riposo e monte ore', () => {
    const employee = makeEmployee({ contractWeeklyHours: 16, maxWeeklyHours: 20 });
    // outgoingShift e il mercoledi 08:00-16:00 (8h); viene scambiato con un turno sovrapposto 09:00-19:00 (10h)
    const outgoing = makeShift('out-1', 'emp-1', '2026-12-09', '08:00', '16:00');
    const other = makeShift('e1', 'emp-1', '2026-12-07', '08:00', '16:00');
    const incoming = makeShift('inc-1', 'emp-2', '2026-12-09', '09:00', '19:00');

    const res = evaluateIncomingSwapForEmployee({
      employee,
      incomingShift: incoming,
      outgoingShift: outgoing,
      employeeShifts: [other, outgoing],
      approvedUnavailabilities: [],
      loadedWeekMondays: [week1],
      nowMs,
    });

    expect(res.isOneToOne).toBe(true);
    expect(res.sameWeek).toBe(true);
    expect(res.severity).toBe('warn'); // 18h > 16h contratto ma <= 20h max, nessun overlap su out-1
    expect(res.incomingHours).toBe(10);
    expect(res.outgoingHours).toBe(8);
    expect(res.targetWeekBeforeHours).toBe(16);
    expect(res.targetWeekAfterHours).toBe(18);
    expect(res.targetWeekDeltaHours).toBe(2);
    expect(res.outgoingWeekBeforeHours).toBeNull();
    expect(res.issues.map((i) => i.code)).toEqual(['OVER_CONTRACT']);
  });

  it('gestisce scambio 1:1 su settimane diverse, verifica riposo domenica-lunedi e calcola metriche di entrambe le settimane', () => {
    const employee = makeEmployee({ contractWeeklyHours: 40, maxWeeklyHours: 48, minRestHours: 11 });
    // Week 1: domenica 2026-12-13 14:00-22:00 (8h) e ceduto? No, ceduto mercoledi week1, mentre domenica rimane!
    const sundayShift = makeShift('sun-1', 'emp-1', '2026-12-13', '14:00', '22:00');
    const wedOutgoing = makeShift('wed-out', 'emp-1', '2026-12-09', '08:00', '16:00');
    // Week 2: lunedi 2026-12-14 07:00-13:00 (solo 9h di riposo dopo domenica 22:00)
    const mondayIncoming = makeShift('mon-inc', 'emp-2', '2026-12-14', '07:00', '13:00');
    const week2Existing = makeShift('w2-e1', 'emp-1', '2026-12-16', '08:00', '16:00');

    const res = evaluateIncomingSwapForEmployee({
      employee,
      incomingShift: mondayIncoming,
      outgoingShift: wedOutgoing,
      employeeShifts: [wedOutgoing, sundayShift, week2Existing],
      approvedUnavailabilities: [],
      loadedWeekMondays: [week1, week2],
      nowMs,
    });

    expect(res.isOneToOne).toBe(true);
    expect(res.sameWeek).toBe(false);
    expect(res.severity).toBe('danger');
    expect(res.issues.map((i) => i.code)).toContain('REST_VIOLATION');
    expect(res.issues[0]?.message).toContain('9h');
    expect(res.targetWeekMonday).toBe(week2);
    expect(res.targetWeekBeforeHours).toBe(8);
    expect(res.targetWeekAfterHours).toBe(14);
    expect(res.targetWeekDeltaHours).toBe(6);
    expect(res.outgoingWeekMonday).toBe(week1);
    expect(res.outgoingWeekBeforeHours).toBe(16);
    expect(res.outgoingWeekAfterHours).toBe(8);
    expect(res.outgoingWeekDeltaHours).toBe(-8);

    // Se outgoingWeekMonday non e caricata, outgoingWeekBefore/After/Delta restano null
    const withoutOutgoingWeek = evaluateIncomingSwapForEmployee({
      employee,
      incomingShift: mondayIncoming,
      outgoingShift: wedOutgoing,
      employeeShifts: [wedOutgoing, sundayShift, week2Existing],
      approvedUnavailabilities: [],
      loadedWeekMondays: [week2],
      nowMs,
    });
    expect(withoutOutgoingWeek.outgoingWeekBeforeHours).toBeNull();
    expect(withoutOutgoingWeek.outgoingWeekAfterHours).toBeNull();
    expect(withoutOutgoingWeek.outgoingWeekDeltaHours).toBeNull();
  });

  it('rispetta minRestHours custom (12h)', () => {
    const employee = makeEmployee({ minRestHours: 12 });
    const prev = makeShift('p1', 'emp-1', '2026-12-08', '10:00', '18:00');
    // 05:00 del giorno dopo -> 11h di riposo (< 12h)
    const incomingTooEarly = makeShift('i1', 'emp-2', '2026-12-09', '05:00', '13:00');

    const res = evaluateIncomingSwapForEmployee({
      employee,
      incomingShift: incomingTooEarly,
      outgoingShift: null,
      employeeShifts: [prev],
      approvedUnavailabilities: [],
      loadedWeekMondays: [week1],
      nowMs,
    });
    expect(res.severity).toBe('danger');
    expect(res.issues.map((i) => i.code)).toEqual(['REST_VIOLATION']);
    expect(res.issues[0]?.message).toContain('12h');
  });

  it('contabilizza notturno domenicale nella settimana di startsAt e verifica assenze su giorno di fine', () => {
    const employee = makeEmployee();
    const sundayNight = makeShift('sn', 'emp-2', '2026-12-13', '22:00', '06:00');
    const nextMondayHoliday = makeUnavailability({
      startDate: '2026-12-14',
      endDate: '2026-12-14',
      kind: 'ferie',
    });

    const res = evaluateIncomingSwapForEmployee({
      employee,
      incomingShift: sundayNight,
      outgoingShift: null,
      employeeShifts: [],
      approvedUnavailabilities: [nextMondayHoliday],
      loadedWeekMondays: [week1],
      nowMs,
    });
    expect(res.severity).toBe('danger');
    expect(res.targetWeekMonday).toBe(week1);
    expect(res.incomingHours).toBe(8);
    expect(res.issues.map((i) => i.code)).toEqual(['UNAVAILABILITY_CONFLICT']);
  });

  it('non segnala falso conflitto per 16:00-00:00 prima di ferie (endsMs - 1)', () => {
    const employee = makeEmployee();
    const eveningShift = makeShift('ev', 'emp-2', '2026-12-09', '16:00', '00:00');
    const nextDayHoliday = makeUnavailability({
      startDate: '2026-12-10',
      endDate: '2026-12-10',
      kind: 'ferie',
    });

    const res = evaluateIncomingSwapForEmployee({
      employee,
      incomingShift: eveningShift,
      outgoingShift: null,
      employeeShifts: [],
      approvedUnavailabilities: [nextDayHoliday],
      loadedWeekMondays: [week1],
      nowMs,
    });
    expect(res.severity).toBe('ok');
    expect(res.incomingHours).toBe(8);
    expect(res.issues).toEqual([]);
  });

  it('gestisce permessi orari TIME (blocca sovrapposto, consente non sovrapposto)', () => {
    const employee = makeEmployee();
    const perm = makeUnavailability({
      kind: 'permesso',
      startDate: '2026-12-09',
      endDate: '2026-12-09',
      startTime: '09:00',
      endTime: '12:00',
    });

    const blocked = evaluateIncomingSwapForEmployee({
      employee,
      incomingShift: makeShift('s-block', 'emp-2', '2026-12-09', '10:00', '14:00'),
      outgoingShift: null,
      employeeShifts: [],
      approvedUnavailabilities: [perm],
      loadedWeekMondays: [week1],
      nowMs,
    });
    expect(blocked.severity).toBe('danger');
    expect(blocked.issues.map((i) => i.code)).toEqual(['UNAVAILABILITY_CONFLICT']);

    const allowed = evaluateIncomingSwapForEmployee({
      employee,
      incomingShift: makeShift('s-ok', 'emp-2', '2026-12-09', '14:00', '22:00'),
      outgoingShift: null,
      employeeShifts: [],
      approvedUnavailabilities: [perm],
      loadedWeekMondays: [week1],
      nowMs,
    });
    expect(allowed.severity).toBe('ok');
    expect(allowed.issues).toEqual([]);
  });

  it('restituisce info per turno passato, fuori finestra o dati mancanti e danger per profilo inattivo', () => {
    const employee = makeEmployee();

    const missing = evaluateIncomingSwapForEmployee({
      employee,
      incomingShift: undefined,
      outgoingShift: null,
      employeeShifts: [],
      approvedUnavailabilities: [],
      loadedWeekMondays: [week1],
      nowMs,
    });
    expect(missing.severity).toBe('info');
    expect(missing.issues[0]?.message).toBe('Dati del turno non disponibili per la verifica.');

    const invalidTs = evaluateIncomingSwapForEmployee({
      employee,
      incomingShift: {
        ...makeShift('bad', 'emp-2', '2026-12-09', '08:00', '16:00'),
        startsAt: 'not-a-date',
      },
      outgoingShift: null,
      employeeShifts: [],
      approvedUnavailabilities: [],
      loadedWeekMondays: [week1],
      nowMs,
    });
    expect(invalidTs.severity).toBe('info');
    expect(invalidTs.issues[0]?.message).toBe('Dati del turno non disponibili per la verifica.');

    const inactive = evaluateIncomingSwapForEmployee({
      employee: makeEmployee({ isActive: false }),
      incomingShift: makeShift('s1', 'emp-2', '2026-12-09', '08:00', '16:00'),
      outgoingShift: null,
      employeeShifts: [],
      approvedUnavailabilities: [],
      loadedWeekMondays: [week1],
      nowMs,
    });
    expect(inactive.severity).toBe('danger');
    expect(inactive.issues[0]?.message).toBe('Profilo non attivo.');

    const past = evaluateIncomingSwapForEmployee({
      employee,
      incomingShift: makeShift('s-past', 'emp-2', '2026-12-06', '08:00', '16:00'),
      outgoingShift: null,
      employeeShifts: [],
      approvedUnavailabilities: [],
      loadedWeekMondays: ['2026-11-30', week1],
      nowMs,
    });
    expect(past.severity).toBe('info');
    expect(past.issues[0]?.message).toBe(
      'Turno già iniziato o trascorso: verifica non applicabile.',
    );

    const outOfWindow = evaluateIncomingSwapForEmployee({
      employee,
      incomingShift: makeShift('s-far', 'emp-2', '2026-12-22', '08:00', '16:00'),
      outgoingShift: null,
      employeeShifts: [],
      approvedUnavailabilities: [],
      loadedWeekMondays: [week1],
      nowMs,
    });
    expect(outOfWindow.severity).toBe('info');
    expect(outOfWindow.incomingHours).toBe(8);
    expect(outOfWindow.issues[0]?.message).toBe(
      'Turno fuori dalla finestra di anteprima: verifica completa al salvataggio/approvazione.',
    );
  });
});

describe('evaluateColleagueSwapPreview', () => {
  const week1 = '2026-12-07';

  it('rileva overlap (danger), riposo < 11h (warn), esclude il turno ceduto dal collega e tutela la privacy RLS', () => {
    const offered = makeShift('offer-1', 'emp-1', '2026-12-09', '08:00', '16:00');
    const colSameTime = makeShift('col-same', 'emp-2', '2026-12-09', '10:00', '18:00');
    const colPrevClose = makeShift('col-prev', 'emp-2', '2026-12-08', '14:00', '22:00'); // 10h prima

    // Overlap certo -> danger
    const overlapPreview = evaluateColleagueSwapPreview({
      offeredShift: offered,
      colleagueId: 'emp-2',
      colleagueName: 'Laura Bianchi',
      excludedColleagueShiftId: null,
      teamShifts: [colSameTime],
      loadedWeekMondays: [week1],
    });
    expect(overlapPreview.severity).toBe('danger');
    expect(overlapPreview.issues.map((i) => i.code)).toEqual(['COLLEAGUE_OVERLAP']);
    expect(overlapPreview.issues[0]?.message).toContain('Laura Bianchi');
    expect(overlapPreview.privacyNote).toContain('RLS');

    // Escludendo colSameTime (scambio 1:1), nessun overlap; se ha turno precedente alle 22:00 -> warn < 11h
    const restWarnPreview = evaluateColleagueSwapPreview({
      offeredShift: offered,
      colleagueId: 'emp-2',
      colleagueName: 'Laura Bianchi',
      excludedColleagueShiftId: 'col-same',
      teamShifts: [colSameTime, colPrevClose],
      loadedWeekMondays: [week1],
    });
    expect(restWarnPreview.severity).toBe('warn');
    expect(restWarnPreview.issues.map((i) => i.code)).toEqual(['COLLEAGUE_REST_LT_11H']);
    expect(restWarnPreview.issues[0]?.message).toContain('10h');

    // Fuori finestra caricata -> nota info limitata alla finestra
    const outWindowPreview = evaluateColleagueSwapPreview({
      offeredShift: offered,
      colleagueId: 'emp-2',
      colleagueName: 'Laura Bianchi',
      excludedColleagueShiftId: 'col-same',
      teamShifts: [colSameTime],
      loadedWeekMondays: ['2026-12-14'],
    });
    expect(outWindowPreview.severity).toBe('info');
    expect(outWindowPreview.inLoadedWindow).toBe(false);
    expect(outWindowPreview.issues.map((i) => i.code)).toEqual(['PARTIAL_TEAM_WINDOW']);

    // Contratto tipo: nessun campo numerico su ore settimanali/soglie/assenze del collega
    expect('targetWeekBeforeHours' in overlapPreview).toBe(false);
    expect('contractWeeklyHours' in overlapPreview).toBe(false);
  });
});
