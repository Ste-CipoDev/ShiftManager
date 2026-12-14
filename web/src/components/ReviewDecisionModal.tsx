import { useEffect, useState, type FormEvent } from 'react';
import { AlertBanner, Modal } from './ui';

export function ReviewDecisionModal({
  isOpen,
  title,
  summary,
  decision,
  busy,
  errorMessage,
  onClose,
  onSubmit,
}: {
  isOpen: boolean;
  title: string;
  summary: string;
  decision: 'approved' | 'rejected';
  busy: boolean;
  errorMessage: string | null;
  onClose: () => void;
  onSubmit: (reviewNote: string | null) => void;
}) {
  const [note, setNote] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setNote('');
      setLocalError(null);
    }
  }, [isOpen, decision]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    const trimmed = note.trim();
    if (decision === 'rejected' && trimmed.length === 0) {
      setLocalError('La motivazione è obbligatoria per rifiutare la richiesta.');
      return;
    }
    onSubmit(trimmed.length > 0 ? trimmed : null);
  };

  return (
    <Modal
      isOpen={isOpen}
      title={title}
      closeDisabled={busy}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>
            Annulla
          </button>
          <button
            type="submit"
            form="review-decision-form"
            className={decision === 'rejected' ? 'btn btn-danger' : 'btn btn-primary'}
            disabled={busy}
          >
            {busy
              ? 'Elaborazione...'
              : decision === 'approved'
                ? 'Conferma approvazione'
                : 'Conferma rifiuto'}
          </button>
        </>
      }
    >
      <form id="review-decision-form" className="form-stack" onSubmit={handleSubmit}>
        <div
          style={{
            padding: 12,
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'var(--bg-elevated)',
            border: '1px solid var(--border-subtle)',
            fontSize: 13,
          }}
        >
          {summary}
        </div>

        {localError ? <AlertBanner tone="danger" message={localError} /> : null}
        {errorMessage ? <AlertBanner tone="danger" message={errorMessage} /> : null}

        <div className="field">
          <label className="field-label" htmlFor="review-note">
            {decision === 'rejected'
              ? 'Motivazione del rifiuto (obbligatoria)'
              : 'Nota per il dipendente (opzionale)'}
          </label>
          <textarea
            id="review-note"
            className="textarea"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            disabled={busy}
            required={decision === 'rejected'}
            placeholder={
              decision === 'rejected'
                ? 'Spiega chiaramente il motivo (es. scopertura turno o vincolo riposo 11h)...'
                : 'Eventuale nota operativa...'
            }
          />
        </div>
      </form>
    </Modal>
  );
}
