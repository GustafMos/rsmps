import { defineNode } from '../../define';
import { applyCameraLight, cameraUniforms, checkFrame, LIGHT_FROM_CAMERA_PARAM, run3d } from '../../lib/gen-3d';
import { materialKey, materialTextures, materialUniforms } from '../../lib/gen-material';
import { TERRAIN_BASE_Y, TERRAIN_LOOKS, terrainCamera, terrainShader } from '../../lib/terrain-render';
import { waveUniforms } from '../../lib/water';
import { drawModelsInLand } from '../../lib/environment/terrain-models';
import { readTerrainGridCached } from '../../lib/environment/terrain-mesh';
import { rateClock, rateTurns } from '../../lib/rate-clock';

/**
 * Terrain 3D: draws a terrain (the black Terrain nodes) as land in the 3D scene. It reads only its inputs and its settings.
 *
 * Scene conventions (same as 3D Object and Water Surface): y up, +z away from the default camera. The tile is centred at (Move X, Move Z)
 * and its lowest ground sits at y = -1.5 + Move Y, so a default Water Surface (level -1) floods the low parts as lakes.
 * Without a Camera wired, View (Turn, Tilt, Zoom, Spin) frames the whole tile.
 */
const LOOK_OPTIONS = Object.entries(TERRAIN_LOOKS).map(([value, l]) => ({ value, label: l.label }));
const BASE_Y = TERRAIN_BASE_Y;
const rgb3 = (c: readonly number[]): [number, number, number] => [c[0], c[1], c[2]];

