import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Info } from 'lucide-react';
import {
  formatHours,
  formatIsoDateShort,
  formatRomeDateKey,
  formatRomeTime,
  getIsoWeekMonday,
  shiftDurationHours,
} from '../lib/dates';
import { computeWeekHours, roundHours2 } from '../lib/shiftChecks';
import {
  evaluateColleagueSwapPreview,
  evaluateIncomingSwapForEmployee,
} from '../lib/swapChecks';
import type { Profile, Shift, TeamMember, Unavailability } from '../types/domain';
import { ColleagueSwapPreviewBox, IncomingSwapPreviewBox } from './SwapPreviewCard';
import { AlertBanner, Modal } from './ui';

type SwapMode = 'open' | 'direct_transfer' | 'one_to_one';

export function SwapProposalModal({
  isOpen,
  shift,
  currentUserProfile,
  colleagues,
  teamShifts,
  loadedWeekMondays,
  approvedUnavailabilities,
  busy,
  errorMessage,
  onClose,
  onSubmit,
}: {
  isOpen: boolean;
  shift: Shift | null;
  currentUserProfile: Profile;
  colleagues: readonly TeamMember[];
  teamShifts: readonly Shift[];
  loadedWeekMondays: readonly string[];
  approvedUnavailabilities: readonly Unavailability[];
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
  const activeColleagues = useMemo(
    () => colleagues.filter((c) => c.isActive && c.id !== currentUserProfile.id),
    [colleagues, currentUserProfile.id],
  );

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

  const colleagueShifts = useMemo(() => {
    const nowMs = Date.now();
    return teamShifts
      .filter((s) => s.employeeId === targetEmployeeId && Date.parse(s.startsAt) > nowMs)
      .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  }, [teamShifts, targetEmployeeId]);

  useEffect(() => {
    if (mode !== 'one_to_one') {
      setTargetShiftId('');
      return;
    }
    const stillPresent = colleagueShifts.some((s) => s.id === targetShiftId);
    if (!stillPresent) {
      setTargetShiftId(colleagueShifts[0]?.id ?? '');
    }
  }, [mode, colleagueShifts, targetShiftId]);

  const selectedColleague = useMemo(
    () => activeColleagues.find((c) => c.id === targetEmployeeId),
    [activeColleagues, targetEmployeeId],
  );

  const selectedColleagueShift = useMemo(
    () => colleagueShifts.find((s) => s.id === targetShiftId),
    [colleagueShifts, targetShiftId],
  );

  const myShifts = useMemo(
    () => teamShifts.filter((s) => s.employeeId === currentUserProfile.id),
    [teamShifts, currentUserProfile.id],
  );

  const requesterOneToOneEval = useMemo(() => {
    if (!shift || mode !== 'one_to_one' || !selectedColleagueShift) {
      return null;
    }
    return evaluateIncomingSwapForEmployee({
      employee: currentUserProfile,
      incomingShift: selectedColleagueShift,
      outgoingShift: shift,
      employeeShifts: myShifts,
      approvedUnavailabilities,
      loadedWeekMondays,
    });
  }, [
    shift,
    mode,
    selectedColleagueShift,
    currentUserProfile,
    myShifts,
    approvedUnavailabilities,
    loadedWeekMondays,
  ]);

  const colleaguePreview = useMemo(() => {
    if (!shift || mode === 'open' || !selectedColleague) {
      return null;
    }
    if (mode === 'one_to_one' && !selectedColleagueShift) {
      return null;
    }
    return evaluateColleagueSwapPreview({
      offeredShift: shift,
      colleagueId: selectedColleague.id,
      colleagueName: selectedColleague.fullName,
      excludedColleagueShiftId: mode === 'one_to_one' ? (selectedColleagueShift?.id ?? null) : null,
      teamShifts,
      loadedWeekMondays,
    });
  }, [shift, mode, selectedColleague, selectedColleagueShift, teamShifts, loadedWeekMondays]);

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
  const offeredHours = shiftDurationHours(shift);
  const offeredWeekMonday = getIsoWeekMonday(shiftDateKey);
  const offeredWeekInWindow = loadedWeekMondays.includes(offeredWeekMonday);
  const requesterWeekBefore = offeredWeekInWindow
    ? computeWeekHours(myShifts, offeredWeekMonday)
    : null;
  const requesterWeekAfter =
    requesterWeekBefore !== null ? roundHours2(Math.max(0, requesterWeekBefore - offeredHours)) : null;

  return (
    <Modal
      isOpen={isOpen}
      title="Cedi o scambia turno"
      closeDisabled={busy}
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

        {mode === 'direct_transfer' && selectedColleague && colleaguePreview ? (
          <div className="swap-preview-stack">
            <div className="alert alert-info shift-preview-box" aria-live="polite">
              <div className="shift-preview-body">
                <div className="shift-preview-header">
                  <div className="shift-preview-title-wrap">
                    <Info size={15} aria-hidden="true" style={{ flexShrink: 0 }} />
                    <span className="shift-preview-title">Impatto sulle tue ore cedute</span>
                  </div>
                  <span className="shift-preview-metrics mono tabular">
                    {requesterWeekBefore !== null && requesterWeekAfter !== null
                      ? `${formatHours(requesterWeekBefore)} → ${formatHours(requesterWeekAfter)} (-${formatHours(offeredHours)})`
                      : `-${formatHours(offeredHours)}`}
                  </span>
                </div>
                <div className="shift-preview-ok-note">
                  {requesterWeekBefore !== null
                    ? `Se approvata, nella settimana del ${formatIsoDateShort(offeredWeekMonday)} cedi ${formatHours(offeredHours)}.`
                    : `Se approvata, cedi un turno da ${formatHours(offeredHours)}.`}
                </div>
              </div>
            </div>
            <ColleagueSwapPreviewBox
              preview={colleaguePreview}
              colleagueName={selectedColleague.fullName}
            />
          </div>
        ) : null}

        {mode === 'one_to_one' && requesterOneToOneEval && selectedColleague && colleaguePreview ? (
          <div className="swap-preview-stack">
            <IncomingSwapPreviewBox
              evaluation={requesterOneToOneEval}
              title="Impatto sui tuoi turni"
            />
            <ColleagueSwapPreviewBox
              preview={colleaguePreview}
              colleagueName={selectedColleague.fullName}
            />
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
