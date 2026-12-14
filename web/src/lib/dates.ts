import type { Shift } from '../types/domain';

export const ROME_TIME_ZONE = 'Europe/Rome';

export interface ShiftPreset {
  readonly id: 'morning' | 'afternoon' | 'night';
  readonly label: string;
  readonly startTime: string;
  readonly endTime: string;
}

export const SHIFT_PRESETS: readonly ShiftPreset[] = [
  { id: 'morning', label: 'Mattina (08–16)', startTime: '08:00', endTime: '16:00' },
  { id: 'afternoon', label: 'Pomeriggio (14–22)', startTime: '14:00', endTime: '22:00' },
  { id: 'night', label: 'Notte (22–06)', startTime: '22:00', endTime: '06:00' },
];

const romePartsFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: ROME_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

const romeShortDateFormatter = new Intl.DateTimeFormat('it-IT', {
  timeZone: ROME_TIME_ZONE,
  day: '2-digit',
  month: 'short',
});

const romeDayNameFormatter = new Intl.DateTimeFormat('it-IT', {
  timeZone: ROME_TIME_ZONE,
  weekday: 'short',
});

function extractPartMap(date: Date): Record<string, number> {
  const map: Record<string, number> = {};
  for (const part of romePartsFormatter.formatToParts(date)) {
    if (part.type !== 'literal') {
      map[part.type] = Number(part.value);
    }
  }
  return map;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatRomeDateKey(isoOrDate: string | Date): string {
  const date = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  const parts = extractPartMap(date);
  return `${parts['year'] ?? 1970}-${pad2(parts['month'] ?? 1)}-${pad2(parts['day'] ?? 1)}`;
}

export function formatRomeTime(isoOrDate: string | Date): string {
  const date = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  const parts = extractPartMap(date);
  return `${pad2(parts['hour'] ?? 0)}:${pad2(parts['minute'] ?? 0)}`;
}

export function addDaysIso(dateIso: string, deltaDays: number): string {
  const parts = dateIso.split('-').map(Number);
  const y = parts[0] ?? 1970;
  const m = parts[1] ?? 1;
  const d = parts[2] ?? 1;
  const utc = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
  return `${utc.getUTCFullYear()}-${pad2(utc.getUTCMonth() + 1)}-${pad2(utc.getUTCDate())}`;
}

export function getIsoWeekMonday(dateOrIso: Date | string): string {
  const dateKey = typeof dateOrIso === 'string' ? dateOrIso : formatRomeDateKey(dateOrIso);
  const parts = dateKey.split('-').map(Number);
  const y = parts[0] ?? 1970;
  const m = parts[1] ?? 1;
  const d = parts[2] ?? 1;
  const utc = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const day = utc.getUTCDay(); // 0=Sun..6=Sat
  const diffToMonday = day === 0 ? -6 : 1 - day;
  return addDaysIso(dateKey, diffToMonday);
}

export function getWeekDays(mondayIso: string): readonly string[] {
  return Array.from({ length: 7 }, (_, idx) => addDaysIso(mondayIso, idx));
}

export function formatIsoDateShort(dateIso: string): string {
  const utcMid = new Date(`${dateIso}T12:00:00Z`);
  return romeShortDateFormatter.format(utcMid);
}

export function formatIsoDayShort(dateIso: string): string {
  const utcMid = new Date(`${dateIso}T12:00:00Z`);
  const raw = romeDayNameFormatter.format(utcMid);
  return raw.charAt(0).toUpperCase() + raw.slice(1, 3);
}

/**
 * Converte data/ora locale (Europe/Rome, es. "2026-12-11" + "08:00") nel timestamp UTC ISO
 * rispettando automaticamente CET (+01:00) e CEST (+02:00).
 */
export function toRomeIsoTimestamp(dateIso: string, timeHm: string): string {
  const dateParts = dateIso.split('-').map(Number);
  const timeParts = timeHm.split(':').map(Number);
  const y = dateParts[0] ?? 1970;
  const m = dateParts[1] ?? 1;
  const d = dateParts[2] ?? 1;
  const hh = timeParts[0] ?? 0;
  const mm = timeParts[1] ?? 0;

  const targetUtcAsWall = Date.UTC(y, m - 1, d, hh, mm, 0);
  let guess = targetUtcAsWall;

  for (let i = 0; i < 2; i += 1) {
    const actualParts = extractPartMap(new Date(guess));
    const actualAsWall = Date.UTC(
      actualParts['year'] ?? y,
      (actualParts['month'] ?? m) - 1,
      actualParts['day'] ?? d,
      actualParts['hour'] ?? hh,
      actualParts['minute'] ?? mm,
      0,
    );
    const diffMs = targetUtcAsWall - actualAsWall;
    if (diffMs === 0) {
      break;
    }
    guess += diffMs;
  }

  return new Date(guess).toISOString();
}

export function computeShiftBoundsIso(
  dateIso: string,
  startTime: string,
  endTime: string,
): { startsAt: string; endsAt: string; crossesMidnight: boolean } {
  const crossesMidnight = endTime <= startTime;
  const endDateIso = crossesMidnight ? addDaysIso(dateIso, 1) : dateIso;
  return {
    startsAt: toRomeIsoTimestamp(dateIso, startTime),
    endsAt: toRomeIsoTimestamp(endDateIso, endTime),
    crossesMidnight,
  };
}

export function shiftDurationHours(shift: Pick<Shift, 'startsAt' | 'endsAt'>): number {
  const startMs = Date.parse(shift.startsAt);
  const endMs = Date.parse(shift.endsAt);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return 0;
  }
  return Math.round(((endMs - startMs) / 3_600_000) * 100) / 100;
}

