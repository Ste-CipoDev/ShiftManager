import { useEffect, useState, type FormEvent } from 'react';
import { formatRomeDateKey } from '../lib/dates';
import { validateUnavailabilityInput } from '../lib/validation';
import type { Unavailability, UnavailabilityKind } from '../types/domain';
import { AlertBanner, Modal } from './ui';

export interface UnavailabilityFormPayload {
  readonly kind: UnavailabilityKind;
  readonly startDate: string;
  readonly endDate: string;
  readonly startTime: string | null;
  readonly endTime: string | null;
  readonly reason: string | null;
}

export function UnavailabilityModal({
  isOpen,
  editing,
  busy,
  errorMessage,
  onClose,
  onSubmit,
}: {
  isOpen: boolean;
  editing: Unavailability | null;
  busy: boolean;
  errorMessage: string | null;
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

  const canUseTimeSlot = kind === 'permesso' && startDate === endDate;

  const handleKindChange = (nextKind: UnavailabilityKind) => {
    setKind(nextKind);
    if (nextKind !== 'permesso') {
      setUseTimeSlot(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    const activeSlot = canUseTimeSlot && useTimeSlot;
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
      </form>
    </Modal>
  );
}
