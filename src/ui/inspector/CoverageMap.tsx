/** The coverage minimap of the 3D Scan node: one small square per viewing direction. Shared by the node's panel and the linked-phone panel. */

import type { RoomReport } from '../../engine/lib/scan-room';

const CELL = 7;
const COLORS = ['#555a63', '#d33b3b', '#e0a43a', '#35c25a'];

/** The azimuth x elevation map: one small square per viewing direction, red = no photo, green = covered, grey = cannot be reached. */
export function CoverageMap({ grid, counts, reachable }: { grid: { az: number; el: number }; counts: number[]; reachable: boolean[] }) {
  const w = grid.az * CELL;
  const h = grid.el * CELL;
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Coverage map: around the object across, low to high up" style={{ display: 'block', maxWidth: '100%' }}>
      {counts.map((n, i) => {
        const col = i % grid.az;
        const row = Math.floor(i / grid.az);
        const kind = !reachable[i] ? 0 : n === 0 ? 1 : n === 1 ? 2 : 3;
        return <rect key={i} x={col * CELL + 0.5} y={(grid.el - 1 - row) * CELL + 0.5} width={CELL - 1} height={CELL - 1} fill={COLORS[kind]} />;
      })}
    </svg>
  );
}

const RING_COLORS = ['#d33b3b', '#35c25a'];

/** The room scan's map: for every spot stood at, a ring of the way round (12 parts, the first photo's side at the top) and the ceiling and floor beside it. */
export function RoomMap({ report }: { report: RoomReport }) {
  const spots = report.spots.slice(0, 8);
  const size = 76;
  const ring = (cx: number, cy: number, values: number[], r0: number, r1: number, key: string) =>
    values.map((v, k) => {
      const n = values.length;
      const a0 = (k / n) * 2 * Math.PI - Math.PI / 2 + 0.03;
      const a1 = ((k + 1) / n) * 2 * Math.PI - Math.PI / 2 - 0.03;
      const p = (a: number, r: number) => `${(cx + Math.cos(a) * r).toFixed(1)},${(cy + Math.sin(a) * r).toFixed(1)}`;
      return <path key={`${key}${k}`} d={`M${p(a0, r1)} A${r1},${r1} 0 0 1 ${p(a1, r1)} L${p(a1, r0)} A${r0},${r0} 0 0 0 ${p(a0, r0)} Z`} fill={RING_COLORS[v > 0 ? 1 : 0]} />;
    });
  return (
    <div role="img" aria-label="Room coverage map: one ring per spot, the way round, the ceiling and the floor" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
      {spots.map((s, i) => (
        <svg key={i} width={size + 40} height={size} viewBox={`0 0 ${size + 40} ${size}`} style={{ display: 'block' }}>
          {ring(size / 2, size / 2, s.level, 20, 36, 'l')}
          <text x={size / 2} y={size / 2 + 4} textAnchor="middle" fontSize="12" fill="currentColor">{i + 1}</text>
          <text x={size + 2} y={26} fontSize="9" fill="currentColor">Ceiling</text>
          {s.up.map((v, k) => <rect key={`u${k}`} x={size + 2 + k * 9} y={29} width={8} height={8} fill={RING_COLORS[v > 0 ? 1 : 0]} />)}
          <text x={size + 2} y={54} fontSize="9" fill="currentColor">Floor</text>
          {s.down.map((v, k) => <rect key={`d${k}`} x={size + 2 + k * 9} y={57} width={8} height={8} fill={RING_COLORS[v > 0 ? 1 : 0]} />)}
        </svg>
      ))}
    </div>
  );
}
