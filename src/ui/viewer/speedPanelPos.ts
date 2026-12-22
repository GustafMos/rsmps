/** Where the Speed panel sits, how big it is and whether it is folded. `x`/`y` null = not moved yet (default place), `w`/`h` null = not resized. */
export interface SpeedPanelPos {
  x: number | null;
  y: number | null;
  folded: boolean;
  w: number | null;
  h: number | null;
}

export const SPEED_POS_KEY = 'rsmps.ui.speedPanel';
/** Phones and touch screens keep their own place, size and fold. */
export const SPEED_PHONE_KEY = 'rsmps.ui.speedPanel.phone';
export const SPEED_PANEL_W = 320;
export const SPEED_FOLDED_W = 340;
export const SPEED_PHONE_W = 240;
export const SPEED_PHONE_H = 216;
export const SPEED_PHONE_FOLDED_W = 220;
export const SPEED_MIN_W = 180;
export const SPEED_MIN_H = 120;
/** Height of the head row: the part that must always stay inside the window so the panel can be grabbed again. */
export const SPEED_HEAD_H = 36;

export const DEFAULT_SPEED_POS: SpeedPanelPos = { x: null, y: null, folded: false, w: null, h: null };
/** A phone starts as one small row, so it does not cover the picture. */
export const DEFAULT_SPEED_PHONE_POS: SpeedPanelPos = { ...DEFAULT_SPEED_POS, folded: true };

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Read what was saved: anything that is not a plain `{x, y, folded, w, h}` falls back to the defaults, field by field. */
export function sanitiseSpeedPos(raw: unknown, defaults: SpeedPanelPos = DEFAULT_SPEED_POS): SpeedPanelPos {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ...defaults };
  const o = raw as Record<string, unknown>;
  const moved = finite(o.x) && finite(o.y);
  const size = (v: unknown, min: number) => (finite(v) && v > 0 ? Math.max(min, Math.round(v)) : null);
  return {
    x: moved ? Math.round(o.x as number) : null,
    y: moved ? Math.round(o.y as number) : null,
    folded: typeof o.folded === 'boolean' ? o.folded : defaults.folded,
    w: size(o.w, SPEED_MIN_W),
    h: size(o.h, SPEED_MIN_H),
  };
}

export function parseSpeedPos(text: string | null, defaults: SpeedPanelPos = DEFAULT_SPEED_POS): SpeedPanelPos {
  if (!text) return { ...defaults };
  try {
    return sanitiseSpeedPos(JSON.parse(text), defaults);
  } catch {
    return { ...defaults };
  }
}

/** Keep `width` x `height` (by default just the head row) inside the window. A panel bigger than the window sticks to the left / top edge. */
export function clampSpeedPos(x: number, y: number, width: number, vw: number, vh: number, height = SPEED_HEAD_H): { x: number; y: number } {
  const maxX = Math.max(0, vw - width);
  const maxY = Math.max(0, vh - height);
  return { x: Math.min(maxX, Math.max(0, x)), y: Math.min(maxY, Math.max(0, y)) };
}

/** A size between the smallest usable panel and the window less 8 px (the window wins when it is tiny). */
export function clampSpeedSize(w: number, h: number, vw: number, vh: number): { w: number; h: number } {
  const fit = (v: number, min: number, max: number) => Math.round(Math.min(Math.max(0, max), Math.max(min, v)));
  return { w: fit(w, SPEED_MIN_W, vw - 8), h: fit(h, SPEED_MIN_H, vh - 8) };
}
