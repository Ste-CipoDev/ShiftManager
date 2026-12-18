import { describe, expect, it } from 'vitest';
import type { Profile, ShiftSwapRequest, Unavailability } from '../types/domain';
import {
  DEFAULT_HISTORY_FILTERS,
  filterHistorySwaps,
  filterHistoryUnavailabilities,
  hasActiveHistoryFilters,
  matchesHistoryStatus,
} from './requestHistory';

function makeProfile(id: string, fullName: string): Profile {
  return {
    id,
    fullName,
    email: `${id}@example.test`,
    appRole: 'employee',
    jobRole: 'Cassa',
    departmentId: 'dept-1',
    contractWeeklyHours: 40,
    maxWeeklyHours: 48,
    minRestHours: 11,
    isActive: true,
    createdAt: '2026-12-01T08:00:00Z',
  };
}

function makeSwap(overrides: Partial<ShiftSwapRequest>): ShiftSwapRequest {
  return {
    id: 'sw-default',
    shiftId: 'sh-1',
    requesterId: 'emp-1',
    targetEmployeeId: 'emp-2',
    targetShiftId: 'sh-2',
    note: null,
    status: 'approved',
    colleagueRespondedAt: '2026-12-10T10:00:00Z',
    reviewedBy: 'mgr-1',
    reviewedAt: '2026-12-10T12:00:00Z',
    reviewNote: null,
    createdAt: '2026-12-10T08:00:00Z',
    ...overrides,
  };
}

function makeUnavailability(overrides: Partial<Unavailability>): Unavailability {
  return {
    id: 'un-default',
    employeeId: 'emp-1',
    startDate: '2026-12-20',
    endDate: '2026-12-21',
    startTime: null,
    endTime: null,
    kind: 'ferie',
    reason: null,
    status: 'approved',
    reviewedBy: 'mgr-1',
    reviewedAt: '2026-12-11T12:00:00Z',
    reviewNote: null,
    createdAt: '2026-12-11T08:00:00Z',
    ...overrides,
  };
}

const profiles = new Map<string, Profile>([
  ['emp-1', makeProfile('emp-1', 'Giulia Bianchi')],
  ['emp-2', makeProfile('emp-2', 'Luca Verdi')],
  ['emp-3', makeProfile('emp-3', 'Sara Neri')],
]);

const swaps: readonly ShiftSwapRequest[] = [
  makeSwap({
    id: 'sw-approved',
    requesterId: 'emp-1',
    targetEmployeeId: 'emp-2',
    note: 'Visita medica',
    reviewNote: 'Cambio compatibile',
    status: 'approved',
  }),
  makeSwap({
    id: 'sw-rejected',
    requesterId: 'emp-2',
    targetEmployeeId: 'emp-3',
    status: 'rejected',
    reviewNote: 'Riposo insufficiente',
  }),
  makeSwap({
    id: 'sw-declined',
    requesterId: 'emp-3',
    targetEmployeeId: 'emp-1',
    status: 'declined_by_colleague',
    note: 'Indisponibile quel giorno',
  }),
  makeSwap({
    id: 'sw-cancelled',
    requesterId: 'missing-emp',
    targetEmployeeId: null,
    status: 'cancelled',
    note: 'Richiesta ritirata',
  }),
];

const unavailabilities: readonly Unavailability[] = [
  makeUnavailability({
    id: 'un-approved',
    employeeId: 'emp-1',
    kind: 'ferie',
    reason: 'Settimana bianca',
    reviewNote: 'Approvato con anticipo',
    status: 'approved',
  }),
  makeUnavailability({
    id: 'un-rejected',
    employeeId: 'emp-2',
    kind: 'permesso',
    reason: 'Commissione personale',
    reviewNote: 'Copertura cassa assente',
    status: 'rejected',
  }),
  makeUnavailability({
    id: 'un-missing-profile',
    employeeId: 'missing-emp',
    kind: 'indisponibilita',
    reason: 'Formazione esterna',
    status: 'approved',
  }),
];

