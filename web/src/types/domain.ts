export type AppRole = 'manager' | 'employee';

export type UnavailabilityKind = 'ferie' | 'permesso' | 'indisponibilita';

export type UnavailabilityStatus = 'pending' | 'approved' | 'rejected';

export type SwapStatus =
  | 'open'
  | 'pending_colleague'
  | 'pending_manager'
  | 'approved'
  | 'declined_by_colleague'
  | 'rejected'
  | 'cancelled';

export interface Department {
  readonly id: string;
  readonly name: string;
  readonly createdAt: string;
}

export interface OperationalRole {
  readonly id: string;
  readonly name: string;
  readonly departmentId: string | null;
  readonly createdAt: string;
}

export interface Profile {
  readonly id: string;
  readonly fullName: string;
  readonly email: string;
  readonly appRole: AppRole;
  readonly jobRole: string;
  readonly departmentId: string | null;
  readonly contractWeeklyHours: number;
  readonly maxWeeklyHours: number;
  readonly minRestHours: number;
  readonly isActive: boolean;
  readonly createdAt: string;
}

export interface TeamMember {
  readonly id: string;
  readonly fullName: string;
  readonly jobRole: string;
  readonly departmentId: string | null;
  readonly appRole: AppRole;
  readonly isActive: boolean;
}

export interface Shift {
  readonly id: string;
  readonly employeeId: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly roleLabel: string | null;
  readonly notes: string | null;
  readonly createdBy: string | null;
}

export interface Unavailability {
  readonly id: string;
  readonly employeeId: string;
  readonly startDate: string;
  readonly endDate: string;
  readonly startTime: string | null;
  readonly endTime: string | null;
  readonly kind: UnavailabilityKind;
  readonly reason: string | null;
  readonly status: UnavailabilityStatus;
  readonly reviewedBy: string | null;
  readonly reviewedAt: string | null;
  readonly reviewNote: string | null;
  readonly createdAt: string;
}

export interface ShiftSwapRequest {
  readonly id: string;
  readonly shiftId: string;
  readonly requesterId: string;
  readonly targetEmployeeId: string | null;
  readonly targetShiftId: string | null;
  readonly note: string | null;
  readonly status: SwapStatus;
  readonly colleagueRespondedAt: string | null;
  readonly reviewedBy: string | null;
  readonly reviewedAt: string | null;
  readonly reviewNote: string | null;
  readonly createdAt: string;
}

export interface CopyWeekSkippedItem {
  readonly employeeName: string;
  readonly startsAt: string;
  readonly reason: string;
}

export interface CopyWeekResult {
  readonly copiedCount: number;
  readonly skippedCount: number;
  readonly skipped: readonly CopyWeekSkippedItem[];
}

export interface DeactivateResult {
  readonly employeeId: string;
  readonly removedFutureShifts: number;
  readonly cancelledSwaps: number;
  readonly rejectedUnavailabilities: number;
}

export type DomainErrorCode =
  | 'CONFIG_MISSING'
  | 'ABORTED'
  | 'TIMEOUT'
  | 'NETWORK'
  | 'AUTH'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'OVERLAP'
  | 'REST_VIOLATION'
  | 'WEEKLY_HOURS_EXCEEDED'
  | 'MAX_SHIFT_DURATION'
  | 'UNAVAILABILITY_CONFLICT'
  | 'SHIFTS_EXIST_IN_PERIOD'
  | 'UNAVAILABILITY_OVERLAP'
  | 'REVIEW_NOTE_REQUIRED'
  | 'LAST_ACTIVE_MANAGER'
  | 'STALE_STATE'
  | 'SELF_CLAIM_FORBIDDEN'
  | 'EMPLOYEE_INACTIVE'
  | 'DUPLICATE_ACTIVE_SWAP'
  | 'VALIDATION'
  | 'UNKNOWN';

export interface AppError {
  readonly code: DomainErrorCode;
  readonly message: string;
  readonly detail?: string;
}
