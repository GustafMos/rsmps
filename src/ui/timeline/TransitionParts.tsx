import { formatTime, transitionsShadowedAt, type EditClip, type EditTransition, type MediaEdit } from '../../engine/lib/media-edit';
import { MIN_TRANSITION_SECONDS, maxTransitionSeconds, type TransitionSource } from '../../engine/lib/transition-setup';
import { Icon } from '../components/Icon';
import { NumberField } from '../components/NumberField';
import { dragWindow } from './panel';

/** Transitions that lose to another one on a lower track at the same time (drawn hatched, said in their panel). */
export function shadowedIds(edit: MediaEdit): Set<string> {
  const out = new Set<string>();
  for (const tr of edit.transitions ?? []) {
    const inc = edit.clips.find((c) => c.id === tr.at);
    if (!inc) continue;
    for (const t of [inc.start - tr.duration / 2 + 1e-3, inc.start, inc.start + tr.duration / 2 - 1e-3]) {
      for (const s of transitionsShadowedAt(edit, t)) if (s.id === tr.id) out.add(tr.id);
    }
  }
  return out;
}

/** The small "+" on a cut where a transition can go. 40 px on a finger. */
export function CutHandle({ clip, pps, onOpen }: { clip: EditClip; pps: number; onOpen: (clip: EditClip, anchor: DOMRect) => void }) {
  return (
    <button
      className="rs-tl__cut"
      style={{ left: clip.start * pps }}
      data-cut={clip.id}
      aria-label={`Add transition at ${formatTime(clip.start)}`}
      title="Add a transition on this cut"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => onOpen(clip, e.currentTarget.getBoundingClientRect())}
    >
      <Icon name="plus" size={12} />
    </button>
  );
}

/**
 * The block of a transition: centred on its cut, as long as the transition. Drag either edge to change the length (it grows and shrinks
 * on both sides of the cut at once); tap it to see its panel. One undo step per drag.
 */
export function TransitionBlock({
  tr, cut, pps, selected, shadowed, onSelect, onLength, onHold,
}: {
  tr: EditTransition;
  cut: number;
  pps: number;
  selected: boolean;
  shadowed: boolean;
  onSelect: () => void;
  onLength: (seconds: number) => void;
  /** Called with true when a drag starts and false when it ends (the editor holds one undo step). */
  onHold: (on: boolean) => void;
}) {
  const w = Math.max(10, tr.duration * pps);
  const grab = (e: React.PointerEvent, side: 1 | -1) => {
    e.preventDefault();
    e.stopPropagation();
    onSelect();
    const x0 = e.clientX;
    const d0 = tr.duration;
    onHold(true);
    dragWindow(
      (ev) => onLength(Math.max(MIN_TRANSITION_SECONDS, d0 + (2 * side * (ev.clientX - x0)) / pps)),
      () => onHold(false),
    );
  };
  return (
    <div
      className={`rs-tl__tr${selected ? ' is-sel' : ''}${shadowed ? ' is-shadowed' : ''}`}
      style={{ left: cut * pps - w / 2, width: w }}
      data-transition={tr.id}
      role="button"
      tabIndex={0}
      aria-label={`Transition, ${tr.duration.toFixed(2)} seconds${shadowed ? ', covered by another transition' : ''}`}
      title={`Transition · ${tr.duration.toFixed(2)} s · tap for settings, drag an edge to change the length`}
      onPointerDown={(e) => { e.stopPropagation(); onSelect(); }}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(); } }}
    >
      <span className="rs-tl__trgrip rs-tl__trgrip--l" data-edge="l" onPointerDown={(e) => grab(e, -1)} />
      <span className="rs-tl__trgrip rs-tl__trgrip--r" data-edge="r" onPointerDown={(e) => grab(e, 1)} />
    </div>
  );
}

/** The panel of the selected transition: length, which frame draws it, open it on the graph, remove it. */
export function TransitionPanel({
  tr, edit, sources, shadowed, sheet, onClose, onLength, onSource, onOpenGraph, onRemove,
}: {
  tr: EditTransition;
  edit: MediaEdit;
  sources: TransitionSource[];
  shadowed: boolean;
  sheet: boolean;
  onClose: () => void;
  onLength: (seconds: number) => void;
  onSource: (wire: number) => void;
  onOpenGraph: () => void;
  onRemove: () => void;
}) {
  const inc = edit.clips.find((c) => c.id === tr.at);
  const max = maxTransitionSeconds(edit, tr.id);
  return (
    <div className={`rs-tl__pop rs-tl__trpop${sheet ? ' is-sheet' : ' is-bar'}`} onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <div className="rs-caps">
        <span>Transition{inc ? ` at ${formatTime(inc.start)}` : ''}</span>
        <button className="rs-btn rs-btn--icon rs-btn--ghost" onClick={onClose} aria-label="Close"><Icon name="close" size={sheet ? 14 : 12} /></button>
      </div>
      <NumberField label="Length" unit="s" step={0.05} min={MIN_TRANSITION_SECONDS} max={max} value={Number(tr.duration.toFixed(3))} defaultValue={0.5} onChange={onLength} />
      {(sources.length > 1 || !sources.some((x) => x.wire === tr.source)) && (
        <label className="rs-tl__trfield">
          <span>Drawn by</span>
          <select className="rs-input" value={tr.source} onChange={(e) => onSource(Number(e.target.value))} aria-label="Which frame draws this transition">
            {sources.map((x) => <option key={x.edgeId} value={x.wire}>{x.label}</option>)}
            {!sources.some((x) => x.wire === tr.source) && <option value={tr.source}>Nothing wired yet</option>}
          </select>
        </label>
      )}
      {shadowed && <div className="rs-insp__hint rs-tl__trhint">Another transition runs at the same time, so a cross-dissolve is used here.</div>}
      <div className="rs-insp__actions">
        <button className="rs-btn" onClick={onOpenGraph} title="Close the editor and show this transition's nodes on the graph, where you can change its style">Open on the graph</button>
        <button className="rs-btn" onClick={onRemove} title="Take the transition off this cut. The frame stays on the graph.">Remove</button>
      </div>
    </div>
  );
}
