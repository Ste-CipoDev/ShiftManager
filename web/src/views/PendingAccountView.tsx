import { Clock, LogOut, RefreshCw } from 'lucide-react';
import type { Profile } from '../types/domain';

export function PendingAccountView({
  profile,
  busy,
  onCheckAgain,
  onSignOut,
}: {
  profile: Profile;
  busy: boolean;
  onCheckAgain: () => void;
  onSignOut: () => void;
}) {
  return (
    <div className="auth-page">
      <div className="auth-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div className="brand-mark" aria-hidden="true" style={{ color: 'var(--status-warn)' }}>
            <Clock size={18} />
          </div>
          <div>
            <h1 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>Account in attesa</h1>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{profile.email}</div>
          </div>
        </div>

        <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: 13 }}>
          Ciao <strong>{profile.fullName}</strong>, il tuo profilo non è ancora attivo o è stato
          disattivato. Chiedi a un Manager di abilitare il tuo account e assegnarti reparto e soglie
          orarie.
        </p>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button
            type="button"
            className="btn btn-primary"
            style={{ flex: 1 }}
            onClick={onCheckAgain}
            disabled={busy}
          >
            <RefreshCw size={14} aria-hidden="true" />
            <span>{busy ? 'Verifica...' : 'Verifica stato'}</span>
          </button>
          <button type="button" className="btn btn-secondary" onClick={onSignOut}>
            <LogOut size={14} aria-hidden="true" />
            <span>Esci</span>
          </button>
        </div>
      </div>
    </div>
  );
}
