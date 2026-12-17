import { getPopup } from '../store/panels';

/**
 * The windows the Viewer's pictures can be in: the main window, plus the Viewer's own window while it is popped out. Pointer events
 * of a pop-out never reach the main window, so tools that listen on `window` for a drag or the mouse position listen on both.
 */
export function viewerWindows(): Window[] {
  const p = getPopup('viewer');
  return p ? [window, p] : [window];
}
