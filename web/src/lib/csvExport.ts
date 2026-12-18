import { formatRomeDateKey, getWeekDays, shiftDurationHours } from './dates';
import { roundHours2 } from './shiftChecks';
import type { Department, Profile, Shift, Unavailability } from '../types/domain';

/**
 * Sanitizza una cella CSV contro CSV Formula Injection (prefisso `'`)
 * e applica quoting RFC 4180 per il separatore `;`.
 */
export function sanitizeCsvCell(rawValue: string): string {
  const value = rawValue;
  const trimmedStart = value.trimStart();
  const needsFormulaNeutralization =
    value.startsWith('\t') ||
    value.startsWith('\r') ||
    trimmedStart.startsWith('=') ||
    trimmedStart.startsWith('+') ||
    trimmedStart.startsWith('-') ||
    trimmedStart.startsWith('@');

  const safeValue = needsFormulaNeutralization ? `'${value}` : value;
  const needsQuoting =
    safeValue.includes(';') ||
    safeValue.includes('"') ||
    safeValue.includes('\n') ||
    safeValue.includes('\r');

  if (!needsQuoting) {
    return safeValue;
  }
  return `"${safeValue.replaceAll('"', '""')}"`;
}

function formatCsvDecimalIt(value: number): string {
  return roundHours2(value).toFixed(2).replace('.', ',');
}

export interface BuildWeeklyHoursCsvParams {
  readonly weekMonday: string;
  readonly weekSunday: string;
  readonly departmentLabel: string;
  readonly employees: readonly Profile[];
  readonly departments: readonly Department[];
  readonly shifts: readonly Shift[];
  readonly unavailabilities: readonly Unavailability[];
}

/**
 * Genera il consuntivo settimanale ore in formato CSV (UTF-8 con BOM, `;`, CRLF)
 * compatibile con Excel in locale italiano e protetto da Formula Injection.
 */
export function buildWeeklyHoursCsv(params: BuildWeeklyHoursCsvParams): string {
  const {
    weekMonday,
    weekSunday,
    departmentLabel,
    employees,
    departments,
    shifts,
    unavailabilities,
  } = params;

  const dayList = getWeekDays(weekMonday);
  const daySet = new Set(dayList);
  const deptMap = new Map(departments.map((d) => [d.id, d.name]));

  const sortedEmployees = [...employees].sort((a, b) => a.fullName.localeCompare(b.fullName, 'it-IT'));

  const header = [
    'Collaboratore',
    'Email',
    'Reparto',
    'Mansione',
    'Turni settimana',
    'Ore assegnate',
    'Ore contrattuali',
    'Straordinario stimato',
    'Limite max',
    'Stato carico',
    'Giorni assenza approvata',
  ];

  const rows: string[] = [header.map(sanitizeCsvCell).join(';')];

  let totalShifts = 0;
  let totalAssigned = 0;
  let totalContract = 0;
  let totalOvertime = 0;
  let totalAbsenceDays = 0;

  for (const emp of sortedEmployees) {
    let shiftCount = 0;
    let assignedHours = 0;

    for (const s of shifts) {
      if (s.employeeId !== emp.id) {
        continue;
      }
      if (!Number.isFinite(Date.parse(s.startsAt)) || !Number.isFinite(Date.parse(s.endsAt))) {
        continue;
      }
      const dayKey = formatRomeDateKey(s.startsAt);
      if (!daySet.has(dayKey)) {
        continue;
      }
      const dur = shiftDurationHours(s);
      if (dur <= 0) {
        continue;
      }
      shiftCount += 1;
      assignedHours += dur;
    }

    const assignedRounded = roundHours2(assignedHours);
    const contractRounded = roundHours2(emp.contractWeeklyHours);
    const overtimeRounded = Math.max(0, roundHours2(assignedRounded - contractRounded));
    const maxRounded = roundHours2(emp.maxWeeklyHours);

    let loadStatus = 'Regolare';
    if (assignedRounded >= maxRounded) {
      loadStatus = 'Al limite max';
    } else if (assignedRounded > contractRounded) {
      loadStatus = 'Oltre contratto';
    }

    const absenceDays = new Set<string>();
    for (const u of unavailabilities) {
      if (u.status !== 'approved' || u.employeeId !== emp.id) {
        continue;
      }
      for (const dayIso of dayList) {
        if (u.startDate <= dayIso && u.endDate >= dayIso) {
          absenceDays.add(dayIso);
        }
      }
    }

    totalShifts += shiftCount;
    totalAssigned += assignedRounded;
    totalContract += contractRounded;
    totalOvertime += overtimeRounded;
    totalAbsenceDays += absenceDays.size;

    const deptName = emp.departmentId ? (deptMap.get(emp.departmentId) ?? 'N/D') : 'Senza reparto';

    rows.push(
      [
        emp.fullName,
        emp.email,
        deptName,
        emp.jobRole,
        String(shiftCount),
        formatCsvDecimalIt(assignedRounded),
        formatCsvDecimalIt(contractRounded),
        formatCsvDecimalIt(overtimeRounded),
        formatCsvDecimalIt(maxRounded),
        loadStatus,
        String(absenceDays.size),
      ]
        .map(sanitizeCsvCell)
        .join(';'),
    );
  }

  rows.push(
    [
      'TOTALE',
      '',
      departmentLabel,
      `${weekMonday}..${weekSunday}`,
      String(totalShifts),
      formatCsvDecimalIt(totalAssigned),
      formatCsvDecimalIt(totalContract),
      formatCsvDecimalIt(totalOvertime),
      '',
      '',
      String(totalAbsenceDays),
    ]
      .map(sanitizeCsvCell)
      .join(';'),
  );

  return `\uFEFF${rows.join('\r\n')}\r\n`;
}

/**
 * Avvia il download client-side di un file CSV UTF-8 nel browser.
 */
export function downloadCsvFile(content: string, filename: string): void {
  const safeFilename = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = safeFilename;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  } finally {
    URL.revokeObjectURL(url);
  }
}
