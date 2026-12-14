import {
  formatRomeDateKey,
  formatRomeTime,
  getWeekDays,
  shiftDurationHours,
} from './dates';
import { roundHours2 } from './shiftChecks';
import type { Profile, Shift, Unavailability } from '../types/domain';

export type ShiftPeriodBucket = 'morning' | 'afternoon' | 'night';

export interface DailyPeriodCounts {
  readonly morning: number;
  readonly afternoon: number;
  readonly night: number;
}

export interface DailyCoverageSummary {
  readonly dateIso: string;
  readonly shiftCount: number;
  readonly uniqueEmployeeCount: number;
  readonly totalHours: number;
  readonly periods: DailyPeriodCounts;
  readonly fullDayAbsentCount: number;
  readonly hourlyLeaveCount: number;
  readonly isUncovered: boolean;
}

export interface WeeklyCoverageSummary {
  readonly weekDays: readonly string[];
  readonly byDate: ReadonlyMap<string, DailyCoverageSummary>;
  readonly activeEmployeeCount: number;
  readonly totalShifts: number;
  readonly totalScheduledHours: number;
  readonly totalContractHours: number;
  readonly uncoveredDays: number;
  readonly overContractOnlyEmployeeCount: number;
  readonly atLimitEmployeeCount: number;
  readonly totalApprovedAbsenceDays: number;
  readonly employeesWithAbsenceCount: number;
}

interface DayAccumulator {
  shiftCount: number;
  employeeIds: Set<string>;
  totalHours: number;
  morning: number;
  afternoon: number;
  night: number;
  absencesByEmployee: Map<string, 'full' | 'hourly'>;
}

function createDayAccumulator(): DayAccumulator {
  return {
    shiftCount: 0,
    employeeIds: new Set<string>(),
    totalHours: 0,
    morning: 0,
    afternoon: 0,
    night: 0,
    absencesByEmployee: new Map<string, 'full' | 'hourly'>(),
  };
}

/**
 * Classifica l'ora locale Europe/Rome di inizio turno in una delle tre fasce operative:
 * mattina (05:00-12:59), pomeriggio (13:00-20:59) o notte (21:00-04:59).
 */
export function classifyRomeShiftPeriod(startsAtIso: string): ShiftPeriodBucket | null {
  if (!Number.isFinite(Date.parse(startsAtIso))) {
    return null;
  }
  const hm = formatRomeTime(startsAtIso);
  const hour = Number(hm.slice(0, 2));
  if (!Number.isFinite(hour)) {
    return null;
  }
  if (hour >= 5 && hour <= 12) {
    return 'morning';
  }
  if (hour >= 13 && hour <= 20) {
    return 'afternoon';
  }
  return 'night';
}

/**
 * Aggrega la copertura settimanale (Lun-Dom Europe/Rome) sul perimetro `employees` filtrato:
 * turni, fasce orarie, ore schedulate/contrattuali, giorni scoperti, soglie e assenze approvate.
 */
