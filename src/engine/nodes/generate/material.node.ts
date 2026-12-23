import { defineNode } from '../../define';
import type { MaterialValue } from '../../types';
import { rateClock, rateTurns } from '../../lib/rate-clock';
import { bakeNormal, bakeOpacity, bakePack, bakeRelief, PHYS_PACKS, type PackName } from '../../lib/mat-bake';
import type { ImageValue } from '../../types';

const TAU = Math.PI * 2;
/** A setting of the Physical material only. */
const physical = (p: Record<string, unknown>) => p.model === 'physical';
const notPhysical = (p: Record<string, unknown>) => p.model !== 'physical';
/** Texture placed by: Fit to pieces (Texture runs along: Each piece wins over it). */
const fits = (p: Record<string, unknown>) => physical(p) && p.mapPlace === 'fit' && p.grain !== 'piece';
const WHITE: [number, number, number, number] = [1, 1, 1, 1];
const PAINT = 'A picture or mask wired here replaces the slider, pixel by pixel: black = lowest, white = highest. Physical only.';
/** Where a picture can be wired that places something on the surface: any of them shows "Texture runs along". */
const PICTURE_PINS = ['colorMap', 'normalMap', 'heightMap', 'roughnessMap', 'emissionMap', 'baseColor', 'roughness', 'metallic', 'transmission', 'coat', 'coatRoughness', 'subsurface', 'sheen', 'anisotropy', 'opacity', 'specularLevel'];

