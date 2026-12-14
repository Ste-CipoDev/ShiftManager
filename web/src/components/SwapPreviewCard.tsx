import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { formatHours, formatIsoDateShort } from '../lib/dates';
import type { ShiftCheckSeverity } from '../lib/shiftChecks';
import type { ColleagueSwapPreview, IncomingSwapEvaluation } from '../lib/swapChecks';

function PreviewStatusIcon({ severity }: { severity: ShiftCheckSeverity }) {
  const Icon =
    severity === 'ok'
      ? CheckCircle2
      : severity === 'warn'
        ? AlertTriangle
        : severity === 'danger'
          ? AlertCircle
          : Info;
  return <Icon size={15} aria-hidden="true" style={{ flexShrink: 0 }} />;
}

function formatSignedHours(hours: number): string {
  if (hours > 0) {
    return `+${formatHours(hours)}`;
  }
  if (hours < 0) {
    return `-${formatHours(Math.abs(hours))}`;
  }
  return '0h';
}

export function IncomingSwapPreviewBox({
  evaluation,
  title,
}: {
  evaluation: IncomingSwapEvaluation;
  title?: string;
}) {
  const resolvedTitle =
    title ??
    (evaluation.severity === 'ok'
      ? 'Compatibile con i tuoi vincoli'
      : evaluation.severity === 'warn'
        ? 'Attenzione ore contrattuali'
        : evaluation.severity === 'danger'
          ? 'Possibile conflitto rilevato'
          : 'Verifica informativa');

  const hasTargetMetrics =
    evaluation.targetWeekBeforeHours !== null &&
    evaluation.targetWeekAfterHours !== null &&
    evaluation.targetWeekDeltaHours !== null;

  const hasOutgoingMetrics =
    evaluation.isOneToOne &&
    !evaluation.sameWeek &&
    evaluation.outgoingWeekMonday !== null &&
    evaluation.outgoingWeekBeforeHours !== null &&
    evaluation.outgoingWeekAfterHours !== null &&
    evaluation.outgoingWeekDeltaHours !== null;

  return (
    <div className={`alert alert-${evaluation.severity} shift-preview-box`} aria-live="polite">
      <div className="shift-preview-body">
        <div className="shift-preview-header">
          <div className="shift-preview-title-wrap">
            <PreviewStatusIcon severity={evaluation.severity} />
            <span className="shift-preview-title">{resolvedTitle}</span>
          </div>
          {hasTargetMetrics ? (
            <span className="shift-preview-metrics mono tabular">
              {formatHours(evaluation.targetWeekBeforeHours)} →{' '}
              {formatHours(evaluation.targetWeekAfterHours)} /{' '}
              {formatHours(evaluation.contractWeeklyHours)} (
              {formatSignedHours(evaluation.targetWeekDeltaHours)}) · max{' '}
              {formatHours(evaluation.maxWeeklyHours)}
            </span>
          ) : evaluation.incomingHours > 0 ? (
            <span className="shift-preview-metrics mono tabular">
              Turno {formatHours(evaluation.incomingHours)}
            </span>
          ) : null}
        </div>

        {hasOutgoingMetrics ? (
          <div className="shift-preview-submetric mono tabular">
            Settimana ceduta ({formatIsoDateShort(evaluation.outgoingWeekMonday)}):{' '}
            {formatHours(evaluation.outgoingWeekBeforeHours)} →{' '}
            {formatHours(evaluation.outgoingWeekAfterHours)} (
            {formatSignedHours(evaluation.outgoingWeekDeltaHours)})
          </div>
        ) : null}

        {evaluation.issues.length > 0 ? (
          <ul className="shift-preview-list">
            {evaluation.issues.map((issue, idx) => (
              <li key={`${issue.code}-${idx}`}>{issue.message}</li>
            ))}
          </ul>
        ) : (
          <div className="shift-preview-ok-note">
            Nessuna sovrapposizione, riposo rispettato e nessuna assenza in conflitto.
          </div>
        )}
      </div>
    </div>
  );
}

export function ColleagueSwapPreviewBox({
  preview,
  colleagueName,
}: {
  preview: ColleagueSwapPreview;
  colleagueName: string;
}) {
  const title =
    preview.severity === 'ok'
      ? `Turni visibili di ${colleagueName}: nessun conflitto`
      : preview.severity === 'warn'
        ? `Attenzione riposo visibile (${colleagueName})`
        : preview.severity === 'danger'
          ? `Conflitto rilevato (${colleagueName})`
          : `Verifica parziale (${colleagueName})`;

  return (
    <div className={`alert alert-${preview.severity} shift-preview-box`} aria-live="polite">
      <div className="shift-preview-body">
        <div className="shift-preview-header">
          <div className="shift-preview-title-wrap">
            <PreviewStatusIcon severity={preview.severity} />
            <span className="shift-preview-title">{title}</span>
          </div>
        </div>

        {preview.issues.length > 0 ? (
          <ul className="shift-preview-list">
            {preview.issues.map((issue, idx) => (
              <li key={`${issue.code}-${idx}`}>{issue.message}</li>
            ))}
          </ul>
        ) : null}

        <div className="shift-preview-ok-note">{preview.privacyNote}</div>
      </div>
    </div>
  );
}
