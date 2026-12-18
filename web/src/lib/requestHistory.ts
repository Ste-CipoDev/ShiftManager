import type {
  Profile,
  ShiftSwapRequest,
  SwapStatus,
  Unavailability,
  UnavailabilityStatus,
} from '../types/domain';

export type HistoryCategoryFilter = 'all' | 'swaps' | 'unavailabilities';

export type HistoryStatusFilter = 'all' | 'approved' | 'rejected' | 'cancelled';

export interface HistoryFilters {
  readonly searchQuery: string;
  readonly status: HistoryStatusFilter;
  readonly category: HistoryCategoryFilter;
}

export const DEFAULT_HISTORY_FILTERS: HistoryFilters = {
  searchQuery: '',
  status: 'all',
  category: 'all',
};

export function hasActiveHistoryFilters(filters: HistoryFilters): boolean {
  return (
    filters.searchQuery.trim() !== '' ||
    filters.status !== 'all' ||
    filters.category !== 'all'
  );
}

export function matchesHistoryStatus(
  status: SwapStatus | UnavailabilityStatus,
  filter: HistoryStatusFilter,
): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'approved':
      return status === 'approved';
    case 'rejected':
      return status === 'rejected' || status === 'declined_by_colleague';
    case 'cancelled':
      return status === 'cancelled';
  }
}

function matchesQuery(query: string, candidates: readonly (string | null | undefined)[]): boolean {
  if (query === '') return true;
  return candidates.some((value) => (value ? value.toLowerCase().includes(query) : false));
}

export function filterHistorySwaps(
  swaps: readonly ShiftSwapRequest[],
  profilesById: ReadonlyMap<string, Profile>,
  filters: HistoryFilters,
): readonly ShiftSwapRequest[] {
  if (filters.category === 'unavailabilities') {
    return [];
  }

  const query = filters.searchQuery.trim().toLowerCase();

  return swaps.filter((sw) => {
    if (!matchesHistoryStatus(sw.status, filters.status)) {
      return false;
    }
    if (query === '') {
      return true;
    }
    const requesterName = profilesById.get(sw.requesterId)?.fullName;
    const targetName = sw.targetEmployeeId
      ? profilesById.get(sw.targetEmployeeId)?.fullName
      : undefined;

    return matchesQuery(query, [requesterName, targetName, sw.note, sw.reviewNote]);
  });
}

export function filterHistoryUnavailabilities(
  unavailabilities: readonly Unavailability[],
  profilesById: ReadonlyMap<string, Profile>,
  filters: HistoryFilters,
): readonly Unavailability[] {
  if (filters.category === 'swaps') {
    return [];
  }

  const query = filters.searchQuery.trim().toLowerCase();

  return unavailabilities.filter((u) => {
    if (!matchesHistoryStatus(u.status, filters.status)) {
      return false;
    }
    if (query === '') {
      return true;
    }
    const employeeName = profilesById.get(u.employeeId)?.fullName;

    return matchesQuery(query, [employeeName, u.kind, u.reason, u.reviewNote]);
  });
}
