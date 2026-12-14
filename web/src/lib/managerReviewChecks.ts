import {
  addDaysIso,
  formatRomeDateKey,
  getIsoWeekMonday,
  shiftDurationHours,
  toRomeIsoTimestamp,
} from './dates';
import { computeWeekHours, roundHours2, type ShiftCheckSeverity } from './shiftChecks';
import { evaluateIncomingSwapForEmployee, type IncomingSwapEvaluation } from './swapChecks';
import type {
  Department,
  Profile,
  Shift,
  ShiftSwapRequest,
  Unavailability,
} from '../types/domain';

export interface DateIsoRange {
  readonly startDate: string;
  readonly endDate: string;
}

export interface ShiftFetchPlan {
  readonly employeeIds: readonly string[];
  readonly ranges: readonly DateIsoRange[];
}

export interface RequesterTransferImpact {
  readonly weekMonday: string;
  readonly beforeHours: number | null;
  readonly afterHours: number | null;
  readonly deltaHours: number;
  readonly contractWeeklyHours: number;
  readonly maxWeeklyHours: number;
  readonly inLoadedWindow: boolean;
  readonly isActive: boolean;
}

export interface ManagerSwapReviewEvaluation {
  readonly severity: ShiftCheckSeverity;
  readonly isStale: boolean;
  readonly isPastShift: boolean;
  readonly isOneToOne: boolean;
  readonly staleReasons: readonly string[];
  readonly requesterImpact: RequesterTransferImpact | IncomingSwapEvaluation | null;
  readonly targetImpact: IncomingSwapEvaluation | null;
}

export interface ConcurrentAbsenceItem {
  readonly unavailability: Unavailability;
  readonly employeeName: string;
  readonly isSameDepartment: boolean;
}

export interface ManagerReviewIssue {
  readonly code: string;
  readonly severity: ShiftCheckSeverity;
  readonly message: string;
}

export interface ManagerUnavailabilityReviewEvaluation {
  readonly severity: ShiftCheckSeverity;
  readonly inLoadedWindow: boolean;
  readonly conflictingShifts: readonly Shift[];
  readonly concurrentAbsences: readonly ConcurrentAbsenceItem[];
  readonly scopeLabel: string;
  readonly hasDepartmentScope: boolean;
  readonly issues: readonly ManagerReviewIssue[];
}

export interface BuildShiftFetchPlanParams {
  readonly pendingSwaps: readonly ShiftSwapRequest[];
  readonly pendingUnavails: readonly Unavailability[];
  readonly shiftsById: ReadonlyMap<string, Shift>;
  readonly maxRanges?: number;
}

export interface EvaluateManagerSwapReviewParams {
  readonly swap: ShiftSwapRequest;
  readonly shiftsById: ReadonlyMap<string, Shift>;
  readonly profilesById: ReadonlyMap<string, Profile>;
  readonly allShifts: readonly Shift[];
  readonly approvedUnavailabilities: readonly Unavailability[];
  readonly loadedRanges: readonly DateIsoRange[];
  readonly nowMs?: number;
}

export interface EvaluateManagerUnavailabilityReviewParams {
  readonly unavailability: Unavailability;
  readonly employee: Profile | undefined;
  readonly profilesById: ReadonlyMap<string, Profile>;
  readonly departmentsById: ReadonlyMap<string, Department>;
  readonly allShifts: readonly Shift[];
  readonly allUnavailabilities: readonly Unavailability[];
  readonly loadedRanges: readonly DateIsoRange[];
}

const DATE_ISO_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_HM_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const MAX_CHUNK_DAYS = 65;
const COALESCE_GAP_DAYS = 3;
const DEFAULT_MAX_RANGES = 6;

const SEVERITY_RANK: Readonly<Record<ShiftCheckSeverity, number>> = {
  ok: 0,
  info: 1,
  warn: 2,
  danger: 3,
};

function maxSeverity(a: ShiftCheckSeverity, b: ShiftCheckSeverity): ShiftCheckSeverity {
  return SEVERITY_RANK[a] >= SEVERITY_RANK[b] ? a : b;
}

