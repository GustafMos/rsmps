/**
 * The SVG pieces of the 3D object handles, shared by the viewer (XformGizmo.tsx) and the 3D workspace (Workspace3D.tsx): thin lines,
 * small handles, X red / Y green / Z blue, white for the rest. Pure drawing: no state, no maths beyond placing things; every drag
 * is started by the caller through `onDown(id, event)`. The geometry (arrow ends, rings, which axis points at you) is in gizmoMath.ts.
 *
 * Every handle has a big INVISIBLE hit zone (44 px across on a touch screen, 14 to 22 px with a mouse); what is drawn stays small.
 * While one handle is dragged (`active`), the others fade.
 */
import type { PointerEvent as ReactPointerEvent } from 'react';
import { ringOpenness, ringPoints, type Lens, type V3 } from './gizmoMath';

type Id = string;
export type GizmoAxis = 'x' | 'y' | 'z';
const AX: GizmoAxis[] = ['x', 'y', 'z'];

export interface ShapeBase {
  /** Where the handles sit (px in the overlay). */
  cx: number;
  cy: number;
  /** Which attribute names a handle: the viewer uses `data-giz`, the workspace `data-h`. */
  attr: 'data-giz' | 'data-h';
  /** The handle being dragged right now (the others fade), or null. */
  active: Id | null;
  /** A finger: hit zones are 44 px. */
  coarse: boolean;
  onDown: (id: Id, e: ReactPointerEvent) => void;
  onDouble?: (e: React.SyntheticEvent) => void;
}

/** Is the main pointer a finger? Read when drawing, so a tablet with a mouse attached still does the right thing. */
export const isCoarse = (): boolean => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

const hitLine = (coarse: boolean) => (coarse ? 44 : 16);
const hitKnob = (coarse: boolean) => (coarse ? 22 : 11);
const f = (n: number) => Math.round(n * 100) / 100;

/** One handle: a group that knows its id, fades while another is dragged and starts the drag. */
function H({ b, id, cls = '', wired, children }: { b: ShapeBase; id: Id; cls?: string; wired?: boolean; children: React.ReactNode }) {
  const dim = b.active !== null && b.active !== id;
  return (
    <g className={`rs-giz__h ${cls}${dim ? ' is-dim' : ''}${wired ? ' is-wired' : ''}`} data-nodrag {...{ [b.attr]: id }} onPointerDown={(e) => b.onDown(id, e)} onDoubleClick={b.onDouble}>
      {children}
    </g>
  );
}
/** A line with its soft dark stroke under it. */
const Ln = ({ x1, y1, x2, y2, cls = '' }: { x1: number; y1: number; x2: number; y2: number; cls?: string }) => (
  <>
    <line className="rs-giz__line rs-giz__line--under" x1={f(x1)} y1={f(y1)} x2={f(x2)} y2={f(y2)} />
    <line className={`rs-giz__line ${cls}`} x1={f(x1)} y1={f(y1)} x2={f(x2)} y2={f(y2)} />
  </>
);
const Ring = ({ r, cls = '' }: { r: number; cls?: string }) => (
  <>
    <circle className="rs-giz__line rs-giz__line--under" r={r} />
    <circle className={`rs-giz__line ${cls}`} r={r} />
  </>
);

/* ------------------------------- Move ------------------------------------ */

export interface ArrowGeom {
  axis: GizmoAxis;
  /** Unit direction on screen (px, y down). */
  dir: [number, number];
  /** How much of its length the axis shows (1 = in the picture plane). */
  frac: number;
  /** An axis that points at you: no arrow, a dot instead. */
  usable: boolean;
}

export const ARROW_LEN = 64;
export const ARROW_LEN_TOUCH = 76;
const HEAD = 9;

/**
 * Move: an arrow per axis (drag = slide along that axis only), a small ring in the middle (drag = slide in the picture plane),
 * and the whole object body as a bigger invisible target that also moves it. An axis that points at you is a dot instead.
 */
