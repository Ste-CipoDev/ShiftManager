import {
  addDaysIso,
  computeShiftBoundsIso,
  formatHours,
  formatRomeDateKey,
  getIsoWeekMonday,
  shiftDurationHours,
  toRomeIsoTimestamp,
} from './dates';
import type { Profile, Shift, Unavailability } from '../types/domain';

export type ShiftCheckSeverity = 'ok' | 'warn' | 'danger' | 'info';

export type ShiftDraftIssueCode =
  | 'INVALID_INPUT'
  | 'INVALID_DURATION'
  | 'OUT_OF_LOADED_WEEK'
  | 'EMPLOYEE_UNAVAILABLE'
  | 'OVERLAP'
  | 'REST_VIOLATION'
  | 'WEEKLY_HOURS_EXCEEDED'
  | 'UNAVAILABILITY_CONFLICT'
  | 'OVER_CONTRACT';

export interface ShiftDraftIssue {
  readonly code: ShiftDraftIssueCode;
  readonly severity: Exclude<ShiftCheckSeverity, 'ok'>;
  readonly message: string;
}

export interface CandidateShiftEvaluation {
  readonly severity: ShiftCheckSeverity;
  readonly draftDurationHours: number;
  readonly currentWeekHours: number;
  readonly projectedWeekHours: number;
  readonly contractWeeklyHours: number;
  readonly maxWeeklyHours: number;
  readonly issues: readonly ShiftDraftIssue[];
}

export interface ShiftDraftEvaluation extends CandidateShiftEvaluation {
  readonly inLoadedWeek: boolean;
}

export interface EvaluateCandidateShiftAssignmentParams {
  readonly startsAt: string;
  readonly endsAt: string;
  readonly employee: Profile;
  readonly candidateShifts: readonly Shift[];
  readonly approvedUnavailabilities: readonly Unavailability[];
  readonly targetWeekMonday: string;
}

export interface EvaluateShiftDraftParams {
  readonly employee: Profile | undefined;
  readonly dateIso: string;
  readonly startTime: string;
  readonly endTime: string;
  readonly editingShiftId: string | null;
  readonly shifts: readonly Shift[];
  readonly approvedUnavailabilities: readonly Unavailability[];
  readonly loadedWeekMonday: string;
}

const DATE_ISO_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_HM_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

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

export function roundHours2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function floorHours1(value: number): number {
  return Math.floor(value * 10) / 10;
}

export function computeWeekHours(
  employeeShifts: readonly Shift[],
  targetWeekMonday: string,
): number {
  let total = 0;
  for (const shift of employeeShifts) {
    const shiftDateKey = formatRomeDateKey(shift.startsAt);
    if (getIsoWeekMonday(shiftDateKey) === targetWeekMonday) {
      total += shiftDurationHours(shift);
    }
  }
  return roundHours2(total);
}

export function resolveOverallSeverity(issues: readonly ShiftDraftIssue[]): ShiftCheckSeverity {
  if (issues.some((issue) => issue.severity === 'danger')) {
    return 'danger';
  }
  if (issues.some((issue) => issue.severity === 'warn')) {
    return 'warn';
  }
  if (issues.some((issue) => issue.severity === 'info')) {
    return 'info';
  }
  return 'ok';
}

function formatUnavailabilityLabel(unavail: Unavailability): string {
  if (unavail.kind === 'ferie') {
    return 'ferie approvate';
  }
  if (unavail.kind === 'permesso') {
    return unavail.startTime && unavail.endTime
      ? `permesso approvato (${unavail.startTime}–${unavail.endTime})`
      : 'permesso approvato';
  }
  return 'indisponibilità approvata';
}

/**
 * Valuta un turno candidato già validato rispetto a turni e assenze approvate del dipendente
 * nella settimana ISO `targetWeekMonday`. Usato sia dal modale Manager che dalle pre-verifiche scambi.
 */
