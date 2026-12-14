import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import {
  formatHours,
  formatIsoDateShort,
  formatRomeDateKey,
  formatRomeTime,
} from '../lib/dates';
import type {
  ManagerSwapReviewEvaluation,
  ManagerUnavailabilityReviewEvaluation,
  RequesterTransferImpact,
} from '../lib/managerReviewChecks';
import type { ShiftCheckSeverity } from '../lib/shiftChecks';
import type { IncomingSwapEvaluation } from '../lib/swapChecks';

const MAX_COMPACT_ITEMS = 3;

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

function isIncomingSwapEvaluation(
  impact: RequesterTransferImpact | IncomingSwapEvaluation,
): impact is IncomingSwapEvaluation {
  return 'issues' in impact;
}

function CompactListOverflow({ total, shown }: { total: number; shown: number }) {
  const remaining = total - shown;
  if (remaining <= 0) {
    return null;
  }
  return (
    <li className="review-preview-more">
      +{remaining} {remaining === 1 ? 'altro elemento' : 'altri elementi'}
    </li>
  );
}

function IncomingSideSummary({
  label,
  impact,
}: {
  label: string;
  impact: IncomingSwapEvaluation | null;
}) {
  if (!impact) {
    return (
      <div className="review-preview-side">
        <div className="review-preview-side-header">
          <span className="review-preview-side-name">{label}</span>
        </div>
        <div className="shift-preview-ok-note">Profilo non disponibile per il controllo.</div>
      </div>
    );
  }

  const hasTargetMetrics =
    impact.targetWeekBeforeHours !== null &&
    impact.targetWeekAfterHours !== null &&
    impact.targetWeekDeltaHours !== null;

  const hasOutgoingMetrics =
    impact.isOneToOne &&
    !impact.sameWeek &&
    impact.outgoingWeekMonday !== null &&
    impact.outgoingWeekBeforeHours !== null &&
    impact.outgoingWeekAfterHours !== null &&
    impact.outgoingWeekDeltaHours !== null;

  const visibleIssues = impact.issues.slice(0, MAX_COMPACT_ITEMS);

  return (
    <div className="review-preview-side">
      <div className="review-preview-side-header">
        <span className="review-preview-side-name">
          <PreviewStatusIcon severity={impact.severity} />
          <span>{label}</span>
        </span>
        {hasTargetMetrics ? (
          <span className="shift-preview-metrics mono tabular">
            {formatHours(impact.targetWeekBeforeHours)} → {formatHours(impact.targetWeekAfterHours)} /{' '}
            {formatHours(impact.contractWeeklyHours)} ({formatSignedHours(impact.targetWeekDeltaHours)}) ·
            max {formatHours(impact.maxWeeklyHours)}
          </span>
        ) : impact.incomingHours > 0 ? (
          <span className="shift-preview-metrics mono tabular">
            +{formatHours(impact.incomingHours)}
          </span>
        ) : null}
      </div>

      {hasOutgoingMetrics ? (
        <div className="shift-preview-submetric mono tabular">
          Sett. ceduta ({formatIsoDateShort(impact.outgoingWeekMonday)}):{' '}
          {formatHours(impact.outgoingWeekBeforeHours)} → {formatHours(impact.outgoingWeekAfterHours)} (
          {formatSignedHours(impact.outgoingWeekDeltaHours)})
        </div>
      ) : null}

      {visibleIssues.length > 0 ? (
        <ul className="shift-preview-list">
          {visibleIssues.map((issue, idx) => (
            <li key={`${issue.code}-${idx}`}>{issue.message}</li>
          ))}
          <CompactListOverflow total={impact.issues.length} shown={visibleIssues.length} />
        </ul>
      ) : (
        <div className="shift-preview-ok-note">Nessun conflitto su turni, riposo o assenze.</div>
      )}
    </div>
  );
}

