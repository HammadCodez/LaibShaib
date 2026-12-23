import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

/**
 * Accessible modal built on the native <dialog> element: focus is trapped by the browser,
 * Escape closes it, and focus returns to the opener when it closes.
 */
export function Modal({ open, onClose, title, subtitle, size = 'md', children, footer, busy = false }) {
  const ref = useRef(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      document.body.classList.add('modal-open');
    }
    if (!open && dialog.open) dialog.close();
    return () => document.body.classList.remove('modal-open');
  }, [open]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return undefined;
    const onCancel = (e) => { e.preventDefault(); if (!busy) onClose(); };
    dialog.addEventListener('cancel', onCancel);
    return () => dialog.removeEventListener('cancel', onCancel);
  }, [onClose, busy]);

  return (
    <dialog
      ref={ref}
      className={`modal modal--${size}`}
      aria-labelledby="modal-title"
      onClick={(e) => { if (e.target === ref.current && !busy) onClose(); }}
    >
      {open && (
        <div className="modal__panel">
          <header className="modal__header">
            <div>
              <h2 id="modal-title">{title}</h2>
              {subtitle && <p className="modal__subtitle">{subtitle}</p>}
            </div>
            <button type="button" className="icon-btn" onClick={onClose} disabled={busy} aria-label="Close dialog">
              <X size={20} />
            </button>
          </header>
          <div className="modal__body">{children}</div>
          {footer && <footer className="modal__footer">{footer}</footer>}
        </div>
      )}
    </dialog>
  );
}

/** Yes/no confirmation built on Modal. */
export function ConfirmDialog({ open, title, children, confirmLabel = 'Confirm', tone = 'danger', busy, onConfirm, onClose }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      busy={busy}
      footer={(
        <>
          <button type="button" className="btn btn--ghost" onClick={onClose} disabled={busy}>Keep it</button>
          <button type="button" className={`btn btn--${tone}`} onClick={onConfirm} disabled={busy} aria-busy={busy || undefined}>{busy ? 'Working…' : confirmLabel}</button>
        </>
      )}
    >
      {children}
    </Modal>
  );
}
