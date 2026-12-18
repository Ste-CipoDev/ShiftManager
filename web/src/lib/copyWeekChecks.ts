import {
  addDaysIso,
  formatRomeDateKey,
  formatRomeTime,
  toRomeIsoTimestamp,
} from './dates';
import { mapUnknownError } from './errors';
import { evaluateCandidateShiftAssignment } from './shiftChecks';
import type { Profile, Shift, Unavailability } from '../types/domain';

export interface CopyWeekSkippedPreview {
  readonly employeeId: string;
  readonly employeeName: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly reason: string;
}

export interface CopyWeekOverContractPreview {
  readonly employeeId: string;
  readonly employeeName: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly message: string;
}

export interface CopyWeekSimulationResult {
  readonly sourceCount: number;
  readonly copyableCount: number;
  readonly skippedCount: number;
  readonly overContractCount: number;
  readonly skippedItems: readonly CopyWeekSkippedPreview[];
  readonly overContractItems: readonly CopyWeekOverContractPreview[];
}

export interface SimulateCopyPreviousWeekParams {
  readonly targetWeekMonday: string;
  readonly departmentId: string | null;
  readonly employees: readonly Profile[];
  readonly previousWeekShifts: readonly Shift[];
  readonly targetWeekShifts: readonly Shift[];
  readonly approvedUnavailabilities: readonly Unavailability[];
}

/**
 * Trasla `startsAt` e `endsAt` mantenendo l'orario wall-clock `Europe/Rome`
 * (equivalente a `((ts at time zone 'Europe/Rome') + interval 'N days') at time zone 'Europe/Rome'`).
 */
export function translateShiftByDaysRome(
  shift: Pick<Shift, 'startsAt' | 'endsAt'>,
  deltaDays: number,
): { readonly startsAt: string; readonly endsAt: string } | null {
  const startMs = Date.parse(shift.startsAt);
  const endMs = Date.parse(shift.endsAt);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return null;
  }

  const startDate = formatRomeDateKey(shift.startsAt);
  const startHm = formatRomeTime(shift.startsAt);
  const endDate = formatRomeDateKey(shift.endsAt);
  const endHm = formatRomeTime(shift.endsAt);

  const nextStartsAt = toRomeIsoTimestamp(addDaysIso(startDate, deltaDays), startHm);
  const nextEndsAt = toRomeIsoTimestamp(addDaysIso(endDate, deltaDays), endHm);

  const nextStartMs = Date.parse(nextStartsAt);
  const nextEndMs = Date.parse(nextEndsAt);
  if (!Number.isFinite(nextStartMs) || !Number.isFinite(nextEndMs) || nextEndMs <= nextStartMs) {
    return null;
  }

  return {
    startsAt: nextStartsAt,
    endsAt: nextEndsAt,
  };
}

/**
 * Normalizza le stringhe `reason` (`sqlerrm` PostgreSQL) restituite da `copy_previous_week_shifts`
 * in messaggi operativi chiari in lingua italiana.
 */
export function normalizeCopySkipReason(rawReason: string): string {
  const trimmed = rawReason.trim();
  if (trimmed.length === 0) {
    return 'Vincolo database non soddisfatto.';
  }
  return mapUnknownError({ message: trimmed }, trimmed).message;
}

/**
 * Simula sequenzialmente la RPC `public.copy_previous_week_shifts(targetWeekMonday, departmentId)`
 * sui soli dati già caricati/forniti, riusando `evaluateCandidateShiftAssignment` per ogni turno.
 */
export function simulateCopyPreviousWeek(
  params: SimulateCopyPreviousWeekParams,
): CopyWeekSimulationResult {
  const {
    targetWeekMonday,
    departmentId,
    employees,
    previousWeekShifts,
    targetWeekShifts,
    approvedUnavailabilities,
  } = params;

  const prevWeekMonday = addDaysIso(targetWeekMonday, -7);

  const eligibleMap = new Map<string, Profile>();
  for (const emp of employees) {
    if (!emp.isActive) {
      continue;
    }
    if (departmentId !== null && emp.departmentId !== departmentId) {
      continue;
    }
    eligibleMap.set(emp.id, emp);
  }

  const sourceShifts = previousWeekShifts
    .filter((shift) => {
      if (!eligibleMap.has(shift.employeeId)) {
        return false;
      }
      if (!Number.isFinite(Date.parse(shift.startsAt)) || !Number.isFinite(Date.parse(shift.endsAt))) {
        return false;
      }
      const dateKey = formatRomeDateKey(shift.startsAt);
      return dateKey >= prevWeekMonday && dateKey < targetWeekMonday;
    })
    .sort((a, b) => {
      const diff = Date.parse(a.startsAt) - Date.parse(b.startsAt);
      if (diff !== 0) {
        return diff;
      }
      const nameA = eligibleMap.get(a.employeeId)?.fullName ?? '';
      const nameB = eligibleMap.get(b.employeeId)?.fullName ?? '';
      return nameA.localeCompare(nameB, 'it-IT');
    });

  const simulatedShifts: Shift[] = [...targetWeekShifts];
  const skippedItems: CopyWeekSkippedPreview[] = [];
  const overContractItems: CopyWeekOverContractPreview[] = [];
  let copyableCount = 0;

  for (let idx = 0; idx < sourceShifts.length; idx += 1) {
    const src = sourceShifts[idx];
    if (!src) {
      continue;
    }
    const employee = eligibleMap.get(src.employeeId);
    if (!employee) {
      continue;
    }

    const translated = translateShiftByDaysRome(src, 7);
    if (!translated) {
      skippedItems.push({
        employeeId: employee.id,
        employeeName: employee.fullName,
        startsAt: src.startsAt,
        endsAt: src.endsAt,
        reason: 'Orario turno sorgente non valido per la traslazione.',
      });
      continue;
    }

    const candidateShifts = simulatedShifts.filter((s) => s.employeeId === employee.id);
    const evaluation = evaluateCandidateShiftAssignment({
      startsAt: translated.startsAt,
      endsAt: translated.endsAt,
      employee,
      candidateShifts,
      approvedUnavailabilities,
      targetWeekMonday,
    });

    if (evaluation.severity === 'danger') {
      const primaryDanger = evaluation.issues.find((i) => i.severity === 'danger');
      skippedItems.push({
        employeeId: employee.id,
        employeeName: employee.fullName,
        startsAt: translated.startsAt,
        endsAt: translated.endsAt,
        reason: primaryDanger?.message ?? 'Vincolo database non soddisfatto.',
      });
      continue;
    }

    copyableCount += 1;
    simulatedShifts.push({
      ...src,
      id: `sim-${src.id}-${idx}`,
      startsAt: translated.startsAt,
      endsAt: translated.endsAt,
    });

    if (evaluation.severity === 'warn') {
      const primaryWarn = evaluation.issues.find((i) => i.severity === 'warn');
      overContractItems.push({
        employeeId: employee.id,
        employeeName: employee.fullName,
        startsAt: translated.startsAt,
        endsAt: translated.endsAt,
        message: primaryWarn?.message ?? 'Supera le ore contrattuali settimanali.',
      });
    }
  }

  return {
    sourceCount: sourceShifts.length,
    copyableCount,
    skippedCount: skippedItems.length,
    overContractCount: overContractItems.length,
    skippedItems,
    overContractItems,
  };
}
