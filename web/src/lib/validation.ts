import { diffDaysIso, isValidDateIso, isValidTimeHm } from './dates';
import { err, ok, type Result } from './result';
import type {
  AppError,
  AppRole,
  CopyWeekResult,
  CopyWeekSkippedItem,
  DeactivateResult,
  Department,
  OperationalRole,
  Profile,
  Shift,
  ShiftSwapRequest,
  SwapStatus,
  TeamMember,
  Unavailability,
  UnavailabilityKind,
  UnavailabilityStatus,
} from '../types/domain';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readString(obj: Record<string, unknown>, key: string): string | null {
  const val = obj[key];
  return typeof val === 'string' ? val : null;
}

function readNullableString(obj: Record<string, unknown>, key: string): string | null | undefined {
  const val = obj[key];
  if (val === null || val === undefined) {
    return null;
  }
  return typeof val === 'string' ? val : undefined;
}

function readNumber(obj: Record<string, unknown>, key: string): number | null {
  const val = obj[key];
  if (typeof val === 'number' && Number.isFinite(val)) {
    return val;
  }
  if (typeof val === 'string' && val.trim().length > 0) {
    const parsed = Number(val);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return null;
}

function readBoolean(obj: Record<string, unknown>, key: string): boolean | null {
  const val = obj[key];
  return typeof val === 'boolean' ? val : null;
}

function readEnum<T extends string>(
  obj: Record<string, unknown>,
  key: string,
  allowed: readonly T[],
): T | null {
  const raw = readString(obj, key);
  if (!raw) {
    return null;
  }
  for (const item of allowed) {
    if (item === raw) {
      return item;
    }
  }
  return null;
}

function normalizePgTime(value: unknown): string | null | undefined {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== 'string') {
    return undefined;
  }
  const match = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/.exec(value.trim());
  if (!match) {
    return undefined;
  }
  return `${match[1]}:${match[2]}`;
}

function validationError(entity: string): AppError {
  return {
    code: 'VALIDATION',
    message: `Risposta inattesa dal server durante la lettura di ${entity}.`,
  };
}

export function decodeArray<T>(
  raw: unknown,
  entity: string,
  decoder: (item: unknown) => Result<T, AppError>,
): Result<readonly T[], AppError> {
  if (!Array.isArray(raw)) {
    return err(validationError(entity));
  }
  const list: T[] = [];
  for (const item of raw) {
    const decoded = decoder(item);
    if (!decoded.ok) {
      return decoded;
    }
    list.push(decoded.value);
  }
  return ok(list);
}

export function decodeDepartment(raw: unknown): Result<Department, AppError> {
  if (!isRecord(raw)) return err(validationError('reparto'));
  const id = readString(raw, 'id');
  const name = readString(raw, 'name');
  const createdAt = readString(raw, 'created_at');
  if (!id || !name || !createdAt) return err(validationError('reparto'));
  return ok({ id, name, createdAt });
}

export function decodeOperationalRole(raw: unknown): Result<OperationalRole, AppError> {
  if (!isRecord(raw)) return err(validationError('ruolo operativo'));
  const id = readString(raw, 'id');
  const name = readString(raw, 'name');
  const departmentId = readNullableString(raw, 'department_id');
  const createdAt = readString(raw, 'created_at');
  if (!id || !name || departmentId === undefined || !createdAt) {
    return err(validationError('ruolo operativo'));
  }
  return ok({ id, name, departmentId, createdAt });
}

const APP_ROLES: readonly AppRole[] = ['manager', 'employee'];

export function decodeProfile(raw: unknown): Result<Profile, AppError> {
  if (!isRecord(raw)) return err(validationError('profilo'));
  const id = readString(raw, 'id');
  const fullName = readString(raw, 'full_name');
  const email = readString(raw, 'email');
  const appRole = readEnum(raw, 'app_role', APP_ROLES);
  const jobRole = readString(raw, 'job_role');
  const departmentId = readNullableString(raw, 'department_id');
  const contractWeeklyHours = readNumber(raw, 'contract_weekly_hours');
  const maxWeeklyHours = readNumber(raw, 'max_weekly_hours');
  const minRestHours = readNumber(raw, 'min_rest_hours');
  const isActive = readBoolean(raw, 'is_active');
  const createdAt = readString(raw, 'created_at');

  if (
    !id ||
    !fullName ||
    !email ||
    !appRole ||
    !jobRole ||
    departmentId === undefined ||
    contractWeeklyHours === null ||
    maxWeeklyHours === null ||
    minRestHours === null ||
    isActive === null ||
    !createdAt
  ) {
    return err(validationError('profilo'));
  }

  return ok({
    id,
    fullName,
    email,
    appRole,
    jobRole,
    departmentId,
    contractWeeklyHours,
    maxWeeklyHours,
    minRestHours,
    isActive,
    createdAt,
  });
}

