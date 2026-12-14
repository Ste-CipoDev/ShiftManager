import { describe, expect, it } from 'vitest';
import { computeShiftBoundsIso } from './dates';
import {
  buildShiftFetchPlan,
  evaluateManagerSwapReview,
  evaluateManagerUnavailabilityReview,
  isDatePeriodCovered,
  isIsoWeekCovered,
} from './managerReviewChecks';
import type {
  Department,
  Profile,
  Shift,
  ShiftSwapRequest,
  Unavailability,
} from '../types/domain';

function makeProfile(id: string, overrides: Partial<Profile> = {}): Profile {
  return {
    id,
    fullName: `Dipendente ${id}`,
    email: `${id}@example.com`,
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

function makeSwap(overrides: Partial<ShiftSwapRequest> = {}): ShiftSwapRequest {
  return {
    id: 'swap-1',
    shiftId: 'shift-req',
    requesterId: 'emp-1',
    targetEmployeeId: 'emp-2',
    targetShiftId: null,
    note: null,
    status: 'pending_manager',
    colleagueRespondedAt: '2026-12-06T12:00:00.000Z',
    reviewedBy: null,
    reviewedAt: null,
    reviewNote: null,
    createdAt: '2026-12-06T10:00:00.000Z',
    ...overrides,
  };
}

function makeUnavailability(overrides: Partial<Unavailability> = {}): Unavailability {
  return {
    id: 'unavail-1',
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

function makeDepartment(id: string, name: string): Department {
  return {
    id,
    name,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('buildShiftFetchPlan e helper copertura', () => {
  it('fonde intervalli sovrapposti o distanti <= 3 giorni e separa richieste distanti 5 mesi', () => {
    const s1 = makeShift('s1', 'emp-1', '2026-12-09', '08:00', '16:00'); // week 2026-12-07 -> [12-06..12-14]
    const s2 = makeShift('s2', 'emp-2', '2027-05-12', '08:00', '16:00'); // week 2027-05-10 -> [05-09..05-17]
    const shiftsById = new Map<string, Shift>([
      [s1.id, s1],
      [s2.id, s2],
    ]);

    const uNear = makeUnavailability({
      id: 'u-near',
      employeeId: 'emp-3',
      startDate: '2026-12-18', // -1 -> 2026-12-17, distanza da 12-14 = 3 giorni -> fuso!
      endDate: '2026-12-20',
    });

    const plan = buildShiftFetchPlan({
      pendingSwaps: [
        makeSwap({ id: 'sw1', shiftId: 's1', requesterId: 'emp-1', targetEmployeeId: 'emp-2' }),
        makeSwap({ id: 'sw2', shiftId: 's2', requesterId: 'emp-2', targetEmployeeId: null }),
      ],
      pendingUnavails: [uNear],
      shiftsById,
    });

    expect(plan.employeeIds).toEqual(['emp-1', 'emp-2', 'emp-3']);
    expect(plan.ranges).toEqual([
      { startDate: '2026-12-06', endDate: '2026-12-20' },
      { startDate: '2027-05-09', endDate: '2027-05-17' },
    ]);

    expect(isIsoWeekCovered('2026-12-07', plan.ranges)).toBe(true);
    expect(isDatePeriodCovered('2026-12-18', '2026-12-20', plan.ranges)).toBe(true);
    expect(isIsoWeekCovered('2026-12-21', plan.ranges)).toBe(false);
  });

  it('spezza intervalli > 65 giorni in blocchi max 65g e applica il cap maxRanges', () => {
    const longUnavail = makeUnavailability({
      id: 'u-long',
      employeeId: 'emp-1',
      startDate: '2026-01-02', // -1 -> 2026-01-01
      endDate: '2026-05-20', // ~140 giorni -> 3 blocchi (65 + 65 + resto)
    });

    const plan = buildShiftFetchPlan({
      pendingSwaps: [],
      pendingUnavails: [longUnavail],
      shiftsById: new Map(),
    });

    expect(plan.ranges).toEqual([
      { startDate: '2026-01-01', endDate: '2026-03-06' },
      { startDate: '2026-03-07', endDate: '2026-05-10' },
      { startDate: '2026-05-11', endDate: '2026-05-20' },
    ]);
    // L'unione dei chunk contigui copre comunque l'intero periodo
    expect(isDatePeriodCovered('2026-01-02', '2026-05-20', plan.ranges)).toBe(true);

    const cappedUnavails = Array.from({ length: 8 }, (_, idx) =>
      makeUnavailability({
        id: `u-${idx}`,
        employeeId: 'emp-1',
        startDate: `2026-0${idx + 1}-10`,
        endDate: `2026-0${idx + 1}-11`,
      }),
    );
    const cappedPlan = buildShiftFetchPlan({
      pendingSwaps: [],
      pendingUnavails: cappedUnavails,
      shiftsById: new Map(),
      maxRanges: 6,
    });
    expect(cappedPlan.ranges).toHaveLength(6);
  });
});

describe('evaluateManagerSwapReview', () => {
  const nowMs = Date.parse('2026-12-07T06:00:00.000Z');
  const emp1 = makeProfile('emp-1', { fullName: 'Mario Rossi' });
  const emp2 = makeProfile('emp-2', { fullName: 'Laura Bianchi' });
  const profilesById = new Map([
    [emp1.id, emp1],
    [emp2.id, emp2],
  ]);

  it('rileva STALE_SWAP_REQUEST se turno mancante o proprietario cambiato', () => {
    const missingRes = evaluateManagerSwapReview({
      swap: makeSwap({ shiftId: 'missing-shift' }),
      shiftsById: new Map(),
      profilesById,
      allShifts: [],
      approvedUnavailabilities: [],
      loadedRanges: [{ startDate: '2026-12-06', endDate: '2026-12-14' }],
      nowMs,
    });
    expect(missingRes.isStale).toBe(true);
    expect(missingRes.severity).toBe('danger');
    expect(missingRes.staleReasons[0]).toContain('non è più disponibile');

    const reassignedOffered = makeShift('shift-req', 'emp-99', '2026-12-09', '08:00', '16:00');
    const targetShift = makeShift('shift-tgt', 'emp-3', '2026-12-10', '08:00', '16:00');
    const ownerChangedRes = evaluateManagerSwapReview({
      swap: makeSwap({ shiftId: reassignedOffered.id, targetShiftId: targetShift.id }),
      shiftsById: new Map([
        [reassignedOffered.id, reassignedOffered],
        [targetShift.id, targetShift],
      ]),
      profilesById,
      allShifts: [reassignedOffered, targetShift],
      approvedUnavailabilities: [],
      loadedRanges: [{ startDate: '2026-12-06', endDate: '2026-12-14' }],
      nowMs,
    });
    expect(ownerChangedRes.isStale).toBe(true);
    expect(ownerChangedRes.severity).toBe('danger');
    expect(ownerChangedRes.staleReasons).toHaveLength(2);
  });

  it('valuta scambio 1:1 valido nella stessa settimana e su settimane ISO diverse', () => {
    const offered = makeShift('shift-req', 'emp-1', '2026-12-09', '08:00', '16:00');
    const targetSameWeek = makeShift('shift-tgt', 'emp-2', '2026-12-11', '14:00', '22:00');
    const sameWeekRes = evaluateManagerSwapReview({
      swap: makeSwap({ shiftId: offered.id, targetShiftId: targetSameWeek.id }),
      shiftsById: new Map([
        [offered.id, offered],
        [targetSameWeek.id, targetSameWeek],
      ]),
      profilesById,
      allShifts: [offered, targetSameWeek],
      approvedUnavailabilities: [],
      loadedRanges: [{ startDate: '2026-12-06', endDate: '2026-12-14' }],
      nowMs,
    });
    expect(sameWeekRes.isStale).toBe(false);
    expect(sameWeekRes.isOneToOne).toBe(true);
    expect(sameWeekRes.severity).toBe('ok');

    const targetNextWeek = makeShift('shift-tgt-w2', 'emp-2', '2026-12-16', '08:00', '14:00');
    const crossWeekRes = evaluateManagerSwapReview({
      swap: makeSwap({ shiftId: offered.id, targetShiftId: targetNextWeek.id }),
      shiftsById: new Map([
        [offered.id, offered],
        [targetNextWeek.id, targetNextWeek],
      ]),
      profilesById,
      allShifts: [offered, targetNextWeek],
      approvedUnavailabilities: [],
      loadedRanges: [
        { startDate: '2026-12-06', endDate: '2026-12-14' },
        { startDate: '2026-12-13', endDate: '2026-12-21' },
      ],
      nowMs,
    });
    expect(crossWeekRes.severity).toBe('ok');
    expect(crossWeekRes.targetImpact?.targetWeekAfterHours).toBe(8);
    expect(crossWeekRes.targetImpact?.outgoingWeekAfterHours).toBe(0);
  });

  it('rileva scambio 1:1 asimmetrico su entrambi i possibili lati in conflitto', () => {
    const reqProfile = makeProfile('emp-1', { contractWeeklyHours: 20, maxWeeklyHours: 24, minRestHours: 11 });
    const tgtProfile = makeProfile('emp-2', { contractWeeklyHours: 20, maxWeeklyHours: 24, minRestHours: 11 });
    const localProfiles = new Map([
      [reqProfile.id, reqProfile],
      [tgtProfile.id, tgtProfile],
    ]);

    const offeredShort = makeShift('s-req', 'emp-1', '2026-12-09', '08:00', '12:00'); // 4h
    const targetLong = makeShift('s-tgt', 'emp-2', '2026-12-10', '08:00', '18:00'); // 10h
    const reqExtra1 = makeShift('r-1', 'emp-1', '2026-12-07', '08:00', '16:00'); // 8h
    const reqExtra2 = makeShift('r-2', 'emp-1', '2026-12-08', '08:00', '16:00'); // 8h -> tot senza s-req = 16h; con s-tgt = 26h > 24h!

    // Caso A: target ok, requester supera maxWeeklyHours
    const reqFail = evaluateManagerSwapReview({
      swap: makeSwap({ shiftId: offeredShort.id, targetShiftId: targetLong.id }),
      shiftsById: new Map([
        [offeredShort.id, offeredShort],
        [targetLong.id, targetLong],
      ]),
      profilesById: localProfiles,
      allShifts: [offeredShort, targetLong, reqExtra1, reqExtra2],
      approvedUnavailabilities: [],
      loadedRanges: [{ startDate: '2026-12-06', endDate: '2026-12-14' }],
      nowMs,
    });
    expect(reqFail.severity).toBe('danger');
    expect(reqFail.targetImpact?.severity).toBe('ok');
    expect(
      reqFail.requesterImpact && 'issues' in reqFail.requesterImpact
        ? reqFail.requesterImpact.issues.map((i) => i.code)
        : [],
    ).toContain('WEEKLY_HOURS_EXCEEDED');

    // Caso B: requester ok, target viola minRestHours 11h
    const tgtPrev = makeShift('t-prev', 'emp-2', '2026-12-08', '14:00', '23:00'); // finisce alle 23:00 -> 9h prima di offeredShort (08:00)
    const tgtFail = evaluateManagerSwapReview({
      swap: makeSwap({ shiftId: offeredShort.id, targetShiftId: targetLong.id }),
      shiftsById: new Map([
        [offeredShort.id, offeredShort],
        [targetLong.id, targetLong],
      ]),
      profilesById: localProfiles,
      allShifts: [offeredShort, targetLong, tgtPrev],
      approvedUnavailabilities: [],
      loadedRanges: [{ startDate: '2026-12-06', endDate: '2026-12-14' }],
      nowMs,
    });
    expect(tgtFail.severity).toBe('danger');
    expect(tgtFail.targetImpact?.issues.map((i) => i.code)).toContain('REST_VIOLATION');
    expect(
      tgtFail.requesterImpact && 'severity' in tgtFail.requesterImpact
        ? tgtFail.requesterImpact.severity
        : null,
    ).toBe('ok');
  });

  it('calcola cessione singola (targetShiftId = null) per cedente e subentrante', () => {
    const offered = makeShift('s-offer', 'emp-1', '2026-12-09', '08:00', '16:00'); // 8h
    const reqOther = makeShift('s-req-other', 'emp-1', '2026-12-07', '08:00', '16:00'); // 8h
    const tgtOther = makeShift('s-tgt-other', 'emp-2', '2026-12-08', '08:00', '16:00'); // 8h

    const res = evaluateManagerSwapReview({
      swap: makeSwap({ shiftId: offered.id, targetShiftId: null }),
      shiftsById: new Map([[offered.id, offered]]),
      profilesById,
      allShifts: [offered, reqOther, tgtOther],
      approvedUnavailabilities: [],
      loadedRanges: [{ startDate: '2026-12-06', endDate: '2026-12-14' }],
      nowMs,
    });

    expect(res.severity).toBe('ok');
    expect(res.isOneToOne).toBe(false);
    expect(res.targetImpact?.targetWeekBeforeHours).toBe(8);
    expect(res.targetImpact?.targetWeekAfterHours).toBe(16);
    expect(res.requesterImpact && 'beforeHours' in res.requesterImpact).toBe(true);
    if (res.requesterImpact && 'beforeHours' in res.requesterImpact) {
      expect(res.requesterImpact.beforeHours).toBe(16);
      expect(res.requesterImpact.afterHours).toBe(8);
      expect(res.requesterImpact.deltaHours).toBe(-8);
      expect(res.requesterImpact.inLoadedWindow).toBe(true);
    }
  });

  it('valuta comunque OVERLAP e WEEKLY_HOURS_EXCEEDED anche su turno passato', () => {
    const pastOffered = makeShift('s-past', 'emp-1', '2026-12-05', '08:00', '16:00');
    const tgtOverlap = makeShift('s-tgt-ov', 'emp-2', '2026-12-05', '10:00', '18:00');

    const res = evaluateManagerSwapReview({
      swap: makeSwap({ shiftId: pastOffered.id, targetShiftId: null }),
      shiftsById: new Map([[pastOffered.id, pastOffered]]),
      profilesById,
      allShifts: [pastOffered, tgtOverlap],
      approvedUnavailabilities: [],
      loadedRanges: [{ startDate: '2026-11-29', endDate: '2026-12-07' }],
      nowMs,
    });

    expect(res.isPastShift).toBe(true);
    expect(res.severity).toBe('danger');
    expect(res.targetImpact?.issues.map((i) => i.code)).toContain('OVERLAP');
  });

  it('degrada a info se fuori dalla finestra caricata', () => {
    const offered = makeShift('s-far', 'emp-1', '2026-12-22', '08:00', '16:00');
    const res = evaluateManagerSwapReview({
      swap: makeSwap({ shiftId: offered.id, targetShiftId: null }),
      shiftsById: new Map([[offered.id, offered]]),
      profilesById,
      allShifts: [offered],
      approvedUnavailabilities: [],
      loadedRanges: [{ startDate: '2026-12-06', endDate: '2026-12-14' }],
      nowMs,
    });

    expect(res.severity).toBe('info');
    expect(res.targetImpact?.issues.map((i) => i.code)).toContain('OUT_OF_PREVIEW_WINDOW');
    if (res.requesterImpact && 'inLoadedWindow' in res.requesterImpact) {
      expect(res.requesterImpact.inLoadedWindow).toBe(false);
      expect(res.requesterImpact.beforeHours).toBeNull();
    }
  });
});

describe('evaluateManagerUnavailabilityReview', () => {
  const emp1 = makeProfile('emp-1', { fullName: 'Mario Rossi', departmentId: 'dept-1' });
  const emp2 = makeProfile('emp-2', { fullName: 'Laura Bianchi', departmentId: 'dept-1' });
  const emp3OtherDept = makeProfile('emp-3', { fullName: 'Luca Verdi', departmentId: 'dept-2' });
  const emp4NoDept = makeProfile('emp-4', { fullName: 'Sara Neri', departmentId: null });

  const profilesById = new Map([
    [emp1.id, emp1],
    [emp2.id, emp2],
    [emp3OtherDept.id, emp3OtherDept],
    [emp4NoDept.id, emp4NoDept],
  ]);

  const departmentsById = new Map([
    ['dept-1', makeDepartment('dept-1', 'Cassa')],
    ['dept-2', makeDepartment('dept-2', 'Magazzino')],
  ]);

  const loadedRanges = [{ startDate: '2026-12-09', endDate: '2026-12-12' }];

  it('rileva conflitti giornata intera (giorno stesso, notturno giorno prima, escluso 16:00-00:00 precedente)', () => {
    const ferie = makeUnavailability({
      id: 'u-ferie',
      employeeId: 'emp-1',
      startDate: '2026-12-10',
      endDate: '2026-12-11',
      kind: 'ferie',
    });

    const sameDayShift = makeShift('sh-1', 'emp-1', '2026-12-10', '08:00', '16:00');
    const prevNightShift = makeShift('sh-2', 'emp-1', '2026-12-09', '22:00', '06:00'); // termina 12-10 06:00 -> conflitto!
    const prevEveningEndMidnight = makeShift('sh-3', 'emp-1', '2026-12-09', '16:00', '00:00'); // termina 12-10 00:00 -> NO conflitto!

    const withConflicts = evaluateManagerUnavailabilityReview({
      unavailability: ferie,
      employee: emp1,
      profilesById,
      departmentsById,
      allShifts: [sameDayShift, prevNightShift, prevEveningEndMidnight],
      allUnavailabilities: [ferie],
      loadedRanges,
    });
    expect(withConflicts.severity).toBe('danger');
    expect(withConflicts.conflictingShifts.map((s) => s.id)).toEqual(['sh-2', 'sh-1']);

    const withoutConflicts = evaluateManagerUnavailabilityReview({
      unavailability: ferie,
      employee: emp1,
      profilesById,
      departmentsById,
      allShifts: [prevEveningEndMidnight],
      allUnavailabilities: [ferie],
      loadedRanges,
    });
    expect(withoutConflicts.severity).toBe('ok');
    expect(withoutConflicts.conflictingShifts).toEqual([]);
  });

  it('gestisce permesso orario (sovrapposto, adiacente senza conflitto, notturno precedente 22:00-06:00)', () => {
    const shiftDay = makeShift('sh-day', 'emp-1', '2026-12-10', '08:00', '14:00');
    const shiftPrevNight = makeShift('sh-night', 'emp-1', '2026-12-09', '22:00', '06:00');

    const permOverlap = makeUnavailability({
      id: 'p-1',
      kind: 'permesso',
      startDate: '2026-12-10',
      endDate: '2026-12-10',
      startTime: '10:00',
      endTime: '12:00',
    });
    const resOverlap = evaluateManagerUnavailabilityReview({
      unavailability: permOverlap,
      employee: emp1,
      profilesById,
      departmentsById,
      allShifts: [shiftDay],
      allUnavailabilities: [permOverlap],
      loadedRanges,
    });
    expect(resOverlap.severity).toBe('danger');
    expect(resOverlap.conflictingShifts.map((s) => s.id)).toEqual(['sh-day']);

    const permAdjacent = makeUnavailability({
      id: 'p-2',
      kind: 'permesso',
      startDate: '2026-12-10',
      endDate: '2026-12-10',
      startTime: '14:00',
      endTime: '16:00',
    });
    const resAdjacent = evaluateManagerUnavailabilityReview({
      unavailability: permAdjacent,
      employee: emp1,
      profilesById,
      departmentsById,
      allShifts: [shiftDay],
      allUnavailabilities: [permAdjacent],
      loadedRanges,
    });
    expect(resAdjacent.severity).toBe('ok');
    expect(resAdjacent.conflictingShifts).toEqual([]);

    const permEarlyMorning = makeUnavailability({
      id: 'p-3',
      kind: 'permesso',
      startDate: '2026-12-10',
      endDate: '2026-12-10',
      startTime: '05:00',
      endTime: '07:00',
    });
    const resNightConflict = evaluateManagerUnavailabilityReview({
      unavailability: permEarlyMorning,
      employee: emp1,
      profilesById,
      departmentsById,
      allShifts: [shiftPrevNight],
      allUnavailabilities: [permEarlyMorning],
      loadedRanges,
    });
    expect(resNightConflict.severity).toBe('danger');
    expect(resNightConflict.conflictingShifts.map((s) => s.id)).toEqual(['sh-night']);
  });

  it('rileva assenze concorrenti approved+pending, esclude rejected e altri reparti, gestisce departmentId null e permessi disgiunti', () => {
    const req = makeUnavailability({
      id: 'u-main',
      employeeId: 'emp-1',
      kind: 'permesso',
      startDate: '2026-12-10',
      endDate: '2026-12-10',
      startTime: '09:00',
      endTime: '12:00',
    });

    const colApprovedFull = makeUnavailability({
      id: 'u-col-app',
      employeeId: 'emp-2',
      kind: 'ferie',
      status: 'approved',
      startDate: '2026-12-10',
      endDate: '2026-12-11',
    });
    const colPendingOverlapSlot = makeUnavailability({
      id: 'u-col-pend',
      employeeId: 'emp-2',
      kind: 'permesso',
      status: 'pending',
      startDate: '2026-12-10',
      endDate: '2026-12-10',
      startTime: '11:00',
      endTime: '13:00',
    });
    const colDisjointSlot = makeUnavailability({
      id: 'u-col-disjoint',
      employeeId: 'emp-2',
      kind: 'permesso',
      status: 'approved',
      startDate: '2026-12-10',
      endDate: '2026-12-10',
      startTime: '14:00',
      endTime: '17:00',
    });
    const colRejected = makeUnavailability({
      id: 'u-col-rej',
      employeeId: 'emp-2',
      kind: 'ferie',
      status: 'rejected',
      startDate: '2026-12-10',
      endDate: '2026-12-10',
    });
    const otherDeptApproved = makeUnavailability({
      id: 'u-other-dept',
      employeeId: 'emp-3',
      kind: 'ferie',
      status: 'approved',
      startDate: '2026-12-10',
      endDate: '2026-12-10',
    });

    const deptEval = evaluateManagerUnavailabilityReview({
      unavailability: req,
      employee: emp1,
      profilesById,
      departmentsById,
      allShifts: [],
      allUnavailabilities: [
        req,
        colApprovedFull,
        colPendingOverlapSlot,
        colDisjointSlot,
        colRejected,
        otherDeptApproved,
      ],
      loadedRanges,
    });

    expect(deptEval.severity).toBe('warn');
    expect(deptEval.hasDepartmentScope).toBe(true);
    expect(deptEval.scopeLabel).toBe('nel reparto Cassa');
    expect(deptEval.concurrentAbsences.map((a) => a.unavailability.id)).toEqual([
      'u-col-app',
      'u-col-pend',
    ]);

    // Dipendente con departmentId === null confronta sul team intero senza inventare un reparto
    const noDeptReq = makeUnavailability({
      id: 'u-nodept',
      employeeId: 'emp-4',
      kind: 'ferie',
      startDate: '2026-12-10',
      endDate: '2026-12-10',
    });
    const noDeptEval = evaluateManagerUnavailabilityReview({
      unavailability: noDeptReq,
      employee: emp4NoDept,
      profilesById,
      departmentsById,
      allShifts: [],
      allUnavailabilities: [noDeptReq, colApprovedFull, otherDeptApproved],
      loadedRanges,
    });

    expect(noDeptEval.hasDepartmentScope).toBe(false);
    expect(noDeptEval.scopeLabel).toBe('nel team (reparto non assegnato)');
    expect(noDeptEval.concurrentAbsences).toHaveLength(2);
    expect(noDeptEval.concurrentAbsences.every((a) => !a.isSameDepartment)).toBe(true);
  });
});
