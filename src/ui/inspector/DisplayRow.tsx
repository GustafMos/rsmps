import { useEffect } from 'react';
import { canListScreens } from '../../io/displays';
import { isDesktop } from '../../io/desktop';
import { useApp } from '../store/context';
import { useSelector } from '../store/createStore';
import { getLive } from '../store/live';
import { useIsPhone } from '../viewer/toolDock';
import './display-row.css';

/** The plain state of a Display row's window: "Showing on display 2" / "Stopped" / "Off". */
export function displayStateText(open: boolean, rowOn: boolean, display: string, list: readonly { index: number }[]): string {
  if (!open) return rowOn ? 'Stopped' : 'Off';
  if (display === 'auto') {
    return list.length > 1 ? 'Showing on the other screen' : 'Showing';
  }
  return `Showing on display ${display}`;
}

/**
 * What a Display row shows under its switch: the display picker, Start / Stop, and what it is doing. A row is a plan: the window only
 * opens when the person presses Start (browsers need that click for a pop-up, and opening a project must never open a window).
 */
/**
 * The display picker: Auto / the real displays (with their names in the desktop app, or the browser's screens once allowed) / "Find my screens".
 * One component for the Outputs panel's Display rows and the wired screens of a Screen Wall; `value` is 'auto' or the display's number.
 */
export function DisplayPicker({ value, onChange, label, title }: { value: string; onChange: (display: string) => void; label: string; title?: string }) {
  const app = useApp();
  const out = getLive(app).output;
  const displays = useSelector(out.nodes, (s) => s.displays);
  const from = useSelector(out.nodes, (s) => s.displaysFrom);
  useEffect(() => {
    void out.loadDisplays(false);
  }, [out]);
  const canAsk = !isDesktop() && from !== 'browser' && canListScreens();
  const options = displays.length ? displays.map((d) => ({ value: String(d.index), label: `${d.index}: ${d.label}` })) : ['1', '2', '3'].map((n) => ({ value: n, label: `Display ${n}` }));
  return (
    <select
      className="rs-select rs-disp__pick"
      aria-label={label}
      title={title ?? 'Which screen this window opens on. Auto = the first screen that is not this one. Saved on this computer, not in the project.'}
      value={value}
      onChange={(e) => {
        if (e.target.value === '__screens') void out.loadDisplays(true);
        else onChange(e.target.value);
      }}
    >
      <option value="auto">Auto</option>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      {canAsk && <option value="__screens">Find my screens...</option>}
    </select>
  );
}


export function DisplayControls({ nodeId, rowOn, name }: { nodeId: string; rowOn: boolean; name: string }) {
  const app = useApp();
  const out = getLive(app).output;
  const phone = useIsPhone();
  const opts = useSelector(out.nodes, (s) => s.opts[nodeId]) ?? out.nodeOpts(nodeId);
  const open = useSelector(out.nodes, (s) => !!s.wins[nodeId]?.open);
  const displays = useSelector(out.nodes, (s) => s.displays);
  return (
    <div className="rs-disp" data-display-controls={nodeId}>
      {phone ? (
        <p className="rs-disp__hint">Connect a screen or cast this phone to use it.</p>
      ) : (
        <DisplayPicker value={opts.display} onChange={(d) => out.setNodeOpts(nodeId, { display: d })} label={`Display for ${name}`} title="Which screen this Output opens on. Auto = the first screen that is not this one. Saved on this computer, not in the project." />
      )}
      <button
        className={`rs-btn rs-disp__go${open ? '' : ' rs-btn--primary'}`}
        aria-label={`${open ? 'Stop' : 'Start'} display of ${name}`}
        disabled={!open && !rowOn}
        title={open ? 'Close this window.' : rowOn ? 'Open the window on the chosen display.' : 'Switch the Display row on first.'}
        onClick={() => (open ? out.closeFor(nodeId) : void out.openFor(nodeId))}
      >
        {open ? 'Stop' : 'Start'}
      </button>
      <span className="rs-disp__state" data-display-state>{displayStateText(open, rowOn, opts.display, displays)}</span>
    </div>
  );
}
