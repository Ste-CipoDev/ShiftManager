import { describe, expect, it } from 'vitest';
import {
  decodeCopyWeekResult,
  decodeProfile,
  decodeShift,
  decodeUnavailability,
  validateUnavailabilityInput,
} from '../validation';

describe('validation decoders', () => {
  it('decodifica correttamente un profilo valido con numeri o stringhe numeriche', () => {
    const res = decodeProfile({
      id: 'u1',
      full_name: 'Sara Neri',
      email: 'sara@shiftmanager.demo',
      app_role: 'employee',
      job_role: 'Sala',
      department_id: null,
      contract_weekly_hours: '24.00',
      max_weekly_hours: 36,
      min_rest_hours: 11,
      is_active: true,
      created_at: '2026-12-11T10:00:00Z',
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.contractWeeklyHours).toBe(24);
      expect(res.value.maxWeeklyHours).toBe(36);
    }
  });

  it('rifiuta un profilo con app_role non valido', () => {
    const res = decodeProfile({
      id: 'u1',
      full_name: 'Test',
      email: 't@t.it',
      app_role: 'superadmin',
      job_role: 'Cassa',
      department_id: null,
      contract_weekly_hours: 40,
      max_weekly_hours: 48,
      min_rest_hours: 11,
      is_active: true,
      created_at: '2026-12-11T10:00:00Z',
    });

    expect(res.ok).toBe(false);
  });

  it('accetta role_label null sui turni generici', () => {
    const res = decodeShift({
      id: 's1',
      employee_id: 'e1',
      starts_at: '2026-12-11T07:00:00Z',
      ends_at: '2026-12-11T15:00:00Z',
      role_label: null,
      notes: null,
      created_by: null,
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.roleLabel).toBeNull();
    }
  });

  it('normalizza i campi TIME sui permessi orari', () => {
    const res = decodeUnavailability({
      id: 'un1',
      employee_id: 'e1',
      start_date: '2026-12-11',
      end_date: '2026-12-11',
      start_time: '09:00:00',
      end_time: '12:30:00',
      kind: 'permesso',
      reason: 'Visita',
      status: 'approved',
      reviewed_by: 'm1',
      reviewed_at: '2026-12-10T10:00:00Z',
      review_note: null,
      created_at: '2026-12-10T09:00:00Z',
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.startTime).toBe('09:00');
      expect(res.value.endTime).toBe('12:30');
    }
  });

  it('decodifica il report della copia settimana', () => {
    const res = decodeCopyWeekResult({
      copied_count: 5,
      skipped_count: 1,
      skipped: [
        {
          employee_name: 'Giulia Bianchi',
          starts_at: '2026-12-16T08:00:00Z',
          reason: 'UNAVAILABILITY_CONFLICT',
        },
      ],
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.copiedCount).toBe(5);
      expect(res.value.skipped[0]?.employeeName).toBe('Giulia Bianchi');
    }
  });

  it('valida i permessi orari solo su giornata singola e orario crescente', () => {
    const invalidMultiDay = validateUnavailabilityInput({
      kind: 'permesso',
      startDate: '2026-12-11',
      endDate: '2026-12-12',
      useTimeSlot: true,
      startTime: '09:00',
      endTime: '12:00',
    });
    expect(invalidMultiDay?.code).toBe('VALIDATION');

    const valid = validateUnavailabilityInput({
      kind: 'permesso',
      startDate: '2026-12-11',
      endDate: '2026-12-11',
      useTimeSlot: true,
      startTime: '09:00',
      endTime: '12:00',
    });
    expect(valid).toBeNull();
  });

  it('valida formato calendario, orari HH:MM e limite esatto 60 vs 61 giorni di span', () => {
    expect(
      validateUnavailabilityInput({
        kind: 'ferie',
        startDate: '2026-02-30',
        endDate: '2026-03-01',
        useTimeSlot: false,
        startTime: '09:00',
        endTime: '12:00',
      })?.code,
    ).toBe('VALIDATION');

    expect(
      validateUnavailabilityInput({
        kind: 'permesso',
        startDate: '2026-12-11',
        endDate: '2026-12-11',
        useTimeSlot: true,
        startTime: '25:00',
        endTime: '26:00',
      })?.code,
    ).toBe('VALIDATION');

    // Esattamente 60 giorni di differenza (61 giorni di calendario): valido
    expect(
      validateUnavailabilityInput({
        kind: 'ferie',
        startDate: '2026-01-01',
        endDate: '2026-03-02',
        useTimeSlot: false,
        startTime: '09:00',
        endTime: '12:00',
      }),
    ).toBeNull();

    // 61 giorni di differenza (62 giorni di calendario): rifiutato
    expect(
      validateUnavailabilityInput({
        kind: 'ferie',
        startDate: '2026-01-01',
        endDate: '2026-03-03',
        useTimeSlot: false,
        startTime: '09:00',
        endTime: '12:00',
      })?.code,
    ).toBe('VALIDATION');
  });
});
