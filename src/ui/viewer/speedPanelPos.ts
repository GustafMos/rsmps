/** Where the Speed panel sits and whether it is folded. `x`/`y` null = not moved yet (it stays at its default place, top-left of the picture). */
export interface SpeedPanelPos {
  x: number | null;
  y: number | null;
  folded: boolean;
}

export const SPEED_POS_KEY = 'rsmps.ui.speedPanel';
export const SPEED_PANEL_W = 320;
export const SPEED_FOLDED_W = 340;
/** Height of the head row: the part that must always stay inside the window so the panel can be grabbed again. */
export const SPEED_HEAD_H = 36;

export const DEFAULT_SPEED_POS: SpeedPanelPos = { x: null, y: null, folded: false };

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Read what was saved: anything that is not a plain `{x, y, folded}` falls back to the defaults, field by field. */
export function sanitiseSpeedPos(raw: unknown): SpeedPanelPos {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ...DEFAULT_SPEED_POS };
  const o = raw as Record<string, unknown>;
  const moved = finite(o.x) && finite(o.y);
  return {
    x: moved ? Math.round(o.x as number) : null,
    y: moved ? Math.round(o.y as number) : null,
    folded: o.folded === true,
  };
}

export function parseSpeedPos(text: string | null): SpeedPanelPos {
  if (!text) return { ...DEFAULT_SPEED_POS };
  try {
    return sanitiseSpeedPos(JSON.parse(text));
  } catch {
    return { ...DEFAULT_SPEED_POS };
  }
}

/** Keep the whole head row inside the window (left, right, top and bottom edge). A panel wider than the window sticks to the left edge. */
export function clampSpeedPos(x: number, y: number, width: number, vw: number, vh: number, headH = SPEED_HEAD_H): { x: number; y: number } {
  const maxX = Math.max(0, vw - width);
  const maxY = Math.max(0, vh - headH);
  return { x: Math.min(maxX, Math.max(0, x)), y: Math.min(maxY, Math.max(0, y)) };
}
