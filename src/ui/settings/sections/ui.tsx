import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

/** The text typed in the search box of the Settings page: rows whose label and hint do not contain it are hidden. */
export const SearchContext = createContext('');

/** One setting: a label, the control, and a one-line plain hint. */
export function Row({ label, hint, children, id }: { label: string; hint?: string; children: ReactNode; id?: string }) {
  const q = useContext(SearchContext).trim().toLowerCase();
  if (q && !`${label} ${hint ?? ''}`.toLowerCase().includes(q)) return null;
  return (
    <div className="rs-set__row">
      <div className="rs-set__text">
        <label className="rs-set__label" htmlFor={id}>{label}</label>
        {hint && <p className="rs-set__hint">{hint}</p>}
      </div>
      <div className="rs-set__ctl">{children}</div>
    </div>
  );
}

/** A section of the page: its title, an optional intro, the rows, and "Reset this section". */
export function Section({ title, intro, onReset, children }: { title: string; intro?: string; onReset?: () => void; children: ReactNode }) {
  const q = useContext(SearchContext).trim();
  return (
    <section className="rs-set__sec" aria-label={title}>
      <header className="rs-set__sechead">
        <h2 className="rs-set__h">{title}</h2>
        {onReset && !q && <button type="button" className="rs-set__reset" onClick={onReset}>Reset this section</button>}
      </header>
      {intro && !q && <p className="rs-set__intro">{intro}</p>}
      <div className="rs-set__rows">{children}</div>
    </section>
  );
}

/** A plain note under or between rows. */
export function Note({ children, tone }: { children: ReactNode; tone?: 'warn' }) {
  const q = useContext(SearchContext).trim();
  if (q) return null;
  return <p className={`rs-set__note${tone ? ` rs-set__note--${tone}` : ''}`}>{children}</p>;
}

/** On / off. */
export function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} className={`rs-set__switch${on ? ' is-on' : ''}`} onClick={() => onChange(!on)}>
      <span className="rs-set__knob" />
      <span className="rs-set__switchtxt">{on ? 'On' : 'Off'}</span>
    </button>
  );
}

/** A few choices side by side; the chosen one is lit. */
export function Choice<T extends string | number>({ value, options, onChange, label }: { value: T; options: readonly { id: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="rs-set__choice" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={String(o.id)} type="button" role="radio" aria-checked={o.id === value} className={`rs-btn${o.id === value ? ' is-on' : ''}`} onClick={() => onChange(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A number box that applies when you leave it or press Enter, so typing "1080" does not apply "1" on the way. */
export function NumBox({ value, min, max, onCommit, label, step = 1 }: { value: number; min: number; max: number; onCommit: (n: number) => void; label: string; step?: number }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    const n = Number(text);
    if (text.trim() === '' || !Number.isFinite(n)) return setText(String(value));
    const c = Math.max(min, Math.min(max, n));
    setText(String(c));
    onCommit(c);
  };
  return (
    <input
      className="rs-input"
      type="number"
      inputMode="decimal"
      min={min}
      max={max}
      step={step}
      value={text}
      aria-label={label}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') e.currentTarget.blur();
      }}
    />
  );
}
