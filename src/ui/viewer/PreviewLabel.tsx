import type { PreviewReason } from '../../io/preview-reason';
import { openSettings } from '../settings/SettingsDialog';
import type { Editor } from '../store/editor';
import { PREVIEW_WHY, previewSentence } from './previewText';

/** The existing Preview quality setting (Settings > Performance), with its row in view and focused. */
export function openPreviewQuality(ed: Pick<Editor, 'openDialog'>): void {
  openSettings(ed, 'performance', 'rs-set-scale');
}

/** "Preview 25% · small view" next to the picture: how big the preview is drawn and why. Tap it to change the quality. */
export function PreviewLabel({ pct, reason, onOpen }: { pct: number; reason: PreviewReason | null; onOpen: () => void }) {
  const low = pct < 100;
  return (
    <button
      type="button"
      className="rs-num rs-viewer__preview"
      data-low={low ? 'true' : undefined}
      aria-haspopup="dialog"
      title={`${previewSentence(pct, low ? reason : null)} Tap to change the preview quality.`}
      onClick={onOpen}
    >
      {`Preview ${pct}%${low && reason ? ` · ${PREVIEW_WHY[reason]}` : ''}`}
    </button>
  );
}
