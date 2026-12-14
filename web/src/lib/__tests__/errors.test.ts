import { describe, expect, it } from 'vitest';
import { mapUnknownError } from '../errors';

describe('mapUnknownError', () => {
  it('mappa l exclusion violation 23P01 a OVERLAP', () => {
    const err = mapUnknownError({
      code: '23P01',
      message: 'conflicting key value violates exclusion constraint "shifts_no_overlap_excl"',
    });
    expect(err.code).toBe('OVERLAP');
  });

  it('mappa le eccezioni di dominio P0001 e 22023 in errori leggibili', () => {
    expect(mapUnknownError({ code: 'P0001', message: 'REST_PERIOD_VIOLATION: ...' }).code).toBe(
      'REST_VIOLATION',
    );
    expect(mapUnknownError({ code: 'P0001', message: 'WEEKLY_HOURS_EXCEEDED: ...' }).code).toBe(
      'WEEKLY_HOURS_EXCEEDED',
    );
    expect(mapUnknownError({ code: 'P0001', message: 'UNAVAILABILITY_CONFLICT: ...' }).code).toBe(
      'UNAVAILABILITY_CONFLICT',
    );
    expect(mapUnknownError({ code: '22023', message: 'REVIEW_NOTE_REQUIRED: ...' }).code).toBe(
      'REVIEW_NOTE_REQUIRED',
    );
    expect(mapUnknownError({ code: 'P0001', message: 'LAST_ACTIVE_MANAGER: ...' }).code).toBe(
      'LAST_ACTIVE_MANAGER',
    );
  });

  it('distingue timeout e abort', () => {
    expect(mapUnknownError(new DOMException('Timeout', 'TimeoutError')).code).toBe('TIMEOUT');
    expect(mapUnknownError(new DOMException('Aborted', 'AbortError')).code).toBe('ABORTED');
  });

  it('mappa il vincolo check unavailabilities_max_span a VALIDATION', () => {
    const err = mapUnknownError({
      code: '23514',
      message: 'new row for relation "unavailabilities" violates check constraint "unavailabilities_max_span"',
    });
    expect(err.code).toBe('VALIDATION');
    expect(err.message).toContain('60 giorni');
  });
});