function isValidDateIso(value: string): boolean {
  if (!DATE_ISO_PATTERN.test(value)) {
    return false;
  }
  const parts = value.split('-').map(Number);
  const y = parts[0];
  const m = parts[1];
  const d = parts[2];
  if (y === undefined || m === undefined || d === undefined) {
    return false;
  }
  const utc = new Date(Date.UTC(y, m - 1, d));
  return utc.getUTCFullYear() === y && utc.getUTCMonth() === m - 1 && utc.getUTCDate() === d;
}

function isValidTimeHm(value: string): boolean {
  return TIME_HM_PATTERN.test(value);
}

function parseUtcDateMs(dateIso: string): number {
  const parts = dateIso.split('-').map(Number);
  const y = parts[0] ?? 1970;
  const m = parts[1] ?? 1;
  const d = parts[2] ?? 1;
  return Date.UTC(y, m - 1, d);
}

function diffDaysIso(startDate: string, endDate: string): number {
  return Math.round((parseUtcDateMs(endDate) - parseUtcDateMs(startDate)) / 86_400_000);
}

function hasValidShiftBounds(shift: Shift | null | undefined): shift is Shift {
  if (!shift) {
    return false;
  }
  const startMs = Date.parse(shift.startsAt);
  const endMs = Date.parse(shift.endsAt);
  return Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs;
}

function isIntervalCoveredByRanges(
  requiredStart: string,
  requiredEnd: string,
  loadedRanges: readonly DateIsoRange[],
): boolean {
  if (requiredEnd < requiredStart || loadedRanges.length === 0) {
    return false;
  }
  const sorted = [...loadedRanges]
    .filter((r) => isValidDateIso(r.startDate) && isValidDateIso(r.endDate) && r.endDate >= r.startDate)
    .sort((a, b) => a.startDate.localeCompare(b.startDate));

  let coveredEnd: string | null = null;
  for (const r of sorted) {
    if (coveredEnd === null) {
      if (r.startDate <= requiredStart) {
        coveredEnd = r.endDate;
      }
    } else if (r.startDate <= addDaysIso(coveredEnd, 1)) {
      if (r.endDate > coveredEnd) {
        coveredEnd = r.endDate;
      }
    }
    if (coveredEnd !== null && coveredEnd >= requiredEnd) {
      return true;
    }
  }
  return false;
}

/**
 * Pianifica gli intervalli date (inclusivi) da caricare per valutare cambi turno e assenze pendenti,
 * unendo intervalli sovrapposti o distanti al più 3 giorni, spezzando blocchi > 65 giorni e
 * applicando un tetto massimo al numero di query.
 */