export function MoveShape({ b, R, arrows, wired }: { b: ShapeBase; R: number; arrows: ArrowGeom[]; wired?: boolean }) {
  const { cx, cy, coarse } = b;
  const base = coarse ? ARROW_LEN_TOUCH : ARROW_LEN;
  // the axis that points most at the camera gets the dot
  const dotAxis = arrows.filter((a) => !a.usable).sort((p, q) => p.frac - q.frac)[0] ?? null;
  const off = coarse ? 24 : 18;
  return (
    <g transform={`translate(${f(cx)} ${f(cy)})`}>
      <H b={b} id="body" cls="rs-giz__h--move" wired={wired}>
        <title>Drag to move the object. Alt + mouse wheel: push away or pull closer.</title>
        <circle className="rs-giz__hit" r={Math.max(R, 22)} />
      </H>
      {arrows.map((a) => {
        if (!a.usable) return null;
        const len = base * Math.max(0.45, a.frac);
        const [dx, dy] = a.dir;
        const [px, py] = [-dy, dx];
        const [tx, ty] = [dx * len, dy * len];
        const [bx, by] = [dx * (len - HEAD), dy * (len - HEAD)];
        const head = `${f(tx)},${f(ty)} ${f(bx + px * 3.5)},${f(by + py * 3.5)} ${f(bx - px * 3.5)},${f(by - py * 3.5)}`;
        return (
          <H key={a.axis} b={b} id={`move-${a.axis}`} cls={`rs-giz__ax rs-giz__ax--${a.axis}`} wired={wired}>
            <title>{`Drag to move along ${a.axis.toUpperCase()} only`}</title>
            <line className="rs-giz__hitline" x1={f(dx * 10)} y1={f(dy * 10)} x2={f(tx)} y2={f(ty)} strokeWidth={hitLine(coarse)} />
            <Ln x1={dx * 7} y1={dy * 7} x2={bx} y2={by} />
            <polygon className="rs-giz__head rs-giz__head--under" points={head} />
            <polygon className="rs-giz__head" points={head} />
          </H>
        );
      })}
      {dotAxis && (
        <H b={b} id="depth" cls={`rs-giz__ax rs-giz__ax--${dotAxis.axis}`} wired={wired}>
          <title>{`Drag up or down to move along ${dotAxis.axis.toUpperCase()} (towards / away from you)`}</title>
          <circle className="rs-giz__hit" cx={off} cy={off} r={hitKnob(coarse)} />
          <circle className="rs-giz__line rs-giz__line--under" cx={off} cy={off} r={8} />
          <circle className="rs-giz__line rs-giz__line--soft" cx={off} cy={off} r={8} />
          <circle className="rs-giz__dotfill" cx={off} cy={off} r={5} />
        </H>
      )}
      <H b={b} id="move" cls="rs-giz__h--centre" wired={wired}>
        <title>Drag to move the object in the picture. Alt + mouse wheel: push away or pull closer.</title>
        <circle className="rs-giz__hit" r={coarse ? 20 : 12} />
        <Ring r={6} />
      </H>
    </g>
  );
}

/* ------------------------------ Rotate ----------------------------------- */

/** The path of one run of ring points that are all in front (or all behind). Runs share their end points so there are no gaps. */
function ringPath(pts: { x: number; y: number; front: boolean }[], R: number, front: boolean): string {
  let d = '';
  let open = false;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const at = `${f(p.x * R)} ${f(p.y * R)}`;
    if (p.front === front) {
      if (!open) {
        const q = pts[i - 1];
        d += `M${q ? `${f(q.x * R)} ${f(q.y * R)}L` : ''}${at}`;
        open = true;
      } else d += `L${at}`;
    } else if (open) {
      d += `L${at}`;
      open = false;
    }
  }
  return d;
}

export const ROLL_GAP = 14;

/**
 * Rotate: three thin rings, one per Rotate X / Y / Z value (drag one = turn about that axis only, the half behind the object is faint),
 * a white outer ring (drag = roll about the line of sight) and the whole object body as the free trackball.
 */
export function RotateShape({ b, R, lens, normals, wired, lockLabel }: { b: ShapeBase; R: number; lens: Pick<Lens, 'right' | 'up' | 'fwd'>; normals: [V3, V3, V3]; wired?: boolean; lockLabel?: string | null }) {
  const { cx, cy, coarse } = b;
  const gap = coarse ? 24 : ROLL_GAP;
  const w = coarse ? 30 : 14;
  return (
    <g transform={`translate(${f(cx)} ${f(cy)})`}>
      <H b={b} id="ball" cls="rs-giz__h--ball" wired={wired}>
        <title>{lockLabel ? `Drag round the object to turn it about the ${lockLabel} axis only.` : 'Drag to turn the object: the side facing you follows the pointer.'}</title>
        <circle className="rs-giz__hit" r={R} />
      </H>
      <H b={b} id="roll" cls="rs-giz__h--roll" wired={wired}>
        <title>Drag round the ring to roll the object (turn it about the line of sight).</title>
        <circle className="rs-giz__hitring" r={R + gap} strokeWidth={coarse ? 44 : 16} />
        <Ring r={R + gap} />
      </H>
      {AX.map((a, i) => {
        const pts = ringPoints(lens, normals[i]);
        const front = ringPath(pts, R, true);
        const back = ringPath(pts, R, false);
        const edge = ringOpenness(lens, normals[i]) < 0.25;
        return (
          <H key={a} b={b} id={`turn-${a}`} cls={`rs-giz__ax rs-giz__ax--${a}`} wired={wired}>
            <title>{`Drag round to turn about ${a.toUpperCase()} only`}</title>
            <path className="rs-giz__hitline" d={`${front}${back}`} strokeWidth={edge ? hitLine(coarse) : w} />
            {back && (
              <g className="rs-giz__back">
                <path className="rs-giz__line rs-giz__line--under" d={back} />
                <path className="rs-giz__line" d={back} />
              </g>
            )}
            {front && (
              <>
                <path className="rs-giz__line rs-giz__line--under" d={front} />
                <path className="rs-giz__line" d={front} />
              </>
            )}
          </H>
        );
      })}
    </g>
  );
}