function TransferRequesterSummary({
  label,
  impact,
}: {
  label: string;
  impact: RequesterTransferImpact;
}) {
  const sideSeverity: ShiftCheckSeverity = !impact.isActive
    ? 'danger'
    : !impact.inLoadedWindow
      ? 'info'
      : 'ok';

  return (
    <div className="review-preview-side">
      <div className="review-preview-side-header">
        <span className="review-preview-side-name">
          <PreviewStatusIcon severity={sideSeverity} />
          <span>{label} (cedente)</span>
        </span>
        {impact.inLoadedWindow && impact.beforeHours !== null && impact.afterHours !== null ? (
          <span className="shift-preview-metrics mono tabular">
            {formatHours(impact.beforeHours)} → {formatHours(impact.afterHours)} /{' '}
            {formatHours(impact.contractWeeklyHours)} ({formatSignedHours(impact.deltaHours)}) · max{' '}
            {formatHours(impact.maxWeeklyHours)}
          </span>
        ) : (
          <span className="shift-preview-metrics mono tabular">
            {formatSignedHours(impact.deltaHours)}
          </span>
        )}
      </div>
      {!impact.isActive ? (
        <div className="shift-preview-ok-note">Profilo cedente non attivo.</div>
      ) : !impact.inLoadedWindow ? (
        <div className="shift-preview-ok-note">
          Settimana ({formatIsoDateShort(impact.weekMonday)}) fuori dalla finestra caricata.
        </div>
      ) : (
        <div className="shift-preview-ok-note">Cessione singola senza turno in entrata.</div>
      )}
    </div>
  );
}

export function ManagerSwapPreviewBox({
  evaluation,
  requesterName,
  targetName,
}: {
  evaluation: ManagerSwapReviewEvaluation;
  requesterName: string;
  targetName: string;
}) {
  if (evaluation.isStale) {
    const visibleReasons = evaluation.staleReasons.slice(0, MAX_COMPACT_ITEMS);
    return (
      <div className="alert alert-danger shift-preview-box" aria-live="polite">
        <div className="shift-preview-body">
          <div className="shift-preview-header">
            <div className="shift-preview-title-wrap">
              <PreviewStatusIcon severity="danger" />
              <span className="shift-preview-title">Richiesta non più coerente (dati variati)</span>
            </div>
            {evaluation.isPastShift ? (
              <span className="shift-preview-metrics mono tabular">Turno passato</span>
            ) : null}
          </div>
          <ul className="shift-preview-list">
            {visibleReasons.map((reason, idx) => (
              <li key={idx}>{reason}</li>
            ))}
            <CompactListOverflow
              total={evaluation.staleReasons.length}
              shown={visibleReasons.length}
            />
          </ul>
        </div>
      </div>
    );
  }

  const title =
    evaluation.severity === 'ok'
      ? 'Pre-verifica superata per entrambi i dipendenti'
      : evaluation.severity === 'warn'
        ? 'Attenzione al monte ore contrattuale'
        : evaluation.severity === 'danger'
          ? 'Possibile conflitto o vincolo violato'
          : 'Verifica informativa parziale';

  return (
    <div className={`alert alert-${evaluation.severity} shift-preview-box`} aria-live="polite">
      <div className="shift-preview-body">
        <div className="shift-preview-header">
          <div className="shift-preview-title-wrap">
            <PreviewStatusIcon severity={evaluation.severity} />
            <span className="shift-preview-title">{title}</span>
          </div>
          {evaluation.isPastShift ? (
            <span className="shift-preview-metrics mono tabular">Turno già iniziato/trascorso</span>
          ) : null}
        </div>

        <div className="review-preview-split">
          <IncomingSideSummary
            label={evaluation.isOneToOne ? `${targetName} (riceve)` : `${targetName} (subentra)`}
            impact={evaluation.targetImpact}
          />
          {evaluation.requesterImpact ? (
            isIncomingSwapEvaluation(evaluation.requesterImpact) ? (
              <IncomingSideSummary
                label={`${requesterName} (riceve in cambio)`}
                impact={evaluation.requesterImpact}
              />
            ) : (
              <TransferRequesterSummary
                label={requesterName}
                impact={evaluation.requesterImpact}
              />
            )
          ) : (
            <IncomingSideSummary label={requesterName} impact={null} />
          )}
        </div>
      </div>
    </div>
  );
}

