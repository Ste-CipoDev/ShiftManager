import {
  diffDaysIso,
  formatMinutesLabel,
  formatRomeDateKey,
  isDatePeriodCovered,
  isValidDateIso,
  isValidTimeHm,
  toRomeIsoTimestamp,
  type DateIsoRange,
} from './dates';
import { resolveOverallSeverity, type ShiftCheckSeverity } from './shiftChecks';
import { MAX_UNAVAILABILITY_SPAN_DAYS } from './validation';
import type { Shift, Unavailability, UnavailabilityKind } from '../types/domain';

export interface UnavailabilityInterval {
  readonly startDate: string;
  readonly endDate: string;
  readonly startTime: string | null;
  readonly endTime: string | null;
}

export type UnavailabilityDraftIssueCode =
  | 'INVALID_INPUT'
  | 'OVER_MAX_SPAN'
  | 'UNAVAILABILITY_OVERLAP'
  | 'SHIFTS_EXIST_IN_PERIOD'
  | 'LOADING_SHIFTS'
  | 'OUT_OF_PREVIEW_WINDOW';

export interface UnavailabilityDraftIssue {
  readonly code: UnavailabilityDraftIssueCode;
  readonly severity: Exclude<ShiftCheckSeverity, 'ok'>;
  readonly message: string;
}

export interface EvaluateUnavailabilityDraftParams {
  readonly employeeId: string;
  readonly kind: UnavailabilityKind;
  readonly startDate: string;
  readonly endDate: string;
  readonly useTimeSlot: boolean;
  readonly startTime: string;
  readonly endTime: string;
  readonly editingId: string | null;
  readonly existingUnavailabilities: readonly Unavailability[];
  readonly employeeShifts: readonly Shift[];
  readonly loadedRanges: readonly DateIsoRange[];
  readonly shiftsLoading?: boolean;
  readonly shiftsFetchError?: boolean;
}

export interface UnavailabilityDraftEvaluation {
  readonly severity: ShiftCheckSeverity;
  readonly inLoadedWindow: boolean;
  readonly calendarDays: number | null;
  readonly durationMinutes: number | null;
  readonly durationLabel: string | null;
  readonly overlappingRequests: readonly Unavailability[];
  readonly conflictingShifts: readonly Shift[];
  readonly issues: readonly UnavailabilityDraftIssue[];
}

function hasValidDates(interval: Pick<UnavailabilityInterval, 'startDate' | 'endDate'>): boolean {
  return (
    isValidDateIso(interval.startDate) &&
    isValidDateIso(interval.endDate) &&
    interval.endDate >= interval.startDate
  );
}

function hasValidTimeSlotOrEmpty(interval: UnavailabilityInterval): boolean {
  if (interval.startTime === null && interval.endTime === null) {
    return true;
  }
  if (interval.startTime === null || interval.endTime === null) {
    return false;
  }
  return (
    isValidTimeHm(interval.startTime) &&
    isValidTimeHm(interval.endTime) &&
    interval.endTime > interval.startTime
  );
}

/**
 * Verifica se due intervalli di assenza/permesso si sovrappongono su date e (se entrambi orari) su fascia [).
 */
export function doUnavailabilitiesOverlap(
  a: UnavailabilityInterval,
  b: UnavailabilityInterval,
): boolean {
  if (!hasValidDates(a) || !hasValidDates(b)) {
    return false;
  }
  if (!hasValidTimeSlotOrEmpty(a) || !hasValidTimeSlotOrEmpty(b)) {
    return false;
  }
  if (!(a.startDate <= b.endDate && b.startDate <= a.endDate)) {
    return false;
  }
  if (a.startTime !== null && a.endTime !== null && b.startTime !== null && b.endTime !== null) {
    return a.startTime < b.endTime && b.startTime < a.endTime;
  }
  return true;
}

