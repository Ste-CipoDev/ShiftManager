import { useState, type FormEvent } from 'react';
import { CalendarClock, Eye, EyeOff } from 'lucide-react';
import {
  sendPasswordReset,
  signInWithPassword,
  signUpWithPassword,
  updatePassword,
} from '../services/auth';
import { AlertBanner } from '../components/ui';

type AuthMode = 'login' | 'signup' | 'reset';

export function AuthView({
  recoveryMode = false,
  onSuccess,
}: {
  recoveryMode?: boolean;
  onSuccess: () => void;
}) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const switchMode = (next: AuthMode, clearInfo = false) => {
    setMode(next);
    setConfirmPassword('');
    setShowPassword(false);
    setShowConfirmPassword(false);
    setErrorMsg(null);
    if (clearInfo) {
      setInfoMsg(null);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    setBusy(true);

    try {
      if (recoveryMode) {
        if (password.length < 8) {
          setErrorMsg('La nuova password deve avere almeno 8 caratteri.');
          return;
        }
        if (password !== confirmPassword) {
          setErrorMsg('Le due password non coincidono.');
          return;
        }
        const res = await updatePassword(password);
        if (!res.ok) {
          setErrorMsg(res.error.message);
          return;
        }
        setInfoMsg('Password aggiornata. Accesso in corso...');
        onSuccess();
        return;
      }

      if (mode === 'login') {
        const res = await signInWithPassword(email, password);
        if (!res.ok) {
          setErrorMsg(res.error.message);
          return;
        }
        onSuccess();
        return;
      }

      if (mode === 'signup') {
        if (fullName.trim().length < 2) {
          setErrorMsg('Inserisci nome e cognome (almeno 2 caratteri).');
          return;
        }
        if (password.length < 8) {
          setErrorMsg('La password deve avere almeno 8 caratteri.');
          return;
        }
        if (password !== confirmPassword) {
          setErrorMsg('Le due password non coincidono.');
          return;
        }
        const res = await signUpWithPassword(fullName, email, password);
        if (!res.ok) {
          setErrorMsg(res.error.message);
          return;
        }
        if (res.value.needsEmailConfirmation) {
          setInfoMsg(
            "Registrazione completata. Conferma l'email ricevuta; l'account resterà in attesa di attivazione da parte di un Manager.",
          );
          switchMode('login');
        } else {
          onSuccess();
        }
        return;
      }

      const resetRes = await sendPasswordReset(email);
      if (!resetRes.ok) {
        setErrorMsg(resetRes.error.message);
        return;
      }
      setInfoMsg("Email di recupero inviata. Controlla la tua casella di posta.");
      switchMode('login');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div className="brand-mark" aria-hidden="true">
            <CalendarClock size={18} />
          </div>
          <div>
            <h1 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>ShiftManager</h1>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              {recoveryMode
                ? 'Imposta una nuova password'
                : mode === 'login'
                  ? 'Accesso pianificazione turni'
                  : mode === 'signup'
                    ? 'Registrazione nuovo collaboratore'
                    : 'Recupero password'}
            </div>
          </div>
        </div>

        {!recoveryMode ? (
          <div className="segmented" style={{ width: '100%' }}>
            <button
              type="button"
              className={`segmented-btn ${mode === 'login' ? 'active' : ''}`}
              style={{ flex: 1, justifyContent: 'center' }}
              onClick={() => switchMode('login')}
            >
              Accedi
            </button>
            <button
              type="button"
              className={`segmented-btn ${mode === 'signup' ? 'active' : ''}`}
              style={{ flex: 1, justifyContent: 'center' }}
              onClick={() => switchMode('signup')}
            >
              Registrati
            </button>
          </div>
        ) : null}

        {errorMsg ? <AlertBanner tone="danger" message={errorMsg} /> : null}
        {infoMsg ? <AlertBanner tone="ok" message={infoMsg} /> : null}

        <form className="form-stack" onSubmit={handleSubmit}>
          {!recoveryMode && mode === 'signup' ? (
            <div className="field">
              <label className="field-label" htmlFor="auth-fullname">
                Nome e cognome
              </label>
              <input
                id="auth-fullname"
                type="text"
                className="input"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                disabled={busy}
                required
                placeholder="Es. Mario Rossi"
                autoComplete="name"
              />
            </div>
          ) : null}

          {!recoveryMode ? (
            <div className="field">
              <label className="field-label" htmlFor="auth-email">
                Email aziendale
              </label>
              <input
                id="auth-email"
                type="email"
                className="input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={busy}
                required
                placeholder="nome@azienda.it"
                autoComplete="email"
              />
            </div>
          ) : null}

          {recoveryMode || mode !== 'reset' ? (
            <div className="field">
              <label className="field-label" htmlFor="auth-password">
                {recoveryMode ? 'Nuova password' : 'Password'}
              </label>
              <div className="password-field">
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  className="input"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={busy}
                  required
                  minLength={mode === 'login' && !recoveryMode ? 1 : 8}
                  autoComplete={mode === 'login' && !recoveryMode ? 'current-password' : 'new-password'}
                />
                <button
                  type="button"
                  className="password-toggle"
                  onClick={() => setShowPassword((prev) => !prev)}
                  disabled={busy}
                  aria-label={showPassword ? 'Nascondi password' : 'Mostra password'}
                  aria-pressed={showPassword}
                >
                  {showPassword ? (
                    <EyeOff size={16} aria-hidden="true" />
                  ) : (
                    <Eye size={16} aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
          ) : null}

          {recoveryMode || mode === 'signup' ? (
            <div className="field">
              <label className="field-label" htmlFor="auth-confirm-password">
                {recoveryMode ? 'Conferma nuova password' : 'Conferma password'}
              </label>
              <div className="password-field">
                <input
                  id="auth-confirm-password"
                  type={showConfirmPassword ? 'text' : 'password'}
                  className="input"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  disabled={busy}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  placeholder="Ripeti la password"
                />
                <button
                  type="button"
                  className="password-toggle"
                  onClick={() => setShowConfirmPassword((prev) => !prev)}
                  disabled={busy}
                  aria-label={
                    showConfirmPassword ? 'Nascondi conferma password' : 'Mostra conferma password'
                  }
                  aria-pressed={showConfirmPassword}
                >
                  {showConfirmPassword ? (
                    <EyeOff size={16} aria-hidden="true" />
                  ) : (
                    <Eye size={16} aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
          ) : null}

          {mode === 'signup' && !recoveryMode ? (
            <div className="field-hint">
              I nuovi account restano in attesa finché un Manager non assegna reparto e ruolo.
            </div>
          ) : null}

          <button type="submit" className="btn btn-primary btn-touch" disabled={busy}>
            {busy
              ? 'Attendere...'
              : recoveryMode
                ? 'Aggiorna password'
                : mode === 'login'
                  ? 'Entra in ShiftManager'
                  : mode === 'signup'
                    ? 'Crea account'
                    : 'Invia link di recupero'}
          </button>
        </form>

        {!recoveryMode ? (
          <div style={{ textAlign: 'center' }}>
            {mode === 'reset' ? (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => switchMode('login')}
              >
                Torna al login
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => switchMode('reset', true)}
              >
                Password dimenticata?
              </button>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