export function computeWeeklyCoverage(params: {
  readonly weekMonday: string;
  readonly employees: readonly Profile[];
  readonly shifts: readonly Shift[];
  readonly unavailabilities: readonly Unavailability[];
}): WeeklyCoverageSummary {
  const { weekMonday, employees, shifts, unavailabilities } = params;

  const weekDays = getWeekDays(weekMonday);
  const daySet = new Set(weekDays);
  const employeeIds = new Set(employees.map((emp) => emp.id));

  const accumulators = new Map<string, DayAccumulator>();
  for (const dayIso of weekDays) {
    accumulators.set(dayIso, createDayAccumulator());
  }

  const empHours = new Map<string, number>();
  for (const emp of employees) {
    empHours.set(emp.id, 0);
  }

  for (const shift of shifts) {
    if (!employeeIds.has(shift.employeeId)) {
      continue;
    }
    if (!Number.isFinite(Date.parse(shift.startsAt)) || !Number.isFinite(Date.parse(shift.endsAt))) {
      continue;
    }
    const dayKey = formatRomeDateKey(shift.startsAt);
    if (!daySet.has(dayKey)) {
      continue;
    }
    const duration = shiftDurationHours(shift);
    if (duration <= 0) {
      continue;
    }
    const period = classifyRomeShiftPeriod(shift.startsAt);
    const acc = accumulators.get(dayKey);
    if (period === null || !acc) {
      continue;
    }

    acc.shiftCount += 1;
    acc.employeeIds.add(shift.employeeId);
    acc.totalHours += duration;
    acc[period] += 1;
    empHours.set(shift.employeeId, (empHours.get(shift.employeeId) ?? 0) + duration);
  }

  for (const unavail of unavailabilities) {
    if (unavail.status !== 'approved' || !employeeIds.has(unavail.employeeId)) {
      continue;
    }
    const absenceKind: 'full' | 'hourly' =
      unavail.startTime === null || unavail.endTime === null ? 'full' : 'hourly';

    for (const dayIso of weekDays) {
      if (unavail.startDate <= dayIso && unavail.endDate >= dayIso) {
        const acc = accumulators.get(dayIso);
        if (!acc) {
          continue;
        }
        const existing = acc.absencesByEmployee.get(unavail.employeeId);
        if (existing !== 'full') {
          acc.absencesByEmployee.set(unavail.employeeId, absenceKind);
        }
      }
    }
  }

  const byDate = new Map<string, DailyCoverageSummary>();
  let totalShifts = 0;
  let rawTotalScheduledHours = 0;
  let uncoveredDays = 0;
  let totalApprovedAbsenceDays = 0;
  const employeesWithAbsence = new Set<string>();

  for (const dayIso of weekDays) {
    const acc = accumulators.get(dayIso) ?? createDayAccumulator();
    let fullDayAbsentCount = 0;
    let hourlyLeaveCount = 0;

    for (const [empId, kind] of acc.absencesByEmployee) {
      employeesWithAbsence.add(empId);
      if (kind === 'full') {
        fullDayAbsentCount += 1;
      } else {
        hourlyLeaveCount += 1;
      }
    }

    const totalHours = roundHours2(acc.totalHours);
    const isUncovered = acc.shiftCount === 0;
    if (isUncovered) {
      uncoveredDays += 1;
    }

    totalShifts += acc.shiftCount;
    rawTotalScheduledHours += acc.totalHours;
    totalApprovedAbsenceDays += fullDayAbsentCount + hourlyLeaveCount;

    byDate.set(dayIso, {
      dateIso: dayIso,
      shiftCount: acc.shiftCount,
      uniqueEmployeeCount: acc.employeeIds.size,
      totalHours,
      periods: {
        morning: acc.morning,
        afternoon: acc.afternoon,
        night: acc.night,
      },
      fullDayAbsentCount,
      hourlyLeaveCount,
      isUncovered,
    });
  }

  let rawTotalContractHours = 0;
  let overContractOnlyEmployeeCount = 0;
  let atLimitEmployeeCount = 0;

  for (const emp of employees) {
    rawTotalContractHours += emp.contractWeeklyHours;
    const weeklyHours = roundHours2(empHours.get(emp.id) ?? 0);
    if (weeklyHours >= emp.maxWeeklyHours) {
      atLimitEmployeeCount += 1;
    } else if (weeklyHours > emp.contractWeeklyHours && weeklyHours < emp.maxWeeklyHours) {
      overContractOnlyEmployeeCount += 1;
    }
  }

  return {
    weekDays,
    byDate,
    activeEmployeeCount: employees.length,
    totalShifts,
    totalScheduledHours: roundHours2(rawTotalScheduledHours),
    totalContractHours: roundHours2(rawTotalContractHours),
    uncoveredDays,
    overContractOnlyEmployeeCount,
    atLimitEmployeeCount,
    totalApprovedAbsenceDays,
    employeesWithAbsenceCount: employeesWithAbsence.size,
  };
}
