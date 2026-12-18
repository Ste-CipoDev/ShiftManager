import type { ReactNode } from 'react';
import { CalendarClock, LogOut, RefreshCw, UserCog } from 'lucide-react';
import type { Profile } from '../types/domain';
import { Badge } from './ui';

export interface NavItem {
  readonly id: string;
  readonly label: string;
  readonly icon: ReactNode;
  readonly badgeCount?: number;
}

export function AppShell({
  profile,
  navItems,
  activeNavId,
  onSelectNav,
  onRefresh,
  isRefreshing,
  onOpenAccount,
  onSignOut,
  children,
}: {
  profile: Profile;
  navItems: readonly NavItem[];
  activeNavId: string;
  onSelectNav: (id: string) => void;
  onRefresh: () => void;
  isRefreshing: boolean;
  onOpenAccount?: () => void;
  onSignOut: () => void;
  children: ReactNode;
}) {
  const roleLabel = profile.appRole === 'manager' ? 'Manager' : 'Dipendente';

  return (
    <div className="app-shell">
      <a href="#main-content" className="skip-link">
        Vai al contenuto principale
      </a>
      <aside className="sidebar" aria-label="Navigazione principale">
        <div className="sidebar-header">
          <div className="brand-mark" aria-hidden="true">
            <CalendarClock size={16} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 600, fontSize: 15, letterSpacing: '-0.01em' }}>
              ShiftManager
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Gestione Turni</div>
          </div>
        </div>

        <nav className="sidebar-nav">
          {navItems.map((item) => {
            const active = item.id === activeNavId;
            return (
              <button
                key={item.id}
                type="button"
                className={`sidebar-link ${active ? 'active' : ''}`}
                onClick={() => onSelectNav(item.id)}
                aria-current={active ? 'page' : undefined}
              >
                <span className="sidebar-link-main">
                  {item.icon}
                  <span>{item.label}</span>
                </span>
                {item.badgeCount !== undefined && item.badgeCount > 0 ? (
                  <span className="nav-badge">
                    <span aria-hidden="true">{item.badgeCount}</span>
                    <span className="sr-only">
                      {item.badgeCount === 1
                        ? ' (1 in sospeso)'
                        : ` (${item.badgeCount} in sospeso)`}
                    </span>
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <div style={{ padding: '4px 6px' }}>
            <div style={{ fontWeight: 600, fontSize: 13 }}>{profile.fullName}</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
              <Badge tone={profile.appRole === 'manager' ? 'accent' : 'neutral'}>
                {roleLabel}
              </Badge>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{profile.jobRole}</span>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            {onOpenAccount ? (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ flex: 1 }}
                onClick={onOpenAccount}
              >
                <UserCog size={14} aria-hidden="true" />
                <span>Account</span>
              </button>
            ) : null}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={onOpenAccount ? { flex: 1 } : undefined}
              onClick={onSignOut}
            >
              <LogOut size={14} aria-hidden="true" />
              <span>Esci</span>
            </button>
          </div>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div className="topbar-brand topbar-brand-mobile">
            <div className="brand-mark" aria-hidden="true">
              <CalendarClock size={15} />
            </div>
            <span className="topbar-title">ShiftManager</span>
          </div>

          <div className="topbar-brand" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
              {navItems.find((n) => n.id === activeNavId)?.label ?? ''}
            </span>
          </div>

          <div className="topbar-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={onRefresh}
              disabled={isRefreshing}
              aria-label="Aggiorna dati"
            >
              <RefreshCw
                size={14}
                aria-hidden="true"
                style={isRefreshing ? { animation: 'spin 1s linear infinite' } : undefined}
              />
              <span>{isRefreshing ? 'Aggiorno...' : 'Aggiorna'}</span>
            </button>
            {onOpenAccount ? (
              <button
                type="button"
                className="btn btn-ghost btn-sm topbar-brand-mobile"
                onClick={onOpenAccount}
                aria-label="Il mio account"
              >
                <UserCog size={15} aria-hidden="true" />
              </button>
            ) : null}
            <button
              type="button"
              className="btn btn-ghost btn-sm topbar-brand-mobile"
              onClick={onSignOut}
              aria-label="Esci"
            >
              <LogOut size={15} aria-hidden="true" />
            </button>
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="page-content">
          {children}
        </main>
      </div>

      <nav className="bottom-nav" aria-label="Navigazione mobile">
        {navItems.map((item) => {
          const active = item.id === activeNavId;
          return (
            <button
              key={item.id}
              type="button"
              className={`bottom-nav-item ${active ? 'active' : ''}`}
              onClick={() => onSelectNav(item.id)}
              aria-current={active ? 'page' : undefined}
            >
              {item.icon}
              <span>{item.label}</span>
              {item.badgeCount !== undefined && item.badgeCount > 0 ? (
                <span className="nav-badge">
                  <span aria-hidden="true">{item.badgeCount}</span>
                  <span className="sr-only">
                    {item.badgeCount === 1
                      ? ' (1 in sospeso)'
                      : ` (${item.badgeCount} in sospeso)`}
                  </span>
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