/* ------------------------------- Scale ----------------------------------- */

export const SCALE_CORNERS: { id: Id; sx: number; sy: number }[] = [
  { id: 'size', sx: 1, sy: 1 },
  { id: 'size-2', sx: 1, sy: -1 },
  { id: 'size-3', sx: -1, sy: -1 },
  { id: 'size-4', sx: -1, sy: 1 },
];

/**
 * Scale: a thin circle with four small squares on its diagonals; drag a square (or the circle) away from the centre to make it larger.
 * With `axes` (the object's own X / Y / Z on screen) there is also a coloured handle per axis that stretches along that one axis only.
 * `only` = the axis lock: the one handle that shows, and what the squares and the circle then change.
 */
export function ScaleShape({ b, R, wired, bounds, axes, only, wiredAxes }: { b: ShapeBase; R: number; wired?: boolean; bounds?: { w: number; h: number }; axes?: ArrowGeom[]; only?: GizmoAxis | null; wiredAxes?: ReadonlySet<GizmoAxis> }) {
  const { cx, cy, coarse } = b;
  const d = R * Math.SQRT1_2;
  const half = hitKnob(coarse);
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const how = only ? `Drag away from the object to make it longer along ${only.toUpperCase()} only, towards it to make it shorter.` : 'Drag away from the object to make it larger, towards it to make it smaller.';
  return (
    <g>
      <g transform={`translate(${f(cx)} ${f(cy)})`}>
        <H b={b} id="size-ring" cls="rs-giz__h--size" wired={wired}>
          <title>{how}</title>
          <circle className="rs-giz__hitring" r={R} strokeWidth={hitLine(coarse)} />
          <Ring r={R} />
        </H>
      </g>
      {SCALE_CORNERS.map((c) => {
        const x = bounds ? clamp(cx + c.sx * d, half, bounds.w - half) : cx + c.sx * d;
        const y = bounds ? clamp(cy + c.sy * d, half, bounds.h - half) : cy + c.sy * d;
        return (
          <g key={c.id} transform={`translate(${f(x)} ${f(y)})`}>
            <H b={b} id={c.id} cls="rs-giz__h--size" wired={wired}>
              <title>{how}</title>
              <circle className="rs-giz__hit" r={half} />
              <rect className="rs-giz__knob" x={-3.5} y={-3.5} width={7} height={7} />
            </H>
          </g>
        );
      })}
      {axes?.filter((a) => a.usable && (!only || only === a.axis)).map((a) => {
        // just outside the circle, kept inside the picture
        const len = R + (coarse ? 36 : 28);
        const x = bounds ? clamp(cx + a.dir[0] * len, half, bounds.w - half) : cx + a.dir[0] * len;
        const y = bounds ? clamp(cy + a.dir[1] * len, half, bounds.h - half) : cy + a.dir[1] * len;
        const name = a.axis.toUpperCase();
        return (
          <H key={a.axis} b={b} id={`stretch-${a.axis}`} cls={`rs-giz__ax rs-giz__ax--${a.axis}`} wired={wired || wiredAxes?.has(a.axis)}>
            <title>{`Drag to scale along ${name} only`}</title>
            <Ln x1={cx} y1={cy} x2={x} y2={y} />
            <g transform={`translate(${f(x)} ${f(y)})`}>
              <circle className="rs-giz__hit" r={half} />
              <rect className="rs-giz__knob" x={-5} y={-5} width={10} height={10} />
              <text className="rs-giz__label" x={a.dir[0] * 14} y={a.dir[1] * 14 + 4} textAnchor="middle">{name}</text>
            </g>
          </H>
        );
      })}
    </g>
  );
}

/* ------------------------------- Pivot ----------------------------------- */

/** Pivot: a small ring with a cross-hair where the object turns around; a thin dashed line and a dot show where its middle is. */
export function PivotShape({ b, mid, wired }: { b: ShapeBase; mid: { x: number; y: number } | null; wired?: boolean }) {
  const { cx, cy, coarse } = b;
  return (
    <g>
      {mid && (
        <g transform={`translate(${f(mid.x)} ${f(mid.y)})`} pointerEvents="none">
          <Ln x1={0} y1={0} x2={cx - mid.x} y2={cy - mid.y} cls="rs-giz__line--dash" />
          <circle className="rs-giz__dot" r={2.5} />
        </g>
      )}
      <g transform={`translate(${f(cx)} ${f(cy)})`}>
        <H b={b} id="pivot" cls="rs-giz__h--pivot" wired={wired}>
          <title>Drag to move the pivot, the point the object turns around. The object stays where it is.</title>
          <circle className="rs-giz__hit" r={hitKnob(coarse) + 4} />
          <Ring r={6} />
          <path className="rs-giz__glyph rs-giz__glyph--under" d="M-11 0h22 M0 -11v22" />
          <path className="rs-giz__glyph" d="M-11 0h22 M0 -11v22" />
        </H>
      </g>
    </g>
  );
}
