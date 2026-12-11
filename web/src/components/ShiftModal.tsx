import { useEffect, useState, type FormEvent } from 'react';
import {
  SHIFT_PRESETS,
  computeShiftBoundsIso,
  formatRomeDateKey,
  formatRomeTime,
} from '../lib/dates';
import type { OperationalRole, Profile, Shift } from '../types/domain';
import { AlertBanner, Modal } from './ui';

export interface ShiftFormSubmitPayload {
  readonly employeeId: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly roleLabel: string | null;
  readonly notes: string | null;
}

export function ShiftModal({
  isOpen,
  editingShift,
  initialEmployeeId,
  initialDateIso,
  employees,
  roles,
  busy,
  errorMessage,
  onClose,
  onSubmit,
  onDelete,
}: {
  isOpen: boolean;
  editingShift: Shift | null;
  initialEmployeeId: string;
  initialDateIso: string;
  employees: readonly Profile[];
  roles: readonly OperationalRole[];
  busy: boolean;
  errorMessage: string | null;
  onClose: () => void;
  onSubmit: (payload: ShiftFormSubmitPayload) => void;
  onDelete?: (shiftId: string) => void;
}) {
  const activeEmployees = employees.filter((e) => e.isActive);

  const [employeeId, setEmployeeId] = useState(initialEmployeeId);
  const [dateIso, setDateIso] = useState(initialDateIso);
  const [startTime, setStartTime] = useState('08:00');
  const [endTime, setEndTime] = useState('16:00');
  const [roleLabel, setRoleLabel] = useState('');
  const [notes, setNotes] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    setLocalError(null);
    if (editingShift) {
      setEmployeeId(editingShift.employeeId);
      setDateIso(formatRomeDateKey(editingShift.startsAt));
      setStartTime(formatRomeTime(editingShift.startsAt));
      setEndTime(formatRomeTime(editingShift.endsAt));
      setRoleLabel(editingShift.roleLabel ?? '');
      setNotes(editingShift.notes ?? '');
    } else {
      const targetEmp =
        activeEmployees.find((e) => e.id === initialEmployeeId) ?? activeEmployees[0];
      setEmployeeId(targetEmp?.id ?? '');
      setDateIso(initialDateIso);
      setStartTime('08:00');
      setEndTime('16:00');
      setRoleLabel(targetEmp?.jobRole ?? '');
      setNotes('');
    }
  }, [isOpen, editingShift, initialEmployeeId, initialDateIso]);

  const crossesMidnight = startTime.length > 0 && endTime.length > 0 && endTime <= startTime;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    if (!employeeId) {
      setLocalError('Seleziona un dipendente attivo.');
      return;
    }
    if (!dateIso || !startTime || !endTime) {
      setLocalError('Compila data, ora inizio e ora fine.');
      return;
    }
    const bounds = computeShiftBoundsIso(dateIso, startTime, endTime);
    const hours = (Date.parse(bounds.endsAt) - Date.parse(bounds.startsAt)) / 3_600_000;
    if (hours <= 0 || hours > 13) {
      setLocalError('La durata del turno deve essere compresa tra 1 minuto e 13 ore.');
      return;
    }

    onSubmit({
      employeeId,
      startsAt: bounds.startsAt,
      endsAt: bounds.endsAt,
      roleLabel: roleLabel.trim() ? roleLabel.trim() : null,
      notes: notes.trim() ? notes.trim() : null,
    });
  };

  return (
    <Modal
      isOpen={isOpen}
      title={editingShift ? 'Modifica turno' : 'Nuovo turno'}
      onClose={onClose}
      footer={
        <>
          {editingShift && onDelete ? (
            <button
              type="button"
              className="btn btn-danger"
              style={{ marginRight: 'auto' }}
              disabled={busy}
              onClick={() => onDelete(editingShift.id)}
            >
              Elimina turno
            </button>
          ) : null}
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>
            Annulla
          </button>
          <button type="submit" form="shift-modal-form" className="btn btn-primary" disabled={busy}>
            {busy ? 'Salvataggio...' : editingShift ? 'Salva modifiche' : 'Assegna turno'}
          </button>
        </>
      }
    >
      <form id="shift-modal-form" className="form-stack" onSubmit={handleSubmit}>
        {localError ? <AlertBanner tone="danger" message={localError} /> : null}
        {errorMessage ? <AlertBanner tone="danger" message={errorMessage} /> : null}

        <div className="field">
          <label className="field-label" htmlFor="shift-employee">
            Dipendente
          </label>
          <select
            id="shift-employee"
            className="select"
            value={employeeId}
            onChange={(e) => setEmployeeId(e.target.value)}
            disabled={busy}
          >
            {activeEmployees.map((emp) => (
              <option key={emp.id} value={emp.id}>
                {emp.fullName} ({emp.jobRole})
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <span className="field-label">Fasce orarie rapide</span>
          <div className="preset-row">
            {SHIFT_PRESETS.map((preset) => {
              const active = startTime === preset.startTime && endTime === preset.endTime;
              return (
                <button
                  key={preset.id}
                  type="button"
                  className={`preset-chip ${active ? 'active' : ''}`}
                  onClick={() => {
                    setStartTime(preset.startTime);
                    setEndTime(preset.endTime);
                  }}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="form-grid-2">
          <div className="field">
            <label className="field-label" htmlFor="shift-date">
              Data turno
            </label>
            <input
              id="shift-date"
              type="date"
              className="input mono"
              value={dateIso}
              onChange={(e) => setDateIso(e.target.value)}
              disabled={busy}
              required
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="shift-role">
              Ruolo operativo (opzionale)
            </label>
            <select
              id="shift-role"
              className="select"
              value={roleLabel}
              onChange={(e) => setRoleLabel(e.target.value)}
              disabled={busy}
            >
              <option value="">Turno generico (nessun ruolo)</option>
              {roles.map((r) => (
                <option key={r.id} value={r.name}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="form-grid-2">
          <div className="field">
            <label className="field-label" htmlFor="shift-start">
              Ora inizio
            </label>
            <input
              id="shift-start"
              type="time"
              className="input mono"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              disabled={busy}
              required
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="shift-end">
              Ora fine
            </label>
            <input
              id="shift-end"
              type="time"
              className="input mono"
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
              disabled={busy}
              required
            />
          </div>
        </div>

        {crossesMidnight ? (
          <div className="field-hint">
            Orario notturno rilevato: il turno terminerà il giorno successivo e sarà conteggiato
            nella settimana della data di inizio.
          </div>
        ) : null}

        <div className="field">
          <label className="field-label" htmlFor="shift-notes">
            Note operative (opzionale)
          </label>
          <textarea
            id="shift-notes"
            className="textarea"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            disabled={busy}
            placeholder="Es. Apertura cassa, inventario settimanale..."
          />
        </div>
      </form>
    </Modal>
  );
}