export default defineNode({
  id: 'material',
  title: 'Material',
  category: 'generate',
  description:
    'A surface look for 3D nodes: a physical surface (color, metallic, roughness, glass-like transmission, glow, and behind Advanced settings coat, sheen, thin film, subsurface and more), or a ready style: matte, clay, soft (food, skin, wax), plastic, metal, glass, toon, emissive, hologram, matcap or wireframe grid, with optional color, normal, roughness and emission pictures and an environment. In Physical, pictures or masks can also paint its sliders and give height. Wire it into the Material input of 3D Object (shapes and imported models), 3D Array, Image to 3D, SDF 3D or Material 2D (the same look on a flat picture); one Material can feed several nodes. Without it they keep their plain look.',
  keywords: ['shader', 'surface', 'physical', 'principled', 'uber shader', 'car paint', 'clear coat', 'velvet', 'fabric', 'iridescence', 'anisotropic', 'brushed', 'transmission', 'refraction', 'ior', 'pbr', 'metal', 'glass', 'toon', 'matcap', 'texture', 'look', 'plastic', 'clay', 'soft', 'subsurface', 'skin', 'wax', 'food', 'candle', 'soap', 'jelly', 'dough', 'hologram', 'wireframe', 'emissive', 'glow', 'reflection', 'height map', 'bump', 'roughness map', 'metallic map', 'per pixel', 'box projection', 'triplanar', 'uv', 'grain', '3d'],
  inputs: {
    colorMap: { type: 'image', label: 'Color map' },
    normalMap: { type: 'image', label: 'Normal map' },
    heightMap: { type: 'image', label: 'Height map' },
    roughnessMap: { type: 'image', label: 'Roughness map' },
    emissionMap: { type: 'image', label: 'Emission map' },
    matcap: { type: 'image', label: 'Matcap' },
    environment: { type: 'image', label: 'Sky picture (360°)' },
    background: { type: 'image', label: 'Background (for glass)' },
  },
  outputs: { material: { type: 'material', label: 'Material' } },
  params: {
    model: {
      type: 'enum',
      default: 'physical',
      // a node saved without a choice is from when Plastic was the first pick
      absent: 'plastic',
      label: 'Material',
      options: [
        { value: 'physical', label: 'Physical' },
        { value: 'matte', label: 'Matte' },
        { value: 'clay', label: 'Clay' },
        { value: 'soft', label: 'Soft' },
        { value: 'plastic', label: 'Plastic' },
        { value: 'metal', label: 'Metal' },
        { value: 'pbr', label: 'Custom' },
        { value: 'glass', label: 'Glass' },
        { value: 'toon', label: 'Toon' },
        { value: 'emissive', label: 'Emissive' },
        { value: 'hologram', label: 'Hologram' },
        { value: 'matcap', label: 'Matcap' },
        { value: 'wire', label: 'Wire grid' },
      ],
    },
    baseColor: { type: 'color', default: [0.9, 0.9, 0.95, 1], label: 'Color', perPixel: true, hint: 'The surface color. On SDF 3D and Image to 3D it multiplies the shapes’ / picture’s own colors; 3D Object ignores its own Color while a Material is wired. Multiplies the color map too. Wire a picture here to wrap it around the object, the same as the Color map input (which wins if both are wired).' },
    softGlow: { type: 'color', default: [1, 0.55, 0.25, 1], label: 'Glow-through color', group: 'Soft', hint: 'The warm color light takes on as it soaks into the surface: orange for dough, red for skin, yellow for wax.', visibleIf: (p) => p.model === 'soft' },
    softness: { type: 'number', default: 0.6, min: 0, max: 1, step: 0.01, label: 'Softness', group: 'Soft', hint: 'How far light spreads round the shape and soaks in. 0 = hard like matte; 1 = glowing like wax.', visibleIf: (p) => p.model === 'soft' },
    softShine: { advanced: true, type: 'number', default: 0.3, min: 0, max: 1, step: 0.01, label: 'Shine', group: 'Soft', hint: 'A soft, broad highlight. 0 = none.', visibleIf: (p) => p.model === 'soft' },
    roughness: { type: 'number', perPixel: true, default: 0.35, min: 0, max: 1, step: 0.01, label: 'Roughness', group: 'Surface', visibleIf: (p) => ['physical', 'plastic', 'metal', 'pbr', 'glass'].includes(p.model as string), hint: PAINT },
    metallic: { type: 'number', perPixel: true, default: 0, min: 0, max: 1, step: 0.01, label: 'Metallic', group: 'Surface', hint: `0 = plastic or paint, 1 = bare metal that mirrors its surroundings in its own color. ${PAINT}`, visibleIf: (p) => p.model === 'pbr' || p.model === 'physical' },
    // Plastic and Metal keep their own Metallic so that switching between them still gives a plastic (0) or a metal (1) look.
    plasticMetallic: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Metal look', group: 'Surface', hint: '0 = plastic. Drag up to make it more and more like metal.', visibleIf: (p) => p.model === 'plastic' },
    metalMetallic: { type: 'number', default: 1, min: 0, max: 1, step: 0.01, label: 'Metalness', group: 'Surface', hint: '1 = bare metal. Drag down for painted or coated metal.', visibleIf: (p) => p.model === 'metal' },
    specular: { advanced: true, type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Specular', group: 'Surface', visibleIf: (p) => ['plastic', 'metal', 'pbr', 'glass', 'toon'].includes(p.model as string) },
    opacity: { type: 'number', perPixel: true, default: 1, min: 0, max: 1, step: 0.01, label: 'Opacity', group: 'Surface', hint: `Glass: 1 = the most opaque glass; the edges are always more opaque. ${PAINT}`, visibleIf: (p) => p.model !== 'physical' || p.advanced === true },
    transmission: { type: 'number', perPixel: true, default: 0, min: 0, max: 1, step: 0.01, label: 'Transmission', group: 'Transmission', hint: `0 = solid, 1 = clear like glass or water: what is behind shows through, bent by the IOR and blurred by Roughness. Color tints it. ${PAINT}`, visibleIf: physical },
    emissionColor: { advanced: true, type: 'color', default: [1, 0.8, 0.4, 1], label: 'Emission color', group: 'Glow' },
    emissionStrength: { type: 'number', default: 0, min: 0, max: 4, step: 0.01, softMax: 3, label: 'Emission', group: 'Glow', hint: 'Light the surface gives off. Emissive material: 0.4 plus this.' },
    rimColor: { advanced: true, type: 'color', default: [0.7, 0.9, 1, 1], label: 'Rim color', group: 'Glow', visibleIf: notPhysical },
    rimStrength: { advanced: true, type: 'number', default: 0, min: 0, max: 2, step: 0.01, label: 'Rim / fresnel', group: 'Glow', hint: 'Light on the edges facing away from the viewer. Hologram: the glow.', visibleIf: notPhysical },
    rimPower: { advanced: true, type: 'number', default: 3, min: 0.5, max: 8, step: 0.1, label: 'Rim width', group: 'Glow', hint: 'Higher = thinner rim.', visibleIf: notPhysical },
    toonBands: { type: 'number', default: 3, min: 2, max: 8, step: 1, integer: true, label: 'Toon bands', group: 'Toon', visibleIf: (p) => p.model === 'toon' },
    outline: { advanced: true, type: 'number', default: 0.25, min: 0, max: 0.7, step: 0.01, label: 'Outline width', group: 'Toon', hint: 'Dark edge where the surface turns away from the viewer.', visibleIf: (p) => p.model === 'toon' },
    scanLines: { advanced: true, type: 'number', default: 10, min: 2, max: 200, step: 1, softMax: 60, label: 'Scanlines per unit', group: 'Hologram', visibleIf: (p) => p.model === 'hologram' },
    holoCycles: { advanced: true, type: 'number', default: 0, min: 0, max: 8, step: 1, integer: true, unit: 'cycles', label: 'Scan motion', group: 'Hologram', hint: '0 = still. Per loop it is whole cycles, so it loops exactly; or per second.', visibleIf: (p) => p.model === 'hologram' },
    wireScale: { advanced: true, type: 'number', default: 5, min: 1, max: 40, step: 0.5, softMax: 30, label: 'Cells per unit', group: 'Wire', visibleIf: (p) => p.model === 'wire' },
    wireWidth: { advanced: true, type: 'number', default: 0.08, min: 0.005, max: 0.3, step: 0.005, label: 'Line width', group: 'Wire', visibleIf: (p) => p.model === 'wire' },
    refraction: { type: 'number', default: 0.12, min: 0, max: 0.6, step: 0.005, label: 'Refraction', group: 'Glass', visibleIf: (p) => p.model === 'glass' },
    seeThrough: { advanced: true, type: 'bool', default: true, absent: false, label: 'See-through', group: 'Glass', hint: 'In a 3D Scene, what stands behind the glass shows through it, blurred by Roughness. Raytraced glass always does. Off: it only mirrors and bends the sky.', visibleIf: (p) => p.model === 'glass' },
    skyTop: { advanced: true, type: 'color', default: [0.55, 0.7, 0.95, 1], label: 'Sky top', group: 'Environment', hint: 'Used for reflections and ambient light when no Environment picture is wired.' },
    skyHorizon: { advanced: true, type: 'color', default: [0.85, 0.88, 0.92, 1], label: 'Sky horizon', group: 'Environment' },
    skyBottom: { advanced: true, type: 'color', default: [0.25, 0.22, 0.2, 1], label: 'Sky ground', group: 'Environment' },
    envAmbient: { advanced: true, type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Env ambient', group: 'Environment', hint: 'Tints the ambient light with the sky or environment picture.', visibleIf: notPhysical },
    ior: { advanced: true, type: 'number', default: 1.5, min: 1, max: 3, step: 0.01, label: 'IOR', aka: ['index of refraction'], group: 'Specular', hint: 'How strongly the surface bends and mirrors light. Water 1.33, plastic 1.46, glass 1.5, gem 2.4.', visibleIf: physical },
    specularLevel: { advanced: true, type: 'number', perPixel: true, default: 0.5, min: 0, max: 1, step: 0.01, label: 'Specular level', group: 'Specular', hint: `0.5 = what the IOR says, 0 = no highlight, 1 = twice as much. ${PAINT}`, visibleIf: physical },
    specularTint: { advanced: true, type: 'color', default: WHITE, label: 'Specular tint', group: 'Specular', hint: 'Colors the highlight. On metal: the color toward the edges.', visibleIf: physical },
    anisotropy: { advanced: true, type: 'number', perPixel: true, default: 0, min: 0, max: 1, step: 0.01, label: 'Anisotropy', aka: ['brushed'], group: 'Specular', hint: `Stretches the highlight as on brushed metal. Needs some Roughness. ${PAINT}`, visibleIf: physical },
    anisotropyAngle: { advanced: true, type: 'number', default: 0, min: 0, max: 360, step: 1, unit: 'deg', label: 'Anisotropy angle', group: 'Specular', hint: 'Turns the brush direction.', visibleIf: physical },
    absorbColor: { advanced: true, type: 'color', default: WHITE, label: 'Absorption color', group: 'Transmission', hint: 'The color white light has turned into after crossing Absorption depth of this material: thick parts are deeper in color.', visibleIf: physical },
    absorbDepth: { advanced: true, type: 'number', default: 1, min: 0.001, max: 10, step: 0.001, softMax: 4, label: 'Absorption depth', group: 'Transmission', hint: 'In scene units. Smaller = color builds up sooner.', visibleIf: physical },
    subsurface: { advanced: true, type: 'number', perPixel: true, default: 0, min: 0, max: 1, step: 0.01, label: 'Subsurface', aka: ['subsurface scattering'], group: 'Subsurface', hint: `Light soaks into the surface and comes out nearby: skin, wax, marble, leaves. ${PAINT}`, visibleIf: physical },
    subsurfaceRadius: { advanced: true, type: 'color', default: [1, 0.35, 0.2, 1], label: 'Scatter radius', group: 'Subsurface', hint: 'How far each of red, green and blue travels inside (brighter = farther).', visibleIf: physical },
    subsurfaceScale: { advanced: true, type: 'number', default: 0.1, min: 0, max: 2, step: 0.005, softMax: 0.5, label: 'Subsurface scale', group: 'Subsurface', hint: 'The scatter radius in scene units.', visibleIf: physical },
    coat: { advanced: true, type: 'number', perPixel: true, default: 0, min: 0, max: 1, step: 0.01, label: 'Coat', aka: ['clear coat', 'varnish'], group: 'Coat', hint: `A clear glossy layer on top: car paint, lacquered wood. ${PAINT}`, visibleIf: physical },
    coatRoughness: { advanced: true, type: 'number', perPixel: true, default: 0.05, min: 0, max: 1, step: 0.01, label: 'Coat roughness', group: 'Coat', visibleIf: physical, hint: PAINT },
    coatIor: { advanced: true, type: 'number', default: 1.5, min: 1, max: 3, step: 0.01, label: 'Coat IOR', group: 'Coat', visibleIf: physical },
    coatTint: { advanced: true, type: 'color', default: WHITE, label: 'Coat tint', group: 'Coat', visibleIf: physical },
    sheen: { advanced: true, type: 'number', perPixel: true, default: 0, min: 0, max: 1, step: 0.01, label: 'Sheen', aka: ['velvet', 'fuzz'], group: 'Sheen', hint: `A soft glow toward the edges, as on velvet and other fabric. ${PAINT}`, visibleIf: physical },
    sheenRoughness: { advanced: true, type: 'number', default: 0.3, min: 0, max: 1, step: 0.01, label: 'Sheen roughness', group: 'Sheen', visibleIf: physical },
    sheenTint: { advanced: true, type: 'color', default: WHITE, label: 'Sheen tint', group: 'Sheen', visibleIf: physical },
    filmThickness: { advanced: true, type: 'number', default: 0, min: 0, max: 1500, step: 1, softMax: 900, label: 'Film thickness', aka: ['iridescence'], group: 'Thin film', hint: 'In nanometres; 0 = none. Soap bubble and oil colors: 200 to 800.', visibleIf: physical },
    filmIor: { advanced: true, type: 'number', default: 1.33, min: 1, max: 3, step: 0.01, label: 'Film IOR', group: 'Thin film', visibleIf: physical },
    mapScale: { advanced: true, type: 'number', default: 0.5, min: 0.02, max: 100, softMax: 8, step: 0.01, label: 'Texture scale', group: 'Maps', hint: 'Copies per scene unit: 2 = one copy every 0.5 units.' },
    mapOffsetX: { advanced: true, type: 'number', default: 0, min: -2, max: 2, step: 0.01, label: 'Texture offset X', group: 'Maps' },
    mapOffsetY: { advanced: true, type: 'number', default: 0, min: -2, max: 2, step: 0.01, label: 'Texture offset Y', group: 'Maps' },
    triplanar: { advanced: true, type: 'bool', default: true, label: 'Triplanar mapping', group: 'Maps', hint: 'Project the pictures from three sides: right for shapes without UV coordinates (SDF, extrusions). Off = projected from the front only.', visibleIf: notPhysical },
    grain: { type: 'enum', default: 'x', wire: 'rare', label: 'Texture runs along', aka: ['grain', 'grain direction', 'rotate texture', 'along the grain', 'wood direction', 'follow shape'], group: 'Maps', hint: "Which way the picture's left-to-right runs (wood grain, brush marks): along an axis of the object. Each piece: along the longest side of every separate piece, for things built of boards and beams.", options: [{ value: 'x', label: 'X' }, { value: 'y', label: 'Y' }, { value: 'z', label: 'Z' }, { value: 'piece', label: 'Each piece' }], visibleIf: (p) => physical(p) && !fits(p), showWhenWired: PICTURE_PINS },
    mapFrame: { advanced: true, type: 'enum', default: 'scene', label: 'Texture size from', group: 'Maps', hint: "Scene: the picture keeps its real size (1 copy every 1 / Texture scale units) however big the object is. Object: it grows with the object.", options: [{ value: 'scene', label: 'Scene' }, { value: 'object', label: 'Object' }], visibleIf: physical },
    mapPlace: { advanced: true, type: 'enum', default: 'wrap', absent: 'box', label: 'Texture placed by', aka: ['triplanar', 'box mapping', 'uv mapping', 'projection', 'wrap around', 'corners', 'brickwork', 'masonry', 'whole bricks'], group: 'Maps', hint: "Wrapped box: the pictures run round the corners of the upright sides. Box: each side on its own. Fit to pieces (brick and stone): every separate piece is laid on its own, whole courses from bottom to top, the bricks turning its corners. Model UVs: the model's own layout (Box where it has none). Front: from the front only.", options: [{ value: 'wrap', label: 'Wrapped box' }, { value: 'box', label: 'Box' }, { value: 'fit', label: 'Fit to pieces' }, { value: 'uv', label: 'Model UVs' }, { value: 'front', label: 'Front' }], visibleIf: (p) => physical(p) && p.grain !== 'piece' },
    tilesAcross: { advanced: true, type: 'number', default: 4, absent: 1, min: 1, max: 256, softMax: 16, step: 1, integer: true, label: 'Tiles across', aka: ['bricks across'], group: 'Maps', hint: 'How many bricks (or stones) one copy of the picture holds side by side: Texture Tiles’ Columns.', visibleIf: fits },
    tilesUp: { advanced: true, type: 'number', default: 8, absent: 1, min: 1, max: 256, softMax: 32, step: 1, integer: true, label: 'Tiles up', aka: ['courses', 'rows'], group: 'Maps', hint: 'How many courses (rows) one copy of the picture holds: Texture Tiles’ Rows.', visibleIf: fits },
    mapTurn: { advanced: true, type: 'number', default: 0, min: 0, max: 360, step: 1, unit: 'deg', label: 'Texture turn', group: 'Maps', visibleIf: (p) => physical(p) && !fits(p) },
    bumpHeight: { type: 'number', default: 0.01, min: 0, max: 0.2, step: 0.001, label: 'Bump height', aka: ['bump strength', 'displacement'], group: 'Maps', hint: 'How far the white parts of the Height map stand above the black ones, in scene units. Height does says whether this only shades or moves the surface.', visibleIf: physical, showWhenWired: 'heightMap' },
    reliefScale: { advanced: true, type: 'number', default: 1, absent: 1, min: 0, max: 1000, softMax: 4, step: 0.01, label: 'Relief scale', group: 'Maps', hint: 'Multiplies Bump height and Height level. 2 = twice as deep, for pictures shown twice as big.', visibleIf: physical, showWhenWired: 'heightMap' },
    heightMode: { type: 'enum', default: 'bump', label: 'Height does', aka: ['displacement', 'true displacement', 'subdivision', 'relief'], group: 'Maps', hint: 'Bump only shades. Displacement moves the surface in a 3D Scene, so the outline and shadows follow. Both adds fine bump on top.', options: [{ value: 'bump', label: 'Bump' }, { value: 'displace', label: 'Displacement' }, { value: 'both', label: 'Both' }], visibleIf: physical, showWhenWired: 'heightMap' },
    heightLevel: { advanced: true, type: 'number', default: 0, min: -0.2, max: 0.2, step: 0.001, label: 'Height level', group: 'Maps', hint: 'Where mid grey sits, in scene units: 0 = on the shape, lower sinks the whole relief into it.', visibleIf: (p) => physical(p) && p.heightMode !== 'bump', showWhenWired: 'heightMap' },
    reliefSlope: { advanced: true, type: 'number', default: 56, min: 30, max: 85, step: 1, unit: 'deg', label: 'Steepest slope', aka: ['cliff', 'sharp edges'], group: 'Maps', hint: 'How steep the sides of the moved surface may be. Higher = crisper steps, but the pictures stretch more on the sides.', visibleIf: (p) => physical(p) && p.heightMode !== 'bump', showWhenWired: 'heightMap' },
    edgeRound: { advanced: true, type: 'number', default: 0, absent: 0, min: 0, max: 0.1, step: 0.001, label: 'Worn edges', aka: ['round edges', 'bevel', 'chipped corners'], group: 'Maps', hint: 'Rounds and chips the sharp outer edges of a moved surface, as on old brick or stone. 0 = square edges.', visibleIf: (p) => physical(p) && p.heightMode !== 'bump', showWhenWired: 'heightMap' },
    normalStrength: { advanced: true, type: 'number', default: 1, min: 0, max: 3, step: 0.01, label: 'Normal strength', group: 'Maps' },
  },
  guide: {
    does: 'Gives a 3D object a surface look. Physical covers plastic, metal, glass, paint, fabric and skin with a few sliders; the other kinds are ready styles such as Toon, Hologram or Soft (food, wax, jelly).',
    steps: [
      'Wire the Material output into the Material input of a 3D Object (or 3D Array, SDF 3D, Image to 3D).',
      'Set Color, then Metallic (bare metal or not) and Roughness (mirror to matte). Transmission turns it into glass.',
      'Physical: wire a picture or mask (Voronoi, Noise) into Roughness, Metallic or Height map. Height does = Displacement makes the height real in a 3D Scene.',
      'Tick Advanced settings for varnish, fabric glow, soap bubble colors and light that soaks in. A Sky in the 3D Scene gives the surface something to reflect.',
    ],
    needs: [],
    seeAlso: ['object-3d', 'scene-3d'],
  },
  summary: (p) => `${p.model}${p.model === 'hologram' && p.holoCycles ? ' · animated' : ''}`,
  render(ctx) {
    const p = ctx.params;
    const m = p.model;
    const phys = m === 'physical';
    // the pictures wired into number settings; only Physical reads them
    const painted: Record<string, ImageValue> = phys ? (ctx.numberMaps ?? {}) : {};
    // every one of those settings runs 0..1 (its min to its max)
    const range = (): [number, number] => [0, 1];
    const lighting = m === 'soft' || m === 'matte' || m === 'clay' || m === 'plastic' || m === 'metal' || m === 'pbr' || m === 'glass' || m === 'toon';
    const model: MaterialValue['model'] = m === 'soft' ? 'soft' : m === 'matte' || m === 'clay' ? 'lambert' : m === 'plastic' || m === 'metal' || m === 'pbr' ? 'pbr' : (m as MaterialValue['model']);
    const metal = phys ? p.metallic : m === 'metal' ? p.metalMetallic : m === 'plastic' ? p.plasticMetallic : p.metallic;
    const rough = m === 'metal' ? Math.max(0.05, p.roughness) : p.roughness;
    const spec = phys ? p.specularLevel : m === 'matte' || m === 'clay' ? 0 : p.specular;
    const turns = m === 'hologram' && p.holoCycles > 0 ? rateTurns(rateClock(ctx.time, p, 'holoCycles')) : 0;
    const emit = m === 'emissive' ? 0.4 + p.emissionStrength : p.emissionStrength;
    const alphaBase = m === 'glass' ? Math.max(0.02, p.opacity * 0.3) : p.opacity;
    const rgb = (c: readonly number[]): [number, number, number] => [c[0], c[1], c[2]];
    // ---- Physical: pictures get mips, painted settings and the height picture are baked
    let colorMap = ctx.in.colorMap ?? ctx.colorMaps?.baseColor ?? null;
    let normalMap = ctx.in.normalMap;
    let roughnessMap = ctx.in.roughnessMap;
    let emissionMap = ctx.in.emissionMap;
    const packs: Partial<Record<PackName, ImageValue>> = {};
    let height: ImageValue | null = null;
    let relief: ImageValue | null = null;
    const mode = phys && ctx.in.heightMap && p.heightMode !== 'bump' ? (p.heightMode as 'displace' | 'both') : null;
    if (phys) {
      const heightMap = ctx.in.heightMap;
      if (heightMap) height = ctx.gpu.mipped(heightMap); // for Mix Material's blend by height
      for (const [name, keys] of Object.entries(PHYS_PACKS) as [PackName, readonly string[]][]) {
        if (!keys.some((k) => painted[k])) continue;
        packs[name] = bakePack(ctx.gpu, keys, painted, p as unknown as Record<string, number>, range);
      }
      // (the helpers give back pooled pictures: they live with the node's result)
      if (painted.opacity) colorMap = bakeOpacity(ctx.gpu, colorMap, painted.opacity, range());
      else if (colorMap) colorMap = ctx.gpu.mipped(colorMap);
      // with Displacement alone the height is in the mesh, not in the shading
      const bumped = mode === 'displace' ? null : heightMap;
      if (normalMap || bumped) normalMap = bakeNormal(ctx.gpu, normalMap, bumped, p.bumpHeight * p.reliefScale, 1 / p.mapScale);
      if (mode) relief = bakeRelief(ctx.gpu, heightMap!, p.bumpHeight * p.reliefScale, p.heightLevel * p.reliefScale);
      // a picture on the Roughness pin wins over the Roughness map input
      roughnessMap = roughnessMap && !painted.roughness ? ctx.gpu.mipped(roughnessMap) : null;
      if (emissionMap) emissionMap = ctx.gpu.mipped(emissionMap);
    }
    const material: MaterialValue = {
      kind: 'material',
      model,
      ...(phys
        ? {
            phys: {
              ior: p.ior, specularLevel: p.specularLevel, specularTint: rgb(p.specularTint), anisotropy: p.anisotropy, anisotropyAngle: p.anisotropyAngle,
              transmission: p.transmission, absorbColor: rgb(p.absorbColor), absorbDepth: p.absorbDepth,
              subsurface: p.subsurface, subsurfaceRadius: rgb(p.subsurfaceRadius), subsurfaceScale: p.subsurfaceScale,
              coat: p.coat, coatRoughness: p.coatRoughness, coatIor: p.coatIor, coatTint: rgb(p.coatTint),
              sheen: p.sheen, sheenRoughness: p.sheenRoughness, sheenTint: rgb(p.sheenTint),
              filmThickness: p.filmThickness, filmIor: p.filmIor,
              wired: Object.keys(painted).filter((k) => k !== 'opacity').sort(),
              mapFrame: p.mapFrame, mapPlace: p.mapPlace, mapGrain: p.grain, mapTurn: p.mapTurn,
              ...(p.mapPlace === 'fit' ? { mapTiles: [Math.max(1, Math.round(p.tilesAcross)), Math.max(1, Math.round(p.tilesUp))] as [number, number] } : {}),
              ...(mode ? { reliefMode: mode, reliefSlope: p.reliefSlope, ...(p.edgeRound ? { edgeRound: p.edgeRound * p.reliefScale } : {}), ...(ctx.inputVaries('heightMap') ? { reliefMoves: true } : {}) } : {}),
            },
          }
        : {}),
      ...(model === 'glass' && !p.seeThrough ? { solidGlass: true as const } : {}),
      flags: {
        clay: m === 'clay',
        triplanar: p.triplanar,
        emission: emit > 0 || !!ctx.in.emissionMap,
        rim: (p.rimStrength > 0 && m !== 'soft' && !phys) || m === 'hologram',
        sky: model === 'pbr' || model === 'glass' || phys,
        envAmbient: lighting && p.envAmbient > 0,
      },
      base: ctx.colorMaps?.baseColor && !ctx.in.colorMap ? [1, 1, 1] : rgb(p.baseColor),
      a: [rough, metal, spec, painted.opacity ? 1 : alphaBase],
      b: [p.emissionColor[0], p.emissionColor[1], p.emissionColor[2], emit],
      c: m === 'soft' ? [p.softGlow[0], p.softGlow[1], p.softGlow[2], 0] : [p.rimColor[0], p.rimColor[1], p.rimColor[2], m === 'hologram' ? Math.max(0.3, p.rimStrength) : p.rimStrength],
      d: [p.mapScale, p.mapOffsetX, p.mapOffsetY, TAU * turns],
      e: m === 'soft' ? [p.softness, p.softShine, 0, p.envAmbient] : [p.toonBands, p.outline, m === 'wire' ? p.wireScale : p.scanLines, p.envAmbient],
      f: [p.rimPower, m === 'wire' ? p.wireWidth : p.refraction, p.normalStrength, 0],
      skyTop: rgb(p.skyTop),
      skyHorizon: rgb(p.skyHorizon),
      skyBottom: rgb(p.skyBottom),
      maps: {
        colorMap,
        normalMap,
        roughnessMap,
        emissionMap,
        ...packs,
        ...(height ? { height } : {}),
        ...(relief ? { relief } : {}),
        matcap: phys ? null : ctx.in.matcap,
        environment: ctx.in.environment,
        background: ctx.in.background,
      },
    };
    return { material };
  },
});