export function buildShiftFetchPlan(params: BuildShiftFetchPlanParams): ShiftFetchPlan {
  const { pendingSwaps, pendingUnavails, shiftsById, maxRanges = DEFAULT_MAX_RANGES } = params;

  const employeeIdSet = new Set<string>();
  const rawRanges: DateIsoRange[] = [];

  const pushWeekRangeForShift = (shift: Shift | undefined) => {
    if (!hasValidShiftBounds(shift)) {
      return;
    }
    const weekMonday = getIsoWeekMonday(formatRomeDateKey(shift.startsAt));
    rawRanges.push({
      startDate: addDaysIso(weekMonday, -1),
      endDate: addDaysIso(weekMonday, 7),
    });
  };

  for (const sw of pendingSwaps) {
    employeeIdSet.add(sw.requesterId);
    if (sw.targetEmployeeId) {
      employeeIdSet.add(sw.targetEmployeeId);
    }
    pushWeekRangeForShift(shiftsById.get(sw.shiftId));
    if (sw.targetShiftId) {
      pushWeekRangeForShift(shiftsById.get(sw.targetShiftId));
    }
  }

  for (const u of pendingUnavails) {
    employeeIdSet.add(u.employeeId);
    if (isValidDateIso(u.startDate) && isValidDateIso(u.endDate) && u.endDate >= u.startDate) {
      rawRanges.push({
        startDate: addDaysIso(u.startDate, -1),
        endDate: u.endDate,
      });
    }
  }

  const employeeIds = [...employeeIdSet];
  if (employeeIds.length === 0 || rawRanges.length === 0) {
    return { employeeIds, ranges: [] };
  }

  const sorted = [...rawRanges].sort((a, b) => {
    const startCmp = a.startDate.localeCompare(b.startDate);
    return startCmp !== 0 ? startCmp : a.endDate.localeCompare(b.endDate);
  });

  const merged: DateIsoRange[] = [];
  for (const next of sorted) {
    const last = merged[merged.length - 1];
    if (!last) {
      merged.push(next);
      continue;
    }
    const coalesceLimit = addDaysIso(last.endDate, COALESCE_GAP_DAYS);
    if (next.startDate <= coalesceLimit) {
      if (next.endDate > last.endDate) {
        merged[merged.length - 1] = {
          startDate: last.startDate,
          endDate: next.endDate,
        };
      }
    } else {
      merged.push(next);
    }
  }

  const chunked: DateIsoRange[] = [];
  for (const range of merged) {
    let cursor = range.startDate;
    while (diffDaysIso(cursor, range.endDate) + 1 > MAX_CHUNK_DAYS) {
      const chunkEnd = addDaysIso(cursor, MAX_CHUNK_DAYS - 1);
      chunked.push({ startDate: cursor, endDate: chunkEnd });
      cursor = addDaysIso(chunkEnd, 1);
    }
    chunked.push({ startDate: cursor, endDate: range.endDate });
  }

  const safeCap = Math.max(0, Math.floor(maxRanges));
  return {
    employeeIds,
    ranges: chunked.slice(0, safeCap),
  };
}

export function isIsoWeekCovered(
  weekMonday: string,
  loadedRanges: readonly DateIsoRange[],
): boolean {
  if (!isValidDateIso(weekMonday)) {
    return false;
  }
  return isIntervalCoveredByRanges(
    addDaysIso(weekMonday, -1),
    addDaysIso(weekMonday, 7),
    loadedRanges,
  );
}

export function isDatePeriodCovered(
  startDate: string,
  endDate: string,
  loadedRanges: readonly DateIsoRange[],
): boolean {
  if (!isValidDateIso(startDate) || !isValidDateIso(endDate) || endDate < startDate) {
    return false;
  }
  return isIntervalCoveredByRanges(addDaysIso(startDate, -1), endDate, loadedRanges);
}

/**
 * Valuta una richiesta di cambio/cessione turno lato Manager su entrambi i dipendenti coinvolti.
 * Resta informativa: `review_shift_swap` su PostgreSQL è l'unica autorità transazionale.
 */
