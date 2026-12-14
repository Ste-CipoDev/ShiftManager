import {
  formatHours,
  formatRomeDateKey,
  getIsoWeekMonday,
  shiftDurationHours,
} from './dates';
import {
  computeWeekHours,
  evaluateCandidateShiftAssignment,
  floorHours1,
  resolveOverallSeverity,
  roundHours2,
  type ShiftCheckSeverity,
  type ShiftDraftIssueCode,
} from './shiftChecks';
import type { Profile, Shift, Unavailability } from '../types/domain';

export type SwapCheckIssueCode =
  | ShiftDraftIssueCode
  | 'MISSING_SHIFT_DATA'
  | 'PAST_SHIFT'
  | 'OUT_OF_PREVIEW_WINDOW'
  | 'COLLEAGUE_OVERLAP'
  | 'COLLEAGUE_REST_LT_11H'
  | 'PARTIAL_TEAM_WINDOW';

export interface SwapCheckIssue {
  readonly code: SwapCheckIssueCode;
  readonly severity: Exclude<ShiftCheckSeverity, 'ok'>;
  readonly message: string;
}

export interface IncomingSwapEvaluation {
  readonly severity: ShiftCheckSeverity;
  readonly isOneToOne: boolean;
  readonly sameWeek: boolean;
  readonly incomingHours: number;
  readonly outgoingHours: number | null;
  readonly targetWeekMonday: string | null;
  readonly targetWeekBeforeHours: number | null;
  readonly targetWeekAfterHours: number | null;
  readonly targetWeekDeltaHours: number | null;
  readonly outgoingWeekMonday: string | null;
  readonly outgoingWeekBeforeHours: number | null;
  readonly outgoingWeekAfterHours: number | null;
  readonly outgoingWeekDeltaHours: number | null;
  readonly contractWeeklyHours: number;
  readonly maxWeeklyHours: number;
  readonly issues: readonly SwapCheckIssue[];
}

export interface EvaluateIncomingSwapParams {
  readonly employee: Profile;
  readonly incomingShift: Shift | undefined;
  readonly outgoingShift?: Shift | null | undefined;
  readonly employeeShifts: readonly Shift[];
  readonly approvedUnavailabilities: readonly Unavailability[];
  readonly loadedWeekMondays: readonly string[];
  readonly nowMs?: number;
  readonly allowPastShift?: boolean;
}

export interface ColleagueSwapPreview {
  readonly severity: ShiftCheckSeverity;
  readonly targetWeekMonday: string | null;
  readonly inLoadedWindow: boolean;
  readonly issues: readonly SwapCheckIssue[];
  readonly privacyNote: string;
}

export interface EvaluateColleagueSwapParams {
  readonly offeredShift: Shift;
  readonly colleagueId: string;
  readonly colleagueName: string;
  readonly excludedColleagueShiftId: string | null;
  readonly teamShifts: readonly Shift[];
  readonly loadedWeekMondays: readonly string[];
}

const LEGAL_MIN_REST_HOURS = 11;
const LEGAL_MIN_REST_MS = LEGAL_MIN_REST_HOURS * 3_600_000;

function hasValidBounds(shift: Shift | null | undefined): shift is Shift {
  if (!shift) {
    return false;
  }
  const startMs = Date.parse(shift.startsAt);
  const endMs = Date.parse(shift.endsAt);
  return Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs;
}

/**
 * Pre-verifica compatibilità e impatto ore per il dipendente che riceve/richiede
 * un turno in scambio 1:1 o in cessione/bacheca aperta.
 * Resta puramente informativa: il database PostgreSQL rimane l'unica autorità bloccante.
 */