export function decodeTeamMember(raw: unknown): Result<TeamMember, AppError> {
  if (!isRecord(raw)) return err(validationError('directory team'));
  const id = readString(raw, 'id');
  const fullName = readString(raw, 'full_name');
  const jobRole = readString(raw, 'job_role');
  const departmentId = readNullableString(raw, 'department_id');
  const appRole = readEnum(raw, 'app_role', APP_ROLES);
  const isActive = readBoolean(raw, 'is_active');

  if (!id || !fullName || !jobRole || departmentId === undefined || !appRole || isActive === null) {
    return err(validationError('directory team'));
  }

  return ok({ id, fullName, jobRole, departmentId, appRole, isActive });
}

export function decodeShift(raw: unknown): Result<Shift, AppError> {
  if (!isRecord(raw)) return err(validationError('turno'));
  const id = readString(raw, 'id');
  const employeeId = readString(raw, 'employee_id');
  const startsAt = readString(raw, 'starts_at');
  const endsAt = readString(raw, 'ends_at');
  const roleLabel = readNullableString(raw, 'role_label');
  const notes = readNullableString(raw, 'notes');
  const createdBy = readNullableString(raw, 'created_by');

  if (
    !id ||
    !employeeId ||
    !startsAt ||
    !endsAt ||
    roleLabel === undefined ||
    notes === undefined ||
    createdBy === undefined
  ) {
    return err(validationError('turno'));
  }

  return ok({ id, employeeId, startsAt, endsAt, roleLabel, notes, createdBy });
}

const UNAVAIL_KINDS: readonly UnavailabilityKind[] = ['ferie', 'permesso', 'indisponibilita'];
const UNAVAIL_STATUSES: readonly UnavailabilityStatus[] = ['pending', 'approved', 'rejected'];

export function decodeUnavailability(raw: unknown): Result<Unavailability, AppError> {
  if (!isRecord(raw)) return err(validationError('assenza/permesso'));
  const id = readString(raw, 'id');
  const employeeId = readString(raw, 'employee_id');
  const startDate = readString(raw, 'start_date');
  const endDate = readString(raw, 'end_date');
  const startTime = normalizePgTime(raw['start_time']);
  const endTime = normalizePgTime(raw['end_time']);
  const kind = readEnum(raw, 'kind', UNAVAIL_KINDS);
  const reason = readNullableString(raw, 'reason');
  const status = readEnum(raw, 'status', UNAVAIL_STATUSES);
  const reviewedBy = readNullableString(raw, 'reviewed_by');
  const reviewedAt = readNullableString(raw, 'reviewed_at');
  const reviewNote = readNullableString(raw, 'review_note');
  const createdAt = readString(raw, 'created_at');

  if (
    !id ||
    !employeeId ||
    !startDate ||
    !endDate ||
    startTime === undefined ||
    endTime === undefined ||
    !kind ||
    reason === undefined ||
    !status ||
    reviewedBy === undefined ||
    reviewedAt === undefined ||
    reviewNote === undefined ||
    !createdAt
  ) {
    return err(validationError('assenza/permesso'));
  }

  return ok({
    id,
    employeeId,
    startDate,
    endDate,
    startTime,
    endTime,
    kind,
    reason,
    status,
    reviewedBy,
    reviewedAt,
    reviewNote,
    createdAt,
  });
}

const SWAP_STATUSES: readonly SwapStatus[] = [
  'open',
  'pending_colleague',
  'pending_manager',
  'approved',
  'declined_by_colleague',
  'rejected',
  'cancelled',
];

