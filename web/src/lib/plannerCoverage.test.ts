import { describe, expect, it } from 'vitest';
import { computeShiftBoundsIso } from './dates';
import { classifyRomeShiftPeriod, computeWeeklyCoverage } from './plannerCoverage';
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

describe('classifyRomeShiftPeriod', () => {
  it('classifica correttamente mattina, pomeriggio e notte in base all ora locale Europe/Rome', () => {
    // 11:30Z -> 12:30 CET (inverno, mattina) vs 13:30 CEST (estate, pomeriggio)
    expect(classifyRomeShiftPeriod('2026-01-15T11:30:00.000Z')).toBe('morning');
    expect(classifyRomeShiftPeriod('2026-07-15T11:30:00.000Z')).toBe('afternoon');

    // Confini esatti in ora locale
    expect(classifyRomeShiftPeriod(computeShiftBoundsIso('2026-12-07', '05:00', '13:00').startsAt)).toBe('morning');
    expect(classifyRomeShiftPeriod(computeShiftBoundsIso('2026-12-07', '12:59', '16:00').startsAt)).toBe('morning');
    expect(classifyRomeShiftPeriod(computeShiftBoundsIso('2026-12-07', '13:00', '21:00').startsAt)).toBe('afternoon');
    expect(classifyRomeShiftPeriod(computeShiftBoundsIso('2026-12-07', '20:59', '23:00').startsAt)).toBe('afternoon');
    expect(classifyRomeShiftPeriod(computeShiftBoundsIso('2026-12-07', '21:00', '05:00').startsAt)).toBe('night');
    expect(classifyRomeShiftPeriod(computeShiftBoundsIso('2026-12-07', '04:59', '12:00').startsAt)).toBe('night');

    // Input non valido
    expect(classifyRomeShiftPeriod('')).toBeNull();
    expect(classifyRomeShiftPeriod('not-a-date')).toBeNull();
  });
});