/**
 * Restituisce i turni del dipendente in conflitto con l'intervallo di assenza/permesso, ordinati per `startsAt` crescente.
 */
export function findConflictingShiftsForUnavailability(
  target: UnavailabilityInterval & { readonly employeeId: string },
  shifts: readonly Shift[],
): readonly Shift[] {
  if (!hasValidDates(target) || !hasValidTimeSlotOrEmpty(target)) {
    return [];
  }

  const isHourlySlot = target.startTime !== null && target.endTime !== null;
  const permStartMs =
    isHourlySlot && target.startTime !== null
      ? Date.parse(toRomeIsoTimestamp(target.startDate, target.startTime))
      : NaN;
  const permEndMs =
    isHourlySlot && target.endTime !== null
      ? Date.parse(toRomeIsoTimestamp(target.startDate, target.endTime))
      : NaN;

  if (isHourlySlot && (!Number.isFinite(permStartMs) || !Number.isFinite(permEndMs))) {
    return [];
  }

  const conflicts: Shift[] = [];

  for (const shift of shifts) {
    if (shift.employeeId !== target.employeeId) {
      continue;
    }
    const shiftStartMs = Date.parse(shift.startsAt);
    const shiftEndMs = Date.parse(shift.endsAt);
    if (!Number.isFinite(shiftStartMs) || !Number.isFinite(shiftEndMs) || shiftEndMs <= shiftStartMs) {
      continue;
    }

    if (!isHourlySlot) {
      const shiftStartDate = formatRomeDateKey(shift.startsAt);
      const shiftEndDate = formatRomeDateKey(new Date(shiftEndMs - 1));
      if (shiftStartDate <= target.endDate && shiftEndDate >= target.startDate) {
        conflicts.push(shift);
      }
    } else if (shiftStartMs < permEndMs && permStartMs < shiftEndMs) {
      conflicts.push(shift);
    }
  }

  conflicts.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  return conflicts;
}

/**
 * Pre-verifica lato UI una bozza di assenza/permesso su durata massima, sovrapposizioni
 * con richieste pendenti/approvate e turni assegnati nella finestra caricata.
 * Resta informativa: il database PostgreSQL rimane l'unica autorità transazionale.
 */
