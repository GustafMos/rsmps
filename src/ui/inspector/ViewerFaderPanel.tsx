import { useApp, useEd } from '../store/context';
import { getLive } from '../store/live';

/** Inspector button: put one number setting of this node on the viewer as a fader (or take it off). */
export function ViewerFaderPanel({ id, param, what }: { id: string; param: string; what: string }) {
  const app = useApp();
  const live = getLive(app);
  const shown = useEd((s) => !!s.graph.faders?.some((f) => f.node === id && f.param === param));
  return (
    <div className="rs-insp__sec" data-viewer-fader>
      <div className="rs-caps">Fader</div>
      <button className="rs-btn" onClick={() => live.showFader(id, param, !shown)}>{shown ? 'Remove the fader from the viewer' : 'Fader on the viewer'}</button>
      <p className="rs-insp__hint">{shown ? `The fader for ${what} is along the bottom of the viewer.` : `Shows a slider for ${what} along the bottom of the viewer, so you can move it without opening this panel.`}</p>
    </div>
  );
}
