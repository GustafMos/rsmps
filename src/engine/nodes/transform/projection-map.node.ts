import { defineNode } from '../../define';
import { drawSurfaces, type SurfaceDraw } from '../../lib/warp-gpu';
import { DEFAULT_SURFACES, isPassThrough, readSurfaces, surfaceKey, surfaceLines, surfaceTriangles, type Surface } from '../../lib/projection-map';
import type { ImageValue } from '../../types';

const cache = new Map<string, Float32Array>();
const CACHE_MAX = 96;

/** The triangles of one surface, kept for the last few so a still picture costs no maths. */
function triangles(s: Surface, w: number, h: number, white: boolean): Float32Array {
  const key = surfaceKey(s, w, h, white);
  let hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  hit = surfaceTriangles(s, w, h, white);
  cache.set(key, hit);
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string);
  return hit;
}

const INPUT_PORT = (n: number) => (n === 1 ? 'image' : `image${n}`);
const usesSource = (p: Record<string, unknown>, n: number) => readSurfaces(p.surfaces).some((s) => s.source === n);

/** Lays out many surfaces of a projector's picture: each shows a slice of a source picture, warped onto its place. */
export default defineNode({
  id: 'projection-map',
  limitable: false, // no Only affect: see ONLY_AFFECT_OPTED_OUT in only-affect.test.ts
  title: 'Projection Map',
  category: 'transform',
  description: 'Lay out everything one projector lights: a list of surfaces, each showing a slice of a picture warped onto its place (a box side, a door, a wall). Drag the corners on the picture.',
  keywords: ['surfaces', 'slices', 'mapping', 'projector', 'video mapping', 'quad', 'input map', 'output map', 'stage', 'facade', 'cubes', 'projection mapping', 'corner pin', 'multiple surfaces'],
  guide: {
    does: 'Puts many surfaces into one projector picture. Each surface shows a slice of a source picture, pinned onto a quad or a bent mesh where the real surface is.',
    steps: [
      'Wire a picture into Image and select this node. The first surface covers the whole frame; tap + Surface to add more.',
      'Tap a surface to select it, then drag its corner handles onto the real surface. Drag inside it to move it all.',
      'In the settings, pick which part of the picture each surface shows with Slice, and which picture with Source.',
      'Switch on Highlight to light the selected surface in white on the wall, or Show Guides to draw every outline.',
    ],
    needs: [{ input: 'image', hint: 'Wire the picture the surfaces show.' }],
    seeAlso: ['corner-pin', 'mesh-warp', 'edge-blend', 'test-pattern'],
  },
  inputs: {
    image: { type: 'image', required: true, label: 'Image' },
    image2: { type: 'image', label: 'Image 2', visibleIf: (p) => usesSource(p, 2) },
    image3: { type: 'image', label: 'Image 3', visibleIf: (p) => usesSource(p, 3) },
    image4: { type: 'image', label: 'Image 4', visibleIf: (p) => usesSource(p, 4) },
  },
  outputs: { image: { type: 'image', label: 'Image' } },
  params: {
    surfaces: {
      type: 'json',
      default: DEFAULT_SURFACES,
      label: 'Surfaces',
      hint: 'The surfaces, drawn in order (later ones on top). Each has a slice of a source picture and a quad or mesh where it lands. Edit them on the picture and in the list instead of typing.',
    },
    selected: { type: 'string', default: '', label: 'Selected surface', advanced: true, hint: 'The surface being edited. It does not change the picture unless Highlight is on.' },
    highlight: { type: 'bool', default: false, label: 'Highlight', hint: 'Lights the selected surface in plain white with its outline, so you can find it on the wall.' },
    guides: { type: 'bool', default: false, label: 'Show Guides', hint: 'Draws the outline and a grid of every surface into the picture, the selected one brighter, so you see them on the wall while lining up.' },
    ground: {
      type: 'enum',
      default: 'transparent',
      options: [
        { value: 'transparent', label: 'Transparent' },
        { value: 'black', label: 'Black' },
      ],
      label: 'Background',
      hint: 'What the picture is where no surface is. Black is solid; Transparent lets what is behind show.',
    },
  },
  summary: (p, wired) => {
    const list = readSurfaces(p.surfaces);
    if (!list.length) return 'No surfaces: add one on the picture';
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      if (s.on && s.source > 1 && wired && !wired.has(INPUT_PORT(s.source))) return `${s.name} needs Image ${s.source}`;
    }
    const n = `${list.length} surface${list.length === 1 ? '' : 's'}`;
    return p.highlight && p.selected ? `${n} · Highlight on` : n;
  },
  render(ctx) {
    const src = ctx.in.image as ImageValue;
    const p = ctx.params;
    const list = readSurfaces(p.surfaces);
    const white = !!p.highlight;
    const sel = String(p.selected ?? '');
    if (isPassThrough(list) && !p.guides && !(white && sel === list[0].id) && p.ground !== 'black') return { image: src };
    const draws: SurfaceDraw[] = [];
    for (const s of list) {
      if (!s.on) continue;
      const pic = (ctx.in as Record<string, unknown>)[INPUT_PORT(s.source)] as ImageValue | null | undefined;
      if (!pic) continue;
      draws.push({ src: pic, tri: triangles(s, src.width, src.height, white && s.id === sel) });
    }
    let lines: Float32Array | null = null;
    if (p.guides || white) {
      const parts: Float32Array[] = [];
      for (const s of list) if (s.on && (p.guides || s.id === sel)) parts.push(surfaceLines(s, s.id === sel));
      const total = parts.reduce((n, a) => n + a.length, 0);
      lines = new Float32Array(total);
      let at = 0;
      for (const a of parts) { lines.set(a, at); at += a.length; }
    }
    return { image: drawSurfaces(ctx.gpu, src, draws, lines, p.ground === 'black' ? 'black' : 'transparent') };
  },
});
