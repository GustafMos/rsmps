import { CheckField } from '../components/fields';
import { useApp, useEd } from '../store/context';
import { showGradePrecisionHint } from '../../engine/lib/precision-hint';
import type { NodeInstance } from '../../engine/types';
import { useFloatTargets } from './useFloatTargets';

export const HIGH_PRECISION_HINT = 'Smoother gradients and colour work. Uses about twice the memory and is slower on phones. Best for grading and for footage you will export.';
export const HIGH_PRECISION_UNSUPPORTED = 'This device cannot do high precision.';

/** Project settings, Canvas: the High precision switch. Off removes the field from the project (never writes false). */
export function HighPrecisionRow() {
  const { ed } = useApp();
  const on = useEd((s) => s.graph.project.precision === 'high');
  const support = useFloatTargets();
  const blocked = support === 'no';
  return (
    <div data-high-precision>
      <div className="rs-insp__row"><label className="rs-insp__label" title="16-bit float, smoother gradients">High precision</label>
        <div className="rs-insp__ctl"><CheckField value={on} disabled={blocked && !on} onChange={(v) => ed.setHighPrecision(v)} label={on ? 'On' : 'Off'} title="16-bit float, smoother gradients" /></div></div>
      <p className="rs-insp__hint">{HIGH_PRECISION_HINT}</p>
      {blocked && <p className="rs-insp__hint" data-high-precision-unsupported role="note">{HIGH_PRECISION_UNSUPPORTED}</p>}
    </div>
  );
}

/** One quiet line under the first node of a "Grade" frame, while the project is not in high precision and the device can do it. */
export function GradePrecisionHint({ node }: { node: NodeInstance }) {
  const { ed } = useApp();
  const high = useEd((s) => s.graph.project.precision === 'high');
  const support = useFloatTargets();
  if (!showGradePrecisionHint(ed.level, node.id, high, support)) return null;
  return (
    <div data-grade-precision-hint>
      <p className="rs-insp__hint">Colour work looks smoother with High precision.</p>
      <button className="rs-btn" onClick={() => ed.setHighPrecision(true)}>Turn on High precision</button>
    </div>
  );
}
