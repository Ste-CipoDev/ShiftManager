import { useEffect, useId, useRef, type ReactNode } from 'react';
import { AlertCircle, CheckCircle2, Info, RefreshCw, X } from 'lucide-react';
import { getFocusableElements, resolveFocusTrapAction, restoreFocusSafely } from '../lib/a11y';

export type BadgeTone = 'neutral' | 'accent' | 'ok' | 'warn' | 'danger';

export function Badge({ tone = 'neutral', children }: { tone?: BadgeTone; children: ReactNode }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

export function AlertBanner({
  tone = 'info',
  message,
  onDismiss,
}: {
  tone?: 'danger' | 'warn' | 'ok' | 'info';
  message: string;
  onDismiss?: () => void;
}) {
  const Icon = tone === 'ok' ? CheckCircle2 : tone === 'info' ? Info : AlertCircle;
  const role = tone === 'danger' || tone === 'warn' ? 'alert' : 'status';

  return (
    <div className={`alert alert-${tone}`} role={role}>
      <div className="alert-content">
        <Icon size={16} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
        <span>{message}</span>
      </div>
      {onDismiss ? (
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={onDismiss}
          aria-label="Chiudi avviso"
        >
          <X size={14} />
        </button>
      ) : null}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state" role="status">
      <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{title}</div>
      <div style={{ maxWidth: 420, fontSize: 13 }}>{description}</div>
      {action ? <div style={{ marginTop: 8 }}>{action}</div> : null}
    </div>
  );
}

export function LoadingSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="list-stack" aria-busy="true" aria-label="Caricamento in corso">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="skeleton-box" />
      ))}
    </div>
  );
}

export function Modal({
  isOpen,
  title,
  closeDisabled = false,
  onClose,
  footer,
  children,
}: {
  isOpen: boolean;
  title: string;
  closeDisabled?: boolean;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  const closeDisabledRef = useRef(closeDisabled);
  onCloseRef.current = onClose;
  closeDisabledRef.current = closeDisabled;

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const panel = panelRef.current;
    const previousFocus =
      document.activeElement instanceof HTMLElement &&
      !(panel?.contains(document.activeElement) ?? false)
        ? document.activeElement
        : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    if (closeBtnRef.current && !closeDisabledRef.current) {
      closeBtnRef.current.focus();
    } else if (panel) {
      const firstFocusable = getFocusableElements(panel)[0];
      if (firstFocusable) {
        firstFocusable.focus();
      } else {
        panel.focus();
      }
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (!closeDisabledRef.current) {
          e.preventDefault();
          onCloseRef.current();
        }
        return;
      }

      if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey && panelRef.current) {
        const focusables = getFocusableElements(panelRef.current);
        const activeEl =
          document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const action = resolveFocusTrapAction(focusables, activeEl, e.shiftKey);
        if (action.type === 'focus') {
          e.preventDefault();
          action.target.focus();
        } else if (action.type === 'focus_container') {
          e.preventDefault();
          panelRef.current.focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      restoreFocusSafely(previousFocus);
    };
  }, [isOpen]);

  if (!isOpen) {
    return null;
  }

  return (
    <div
      className="modal-backdrop"
      onClick={(e) => {
        if (!closeDisabled && e.target === e.currentTarget) {
          onCloseRef.current();
        }
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className="modal-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="modal-header">
          <h2 id={titleId} className="modal-title">
            {title}
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onClose}
            disabled={closeDisabled}
            aria-label="Chiudi finestra"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer ? <div className="modal-footer">{footer}</div> : null}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  isOpen,
  title,
  message,
  confirmLabel,
  danger = false,
  busy = false,
  onCancel,
  onConfirm,
}: {
  isOpen: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal
      isOpen={isOpen}
      title={title}
      closeDisabled={busy}
      onClose={onCancel}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={busy}>
            Annulla
          </button>
          <button
            type="button"
            className={danger ? 'btn btn-danger' : 'btn btn-primary'}
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? 'Operazione...' : confirmLabel}
          </button>
        </>
      }
    >
      <p style={{ margin: 0, color: 'var(--text-secondary)' }}>{message}</p>
    </Modal>
  );
}

export function PullToRefreshIndicator({
  pullDistance,
  pullReady,
}: {
  pullDistance: number;
  pullReady: boolean;
}) {
  if (pullDistance <= 4) {
    return null;
  }
  return (
    <div className="pull-indicator" style={{ height: Math.min(44, pullDistance) }}>
      <RefreshCw size={14} aria-hidden="true" />
      <span>{pullReady ? 'Rilascia per aggiornare' : 'Trascina per aggiornare'}</span>
    </div>
  );
}