export function evaluateIncomingSwapForEmployee(
  params: EvaluateIncomingSwapParams,
): IncomingSwapEvaluation {
  const {
    employee,
    incomingShift,
    outgoingShift,
    employeeShifts,
    approvedUnavailabilities,
    loadedWeekMondays,
    nowMs = Date.now(),
    allowPastShift = false,
  } = params;

  const isOneToOne = outgoingShift !== null && outgoingShift !== undefined;

  if (!hasValidBounds(incomingShift) || (isOneToOne && !hasValidBounds(outgoingShift))) {
    return {
      severity: 'info',
      isOneToOne,
      sameWeek: false,
      incomingHours: 0,
      outgoingHours: null,
      targetWeekMonday: null,
      targetWeekBeforeHours: null,
      targetWeekAfterHours: null,
      targetWeekDeltaHours: null,
      outgoingWeekMonday: null,
      outgoingWeekBeforeHours: null,
      outgoingWeekAfterHours: null,
      outgoingWeekDeltaHours: null,
      contractWeeklyHours: employee.contractWeeklyHours,
      maxWeeklyHours: employee.maxWeeklyHours,
      issues: [
        {
          code: 'MISSING_SHIFT_DATA',
          severity: 'info',
          message: 'Dati del turno non disponibili per la verifica.',
        },
      ],
    };
  }

  const incomingHours = shiftDurationHours(incomingShift);
  const outgoingHours = isOneToOne ? shiftDurationHours(outgoingShift) : null;
  const targetWeekMonday = getIsoWeekMonday(formatRomeDateKey(incomingShift.startsAt));
  const outgoingWeekMonday = isOneToOne
    ? getIsoWeekMonday(formatRomeDateKey(outgoingShift.startsAt))
    : null;
  const sameWeek = isOneToOne && outgoingWeekMonday === targetWeekMonday;

  if (!employee.isActive) {
    return {
      severity: 'danger',
      isOneToOne,
      sameWeek,
      incomingHours,
      outgoingHours,
      targetWeekMonday,
      targetWeekBeforeHours: null,
      targetWeekAfterHours: null,
      targetWeekDeltaHours: null,
      outgoingWeekMonday,
      outgoingWeekBeforeHours: null,
      outgoingWeekAfterHours: null,
      outgoingWeekDeltaHours: null,
      contractWeeklyHours: employee.contractWeeklyHours,
      maxWeeklyHours: employee.maxWeeklyHours,
      issues: [
        {
          code: 'EMPLOYEE_UNAVAILABLE',
          severity: 'danger',
          message: 'Profilo non attivo.',
        },
      ],
    };
  }

  if (!allowPastShift && Date.parse(incomingShift.startsAt) <= nowMs) {
    return {
      severity: 'info',
      isOneToOne,
      sameWeek,
      incomingHours,
      outgoingHours,
      targetWeekMonday,
      targetWeekBeforeHours: null,
      targetWeekAfterHours: null,
      targetWeekDeltaHours: null,
      outgoingWeekMonday,
      outgoingWeekBeforeHours: null,
      outgoingWeekAfterHours: null,
      outgoingWeekDeltaHours: null,
      contractWeeklyHours: employee.contractWeeklyHours,
      maxWeeklyHours: employee.maxWeeklyHours,
      issues: [
        {
          code: 'PAST_SHIFT',
          severity: 'info',
          message: 'Turno già iniziato o trascorso: verifica non applicabile.',
        },
      ],
    };
  }

  if (!loadedWeekMondays.includes(targetWeekMonday)) {
    return {
      severity: 'info',
      isOneToOne,
      sameWeek,
      incomingHours,
      outgoingHours,
      targetWeekMonday,
      targetWeekBeforeHours: null,
      targetWeekAfterHours: null,
      targetWeekDeltaHours: null,
      outgoingWeekMonday,
      outgoingWeekBeforeHours: null,
      outgoingWeekAfterHours: null,
      outgoingWeekDeltaHours: null,
      contractWeeklyHours: employee.contractWeeklyHours,
      maxWeeklyHours: employee.maxWeeklyHours,
      issues: [
        {
          code: 'OUT_OF_PREVIEW_WINDOW',
          severity: 'info',
          message:
            'Turno fuori dalla finestra di anteprima: verifica completa al salvataggio/approvazione.',
        },
      ],
    };
  }

  const candidateShifts = isOneToOne
    ? employeeShifts.filter((s) => s.employeeId === employee.id && s.id !== outgoingShift.id)
    : employeeShifts.filter((s) => s.employeeId === employee.id);

  const assignmentEval = evaluateCandidateShiftAssignment({
    startsAt: incomingShift.startsAt,
    endsAt: incomingShift.endsAt,
    employee,
    candidateShifts,
    approvedUnavailabilities,
    targetWeekMonday,
  });

  const targetWeekBeforeHours =
    isOneToOne && sameWeek && outgoingHours !== null
      ? roundHours2(assignmentEval.currentWeekHours + outgoingHours)
      : assignmentEval.currentWeekHours;
  const targetWeekAfterHours = assignmentEval.projectedWeekHours;
  const targetWeekDeltaHours = roundHours2(targetWeekAfterHours - targetWeekBeforeHours);

  let outgoingWeekBeforeHours: number | null = null;
  let outgoingWeekAfterHours: number | null = null;
  let outgoingWeekDeltaHours: number | null = null;

  if (
    isOneToOne &&
    !sameWeek &&
    outgoingWeekMonday !== null &&
    outgoingHours !== null &&
    loadedWeekMondays.includes(outgoingWeekMonday)
  ) {
    const outgoingRemainingHours = computeWeekHours(candidateShifts, outgoingWeekMonday);
    outgoingWeekBeforeHours = roundHours2(outgoingRemainingHours + outgoingHours);
    outgoingWeekAfterHours = outgoingRemainingHours;
    outgoingWeekDeltaHours = roundHours2(-outgoingHours);
  }

  return {
    severity: assignmentEval.severity,
    isOneToOne,
    sameWeek,
    incomingHours,
    outgoingHours,
    targetWeekMonday,
    targetWeekBeforeHours,
    targetWeekAfterHours,
    targetWeekDeltaHours,
    outgoingWeekMonday,
    outgoingWeekBeforeHours,
    outgoingWeekAfterHours,
    outgoingWeekDeltaHours,
    contractWeeklyHours: employee.contractWeeklyHours,
    maxWeeklyHours: employee.maxWeeklyHours,
    issues: assignmentEval.issues,
  };
}