export function evaluateManagerSwapReview(
  params: EvaluateManagerSwapReviewParams,
): ManagerSwapReviewEvaluation {
  const {
    swap,
    shiftsById,
    profilesById,
    allShifts,
    approvedUnavailabilities,
    loadedRanges,
    nowMs = Date.now(),
  } = params;

  const offeredShift = shiftsById.get(swap.shiftId);
  const targetShift = swap.targetShiftId !== null ? shiftsById.get(swap.targetShiftId) : null;
  const isOneToOne = swap.targetShiftId !== null;

  const staleReasons: string[] = [];
  if (!offeredShift) {
    staleReasons.push('Il turno ceduto non è più disponibile.');
  } else if (!hasValidShiftBounds(offeredShift)) {
    staleReasons.push('Orari del turno ceduto non validi.');
  } else if (offeredShift.employeeId !== swap.requesterId) {
    staleReasons.push('Il turno ceduto ha cambiato assegnazione.');
  }

  if (swap.targetEmployeeId === null) {
    staleReasons.push('Manca il collega destinatario per la revisione.');
  }

  if (swap.targetShiftId !== null) {
    if (!targetShift) {
      staleReasons.push('Il turno proposto in cambio non è più disponibile.');
    } else if (!hasValidShiftBounds(targetShift)) {
      staleReasons.push('Orari del turno proposto in cambio non validi.');
    } else if (
      swap.targetEmployeeId !== null &&
      targetShift.employeeId !== swap.targetEmployeeId
    ) {
      staleReasons.push('Il turno proposto in cambio ha cambiato assegnazione.');
    }
  }

  const isPastShift =
    (hasValidShiftBounds(offeredShift) && Date.parse(offeredShift.startsAt) <= nowMs) ||
    (hasValidShiftBounds(targetShift) && Date.parse(targetShift.startsAt) <= nowMs);

  if (staleReasons.length > 0 || !hasValidShiftBounds(offeredShift) || swap.targetEmployeeId === null) {
    return {
      severity: 'danger',
      isStale: true,
      isPastShift,
      isOneToOne,
      staleReasons:
        staleReasons.length > 0
          ? staleReasons
          : ['Dati della richiesta non coerenti con i turni attuali.'],
      requesterImpact: null,
      targetImpact: null,
    };
  }

  const offeredWeekMonday = getIsoWeekMonday(formatRomeDateKey(offeredShift.startsAt));
  const targetWeekMonday = hasValidShiftBounds(targetShift)
    ? getIsoWeekMonday(formatRomeDateKey(targetShift.startsAt))
    : null;

  const candidateWeeks =
    targetWeekMonday && targetWeekMonday !== offeredWeekMonday
      ? [offeredWeekMonday, targetWeekMonday]
      : [offeredWeekMonday];
  const loadedWeekMondays = candidateWeeks.filter((week) =>
    isIsoWeekCovered(week, loadedRanges),
  );

  const targetProfile = profilesById.get(swap.targetEmployeeId);
  const requesterProfile = profilesById.get(swap.requesterId);

  const targetImpact: IncomingSwapEvaluation | null = targetProfile
    ? evaluateIncomingSwapForEmployee({
        employee: targetProfile,
        incomingShift: offeredShift,
        outgoingShift: targetShift,
        employeeShifts: allShifts.filter((s) => s.employeeId === targetProfile.id),
        approvedUnavailabilities,
        loadedWeekMondays,
        nowMs,
        allowPastShift: true,
      })
    : null;

  let requesterImpact: RequesterTransferImpact | IncomingSwapEvaluation | null = null;
  let requesterSeverity: ShiftCheckSeverity = 'info';

  if (isOneToOne && hasValidShiftBounds(targetShift)) {
    if (requesterProfile) {
      const evalReq = evaluateIncomingSwapForEmployee({
        employee: requesterProfile,
        incomingShift: targetShift,
        outgoingShift: offeredShift,
        employeeShifts: allShifts.filter((s) => s.employeeId === requesterProfile.id),
        approvedUnavailabilities,
        loadedWeekMondays,
        nowMs,
        allowPastShift: true,
      });
      requesterImpact = evalReq;
      requesterSeverity = evalReq.severity;
    }
  } else if (requesterProfile) {
    const inLoadedWindow = isIsoWeekCovered(offeredWeekMonday, loadedRanges);
    const offeredHours = shiftDurationHours(offeredShift);
    let beforeHours: number | null = null;
    let afterHours: number | null = null;

    if (inLoadedWindow) {
      const requesterShifts = allShifts.filter((s) => s.employeeId === requesterProfile.id);
      const hasOfferedInList = requesterShifts.some((s) => s.id === offeredShift.id);
      if (hasOfferedInList) {
        beforeHours = computeWeekHours(requesterShifts, offeredWeekMonday);
        afterHours = computeWeekHours(
          requesterShifts.filter((s) => s.id !== offeredShift.id),
          offeredWeekMonday,
        );
      } else {
        afterHours = computeWeekHours(requesterShifts, offeredWeekMonday);
        beforeHours = roundHours2(afterHours + offeredHours);
      }
    }

    requesterImpact = {
      weekMonday: offeredWeekMonday,
      beforeHours,
      afterHours,
      deltaHours: roundHours2(-offeredHours),
      contractWeeklyHours: requesterProfile.contractWeeklyHours,
      maxWeeklyHours: requesterProfile.maxWeeklyHours,
      inLoadedWindow,
      isActive: requesterProfile.isActive,
    };

    if (!requesterProfile.isActive) {
      requesterSeverity = 'danger';
    } else if (!inLoadedWindow) {
      requesterSeverity = 'info';
    } else {
      requesterSeverity = 'ok';
    }
  }

  const targetSeverity: ShiftCheckSeverity = targetImpact ? targetImpact.severity : 'info';
  const severity = maxSeverity(requesterSeverity, targetSeverity);

  return {
    severity,
    isStale: false,
    isPastShift,
    isOneToOne,
    staleReasons: [],
    requesterImpact,
    targetImpact,
  };
}

