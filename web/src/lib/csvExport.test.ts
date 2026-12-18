import { describe, expect, it } from 'vitest';
import { buildWeeklyHoursCsv, sanitizeCsvCell } from './csvExport';
import { computeShiftBoundsIso } from './dates';
import type { Department, Profile, Shift, Unavailability } from '../types/domain';

function makeProfile(overrides: Partial<Profile> = {}): Profile {
  return {
    id: 'emp-1',
    fullName: 'Mario Rossi',
    email: 'mario@example.com',
    appRole: 'employee',
    departmentId: 'dept-1',
    jobRole: 'Sala',
    contractWeeklyHours: 20,
    maxWeeklyHours: 40,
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
    roleLabel: 'Sala',
    notes: null,
    createdBy: 'mgr-1',
  };
}

describe('sanitizeCsvCell', () => {
  it('neutralizza formule CSV potenzialmente malevole e applica quoting RFC 4180', () => {
    expect(sanitizeCsvCell('=CMD|\' /C calc\'!A0')).toBe("'=CMD|' /C calc'!A0");
    expect(sanitizeCsvCell('+1+1')).toBe("'+1+1");
    expect(sanitizeCsvCell('-2+3')).toBe("'-2+3");
    expect(sanitizeCsvCell('@SUM(A1:A2)')).toBe("'@SUM(A1:A2)");
    expect(sanitizeCsvCell('  =A1')).toBe("'  =A1");
    expect(sanitizeCsvCell('\t=1')).toBe("'\t=1");
    expect(sanitizeCsvCell('Cassa; "Nord"')).toBe('"Cassa; ""Nord"""');
    expect(sanitizeCsvCell('Mario Rossi')).toBe('Mario Rossi');
  });
});

describe('buildWeeklyHoursCsv', () => {
  const departments: readonly Department[] = [
    { id: 'dept-1', name: 'Sala', createdAt: '2026-01-01T00:00:00.000Z' },
  ];

  it('calcola ore, straordinari, esclude margini -1d/+7d, deduplica assenze e aggiunge BOM + TOTALE', () => {
    const emp1 = makeProfile({
      id: 'emp-1',
      fullName: 'Anna Bianchi',
      contractWeeklyHours: 16,
      maxWeeklyHours: 24,
    });
    const emp2 = makeProfile({
      id: 'emp-2',
      fullName: 'Luca Verdi',
      departmentId: null,
      contractWeeklyHours: 16,
      maxWeeklyHours: 16,
    });

    const shifts: readonly Shift[] = [
      // Margine settimana precedente (escluso)
      makeShift('prev', 'emp-1', '2026-05-10', '08:00', '16:00'),
      // Settimana corrente: 8 + 8 + 6 = 22h (6h extra rispetto a 16h)
      makeShift('s1', 'emp-1', '2026-05-11', '08:00', '16:00'),
      makeShift('s2', 'emp-1', '2026-05-12', '08:00', '16:00'),
      makeShift('s3', 'emp-1', '2026-05-13', '08:00', '14:00'),
      // Margine lunedi successivo (escluso)
      makeShift('next', 'emp-1', '2026-05-18', '08:00', '16:00'),
      // Emp 2: 16h = al limite max
      makeShift('s4', 'emp-2', '2026-05-11', '08:00', '16:00'),
      makeShift('s5', 'emp-2', '2026-05-12', '08:00', '16:00'),
    ];

    const unavailabilities: readonly Unavailability[] = [
      {
        id: 'u1',
        employeeId: 'emp-1',
        startDate: '2026-05-14',
        endDate: '2026-05-15',
        startTime: null,
        endTime: null,
        kind: 'ferie',
        reason: null,
        status: 'approved',
        reviewedBy: 'mgr-1',
        reviewedAt: '2026-05-01T10:00:00.000Z',
        reviewNote: null,
        createdAt: '2026-04-30T10:00:00.000Z',
      },
      // Permesso sullo stesso giorno 2026-05-14 -> deduplicato (resta 2 giorni totali)
      {
        id: 'u2',
        employeeId: 'emp-1',
        startDate: '2026-05-14',
        endDate: '2026-05-14',
        startTime: '09:00',
        endTime: '12:00',
        kind: 'permesso',
        reason: null,
        status: 'approved',
        reviewedBy: 'mgr-1',
        reviewedAt: '2026-05-01T10:00:00.000Z',
        reviewNote: null,
        createdAt: '2026-04-30T10:00:00.000Z',
      },
      // Pending -> esclusa
      {
        id: 'u3',
        employeeId: 'emp-2',
        startDate: '2026-05-15',
        endDate: '2026-05-15',
        startTime: null,
        endTime: null,
        kind: 'ferie',
        reason: null,
        status: 'pending',
        reviewedBy: null,
        reviewedAt: null,
        reviewNote: null,
        createdAt: '2026-04-30T10:00:00.000Z',
      },
    ];

    const csv = buildWeeklyHoursCsv({
      weekMonday: '2026-05-11',
      weekSunday: '2026-05-17',
      departmentLabel: 'Tutti i reparti',
      employees: [emp2, emp1],
      departments,
      shifts,
      unavailabilities,
    });

    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('Anna Bianchi;mario@example.com;Sala;Sala;3;22,00;16,00;6,00;24,00;Oltre contratto;2\r\n');
    expect(csv).toContain('Luca Verdi;mario@example.com;Senza reparto;Sala;2;16,00;16,00;0,00;16,00;Al limite max;0\r\n');
    expect(csv).toContain('TOTALE;;Tutti i reparti;2026-05-11..2026-05-17;5;38,00;32,00;6,00;;;2\r\n');
  });

  it('gestisce lista dipendenti vuota generando solo intestazione e riga TOTALE a zero', () => {
    const csv = buildWeeklyHoursCsv({
      weekMonday: '2026-05-11',
      weekSunday: '2026-05-17',
      departmentLabel: 'Sala',
      employees: [],
      departments,
      shifts: [],
      unavailabilities: [],
    });

    const lines = csv.replace(/^\uFEFF/, '').trim().split('\r\n');
    expect(lines).toHaveLength(2);
    expect(lines[1]).toBe('TOTALE;;Sala;2026-05-11..2026-05-17;0;0,00;0,00;0,00;;;0');
  });
});
