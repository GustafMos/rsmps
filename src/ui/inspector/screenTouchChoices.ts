import type { NodeInstance } from '../../engine/types';

export interface WallChoices {
  /** the walls with a room, in graph order */
  walls: { room: string; label: string }[];
  /** the dropdown's value: the chosen wall's room, '' (nothing chosen) or a room that no wall of this project has */
  value: string;
  options: { value: string; label: string; disabled?: boolean }[];
}

/** The dropdown of Screen Touch: the Screen Wall nodes of the project by their names ("Screen Wall", "Screen Wall 2" when two share one). Pure. */
export function wallChoices(walls: readonly NodeInstance[], room: string): WallChoices {
  const base = walls.map((w) => w.label?.trim() || 'Screen Wall');
  const names = base.map((b, i) => (base.filter((x) => x === b).length > 1 ? `${b} ${base.slice(0, i + 1).filter((x) => x === b).length}` : b));
  const list = walls.map((w, i) => ({ room: String(w.params.session ?? ''), label: names[i] }));
  const options: WallChoices['options'] = [];
  if (!room) options.push({ value: '', label: 'Pick a Screen Wall…', disabled: true });
  else if (!list.some((w) => w.room === room)) options.push({ value: room, label: 'A wall that is not in this project', disabled: true });
  for (const w of list) options.push(w.room ? { value: w.room, label: w.label } : { value: `none:${w.label}`, label: `${w.label} (making its room…)`, disabled: true });
  return { walls: list.filter((w) => w.room), value: room, options };
}