export function decodeSwapRequest(raw: unknown): Result<ShiftSwapRequest, AppError> {
  if (!isRecord(raw)) return err(validationError('richiesta cambio turno'));
  const id = readString(raw, 'id');
  const shiftId = readString(raw, 'shift_id');
  const requesterId = readString(raw, 'requester_id');
  const targetEmployeeId = readNullableString(raw, 'target_employee_id');
  const targetShiftId = readNullableString(raw, 'target_shift_id');
  const note = readNullableString(raw, 'note');
  const status = readEnum(raw, 'status', SWAP_STATUSES);
  const colleagueRespondedAt = readNullableString(raw, 'colleague_responded_at');
  const reviewedBy = readNullableString(raw, 'reviewed_by');
  const reviewedAt = readNullableString(raw, 'reviewed_at');
  const reviewNote = readNullableString(raw, 'review_note');
  const createdAt = readString(raw, 'created_at');

  if (
    !id ||
    !shiftId ||
    !requesterId ||
    targetEmployeeId === undefined ||
    targetShiftId === undefined ||
    note === undefined ||
    !status ||
    colleagueRespondedAt === undefined ||
    reviewedBy === undefined ||
    reviewedAt === undefined ||
    reviewNote === undefined ||
    !createdAt
  ) {
    return err(validationError('richiesta cambio turno'));
  }

  return ok({
    id,
    shiftId,
    requesterId,
    targetEmployeeId,
    targetShiftId,
    note,
    status,
    colleagueRespondedAt,
    reviewedBy,
    reviewedAt,
    reviewNote,
    createdAt,
  });
}

export function decodeCopyWeekResult(raw: unknown): Result<CopyWeekResult, AppError> {
  if (!isRecord(raw)) return err(validationError('copia settimana'));
  const copiedCount = readNumber(raw, 'copied_count');
  const skippedCount = readNumber(raw, 'skipped_count');
  const rawSkipped = raw['skipped'];
  if (copiedCount === null || skippedCount === null || !Array.isArray(rawSkipped)) {
    return err(validationError('copia settimana'));
  }

  const skipped: CopyWeekSkippedItem[] = [];
  for (const item of rawSkipped) {
    if (!isRecord(item)) return err(validationError('copia settimana'));
    const employeeName = readString(item, 'employee_name');
    const startsAt = readString(item, 'starts_at');
    const reason = readString(item, 'reason');
    if (!employeeName || !startsAt || !reason) {
      return err(validationError('copia settimana'));
    }
    skipped.push({ employeeName, startsAt, reason });
  }

  return ok({ copiedCount, skippedCount, skipped });
}

export function decodeDeactivateResult(raw: unknown): Result<DeactivateResult, AppError> {
  if (!isRecord(raw)) return err(validationError('disattivazione dipendente'));
  const employeeId = readString(raw, 'employee_id');
  const removedFutureShifts = readNumber(raw, 'removed_future_shifts');
  const cancelledSwaps = readNumber(raw, 'cancelled_swaps');
  const rejectedUnavailabilities = readNumber(raw, 'rejected_unavailabilities');

  if (
    !employeeId ||
    removedFutureShifts === null ||
    cancelledSwaps === null ||
    rejectedUnavailabilities === null
  ) {
    return err(validationError('disattivazione dipendente'));
  }

  return ok({
    employeeId,
    removedFutureShifts,
    cancelledSwaps,
    rejectedUnavailabilities,
  });
}

export const MAX_UNAVAILABILITY_SPAN_DAYS = 60;

export function validateUnavailabilityInput(input: {
  kind: UnavailabilityKind;
  startDate: string;
  endDate: string;
  useTimeSlot: boolean;
  startTime: string;
  endTime: string;
}): AppError | null {
  if (!input.startDate || !input.endDate) {
    return { code: 'VALIDATION', message: 'Seleziona entrambe le date.' };
  }
  if (!isValidDateIso(input.startDate) || !isValidDateIso(input.endDate)) {
    return { code: 'VALIDATION', message: 'Inserisci date valide in formato AAAA-MM-GG.' };
  }
  if (input.endDate < input.startDate) {
    return { code: 'VALIDATION', message: 'La data di fine non può precedere la data di inizio.' };
  }
  if (diffDaysIso(input.startDate, input.endDate) > MAX_UNAVAILABILITY_SPAN_DAYS) {
    return {
      code: 'VALIDATION',
      message:
        "L'intervallo tra data di inizio e fine non può superare 60 giorni (massimo 61 giorni di calendario).",
    };
  }
  if (input.useTimeSlot) {
    if (input.kind !== 'permesso') {
      return { code: 'VALIDATION', message: 'La fascia oraria è consentita solo per i permessi.' };
    }
    if (input.startDate !== input.endDate) {
      return {
        code: 'VALIDATION',
        message: 'Un permesso orario deve iniziare e terminare nella stessa giornata.',
      };
    }
    if (!isValidTimeHm(input.startTime) || !isValidTimeHm(input.endTime)) {
      return {
        code: 'VALIDATION',
        message: 'Inserisci orari validi nel formato HH:MM.',
      };
    }
    if (input.endTime <= input.startTime) {
      return {
        code: 'VALIDATION',
        message: "L'orario di fine permesso deve essere successivo all'orario di inizio.",
      };
    }
  }
  return null;
}
