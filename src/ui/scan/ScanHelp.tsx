import { ScanOverlay } from './ScanOverlay';

/** How to print, draw, photograph and bring the sheets back. Opens from the "How to print and photograph" link. */
export function ScanHelp({ onClose }: { onClose: () => void }) {
  return (
    <ScanOverlay title="How to print and photograph" onClose={onClose} width={560}>
      <ol className="rs-sc__helplist">
        <li><b>Print.</b> In an Output node choose <i>Export as: Print sheets</i>, or use <i>Print blank sheets…</i> to draw everything on paper. Pick the paper and how many frames go across and down.</li>
        <li><b>Print at 100% (&quot;Actual size&quot;).</b> Never fit-to-page: the markers are placed for the exact paper size.</li>
        <li><b>Draw</b> in the frames, in any color. Keep clear of the black <b>+</b> marks, the four square corner markers and the small data strip at the top.</li>
        <li><b>Photograph</b> each sheet flat, in even light without hard shadows, with all four corner markers in the picture. Tilt and phone perspective are fixed for you. Do not photograph the back of the paper.</li>
        <li><b>Choose the photos here.</b> Any order. A page that fails can be fixed by dragging its four corners.</li>
        <li><b>Export.</b> You get your frames exactly as scanned, at the full detail of your photos. Nothing is cleaned up unless you ask for it in <i>Clean up in nodes</i>.</li>
      </ol>
    </ScanOverlay>
  );
}
