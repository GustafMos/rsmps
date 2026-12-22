/** The drawing tools' settings: the app's, not the project's, and remembered. */
import type { RGBA } from '../../engine/lib/drawing/model';
import { createStore, useSelector } from '../store/createStore';
import type { DrawTool } from './drawLogic';

export interface DrawSettings {
  tool: DrawTool;
  color: RGBA;
  /** Short-side units. */
  width: number;
  fill: boolean;
  smooth: boolean;
}
const KEY = 'rsmps.ui.draw';
const DEFAULTS: DrawSettings = { tool: 'pen', color: [1, 0.45, 0.37, 1], width: 0.012, fill: false, smooth: true };

function load(): DrawSettings {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<DrawSettings>;
    return {
      tool: ['pen', 'eraser', 'line', 'rect', 'ellipse', 'move'].includes(s.tool!) ? s.tool! : DEFAULTS.tool,
      color: Array.isArray(s.color) && s.color.length === 4 && s.color.every(Number.isFinite) ? s.color : DEFAULTS.color,
      width: s.width! > 0 && s.width! <= 1 ? s.width! : DEFAULTS.width,
      fill: s.fill === true,
      smooth: s.smooth !== false,
    };
  } catch {
    return DEFAULTS;
  }
}

export const drawStore = createStore<DrawSettings>(load());
export const useDraw = () => useSelector(drawStore, (s) => s);
export function setDraw(patch: Partial<DrawSettings>): void {
  drawStore.set((s) => ({ ...s, ...patch }));
  try {
    localStorage.setItem(KEY, JSON.stringify(drawStore.get()));
  } catch {
    /* lasts for this session */
  }
}
