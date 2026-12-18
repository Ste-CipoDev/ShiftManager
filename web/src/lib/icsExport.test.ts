import { describe, expect, it } from 'vitest';
import { buildShiftsIcs, escapeIcsText, formatIcsUtcTimestamp } from './icsExport';
import type { Shift } from '../types/domain';

function makeShift(overrides: Partial<Shift> = {}): Shift {
  return {
    id: 'shift-1',
    employeeId: 'emp-1',
    startsAt: '2026-05-11T06:00:00.000Z', // 08:00 CEST
    endsAt: '2026-05-11T14:00:00.000Z', // 16:00 CEST
    roleLabel: 'Cassa',
    notes: null,
    createdBy: 'mgr-1',
    ...overrides,
  };
}

describe('icsExport', () => {
  it('formatta correttamente i timestamp UTC in formato RFC 5545', () => {
    expect(formatIcsUtcTimestamp('2026-05-11T06:05:09.000Z')).toBe('20260511T060509Z');
    expect(formatIcsUtcTimestamp('non-valido')).toBeNull();
  });

  it('applica escaping RFC 5545 a backslash, punto e virgola, virgola e newline', () => {
    expect(escapeIcsText('A; B, C\\D\r\nRiga 2')).toBe('A\\; B\\, C\\\\D\\nRiga 2');
  });

  it('genera un calendario vuoto valido con terminatori CRLF', () => {
    const ics = buildShiftsIcs({
      shifts: [],
      calendarName: 'Turni ShiftManager',
      generatedAt: new Date('2026-05-01T10:00:00.000Z'),
    });

    expect(ics).toContain('BEGIN:VCALENDAR\r\n');
    expect(ics).toContain('VERSION:2.0\r\n');
    expect(ics).toContain('X-WR-CALNAME:Turni ShiftManager\r\n');
    expect(ics).toContain('END:VCALENDAR\r\n');
    expect(ics).not.toContain('BEGIN:VEVENT');
  });

  it('ordina cronologicamente i turni, include notturni, escapa note e scarta timestamp invalidi', () => {
    const ics = buildShiftsIcs({
      shifts: [
        makeShift({
          id: 'night-1',
          startsAt: '2026-05-12T20:00:00.000Z', // 22:00 CEST
          endsAt: '2026-05-13T04:00:00.000Z', // 06:00 CEST giorno dopo
          roleLabel: null,
          notes: 'Chiusura; chiavi, allarme\nControllare cassa',
        }),
        makeShift({
          id: 'bad-1',
          startsAt: 'invalid',
          endsAt: '2026-05-11T10:00:00.000Z',
        }),
        makeShift({
          id: 'bad-2',
          startsAt: '2026-05-11T10:00:00.000Z',
          endsAt: '2026-05-11T09:00:00.000Z',
        }),
        makeShift({
          id: 'morning-1',
          startsAt: '2026-05-11T06:00:00.000Z',
          endsAt: '2026-05-11T14:00:00.000Z',
          roleLabel: 'Cassa',
        }),
      ],
      calendarName: 'Turni Mario',
      generatedAt: new Date('2026-05-01T10:00:00.000Z'),
    });

    expect(ics).not.toContain('bad-1');
    expect(ics).not.toContain('bad-2');

    const morningIdx = ics.indexOf('UID:shift-morning-1@shiftmanager');
    const nightIdx = ics.indexOf('UID:shift-night-1@shiftmanager');
    expect(morningIdx).toBeGreaterThan(-1);
    expect(nightIdx).toBeGreaterThan(morningIdx);

    expect(ics).toContain('DTSTART:20260512T200000Z\r\n');
    expect(ics).toContain('DTEND:20260513T040000Z\r\n');
    expect(ics).toContain('SUMMARY:Turno ShiftManager — Cassa\r\n');
    expect(ics).toContain('SUMMARY:Turno ShiftManager — Generico\r\n');
    expect(ics).toContain('DESCRIPTION:Chiusura\\; chiavi\\, allarme\\nControllare cassa\r\n');
  });
});
