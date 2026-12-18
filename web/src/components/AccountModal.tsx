import { useEffect, useState, type FormEvent } from 'react';
import { formatHours } from '../lib/dates';
import type { Result } from '../lib/result';
import type { AppError, Profile } from '../types/domain';
import { AlertBanner, Badge, Modal } from './ui';

export function AccountModal({
  isOpen,
  profile,
  onClose,
  onUpdateFullName,
  onUpdatePassword,
}: {
  isOpen: boolean;
  profile: Profile;
  onClose: () => void;
  onUpdateFullName: (fullName: string) => Promise<Result<Profile, AppError>>;
  onUpdatePassword: (newPassword: string) => Promise<Result<void, AppError>>;
}) {
  const [fullName, setFullName] = useState(profile.fullName);
  const [nameBusy, setNameBusy] = useState(false);
  const [nameFeedback, setNameFeedback] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(
    null,
  );

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwdBusy, setPwdBusy] = useState(false);
  const [pwdFeedback, setPwdFeedback] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(
    null,
  );

  useEffect(() => {
    if (isOpen) {
      setFullName(profile.fullName);
      setNameFeedback(null);
      setNewPassword('');
      setConfirmPassword('');
      setPwdFeedback(null);
    }
  }, [isOpen, profile.fullName]);

  const busy = nameBusy || pwdBusy;
  const trimmedName = fullName.trim();
  const isNameChanged = trimmedName !== profile.fullName.trim();
  const roleLabel = profile.appRole === 'manager' ? 'Manager' : 'Dipendente';

  const handleSaveName = async (e: FormEvent) => {
    e.preventDefault();
    setNameFeedback(null);

    if (trimmedName.length < 2) {
      setNameFeedback({
        tone: 'danger',
        text: 'Inserisci nome e cognome (almeno 2 caratteri).',
      });
      return;
    }

    setNameBusy(true);
    try {
      const res = await onUpdateFullName(trimmedName);
      if (!res.ok) {
        setNameFeedback({ tone: 'danger', text: res.error.message });
        return;
      }
      setFullName(res.value.fullName);
      setNameFeedback({ tone: 'ok', text: 'Nome aggiornato correttamente.' });
    } finally {
      setNameBusy(false);
    }
  };

  const handleSavePassword = async (e: FormEvent) => {
    e.preventDefault();
    setPwdFeedback(null);

    if (newPassword.length < 8) {
      setPwdFeedback({
        tone: 'danger',
        text: 'La nuova password deve avere almeno 8 caratteri.',
      });
      return;
    }

    if (newPassword !== confirmPassword) {
      setPwdFeedback({
        tone: 'danger',
        text: 'Le due password non coincidono.',
      });
      return;
    }

    setPwdBusy(true);
    try {
      const res = await onUpdatePassword(newPassword);
      if (!res.ok) {
        setPwdFeedback({ tone: 'danger', text: res.error.message });
        return;
      }
      setNewPassword('');
      setConfirmPassword('');
      setPwdFeedback({ tone: 'ok', text: 'Password aggiornata correttamente.' });
    } finally {
      setPwdBusy(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      title="Il mio account"
      closeDisabled={busy}
      onClose={() => {
        if (!busy) onClose();
      }}
      footer={
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>
          Chiudi
        </button>
      }
    >
      <div className="form-stack">
        <div className="item-card" style={{ gap: 6 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span style={{ fontSize: 13, fontWeight: 600 }}>{profile.email}</span>
            <Badge tone={profile.appRole === 'manager' ? 'accent' : 'neutral'}>{roleLabel}</Badge>
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
            Mansione: <strong style={{ color: 'var(--text-primary)' }}>{profile.jobRole}</strong>
          </div>
          <div className="mono tabular" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            Contratto {formatHours(profile.contractWeeklyHours)} · Max{' '}
            {formatHours(profile.maxWeeklyHours)} · Riposo min {formatHours(profile.minRestHours)}
          </div>
        </div>

        <form className="form-stack" onSubmit={(e) => void handleSaveName(e)}>
          <h3 className="section-title" style={{ margin: 0 }}>
            Dati profilo
          </h3>
          {nameFeedback ? <AlertBanner tone={nameFeedback.tone} message={nameFeedback.text} /> : null}
          <div className="field">
            <label className="field-label" htmlFor="account-fullname">
              Nome e cognome
            </label>
            <input
              id="account-fullname"
              type="text"
              className="input"
              value={fullName}
              onChange={(e) => {
                setFullName(e.target.value);
                if (nameFeedback) setNameFeedback(null);
              }}
              disabled={busy}
              required
              autoComplete="name"
            />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button
              type="submit"
              className="btn btn-primary btn-sm"
              disabled={busy || !isNameChanged || trimmedName.length < 2}
            >
              {nameBusy ? 'Salvataggio...' : 'Salva nome'}
            </button>
          </div>
        </form>

        <hr style={{ border: 0, borderTop: '1px solid var(--border-subtle)', margin: '2px 0' }} />

        <form className="form-stack" onSubmit={(e) => void handleSavePassword(e)}>
          <h3 className="section-title" style={{ margin: 0 }}>
            Cambio password
          </h3>
          {pwdFeedback ? <AlertBanner tone={pwdFeedback.tone} message={pwdFeedback.text} /> : null}
          <div className="field">
            <label className="field-label" htmlFor="account-new-password">
              Nuova password
            </label>
            <input
              id="account-new-password"
              type="password"
              className="input"
              value={newPassword}
              onChange={(e) => {
                setNewPassword(e.target.value);
                if (pwdFeedback) setPwdFeedback(null);
              }}
              disabled={busy}
              required
              minLength={8}
              autoComplete="new-password"
              placeholder="Almeno 8 caratteri"
            />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="account-confirm-password">
              Conferma nuova password
            </label>
            <input
              id="account-confirm-password"
              type="password"
              className="input"
              value={confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.target.value);
                if (pwdFeedback) setPwdFeedback(null);
              }}
              disabled={busy}
              required
              minLength={8}
              autoComplete="new-password"
              placeholder="Ripeti la nuova password"
            />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button
              type="submit"
              className="btn btn-primary btn-sm"
              disabled={busy || newPassword.length === 0 || confirmPassword.length === 0}
            >
              {pwdBusy ? 'Aggiornamento...' : 'Aggiorna password'}
            </button>
          </div>
        </form>
      </div>
    </Modal>
  );
}
