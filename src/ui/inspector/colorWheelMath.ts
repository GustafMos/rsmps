/**
 * The maths of the Color Wheels panel: where a puck sits on a wheel <-> the color the node stores.
 *
 * The wheel is laid out like the Scope node's vectorscope: puck x = Cb (blue to the right), puck y = Cr (red up, so the screen
 * y is flipped), with Rec.709 weights. The node only reads a *Color param's difference from its own gray (`wheelVec`), so the
 * stored color is 0.5 gray + k * (the hue's rgb minus its mean), and an arbitrary old color is read back by dropping its
 * gray part and projecting what is left onto the chroma plane.
 */
export const KR = 0.2126;
export const KB = 0.0722;
const KG = 1 - KR - KB;
const CB_R = 2 * (1 - KB);
const CR_R = 2 * (1 - KR);

export type Puck = { x: number; y: number };
export type Rgba = [number, number, number, number];

/** rgb of a (cb, cr) chroma at zero luma, minus its mean (the part the node reads). */
function chromaRgb(cb: number, cr: number): [number, number, number] {
  const r = CR_R * cr;
  const b = CB_R * cb;
  const g = -(KR * r + KB * b) / KG;
  const m = (r + g + b) / 3;
  return [r - m, g - m, b - m];
}

/** Scale so that the rim (radius 1) of the strongest hue stays inside 0..1 around 0.5 gray. */
export const WHEEL_K = (() => {
  let worst = 0;
  for (let i = 0; i < 720; i++) {
    const a = (i / 720) * Math.PI * 2;
    for (const c of chromaRgb(Math.cos(a), Math.sin(a))) worst = Math.max(worst, Math.abs(c));
  }
  return 0.5 / worst;
})();

/** Puck (x right, y UP on screen as a vectorscope shows it; radius 1 = the rim) -> the stored color, keeping the alpha. */
export function puckToColor(p: Puck, alpha = 1): Rgba {
  const c = chromaRgb(p.x, p.y);
  return [0.5 + c[0] * WHEEL_K, 0.5 + c[1] * WHEEL_K, 0.5 + c[2] * WHEEL_K, alpha];
}

/** A stored color (any rgb) -> where its puck sits; further out than the rim is pulled back onto it. */
export function colorToPuck(c: ArrayLike<number>): Puck {
  const m = (c[0] + c[1] + c[2]) / 3;
  const d: [number, number, number] = [c[0] - m, c[1] - m, c[2] - m];
  const y = KR * d[0] + KG * d[1] + KB * d[2];
  const k = WHEEL_K;
  let x = (d[2] - y) / CB_R / k;
  let yy = (d[0] - y) / CR_R / k;
  // the 3 channels have 2 degrees of freedom once the gray is gone, so this is exact for colors the wheel makes
  const len = Math.hypot(x, yy);
  if (len > 1) { x /= len; yy /= len; }
  if (len < 1e-9) return { x: 0, y: 0 };
  return { x, y: yy };
}

/** Keep a puck inside the disc. */
export function clampPuck(p: Puck): Puck {
  const l = Math.hypot(p.x, p.y);
  return l > 1 ? { x: p.x / l, y: p.y / l } : p;
}

/** Move a puck by a finger movement (pixels) on a disc of `radiusPx`, `fine` = slower and finer (Shift). Stays in the disc. */
export function movePuck(start: Puck, dxPx: number, dyPx: number, radiusPx: number, fine = false): Puck {
  const f = (fine ? 0.2 : 1) / Math.max(radiusPx, 1);
  // screen y grows downward, the wheel's y grows upward
  return clampPuck({ x: start.x + dxPx * f, y: start.y - dyPx * f });
}

/** Colors as the user sees them: the puck is at the centre. */
export const isNeutral = (p: Puck): boolean => Math.hypot(p.x, p.y) < 1e-6;

/** The hue disc picture: CSS conic-gradient stops laid out in the same orientation (red at the top, blue at the right). */
export function hueDiscStops(n = 24, sat = 0.3): string {
  const out: string[] = [];
  for (let i = 0; i <= n; i++) {
    // CSS conic angle is clockwise from the top; the puck angle is atan2(y, x) counter-clockwise from the right
    const css = (i / n) * Math.PI * 2;
    const x = Math.sin(css);
    const y = Math.cos(css);
    const c = chromaRgb(x, y);
    const rgb = c.map((v) => Math.round(Math.min(1, Math.max(0, 0.5 + v * WHEEL_K * 2 * sat)) * 255));
    out.push(`rgb(${rgb[0]} ${rgb[1]} ${rgb[2]}) ${((i / n) * 360).toFixed(1)}deg`);
  }
  return out.join(', ');
}