export function evaluateUnavailabilityDraft(
  params: EvaluateUnavailabilityDraftParams,
): UnavailabilityDraftEvaluation {
  const {
    employeeId,
    kind,
    startDate,
    endDate,
    useTimeSlot,
    startTime,
    endTime,
    editingId,
    existingUnavailabilities,
    employeeShifts,
    loadedRanges,
    shiftsLoading = false,
    shiftsFetchError = false,
  } = params;

  const datesValid = isValidDateIso(startDate) && isValidDateIso(endDate) && endDate >= startDate;
  const diffDays = datesValid ? diffDaysIso(startDate, endDate) : null;
  const calendarDays = diffDays !== null ? diffDays + 1 : null;

  const slotCoherent = !useTimeSlot || (kind === 'permesso' && startDate === endDate);
  const timesValid =
    !useTimeSlot ||
    (isValidTimeHm(startTime) && isValidTimeHm(endTime) && endTime > startTime);

  let durationMinutes: number | null = null;
  if (datesValid && kind === 'permesso' && startDate === endDate && useTimeSlot && timesValid) {
    const startMs = Date.parse(toRomeIsoTimestamp(startDate, startTime));
    const endMs = Date.parse(toRomeIsoTimestamp(startDate, endTime));
    if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs) {
      durationMinutes = Math.round((endMs - startMs) / 60_000);
    }
  }

  let durationLabel: string | null = null;
  if (calendarDays !== null) {
    const daysText = calendarDays === 1 ? '1 giorno' : `${calendarDays} giorni`;
    durationLabel =
      durationMinutes !== null ? `${daysText} · ${formatMinutesLabel(durationMinutes)}` : daysText;
  }

  if (!datesValid || diffDays === null || !slotCoherent || !timesValid) {
    return {
      severity: 'info',
      inLoadedWindow: false,
      calendarDays,
      durationMinutes,
      durationLabel,
      overlappingRequests: [],
      conflictingShifts: [],
      issues: [
        {
          code: 'INVALID_INPUT',
          severity: 'info',
          message: 'Inserisci date e orari validi per verificare eventuali conflitti.',
        },
      ],
    };
  }

  const issues: UnavailabilityDraftIssue[] = [];
  const draftStartTime = useTimeSlot ? startTime : null;
  const draftEndTime = useTimeSlot ? endTime : null;

  if (diffDays > MAX_UNAVAILABILITY_SPAN_DAYS) {
    issues.push({
      code: 'OVER_MAX_SPAN',
      severity: 'danger',
      message:
        "L'intervallo tra data di inizio e fine non può superare 60 giorni (massimo 61 giorni di calendario).",
    });
  }

  const draftInterval: UnavailabilityInterval = {
    startDate,
    endDate,
    startTime: draftStartTime,
    endTime: draftEndTime,
  };

  const overlappingRequests = existingUnavailabilities
    .filter(
      (u) =>
        u.employeeId === employeeId &&
        u.id !== editingId &&
        (u.status === 'pending' || u.status === 'approved') &&
        doUnavailabilitiesOverlap(draftInterval, u),
    )
    .sort((a, b) => {
      const dateCmp = a.startDate.localeCompare(b.startDate);
      if (dateCmp !== 0) {
        return dateCmp;
      }
      return (a.startTime ?? '').localeCompare(b.startTime ?? '');
    });

  if (overlappingRequests.length > 0) {
    issues.push({
      code: 'UNAVAILABILITY_OVERLAP',
      severity: 'danger',
      message:
        overlappingRequests.length === 1
          ? 'Esiste già 1 richiesta pendente o approvata che si sovrappone a questo periodo.'
          : `Esistono già ${overlappingRequests.length} richieste pendenti o approvate che si sovrappongono a questo periodo.`,
    });
  }

  let inLoadedWindow = false;
  let conflictingShifts: readonly Shift[] = [];

  if (diffDays <= MAX_UNAVAILABILITY_SPAN_DAYS) {
    if (shiftsLoading) {
      issues.push({
        code: 'LOADING_SHIFTS',
        severity: 'info',
        message: 'Verifica dei turni assegnati nel periodo in corso...',
      });
    } else if (shiftsFetchError || !isDatePeriodCovered(startDate, endDate, loadedRanges)) {
      issues.push({
        code: 'OUT_OF_PREVIEW_WINDOW',
        severity: 'info',
        message: shiftsFetchError
          ? 'Impossibile verificare tutti i turni del periodo al momento: il database controllerà eventuali conflitti.'
          : 'Turni del periodo fuori dalla finestra già caricata: il database controllerà eventuali conflitti.',
      });
    } else {
      inLoadedWindow = true;
      conflictingShifts = findConflictingShiftsForUnavailability(
        {
          employeeId,
          ...draftInterval,
        },
        employeeShifts,
      );
      if (conflictingShifts.length > 0) {
        issues.push({
          code: 'SHIFTS_EXIST_IN_PERIOD',
          severity: 'warn',
          message:
            conflictingShifts.length === 1
              ? 'Hai 1 turno assegnato in conflitto con il periodo selezionato.'
              : `Hai ${conflictingShifts.length} turni assegnati in conflitto con il periodo selezionato.`,
        });
      }
    }
  }

  const severity = resolveOverallSeverity(
    issues.map((issue) => ({
      code: 'INVALID_INPUT',
      severity: issue.severity,
      message: issue.message,
    })),
  );

  return {
    severity,
    inLoadedWindow,
    calendarDays,
    durationMinutes,
    durationLabel,
    overlappingRequests,
    conflictingShifts,
    issues,
  };
}