export function ManagerUnavailabilityPreviewBox({
  evaluation,
}: {
  evaluation: ManagerUnavailabilityReviewEvaluation;
}) {
  const title =
    evaluation.severity === 'ok'
      ? 'Nessun conflitto con turni o assenze nel periodo'
      : evaluation.severity === 'danger'
        ? 'Turni assegnati in conflitto nel periodo'
        : evaluation.severity === 'warn'
          ? `Assenze concorrenti ${evaluation.scopeLabel}`
          : 'Pre-verifica turni parziale';

  const visibleConflicts = evaluation.conflictingShifts.slice(0, MAX_COMPACT_ITEMS);
  const visibleAbsences = evaluation.concurrentAbsences.slice(0, MAX_COMPACT_ITEMS);
  const infoIssues = evaluation.issues.filter(
    (issue) => issue.code !== 'SHIFTS_EXIST_IN_PERIOD' && issue.code !== 'CONCURRENT_ABSENCES',
  );

  return (
    <div className={`alert alert-${evaluation.severity} shift-preview-box`} aria-live="polite">
      <div className="shift-preview-body">
        <div className="shift-preview-header">
          <div className="shift-preview-title-wrap">
            <PreviewStatusIcon severity={evaluation.severity} />
            <span className="shift-preview-title">{title}</span>
          </div>
          {evaluation.conflictingShifts.length > 0 ? (
            <span className="shift-preview-metrics mono tabular">
              {evaluation.conflictingShifts.length}{' '}
              {evaluation.conflictingShifts.length === 1 ? 'turno in conflitto' : 'turni in conflitto'}
            </span>
          ) : null}
        </div>

        {visibleConflicts.length > 0 ? (
          <ul className="shift-preview-list">
            {visibleConflicts.map((s) => (
              <li key={s.id} className="mono tabular">
                Turno in conflitto: {formatIsoDateShort(formatRomeDateKey(s.startsAt))}{' '}
                {formatRomeTime(s.startsAt)}–{formatRomeTime(s.endsAt)}
                {s.roleLabel ? ` (${s.roleLabel})` : ''}
              </li>
            ))}
            <CompactListOverflow
              total={evaluation.conflictingShifts.length}
              shown={visibleConflicts.length}
            />
          </ul>
        ) : null}

        {visibleAbsences.length > 0 ? (
          <ul className="shift-preview-list">
            {visibleAbsences.map((item) => {
              const u = item.unavailability;
              const dateRange =
                u.endDate !== u.startDate
                  ? `${formatIsoDateShort(u.startDate)}–${formatIsoDateShort(u.endDate)}`
                  : formatIsoDateShort(u.startDate);
              const timeSlot =
                u.startTime && u.endTime ? ` ${u.startTime}–${u.endTime}` : '';
              const statusLabel = u.status === 'approved' ? 'Approvata' : 'In attesa';
              return (
                <li key={u.id}>
                  {item.employeeName} · {u.kind} (
                  <span className="mono tabular">
                    {dateRange}
                    {timeSlot}
                  </span>
                  ) · {statusLabel}
                </li>
              );
            })}
            <CompactListOverflow
              total={evaluation.concurrentAbsences.length}
              shown={visibleAbsences.length}
            />
          </ul>
        ) : null}

        {infoIssues.length > 0 ? (
          <ul className="shift-preview-list">
            {infoIssues.slice(0, MAX_COMPACT_ITEMS).map((issue, idx) => (
              <li key={`${issue.code}-${idx}`}>{issue.message}</li>
            ))}
          </ul>
        ) : null}

        {evaluation.severity === 'ok' ? (
          <div className="shift-preview-ok-note">
            Nessun turno assegnato nel periodo e nessuna assenza concorrente {evaluation.scopeLabel}.
          </div>
        ) : null}
      </div>
    </div>
  );
}