export default defineNode({
  id: 'terrain-3d',
  title: 'Terrain 3D',
  category: 'terrain',
  description:
    'Draws a terrain as real 3D land: a solid block of earth seen from above at an angle, with grass in the valleys, rock on steep slopes, snow on the peaks, sun shadows, haze and sky. Wire a terrain in and you see a landscape right away. Wire a Water Surface to flood the low ground, a Camera to look from anywhere, or a Material or a painted map to change how the land looks.',
  guide: {
    does: 'Draws a terrain from Mountains, Hills or any black Terrain node as a 3D landscape. A terrain wire is all it needs.',
    steps: [
      'Wire a terrain into Terrain. You see the whole landscape at once. For a game, wire the terrain through Terrain Placement first, and wire that same node into the Walker.',
      'Pick a Look: Natural, Desert, Snowy, Volcanic, or Clay for a plain grey model. Height makes the mountains taller or flatter.',
      'Turn, Tilt and Zoom walk around the land. Wire a Camera instead to look from your own viewpoint. For lakes, wire a Water Surface into Water. To paint the land yourself, wire a top-down picture into Colors from above.',
      'To stand trees or rocks on the land, wire the 3D Model output of Scatter on Terrain (or any 3D Model) into 3D Models. They are hidden behind hills and lit by the same sun.',
    ],
    seeAlso: ['terrain-place', 'scatter-terrain', 'water-surface', 'camera', 'object-3d', 'material'],
  },
  keywords: ['terrain', 'landscape', 'mountain', 'mountains', 'land', 'hills', 'valley', 'height map', 'heightmap', 'relief', 'map', 'world', 'island', 'snow', 'rock', 'grass', 'sun', 'shadow', 'haze', 'sky', '3d', 'view', 'render', 'desert', 'volcano', 'clay', 'lake', 'water'],
  inputs: {
    terrain: { type: 'terrain', label: 'Terrain', required: true },
    size: { type: 'image', label: 'Size from' },
    camera: { type: 'camera', label: 'Camera' },
    material: { type: 'material', label: 'Material' },
    colors: { type: 'image', label: 'Colors from above' },
    water: { type: 'water', label: 'Water' },
    models: { type: 'model', label: '3D Models', multi: true, addLabel: '+ add models' },
  },
  outputs: { image: { type: 'image', label: 'Image' }, depth: { type: 'image', label: 'Depth' } },
  optionalOutputs: ['depth'],
  defaultPins: ['look', 'zoom'],
  params: {
    look: { type: 'enum', default: 'natural', label: 'Look', hint: 'How the land is coloured: by height (valleys, hills, peaks) and by steepness (steep = rock). Clay is plain grey, good for judging shapes. A wired Material or Colors picture replaces it.', options: LOOK_OPTIONS },
    width: { type: 'number', default: 6, min: 0.5, max: 1000, softMax: 100, step: 0.05, scrubSpan: 20, label: 'Width', group: 'Place', hint: 'How wide the square of land is, in scene units (a default 3D Object is about 2 wide). Ignored when the terrain comes through a Terrain Placement node: set it there.' },
    height: { type: 'number', default: 1.5, min: 0, max: 200, softMax: 20, step: 0.01, scrubSpan: 6, label: 'Height', group: 'Place', hint: 'How tall the mountains are: the distance from the lowest ground to the highest peak. Up is positive.' },
    moveX: { type: 'number', default: 0, min: -500, max: 500, softMax: 50, step: 0.01, scrubSpan: 10, label: 'Move X', group: 'Place' },
    moveY: { type: 'number', default: 0, min: -20, max: 20, step: 0.01, scrubSpan: 6, label: 'Move Y', group: 'Place', hint: 'Up is positive. At 0 the lowest ground is at -1.5, so a default Water Surface (level -1) floods the low parts.' },
    moveZ: { type: 'number', default: 0, min: -500, max: 500, softMax: 50, step: 0.01, scrubSpan: 10, label: 'Move Z', group: 'Place', hint: 'Away from the camera is positive.' },
    turn: { type: 'number', default: 30, min: -180, max: 180, step: 1, scrubSpan: 360, unit: 'deg', label: 'Turn', group: 'View', hint: 'Walk around the land. 0 looks from the front. Used only when no Camera is wired.' },
    tilt: { type: 'number', default: 35, min: 3, max: 89, step: 1, scrubSpan: 90, unit: 'deg', label: 'Tilt', group: 'View', hint: 'How high you look from. 3 is level with the ground, 89 is straight down. Used only when no Camera is wired.' },
    zoom: { type: 'number', default: 1, min: 0.3, max: 6, step: 0.01, scrubSpan: 3, label: 'Size in picture', group: 'In the picture', hint: 'How big the land is in the picture. 1 fits the whole land; bigger fills more of the picture. Used only when no Camera is wired.' },
    pictureX: { type: 'number', default: 0, min: -2, max: 2, step: 0.01, scrubSpan: 2, label: 'Left / right', group: 'In the picture', hint: 'Slides the land across the picture. Positive moves it right.' },
    pictureY: { type: 'number', default: 0, min: -2, max: 2, step: 0.01, scrubSpan: 2, label: 'Up / down', group: 'In the picture', hint: 'Slides the land up or down in the picture. Positive moves it up.' },
    spin: { type: 'number', default: 0, min: -4, max: 4, step: 1, integer: true, unit: 'cycles', label: 'Spin', group: 'View', hint: 'Whole turns around the land per loop. 0 = still. Used only when no Camera is wired.' },
    lightAzimuth: { type: 'number', default: -50, min: -180, max: 180, step: 1, unit: 'deg', label: 'Sun direction', group: 'Sun', hint: 'Left to right around you. 0 = sun behind you, 180 = sun in front (the land is backlit).' },
    lightElevation: { type: 'number', default: 35, min: 1, max: 90, step: 1, unit: 'deg', label: 'Sun height', group: 'Sun', hint: 'Low sun = long shadows.' },
    shadows: { type: 'bool', default: true, label: 'Shadows', group: 'Sun', hint: 'Mountains throw shadows on the land.' },
    haze: { type: 'number', default: 0.35, min: 0, max: 1, step: 0.01, label: 'Haze', group: 'Sun', hint: 'A light mist that fades the far land into the sky.' },
    skyBehind: { type: 'bool', default: true, label: 'Sky behind', group: 'Sun', hint: 'On: draws the sky behind the land. Off: transparent around the land, so you can layer it over other pictures.' },
    ...LIGHT_FROM_CAMERA_PARAM,
    quality: {
      type: 'enum',
      default: 'normal',
      label: 'Quality',
      group: 'Quality',
      hint: 'Draft draws at half size, without soft hollows: fast on a phone. Normal smooths edges. High is the cleanest and slowest.',
      options: [
        { value: 'draft', label: 'Draft' },
        { value: 'normal', label: 'Normal' },
        { value: 'high', label: 'High' },
      ],
    },
  },
  heavy: {
    best: () => ({ quality: 'high' }),
  },
  summary: (p, wired) => {
    if (wired && !wired.has('terrain')) return 'Wire a terrain in to see the land';
    const look = TERRAIN_LOOKS[p.look as string]?.label ?? 'Natural';
    return `${look} · ${wired?.has('camera') ? 'your camera' : p.spin ? 'turning' : `turn ${p.turn}°`}${wired?.has('water') ? ' · with water' : ''}${wired?.has('models') ? ' · with models' : ''}`;
  },
  async render(ctx) {
    const terr = ctx.in.terrain;
    const p = applyCameraLight({ ...ctx.params, ambient: 0.3 }, ctx.in.camera);
    // the picture is as big as a wired picture (like 3D Object), else the project canvas
    const size = ctx.in.size ?? ctx.canvas;
    checkFrame(ctx.gpu, size.width, size.height);
    const look = TERRAIN_LOOKS[p.look] ?? TERRAIN_LOOKS.natural;
    // A terrain that went through Terrain Placement brings its size and place with it (so a Walker wired to the same node stands on exactly this ground); the settings below are then not used.
    const put = terr.place ?? { width: p.width, height: p.height, moveX: p.moveX, moveY: p.moveY, moveZ: p.moveZ };
    p.moveX = put.moveX;
    p.moveY = put.moveY;
    p.moveZ = put.moveZ;
    const width = Math.max(0.01, put.width);
    const hs = Math.max(0.001, put.height);
    const baseY = BASE_Y + p.moveY;
    const thick = Math.max(0.05, 0.06 * width);
    const spin = p.spin !== 0 && !ctx.in.camera ? rateTurns(rateClock(ctx.time, p, 'spin')) : 0;
    const cam =
      ctx.in.camera ?? terrainCamera({ cx: p.moveX, cz: p.moveZ, baseY, heightScale: hs, width, turn: p.turn + 360 * spin, tilt: p.tilt, zoom: p.zoom, aspect: size.width / Math.max(1, size.height), shift: [p.pictureX * 0.5, p.pictureY * 0.5] });
    const az = (p.lightAzimuth * Math.PI) / 180;
    const el = (p.lightElevation * Math.PI) / 180;
    const water = ctx.in.water && ctx.in.water.kind === 'water' ? ctx.in.water : null;
    const colors = ctx.in.colors ?? null;
    const mat = ctx.in.material ?? null;
    const q = p.quality as string;
    const texel = width / Math.max(1, terr.size);
    const uniforms = {
      ...cameraUniforms(cam, size.width, size.height),
      ...(mat ? materialUniforms(mat) : {}),
      ...(water ? { ...waveUniforms(water.waves), phase: water.waves.speed > 0 ? water.phase : 0, wLvl: water.level, wDeep: rgb3(water.deep), wShallow: rgb3(water.shallow), wClar: water.clarity, wFoam: Math.min(1, 0.4 + water.foam) } : {}),
      cx: p.moveX,
      cz: p.moveZ,
      wid: width,
      hw: width / 2,
      baseY,
      hs,
      thick,
      ymin: baseY - thick,
      ymax: baseY + 1.6 * hs,
      texel,
      // how steeply the land can climb (rise over run), for the step size of the walk over the land
      slope: Math.max(1.5, (12 * hs) / width),
      maxSteps: q === 'draft' ? 110 : q === 'high' ? 300 : 200,
      shOn: p.shadows ? 1 : 0,
      shSteps: q === 'draft' ? 24 : q === 'high' ? 64 : 40,
      shGrow: q === 'draft' ? 1.16 : q === 'high' ? 1.06 : 1.09,
      aoOn: q === 'draft' ? 0 : 1,
      aa: q === 'high' ? 4 : q === 'normal' ? 2 : 1,
      depthMode: 0,
      light: [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)],
      ambient: p.ambient,
      cel: 0,
      steps: 3,
      t0: [1, 0, 0],
      t1: [0, 1, 0],
      t2: [0, 0, 1],
      hazeK: p.haze * 0.03,
      skyOn: p.skyBehind ? 1 : 0,
      flatLook: look.flat ? 1 : 0,
      cLow: look.low,
      cMid: look.mid,
      cRock: look.rock,
      cHigh: look.high,
      cSand: look.sand,
      cEarth: look.earth,
      snowLine: look.snowLine,
      snowAmt: look.snowAmt,
      lava: look.lava,
      skyZen: look.skyZen,
      skyHor: look.skyHor,
    };
    const textures = { terr: { texture: terr.texture }, colorsTex: colors, ...(mat ? materialTextures(mat) : {}) };
    const wgsl = terrainShader({ water: !!water, colors: !!colors, material: mat });
    const label = `terrain-3d${water ? ' water' : ''}${colors ? ' colors' : ''} ${materialKey(mat)}`;
    const run = run3d(ctx.gpu, { wgsl, uniforms, textures, size, quality: q, label, wantDepth: ctx.wants('depth') });
    let image = run.image;
    // 3D Models wired in: they stand in the land, hidden behind hills (nothing wired = nothing changes above)
    const parts = (ctx.in.models ?? []).flatMap((m) => (m && m.kind === 'model' ? m.parts : []));
    if (parts.length) {
      image = await drawModelsInLand(ctx, {
        parts,
        land: run.image,
        place: { width, height: hs, moveX: p.moveX, moveY: p.moveY, moveZ: p.moveZ },
        terrain: terr,
        readGrid: (points) => readTerrainGridCached(ctx, terr, points),
        camera: cam,
        size,
        waterLevel: water ? water.level : null,
        light: { lightAzimuth: p.lightAzimuth, lightElevation: p.lightElevation, ambient: p.ambient },
        detail: q === 'draft' ? 160 : q === 'high' ? 448 : 288,
      });
    }
    return { image, depth: run.depth };
  },
});
