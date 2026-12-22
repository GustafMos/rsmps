import type { PreviewReason } from '../../io/preview-reason';

/** The few words after the number. */
export const PREVIEW_WHY: Record<PreviewReason, string> = { viewer: 'small view', speed: 'for speed', memory: 'low memory', chosen: 'your choice', device: 'device default' };

const BECAUSE: Record<PreviewReason, string> = {
  viewer: 'the view is small, so a finer picture would not show',
  speed: 'a finer picture could not keep up',
  memory: 'the graphics card ran out of memory',
  chosen: 'you picked this preview quality',
  device: 'small devices start at this preview quality',
};

const sizeWords = (pct: number): string => (pct === 25 ? 'a quarter' : pct === 50 ? 'half' : `${pct}% of`);

/** The whole story, for the tooltip (long press on touch) and the Preview quality setting. Exports are never affected. */
export function previewSentence(pct: number, reason: PreviewReason | null): string {
  if (pct >= 100) return 'The preview is drawn at full size.';
  const why = reason ? ` because ${BECAUSE[reason]}` : '';
  return `The preview is drawn at ${sizeWords(pct)} size${why}. Exports are always full size.`;
}