describe('requestHistory', () => {
  it('rileva correttamente quando i filtri sono attivi', () => {
    expect(hasActiveHistoryFilters(DEFAULT_HISTORY_FILTERS)).toBe(false);
    expect(hasActiveHistoryFilters({ ...DEFAULT_HISTORY_FILTERS, searchQuery: '   ' })).toBe(false);
    expect(hasActiveHistoryFilters({ ...DEFAULT_HISTORY_FILTERS, searchQuery: 'giulia' })).toBe(
      true,
    );
    expect(hasActiveHistoryFilters({ ...DEFAULT_HISTORY_FILTERS, status: 'approved' })).toBe(true);
    expect(hasActiveHistoryFilters({ ...DEFAULT_HISTORY_FILTERS, category: 'swaps' })).toBe(true);
  });

  it('mappa gli stati storici incluse le rinunce del collega sotto rejected', () => {
    expect(matchesHistoryStatus('approved', 'all')).toBe(true);
    expect(matchesHistoryStatus('approved', 'approved')).toBe(true);
    expect(matchesHistoryStatus('rejected', 'approved')).toBe(false);
    expect(matchesHistoryStatus('rejected', 'rejected')).toBe(true);
    expect(matchesHistoryStatus('declined_by_colleague', 'rejected')).toBe(true);
    expect(matchesHistoryStatus('cancelled', 'rejected')).toBe(false);
    expect(matchesHistoryStatus('cancelled', 'cancelled')).toBe(true);
    expect(matchesHistoryStatus('approved', 'cancelled')).toBe(false);
  });

  it('non esclude elementi con i filtri di default', () => {
    expect(filterHistorySwaps(swaps, profiles, DEFAULT_HISTORY_FILTERS)).toHaveLength(4);
    expect(
      filterHistoryUnavailabilities(unavailabilities, profiles, DEFAULT_HISTORY_FILTERS),
    ).toHaveLength(3);
  });

  it('filtra per esito inclusi rejected, declined_by_colleague e cancelled', () => {
    expect(
      filterHistorySwaps(swaps, profiles, {
        ...DEFAULT_HISTORY_FILTERS,
        status: 'approved',
      }).map((s) => s.id),
    ).toEqual(['sw-approved']);

    expect(
      filterHistorySwaps(swaps, profiles, {
        ...DEFAULT_HISTORY_FILTERS,
        status: 'rejected',
      }).map((s) => s.id),
    ).toEqual(['sw-rejected', 'sw-declined']);

    expect(
      filterHistorySwaps(swaps, profiles, {
        ...DEFAULT_HISTORY_FILTERS,
        status: 'cancelled',
      }).map((s) => s.id),
    ).toEqual(['sw-cancelled']);

    expect(
      filterHistoryUnavailabilities(unavailabilities, profiles, {
        ...DEFAULT_HISTORY_FILTERS,
        status: 'cancelled',
      }),
    ).toEqual([]);
  });

  it('filtra per categoria swaps o unavailabilities', () => {
    const swapsOnly = { ...DEFAULT_HISTORY_FILTERS, category: 'swaps' as const };
    const unavailsOnly = { ...DEFAULT_HISTORY_FILTERS, category: 'unavailabilities' as const };

    expect(filterHistorySwaps(swaps, profiles, swapsOnly)).toHaveLength(4);
    expect(filterHistoryUnavailabilities(unavailabilities, profiles, swapsOnly)).toEqual([]);

    expect(filterHistorySwaps(swaps, profiles, unavailsOnly)).toEqual([]);
    expect(filterHistoryUnavailabilities(unavailabilities, profiles, unavailsOnly)).toHaveLength(3);
  });

  it('cerca case-insensitive/trimmed su nomi, kind, note/reason e reviewNote gestendo profili assenti', () => {
    expect(
      filterHistorySwaps(swaps, profiles, {
        ...DEFAULT_HISTORY_FILTERS,
        searchQuery: '  VERDI  ',
      }).map((s) => s.id),
    ).toEqual(['sw-approved', 'sw-rejected']);

    expect(
      filterHistorySwaps(swaps, profiles, {
        ...DEFAULT_HISTORY_FILTERS,
        searchQuery: 'riposo insufficiente',
      }).map((s) => s.id),
    ).toEqual(['sw-rejected']);

    expect(
      filterHistorySwaps(swaps, profiles, {
        ...DEFAULT_HISTORY_FILTERS,
        searchQuery: 'ritirata',
      }).map((s) => s.id),
    ).toEqual(['sw-cancelled']);

    expect(
      filterHistoryUnavailabilities(unavailabilities, profiles, {
        ...DEFAULT_HISTORY_FILTERS,
        searchQuery: 'PERMESSO',
      }).map((u) => u.id),
    ).toEqual(['un-rejected']);

    expect(
      filterHistoryUnavailabilities(unavailabilities, profiles, {
        ...DEFAULT_HISTORY_FILTERS,
        searchQuery: 'formazione esterna',
      }).map((u) => u.id),
    ).toEqual(['un-missing-profile']);

    expect(
      filterHistoryUnavailabilities(unavailabilities, profiles, {
        ...DEFAULT_HISTORY_FILTERS,
        searchQuery: 'con anticipo',
      }).map((u) => u.id),
    ).toEqual(['un-approved']);
  });
});
