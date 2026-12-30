// A chip that opens a small dialog under itself. One is open at a time per group; the owner keeps
// the open id, and a click outside or Escape (useMenuClose) closes it.
import { useEffect } from 'react';

export function Chip({ label, active, open, onToggle, children, className = '', title }) {
  return (
    <span className={`chip-wrap ${className}`}>
      <button type="button" className={`chip ${active ? 'on' : ''}`} aria-expanded={open} aria-haspopup="dialog" onClick={onToggle} title={title}>
        {label}<span className="caret" aria-hidden="true">▾</span>
      </button>
      {open && <div className="pop" role="dialog" aria-label={typeof label === 'string' ? label : title}>{children}</div>}
    </span>
  );
}

/** Closes the open menu on a click outside any chip or on Escape. */
export function useMenuClose(open, close) {
  useEffect(() => {
    if (!open) return;
    const down = (e) => { if (!e.target.closest('.chip-wrap')) close(); };
    const key = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key); };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
}
