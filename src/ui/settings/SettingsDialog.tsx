import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../components/Icon';
import { useOverlay } from '../lib/overlay';
import { useViewportClass } from '../responsive/viewport';
import { useApp } from '../store/context';
import type { Editor } from '../store/editor';
import { createStore } from '../store/createStore';
import { visibleSections } from './sections';
import { SearchContext } from './sections/ui';

/** Which section the page should open on next, and which control to put the focus on (set by `openSettings`). */
const wanted = createStore<string | null>(null);
let wantedControl: string | null = null;

/** Open the Settings page, optionally on one section (by its id in sections.ts) and on one control of it (its element id). */
export function openSettings(ed: Pick<Editor, 'openDialog'>, section?: string, control?: string): void {
  wanted.set(section ?? null);
  wantedControl = control ?? null;
  ed.openDialog('settings');
}

/**
 * App-wide Settings (not the per-project "Project settings" of the inspector). Changes apply at once; there is no OK button.
 * Desktop and tablet: a list of sections on the left, the form on the right. Phone: a list first, then the form with a Back button.
 */
export function SettingsDialog() {
  const app = useApp();
  const { ed } = app;
  const phone = useViewportClass() === 'phone';
  const sections = useMemo(() => visibleSections(app), [app]);
  const first = wanted.get();
  const [current, setCurrent] = useState<string>(sections.find((s) => s.id === first)?.id ?? sections[0].id);
  // Phone: the list first, unless a section was asked for.
  const [showForm, setShowForm] = useState<boolean>(!!first);
  const [q, setQ] = useState('');
  useEffect(() => {
    const el = wantedControl ? document.getElementById(wantedControl) : null;
    wantedControl = null;
    el?.scrollIntoView({ block: 'center' });
    el?.focus();
  }, []);
  const close = () => {
    wanted.set(null);
    ed.openDialog(null);
  };
  const searching = q.trim().length > 0;
  useOverlay(() => (phone && showForm && !searching ? setShowForm(false) : close()), true);

  const active = sections.find((s) => s.id === current) ?? sections[0];
  const forms = searching ? sections : [active];
  const title = phone && showForm && !searching ? active.title : 'Settings';
  const none = searching && forms.length === 0;

  const searchBox = (
    <input className="rs-input rs-set__search" type="search" value={q} placeholder="Search settings" aria-label="Search settings" onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
  );
  const list = (
    <>
      {sections.map((s) => (
        <button
          key={s.id}
          type="button"
          className={`rs-set__navitem${!phone && !searching && s.id === active.id ? ' is-on' : ''}`}
          aria-current={!phone && !searching && s.id === active.id ? 'page' : undefined}
          onClick={() => {
            setCurrent(s.id);
            setQ('');
            setShowForm(true);
          }}
        >
          <Icon name={s.icon} size={phone ? 20 : 16} />
          <span className="rs-set__navtxt">{s.title}</span>
          {phone && <Icon name="chevronRight" size={14} />}
        </button>
      ))}
    </>
  );

  const form = (
    <div className="rs-set__body" data-pane-scroll>
      <SearchContext.Provider value={q}>
        {forms.map((s) => (
          <s.component key={s.id} />
        ))}
      </SearchContext.Provider>
      {none && <p className="rs-set__none">Nothing matches.</p>}
    </div>
  );

  return createPortal(
    <div className="rs-set__scrim" onPointerDown={(e) => !phone && e.target === e.currentTarget && close()}>
      <div className="rs-set" role="dialog" aria-modal="true" aria-label="Settings" data-search={searching ? '1' : '0'}>
        <header className="rs-set__head">
          {phone && showForm && !searching && (
            <button type="button" className="rs-btn rs-btn--ghost" onClick={() => setShowForm(false)} aria-label="Back to the list of settings">
              <Icon name="chevronLeft" /> Back
            </button>
          )}
          <span className="rs-set__title">{title}</span>
          <button type="button" className="rs-btn rs-btn--icon rs-btn--ghost" onClick={close} title="Close (Esc)" aria-label="Close settings">
            <Icon name="close" />
          </button>
        </header>
        {phone ? (
          <div className="rs-set__main">
            {(!showForm || searching) && <div className="rs-set__nav">{searchBox}{!searching && list}</div>}
            {(showForm || searching) && form}
          </div>
        ) : (
          <div className="rs-set__main">
            <nav className="rs-set__nav" aria-label="Settings sections">
              {searchBox}
              {list}
            </nav>
            {form}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
