import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import {
  formatIsoDateShort,
  formatRomeDateKey,
  formatRomeTime,
  type DateIsoRange,
} from '../lib/dates';
import { evaluateUnavailabilityDraft } from '../lib/unavailabilityChecks';
import { validateUnavailabilityInput } from '../lib/validation';
import type { Shift, Unavailability, UnavailabilityKind } from '../types/domain';
import { AlertBanner, Modal } from './ui';

export interface UnavailabilityFormPayload {
  readonly kind: UnavailabilityKind;
  readonly startDate: string;
  readonly endDate: string;
  readonly startTime: string | null;
  readonly endTime: string | null;
  readonly reason: string | null;
}

const MAX_PREVIEW_ITEMS = 3;

function formatOverlapSummary(u: Unavailability): string {
  const kindLabel =
    u.kind === 'ferie' ? 'Ferie' : u.kind === 'permesso' ? 'Permesso' : 'Indisponibilità';
  const dateLabel =
    u.endDate !== u.startDate
      ? `${formatIsoDateShort(u.startDate)} – ${formatIsoDateShort(u.endDate)}`
      : formatIsoDateShort(u.startDate);
  const timeLabel = u.startTime && u.endTime ? ` · ${u.startTime}–${u.endTime}` : '';
  const statusLabel = u.status === 'approved' ? 'approvata' : 'in attesa';
  return `${kindLabel} ${dateLabel}${timeLabel} (${statusLabel})`;
}

function formatShiftConflictSummary(shift: Shift): string {
  const dateLabel = formatIsoDateShort(formatRomeDateKey(shift.startsAt));
  const timeLabel = `${formatRomeTime(shift.startsAt)}–${formatRomeTime(shift.endsAt)}`;
  return shift.roleLabel ? `${dateLabel} · ${timeLabel} (${shift.roleLabel})` : `${dateLabel} · ${timeLabel}`;
}