export function evaluateCandidateShiftAssignment(
  params: EvaluateCandidateShiftAssignmentParams,
): CandidateShiftEvaluation {
  const {
    startsAt,
    endsAt,
    employee,
    candidateShifts,
    approvedUnavailabilities,
    targetWeekMonday,
  } = params;

  const startMs = Date.parse(startsAt);
  const endMs = Date.parse(endsAt);
  const durationHours = shiftDurationHours({ startsAt, endsAt });

  if (
    !Number.isFinite(startMs) ||
    !Number.isFinite(endMs) ||
    endMs <= startMs ||
    durationHours <= 0 ||
    durationHours > 13
  ) {
    return {
      severity: 'danger',
      draftDurationHours: durationHours,
      currentWeekHours: 0,
      projectedWeekHours: 0,
      contractWeeklyHours: employee.contractWeeklyHours,
      maxWeeklyHours: employee.maxWeeklyHours,
      issues: [
        {
          code: 'INVALID_DURATION',
          severity: 'danger',
          message: 'La durata del turno deve essere compresa tra 1 minuto e 13 ore.',
        },
      ],
    };
  }

  if (!employee.isActive) {
    return {
      severity: 'danger',
      draftDurationHours: durationHours,
      currentWeekHours: 0,
      projectedWeekHours: 0,
      contractWeeklyHours: employee.contractWeeklyHours,
      maxWeeklyHours: employee.maxWeeklyHours,
      issues: [
        {
          code: 'EMPLOYEE_UNAVAILABLE',
          severity: 'danger',
          message: 'Seleziona un dipendente attivo per verificare i vincoli del turno.',
        },
      ],
    };
  }

  const otherEmployeeShifts = candidateShifts.filter((s) => s.employeeId === employee.id);
  const issues: ShiftDraftIssue[] = [];

  // 1. Sovrapposizione oraria [startsAt, endsAt)
  let hasOverlap = false;
  let prevEndMs: number | null = null;
  let nextStartMs: number | null = null;

  for (const s of otherEmployeeShifts) {
    const sStartMs = Date.parse(s.startsAt);
    const sEndMs = Date.parse(s.endsAt);
    if (!Number.isFinite(sStartMs) || !Number.isFinite(sEndMs)) {
      continue;
    }

    if (sStartMs < endMs && startMs < sEndMs) {
      hasOverlap = true;
      continue;
    }

    if (sEndMs <= startMs && (prevEndMs === null || sEndMs > prevEndMs)) {
      prevEndMs = sEndMs;
    }
    if (sStartMs >= endMs && (nextStartMs === null || sStartMs < nextStartMs)) {
      nextStartMs = sStartMs;
    }
  }

  if (hasOverlap) {
    issues.push({
      code: 'OVERLAP',
      severity: 'danger',
      message: 'Sovrapposizione con un altro turno già assegnato al dipendente.',
    });
  }

  // 2. Riposo consecutivo minimo tra turni adiacenti non sovrapposti
  const minRestMs = Math.round(employee.minRestHours * 60) * 60_000;
  const requiredRestLabel = formatHours(employee.minRestHours);

  if (prevEndMs !== null && startMs - prevEndMs < minRestMs) {
    const availableHours = floorHours1((startMs - prevEndMs) / 3_600_000);
    issues.push({
      code: 'REST_VIOLATION',
      severity: 'danger',
      message: `Riposo insufficiente dal turno precedente: ${formatHours(availableHours)} disponibili (minimo ${requiredRestLabel}).`,
    });
  }

  if (nextStartMs !== null && nextStartMs - endMs < minRestMs) {
    const availableHours = floorHours1((nextStartMs - endMs) / 3_600_000);
    issues.push({
      code: 'REST_VIOLATION',
      severity: 'danger',
      message: `Riposo insufficiente prima del turno successivo: ${formatHours(availableHours)} disponibili (minimo ${requiredRestLabel}).`,
    });
  }

  // 3. Conflitto con assenze/ferie/permessi approvati
  const shiftStartDate = formatRomeDateKey(startsAt);
  const shiftEndDate = formatRomeDateKey(new Date(endMs - 1));

  for (const unavail of approvedUnavailabilities) {
    if (unavail.status !== 'approved' || unavail.employeeId !== employee.id) {
      continue;
    }

    let conflict = false;
    if (unavail.startTime === null || unavail.endTime === null) {
      conflict = unavail.startDate <= shiftEndDate && unavail.endDate >= shiftStartDate;
    } else {
      const permStartMs = Date.parse(toRomeIsoTimestamp(unavail.startDate, unavail.startTime));
      const permEndMs = Date.parse(toRomeIsoTimestamp(unavail.startDate, unavail.endTime));
      conflict =
        Number.isFinite(permStartMs) &&
        Number.isFinite(permEndMs) &&
        startMs < permEndMs &&
        permStartMs < endMs;
    }

    if (conflict) {
      issues.push({
        code: 'UNAVAILABILITY_CONFLICT',
        severity: 'danger',
        message: `Conflitto con ${formatUnavailabilityLabel(unavail)}.`,
      });
      break;
    }
  }

  // 4. Monte ore settimanale (settimana ISO di startsAt)
  const currentWeekHours = computeWeekHours(otherEmployeeShifts, targetWeekMonday);
  const projectedWeekHours = roundHours2(currentWeekHours + durationHours);

  if (projectedWeekHours > employee.maxWeeklyHours) {
    issues.push({
      code: 'WEEKLY_HOURS_EXCEEDED',
      severity: 'danger',
      message: `Totale settimanale (${formatHours(projectedWeekHours)}) oltre il tetto massimo di ${formatHours(employee.maxWeeklyHours)}.`,
    });
  } else if (projectedWeekHours > employee.contractWeeklyHours) {
    issues.push({
      code: 'OVER_CONTRACT',
      severity: 'warn',
      message: `Totale settimanale (${formatHours(projectedWeekHours)}) oltre il contratto di ${formatHours(employee.contractWeeklyHours)} (straordinario entro il tetto di ${formatHours(employee.maxWeeklyHours)}).`,
    });
  }

  return {
    severity: resolveOverallSeverity(issues),
    draftDurationHours: durationHours,
    currentWeekHours,
    projectedWeekHours,
    contractWeeklyHours: employee.contractWeeklyHours,
    maxWeeklyHours: employee.maxWeeklyHours,
    issues,
  };
}

