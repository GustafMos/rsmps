import { clockOf } from '../../engine/lib/clock';
import { everyText, timesText } from '../lib/loopSync';
import { useEd } from '../store/context';
import { NumberField, type NumberFieldProps } from './NumberField';

/**
 * The one control for every setting that counts whole repetitions per master loop (`unit: 'cycles'`): the same number field
 * (type, drag, plus/minus) showing "x2" with the plain time after it ("every 2 s"), which follows the project's Loop.
 */
export function LoopSyncField(p: Omit<NumberFieldProps, 'unit' | 'display' | 'note' | 'className'>) {
  const loopSeconds = useEd((s) => clockOf(s.level.project).loopSeconds);
  const every = everyText(p.value, loopSeconds);
  const what = `${timesText(p.value)}: ${every}.`;
  return <NumberField {...p} className="rs-nf--loopsync" display={timesText} note={every} title={p.title ? `${what} ${p.title}` : `${what} Drag to scrub · click to type · double-click to reset`} />;
}