export function UnavailabilityModal({
  isOpen,
  editing,
  busy,
  errorMessage,
  employeeId,
  existingUnavailabilities,
  employeeShifts,
  loadedRanges,
  shiftsLoading,
  shiftsFetchError,
  onPeriodChange,
  onClose,
  onSubmit,
}: {
  isOpen: boolean;
  editing: Unavailability | null;
  busy: boolean;
  errorMessage: string | null;
  employeeId: string;
  existingUnavailabilities: readonly Unavailability[];
  employeeShifts: readonly Shift[];
  loadedRanges: readonly DateIsoRange[];
  shiftsLoading: boolean;
  shiftsFetchError: boolean;
  onPeriodChange?: (startDate: string, endDate: string) => void;
  onClose: () => void;
  onSubmit: (payload: UnavailabilityFormPayload) => void;
}) {
  const todayIso = formatRomeDateKey(new Date());
  const [kind, setKind] = useState<UnavailabilityKind>('ferie');
  const [startDate, setStartDate] = useState(todayIso);
  const [endDate, setEndDate] = useState(todayIso);
  const [useTimeSlot, setUseTimeSlot] = useState(false);
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('12:00');
  const [reason, setReason] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const onPeriodChangeRef = useRef(onPeriodChange);
  onPeriodChangeRef.current = onPeriodChange;

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    setLocalError(null);
    if (editing) {
      setKind(editing.kind);
      setStartDate(editing.startDate);
      setEndDate(editing.endDate);
      const hasSlot = editing.startTime !== null && editing.endTime !== null;
      setUseTimeSlot(hasSlot);
      setStartTime(editing.startTime ?? '09:00');
      setEndTime(editing.endTime ?? '12:00');
      setReason(editing.reason ?? '');
    } else {
      setKind('ferie');
      setStartDate(todayIso);
      setEndDate(todayIso);
      setUseTimeSlot(false);
      setStartTime('09:00');
      setEndTime('12:00');
      setReason('');
    }
  }, [isOpen, editing, todayIso]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    onPeriodChangeRef.current?.(startDate, endDate);
  }, [isOpen, startDate, endDate]);

  const canUseTimeSlot = kind === 'permesso' && startDate === endDate;
  const activeSlot = canUseTimeSlot && useTimeSlot;

  const evaluation = useMemo(
    () =>
      evaluateUnavailabilityDraft({
        employeeId,
        kind,
        startDate,
        endDate,
        useTimeSlot: activeSlot,
        startTime,
        endTime,
        editingId: editing?.id ?? null,
        existingUnavailabilities,
        employeeShifts,
        loadedRanges,
        shiftsLoading,
        shiftsFetchError,
      }),
    [
      employeeId,
      kind,
      startDate,
      endDate,
      activeSlot,
      startTime,
      endTime,
      editing,
      existingUnavailabilities,
      employeeShifts,
      loadedRanges,
      shiftsLoading,
      shiftsFetchError,
    ],
  );

  const PreviewIcon =
    evaluation.severity === 'ok'
      ? CheckCircle2
      : evaluation.severity === 'warn'
        ? AlertTriangle
        : evaluation.severity === 'danger'
          ? AlertCircle
          : Info;

  const previewTitle =
    evaluation.severity === 'ok'
      ? 'Periodo libero'
      : evaluation.severity === 'warn'
        ? 'Turni assegnati nel periodo'
        : evaluation.severity === 'danger'
          ? 'Conflitto rilevato'
          : 'Anteprima periodo';

  const visibleOverlaps = evaluation.overlappingRequests.slice(0, MAX_PREVIEW_ITEMS);
  const extraOverlaps = evaluation.overlappingRequests.length - visibleOverlaps.length;
  const visibleConflictingShifts = evaluation.conflictingShifts.slice(0, MAX_PREVIEW_ITEMS);
  const extraConflictingShifts =
    evaluation.conflictingShifts.length - visibleConflictingShifts.length;
  const hasShiftConflict = evaluation.issues.some((i) => i.code === 'SHIFTS_EXIST_IN_PERIOD');

  const handleKindChange = (nextKind: UnavailabilityKind) => {
    setKind(nextKind);
    if (nextKind !== 'permesso') {
      setUseTimeSlot(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    const validationErr = validateUnavailabilityInput({
      kind,
      startDate,
      endDate,
      useTimeSlot: activeSlot,
      startTime,
      endTime,
    });
    if (validationErr) {
      setLocalError(validationErr.message);
      return;
    }

    onSubmit({
      kind,
      startDate,
      endDate,
      startTime: activeSlot ? startTime : null,
      endTime: activeSlot ? endTime : null,
      reason: reason.trim() ? reason.trim() : null,
    });
  };

  return (
    <Modal
      isOpen={isOpen}
      title={editing ? 'Modifica richiesta assenza' : 'Nuova richiesta assenza o permesso'}
      closeDisabled={busy}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>
            Annulla
          </button>
          <button type="submit" form="unavail-modal-form" className="btn btn-primary" disabled={busy}>
            {busy ? 'Invio...' : editing ? 'Aggiorna richiesta' : 'Invia richiesta'}
          </button>
        </>
      }
    >
      <form id="unavail-modal-form" className="form-stack" onSubmit={handleSubmit}>
        {localError ? <AlertBanner tone="danger" message={localError} /> : null}
        {errorMessage ? <AlertBanner tone="danger" message={errorMessage} /> : null}

        <div className="field">
          <label className="field-label" htmlFor="unavail-kind">
            Tipologia
          </label>
          <select
            id="unavail-kind"
            className="select"
            value={kind}
            onChange={(e) => {
              const val = e.target.value;
              if (val === 'ferie' || val === 'permesso' || val === 'indisponibilita') {
                handleKindChange(val);
              }
            }}
            disabled={busy}
          >
            <option value="ferie">Ferie (giornate intere)</option>
            <option value="permesso">Permesso (giornata o fascia oraria)</option>
            <option value="indisponibilita">Indisponibilità (giornate intere)</option>
          </select>
        </div>

        <div className="form-grid-2">
          <div className="field">
            <label className="field-label" htmlFor="unavail-start-date">
              Dal giorno
            </label>
            <input
              id="unavail-start-date"
              type="date"
              className="input mono"
              value={startDate}
              onChange={(e) => {
                const next = e.target.value;
                setStartDate(next);
                if (endDate < next) {
                  setEndDate(next);
                }
              }}
              disabled={busy}
              required
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="unavail-end-date">
              Al giorno
            </label>
            <input
              id="unavail-end-date"
              type="date"
              className="input mono"
              value={endDate}
              min={startDate}
              onChange={(e) => {
                const next = e.target.value;
                setEndDate(next);
                if (next !== startDate) {
                  setUseTimeSlot(false);
                }
              }}
              disabled={busy}
              required
            />
          </div>
        </div>

        {canUseTimeSlot ? (
          <div className="field">
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={useTimeSlot}
                onChange={(e) => setUseTimeSlot(e.target.checked)}
                disabled={busy}
              />
              <span>Specifica una fascia oraria (permettendo turni nel resto della giornata)</span>
            </label>
          </div>
        ) : null}

        {canUseTimeSlot && useTimeSlot ? (
          <div className="form-grid-2">
            <div className="field">
              <label className="field-label" htmlFor="unavail-start-time">
                Dalle ore
              </label>
              <input
                id="unavail-start-time"
                type="time"
                className="input mono"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                disabled={busy}
                required
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="unavail-end-time">
                Alle ore
              </label>
              <input
                id="unavail-end-time"
                type="time"
                className="input mono"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                disabled={busy}
                required
              />
            </div>
          </div>
        ) : null}

        <div className="field">
          <label className="field-label" htmlFor="unavail-reason">
            Motivazione (opzionale)
          </label>
          <textarea
            id="unavail-reason"
            className="textarea"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            disabled={busy}
            placeholder="Es. Visita medica, esigenze familiari..."
          />
        </div>

        <div className={`alert alert-${evaluation.severity} shift-preview-box`} aria-live="polite">
          <div className="shift-preview-body">
            <div className="shift-preview-header">
              <div className="shift-preview-title-wrap">
                <PreviewIcon size={15} aria-hidden="true" style={{ flexShrink: 0 }} />
                <span>{previewTitle}</span>
              </div>
              {evaluation.durationLabel ? (
                <span className="shift-preview-metrics mono tabular">{evaluation.durationLabel}</span>
              ) : null}
            </div>

            {evaluation.severity === 'ok' ? (
              <div className="shift-preview-ok-note">
                Periodo libero: nessuna richiesta sovrapposta e nessun turno assegnato.
              </div>
            ) : (
              <>
                {evaluation.issues.length > 0 ? (
                  <ul className="shift-preview-list">
                    {evaluation.issues.map((issue) => (
                      <li key={issue.code}>{issue.message}</li>
                    ))}
                  </ul>
                ) : null}

                {visibleOverlaps.length > 0 ? (
                  <ul className="shift-preview-list mono">
                    {visibleOverlaps.map((item) => (
                      <li key={item.id}>{formatOverlapSummary(item)}</li>
                    ))}
                    {extraOverlaps > 0 ? <li>+ altri {extraOverlaps}...</li> : null}
                  </ul>
                ) : null}

                {visibleConflictingShifts.length > 0 ? (
                  <ul className="shift-preview-list mono">
                    {visibleConflictingShifts.map((shift) => (
                      <li key={shift.id}>{formatShiftConflictSummary(shift)}</li>
                    ))}
                    {extraConflictingShifts > 0 ? <li>+ altri {extraConflictingShifts}...</li> : null}
                  </ul>
                ) : null}

                {hasShiftConflict ? (
                  <div className="shift-preview-submetric">
                    Potrai inviare la richiesta, ma dovrai cedere o scambiare i turni in I miei
                    turni prima dell&apos;approvazione del Manager.
                  </div>
                ) : null}
              </>
            )}
          </div>
        </div>
      </form>
    </Modal>
  );
}