/**
 * Pre-verifica turni in conflitto (replicando `private.validate_unavailability_approval`) e
 * assenze concorrenti di reparto/team per una richiesta di assenza/permesso in attesa.
 */
export function evaluateManagerUnavailabilityReview(
  params: EvaluateManagerUnavailabilityReviewParams,
): ManagerUnavailabilityReviewEvaluation {
  const {
    unavailability: u,
    employee,
    profilesById,
    departmentsById,
    allShifts,
    allUnavailabilities,
    loadedRanges,
  } = params;

  const hasDepartmentScope = employee !== undefined && employee.departmentId !== null;
  const departmentName =
    hasDepartmentScope && employee.departmentId
      ? (departmentsById.get(employee.departmentId)?.name ?? 'assegnato')
      : null;
  const scopeLabel = hasDepartmentScope
    ? `nel reparto ${departmentName}`
    : 'nel team (reparto non assegnato)';

  const hasValidDates =
    isValidDateIso(u.startDate) && isValidDateIso(u.endDate) && u.endDate >= u.startDate;
  const hasAnyTime = u.startTime !== null || u.endTime !== null;
  const hasValidTimes =
    !hasAnyTime ||
    (u.startTime !== null &&
      u.endTime !== null &&
      isValidTimeHm(u.startTime) &&
      isValidTimeHm(u.endTime) &&
      u.endTime > u.startTime);

  if (!hasValidDates || !hasValidTimes) {
    return {
      severity: 'info',
      inLoadedWindow: false,
      conflictingShifts: [],
      concurrentAbsences: [],
      scopeLabel,
      hasDepartmentScope,
      issues: [
        {
          code: 'INVALID_INPUT',
          severity: 'info',
          message: 'Intervallo date o fascia oraria non validi per la pre-verifica.',
        },
      ],
    };
  }

  const issues: ManagerReviewIssue[] = [];
  const inLoadedWindow = isDatePeriodCovered(u.startDate, u.endDate, loadedRanges);
  const conflictingShifts: Shift[] = [];

  if (!inLoadedWindow) {
    issues.push({
      code: 'OUT_OF_PREVIEW_WINDOW',
      severity: 'info',
      message:
        'Turni del periodo fuori dalla finestra caricata: il database verificherà eventuali conflitti all’approvazione.',
    });
  } else {
    const isHourlySlot = u.startTime !== null && u.endTime !== null;
    const permStartMs =
      isHourlySlot && u.startTime !== null
        ? Date.parse(toRomeIsoTimestamp(u.startDate, u.startTime))
        : NaN;
    const permEndMs =
      isHourlySlot && u.endTime !== null
        ? Date.parse(toRomeIsoTimestamp(u.startDate, u.endTime))
        : NaN;

    for (const shift of allShifts) {
      if (shift.employeeId !== u.employeeId || !hasValidShiftBounds(shift)) {
        continue;
      }

      if (!isHourlySlot) {
        const shiftStartDate = formatRomeDateKey(shift.startsAt);
        const shiftEndDate = formatRomeDateKey(new Date(Date.parse(shift.endsAt) - 1));
        if (shiftStartDate <= u.endDate && shiftEndDate >= u.startDate) {
          conflictingShifts.push(shift);
        }
      } else if (Number.isFinite(permStartMs) && Number.isFinite(permEndMs)) {
        const shiftStartMs = Date.parse(shift.startsAt);
        const shiftEndMs = Date.parse(shift.endsAt);
        if (shiftStartMs < permEndMs && permStartMs < shiftEndMs) {
          conflictingShifts.push(shift);
        }
      }
    }

    conflictingShifts.sort((a, b) => a.startsAt.localeCompare(b.startsAt));

    if (conflictingShifts.length > 0) {
      issues.push({
        code: 'SHIFTS_EXIST_IN_PERIOD',
        severity: 'danger',
        message:
          conflictingShifts.length === 1
            ? 'Esiste 1 turno assegnato in conflitto con il periodo richiesto: rimuovilo o scambialo prima di approvare.'
            : `Esistono ${conflictingShifts.length} turni assegnati in conflitto con il periodo richiesto: rimuovili o scambiali prima di approvare.`,
      });
    }
  }

  const concurrentAbsences: ConcurrentAbsenceItem[] = [];
  for (const other of allUnavailabilities) {
    if (other.id === u.id || other.employeeId === u.employeeId) {
      continue;
    }
    if (other.status !== 'approved' && other.status !== 'pending') {
      continue;
    }
    if (
      !isValidDateIso(other.startDate) ||
      !isValidDateIso(other.endDate) ||
      other.endDate < other.startDate
    ) {
      continue;
    }
    const colleague = profilesById.get(other.employeeId);
    if (!colleague || !colleague.isActive) {
      continue;
    }
    if (hasDepartmentScope && colleague.departmentId !== employee.departmentId) {
      continue;
    }
    if (!(other.startDate <= u.endDate && other.endDate >= u.startDate)) {
      continue;
    }

    if (
      u.startTime !== null &&
      u.endTime !== null &&
      other.startTime !== null &&
      other.endTime !== null
    ) {
      if (!isValidTimeHm(other.startTime) || !isValidTimeHm(other.endTime)) {
        continue;
      }
      if (!(other.startTime < u.endTime && u.startTime < other.endTime)) {
        continue;
      }
    }

    concurrentAbsences.push({
      unavailability: other,
      employeeName: colleague.fullName,
      isSameDepartment: hasDepartmentScope && colleague.departmentId === employee.departmentId,
    });
  }

  concurrentAbsences.sort((a, b) => {
    if (a.unavailability.status !== b.unavailability.status) {
      return a.unavailability.status === 'approved' ? -1 : 1;
    }
    const dateCmp = a.unavailability.startDate.localeCompare(b.unavailability.startDate);
    return dateCmp !== 0 ? dateCmp : a.employeeName.localeCompare(b.employeeName);
  });

  if (concurrentAbsences.length > 0) {
    let approvedCount = 0;
    let pendingCount = 0;
    for (const item of concurrentAbsences) {
      if (item.unavailability.status === 'approved') {
        approvedCount += 1;
      } else {
        pendingCount += 1;
      }
    }
    const parts: string[] = [];
    if (approvedCount > 0) {
      parts.push(approvedCount === 1 ? '1 approvata' : `${approvedCount} approvate`);
    }
    if (pendingCount > 0) {
      parts.push(pendingCount === 1 ? '1 in attesa' : `${pendingCount} in attesa`);
    }
    issues.push({
      code: 'CONCURRENT_ABSENCES',
      severity: 'warn',
      message: `Assenze concorrenti ${scopeLabel}: ${parts.join(', ')}.`,
    });
  }

  let severity: ShiftCheckSeverity = 'ok';
  for (const issue of issues) {
    severity = maxSeverity(severity, issue.severity);
  }

  return {
    severity,
    inLoadedWindow,
    conflictingShifts,
    concurrentAbsences,
    scopeLabel,
    hasDepartmentScope,
    issues,
  };
}
