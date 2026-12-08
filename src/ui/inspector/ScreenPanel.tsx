import { useEffect, useState, useSyncExternalStore } from 'react';
import type { NodeInstance } from '../../engine/types';
import { screenFrameRate } from '../../engine/lib/live-source';
import { DESKTOP_SOUND_NOTE, MIRRORS_NOTE, NEEDS_COMPUTER_MESSAGE, NO_BROWSER_SOUND_NOTE, RESTART_NOTE, SOUND_CHOOSE_NOTE, STOPPED_MESSAGE, screenSoundWarning, fetchDesktopSources, type DesktopSource } from '../../io/screen-capture';
import { Sheet } from '../responsive/Sheet';
import { useApp } from '../store/context';

const newId = () => `cap-${(globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)).replace(/-/g, '').slice(0, 12)}`;

/** The picker of the desktop app: this RSMPS window first, then screens, then windows, each with a small picture. */
export function ScreenPicker({ sources, error, onPick, onClose }: { sources: DesktopSource[] | null; error: string; onPick: (s: DesktopSource) => void; onClose: () => void }) {
  const group = (title: string, list: DesktopSource[]) =>
    list.length > 0 && (
      <section className="rs-screenpick__group" key={title}>
        <div className="rs-caps">{title}</div>
        <div className="rs-screenpick__grid">
          {list.map((s) => (
            <button key={s.id} className="rs-screenpick__item" data-source={s.id} onClick={() => onPick(s)} title={s.name}>
              <span className="rs-screenpick__pic">{s.thumbnail ? <img src={s.thumbnail} alt="" /> : <span className="rs-screenpick__none">No preview</span>}</span>
              <span className="rs-screenpick__name">{s.name}</span>
            </button>
          ))}
        </div>
      </section>
    );
  return (
    <Sheet title="Choose what to capture" onClose={onClose} tall className="rs-sheet--pick">
      <div className="rs-screenpick" data-screen-picker>
        {error && <p className="rs-insp__err" role="alert">{error}</p>}
        {!error && !sources && <p className="rs-insp__hint">Looking for screens and windows…</p>}
        {sources && sources.length === 0 && !error && <p className="rs-insp__hint">Nothing to capture was found.</p>}
        {sources && (
          <>
            {group('This app', sources.filter((s) => s.self))}
            {group('Screens', sources.filter((s) => !s.self && s.kind === 'screen'))}
            {group('Windows', sources.filter((s) => !s.self && s.kind === 'window'))}
          </>
        )}
      </div>
    </Sheet>
  );
}

/** Inspector section of Screen Capture: the one button that starts it, and what is being captured. */
export function ScreenPanel({ node }: { node: NodeInstance }) {
  const { io, ed } = useApp();
  const screen = io.screen;
  useSyncExternalStore(
    (fn) => (screen ? screen.subscribe(fn) : () => undefined),
    () => screen?.version ?? 0,
  );
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [picker, setPicker] = useState<{ sources: DesktopSource[] | null; error: string } | null>(null);
  useEffect(() => setNote(''), [node.id]);
  if (!screen) return null;
  const sup = screen.support();
  const captureId = String(node.params.captureId ?? '');
  const sound = node.params.sound === true;
  const have = captureId ? screen.source(captureId) : null;
  const name = String(node.params.sourceName ?? '');

  const start = async (how: { currentTab?: boolean; desktop?: DesktopSource }) => {
    setBusy(true);
    setNote('');
    const params = { ...node.params };
    const fps = ed.state.graph.project.fps;
    const id = captureId || newId();
    const r = await screen.choose(id, { sound, cursor: params.cursor === 'never' ? 'never' : 'always', frameRate: screenFrameRate(params, fps), ...how });
    setBusy(false);
    if (!r.ok) return setNote(r.message);
    ed.setParams(node.id, { captureId: id, sourceName: r.info.name, soundShared: r.info.hasSound });
  };
  const press = async () => {
    if (!sup.desktop) return void start({});
    setPicker({ sources: null, error: '' });
    try {
      setPicker({ sources: await fetchDesktopSources(), error: '' });
    } catch (err) {
      setPicker({ sources: null, error: err instanceof Error ? err.message : String(err) });
    }
  };

  let status: string;
  if (have?.state === 'live') status = `Showing: ${have.info.name}`;
  else if (have?.state === 'stopped') status = STOPPED_MESSAGE;
  else if (captureId) status = `Last time: ${name || 'a screen'}. ${RESTART_NOTE}`;
  else status = 'Nothing chosen yet. Press the button, then pick a screen, a window or a tab.';

  return (
    <div className="rs-insp__sec" data-screen-panel>
      <div className="rs-caps">Capture</div>
      {!sup.supported ? (
        <p className="rs-insp__err" role="status">{NEEDS_COMPUTER_MESSAGE}</p>
      ) : (
        <>
          <button className="rs-btn rs-btn--primary rs-screenpanel__go" disabled={busy} onClick={() => void press()} data-choose-capture>
            {busy ? 'Waiting for your choice…' : 'Choose what to capture'}
          </button>
          {sup.currentTab && (
            <button className="rs-btn" disabled={busy} onClick={() => void start({ currentTab: true })} title="Capture this very RSMPS tab (Chrome and Edge)">
              Capture this RSMPS tab
            </button>
          )}
          {have && (
            <button className="rs-btn" onClick={() => screen.stop(captureId)}>
              Stop sharing
            </button>
          )}
          <p className="rs-insp__hint" role="status">{note || status}</p>
          {have?.state === 'live' && have.info.mirrors && <p className="rs-insp__hint" data-mirrors-note>{MIRRORS_NOTE}</p>}
          {sound && !sup.desktop && !sup.browserSound && <p className="rs-insp__err" role="alert" data-sound-warning>{NO_BROWSER_SOUND_NOTE}</p>}
          {sound && !sup.desktop && sup.browserSound && have?.state === 'live' && !have.info.hasSound && <p className="rs-insp__err" role="alert" data-sound-warning>{screenSoundWarning(have.info.kind)}</p>}
          {sound && !sup.desktop && sup.browserSound && !(have?.state === 'live') && <p className="rs-insp__hint" data-sound-choose>{SOUND_CHOOSE_NOTE}</p>}
          {sound && sup.desktop && have?.state === 'live' && !have.info.hasSound && sup.desktopSound && <p className="rs-insp__hint">This capture has no sound. Choose again and keep Include sound ticked.</p>}
          {sound && sup.desktop && !sup.desktopSound && <p className="rs-insp__hint">{DESKTOP_SOUND_NOTE}</p>}
          {!sound && <p className="rs-insp__hint">Want its sound too? Tick Include sound below before you choose.</p>}
        </>
      )}
      {picker && (
        <ScreenPicker
          sources={picker.sources}
          error={picker.error}
          onClose={() => setPicker(null)}
          onPick={(s) => {
            setPicker(null);
            void start({ desktop: s });
          }}
        />
      )}
    </div>
  );
}
