import { clockOf } from '../../engine/lib/clock';
import { everyText, jumpsAtLoop, JUMP_WORDS, timesText } from '../lib/loopSync';
import { useEd } from '../store/context';
import { formatNumber, NumberField, type NumberFieldProps } from './NumberField';

export interface LoopSyncFieldProps extends Omit<NumberFieldProps, 'unit' | 'display' | 'note' | 'className' | 'inValue'> {
  /** The per loop / per second choice (absent for a setting that only counts per loop). `keyed`: something else drives the value. */
  rate?: { perSecond: boolean; onSwitch: () => void; keyed?: boolean };
}

/**
 * The one control for every speed setting (`unit: 'cycles'`): the same number field (type, drag, plus/minus) with a small unit button,
 * "/ loop" or "/ s", and the plain time after it ("x2 · every 2 s" per loop, "0.5 / s · every 2 s" per second).
 */
export function LoopSyncField({ rate, ...p }: LoopSyncFieldProps) {
  const loopSeconds = useEd((s) => clockOf(s.level.project).loopSeconds);
  const duration = useEd((s) => s.level.project.duration);
  const loop = useEd((s) => !!s.level.project.loop);
  const second = !!rate?.perSecond;
  const every = everyText(p.value, second ? 1 : loopSeconds);
  const jumps = second && jumpsAtLoop(p.value, duration, loop);
  const what = second ? `${formatNumber(p.value)} per second: ${every}.${jumps ? ` It ${JUMP_WORDS}: not a whole number of times in the project.` : ''}` : `${timesText(p.value)}: ${every}.`;
  const soft = p.softMax ?? p.max;
  const field = second
    ? {
        step: 0.01,
        integer: false,
        autoUnder: undefined,
        min: p.min !== undefined && p.min > 0 ? Math.min(p.min, 0.01) : p.min,
        softMax: soft === undefined ? undefined : soft / 4,
        scrubSpan: p.scrubSpan === undefined ? undefined : p.scrubSpan / 4,
        defaultValue: p.defaultValue === undefined ? undefined : p.defaultValue / loopSeconds,
      }
    : {};
  const unit = rate ? (
    <button
      type="button"
      className="rs-nf__rate"
      aria-label={second ? 'Counted per second. Switch to per loop' : 'Counted per loop. Switch to per second'}
      title={rate.keyed ? 'Something else drives this value: switching only changes what the number means' : second ? 'Per second (switch to per loop, same speed)' : 'Per loop (switch to per second, same speed)'}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        rate.onSwitch();
      }}
    >
      {second ? '/ s' : '/ loop'}
    </button>
  ) : undefined;
  // In the Inspector the time (and the warning) get their own line under the field, which is too narrow for them beside the button.
  // On a node face there is no room for the time beside the button either: it stays in the tooltip, and only the warning shows ("jumps").
  const under = !!rate && !!p.large;
  const note = !rate ? every : jumps ? 'jumps' : undefined;
  const control = (
    <NumberField
      {...p}
      {...field}
      className="rs-nf--loopsync"
      display={second ? (v) => formatNumber(v) : timesText}
      inValue={unit}
      note={under ? undefined : note}
      title={p.title ? `${what} ${p.title}` : `${what} Drag to scrub · click to type · double-click to reset`}
    />
  );
  if (!under) return control;
  return (
    <div className="rs-loopsync">
      {control}
      <div className="rs-loopsync__note">{jumps ? `${every} · ${JUMP_WORDS}` : every}</div>
    </div>
  );
}