export function computeEmployeeWeekHours(
  shifts: readonly Shift[],
  employeeId: string,
  weekMondayIso: string,
): number {
  const weekEndIso = addDaysIso(weekMondayIso, 7);
  let total = 0;
  for (const shift of shifts) {
    if (shift.employeeId !== employeeId) {
      continue;
    }
    const dayKey = formatRomeDateKey(shift.startsAt);
    if (dayKey >= weekMondayIso && dayKey < weekEndIso) {
      total += shiftDurationHours(shift);
    }
  }
  return Math.round(total * 100) / 100;
}

export interface DateIsoRange {
  readonly startDate: string;
  readonly endDate: string;
}

const DATE_ISO_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_HM_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export function isValidDateIso(value: string): boolean {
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

export function isValidTimeHm(value: string): boolean {
  return TIME_HM_PATTERN.test(value);
}

function parseUtcDateMs(dateIso: string): number {
  const parts = dateIso.split('-').map(Number);
  const y = parts[0] ?? 1970;
  const m = parts[1] ?? 1;
  const d = parts[2] ?? 1;
  return Date.UTC(y, m - 1, d);
}

export function diffDaysIso(startDate: string, endDate: string): number {
  return Math.round((parseUtcDateMs(endDate) - parseUtcDateMs(startDate)) / 86_400_000);
}

export function isDatePeriodCovered(
  startDate: string,
  endDate: string,
  loadedRanges: readonly DateIsoRange[],
): boolean {
  if (
    !isValidDateIso(startDate) ||
    !isValidDateIso(endDate) ||
    endDate < startDate ||
    loadedRanges.length === 0
  ) {
    return false;
  }

  const requiredStart = addDaysIso(startDate, -1);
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
    if (coveredEnd !== null && coveredEnd >= endDate) {
      return true;
    }
  }
  return false;
}

export function formatMinutesLabel(minutes: number): string {
  const safeMinutes = Number.isFinite(minutes) ? Math.max(0, Math.round(minutes)) : 0;
  const hours = Math.floor(safeMinutes / 60);
  const mins = safeMinutes % 60;
  if (hours === 0) {
    return `${mins} min`;
  }
  if (mins === 0) {
    return `${hours}h`;
  }
  return `${hours}h ${mins}min`;
}

export function formatHours(hours: number): string {
  return Number.isInteger(hours) ? `${hours}h` : `${hours.toFixed(1)}h`;
}
