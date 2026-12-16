import { codeRectOnScreen, wallCellWhite } from '../../../crowd-relay/shared/wall';

/**
 * One wall code drawn the way a screen shows it: white page, the code in the middle (`codeRectOnScreen`, the place the photo calibration
 * and the phone page both use). Draws on a 2D canvas context whose transform already maps one unit to one CSS pixel; `w` x `h` is the page.
 */
export function drawWallCode(ctx: Pick<CanvasRenderingContext2D, 'fillStyle' | 'fillRect'>, code: number, w: number, h: number): void {
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  const r = codeRectOnScreen(w, h);
  const cell = r.size / 6;
  ctx.fillStyle = '#000';
  for (let y = 0; y < 6; y++)
    for (let x = 0; x < 6; x++) if (!wallCellWhite(code, x, y)) ctx.fillRect(r.x + x * cell - 0.25, r.y + y * cell - 0.25, cell + 0.5, cell + 0.5);
}
