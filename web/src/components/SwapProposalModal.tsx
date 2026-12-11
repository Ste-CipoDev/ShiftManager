import { useEffect, useState, type FormEvent } from 'react';
import { formatIsoDateShort, formatRomeDateKey, formatRomeTime } from '../lib/dates';
import type { Shift, TeamMember } from '../types/domain';
import { AlertBanner, Modal } from './ui';

type SwapMode = 'open' | 'direct_transfer' | 'one_to_one';

export function SwapProposalModal({
  isOpen,
  shift,
  currentUserId,
  colleagues,
  teamShifts,
  busy,
  errorMessage,
  onClose,
  onSubmit,
}: {
  isOpen: boolean;
  shift: Shift | null;
  currentUserId: string;
  colleagues: readonly TeamMember[];
  teamShifts: readonly Shift[];
  busy: boolean;
  errorMessage: string | null;
  onClose: () => void;
  onSubmit: (payload: {
    shiftId: string;
    targetEmployeeId: string | null;
    targetShiftId: string | null;
    note: string | null;
  }) => void;
}) {
  const activeColleagues = colleagues.filter((c) => c.isActive && c.id !== currentUserId);

  const [mode, setMode] = useState<SwapMode>('open');
  const [targetEmployeeId, setTargetEmployeeId] = useState('');
  const [targetShiftId, setTargetShiftId] = useState('');
  const [note, setNote] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    setLocalError(null);
    setMode('open');
    setTargetEmployeeId(activeColleagues[0]?.id ?? '');
    setTargetShiftId('');
    setNote('');
  }, [isOpen]);

  const colleagueShifts = teamShifts.filter(
    (s) => s.employeeId === targetEmployeeId && Date.parse(s.startsAt) > Date.now(),
  );

  useEffect(() => {
    if (mode === 'one_to_one') {
      setTargetShiftId(colleagueShifts[0]?.id ?? '');
    } else {
      setTargetShiftId('');
    }
  }, [mode, targetEmployeeId]);

  if (!shift) {
    return null;
  }

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    if (mode !== 'open' && !targetEmployeeId) {
      setLocalError('Seleziona un collega destinatario.');
      return;
    }
    if (mode === 'one_to_one' && !targetShiftId) {
      setLocalError('Seleziona un turno futuro del collega per proporre uno scambio 1:1.');
      return;
    }

    onSubmit({
      shiftId: shift.id,
      targetEmployeeId: mode === 'open' ? null : targetEmployeeId,
      targetShiftId: mode === 'one_to_one' ? targetShiftId : null,
      note: note.trim() ? note.trim() : null,
    });
  };

  const shiftDateKey = formatRomeDateKey(shift.startsAt);

  return (
    <Modal
      isOpen={isOpen}
      title="Cedi o scambia turno"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>
            Annulla
          </button>
          <button type="submit" form="swap-proposal-form" className="btn btn-primary" disabled={busy}>
            {busy ? 'Invio...' : 'Invia proposta'}
          </button>
        </>
      }
    >
      <form id="swap-proposal-form" className="form-stack" onSubmit={handleSubmit}>
        <div
          style={{
            padding: 12,
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'var(--bg-elevated)',
            border: '1px solid var(--border-subtle)',
          }}
        >
          <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Turno selezionato</div>
          <div className="mono" style={{ fontWeight: 600, marginTop: 2 }}>
            {formatIsoDateShort(shiftDateKey)} · {formatRomeTime(shift.startsAt)}–
            {formatRomeTime(shift.endsAt)}
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
            {shift.roleLabel ?? 'Turno generico'}
          </div>
        </div>

        {localError ? <AlertBanner tone="danger" message={localError} /> : null}
        {errorMessage ? <AlertBanner tone="danger" message={errorMessage} /> : null}

        <div className="field">
          <span className="field-label">Modalità richiesta</span>
          <div className="segmented" style={{ width: '100%', flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`segmented-btn ${mode === 'open' ? 'active' : ''}`}
              style={{ flex: 1 }}
              onClick={() => setMode('open')}
            >
              Bacheca team
            </button>
            <button
              type="button"
              className={`segmented-btn ${mode === 'direct_transfer' ? 'active' : ''}`}
              style={{ flex: 1 }}
              onClick={() => setMode('direct_transfer')}
            >
              Cessione mirata
            </button>
            <button
              type="button"
              className={`segmented-btn ${mode === 'one_to_one' ? 'active' : ''}`}
              style={{ flex: 1 }}
              onClick={() => setMode('one_to_one')}
            >
              Scambio 1:1
            </button>
          </div>
        </div>

        {mode === 'open' ? (
          <AlertBanner
            tone="info"
            message="Il turno sarà visibile nella bacheca aperta del team. Il primo collega che si candida passerà la richiesta al Manager per l'approvazione finale."
          />
        ) : (
          <div className="field">
            <label className="field-label" htmlFor="swap-colleague">
              Collega destinatario
            </label>
            <select
              id="swap-colleague"
              className="select"
              value={targetEmployeeId}
              onChange={(e) => setTargetEmployeeId(e.target.value)}
              disabled={busy}
            >
              {activeColleagues.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.fullName} ({c.jobRole})
                </option>
              ))}
            </select>
          </div>
        )}

        {mode === 'one_to_one' ? (
          <div className="field">
            <label className="field-label" htmlFor="swap-target-shift">
              Turno del collega da ricevere in cambio
            </label>
            {colleagueShifts.length === 0 ? (
              <AlertBanner
                tone="warn"
                message="Questo collega non ha turni futuri caricati nella settimana visualizzata."
              />
            ) : (
              <select
                id="swap-target-shift"
                className="select"
                value={targetShiftId}
                onChange={(e) => setTargetShiftId(e.target.value)}
                disabled={busy}
              >
                {colleagueShifts.map((s) => (
                  <option key={s.id} value={s.id}>
                    {formatIsoDateShort(formatRomeDateKey(s.startsAt))} ·{' '}
                    {formatRomeTime(s.startsAt)}–{formatRomeTime(s.endsAt)} (
                    {s.roleLabel ?? 'Generico'})
                  </option>
                ))}
              </select>
            )}
          </div>
        ) : null}

        <div className="field">
          <label className="field-label" htmlFor="swap-note">
            Nota per il collega e il Manager (opzionale)
          </label>
          <textarea
            id="swap-note"
            className="textarea"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            disabled={busy}
            placeholder="Es. Impegno familiare serale..."
          />
        </div>
      </form>
    </Modal>
  );
}
