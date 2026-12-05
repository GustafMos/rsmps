import { defineNode } from '../../define';
import { planExport, DEFAULT_SETTINGS, type ExportSettings } from '../../lib/terrain-export';
import { terrainPreview } from '../../lib/terrain';

/**
 * Export Terrain: saves the land as files for other programs (height map, 3D model, colour picture, splat map). Nothing is made while you
 * edit: the files are made when you press "Save files" in the inspector (or the node's context menu). The work is in
 * lib/terrain-export.ts (writers) and lib/terrain-export-run.ts (tiles and GPU readback); the buttons are in ui/inspector/ExportTerrainPanel.tsx.
 */
export const exportSettingsOf = (p: Record<string, unknown>): ExportSettings => ({
  target: (p.target as ExportSettings['target']) ?? DEFAULT_SETTINGS.target,
  size: (p.size as ExportSettings['size']) ?? DEFAULT_SETTINGS.size,
  heightFile: (p.heightFile as ExportSettings['heightFile']) ?? DEFAULT_SETTINGS.heightFile,
  model: (p.model as ExportSettings['model']) ?? DEFAULT_SETTINGS.model,
  modelDetail: (p.modelDetail as ExportSettings['modelDetail']) ?? DEFAULT_SETTINGS.modelDetail,
  tiles: Number(p.tiles) || 1,
  widthMetres: Number(p.widthMetres) || DEFAULT_SETTINGS.widthMetres,
  heightMetres: Number(p.heightMetres) || DEFAULT_SETTINGS.heightMetres,
});

