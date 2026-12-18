import type { Shift } from '../types/domain';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Formatta un timestamp ISO in formato UTC RFC 5545 (`YYYYMMDDTHHMMSSZ`).
 */
export function formatIcsUtcTimestamp(isoOrDate: string | Date): string | null {
  const date = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  const ms = date.getTime();
  if (!Number.isFinite(ms)) {
    return null;
  }
  return (
    `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}` +
    `T${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}Z`
  );
}

/**
 * Esegue l'escape di caratteri speciali RFC 5545 (`\`, `;`, `,`, newline).
 */
export function escapeIcsText(value: string): string {
  return value
    .replaceAll('\\', '\\\\')
    .replaceAll('\r\n', '\n')
    .replaceAll('\r', '\n')
    .replaceAll('\n', '\\n')
    .replaceAll(';', '\\;')
    .replaceAll(',', '\\,');
}

/**
 * Applica il line folding RFC 5545 (max 75 ottetti UTF-8 per riga) senza spezzare code point.
 */
function foldIcsLine(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) {
    return line;
  }
  const chunks: string[] = [];
  let current = '';
  let currentBytes = 0;
  let limit = 75;

  for (const char of line) {
    const charBytes = encoder.encode(char).length;
    if (currentBytes + charBytes > limit && current.length > 0) {
      chunks.push(current);
      current = char;
      currentBytes = charBytes;
      limit = 74; // spazio iniziale di continuazione occupa 1 ottetto
    } else {
      current += char;
      currentBytes += charBytes;
    }
  }

  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks.join('\r\n ');
}

export interface BuildShiftsIcsParams {
  readonly shifts: readonly Shift[];
  readonly calendarName: string;
  readonly generatedAt?: Date;
}

/**
 * Genera un file calendario `.ics` (RFC 5545) per i turni passati, con separatori CRLF.
 */
export function buildShiftsIcs(params: BuildShiftsIcsParams): string {
  const { shifts, calendarName, generatedAt = new Date() } = params;
  const dtStamp = formatIcsUtcTimestamp(generatedAt) ?? formatIcsUtcTimestamp(new Date(0)) ?? '';

  const validShifts = shifts
    .map((shift) => ({
      shift,
      startMs: Date.parse(shift.startsAt),
      endMs: Date.parse(shift.endsAt),
    }))
    .filter(
      (entry) =>
        Number.isFinite(entry.startMs) &&
        Number.isFinite(entry.endMs) &&
        entry.endMs > entry.startMs,
    )
    .sort((a, b) => a.startMs - b.startMs);

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//ShiftManager//IT',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    foldIcsLine(`X-WR-CALNAME:${escapeIcsText(calendarName)}`),
  ];

  for (const { shift } of validShifts) {
    const dtStart = formatIcsUtcTimestamp(shift.startsAt);
    const dtEnd = formatIcsUtcTimestamp(shift.endsAt);
    if (!dtStart || !dtEnd) {
      continue;
    }
    const roleText = shift.roleLabel ? shift.roleLabel.trim() : '';
    const summary =
      roleText.length > 0 ? `Turno ShiftManager — ${roleText}` : 'Turno ShiftManager — Generico';

    lines.push('BEGIN:VEVENT');
    lines.push(foldIcsLine(`UID:shift-${shift.id}@shiftmanager`));
    lines.push(`DTSTAMP:${dtStamp}`);
    lines.push(`DTSTART:${dtStart}`);
    lines.push(`DTEND:${dtEnd}`);
    lines.push(foldIcsLine(`SUMMARY:${escapeIcsText(summary)}`));
    if (shift.notes && shift.notes.trim().length > 0) {
      lines.push(foldIcsLine(`DESCRIPTION:${escapeIcsText(shift.notes.trim())}`));
    }
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return `${lines.join('\r\n')}\r\n`;
}

/**
 * Avvia il download client-side di un contenuto `.ics` nel browser.
 */
export function downloadIcsFile(content: string, filename: string): void {
  const safeFilename = filename.endsWith('.ics') ? filename : `${filename}.ics`;
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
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
