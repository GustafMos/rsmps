import type { NodeInstance } from '../../engine/types';
import { readCurveKeys, type CurveKeyframe } from '../../engine/lib/util-curve';
import { CurveField } from '../components/CurveField';
import { Icon } from '../components/Icon';
import { keyClockOf } from '../lib/keying';
import { useApp, useEd } from '../store/context';
import './curve-keys.css';
import { isPerSecond } from '../../engine/lib/rate-clock';

/** Curve Keyframes: one row per key with its time, the curve (tap to edit it) and remove. The last key cannot be removed. */
export function CurveKeys({ node }: { node: NodeInstance }) {
  const { ed, io } = useApp();
  const project = useEd((s) => s.graph.project);
  const keys = readCurveKeys(node.params.keys);
  const repeat = Number(node.params.repeat) || 1;
  // one run through the keys, in seconds
  const length = isPerSecond(node.params, 'repeat') ? 1 / Math.max(1e-3, repeat) : keyClockOf(project, 0).duration / Math.max(1, repeat);
  const write = (next: CurveKeyframe[]) => ed.setParam(node.id, 'keys', next);
  return (
    <div className="rs-insp__sec rs-curvekeys">
      <div className="rs-caps">Curves over the loop</div>
      {keys.length ? (
        <ul className="rs-curvekeys__list">
          {keys.map((k, i) => {
            const time = `${(k.t * length).toFixed(2)} s`;
            return (
              <li key={`${i}:${k.t}`} className="rs-curvekeys__row">
                <button className="rs-curvekeys__time" onClick={() => io.player.seek(k.t * length)} title="Go to this moment">{time}</button>
                <CurveField large nodeId={node.id} keyName="keys" label={`Curve at ${time}`} title={`Key at ${time}`} value={k.curve} min={0} max={1} axis={node.params.wrap ? 'hue' : 'value'} onChange={(curve) => write(keys.map((o, j) => (j === i ? { t: o.t, curve } : o)))} />
                {keys.length > 1 && (
                  <button className="rs-curvekeys__x" onClick={() => write(keys.filter((_, j) => j !== i))} title="Remove this key" aria-label={`Remove the key at ${time}`}>
                    <Icon name="close" size={12} />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="rs-insp__hint">No keys yet: it plays its two starting curves.</p>
      )}
    </div>
  );
}