describe('computeWeeklyCoverage', () => {
  const weekMonday = '2026-12-07';

  it('1. aggrega settimana standard con fasce M/P/N, turno spezzato e giorno scoperto', () => {
    const emp1 = makeEmployee({ id: 'emp-1', contractWeeklyHours: 40, maxWeeklyHours: 48 });
    const emp2 = makeEmployee({ id: 'emp-2', fullName: 'Laura Bianchi', contractWeeklyHours: 20, maxWeeklyHours: 32 });

    const shifts: Shift[] = [
      // Lunedì: Mattina (8h) + Pomeriggio (8h) + Notte (8h)
      makeShift('s1', 'emp-1', '2026-12-07', '08:00', '16:00'),
      makeShift('s2', 'emp-2', '2026-12-07', '14:00', '22:00'),
      makeShift('s3', 'emp-2', '2026-12-07', '22:00', '06:00'), // nota: test di aggregazione fasce
      // Martedì: turno spezzato dello stesso dipendente (08-12 mattina, 16-20 pomeriggio)
      makeShift('s4', 'emp-1', '2026-12-08', '08:00', '12:00'),
      makeShift('s5', 'emp-1', '2026-12-08', '16:00', '20:00'),
      // Mercoledì..Domenica scoperti tranne Mercoledì mattina
      makeShift('s6', 'emp-2', '2026-12-09', '08:00', '16:00'),
    ];

    const summary = computeWeeklyCoverage({
      weekMonday,
      employees: [emp1, emp2],
      shifts,
      unavailabilities: [],
    });

    expect(summary.weekDays).toHaveLength(7);
    expect(summary.activeEmployeeCount).toBe(2);
    expect(summary.totalShifts).toBe(6);
    expect(summary.totalScheduledHours).toBe(40);
    expect(summary.totalContractHours).toBe(60);
    expect(summary.uncoveredDays).toBe(4);

    const mon = summary.byDate.get('2026-12-07');
    expect(mon).toEqual({
      dateIso: '2026-12-07',
      shiftCount: 3,
      uniqueEmployeeCount: 2,
      totalHours: 24,
      periods: { morning: 1, afternoon: 1, night: 1 },
      fullDayAbsentCount: 0,
      hourlyLeaveCount: 0,
      isUncovered: false,
    });

    const tue = summary.byDate.get('2026-12-08');
    expect(tue).toEqual({
      dateIso: '2026-12-08',
      shiftCount: 2,
      uniqueEmployeeCount: 1,
      totalHours: 8,
      periods: { morning: 1, afternoon: 1, night: 0 },
      fullDayAbsentCount: 0,
      hourlyLeaveCount: 0,
      isUncovered: false,
    });

    const thu = summary.byDate.get('2026-12-10');
    expect(thu?.isUncovered).toBe(true);
    expect(thu?.shiftCount).toBe(0);
    expect(thu?.uniqueEmployeeCount).toBe(0);
    expect(thu?.totalHours).toBe(0);
  });

  it('2. esclude rigorosamente i margini -1d e +7d ma include notturno della Domenica', () => {
    const emp1 = makeEmployee({ id: 'emp-1' });
    const shifts: Shift[] = [
      // Domenica settimana precedente (-1d)
      makeShift('prev-sun', 'emp-1', '2026-12-06', '22:00', '06:00'),
      // Domenica corrente (notturno Dom 22:00 -> Lun 06:00, deve contare su Domenica)
      makeShift('curr-sun', 'emp-1', '2026-12-13', '22:00', '06:00'),
      // Lunedì settimana successiva (+7d)
      makeShift('next-mon', 'emp-1', '2026-12-14', '08:00', '16:00'),
    ];

    const summary = computeWeeklyCoverage({
      weekMonday,
      employees: [emp1],
      shifts,
      unavailabilities: [],
    });

    expect(summary.totalShifts).toBe(1);
    expect(summary.totalScheduledHours).toBe(8);
    expect(summary.uncoveredDays).toBe(6);

    const sun = summary.byDate.get('2026-12-13');
    expect(sun).toEqual({
      dateIso: '2026-12-13',
      shiftCount: 1,
      uniqueEmployeeCount: 1,
      totalHours: 8,
      periods: { morning: 0, afternoon: 0, night: 1 },
      fullDayAbsentCount: 0,
      hourlyLeaveCount: 0,
      isUncovered: false,
    });
  });

  it('3. rispetta il filtro reparto escludendo turni e assenze di dipendenti fuori perimetro', () => {
    const empDept1 = makeEmployee({ id: 'emp-1', departmentId: 'dept-1', contractWeeklyHours: 40 });
    const empDept2 = makeEmployee({ id: 'emp-2', departmentId: 'dept-2', contractWeeklyHours: 20 });

    const shifts: Shift[] = [
      makeShift('s1', 'emp-1', '2026-12-07', '08:00', '16:00'),
      makeShift('s2', 'emp-2', '2026-12-08', '14:00', '22:00'),
    ];
    const unavailabilities: Unavailability[] = [
      makeUnavailability({ id: 'u1', employeeId: 'emp-2', startDate: '2026-12-09', endDate: '2026-12-09' }),
    ];

    const dept1Summary = computeWeeklyCoverage({
      weekMonday,
      employees: [empDept1],
      shifts,
      unavailabilities,
    });

    expect(dept1Summary.activeEmployeeCount).toBe(1);
    expect(dept1Summary.totalShifts).toBe(1);
    expect(dept1Summary.totalScheduledHours).toBe(8);
    expect(dept1Summary.totalContractHours).toBe(40);
    expect(dept1Summary.totalApprovedAbsenceDays).toBe(0);
    expect(dept1Summary.employeesWithAbsenceCount).toBe(0);
    expect(dept1Summary.byDate.get('2026-12-08')?.isUncovered).toBe(true);

    const allSummary = computeWeeklyCoverage({
      weekMonday,
      employees: [empDept1, empDept2],
      shifts,
      unavailabilities,
    });

    expect(allSummary.activeEmployeeCount).toBe(2);
    expect(allSummary.totalShifts).toBe(2);
    expect(allSummary.totalScheduledHours).toBe(16);
    expect(allSummary.totalContractHours).toBe(60);
    expect(allSummary.totalApprovedAbsenceDays).toBe(1);
    expect(allSummary.employeesWithAbsenceCount).toBe(1);
  });

  it('4. gestisce assenze approvate con precedenza giornata intera, deduplica e blocco +7d', () => {
    const emp1 = makeEmployee({ id: 'emp-1' });
    const emp2 = makeEmployee({ id: 'emp-2' });

    const unavailabilities: Unavailability[] = [
      // emp-1 ha sia permesso orario che ferie intere su 2026-12-09 -> vince giornata intera
      makeUnavailability({
        id: 'u-perm',
        employeeId: 'emp-1',
        kind: 'permesso',
        startDate: '2026-12-09',
        endDate: '2026-12-09',
        startTime: '09:00',
        endTime: '11:00',
        status: 'approved',
      }),
      makeUnavailability({
        id: 'u-full',
        employeeId: 'emp-1',
        kind: 'ferie',
        startDate: '2026-12-09',
        endDate: '2026-12-10',
        startTime: null,
        endTime: null,
        status: 'approved',
      }),
      // emp-2 ha solo permesso orario su 2026-12-10
      makeUnavailability({
        id: 'u-emp2-perm',
        employeeId: 'emp-2',
        kind: 'permesso',
        startDate: '2026-12-10',
        endDate: '2026-12-10',
        startTime: '14:00',
        endTime: '16:00',
        status: 'approved',
      }),
      // Richieste pending/rejected devono essere ignorate
      makeUnavailability({
        id: 'u-pending',
        employeeId: 'emp-2',
        startDate: '2026-12-11',
        endDate: '2026-12-11',
        status: 'pending',
      }),
      makeUnavailability({
        id: 'u-rejected',
        employeeId: 'emp-2',
        startDate: '2026-12-12',
        endDate: '2026-12-12',
        status: 'rejected',
      }),
      // Assenza sul solo +7d (2026-12-14) e multi-giorno che sfora oltre domenica: conta solo Lun..Dom
      makeUnavailability({
        id: 'u-next-week',
        employeeId: 'emp-2',
        startDate: '2026-12-14',
        endDate: '2026-12-15',
        status: 'approved',
      }),
    ];

    const summary = computeWeeklyCoverage({
      weekMonday,
      employees: [emp1, emp2],
      shifts: [],
      unavailabilities,
    });

    const wed = summary.byDate.get('2026-12-09');
    expect(wed?.fullDayAbsentCount).toBe(1);
    expect(wed?.hourlyLeaveCount).toBe(0);

    const thu = summary.byDate.get('2026-12-10');
    expect(thu?.fullDayAbsentCount).toBe(1);
    expect(thu?.hourlyLeaveCount).toBe(1);

    expect(summary.totalApprovedAbsenceDays).toBe(3); // 2gg emp1 + 1g emp2
    expect(summary.employeesWithAbsenceCount).toBe(2);
  });

  it('5. calcola le soglie settimanali con mutua esclusività tra Al max e In extra', () => {
    // emp-1: sotto contratto (16h / 40h / 48h)
    const emp1 = makeEmployee({ id: 'emp-1', contractWeeklyHours: 40, maxWeeklyHours: 48 });
    // emp-2: esattamente a contratto (20h / 20h / 30h) -> nessuno dei due contatori
    const emp2 = makeEmployee({ id: 'emp-2', contractWeeklyHours: 20, maxWeeklyHours: 30 });
    // emp-3: oltre contratto ma sotto max (24h / 20h / 30h) -> overContractOnly
    const emp3 = makeEmployee({ id: 'emp-3', contractWeeklyHours: 20, maxWeeklyHours: 30 });
    // emp-4: esattamente al max (40h / 30h / 40h) -> atLimit (NON overContractOnly)
    const emp4 = makeEmployee({ id: 'emp-4', contractWeeklyHours: 30, maxWeeklyHours: 40 });

    const shifts: Shift[] = [
      makeShift('s1', 'emp-1', '2026-12-07', '08:00', '16:00'),
      makeShift('s2', 'emp-1', '2026-12-08', '08:00', '16:00'),

      makeShift('s3', 'emp-2', '2026-12-07', '08:00', '18:00'),
      makeShift('s4', 'emp-2', '2026-12-08', '08:00', '18:00'),

      makeShift('s5', 'emp-3', '2026-12-07', '08:00', '16:00'),
      makeShift('s6', 'emp-3', '2026-12-08', '08:00', '16:00'),
      makeShift('s7', 'emp-3', '2026-12-09', '08:00', '16:00'),

      makeShift('s8', 'emp-4', '2026-12-07', '08:00', '16:00'),
      makeShift('s9', 'emp-4', '2026-12-08', '08:00', '16:00'),
      makeShift('s10', 'emp-4', '2026-12-09', '08:00', '16:00'),
      makeShift('s11', 'emp-4', '2026-12-10', '08:00', '16:00'),
      makeShift('s12', 'emp-4', '2026-12-11', '08:00', '16:00'),
    ];

    const summary = computeWeeklyCoverage({
      weekMonday,
      employees: [emp1, emp2, emp3, emp4],
      shifts,
      unavailabilities: [],
    });

    expect(summary.overContractOnlyEmployeeCount).toBe(1);
    expect(summary.atLimitEmployeeCount).toBe(1);
  });

  it('6. calcola correttamente le ore reali nei cambi ora legale DST (marzo 7h, ottobre 9h)', () => {
    const emp1 = makeEmployee({ id: 'emp-1' });

    // Marzo 2026: notte 28->29 marzo (salto 02:00 -> 03:00 = 7 ore reali)
    const marchSummary = computeWeeklyCoverage({
      weekMonday: '2026-03-23',
      employees: [emp1],
      shifts: [makeShift('dst-mar', 'emp-1', '2026-03-28', '22:00', '06:00')],
      unavailabilities: [],
    });
    expect(marchSummary.totalScheduledHours).toBe(7);
    expect(marchSummary.byDate.get('2026-03-28')?.totalHours).toBe(7);
    expect(marchSummary.byDate.get('2026-03-28')?.periods.night).toBe(1);

    // Ottobre 2026: notte 24->25 ottobre (ripetizione 02:00 -> 03:00 = 9 ore reali)
    const octSummary = computeWeeklyCoverage({
      weekMonday: '2026-10-19',
      employees: [emp1],
      shifts: [makeShift('dst-oct', 'emp-1', '2026-10-24', '22:00', '06:00')],
      unavailabilities: [],
    });
    expect(octSummary.totalScheduledHours).toBe(9);
    expect(octSummary.byDate.get('2026-10-24')?.totalHours).toBe(9);
    expect(octSummary.byDate.get('2026-10-24')?.periods.night).toBe(1);
  });

  it('7. gestisce input malformati o elenco dipendenti vuoto senza eccezioni', () => {
    const emp1 = makeEmployee({ id: 'emp-1' });
    const badShifts: Shift[] = [
      {
        id: 'bad-1',
        employeeId: 'emp-1',
        startsAt: 'invalid-date',
        endsAt: '2026-12-07T16:00:00.000Z',
        roleLabel: null,
        notes: null,
        createdBy: null,
      },
      {
        id: 'bad-2',
        employeeId: 'emp-1',
        startsAt: '2026-12-07T16:00:00.000Z',
        endsAt: '2026-12-07T16:00:00.000Z', // durata 0
        roleLabel: null,
        notes: null,
        createdBy: null,
      },
      {
        id: 'bad-3',
        employeeId: 'emp-1',
        startsAt: '2026-12-07T16:00:00.000Z',
        endsAt: '2026-12-07T08:00:00.000Z', // durata negativa
        roleLabel: null,
        notes: null,
        createdBy: null,
      },
    ];

    const withBadShifts = computeWeeklyCoverage({
      weekMonday,
      employees: [emp1],
      shifts: badShifts,
      unavailabilities: [],
    });

    expect(withBadShifts.totalShifts).toBe(0);
    expect(withBadShifts.totalScheduledHours).toBe(0);
    expect(withBadShifts.uncoveredDays).toBe(7);

    const emptyEmployees = computeWeeklyCoverage({
      weekMonday,
      employees: [],
      shifts: [makeShift('s1', 'emp-1', '2026-12-07', '08:00', '16:00')],
      unavailabilities: [makeUnavailability()],
    });

    expect(emptyEmployees.activeEmployeeCount).toBe(0);
    expect(emptyEmployees.totalShifts).toBe(0);
    expect(emptyEmployees.totalScheduledHours).toBe(0);
    expect(emptyEmployees.totalContractHours).toBe(0);
    expect(emptyEmployees.uncoveredDays).toBe(7);
    expect(emptyEmployees.totalApprovedAbsenceDays).toBe(0);
    expect(emptyEmployees.employeesWithAbsenceCount).toBe(0);
  });
});
