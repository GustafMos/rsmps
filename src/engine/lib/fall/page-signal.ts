/**
 * What a visitor of a live web page does, as numbers. The page answers `host.signal('page.input', name, seconds)`:
 * scroll 0..1, position (sections fallen through, 3.42), speed (sections per second, signed), pointerX / pointerY (-1..1, up and right
 * positive), pointerSpeed 0..1, press 0..1, present (1 on a live page, 0 or missing in the editor), aspect (width / height of the picture).
 */
import type { Host } from '../../types';

export const PAGE_SIGNAL = 'page.input';

export function pageSignal(host: Host, seconds: number): (name: string) => number {
  return (name) => {
    const v = host.signal?.(PAGE_SIGNAL, name, seconds) ?? 0;
    return Number.isFinite(v) ? v : 0;
  };
}
