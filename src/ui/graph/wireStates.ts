/**
 * What connects to what, shown while a wire is dragged (or pending on a phone). Three states for every socket on the other side:
 *  - fits (same kind): the dot glows;
 *  - fits with a change (the rulebook has a conversion): glows too, and a chip names the change on the socket under the pointer;
 *  - does not fit: the dot dims (the per-socket `data-dim` of the drag) and dropping on it says why (ed.explainBadWire).
 *
 * The state is worked out ONCE per kind (about 28) and written as two attributes on the graph root; one generated style sheet
 * turns them into glows. React never re-renders sockets during a drag.
 */
import { FAMILY_OF } from '../../engine/families';
import { canConnect } from '../../engine/define';
import { conversionFor, conversionWay } from '../../engine/conversions';
import type { SocketType } from '../../engine/types';
import { kindConverterChip } from '../lib/wireConvert';

const KINDS = Object.keys(FAMILY_OF) as SocketType[];

/** The chip for a wire from kind `from` to kind `to`, or null when it is the same kind (or does not fit). */
export function changeChip(from: SocketType, to: SocketType, perPixel?: boolean): string | null {
  if (from === to) return null;
  if ((from === 'image' || from === 'mask') && to === 'color' && perPixel !== undefined) return perPixel ? 'per pixel' : 'average color'; // Editor.maskWay
  if (from === 'image' && to === 'mask') return conversionWay(from, to, 'picture-auto')!.chip; // what a new wire gets (Editor.maskWay)
  if (from === 'audio' && to === 'number') return 'loudness → number'; // an Envelope Follower is added (Editor.driveFromSound)
  return conversionFor(from, to)?.ways[0].chip ?? kindConverterChip(from, to);
}

export interface KindStates {
  fit: SocketType[];
  change: SocketType[];
}

/** For a wire from an output of `type` (side 'out': it looks for inputs) or from an input of `type` (it looks for outputs). */
export function kindStates(side: 'out' | 'in', type: SocketType): KindStates {
  const fit: SocketType[] = [];
  const change: SocketType[] = [];
  for (const k of KINDS) {
    const [from, to] = side === 'out' ? [type, k] : [k, type];
    if (from === to) fit.push(k);
    else if (changeChip(from, to)) change.push(k);
  }
  return { fit, change };
}

let sheet: HTMLStyleElement | null = null;
/** The glow rules for every kind, written once. Colours come from tokens. */
function ensureSheet(): void {
  if (sheet || typeof document === 'undefined') return;
  const rule = (attr: 'fit' | 'chg', sock: string, side: string) => KINDS.map((k) => `.rs-graph[data-wf="${side}"][data-wf-${attr}~="${k}"] .rs-sock${sock}[data-type="${k}"]:not([data-dim])`).join(',\n');
  // number settings that take a picture pixel by pixel light up for a picture or mask wire too
  const pix = (['image', 'mask'] as const).map((k) => `.rs-graph[data-wf="out"][data-wf-fit~="${k}"] .rs-sock--in[data-pix]:not([data-dim])`);
  const lit = [rule('fit', '--in', 'out'), rule('chg', '--in', 'out'), rule('fit', '--out', 'in'), rule('chg', '--out', 'in'), ...pix].join(',\n');
  sheet = document.createElement('style');
  sheet.dataset.wireStates = '1';
  sheet.textContent = `${lit} { box-shadow: 0 0 0 2px var(--select), 0 0 8px 1px var(--select); }`;
  document.head.appendChild(sheet);
}

/** Mark the graph root for a wire being dragged. `side` is the end that stays put. */
export function applyWireStates(root: HTMLElement, side: 'out' | 'in', type: SocketType, pix = false): void {
  ensureSheet();
  const s = kindStates(side, type);
  root.dataset.wf = side;
  root.dataset.wfFit = s.fit.join(' ');
  root.dataset.wfChg = [...s.change, ...(pix ? ['image', 'mask'] : [])].join(' ');
}

export function clearWireStates(root: HTMLElement): void {
  delete root.dataset.wf;
  delete root.dataset.wfFit;
  delete root.dataset.wfChg;
}