/**
 * Valuta una bozza di turno lato UI rispetto ai dati della settimana caricata,
 * anticipando il feedback su monte ore, sovrapposizioni, riposo minimo e assenze.
 * Resta puramente informativa: il database PostgreSQL rimane l'unica autorità bloccante.
 */
export function evaluateShiftDraft(params: EvaluateShiftDraftParams): ShiftDraftEvaluation {
  const {
    employee,
    dateIso,
    startTime,
    endTime,
    editingShiftId,
    shifts,
    approvedUnavailabilities,
    loadedWeekMonday,
  } = params;

  const contractWeeklyHours = employee?.contractWeeklyHours ?? 0;
  const maxWeeklyHours = employee?.maxWeeklyHours ?? 0;

  if (
    !isValidDateIso(loadedWeekMonday) ||
    !isValidDateIso(dateIso) ||
    !isValidTimeHm(startTime) ||
    !isValidTimeHm(endTime)
  ) {
    return {
      severity: 'info',
      inLoadedWeek: false,
      draftDurationHours: 0,
      currentWeekHours: 0,
      projectedWeekHours: 0,
      contractWeeklyHours,
      maxWeeklyHours,
      issues: [
        {
          code: 'INVALID_INPUT',
          severity: 'info',
          message: 'Compila data, ora inizio e ora fine validi per verificare i vincoli.',
        },
      ],
    };
  }

  const loadedWeekSunday = addDaysIso(loadedWeekMonday, 6);
  const inLoadedWeek = dateIso >= loadedWeekMonday && dateIso <= loadedWeekSunday;

  const bounds = computeShiftBoundsIso(dateIso, startTime, endTime);
  const startMs = Date.parse(bounds.startsAt);
  const endMs = Date.parse(bounds.endsAt);
  const durationHours = shiftDurationHours(bounds);

  if (
    !Number.isFinite(startMs) ||
    !Number.isFinite(endMs) ||
    endMs <= startMs ||
    durationHours <= 0 ||
    durationHours > 13
  ) {
    return {
      severity: 'danger',
      inLoadedWeek,
      draftDurationHours: durationHours,
      currentWeekHours: 0,
      projectedWeekHours: 0,
      contractWeeklyHours,
      maxWeeklyHours,
      issues: [
        {
          code: 'INVALID_DURATION',
          severity: 'danger',
          message: 'La durata del turno deve essere compresa tra 1 minuto e 13 ore.',
        },
      ],
    };
  }

  if (!employee || !employee.isActive) {
    return {
      severity: 'danger',
      inLoadedWeek,
      draftDurationHours: durationHours,
      currentWeekHours: 0,
      projectedWeekHours: 0,
      contractWeeklyHours,
      maxWeeklyHours,
      issues: [
        {
          code: 'EMPLOYEE_UNAVAILABLE',
          severity: 'danger',
          message: 'Seleziona un dipendente attivo per verificare i vincoli del turno.',
        },
      ],
    };
  }

  if (!inLoadedWeek) {
    return {
      severity: 'info',
      inLoadedWeek: false,
      draftDurationHours: durationHours,
      currentWeekHours: 0,
      projectedWeekHours: durationHours,
      contractWeeklyHours: employee.contractWeeklyHours,
      maxWeeklyHours: employee.maxWeeklyHours,
      issues: [
        {
          code: 'OUT_OF_LOADED_WEEK',
          severity: 'info',
          message: `Data fuori dalla settimana visualizzata (${loadedWeekMonday} – ${loadedWeekSunday}): verifica completa eseguita al salvataggio.`,
        },
      ],
    };
  }

  const candidateShifts = shifts.filter(
    (s) => s.employeeId === employee.id && s.id !== editingShiftId,
  );
  const evaluation = evaluateCandidateShiftAssignment({
    startsAt: bounds.startsAt,
    endsAt: bounds.endsAt,
    employee,
    candidateShifts,
    approvedUnavailabilities,
    targetWeekMonday: loadedWeekMonday,
  });

  return {
    ...evaluation,
    inLoadedWeek: true,
  };
}
