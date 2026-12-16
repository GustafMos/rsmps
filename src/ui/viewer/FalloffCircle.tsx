/**
 * The dashed circle that shows how far Proportional Edit reaches. Drawn inside an SVG layer; centre and radius are in the SVG's own pixels
 * (screen pixels). Reusable by every editor that pulls neighbours along (Mesh Warp, the 3D editor, masks, paths, curves).
 */
export function FalloffCircle({ cx, cy, r }: { cx: number; cy: number; r: number }) {
  return <circle className="rs-warp__falloff" cx={cx} cy={cy} r={Math.max(0, r)} fill="none" stroke="rgba(255,255,255,0.55)" strokeWidth={1} strokeDasharray="4 4" pointerEvents="none" />;
}