export default defineNode({
  id: 'terrain-export',
  title: 'Export Terrain',
  category: 'terrain',
  description:
    'Saves the land as files for other programs: a clean 16-bit height map, a 3D model, a colour picture and a splat map, in one .zip. Can cut the land into tiles that join exactly. Pick what you use it for, then press Save files in the inspector.',
  guide: {
    does: 'Turns the land into files for Blender, Unreal, Unity, Godot or any other program: a 16-bit height map (PNG, RAW or EXR), a 3D model (.glb or .obj), the colour picture and the splat map. The viewer shows the land from above with the tile lines drawn on it.',
    steps: [
      'Wire a terrain into Terrain. The viewer shows the land from above, and the node says what it will save.',
      'Under For, pick the program you are saving for. It sets the sizes and the numbers in the readme.',
      'Pick Size and the Height map file. Add a 3D model if you want one. Tiles cuts a big land into pieces that join exactly.',
      'Open the inspector and press Save files. You get one .zip with the files and a readme.txt that tells you the numbers to type into the other program (the real height and width).',
      'Optional: wire a picture into Colors (for example from Land Colors) and a Splat Map into Splat map. They are saved too, and the colours are put on the 3D model.',
    ],
    needs: [{ input: 'terrain', hint: 'The land to save.' }],
    seeAlso: ['terrain-splat', 'land-colors', 'terrain-height-map', 'terrain-mountains'],
  },
  keywords: ['export', 'save', 'terrain', 'height map', 'heightmap', 'png', '16-bit', 'raw', 'r16', 'exr', 'obj', 'glb', 'gltf', 'mesh', 'model', 'tiles', 'chunks', 'blender', 'unreal', 'unity', 'godot', 'game', 'landscape', 'zip', 'download', 'splat'],
  inputs: {
    terrain: { type: 'terrain', required: true, label: 'Terrain' },
    colors: { type: 'image', label: 'Colors' },
    splat: { type: 'image', label: 'Splat map' },
  },
  outputs: { preview: { type: 'image', label: 'Preview', visibleIf: () => false } },
  optionalOutputs: ['preview'],
  previewOutput: 'preview',
  defaultPins: ['target', 'size'],
  params: {
    target: {
      type: 'enum',
      default: 'other',
      label: 'For',
      hint: 'The program you save for. It picks the sizes the program accepts (Unreal 1009, 2017, 4033, 8129; Unity one more than a power of two), the units of the 3D model and the numbers in the readme.',
      options: [
        { value: 'blender', label: 'Blender' },
        { value: 'unreal', label: 'Unreal' },
        { value: 'unity', label: 'Unity' },
        { value: 'godot', label: 'Godot' },
        { value: 'other', label: 'Other' },
      ],
    },
    size: {
      type: 'enum',
      default: '2k',
      label: 'Size',
      hint: 'How many points wide and tall each file is. 1K to 8K; the exact number depends on For. A device that cannot make a size uses the biggest it can.',
      options: [
        { value: '1k', label: '1K' },
        { value: '2k', label: '2K' },
        { value: '4k', label: '4K' },
        { value: '8k', label: '8K' },
      ],
    },
    heightFile: {
      type: 'enum',
      default: 'png16',
      label: 'Height map file',
      hint: '16-bit PNG opens everywhere. RAW 16-bit (.r16) is what Unreal and Unity import. 32-bit EXR holds the height in metres.',
      options: [
        { value: 'png16', label: '16-bit PNG' },
        { value: 'r16', label: 'RAW 16-bit' },
        { value: 'exr', label: '32-bit EXR' },
        { value: 'none', label: 'None' },
      ],
    },
    model: {
      type: 'enum',
      default: 'none',
      label: '3D model',
      hint: 'Also save the land as a 3D model: .glb (one file, with the colours) or .obj.',
      options: [
        { value: 'none', label: 'None' },
        { value: 'glb', label: '.glb' },
        { value: 'obj', label: '.obj' },
      ],
    },
    modelDetail: {
      type: 'enum',
      default: 'medium',
      label: 'Model detail',
      hint: 'How many points the 3D model has. More detail is a heavier file. Past 4 million triangles the model is made simpler on its own.',
      visibleIf: (p) => p.model !== 'none',
      options: [
        { value: 'low', label: 'Low' },
        { value: 'medium', label: 'Medium' },
        { value: 'high', label: 'High' },
        { value: 'full', label: 'Full' },
      ],
    },
    tiles: {
      type: 'enum',
      default: '1',
      label: 'Tiles',
      hint: 'Cut the land into pieces, each its own file of the Size above. Touching tiles share their edge row of points, so they join exactly.',
      options: [
        { value: '1', label: 'One piece' },
        { value: '2', label: '2 x 2' },
        { value: '4', label: '4 x 4' },
        { value: '8', label: '8 x 8' },
      ],
    },
    widthMetres: { type: 'number', default: DEFAULT_SETTINGS.widthMetres, min: 10, max: 100000, step: 10, label: 'Land width', group: 'Real size', hint: 'How wide the whole land is, in metres. Used for the 3D model and written in the readme.' },
    heightMetres: { type: 'number', default: DEFAULT_SETTINGS.heightMetres, min: 1, max: 20000, step: 1, label: 'Land height', group: 'Real size', hint: 'How tall the land is from its lowest to its highest point, in metres. Used for the 3D model and written in the readme.' },
  },
  summary: (p, wired) => {
    if (wired && !wired.has('terrain')) return 'Wire a terrain in to save it';
    return planExport(exportSettingsOf(p), { hasColors: wired?.has('colors'), hasSplat: wired?.has('splat') }).summary;
  },
  render(ctx) {
    // the viewer: the land from above with the tile lines drawn on it
    const t = ctx.in.terrain;
    const tiles = Number(ctx.params.tiles) || 1;
    const base = terrainPreview(ctx, t, 768);
    const preview = ctx.gpu.pass({
      label: 'terrain-export-grid',
      size: { width: base.width, height: base.height, unit: 1 },
      textures: { base },
      uniforms: { tiles },
      wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var col = textureSampleLevel(base, smp, uv, 0.0).rgb;
  let t = max(u.tiles, 1.0);
  let cell = floor(min(uv * t, vec2f(t - 1.0)));
  // checker tint so the tiles read as separate pieces
  if (t > 1.0 && (i32(cell.x) + i32(cell.y)) % 2 == 0) { col = col * 0.88; }
  let w = 1.5 / u.size.x;
  let g = abs(fract(uv * t + 0.5) - 0.5) / t; // distance to the nearest tile line, as part of the picture
  let line = 1.0 - smoothstep(w, w * 2.0, min(g.x, g.y));
  let edge = 1.0 - smoothstep(w, w * 2.0, min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y)));
  let a = max(select(0.0, line, t > 1.0), edge);
  col = mix(col, vec3f(1.0, 0.85, 0.2), a * 0.9);
  return vec4f(col, 1.0);
}`,
    });
    return { preview };
  },
});
