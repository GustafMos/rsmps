import { faderRange, faderViews } from '../../engine/lib/viewer-faders';
import { useApp, useEd } from '../store/context';
import { getLive } from '../store/live';

/**
 * Faders along the bottom of the viewer: number settings the user chose with "Show as a fader on the viewer".
 * Moving one sets the setting like a hand edit in the inspector (a whole drag is one undo step).
 */
export function ViewerFaders() {
  const app = useApp();
  const { ed } = app;
  const graph = useEd((s) => s.graph);
  const level = useEd((s) => s.level);
  const views = faderViews(graph, level, ed.registry);
  if (!views.length) return null;
  const live = getLive(app);
  return (
    <div className="rs-vfaders" data-nodrag onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      {views.map((v) => {
        const [lo, hi] = faderRange(v.def);
        const step = v.def.step ?? (hi - lo) / 100;
        const shown = v.def.integer ? String(Math.round(v.value)) : String(Math.round(v.value * 1000) / 1000);
        return (
          <div key={v.fader.id} className="rs-vfader" data-wired={v.wired ? 'true' : undefined}>
            <div className="rs-vfader__top">
              <span className="rs-vfader__label" title={v.label}>{v.label}</span>
              <span className="rs-vfader__val rs-num">{v.wired ? 'driven by a wire' : shown}</span>
              <button className="rs-vfader__x" aria-label={`Remove the fader for ${v.label}`} title="Remove this fader (the setting stays as it is)" onClick={() => live.removeFader(v.fader.id)}>×</button>
            </div>
            <input
              className="rs-vfader__range"
              type="range"
              min={lo}
              max={hi}
              step={step}
              value={Math.min(hi, Math.max(lo, v.value))}
              disabled={v.wired}
              aria-label={v.label}
              onPointerDown={() => ed.beginHold()}
              onPointerUp={() => ed.endHold()}
              onPointerCancel={() => ed.endHold()}
              onChange={(e) => ed.setParam(v.node.id, v.fader.param, parseFloat(e.target.value))}
            />
          </div>
        );
      })}
    </div>
  );
}
