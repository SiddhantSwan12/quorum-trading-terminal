// Every selection on the terminal is the same mark: a 1px accent line as wide as the label.
export default function Tabs({ items, value, onChange, className = '', label }) {
  return (
    <div className={`tabs ${className}`} role="tablist" aria-label={label}>
      {items.map((it) => {
        const id = typeof it === 'string' ? it : it.id;
        const text = typeof it === 'string' ? it : it.label;
        return (
          <button key={id} type="button" role="tab" className="tab" aria-selected={value === id} onClick={() => onChange(id)} onKeyDown={(event) => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            const tabs = [...event.currentTarget.parentElement.querySelectorAll('[role="tab"]')];
            const index = tabs.indexOf(event.currentTarget);
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
            tabs[next].focus();
            tabs[next].click();
          }}>
            {text}
            {it.count != null && <span className="count">{it.count}</span>}
          </button>
        );
      })}
    </div>
  );
}
