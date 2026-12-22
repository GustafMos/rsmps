import type { NodeInstance } from '../../engine/types';

export interface WallChoices {
  /** the walls, in graph order */
  walls: { id: string; room: string; label: string }[];
  /** the dropdown's value: the followed wall's node id, '' (nothing chosen), or a stand-in for what no listed wall is */
  value: string;
  options: { value: string; label: string; disabled?: boolean }[];
}

/**
 * The dropdown of Screen Touch: the Screen Wall nodes beside it by their names ("Screen Wall", "Screen Wall 2" when two share one). The wall
 * it follows is the one wired in (`wallId`), else, for an older project, the one with its `room`. `wired`: something is on Touches. Pure.
 */
export function wallChoices(walls: readonly NodeInstance[], now: { wallId?: string; wired?: boolean; room: string }): WallChoices {
  const base = walls.map((w) => w.label?.trim() || 'Screen Wall');
  const names = base.map((b, i) => (base.filter((x) => x === b).length > 1 ? `${b} ${base.slice(0, i + 1).filter((x) => x === b).length}` : b));
  const list = walls.map((w, i) => ({ id: w.id, room: String(w.params.session ?? ''), label: names[i] }));
  const followed = now.wired ? list.find((w) => w.id === now.wallId) : now.room ? list.find((w) => w.room === now.room) : undefined;
  const options: WallChoices['options'] = [];
  let value = followed?.id ?? '';
  if (!followed) {
    if (now.wired) options.push({ value: (value = 'other'), label: 'Wired from elsewhere', disabled: true });
    else if (now.room) options.push({ value: (value = 'gone'), label: 'A wall that is not in this project', disabled: true });
    else options.push({ value: '', label: 'Pick a Screen Wall…', disabled: true });
  }
  for (const w of list) options.push({ value: w.id, label: w.label });
  return { walls: list, value, options };
}