/**
 * Pre-verifica limitata ai soli turni visibili del collega destinatario (privacy RLS):
 * non calcola mai ore settimanali, soglie contrattuali o assenze private del collega.
 */
export function evaluateColleagueSwapPreview(
  params: EvaluateColleagueSwapParams,
): ColleagueSwapPreview {
  const {
    offeredShift,
    colleagueId,
    colleagueName,
    excludedColleagueShiftId,
    teamShifts,
    loadedWeekMondays,
  } = params;

  const privacyNote = `Assenze e soglie contrattuali di ${colleagueName} restano private (RLS) e saranno verificate dal Manager all'approvazione.`;

  if (!hasValidBounds(offeredShift)) {
    return {
      severity: 'info',
      targetWeekMonday: null,
      inLoadedWindow: false,
      issues: [
        {
          code: 'MISSING_SHIFT_DATA',
          severity: 'info',
          message: 'Dati del turno non disponibili per la verifica.',
        },
      ],
      privacyNote,
    };
  }

  const offerStartMs = Date.parse(offeredShift.startsAt);
  const offerEndMs = Date.parse(offeredShift.endsAt);
  const targetWeekMonday = getIsoWeekMonday(formatRomeDateKey(offeredShift.startsAt));
  const inLoadedWindow = loadedWeekMondays.includes(targetWeekMonday);

  const visibleColleagueShifts = teamShifts.filter(
    (s) => s.employeeId === colleagueId && s.id !== excludedColleagueShiftId,
  );

  const issues: SwapCheckIssue[] = [];
  let hasOverlap = false;
  let prevEndMs: number | null = null;
  let nextStartMs: number | null = null;

  for (const s of visibleColleagueShifts) {
    const sStartMs = Date.parse(s.startsAt);
    const sEndMs = Date.parse(s.endsAt);
    if (!Number.isFinite(sStartMs) || !Number.isFinite(sEndMs)) {
      continue;
    }

    if (sStartMs < offerEndMs && offerStartMs < sEndMs) {
      hasOverlap = true;
      continue;
    }

    if (sEndMs <= offerStartMs && (prevEndMs === null || sEndMs > prevEndMs)) {
      prevEndMs = sEndMs;
    }
    if (sStartMs >= offerEndMs && (nextStartMs === null || sStartMs < nextStartMs)) {
      nextStartMs = sStartMs;
    }
  }

  if (hasOverlap) {
    issues.push({
      code: 'COLLEAGUE_OVERLAP',
      severity: 'danger',
      message: `Sovrapposizione certa con un turno già assegnato a ${colleagueName}.`,
    });
  }

  if (prevEndMs !== null && offerStartMs - prevEndMs < LEGAL_MIN_REST_MS) {
    const availableHours = floorHours1((offerStartMs - prevEndMs) / 3_600_000);
    issues.push({
      code: 'COLLEAGUE_REST_LT_11H',
      severity: 'warn',
      message: `Meno di 11h di riposo rispetto a un turno visibile di ${colleagueName} (${formatHours(availableHours)} disponibili).`,
    });
  }

  if (nextStartMs !== null && nextStartMs - offerEndMs < LEGAL_MIN_REST_MS) {
    const availableHours = floorHours1((nextStartMs - offerEndMs) / 3_600_000);
    issues.push({
      code: 'COLLEAGUE_REST_LT_11H',
      severity: 'warn',
      message: `Meno di 11h di riposo rispetto a un turno visibile di ${colleagueName} (${formatHours(availableHours)} disponibili).`,
    });
  }

  if (!inLoadedWindow) {
    issues.push({
      code: 'PARTIAL_TEAM_WINDOW',
      severity: 'info',
      message: `Controllo sui turni di ${colleagueName} limitato alla finestra caricata.`,
    });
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
    targetWeekMonday,
    inLoadedWindow,
    issues,
    privacyNote,
  };
}
