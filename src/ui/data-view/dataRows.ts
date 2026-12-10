/**
 * Pure helpers of the Data view: which output to show, plain column names, the text of each cell and which rows are on screen.
 * No React here, so they are tested without a page.
 */
import type { ModelValue, PathValue, PointsValue } from '../../engine/types';
import { pointsFromModel, pointsFromPath } from '../../engine/lib/points';

/** The plain name of a built-in point value; any other (custom) name is shown as it is. */
const PLAIN: Record<string, string> = { Cd: 'Color', size: 'Size', N: 'Facing', uv: 'Picture spot', id: 'Number', age: 'Age' };
export const plainName = (name: string): string => PLAIN[name] ?? name;

export interface DataColumn {
  /** Name of the value on the wire (not shown). */
  key: string;
  title: string;
  size: 1 | 2 | 3 | 4;
  /** A colour: shown with a small swatch. */
  swatch: boolean;
}

/** Position first, then the built-in values in a fixed order, then custom ones in the order they came. */
export function dataColumns(p: PointsValue): DataColumn[] {
  const known = Object.keys(PLAIN);
  const names = Object.keys(p.attrs).filter((k) => p.attrs[k].size >= 1 && p.attrs[k].data.length >= p.count * p.attrs[k].size);
  const order = [...known.filter((k) => names.includes(k)), ...names.filter((k) => !known.includes(k))];
  return order.map((key) => ({ key, title: plainName(key), size: p.attrs[key].size, swatch: key === 'Cd' && p.attrs[key].size >= 3 }));
}

/** At most 3 decimals, no trailing zeros, "-0" shown as "0". Not-a-number shows as a dash. */
export function formatNumber(v: number): string {
  if (!Number.isFinite(v)) return '-';
  const s = (Math.round(v * 1000) / 1000).toString();
  return s === '-0' ? '0' : s;
}

export function cellText(p: PointsValue, col: DataColumn | 'position', i: number): string {
  if (col === 'position') return `${formatNumber(p.P[i * 3])}  ${formatNumber(p.P[i * 3 + 1])}  ${formatNumber(p.P[i * 3 + 2])}`;
  const a = p.attrs[col.key];
  const out: string[] = [];
  for (let k = 0; k < col.size; k++) out.push(formatNumber(a.data[i * col.size + k]));
  return out.join('  ');
}

/** CSS colour of a point's Cd value (0..1 numbers), for the swatch. */
export function swatchColor(p: PointsValue, col: DataColumn, i: number): string {
  const a = p.attrs[col.key];
  const c = (k: number) => Math.round(Math.min(1, Math.max(0, a.data[i * col.size + k] || 0)) * 255);
  return `rgb(${c(0)}, ${c(1)}, ${c(2)})`;
}

/** Which rows to draw: the ones on screen plus a few more above and below. Fixed row height. */
export function visibleRange(scrollTop: number, viewHeight: number, rowHeight: number, total: number, overscan = 6): { first: number; last: number } {
  if (total <= 0) return { first: 0, last: 0 };
  const first = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan);
  const last = Math.min(total, Math.ceil((scrollTop + viewHeight) / rowHeight) + overscan);
  return { first, last: Math.max(first, last) };
}

export const withCommas = (n: number): string => Math.round(n).toLocaleString('en-US');
const plural = (n: number, one: string, many: string) => `${withCommas(n)} ${n === 1 ? one : many}`;

/** What was found on a node's outputs. */
export type DataSource =
  | { kind: 'points'; port: string; shownAs: null }
  | { kind: 'model' | 'path' | 'terrain'; port: string; shownAs: string }
  | { kind: 'picture'; port: string }
  | { kind: 'none' };

const CONVERTED: Record<string, string> = { model: 'corners of the model', path: 'samples along the path', terrain: 'grid of the landscape' };

/** The node's first points output; else the first 3D model, path or landscape output (converted); else a picture; else nothing. */
export function chooseSource(outputs: Record<string, { type: string }>): DataSource {
  const ports = Object.keys(outputs);
  const pts = ports.find((p) => outputs[p].type === 'points');
  if (pts) return { kind: 'points', port: pts, shownAs: null };
  for (const t of ['model', 'path', 'terrain'] as const) {
    const port = ports.find((p) => outputs[p].type === t);
    if (port) return { kind: t, port, shownAs: CONVERTED[t] };
  }
  const pic = ports.find((p) => outputs[p].type === 'image');
  return pic ? { kind: 'picture', port: pic } : { kind: 'none' };
}

/** Turn what the engine returned into points, when it is a model or a path (a landscape needs the GPU and is done by the caller). */
export function toPointsSync(v: unknown): PointsValue | null {
  const k = (v as { kind?: string } | null)?.kind;
  if (k === 'points') return v as PointsValue;
  if (k === 'model') return pointsFromModel(v as ModelValue);
  if (k === 'path') return pointsFromPath(v as PathValue);
  return null;
}

/** The line above the table, in plain words. */
export function headerLine(title: string, p: PointsValue, source: DataSource): string {
  const faces = p.tris ? Math.floor(p.tris.length / 3) : 0;
  const note = source.kind !== 'none' && source.kind !== 'picture' && source.shownAs ? ` (${source.shownAs})` : '';
  const count = `${plural(p.count, 'point', 'points')}${note}`;
  const f = faces > 0 ? `, ${plural(faces, 'face', 'faces')}` : '';
  const conv = source.kind === 'model' || source.kind === 'path' || source.kind === 'terrain' ? ', shown as points' : '';
  return `${title}: ${count}${f}${conv}`;
}

export const NOTHING_SELECTED = 'Select a node to see its data.';
export const PICTURE_NOTE = "Pictures aren't shown as data. Put a To Points after it to see its pixels as points.";
export const NO_POINTS_NOTE = "This node doesn't make points, so there is no data to show.";
