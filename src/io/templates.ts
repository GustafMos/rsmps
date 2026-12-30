/**
 * Start-screen templates. A template is an ordinary graph in the preset format (`GraphDoc`) plus a little metadata. Most are generator
 * graphs that need no media; the rest reuse the built-in presets (a Media In shows its "Drop your clip here" label while it is empty).
 * Every template is evaluated at frame 0 against the real registry by templates.test.ts, so they cannot rot.
 */
import { NEURAL_CLOTH_ENABLED } from '../engine/lib/cloth/neural/flag';
import { withCurrentEdition } from './project-upgrade';
import { fallingShapesScene } from './templates-physics';
import { build, PROJECT, type Spec } from './templates-build';
import { gogglesGraph } from './templates-goggles';
import { handDrawnTitleGraph, posterInLayersGraph, stickerSheetGraph } from './templates-draw';
import { gradeThis, GRADE_CHAIN } from '../engine/lib/grade-setup';
import { addTransition } from '../engine/lib/transition-setup';
import { COVER_LABELS, COVER_LOOP, COVER_STILL } from '../engine/lib/cover-kit-setup';
import { madeNodeTemplates } from './templates-made';
import { freeFallGraph, roadTripGraph, flowerNetGraph, popupBookGraph, endlessRoomsGraph, tvWallGraph, pictureRiverGraph, chromeWordsGraph, twoFacesGraph, fallThroughGraph, livePortfolioGraph } from './templates-web';
import { VIDEO_LAMP } from '../engine/lib/relight';
import { threePointLamps } from '../engine/lib/light-setup';
import { beadBallGraph, brokenBroadcastGraph, crumblingStatueGraph, meltingSunGraph, oscilloscopePortraitGraph, tapeDecayGraph } from './templates-looks';
import { pluginHost, typesUsed, type PluginEditor } from './plugin-host';
import type { Edge, GraphDoc, NodeInstance, ProjectSettings } from '../engine/types';

export const TEMPLATE_GROUPS = ['Pixel art', 'Video art', '3D', 'Paper & scan', 'Design', 'Audio-reactive', 'Color', 'Film', 'Captions', 'Games', 'Web pages', 'Build your own'] as const;
export type TemplateGroup = (typeof TEMPLATE_GROUPS)[number];

export type TemplateNeeds = 'clip' | 'image' | 'sound' | 'photos' | 'camera' | 'screen';
export const NEEDS_TEXT: Record<TemplateNeeds, string> = {
  clip: 'Needs a clip: drop yours on the Media In node',
  image: 'Needs a picture: drop yours on the Media In node',
  sound: 'Needs a clip with sound',
  photos: 'Made for photos of drawings',
  camera: 'Needs a camera: allow it when asked',
  screen: 'Needs a screen to share: pick it when asked',
};

export interface Template {
  id: string;
  title: string;
  /** One of TEMPLATE_GROUPS, or (for a template a plugin pack adds) the pack's own group name. */
  group: string;
  description: string;
  needs?: TemplateNeeds;
  /** A template from a plugin pack that builds its graph with the editor of a fresh blank project (see `api.templates.add`). `graph` is then empty. */
  build?: (ed: PluginEditor) => void | Promise<void>;
  /** The id of the plugin pack that added this template. */
  pack?: string;
  /** Node id to select and show in the viewer when the template opens (a Page, so it opens as the web page). */
  view?: string;
  /** 'game': opens as a game tab (with a Play button) instead of an ordinary project tab. */
  kind?: 'game';
  /** Node ids the template needs to exist in the registry (a missing one hides the template instead of breaking it). */
  requires: string[];
  graph: GraphDoc;
}

/**
 * "Grade a clip": a stand-in picture and an Output, run through the SAME `gradeThis` the "Add grade" button uses, so the template and the button
 * can never differ. The function only needs to know that each node has one picture in and one out, so a plain stand-in registry does; ids
 * are then renamed to fixed ones so the template (and its thumbnail hash) is the same on every load.
 */
function gradeClipGraph(): GraphDoc {
  const def = { category: 'color', inputs: { image: { type: 'image' } }, outputs: { image: { type: 'image' } }, params: {} };
  const stub = { get: () => def } as never;
  // a colorful test field stands in for the clip (a new project shows the grade at once); the label says to replace it
  const base = build('Grade a clip', [{ id: 'src', type: 'voronoi', params: { mode: 'cells', scale: 160, motion: 0 }, label: 'Replace with your clip' }, OUT], ['src>out']);
  const r = gradeThis(base, stub, 'src');
  const rename = new Map<string, string>(r.ids.map((id, i) => [id, GRADE_CHAIN[i] === 'color-wheels' ? 'wheels' : GRADE_CHAIN[i] === 'white-balance' ? 'wb' : GRADE_CHAIN[i]]));
  const nid = (id: string) => rename.get(id) ?? id;
  return {
    ...r.graph,
    nodes: r.graph.nodes.map((n) => ({ ...n, id: nid(n.id), ...(n.frame ? { frame: 'grade' } : {}) })),
    edges: r.graph.edges.map((e, i) => ({ ...e, id: `e${i + 1}`, from: { ...e.from, node: nid(e.from.node) }, to: { ...e.to, node: nid(e.to.node) } })),
    frames: (r.graph.frames ?? []).map((f) => ({ ...f, id: 'grade' })),
  };
}

/**
 * "Cut with a custom transition": two moving stand-in clips already on a Media Timeline, and the SAME `addTransition` the editor's
 * "Add transition" button uses, so the two can never differ. As above, a stand-in registry is enough (only the sockets the setup wires),
 * and the ids it makes are renamed to fixed ones.
 */
function cutTransitionGraph(): GraphDoc {
  const image = { type: 'image' };
  const slot = (type: string) => ({ type, slot: true });
  const defs: Record<string, unknown> = {
    'media-timeline': {
      category: 'time',
      inputs: { transitions: { ...image, multi: true, afterSlot: true } },
      outputs: { image, outgoing: slot('image'), incoming: slot('image'), progress: slot('number') },
      params: {},
    },
    transition: { category: 'filter', inputs: { a: image, b: image }, outputs: { image }, params: { progress: { type: 'number', default: 0.5 } } },
  };
  const stub = { get: (id: string) => defs[id] } as never;
  const clip = (id: string, source: number, start: number, name: string) => ({ id, kind: 'video', source, track: 0, start, in: 0, duration: 3, fadeIn: 0, fadeOut: 0, level: 1, name });
  const base = build(
    'Cut with a custom transition',
    [
      { id: 'one', type: 'voronoi', label: 'Replace with your clip', params: { mode: 'cells', scale: 160, motion: 0.8, cycles: 1 } },
      { id: 'two', type: 'pattern', label: 'Replace with clip two', params: { kind: 'stripes', cellSize: 90, lineWidth: 40, angle: 35, scrollX: 3, colorA: [0.55, 0.08, 0.12, 1], colorB: [1, 0.8, 0.2, 1] } },
      { id: 'timeline', type: 'media-timeline', params: { edit: { clips: [clip('c1', 0, 0, 'Clip one'), clip('c2', 1, 3, 'Clip two')] }, setsLength: true } },
      OUT,
    ],
    ['one>timeline.clips', 'two>timeline.clips', 'timeline>out'],
    { duration: 6 },
  );
  const r = addTransition(base, stub, 'timeline', 'c2', { duration: 1 });
  const nid = (id: string) => (id === r.nodeId ? 'morph' : id);
  const g: GraphDoc = {
    ...r.graph,
    // an iris opening from the middle reads as a transition at once (a plain fade would not)
    nodes: r.graph.nodes.map((n) => (n.id === r.nodeId ? { ...n, id: 'morph', params: { ...n.params, mode: 'iris', softness: 0.05 }, frame: 'transition' } : n)),
    edges: r.graph.edges.map((e, i) => ({ ...e, id: `e${i + 1}`, from: { ...e.from, node: nid(e.from.node) }, to: { ...e.to, node: nid(e.to.node) } })),
    frames: (r.graph.frames ?? []).map((f) => ({ ...f, id: 'transition' })),
  };
  return placed(g, { one: [0, 0], two: [0, 480], timeline: [300, 0], out: [640, 0], morph: [640, 260] });
}

/** Move nodes of a built graph to chosen places (x, y) so tall nodes do not overlap. */
/** A template whose node opens with its Advanced settings showing (so the setting the template is about is in view). */
function shownAdvanced(id: string, g: GraphDoc): GraphDoc {
  return { ...g, nodes: g.nodes.map((n) => (n.id === id ? { ...n, showAdvanced: true } : n)) };
}

function placed(g: GraphDoc, at: Record<string, [number, number]>): GraphDoc {
  return { ...g, nodes: g.nodes.map((n) => (at[n.id] ? { ...n, x: at[n.id][0], y: at[n.id][1] } : n)) };
}

/**
 * A 4 x 4 sheet (the 16:9 picture, 4 units wide) whose right edge curls over the middle: the right two columns swing left and towards the camera,
 * so the nearer part really is in front and the fold shows at once. Points are [x, y, z] by row (top first) and column.
 */
const FOLDED_SHEET: number[][][][] = [
  [0, 1, 2, 3].map((r) => {
    const y = Number(((0.5 - r / 3) * 2.25).toFixed(4));
    const bulge = r === 1 || r === 2 ? 0.25 : 0;
    return [
      [-2, y, 0],
      [-0.67, y, 0],
      [0.9 - bulge, y, -0.5 - bulge],
      [-0.1 - bulge, y * 0.9, -1.1 - bulge],
    ];
  }),
];

const OUT: Spec = { id: 'out', type: 'image-out' };
/** Frame the 3D Character on the head and shoulders (built-in camera: bigger frame, moved so the head is in the middle). Tuned by eye in a real render. */
const FRAME_HEAD = { scale: 3.4, y: 1.65 };

/** A moving cover for the web page templates: slow noise through a color gradient, so it loops and is never flat. */
const cover = (seed: number, scale: number, palette: number[][]): Spec[] => [
  { id: 'clouds', type: 'noise', label: 'Cover (swap for yours)', params: { scale, octaves: 3, evolution: 1.5, seed } },
  { id: 'paint', type: 'gradient-map', label: 'Cover colors', params: { palette } },
];

/** "One-page site": a wide moving cover, a heading, a line of text and a button. Every picture is wired into the Page. */
function onePageSiteGraph(): GraphDoc {
  return build(
    'One-page site',
    [
      ...cover(7, 420, [[0.04, 0.02, 0.14], [0.2, 0.1, 0.5], [0.85, 0.3, 0.45], [1, 0.75, 0.4]]),
      OUT,
      {
        id: 'page',
        type: 'page',
        params: {
          title: 'My studio',
          layout: 'cover',
          accent: '#e0567a',
          blocks: [
            { id: 'b1', type: 'media', slot: 1 },
            { id: 'b2', type: 'heading', text: 'Moving pictures, made by hand' },
            { id: 'b3', type: 'text', text: 'I make loops, posters and short films.\nSay hello if you want one for your project.' },
            { id: 'b4', type: 'button', label: 'Get in touch', link: 'mailto:you@example.com' },
          ],
        },
      },
    ],
    ['clouds>paint', 'paint>out', 'paint>page.media1'],
  );
}

/** "Album page": a square cover loop, the track list, a player and link buttons. The beat is heard only on the web page. */
function albumPageGraph(): GraphDoc {
  return build(
    'Album page',
    [
      ...cover(21, 300, [[0.02, 0.05, 0.1], [0.05, 0.35, 0.45], [0.95, 0.55, 0.3], [1, 0.93, 0.8]]),
      { id: 'beat', type: 'drum-machine', label: 'Song (swap for yours)' },
      OUT,
      {
        id: 'page',
        type: 'page',
        params: {
          title: 'Night Tide',
          accent: '#2f9e9a',
          blocks: [
            { id: 'b1', type: 'media', slot: 1 },
            { id: 'b2', type: 'heading', text: '' },
            { id: 'b3', type: 'music' },
            { id: 'b4', type: 'text', text: '1. Low Water\n2. Harbor Lights\n3. Night Tide\n4. Slow Return' },
            { id: 'b5', type: 'button', label: 'Buy the album', link: 'https://example.com/album' },
            { id: 'b6', type: 'button', label: 'Follow', link: 'https://example.com/follow' },
          ],
        },
      },
    ],
    ['clouds>paint', 'paint>out', 'paint>page.media1', 'beat.audio>page.music'],
    { width: 1080, height: 1080 },
  );
}

/**
 * "Album cover kit": one made-up cover (moving colors, a title and a name) wired into a 3000 px still Output, a 1080 px loop Output and the
 * album web page. The Output settings are the ones "Make a cover kit" uses.
 */
function albumCoverKitGraph(): GraphDoc {
  const page = albumPageGraph().nodes.find((n) => n.id === 'page')!;
  const g = build(
    'Album cover kit',
    [
      ...cover(21, 300, [[0.02, 0.04, 0.1], [0.04, 0.22, 0.34], [0.55, 0.22, 0.3], [0.95, 0.6, 0.35]]),
      { id: 'title', type: 'text', label: 'Title', params: { text: 'NIGHT TIDE', fontSize: 132, weight: 800, letterSpacing: 0.06, y: 0.46 } },
      { id: 'artist', type: 'text', label: 'Artist name', params: { text: 'YOUR NAME', fontSize: 40, weight: 500, letterSpacing: 0.4, y: 0.57 } },
      { id: 'withTitle', type: 'merge', label: 'Add the title' },
      { id: 'art', type: 'merge', label: 'Finished cover' },
      { id: 'beat', type: 'drum-machine', label: 'Song (swap for yours)' },
      { id: 'still', type: 'image-out', label: COVER_LABELS.still, params: { ...COVER_STILL } },
      { id: 'loop', type: 'image-out', label: COVER_LABELS.loop, params: { ...COVER_LOOP } },
      { id: 'page', type: 'page', label: COVER_LABELS.page, params: page.params },
    ],
    ['clouds>paint', 'paint>withTitle.background', 'title>withTitle.foreground', 'withTitle>art.background', 'artist>art.foreground', 'art>still', 'art>loop', 'art>page.media1', 'beat.audio>page.music'],
    { width: 1080, height: 1080, fps: 30, duration: 6 },
  );
  const laid = placed(g, {
    clouds: [0, 0], paint: [300, 0], title: [300, 280], withTitle: [600, 0], artist: [600, 280], art: [900, 0],
    still: [1220, 0], loop: [1220, 260], page: [1220, 520], beat: [900, 520],
  });
  return {
    ...laid,
    nodes: laid.nodes.map((n) => ({ ...n, frame: 'steps' })),
    frames: [{ id: 'steps', label: '1 Change the words on Title and Artist name, and Cover colors.  2 Press Export: cover picture and loop video.  3 Click Web page, then Export website.', color: '#7aa2ff' }],
  };
}

/**
 * "Empty game": a blank sky with one line of help on the screen, and a Gamepad waiting to be wired. The first step is on the page itself.
 */
export function emptyGameGraph(name = 'My game'): GraphDoc {
  return build(
    name,
    [
      { id: 'ctl', type: 'game-controller', label: 'Gamepad' },
      { id: 'sky', type: 'gradient', label: 'Backdrop', params: { angle: 90, colors: [[0.08, 0.06, 0.2], [0.35, 0.2, 0.55]] } },
      { id: 'hint', type: 'score-text', label: 'Hint (delete me)', params: { text: 'Add nodes to build your game.\nStart with the Gamepad.', fontSize: 44 } },
      { id: 'hud', type: 'merge', label: 'Add the hint' },
      OUT,
    ],
    ['sky>hud.background', 'hint>hud.foreground', 'hud>out'],
    { width: 1280, height: 720, fps: 60, duration: 10, loop: false },
  );
}

/**
 * What the "Simple car" game starts with: a pink box car you drive with the arrow keys (or an on-screen stick), a camera that follows it from
 * behind, and a checkered floor. Gamepad -> Drive -> the car's Motion; Drive also tells the camera where the car is and which way it faces.
 */
export function starterGameGraph(name = 'My racing game'): GraphDoc {
  return build(
    name,
    [
      { id: 'ctl', type: 'game-controller', label: 'Gamepad' },
      { id: 'drive', type: 'drive', label: 'Drive', params: { advOut: true, height: -0.5, topSpeed: 12, acceleration: 10, grip: 0.7, stopAfterLaps: 0 } },
      { id: 'cam', type: 'camera', label: 'Chase camera', params: { rig: 'orbit', elevation: 32, distance: 6, fov: 55, lightOn: true } },
      { id: 'car', type: 'object-3d', label: 'Car', params: { shape: 'cube', objectScale: 0.5, baseColor: [1, 0.15, 0.55, 1], bevel: 0.2, specular: 0.8 } },
      { id: 'tex', type: 'pattern', label: 'Floor pattern', params: { kind: 'checker', cellSize: 11, colorA: [0.25, 0.05, 0.55, 1], colorB: [0.1, 0.95, 0.85, 1] } },
      { id: 'road', type: 'race-track', label: 'Race track', params: { shape: 'oval', size: 18 } },
      { id: 'roadView', type: 'track-view', label: 'Draw track' },
      { id: 'laps', type: 'lap-counter', label: 'Lap counter', params: { laps: 3 } },
      { id: 'stopLate', type: 'last-frame', label: 'Stop when finished', params: { kind: 'number' } },
      { id: 'gems', type: 'pickups', label: 'Things to collect', params: { count: 14, shape: 'gem' } },
      { id: 'score', type: 'score-text', label: 'Score', params: { b: 3, fontSize: 56 } },
      { id: 'floor', type: 'object-3d', label: 'Floor', params: { shape: 'plane', objectScale: 150, posY: -1, rotX: 0, rotY: 0, rotZ: 0 } },
      { id: 'sky', type: 'gradient', label: 'Sky', params: { angle: 90 } },
      { id: 'ground', type: 'merge', label: 'Sky and floor' },
      { id: 'withRoad', type: 'merge', label: 'Add the road' },
      { id: 'withGems', type: 'merge', label: 'Add the pickups' },
      { id: 'scene', type: 'merge', label: 'Add the car' },
      { id: 'hud', type: 'merge', label: 'Add the score' },
      OUT,
    ],
    [
      'ctl.steer>drive.steer',
      'ctl.gas>drive.gas',
      'drive.motion>car.xform@motion',
      'drive.position>cam.target@xyz',
      'drive.chase>cam.azimuth',
      'cam.camera>car.camera',
      'cam.camera>floor.camera',
      'tex>floor.baseColor',
      'sky>ground.background',
      'floor>ground.foreground',
      'road.track>roadView.track',
      'cam.camera>roadView.camera',
      'road.track>drive.track',
      'road.track>laps.track',
      'drive.motion>laps.motion',
      'laps.finished>stopLate.value',
      'stopLate.value>drive.stop',
      'ground>withRoad.background',
      'roadView>withRoad.foreground',
      'road.track>gems.track',
      'drive.motion>gems.motion',
      'cam.camera>gems.camera',
      'withRoad>withGems.background',
      'gems.image>withGems.foreground',
      'withGems>scene.background',
      'car>scene.foreground',
      'laps.lap>score.a',
      'gems.collected>score.c',
      'scene>hud.background',
      'score>hud.foreground',
      'hud>out',
    ],
    { width: 1280, height: 720, fps: 60, duration: 10, loop: false },
  );
}

/**
 * "Trippy Kart": the starter game, turned up. A twisty road with wild colors, 16 rainbow gems that glow, a sky whose colors flow by
 * themselves, a little color split at the edges, and a "Finished!" message that fades in (its opacity is wired to the Lap Counter's Finished).
 * Everything is a visible wire, like the starter.
 */
export function trippyKartGraph(): GraphDoc {
  return build(
    'Trippy Kart',
    [
      { id: 'ctl', type: 'game-controller', label: 'Gamepad' },
      { id: 'drive', type: 'drive', label: 'Drive', params: { advOut: true, height: -0.5, topSpeed: 13, acceleration: 11, grip: 0.65, stopAfterLaps: 0 } },
      { id: 'cam', type: 'camera', label: 'Chase camera', params: { rig: 'orbit', elevation: 30, distance: 6.5, fov: 60, lightOn: true } },
      { id: 'car', type: 'object-3d', label: 'Car', params: { shape: 'cube', objectScale: 0.5, baseColor: [1, 0.9, 0.1, 1], bevel: 0.25, specular: 1 } },
      { id: 'tex', type: 'pattern', label: 'Floor pattern', params: { kind: 'checker', cellSize: 12, colorA: [0.12, 0.02, 0.35, 1], colorB: [0.02, 0.35, 0.45, 1] } },
      { id: 'road', type: 'race-track', label: 'Race track', params: { shape: 'twisty', seed: 7, size: 20, roadWidth: 3.8, road: [0.06, 0.02, 0.2, 1], curbA: [1, 0.1, 0.75, 1], curbB: [0.55, 1, 0.1, 1], lineColor: [0.4, 0.95, 1, 1] } },
      { id: 'roadView', type: 'track-view', label: 'Draw track' },
      { id: 'laps', type: 'lap-counter', label: 'Lap counter', params: { laps: 3 } },
      { id: 'stopLate', type: 'last-frame', label: 'Stop when finished', params: { kind: 'number' } },
      { id: 'gems', type: 'pickups', label: 'Rainbow gems', params: { count: 16, shape: 'gem', size: 1.6, comesBack: 6 } },
      { id: 'gemGlow', type: 'glow', label: 'Gem glow', params: { from: 'shape', size: 22, strength: 2.2 } },
      { id: 'score', type: 'score-text', label: 'Score', params: { text: 'Lap {a} / {b}   Gems {c}', b: 3, fontSize: 56, color: [1, 1, 1, 1] } },
      { id: 'done', type: 'score-text', label: 'Finished message', params: { text: 'Finished!', fontSize: 150, position: 'top-center', color: [1, 0.95, 0.3, 1] } },
      { id: 'floor', type: 'object-3d', label: 'Floor', params: { shape: 'plane', objectScale: 150, posY: -1, rotX: 0, rotY: 0, rotZ: 0 } },
      { id: 'sky', type: 'gradient', label: 'Sky', params: { angle: 90, colors: [[0.05, 0.0, 0.3], [0.9, 0.1, 0.7], [1, 0.75, 0.2]] } },
      { id: 'skyFlow', type: 'color-cycle', label: 'Flowing sky colors', params: { look: 'rainbow', source: 'brightness', bands: 2, speed: 2, hard: false } },
      { id: 'ground', type: 'merge', label: 'Sky and floor' },
      { id: 'withRoad', type: 'merge', label: 'Add the road' },
      { id: 'withGems', type: 'merge', label: 'Add the gems' },
      { id: 'scene', type: 'merge', label: 'Add the car' },
      { id: 'fringe', type: 'chromatic-aberration', label: 'Color split', params: { amount: 5, radial: true } },
      { id: 'hud', type: 'merge', label: 'Add the score' },
      { id: 'hud2', type: 'merge', label: 'Show Finished when done', params: { opacity: 0 } },
      OUT,
    ],
    [
      'ctl.steer>drive.steer',
      'ctl.gas>drive.gas',
      'drive.motion>car.xform@motion',
      'drive.position>cam.target@xyz',
      'drive.chase>cam.azimuth',
      'cam.camera>car.camera',
      'cam.camera>floor.camera',
      'tex>floor.baseColor',
      'sky>skyFlow',
      'skyFlow>ground.background',
      'floor>ground.foreground',
      'road.track>roadView.track',
      'cam.camera>roadView.camera',
      'road.track>drive.track',
      'road.track>laps.track',
      'drive.motion>laps.motion',
      'laps.finished>stopLate.value',
      'stopLate.value>drive.stop',
      'ground>withRoad.background',
      'roadView>withRoad.foreground',
      'road.track>gems.track',
      'drive.motion>gems.motion',
      'cam.camera>gems.camera',
      'gems.image>gemGlow',
      'withRoad>withGems.background',
      'gemGlow>withGems.foreground',
      'withGems>scene.background',
      'car>scene.foreground',
      'scene>fringe',
      'laps.lap>score.a',
      'gems.collected>score.c',
      'fringe>hud.background',
      'score>hud.foreground',
      'hud>hud2.background',
      'done>hud2.foreground',
      'laps.finished>hud2.opacity',
      'hud2>out',
    ],
    { width: 1280, height: 720, fps: 60, duration: 10, loop: false },
  );
}

/**
 * "Burrow": a side-view dig-and-build game. Walk the hills, jump, dig down into caves for glowing crystals and build steps back up.
 * Gamepad -> Platformer (walk, jump, look) on the Voxel World's blocks; the Platformer's Aim goes through a Previous Value (the Platformer
 * needs the blocks, the world needs the aim: the one-frame delay is what lets that loop close) into Dig at / Build at; Draw Blocks shows it.
 */
export function burrowGraph(): GraphDoc {
  return build(
    'Burrow',
    [
      { id: 'ctl', type: 'game-controller', label: 'Gamepad', params: { advOut: true } },
      { id: 'hero', type: 'platformer', label: 'Character' },
      { id: 'aimLate', type: 'last-frame', label: 'Aim, one frame late', params: { kind: 'vector' } },
      { id: 'world', type: 'block-world', label: 'Block world' },
      { id: 'view', type: 'blocks-view', label: 'Draw blocks' },
      { id: 'sky', type: 'gradient', label: 'Sky', params: { angle: 90, colors: [[0.98, 0.62, 0.45], [0.55, 0.3, 0.7], [0.14, 0.1, 0.4]] } },
      { id: 'score', type: 'score-text', label: 'Crystal count', params: { text: 'Crystals {a}', fontSize: 52, color: [0.3, 1, 0.9, 1] } },
      { id: 'hint', type: 'score-text', label: 'How to play', params: { text: 'Arrows or stick: walk   Space / A: jump\nShift / B: dig   Z / C: build\nHold down, then dig, to dig below you', fontSize: 28, position: 'bottom-left' } },
      { id: 'scene', type: 'merge', label: 'World over the sky' },
      { id: 'hud', type: 'merge', label: 'Add the count' },
      { id: 'hud2', type: 'merge', label: 'Add the help' },
      OUT,
    ],
    [
      'ctl.steer>hero.move',
      'ctl.a>hero.jump',
      'ctl.gas>hero.look',
      'world.blocks>hero.blocks',
      'hero.aim>aimLate.value',
      'aimLate.value>world.digAt',
      'aimLate.value>world.buildAt',
      'ctl.b>world.dig',
      'ctl.c>world.build',
      'world.blocks>view.blocks',
      'hero.position>view.player',
      'hero.aim>view.aim',
      'sky>scene.background',
      'view>scene.foreground',
      'world.collected>score.a',
      'scene>hud.background',
      'score>hud.foreground',
      'hud>hud2.background',
      'hint>hud2.foreground',
      'hud2>out',
    ],
    { width: 1280, height: 720, fps: 60, duration: 10, loop: false },
  );
}

/**
 * "Swarm Night": a top-down survive-the-horde game. Walk around a dark glowing field; waves of enemies close in from every side, your weapon
 * attacks by itself, fallen enemies drop gems that make you stronger. Gamepad -> Walker -> Horde -> Health; the Auto Attack's Hits go back to
 * the Horde through a Previous Value (Crowd), and Health's Dead goes through a Previous Value (Number) to stop the hero, the swarm and the timer.
 */
export function swarmNightGraph(): GraphDoc {
  return build(
    'Swarm Night',
    [
      { id: 'ctl', type: 'game-controller', label: 'Gamepad' },
      { id: 'hero', type: 'arena-walker', label: 'Hero' },
      { id: 'horde', type: 'horde', label: 'Swarm' },
      { id: 'atk', type: 'auto-attack', label: 'Weapon' },
      { id: 'hitsLate', type: 'last-frame', label: 'Hits, one frame late', params: { kind: 'crowd' } },
      { id: 'gems', type: 'gem-drops', label: 'Gems' },
      { id: 'health', type: 'health', label: 'Health' },
      { id: 'deadLate', type: 'last-frame', label: 'Game over, one frame late', params: { kind: 'number' } },
      { id: 'timer', type: 'game-timer', label: 'Survival time' },
      { id: 'view', type: 'arena-view', label: 'Draw field' },
      { id: 'score', type: 'score-text', label: 'Score', params: { text: 'Wave {a}   Defeated {b}   Gems {c}', fontSize: 36, color: [0.75, 1, 0.95, 1] } },
      { id: 'clock', type: 'score-text', label: 'Time', params: { text: '{a} s', fontSize: 36, position: 'top-right', color: [1, 0.9, 0.45, 1] } },
      { id: 'hint', type: 'score-text', label: 'How to play', params: { text: 'Walk: arrows, W A S D or the stick\nYour weapon fires by itself. Grab the gems!', fontSize: 26, position: 'bottom-left', color: [0.85, 0.8, 1, 0.9] } },
      { id: 'over', type: 'score-text', label: 'Game over message', params: { text: 'Game over\nYou lasted {a} seconds', fontSize: 56, position: 'top-center', color: [1, 0.45, 0.65, 1] } },
      { id: 'hud', type: 'merge', label: 'Add the score' },
      { id: 'hud2', type: 'merge', label: 'Add the time' },
      { id: 'hud3', type: 'merge', label: 'Add the help' },
      { id: 'hud4', type: 'merge', label: 'Show Game over when dead', params: { opacity: 0 } },
      OUT,
    ],
    [
      'ctl.steer>hero.x',
      'ctl.gas>hero.y',
      'hero.position>horde.target',
      'hero.position>atk.from',
      'hero.position>gems.hero',
      'hero.position>view.hero',
      'horde.enemies>atk.enemies',
      'atk.hits>hitsLate.value',
      'hitsLate.value>horde.hits',
      'horde.enemies>view.enemies',
      'atk.shots>view.weapon',
      'horde.fallen>gems.fallen',
      'gems.gems>view.gems',
      'gems.collected>atk.power',
      'horde.touching>health.damage',
      'health.left>view.health',
      'health.dead>deadLate.value',
      'deadLate.value>hero.slow',
      'deadLate.value>horde.pause',
      'deadLate.value>timer.stop',
      'horde.wave>score.a',
      'horde.defeated>score.b',
      'gems.collected>score.c',
      'timer.seconds>clock.a',
      'timer.seconds>over.a',
      'view>hud.background',
      'score>hud.foreground',
      'hud>hud2.background',
      'clock>hud2.foreground',
      'hud2>hud3.background',
      'hint>hud3.foreground',
      'hud3>hud4.background',
      'over>hud4.foreground',
      'health.dead>hud4.opacity',
      'hud4>out',
    ],
    { width: 1280, height: 720, fps: 60, duration: 10, loop: false },
  );
}

/**
 * "Walk the hills": a third-person walk. A mannequin walks over generated hills with the camera behind it. Arrow keys or W A S D walk and turn,
 * Shift runs, Space jumps; on a phone the on-screen stick walks. Every connection is a visible wire: the Walker gets the same terrain Terrain 3D draws
 * (and the same Land width and height numbers), the character gets the Walker's Motion and a walking pose, the camera follows the Walker.
 */
export function walkTerrainGraph(): GraphDoc {
  return build(
    'Walk the hills',
    [
      { id: 'ctl', type: 'game-controller', label: 'Gamepad', params: { advOut: true } },
      { id: 'land', type: 'terrain-hills', label: 'The land', params: { seed: 12, detail: '512', hillSize: 0.5 } },
      { id: 'place', type: 'terrain-place', label: 'Terrain Placement', params: { width: 240, height: 8 } },
      { id: 'walker', type: 'walker', label: 'Walker', params: { advOut: true, walkSpeed: 1.6, runSpeed: 4.5, jumpHeight: 1 } },
      { id: 'walk', type: 'walk-run', label: 'Walking pose', params: { walkSpeed: 1.6, runSpeed: 4.5 } },
      { id: 'who', type: 'character-3d', label: 'Character' },
      { id: 'cam', type: 'camera', label: 'Chase camera', params: { rig: 'orbit', elevation: 26, distance: 6.5, fov: 55, lightOn: true } },
      { id: 'view', type: 'terrain-3d', label: 'Draw the land', params: { look: 'natural', haze: 0.3 } },
      { id: 'help', type: 'score-text', label: 'How to play', params: { text: 'Arrows or WASD to walk, Space to jump, Shift to run', fontSize: 34, position: 'top-left', color: [1, 1, 1, 1] } },
      { id: 'scene', type: 'merge', label: 'Add the character' },
      { id: 'hud', type: 'merge', label: 'Add the help text' },
      OUT,
    ],
    [
      'ctl.steer>walker.turn',
      'ctl.gas>walker.forward',
      'ctl.a>walker.jump',
      'ctl.b>walker.run',
      'land.terrain>place.terrain',
      'place.terrain>view.terrain',
      'place.terrain>walker.terrain',
      'walker.motion>walk.motion',
      'walk.body>who.pose',
      'walker.motion>who.motion',
      'walker.position>cam.target@xyz',
      'walker.chase>cam.azimuth',
      'cam.camera>who.camera',
      'cam.camera>view.camera',
      'view>scene.background',
      'who>scene.foreground',
      'scene>hud.background',
      'help>hud.foreground',
      'hud>out',
    ],
    { width: 1280, height: 720, fps: 60, duration: 10, loop: false },
  );
}

const builtinModules = import.meta.glob('./presets/*.json', { eager: true, import: 'default' }) as Record<string, GraphDoc>;
function builtin(stem: string): GraphDoc {
  const g = builtinModules[`./presets/${stem}.json`];
  if (!g) throw new Error(`Missing built-in preset ${stem}`);
  return structuredClone(g);
}
const typesOf = (g: GraphDoc): string[] => [...new Set(g.nodes.map((n) => n.type))];

/** "Three-point light": the lamps of the one-step setup (lib/light-setup.ts), around a standing character. */
function threePointTemplate(): GraphDoc {
  const lamps = threePointLamps({ center: [0, 0, 0], size: 0.85, forward: [0, 0, 1] }, false);
  const flat = { shape: 'plane', objectScale: 5.5, rotY: 0, rotZ: 0, colorMode: 'override' };
  return build(
    'Three-point light',
    [
      { id: 'who', type: 'character-3d', label: 'Your subject (swap me)', at: [0, 0] },
      { id: 'floor', type: 'object-3d', label: 'Floor', params: { ...flat, rotX: 0, posY: -0.85, baseColor: [0.55, 0.55, 0.55, 1] }, at: [0, 260] },
      { id: 'wall', type: 'object-3d', label: 'Back wall', params: { ...flat, rotX: -90, posY: 4.3, posZ: 2.1, baseColor: [0.5, 0.5, 0.52, 1] }, at: [0, 560] },
      { id: 'cam', type: 'camera', params: { rig: 'free', posX: 0, posY: 0.45, posZ: -4.6, targetY: -0.05, fov: 34 }, at: [0, 860] },
      ...lamps.map((l, i): Spec => ({ id: ['key', 'fill', 'rim'][i], type: 'light-3d', label: l.label, params: l.params, at: [320, 320 + i * 300] })),
      { id: 'scene', type: 'scene-3d', params: { sun: 0, ambient: 0.1, shadows: true }, at: [640, 200] },
      { ...OUT, at: [960, 200] },
    ],
    ['who.model>scene.models', 'floor.model>scene.models', 'wall.model>scene.models', 'key.model>scene.models', 'fill.model>scene.models', 'rim.model>scene.models', 'cam.camera>scene.camera', 'scene>out'],
  );
}

function make(t: Omit<Template, 'requires'> & { requires?: string[] }): Template {
  return { ...t, graph: { ...t.graph, name: t.title }, requires: t.requires ?? typesOf(t.graph) };
}


/**
 * "Frozen in space": no clip, camera or download. A cube glides along a line through a 3D Scene filmed by a slowly swaying Camera;
 * Freeze into Points catches it at 0.6, 1.4 and 2.2 s and leaves cube statues standing in the room while the object and the camera move on.
 * Picture, Depth and Camera of the scene feed the Freeze node; a gradient sits behind the picture. Step notes are in the frame's title.
 */
function frozenInSpaceGraph(): GraphDoc {
  const g = placed(
    build(
      'Frozen in space',
      [
        { id: 'route', type: 'path-3d', label: 'Route of the cube', params: { shape: 'line', size: 7, height: 0 } },
        { id: 'glide', type: 'follow-path', label: 'Glides along the route', params: { mode: 'once', face: false } },
        { id: 'cube', type: 'object-3d', label: 'The cube that moves (swap for anything)', params: { shape: 'cube', objectScale: 0.7, baseColor: [1, 0.45, 0.2, 1], posY: 0 } },
        { id: 'cam', type: 'camera', label: 'Camera, slowly swaying', params: { rig: 'orbit', distance: 6.5, elevation: 18, motion: 'sway', motionAmount: 0.15, cycles: 1, fov: 45 } },
        { id: 'room', type: 'scene-3d', label: '3D Scene (swap for your video)' },
        { id: 'who', type: 'image-to-mask', label: 'What to freeze: the cube', params: { channel: 'alpha' } },
        { id: 'fz', type: 'freeze-to-points', label: 'Freeze into Points: the statues', params: { moments: [0.6, 1.4, 2.2], depthIs: 'scene', detail: 5000 } },
        { id: 'bg', type: 'gradient', label: 'Backdrop', params: { angle: 90, colors: [[0.07, 0.06, 0.16], [0.28, 0.2, 0.45]] } },
        { id: 'show', type: 'merge', label: 'Statues over the backdrop' },
        OUT,
      ],
      [
        'route.path>glide.path',
        'glide.motion>cube.xform@motion',
        'cube.model>room.models',
        'cam.camera>room.camera',
        'room>who',
        'room>fz.image',
        'who.mask>fz.mask',
        'room.depth>fz.depth',
        'cam.camera>fz.camera',
        'bg>show.background',
        'fz>show.foreground',
        'show>out',
      ],
      { duration: 4, loop: false },
    ),
    {
      route: [0, 0], glide: [300, 0], cube: [600, 0], cam: [300, 300], room: [900, 0], who: [1200, 260], fz: [1500, 60], bg: [1500, 360], show: [1800, 160], out: [2100, 160],
    },
  );
  return {
    ...g,
    nodes: g.nodes.map((n) => ({ ...n, frame: 'steps' })),
    frames: [{ id: 'steps', label: '1 Press play.  2 Move the playhead, press Freeze now.  3 Swap the 3D Scene for your video + Person Mask.', color: '#7aa2ff' }],
  };
}

/**
 * "Every thing its own look": no camera or download. Drifting noise makes bright blobs; Blob Tracker finds them (with real outlines), Track keeps
 * each one's id, Effects On Regions gives each its own effect (random, cut to its outline) and Region Overlay writes a tag on it.
 * A Object Detection node is wired to the same picture but idle: it finds named things (people, cups...) in a camera or video, so swap it in for
 * Blob Tracker by moving the wire from Blob Tracker' Regions to Object Detection' Objects. Step notes are in the frame's title.
 */
function everyThingGraph(): GraphDoc {
  const g = placed(
    build(
      'Every thing its own look',
      [
        { id: 'bg', type: 'gradient', label: 'Dark background', params: { kind: 'linear', colors: [[0.02, 0.02, 0.07], [0.06, 0.04, 0.1]] } },
        { id: 's0', type: 'shape', label: 'Colorful shape 1', params: { kind: 'ellipse', x: 0.14, y: 0.3, width: 0.22, height: 0.22, fill: [1, 0.2, 0.25, 1], sides: 6 } },
        { id: 's1', type: 'shape', label: 'Colorful shape 2', params: { kind: 'star', x: 0.34, y: 0.7, width: 0.26, height: 0.26, fill: [1, 0.85, 0.1, 1], sides: 6 } },
        { id: 's2', type: 'shape', label: 'Colorful shape 3', params: { kind: 'polygon', x: 0.52, y: 0.3, width: 0.24, height: 0.24, fill: [0.1, 0.9, 0.4, 1], sides: 6 } },
        { id: 's3', type: 'shape', label: 'Colorful shape 4', params: { kind: 'ellipse', x: 0.7, y: 0.72, width: 0.26, height: 0.2, fill: [0.1, 0.7, 1, 1], sides: 6 } },
        { id: 's4', type: 'shape', label: 'Colorful shape 5', params: { kind: 'star', x: 0.86, y: 0.3, width: 0.24, height: 0.24, fill: [0.9, 0.2, 1, 1], sides: 6 } },
        { id: 'm1', type: 'merge', label: 'Add shape 1' },
        { id: 'm2', type: 'merge', label: 'Add shape 2' },
        { id: 'm3', type: 'merge', label: 'Add shape 3' },
        { id: 'm4', type: 'merge', label: 'Add shape 4' },
        { id: 'm5', type: 'merge', label: 'Add shape 5' },
        { id: 'src', type: 'scroll', label: 'Drifting shapes (swap for your camera or video)', params: { cyclesX: 1, cyclesY: 0 } },
        { id: 'find', type: 'detect-blobs', label: 'Finds bright blobs', params: { mode: 'saturated', threshold: 0.5, blur: 3, label: 'blob', maxSize: 30, mergeDistance: 0 } },
        { id: 'follow', type: 'track', label: 'Keeps each one the same one' },
        { id: 'fx', type: 'region-fx', label: 'A different look on each', params: { fxA: 'invert', fxB: 'tint', fxC: 'pixelate', fxD: 'hide', give: 'random', cut: 'auto' } },
        { id: 'tags', type: 'region-overlay', label: 'Name tags', params: { style: 'brackets', showLabel: true, perId: true, labelTemplate: '{label} {id}' } },
        { id: 'things', type: 'find-objects', label: 'Finds named things in a camera or video (swap in for Blob Tracker)' },
        OUT,
      ],
      [
        'bg>m1.background', 's0>m1.foreground', 'm1>m2.background', 's1>m2.foreground', 'm2>m3.background', 's2>m3.foreground', 'm3>m4.background', 's3>m4.foreground', 'm4>m5.background', 's4>m5.foreground', 'm5>src',
        'src>find', 'find.regions>follow.regions',
        'src>fx.image', 'follow.regions>fx.regions',
        'fx>tags.image', 'follow.regions>tags.regions',
        'tags>out',
        'src>things.image',
      ],
      { duration: 6, loop: true },
    ),
    { bg: [0, 0], s0: [0, 200], s1: [0, 400], s2: [0, 600], s3: [0, 800], s4: [0, 1000], m1: [300, 0], m2: [600, 0], m3: [900, 0], m4: [1200, 0], m5: [1500, 0], src: [1800, 0], find: [2100, 0], follow: [2400, 0], fx: [2700, 0], tags: [3000, 0], out: [3300, 0], things: [2100, 300] },
  );
  return {
    ...g,
    nodes: g.nodes.map((n) => ({ ...n, frame: 'steps' })),
    frames: [{ id: 'steps', label: '1 Press play: every blob gets its own look.  2 Change an effect on A Different look on each.  3 Use a camera or video: move the wire from Blob Tracker to Object Detection.', color: '#7aa2ff' }],
  };
}

const gold = [0.95, 0.72, 0.25, 1];

export const TEMPLATES: Template[] = [
  /* ------------------------------------------ Pixel art ------------------------------------------ */
  make({
    id: 'pixel-dither',
    title: 'Pixel art with dither',
    group: 'Pixel art',
    description: 'A soft gradient turned into chunky pixels and a 16-color dither. Swap the generator for your picture.',
    graph: build(
      'Pixel art with dither',
      [
        { id: 'src', type: 'gradient', params: { kind: 'radial', scale: 1.1 }, label: 'Replace with your picture' },
        { id: 'pix', type: 'pixelate', params: { mode: 'fixed-height', value: 90 } },
        { id: 'dith', type: 'dither', params: { fallback: 'sweetie-16', algorithm: 'bayer-4', strength: 0.9 } },
        OUT,
      ],
      ['src>pix', 'pix>dith', 'dith>out'],
      { width: 640, height: 360 },
    ),
  }),
  make({
    id: 'gameboy-plasma',
    title: 'Retro green plasma',
    group: 'Pixel art',
    description: 'Scrolling noise in the four greens of a handheld, with scanlines. Loops exactly.',
    graph: build(
      'Retro green plasma',
      [
        { id: 'src', type: 'noise', params: { scale: 90, octaves: 3 } },
        { id: 'scr', type: 'scroll', params: { cyclesX: 1, cyclesY: 0 } },
        { id: 'pix', type: 'pixelate', params: { mode: 'fixed-height', value: 144 } },
        { id: 'pal', type: 'quantize', params: { fallback: 'gameboy-dmg' } },
        { id: 'lines', type: 'scanlines', params: { spacing: 3, strength: 0.2 } },
        OUT,
      ],
      ['src>scr', 'scr>pix', 'pix>pal', 'pal>lines', 'lines>out'],
      { width: 640, height: 576 },
    ),
  }),
  make({ id: 'pixel-crt', title: 'Pixel art on a CRT', group: 'Pixel art', description: 'Your pixel art or clip, cleaned and shown on a curved arcade monitor.', needs: 'image', graph: builtin('pixel-art-crt') }),

  /* ------------------------------------------ Video art ------------------------------------------ */
  make({
    id: 'projection-mapping',
    title: 'Projection Mapping',
    group: 'Video art',
    description: 'Line a picture up with a wall or an object. Open the Output window on the projector, then drag the four corners on the picture.',
    graph: build(
      'Projection Mapping',
      [
        { id: 'chart', type: 'test-pattern', label: 'Test pattern: swap for your picture' },
        { id: 'pin', type: 'corner-pin', label: 'Drag the corners', params: { corners: [[0.08, 0.06], [0.94, 0.1], [0.9, 0.92], [0.06, 0.88]] } },
        OUT,
      ],
      ['chart>pin', 'pin>out'],
      { width: 1280, height: 720 },
    ),
  }),
  make({
    id: 'replace-a-screen',
    title: 'Replace a screen',
    group: 'Video art',
    description: 'A picture sticks to a surface in a handheld clip. Swap the clip for your video, put the Planar Track corners on the screen and press Track.',
    graph: build(
      'Replace a screen',
      [
        { id: 'wall', type: 'voronoi', label: 'Stand-in clip: swap for yours', params: { mode: 'cells', scale: 90, motion: 0 } },
        { id: 'hand', type: 'camera-shake', label: 'Camera movement', params: { look: 'documentary', strength: 3 } },
        { id: 'track', type: 'planar-track', label: '1. Press Track' },
        { id: 'chart', type: 'test-pattern', label: '2. Your picture here', params: { pattern: 'bars' } },
        { id: 'move', type: 'match-move' },
        { id: 'over', type: 'merge' },
        OUT,
      ],
      ['wall>hand', 'hand>track', 'chart>move', 'track.plane>move.plane', 'hand>move.reference', 'hand>over.background', 'move>over.foreground', 'over>out'],
      { width: 1280, height: 720 },
    ),
  }),
  make({
    id: 'paint-out-a-passer-by',
    title: 'Paint out a passer-by',
    group: 'Video art',
    description: 'Something crosses a wall and Paint Out removes it, using what other frames show there. Click the Before node to see it with the ball. Swap in your video and a mask that moves with the thing.',
    graph: build(
      'Paint out a passer-by',
      [
        { id: 'wall', at: [0, 0], type: 'voronoi', label: 'Stand-in wall', params: { mode: 'cells', scale: 90, motion: 0 } },
        { id: 'ball', at: [0, 380], type: 'solid', label: 'Passer-by colour', params: { color: [0.95, 0.2, 0.15, 1] } },
        { id: 'shape', at: [0, 560], type: 'shape-mask', params: { shape: 'ellipse', center: [0.5, 0.55], size: [0.14, 0.25] } },
        { id: 'move', at: [300, 560], type: 'scroll', label: 'Passer-by moves', params: { cyclesX: 1, cyclesY: 0 } },
        { id: 'clip', at: [600, 0], type: 'merge', label: 'Before: your video' },
        { id: 'paint', at: [900, 0], type: 'paint-out', label: 'After: painted out' },
        { ...OUT, at: [1200, 0] },
      ],
      ['wall>clip.background', 'ball>clip.foreground', 'shape.mask>move.image', 'move.image>clip.mask', 'clip>paint', 'move.image>paint.mask', 'paint>out'],
      { width: 1280, height: 720, duration: 4 },
    ),
  }),
  make({
    id: 'projection-map-three',
    title: 'Projection Map: three surfaces',
    group: 'Video art',
    description: 'One projector, three things to light: the left, middle and right third of a picture, each placed on its own surface. Select the Projection Map and drag the corners onto your surfaces.',
    graph: build(
      'Projection Map: three surfaces',
      [
        { id: 'chart', type: 'test-pattern', label: 'Test pattern: swap for your picture' },
        {
          id: 'map',
          type: 'projection-map',
          label: 'Drag the corners',
          params: {
            selected: 's2',
            surfaces: [
              { id: 's1', name: 'Left', slice: [0, 0, 0.3333, 1], corners: [[0.04, 0.12], [0.3, 0.07], [0.3, 0.86], [0.04, 0.92]] },
              { id: 's2', name: 'Middle', slice: [0.3333, 0, 0.3333, 1], corners: [[0.37, 0.2], [0.64, 0.2], [0.64, 0.8], [0.37, 0.8]] },
              { id: 's3', name: 'Right', slice: [0.6667, 0, 0.3333, 1], corners: [[0.7, 0.07], [0.96, 0.13], [0.96, 0.92], [0.7, 0.86]] },
            ],
          },
        },
        OUT,
      ],
      ['chart>map', 'map>out'],
      { width: 1280, height: 720 },
    ),
  }),
  make({
    id: 'screen-wall',
    title: 'Screen Wall',
    group: 'Video art',
    description: 'One picture across separate screens (phones, tablets, a monitor). Three example screens are placed: select Screen Wall and drop a photo of yours.',
    graph: build(
      'Screen Wall',
      [
        { id: 'moving', type: 'noise', label: 'Moving picture: swap for yours', params: { scale: 380, octaves: 3, evolution: 2 } },
        {
          id: 'wall',
          type: 'screen-wall',
          label: 'Drop a photo of your screens',
          params: {
            aspect: 1.7778,
            screens: [
              { id: 's1', name: 'Phone', code: 0, w: 390, h: 844, quad: [[0.04, 0.12], [0.2, 0.12], [0.2, 0.88], [0.04, 0.88]] },
              { id: 's2', name: 'Tablet', code: 1, w: 820, h: 1180, quad: [[0.3, 0.1], [0.58, 0.1], [0.58, 0.9], [0.3, 0.9]] },
              { id: 's3', name: 'Monitor', code: 2, w: 1280, h: 720, quad: [[0.66, 0.25], [0.96, 0.25], [0.96, 0.75], [0.66, 0.75]] },
            ],
          },
        },
        OUT,
      ],
      ['moving>wall', 'wall>out'],
      { width: 1280, height: 720 },
    ),
  }),
  make({
    id: 'touch-wall',
    title: 'Touch the wall',
    group: 'Video art',
    description: 'Touch any phone, tablet or monitor of a Screen Wall and a ring follows your finger across all the screens. Scan the code on each screen, then touch one.',
    graph: build(
      'Touch the wall',
      [
        { id: 'moving', type: 'noise', label: 'Moving picture: swap for yours', params: { scale: 380, octaves: 3, evolution: 2 } },
        { id: 'touch', type: 'screen-touch', label: 'Touch: where fingers are', at: [0, 420] },
        { id: 'ring', type: 'shape', label: 'Ring that follows a finger', at: [260, 420], params: { kind: 'ring', width: 0.12, height: 0.12, thickness: 14, soft: 10, fill: [1, 0.82, 0.3, 1] } },
        { id: 'over', type: 'stack', label: 'Ring over the picture', at: [520, 170] },
        {
          id: 'wall',
          type: 'screen-wall',
          label: 'Drop a photo of your screens',
          params: {
            aspect: 1.7778,
            screens: [
              { id: 's1', name: 'Phone', code: 0, w: 390, h: 844, quad: [[0.04, 0.12], [0.2, 0.12], [0.2, 0.88], [0.04, 0.88]] },
              { id: 's2', name: 'Tablet', code: 1, w: 820, h: 1180, quad: [[0.3, 0.1], [0.58, 0.1], [0.58, 0.9], [0.3, 0.9]] },
              { id: 's3', name: 'Monitor', code: 2, w: 1280, h: 720, quad: [[0.66, 0.25], [0.96, 0.25], [0.96, 0.75], [0.66, 0.75]] },
            ],
          },
        },
        OUT,
      ],
      ['moving>over.images', 'ring>over.images', 'moving>ring.size', 'moving>touch.picture', 'wall.touches>touch.touches', 'touch.position>ring.@xyz', 'touch.touching>over.opacity', 'over>wall', 'wall>out'],
      { width: 1280, height: 720 },
    ),
  }),
  make({
    id: 'projector-camera',
    title: 'Projector Camera: map a box',
    group: 'Video art',
    description: 'Light a real box from its 3D model. Select the Projector Camera, tap 6 corners in Pick, switch to Aim and drag each cross onto the real corner.',
    graph: build(
      'Projector Camera: map a box',
      [
        { id: 'moving', type: 'noise', at: [0, 0], label: 'What plays on the box: swap for yours', params: { scale: 180, octaves: 3, evolution: 2 } },
        { id: 'look', type: 'material', at: [260, 0], label: 'Lit by itself', params: { model: 'emissive' } },
        { id: 'box', type: 'object-3d', at: [520, 0], label: 'Box: swap for your model', params: { shape: 'cube', rotX: 0, rotY: 0, rotZ: 0, objectScale: 1 } },
        { id: 'proj', type: 'projector-camera', at: [520, 380], label: '1 Tap 6 corners, 2 Aim', params: { view: 'pick' } },
        { id: 'scene', type: 'scene-3d', at: [820, 0], label: 'Scene seen from the projector' },
        { id: 'guides', type: 'stack', at: [1120, 0], label: 'Guides over the scene' },
        { id: 'out', type: 'image-out', at: [1420, 0], params: { sendTo: [{ id: 'd1', kind: 'display', on: false }] } },
      ],
      ['moving>look.colorMap', 'look.material>box.material', 'box.model>scene.models', 'box.model>proj.model', 'proj.camera>scene.camera', 'scene>guides.images', 'proj.image>guides.images', 'guides>out'],
      { width: 1280, height: 720 },
    ),
  }),
  make({
    id: 'mesh-warp-3d',
    title: 'Mesh Warp 3D: fold a picture',
    group: 'Video art',
    description: 'A picture on a sheet of points that already folds over itself. Select the Mesh Warp 3D, drag a point, then turn on Orbit view to look at the fold from the side and pull points in depth.',
    graph: build(
      'Mesh Warp 3D: fold a picture',
      [
        { id: 'chart', type: 'test-pattern', at: [0, 0], label: 'Your picture: swap me', params: { pattern: 'bars' } },
        { id: 'fold', type: 'mesh-warp-3d', at: [320, 0], label: '1 Drag a point, 2 Turn on Orbit view', params: { cols: 4, rows: 4, cage: FOLDED_SHEET } },
        { ...OUT, at: [640, 0], params: { sendTo: [{ id: 'd1', kind: 'display', on: false }] } },
      ],
      ['chart>fold.image', 'fold>out'],
      { width: 1280, height: 720 },
    ),
  }),
  make({
    id: 'build-your-own-glitch',
    title: 'Build your own glitch',
    group: 'Video art',
    description: 'A glitch made from small parts: split the colors, tear rows, pixelate patches, and let random bursts switch it on and off. Follow the numbers 1 to 5.',
    graph: build(
      'Build your own glitch',
      [
        { id: 'bg', at: [0, 0], type: 'pattern', label: 'Your picture (swap me)', params: { kind: 'checker', cellSize: 90, colorA: [0.95, 0.2, 0.5, 1], colorB: [0.1, 0.12, 0.5, 1] } },
        { id: 'txt', at: [300, 0], type: 'text', label: 'Your words', params: { text: 'GLITCH', fontSize: 340, weight: 900 } },
        { id: 'pic', at: [600, 0], type: 'merge', label: 'Picture and words', params: { mode: 'normal' } },
        { id: 'red', at: [900, 0], type: 'shift', label: '1 Color split: red right', params: { shiftX: 8, onlyG: false, onlyB: false } },
        { id: 'blue', at: [1200, 0], type: 'shift', label: '1 Color split: blue left', params: { shiftX: -6, onlyR: false, onlyG: false } },
        { id: 'rows', at: [1200, 420], type: 'bands', label: '2 Tear rows', params: { count: 40, variety: 0.7, reroll: 3 } },
        { id: 'tearAmount', at: [1500, 420], type: 'math', label: '2 Tear size', params: { op: 'multiply', b: 40 } },
        { id: 'tear', at: [1500, 0], type: 'shift', label: '2 Tears', params: { shiftX: 40 } },
        { id: 'patches', at: [1800, 420], type: 'cells', label: '3 Blocky patches', params: { block: 32, lit: 0.12, reroll: 3 } },
        { id: 'blocky', at: [1800, 0], type: 'pixelate', label: '3 Pixelate the patches', params: { mode: 'block-size', blockSize: 32 } },
        { id: 'bursts', at: [900, 420], type: 'random-bursts', label: '4 Come and go', params: { rate: 4, length: 3 } },
        { id: 'stutter', at: [2100, 0], type: 'hold-frame', label: '5 Stutter' },
        { ...OUT, at: [2400, 0] },
      ],
      [
        'bg>txt.size', 'bg>pic.background', 'txt>pic.foreground',
        'pic>red', 'red>blue', 'blue>tear', 'rows>tear.map',
        'bursts.value>tearAmount.a', 'tearAmount.value>tear.shiftX',
        'tear>blocky', 'patches.mask>blocky.mask', 'bursts.value>blocky.mix',
        'blocky>stutter', 'bursts.value>stutter.hold', 'stutter>out',
      ],
    ),
  }),
  make({
    id: 'regions-different-effects',
    title: 'Different effects on tracked regions',
    group: 'Video art',
    description: 'Finds bright spots in your clip, follows them, and gives each one its own look: pixelated, inverted, and so on. Change Give effects to share them out another way.',
    needs: 'clip',
    graph: build(
      'Different effects on tracked regions',
      [
        { id: 'src', type: 'media-in', label: 'Drop your clip here' },
        { id: 'find', type: 'detect-blobs', params: { threshold: 0.6 } },
        { id: 'follow', type: 'track' },
        { id: 'fx', type: 'region-fx', params: { give: 'cycle', fxA: 'pixelate', fxB: 'invert', shape: 'rounded', grow: 20, feather: 6 } },
        OUT,
      ],
      ['src>find', 'find.regions>follow.regions', 'src>fx.image', 'follow.regions>fx.regions', 'fx>out'],
    ),
  }),
  make({
    id: 'every-thing-its-own-look',
    title: 'Every thing its own look',
    group: 'Video art',
    description: 'Colorful shapes drift across a dark picture and every one gets its own effect and a name tag, even as it moves. Swap the shapes for a camera or video to do it to real things.',
    graph: everyThingGraph(),
  }),
  make({
    id: 'melting-sun',
    title: 'Melting Sun',
    group: 'Video art',
    description: 'A glowing sun drips and melts into a warm, fading trail. Loops exactly. Swap the sun for your own picture.',
    graph: meltingSunGraph(),
  }),
  make({
    id: 'oscilloscope-portrait',
    title: 'Oscilloscope Portrait',
    group: 'Video art',
    description: 'A face drawn as glowing green wavy lines on a phosphor screen: bright parts wiggle more. Swap the made face for your own portrait.',
    graph: oscilloscopePortraitGraph(),
  }),
  make({
    id: 'broken-broadcast',
    title: 'Broken Broadcast',
    group: 'Video art',
    description: 'A head in side light and drifting smoke, seen as a failing video signal: streaks, leaking blue light and torn lines. Loops exactly. Swap the made head for your own portrait.',
    graph: brokenBroadcastGraph(),
  }),
  make({
    id: 'tape-decay-loop',
    title: 'Tape Decay Loop',
    group: 'Video art',
    description: 'A moving picture copied again and again, then played on a worn analog tape with wrong colors. Loops exactly. Swap in your own video.',
    graph: tapeDecayGraph(),
  }),
  make({
    id: 'crumbling-statue',
    title: 'Crumbling Statue',
    group: '3D',
    description: 'A stone figure made of points stands for a second, then crumbles into a pile of sand. Swap the figure for any 3D object.',
    graph: crumblingStatueGraph(),
  }),
  make({
    id: 'bead-ball',
    title: 'Bead Ball',
    group: '3D',
    description: 'A ball of shiny beads drops, bounces and wobbles like jelly. Change Stiffness on Bouncy jelly.',
    graph: beadBallGraph(),
  }),
  make({
    id: 'regions-boxes-moving',
    title: 'Boxes on moving things',
    group: 'Video art',
    description: 'Finds everything that moves in your clip and draws a numbered box on it. Works best with a steady camera.',
    needs: 'clip',
    graph: build(
      'Boxes on moving things',
      [
        { id: 'src', type: 'media-in', label: 'Drop your clip here' },
        { id: 'find', type: 'detect-motion' },
        { id: 'follow', type: 'track' },
        { id: 'boxes', type: 'region-overlay', params: { showLabel: true } },
        OUT,
      ],
      ['src>find', 'find.regions>follow.regions', 'src>boxes.image', 'follow.regions>boxes.regions', 'boxes>out'],
    ),
  }),
  make({
    id: 'face-filter',
    title: 'Face filter (big eyes)',
    group: 'Video art',
    description: 'Finds every face in your photo or clip and blows up the eyes, like a selfie-app filter. Pick other effects in Face Warp.',
    needs: 'image',
    graph: build(
      'Face filter',
      [
        { id: 'src', type: 'media-in', label: 'Drop your photo or clip here' },
        { id: 'find', type: 'detect-faces' },
        { id: 'follow', type: 'track' },
        { id: 'warp', type: 'face-warp', params: { effect: 'eyes', strength: 0.7 } },
        OUT,
      ],
      ['src>find', 'find.regions>follow.regions', 'src>warp.image', 'follow.regions>warp.regions', 'warp>out'],
    ),
  }),
  make({
    id: 'chrome-letters',
    title: 'Chrome letters',
    group: 'Design',
    description: 'A word in liquid chrome balloons that sway and mirror colour panels, with a soft glow and film grain. Type your word and wire your own pictures into Reflections.',
    graph: build(
      'Chrome letters',
      [
        { id: 'chrome', type: 'chrome-text', label: 'Your word', params: { text: 'DREAM', motion: 1 } },
        { id: 'glow', type: 'bloom', params: { threshold: 0.92, softness: 0.08, radius: 18, intensity: 0.2 } },
        { id: 'grain', type: 'grain', params: { amount: 0.07, size: 1.2, animated: true } },
        OUT,
      ],
      ['chrome>glow', 'glow>grain', 'grain>out'],
    ),
  }),
  make({
    id: 'logo-zoom',
    title: 'Logo fall with Infinite Zoom',
    group: 'Video art',
    description: 'A letter that keeps falling into its own hole. Type another letter, or put a logo with a hole in it in place of the text.',
    graph: build(
      'Logo fall with Infinite Zoom',
      [
        { id: 'bg', type: 'voronoi', params: { mode: 'cells', scale: 140, motion: 0 } },
        { id: 'logo', type: 'text', params: { text: 'O', fontSize: 760, weight: 900 }, label: 'Your logo here' },
        { id: 'zoom', type: 'infinite-zoom', params: { scale: 0.32, levels: 8, speed: 1, dissolve: 0.3 } },
        { id: 'comp', type: 'merge', params: { mode: 'normal' } },
        { id: 'glow', type: 'bloom', params: { intensity: 0.5 } },
        OUT,
      ],
      ['logo>zoom', 'bg>comp.background', 'zoom>comp.foreground', 'comp>glow', 'glow>out'],
    ),
  }),
  make({
    id: 'turn-picture-into-picture',
    title: 'Turn one picture into another',
    group: 'Video art',
    description: 'The pixels of a rainbow picture fly across and rearrange themselves into a gold star on a dark sky. Swap either picture for your own.',
    graph: build(
      'Turn one picture into another',
      [
        { id: 'pic', type: 'gradient', params: { angle: 40, colors: [[0.1, 0.05, 0.35, 1], [0.9, 0.12, 0.55, 1], [1, 0.72, 0.2, 1], [0.15, 0.8, 0.9, 1]] }, label: 'Pixels from: replace with your picture' },
        { id: 'sky', type: 'gradient', params: { angle: 90, colors: [[0.02, 0.03, 0.12, 1], [0.08, 0.1, 0.3, 1]] }, label: 'Sky' },
        { id: 'star', type: 'shape', params: { kind: 'star', sides: 5, sharpness: 0.5, width: 0.9, height: 0.9, fill: [1, 0.82, 0.25, 1] }, label: 'Star' },
        { id: 'target', type: 'merge', params: { mode: 'normal' }, label: 'Make this picture: replace with yours' },
        { id: 'move', type: 'rearrange-pixels' },
        OUT,
      ],
      ['sky>target.background', 'star>target.foreground', 'pic>move.from', 'target>move.into', 'move>out'],
    ),
  }),
  make({
    id: 'feedback-tunnel',
    title: 'Feedback tunnel',
    group: 'Video art',
    description: 'A spinning star fed back into itself: a color-shifting tunnel with a glow.',
    graph: build(
      'Feedback tunnel',
      [
        { id: 'bg', type: 'color', params: { color: [0.02, 0.02, 0.05, 1] } },
        { id: 'star', type: 'shape', params: { kind: 'star', width: 0.28, height: 0.28, fill: [1, 0.55, 0.25, 1], rotation: 12 } },
        { id: 'comp', type: 'merge', params: { mode: 'normal' } },
        { id: 'fb', type: 'feedback', params: { decay: 0.93, zoom: 1.03, rotate: 2, hueShift: 8 } },
        { id: 'glow', type: 'bloom', params: { intensity: 0.7 } },
        OUT,
      ],
      ['bg.color>comp.background', 'star>comp.foreground', 'comp>fb', 'fb>glow', 'glow>out'],
    ),
  }),
  make({
    id: 'matrix-rain',
    title: 'Matrix Rain',
    group: 'Video art',
    description: 'Your picture or clip as green falling text, with bright heads and fading tails. Swap the gradient for your own.',
    graph: build(
      'Matrix Rain',
      [
        { id: 'src', type: 'gradient', params: { kind: 'radial', scale: 0.9 }, label: 'Replace with your picture' },
        { id: 'rain', type: 'ascii-art', params: { motion: 'rain', colorMode: 'terminal', terminal: 'green', glow: 0.7, cellSize: 16, charset: 'classic', speed: 2, trail: 14, density: 0.6, picture: 0.7 } },
        OUT,
      ],
      ['src>rain', 'rain>out'],
    ),
  }),
  make({
    id: 'vhs-card',
    title: 'VHS look',
    group: 'Video art',
    description: 'A test card through tape wobble, color bleed, scanlines and grain. Put your clip in front of the analog node to use it.',
    graph: build(
      'VHS look',
      [
        { id: 'card', type: 'gradient', params: { kind: 'linear', angle: 0 }, label: 'Replace with your clip' },
        { id: 'txt', type: 'text', params: { text: 'PLAY', fontSize: 160, color: [0.9, 0.95, 0.9, 1] } },
        { id: 'comp', type: 'merge', params: { mode: 'normal' } },
        { id: 'vhs', type: 'analog-video', params: { preset: 'vhs', animate: true } },
        { id: 'ca', type: 'chromatic-aberration', params: { amount: 3 } },
        { id: 'lines', type: 'scanlines', params: { spacing: 3, strength: 0.18 } },
        { id: 'grain', type: 'grain', params: { amount: 0.14, animated: true } },
        { id: 'vig', type: 'vignette', params: { amount: 0.4 } },
        OUT,
      ],
      ['card>comp.background', 'txt>comp.foreground', 'comp>vhs', 'vhs>ca', 'ca>lines', 'lines>grain', 'grain>vig', 'vig>out'],
    ),
  }),
  make({
    id: 'kaleido-glow',
    title: 'Kaleidoscope',
    group: 'Video art',
    description: 'Six-fold mirror of a slowly turning color field. Loops exactly.',
    graph: build(
      'Kaleidoscope',
      [
        { id: 'src', type: 'gradient', params: { kind: 'angular', cycles: 2, animate: 'rotate' } },
        { id: 'kal', type: 'kaleidoscope', params: { segments: 8, spin: 1 } },
        { id: 'glow', type: 'bloom', params: { intensity: 0.6 } },
        OUT,
      ],
      ['src>kal', 'kal>glow', 'glow>out'],
    ),
  }),

  make({
    id: 'picture-from-cloud',
    title: 'Picture from cloud',
    group: 'Design',
    description: 'A colorful orb gathers out of soft cloud over a dark sky, rests, and drifts apart again. Put your picture in its place.',
    graph: build(
      'Picture from cloud',
      [
        { id: 'colors', type: 'noise', label: 'Replace with your picture', params: { scale: 330, octaves: 3, evolution: 0, seed: 11 } },
        { id: 'paint', type: 'gradient-map', label: 'Colors', params: { palette: [[0.1, 0.05, 0.32], [0.1, 0.5, 0.75], [0.3, 0.9, 0.75], [1, 0.82, 0.35], [1, 0.3, 0.5], [0.55, 0.1, 0.6]] } },
        { id: 'round', type: 'shape-mask', label: 'Round shape', params: { shape: 'ellipse', size: [0.5, 0.89], feather: 40 } },
        { id: 'orb', type: 'set-alpha', label: 'Make it round' },
        { id: 'timing', type: 'keyframes', label: 'Gather and rest', params: { curve: { keys: [{ t: 0, v: 0.45, interp: 'smooth' }, { t: 0.2, v: 1, interp: 'linear' }, { t: 0.5, v: 1, interp: 'smooth' }, { t: 0.78, v: 0.12, interp: 'smooth' }, { t: 1, v: 0.45, interp: 'smooth' }] } } },
        { id: 'reveal', type: 'particle-reveal', label: 'Particle Reveal' },
        { id: 'bg', type: 'gradient', label: 'Dark sky', params: { kind: 'radial', scale: 1.3, colors: [[0.13, 0.11, 0.24], [0.025, 0.03, 0.07]] } },
        { id: 'comp', type: 'merge', label: 'Over the sky' },
        OUT,
      ],
      ['colors>paint', 'paint>orb', 'round.mask>orb.mask', 'orb>reveal', 'timing.value>reveal.amount', 'bg>comp.background', 'reveal>comp.foreground', 'comp>out'],
    ),
  }),
  make({
    id: 'pixel-reveal',
    title: 'Pixel Reveal',
    group: 'Video art',
    description: 'Your picture appears as a staircase of blocks, half-dissolved into checks and dots, over a dark background. Plays by itself.',
    graph: build(
      'Pixel Reveal',
      [
        { id: 'src', type: 'gradient', params: { kind: 'radial', scale: 1.1, palette: [[0.18, 0.4, 0.85], [0.9, 0.95, 1]] }, label: 'Replace with your picture' },
        { id: 'reveal', type: 'pixel-reveal', label: 'Pixel Reveal', params: { play: 'in', direction: 'tl' } },
        { id: 'bg', type: 'color', params: { color: [0.05, 0.06, 0.1, 1] }, label: 'Dark background' },
        { id: 'comp', type: 'merge', params: { mode: 'normal' } },
        OUT,
      ],
      ['src>reveal', 'bg.color>comp.background', 'reveal>comp.foreground', 'comp>out'],
    ),
  }),
  make({
    id: 'painted',
    title: 'Painted',
    group: 'Video art',
    description: 'Your picture or clip repainted as visible brush strokes that follow the shapes, like a loose oil painting. Change Brush size and Passes.',
    needs: 'clip',
    graph: build(
      'Painted',
      [
        { id: 'src', type: 'gradient', params: { kind: 'radial', scale: 1.1 }, label: 'Replace with your picture or clip' },
        { id: 'paint', type: 'brush-strokes', label: 'Brush: size, sharpness, passes', params: { size: 12, passes: 2 } },
        OUT,
      ],
      ['src>paint', 'paint>out'],
    ),
  }),
  make({
    id: 'glow-undersides',
    title: 'Glow on the undersides',
    group: 'Video art',
    description: 'Your picture with a glow only on the parts that face down, like the bottoms of objects. Pick Up, Left or Right on the Facing Mask.',
    needs: 'image',
    graph: build(
      'Glow on the undersides',
      [
        { id: 'src', type: 'gradient', params: { kind: 'radial', scale: 1.1 }, label: 'Replace with your picture' },
        { id: 'depth', type: 'depth-estimate', label: 'Guess how far away things are' },
        { id: 'normals', type: 'normal-map', label: 'Which way each part faces', params: { source: 'depth' } },
        { id: 'facing', type: 'facing-mask', label: 'Facing Mask: pick the direction', params: { facing: 'down', width: 120, softness: 40 } },
        { id: 'glow', type: 'glow', label: 'Glow only there', params: { from: 'whole', size: 60, strength: 4, colorFrom: 'pick', color: [1, 0.7, 0.3, 1] } },
        OUT,
      ],
      ['src>depth', 'depth.depth>normals.image', 'normals>facing.normals', 'src>glow', 'facing.mask>glow.mask', 'glow>out'],
    ),
  }),
  make({
    id: 'dot-screen',
    title: 'Dot Screen',
    group: 'Video art',
    description: 'Your clip as a glowing grid of dots on a dark display, inside a thin sci-fi frame with two small labels. Change the words and colors.',
    needs: 'clip',
    graph: build(
      'Dot Screen',
      [
        { id: 'src', type: 'gradient', params: { kind: 'radial', scale: 1.1 }, label: 'Replace with your clip' },
        { id: 'dots', type: 'dot-screen', label: 'Dots: spacing and colors', params: { spacing: 9 } },
        { id: 'frame', type: 'screen-frame', label: 'Frame: change the words here', params: { labelTop: 'DECAYING SUN // 2', labelBottom: 'FROZEN SOUL' } },
        OUT,
      ],
      ['src>dots', 'dots>frame', 'frame>out'],
    ),
  }),
  make({
    id: 'shape-dither',
    title: 'Shape Dither',
    group: 'Video art',
    description: 'Your picture or clip rebuilt from a grid of shapes on a dark background: small circles in the middle tones, hearts in the bright parts. Pick other shapes under Tones.',
    needs: 'clip',
    graph: build(
      'Shape Dither',
      [
        { id: 'src', type: 'gradient', params: { kind: 'radial', scale: 1.1 }, label: 'Replace with your picture or clip' },
        { id: 'shapes', type: 'shape-dither', label: 'Shapes: size, tones and colors', params: { cell: 14 } },
        OUT,
      ],
      ['src>shapes', 'shapes>out'],
    ),
  }),
  make({
    id: 'glow-blobs',
    title: 'Glow Blobs',
    group: 'Video art',
    description: 'Your clip melted into soft bright cyan shapes on near-black, with a strong blue glow, fine scan lines and a thin frame. Change Blob size to taste.',
    needs: 'clip',
    graph: build(
      'Glow Blobs',
      [
        { id: 'src', type: 'gradient', params: { kind: 'radial', scale: 1.1 }, label: 'Replace with your clip' },
        { id: 'soft', type: 'blur', label: 'Blob size', params: { radius: 12 } },
        { id: 'lv', type: 'levels', label: 'How much turns bright', params: { inBlack: 0.25, inWhite: 0.6 } },
        { id: 'tint', type: 'gradient-map', label: 'Colors: dark, glow, bright', params: { palette: [[0.0, 0.0, 0.05], [0.05, 0.2, 1], [0.55, 0.98, 1]] } },
        { id: 'blocky', type: 'mosaic', params: { block: 4 } },
        { id: 'lines', type: 'scanlines', params: { spacing: 3, strength: 0.35 } },
        { id: 'glow', type: 'bloom', label: 'Blue glow', params: { threshold: 0.25, radius: 34, intensity: 1.4, tint: [0.25, 0.45, 1, 1] } },
        { id: 'frame', type: 'screen-frame', label: 'Frame: change the words here', params: { labelTop: 'DECAYING SUN // 2', labelBottom: 'FROZEN SOUL', color: [0.3, 0.6, 1, 1], double: true, cornerLength: 0.2, cross: 'none', glow: 1, thickness: 3 } },
        OUT,
      ],
      ['src>soft', 'soft>lv', 'lv>tint', 'tint>blocky', 'blocky>lines', 'lines>glow', 'glow>frame', 'frame>out'],
    ),
  }),

  /* ------------------------------------------ 3D ------------------------------------------ */
  make({
    id: 'explosion-in-footage',
    title: 'Explosion in your footage',
    group: '3D',
    description: 'Drop in a clip you filmed while moving, press Track on Camera Tracker, and an explosion goes off on the floor of your shot, lighting it and throwing shadows.',
    needs: 'clip',
    graph: build(
      'Explosion in your footage',
      [
        { id: 'src', type: 'media-in', at: [0, 0], label: 'Drop your clip here (the camera must move)' },
        { id: 'track', type: 'track-camera', at: [290, 0], label: 'Press Track here' },
        { id: 'boom', type: 'explosion-3d', at: [290, 340], label: 'Explosion', params: { positionX: 0, positionY: 0.4, positionZ: 1.5, size: 0.8, goOffAt: 0.5 } },
        { id: 'floor', type: 'object-3d', at: [290, 700], label: 'Floor that catches light and shadows', params: { shape: 'plane', objectScale: 6, rotX: 0, rotY: 0, rotZ: 0, posX: 0, posY: 0, posZ: 1.5, catcher: true } },
        { id: 'scene', type: 'scene-3d', at: [640, 340], label: '3D on the shot', params: { groundShadow: false, lightElevation: 55, ambient: 0.25 } },
        { id: 'wrap', type: 'light-wrap', at: [940, 340], params: { width: 28, strength: 0.6 } },
        OUT,
      ],
      ['src>track', 'track.camera>scene.camera', 'src>scene.size', 'boom.model>scene.models', 'floor.model>scene.models', 'scene>wrap.foreground', 'src>wrap.background', 'wrap>out'],
    ),
  }),

  make({
    id: 'worn-and-mossy',
    title: 'Worn and mossy',
    group: '3D',
    description: 'A stone block with moss and small leaves on top and dirt in its corners, placed by its shape. Change the shape on the 3D Modeler and the moss follows.',
    graph: build(
      'Worn and mossy',
      [
        { id: 'stone', type: 'material', at: [0, -700], label: 'Stone', params: { model: 'physical', baseColor: [0.36, 0.34, 0.31, 1], roughness: 0.9 } },
        { id: 'moss', type: 'material', at: [0, -340], label: 'Moss', params: { model: 'physical', baseColor: [0.09, 0.17, 0.03, 1], roughness: 0.95, sheen: 0.2, sheenTint: [0.7, 0.9, 0.35, 1] } },
        { id: 'onTop', type: 'wear-mask', at: [0, 20], label: 'Where moss grows', params: { where: 'top', up: 'world', strength: 0.62, breakup: 0.8, breakupSize: 0.16 } },
        { id: 'mossed', type: 'mix-material', at: [320, -520], label: 'Moss on top' },
        { id: 'dirt', type: 'material', at: [320, -340], label: 'Dirt', params: { model: 'physical', baseColor: [0.12, 0.08, 0.045, 1], roughness: 0.95 } },
        { id: 'inCorners', type: 'wear-mask', at: [320, 20], label: 'Where dirt collects', params: { where: 'corners', width: 0.14, strength: 0.65, breakup: 0.5 } },
        { id: 'dirty', type: 'mix-material', at: [640, -430], label: 'Dirt in corners' },
        { id: 'block', type: 'modeler-3d', at: [960, -200], label: 'Stone block', params: { startShape: 'recipe', recipe: 'body = box 1 0.9 0.8\nshelf = box 1.3 0.14 1.1 | at 0 0.14 0\nstep = box 0.56 0.24 0.38 | at 0 -0.33 -0.56\nbody | join (shelf) | join (step) | bevel sharp 0.025 1', objectScale: 1, rotX: 0, rotY: 0, rotZ: 0 } },
        { id: 'leaf', type: 'object-3d', at: [640, 340], label: 'One small leaf', params: { shape: 'sphere', rotX: 0, rotY: 0, rotZ: 0, objectScale: 0.5, stretchX: 1.6, stretchY: 0.22, baseColor: [0.14, 0.28, 0.05, 1] } },
        { id: 'leaves', type: 'scatter-surface', at: [1280, 120], label: 'Leaves in the moss', params: { count: 500, size: 0.85, lie: 'flat', sizeVariety: 0.5, turnVariety: 0.6, sink: -0.1 } },
        { id: 'earth', type: 'material', at: [640, 620], label: 'Earth', params: { model: 'matte', baseColor: [0.22, 0.18, 0.13, 1] } },
        { id: 'floor', type: 'object-3d', at: [960, 520], label: 'Ground', params: { shape: 'plane', rotX: 0, rotY: 0, rotZ: 0, objectScale: 6, posY: -0.46 } },
        { id: 'sky', type: 'sky', at: [1280, -560], params: { sky: 'studio' } },
        { id: 'cam', type: 'camera', at: [1280, 520], label: 'Camera', params: { rig: 'orbit', elevation: 24, azimuth: 32, distance: 3.4, fov: 36 } },
        { id: 'scene', type: 'scene-3d', at: [1600, -200], label: 'Scene', params: { shadows: true, shadowSoftness: 0.6, groundShadow: false, lightAzimuth: -40, lightElevation: 45, ambient: 0.1, sun: 0.75, specular: 0 } },
        { ...OUT, at: [1920, -200] },
      ],
      [
        'stone.material>mossed.a',
        'moss.material>mossed.b',
        'onTop.mask>mossed.where',
        'mossed.material>dirty.a',
        'dirt.material>dirty.b',
        'inCorners.mask>dirty.where',
        'dirty.material>block.material',
        'block.model>leaves.surface',
        'leaf.model>leaves.thing',
        'onTop.mask>leaves.where',
        'block.model>scene.models',
        'leaves.model>scene.models',
        'earth.material>floor.material',
        'floor.model>scene.models',
        'sky.sky>scene.sky',
        'cam.camera>scene.camera',
        'scene>out',
      ],
      { width: 1280, height: 720, loop: false },
    ),
  }),

  make({
    id: 'ivy-on-a-wall',
    title: 'Ivy on a wall',
    group: '3D',
    description: 'Ivy creeping over a stone wall with a window. Animate Growth to watch it spread, or change the wall: the ivy finds its way over the new shape.',
    graph: build(
      'Ivy on a wall',
      [
        // Built as a mason would: the stones are 0.48 long and 0.24 high, the wall is 8 by 10 of them and one thick, and Texture scale and
        // Offset put a mortar joint on the ground and on the corners. The opening and the lintel are cut on those joints.
        { id: 'blocks', type: 'texture-tiles', at: [0, -640], label: 'Stone blocks', params: { layout: 'brick', columns: 3, rows: 6, gap: 0.045, bevel: 0.25, rounded: 0.2, chips: 0.3, uneven: 0.55, size: '1024' } },
        { id: 'tones', type: 'gradient-map', at: [0, -300], label: 'Stone color', params: { palette: [[0.28, 0.25, 0.21], [0.4, 0.36, 0.3], [0.56, 0.51, 0.43], [0.68, 0.63, 0.55], [0.74, 0.7, 0.62]] } },
        { id: 'stone', type: 'material', at: [320, -640], label: 'Stone', params: { model: 'physical', baseColor: [1, 1, 1, 1], roughness: 0.92, specularLevel: 0.2, mapScale: 1 / 1.44, mapPlace: 'wrap', mapOffsetX: 0, mapOffsetY: 1 / 12, bumpHeight: 0.03 } },
        { id: 'wall', type: 'modeler-3d', at: [640, -200], label: 'Wall (swap for your own)', params: { startShape: 'recipe', recipe: 'body = box 3.84 2.4 0.48 | at 0 1.2 0\nhole = box 0.96 1.2 0.7 | at 0.72 1.32 0\nnotch = box 1.44 0.24 0.7 | at 0.72 2.04 0\nbody | cut (hole) | cut (notch)', objectScale: 1, rotX: 0, rotY: 0, rotZ: 0 } },
        { id: 'grain', type: 'noise', at: [0, 1000], label: 'Cut stone grain', params: { scale: 9, octaves: 6, seed: 7 } },
        { id: 'capTones', type: 'gradient-map', at: [320, 1340], label: 'Cut stone color', params: { palette: [[0.52, 0.48, 0.41], [0.62, 0.58, 0.5], [0.68, 0.64, 0.56], [0.74, 0.7, 0.62]] } },
        { id: 'dressed', type: 'material', at: [320, 960], label: 'Cut stone', params: { model: 'physical', baseColor: [1, 1, 1, 1], roughness: 0.88, specularLevel: 0.2, mapScale: 0.8, mapPlace: 'box' } },
        { id: 'cap', type: 'modeler-3d', at: [640, 960], label: 'Cap stones', params: { startShape: 'recipe', recipe: 'c = box 0.648 0.13 0.6 | bevel sharp 0.014 2\nc | at -1.65 2.485 0 | join (c | at -0.99 2.485 0) | join (c | at -0.33 2.485 0) | join (c | at 0.33 2.485 0) | join (c | at 0.99 2.485 0) | join (c | at 1.65 2.485 0)', objectScale: 1, rotX: 0, rotY: 0, rotZ: 0 } },
        { id: 'sill', type: 'modeler-3d', at: [640, 1320], label: 'Sill (one slab)', params: { startShape: 'recipe', recipe: 'box 0.944 0.12 0.58 | bevel sharp 0.014 2 | at 0.72 0.78 -0.04', objectScale: 1, rotX: 0, rotY: 0, rotZ: 0 } },
        { id: 'lintel', type: 'modeler-3d', at: [640, 1680], label: 'Lintel (one stone)', params: { startShape: 'recipe', recipe: 'box 1.416 0.216 0.5 | bevel sharp 0.012 2 | at 0.72 2.04 -0.015', objectScale: 1, rotX: 0, rotY: 0, rotZ: 0 } },
        { id: 'lime', type: 'material', at: [320, 2040], label: 'Mortar', params: { model: 'physical', baseColor: [0.36, 0.33, 0.28, 1], roughness: 0.97, specularLevel: 0.1 } },
        { id: 'mortar', type: 'modeler-3d', at: [640, 2040], label: 'Mortar joints', params: { startShape: 'recipe', recipe: 'bed = box 3.82 0.02 0.456 | at 0 2.41 0\nbed | join (box 3.9 0.1 0.55 | at 0 2.47 0) | join (box 1.44 0.24 0.456 | at 0.72 2.04 0)', objectScale: 1, rotX: 0, rotY: 0, rotZ: 0 } },
        { id: 'masonry', type: 'group-3d', at: [960, 500], label: 'The whole wall' },
        { id: 'wood', type: 'material', at: [320, 240], label: 'Painted wood', params: { model: 'physical', baseColor: [0.72, 0.7, 0.64, 1], roughness: 0.6 } },
        { id: 'frame', type: 'modeler-3d', at: [640, 240], label: 'Window frame', params: { startShape: 'recipe', recipe: 'window 0.96 1.08 d=0.08 cols=2 rows=3 sill=0 | at 0.72 1.38 -0.1', objectScale: 1, rotX: 0, rotY: 0, rotZ: 0 } },
        { id: 'dark', type: 'material', at: [320, 600], label: 'Glass', params: { model: 'physical', baseColor: [0.035, 0.05, 0.065, 1], roughness: 0.08 } },
        { id: 'glass', type: 'modeler-3d', at: [640, 600], label: 'Window pane', params: { startShape: 'recipe', recipe: 'window 0.96 1.08 d=0.08 glass=1 | at 0.72 1.38 -0.1', objectScale: 1, rotX: 0, rotY: 0, rotZ: 0 } },
        { id: 'ivy', type: 'climbing-plant', at: [960, 140], label: 'Ivy', params: { plants: 6, reach: 2.6, leafSize: 0.115, leaves: 0.75, seed: 3 } },
        { id: 'blades', type: 'noise', at: [320, -980], label: 'Grass grain', params: { scale: 14, octaves: 6, seed: 4 } },
        { id: 'greens', type: 'gradient-map', at: [640, -980], label: 'Grass color', params: { palette: [[0.1, 0.13, 0.05], [0.17, 0.25, 0.08], [0.27, 0.37, 0.12], [0.38, 0.45, 0.18], [0.55, 0.53, 0.3]] } },
        { id: 'earth', type: 'material', at: [960, -640], label: 'Grass', params: { model: 'physical', baseColor: [1, 1, 1, 1], roughness: 0.97, specularLevel: 0.1, mapScale: 0.45, mapPlace: 'box' } },
        { id: 'floor', type: 'object-3d', at: [960, -300], label: 'Ground', params: { shape: 'plane', rotX: 0, rotY: 0, rotZ: 0, objectScale: 40, posY: -0.16 } },
        { id: 'daylight', type: 'gradient', at: [960, -980], label: 'Daylight', params: { angle: 90, colors: [[0.34, 0.5, 0.76, 1], [0.55, 0.7, 0.9, 1], [0.84, 0.86, 0.86, 1], [0.34, 0.34, 0.2, 1], [0.28, 0.28, 0.16, 1]] } },
        { id: 'sky', type: 'sky', at: [1280, -640], params: { sky: 'own' } },
        { id: 'cam', type: 'camera', at: [1280, 520], label: 'Camera', params: { rig: 'orbit', elevation: 8, azimuth: 16, distance: 5.6, fov: 40, targetY: 1.25 } },
        { id: 'scene', type: 'scene-3d', at: [1600, -200], label: 'Scene', params: { shadows: true, shadowSoftness: 0.35, shadowDetail: 'sharp', groundShadow: false, lightAzimuth: -52, lightElevation: 38, ambient: 0.14, sun: 1, sunColor: [1, 0.94, 0.84, 1], specular: 0 } },
        { ...OUT, at: [1920, -200] },
      ],
      [
        'blocks.image>tones.image',
        'tones.image>stone.colorMap',
        'blocks.image>stone.heightMap',
        'stone.material>wall.material',
        'grain.image>capTones.image',
        'capTones.image>dressed.colorMap',
        'dressed.material>cap.material',
        'dressed.material>sill.material',
        'dressed.material>lintel.material',
        'lime.material>mortar.material',
        'wall.model>masonry.models',
        'cap.model>masonry.models',
        'sill.model>masonry.models',
        'lintel.model>masonry.models',
        'mortar.model>masonry.models',
        'wood.material>frame.material',
        'dark.material>glass.material',
        'masonry.model>ivy.surface',
        'glass.model>ivy.keepOff',
        'masonry.model>scene.models',
        'frame.model>scene.models',
        'glass.model>scene.models',
        'ivy.model>scene.models',
        'blades.image>greens.image',
        'greens.image>earth.colorMap',
        'earth.material>floor.material',
        'floor.model>scene.models',
        'daylight.image>sky.picture',
        'sky.sky>scene.sky',
        'cam.camera>scene.camera',
        'scene>out',
      ],
      { width: 1280, height: 720, loop: false },
    ),
  }),

  make({
    id: 'donut-sprinkles',
    title: 'Donut with sprinkles',
    group: '3D',
    description: 'A lumpy dough ring with pink icing, sprinkles on top, a plate, soft studio light and a blurred background. Change the colors and counts.',
    graph: build(
      'Donut with sprinkles',
      [
        { id: 'doughMat', type: 'material', at: [0, -440], label: 'Dough material', params: { model: 'soft', baseColor: [0.66, 0.42, 0.19, 1], softGlow: [0.75, 0.4, 0.14, 1], softness: 0.5 } },
        { id: 'dough', type: 'object-3d', at: [0, 0], label: 'Donut', params: { shape: 'torus', rotX: 0, rotY: 0, rotZ: 0, objectScale: 1 } },
        { id: 'lump', type: 'lumpy-3d', at: [290, 0], label: 'Hand-made dough', params: { amount: 0.04, size: 0.3 } },
        { id: 'iceMat', type: 'material', at: [580, -440], label: 'Icing material', params: { model: 'plastic', baseColor: [0.95, 0.45, 0.65, 1], roughness: 0.25 } },
        { id: 'ice', type: 'coating', at: [580, 0], label: 'Pink icing', params: { color: [0.95, 0.45, 0.65, 1], howFar: 0.32, drips: 0.3 } },
        { id: 'sprinkles', type: 'scatter-surface', at: [870, 0], label: 'Sprinkles', params: { count: 450, onlyOnTop: 0.75, size: 1 } },
        { id: 'plateMat', type: 'material', at: [0, 540], label: 'Table material', params: { model: 'plastic', baseColor: [0.74, 0.58, 0.42, 1], roughness: 0.6 } },
        { id: 'plate', type: 'object-3d', at: [290, 540], label: 'Table', params: { shape: 'plane', rotX: 0, rotY: 0, rotZ: 0, objectScale: 5, posY: -0.31 } },
        { id: 'sky', type: 'sky', at: [1160, -440], params: { sky: 'studio' } },
        { id: 'cam', type: 'camera', at: [1160, 540], label: 'Camera', params: { rig: 'orbit', elevation: 36, azimuth: 0, distance: 3.7, fov: 40 } },
        { id: 'scene', type: 'scene-3d', at: [1160, 0], label: 'Donut scene', params: { shadows: true, shadowSoftness: 0.45, groundShadow: false, lightAzimuth: -125, lightElevation: 40, ambient: 0.1 } },
        { id: 'depth', type: 'depth-convert', at: [1450, 0], label: 'Depth for blur', params: { near: 2.5, far: 7 } },
        { id: 'blur', type: 'lens-blur', at: [1740, 0], label: 'Depth of field', params: { radius: 12, focus: 0.72, range: 0.12, highlightGain: 0, highlightThreshold: 1 } },
        { ...OUT, at: [2030, 0] },
      ],
      [
        'doughMat.material>dough.material',
        'dough.model>lump.model',
        'iceMat.material>ice.material',
        'lump.model>ice.model',
        'ice.model>sprinkles.surface',
        'plateMat.material>plate.material',
        'lump.model>scene.models',
        'ice.model>scene.models',
        'sprinkles.model>scene.models',
        'plate.model>scene.models',
        'sky.sky>scene.sky',
        'cam.camera>scene.camera',
        'scene.depth>depth.depth',
        'scene.image>blur.image',
        'depth.depth>blur.depth',
        'blur>out',
      ],
      { width: 1280, height: 720, loop: false },
    ),
  }),

  make({
    id: 'goggles-in-the-rain',
    title: 'Goggles in the rain',
    group: '3D',
    description: 'Round goggles with frosted glass, a black frame and metal arms, with rain falling on them. Press play. Change the Materials, or the recipe on any 3D Modeler.',
    graph: gogglesGraph(),
  }),

  make({
    id: 'liquid-in-a-scene',
    title: 'Liquid in a scene',
    group: '3D',
    description: 'Water pours onto a floor next to a ball, with a sky and a camera, all drawn together in one 3D Scene. Move the Camera to look around, or change the Liquid look and Position.',
    graph: build(
      'Liquid in a scene',
      [
        { id: 'floor', type: 'object-3d', at: [0, 0], label: 'Floor', params: { shape: 'plane', rotX: 0, rotY: 0, rotZ: 0, objectScale: 6, posY: -1, colorMode: 'override', baseColor: [0.32, 0.46, 0.34, 1] } },
        { id: 'ball', type: 'object-3d', at: [0, 400], label: 'Ball', params: { shape: 'sphere', rotX: 0, rotY: 0, rotZ: 0, objectScale: 0.7, posX: 2.2, posY: -0.3, colorMode: 'override', baseColor: [0.9, 0.35, 0.3, 1] } },
        { id: 'liq', type: 'liquid-3d', at: [0, -400], label: 'Water', params: { look: 'water', start: 'pour', quality: 'phone', startAt: 0.2 } },
        { id: 'sky', type: 'sky', at: [300, -440], params: { sky: 'studio' } },
        { id: 'cam', type: 'camera', at: [300, 540], label: 'Camera', params: { rig: 'orbit', elevation: 24, azimuth: -18, distance: 6.5, fov: 40, targetY: -0.5 } },
        { id: 'scene', type: 'scene-3d', at: [600, 0], label: 'Scene', params: { lightAzimuth: -125, lightElevation: 40, skyBehind: true } },
        { ...OUT, at: [900, 0] },
      ],
      ['floor.model>scene.models', 'ball.model>scene.models', 'liq.model>scene.models', 'sky.sky>scene.sky', 'cam.camera>scene.camera', 'scene>out'],
      { width: 1280, height: 720, duration: 6, loop: false },
    ),
  }),

  make({
    id: 'photo-to-3d-points',
    title: 'Photo to 3D points',
    group: '3D',
    description: 'A picture as points with depth, under a swaying camera. Swap the first two nodes for your photo, then press Estimate depth on AI Depth. Fill gaps on To Points closes the sides.',
    graph: build(
      'Photo to 3D points',
      [
        { id: 'src', type: 'noise', at: [0, -340], label: 'Replace with your photo', params: { scale: 220, octaves: 3, evolution: 0, seed: 7 } },
        { id: 'paint', type: 'gradient-map', at: [0, 0], label: 'Picture colors', params: { palette: [[0.05, 0.07, 0.2], [0.1, 0.45, 0.55], [0.95, 0.75, 0.4], [1, 0.95, 0.85]] } },
        { id: 'depth', type: 'depth-ai', at: [320, 300], label: 'Press Estimate depth' },
        { id: 'pts', type: 'to-points', at: [640, 0], label: 'Points in 3D', params: { from: 'picture' } },
        { id: 'cam', type: 'camera', at: [640, 380], label: 'Swaying camera', params: { azimuth: 0, elevation: 0, distance: 3.6, motion: 'sway', motionAmount: 0.35 } },
        { id: 'draw', type: 'draw-points', at: [960, 0], label: 'Draw the points', params: {} },
        { ...OUT, at: [1280, 0] },
      ],
      ['src>paint', 'paint>pts.picture', 'paint>depth', 'depth.depth>pts.depth', 'pts.points>draw.points', 'cam.camera>draw.camera', 'draw>out'],
      { width: 1280, height: 720, duration: 4, loop: true },
    ),
  }),

  make({
    id: 'lines-between-nearby-dots',
    title: 'Lines between nearby dots',
    group: '3D',
    description: 'A ball of dots joined by thin glowing lines, like a constellation or a network. Change Links per point on Connect Points, or swap the ball for your own model or picture.',
    graph: build(
      'Lines between nearby dots',
      [
        { id: 'ball', type: 'object-3d', at: [0, 0], label: 'Ball (swap for your own model)', params: { shape: 'sphere', rotX: 0, rotY: 0, rotZ: 0 } },
        { id: 'dots', type: 'to-points', at: [320, 0], label: 'Make dots on it', params: { from: 'model', where: 'surface', count: 300 } },
        { id: 'join', type: 'join-nearby-points', at: [640, 0], label: 'Join nearby dots', params: { links: 3, color: [0.55, 0.8, 1, 1], scale: 1.3 } },
        { id: 'glow', type: 'glow', at: [960, 0], label: 'Make the lines shine', params: { size: 8, strength: 1.6 } },
        { id: 'sky', type: 'gradient', at: [960, 380], label: 'Night backdrop', params: { angle: 90, colors: [[0.02, 0.03, 0.09], [0.08, 0.1, 0.22]] } },
        { id: 'over', type: 'merge', at: [1280, 0], label: 'Over the night', params: { mode: 'normal' } },
        { ...OUT, at: [1600, 0] },
      ],
      ['ball.model>dots.model', 'dots.points>join.points', 'join>glow', 'sky>over.background', 'glow>over.foreground', 'over>out'],
      { width: 1280, height: 720, duration: 4, loop: true },
    ),
  }),

  make({
    id: 'tear-a-picture',
    title: 'Tear a picture',
    group: '3D',
    description: 'A picture is ripped from the top like a page, with a ragged, light paper edge. Swap the pattern for your own picture, or change How it tears and Toughness on Tear Apart.',
    graph: build(
      'Tear a picture',
      [
        { id: 'pic', type: 'pattern', at: [0, 0], label: 'Picture to tear (swap for yours)', params: { kind: 'dots', colorA: [0.98, 0.78, 0.25, 1], colorB: [0.9, 0.3, 0.35, 1] } },
        { id: 'tear', type: 'tear-apart', at: [320, 0], label: 'Tear it', params: { material: 'paper', how: 'rip', raggedness: 0.6 } },
        { id: 'sky', type: 'gradient', at: [320, 440], label: 'Backdrop', params: { angle: 90, colors: [[0.16, 0.18, 0.28], [0.42, 0.5, 0.66]] } },
        { id: 'over', type: 'merge', at: [640, 0], label: 'On the backdrop', params: { mode: 'normal' } },
        { ...OUT, at: [960, 0] },
      ],
      ['pic>tear.what', 'sky>over.background', 'tear>over.foreground', 'over>out'],
      { width: 1280, height: 720, duration: 4, loop: false },
    ),
  }),

  make({
    id: 'pull-slime-apart',
    title: 'Pull slime apart',
    group: '3D',
    description: 'A glossy lump of slime is pulled apart: it stretches into sticky strands that thin, sag and snap. Change Stretchiness and the color on Tear Apart.',
    graph: build(
      'Pull slime apart',
      [
        { id: 'tear', type: 'tear-apart', at: [0, 0], label: 'Pull the slime', params: { material: 'goo', how: 'pulled' } },
        { id: 'sky', type: 'gradient', at: [0, 440], label: 'Backdrop', params: { angle: 90, colors: [[0.12, 0.1, 0.22], [0.4, 0.3, 0.55]] } },
        { id: 'over', type: 'merge', at: [320, 0], label: 'On the backdrop', params: { mode: 'normal' } },
        { ...OUT, at: [640, 0] },
      ],
      ['sky>over.background', 'tear>over.foreground', 'over>out'],
      { width: 1280, height: 720, duration: 4, loop: false },
    ),
  }),

  make({
    id: 'sand-and-water',
    title: 'Sand and water',
    group: '3D',
    description: 'A cube of sand and a ball of water fall onto each other. Change what each is made of on Set Material.',
    graph: build(
      'Sand and water',
      [
        { id: 'cube', type: 'object-3d', at: [0, 0], label: 'Cube', params: { shape: 'cube', rotX: 0, rotY: 0, rotZ: 0, objectScale: 0.7, posX: -0.4, posY: -0.45 } },
        { id: 'ball', type: 'object-3d', at: [0, 420], label: 'Ball', params: { shape: 'sphere', rotX: 0, rotY: 0, rotZ: 0, objectScale: 0.5, posX: 0.1, posY: 1.1 } },
        { id: 'sandPts', type: 'to-points', at: [320, 0], label: 'Fill the cube', params: { from: 'model', where: 'inside', count: 6000 } },
        { id: 'waterPts', type: 'to-points', at: [320, 420], label: 'Fill the ball', params: { from: 'model', where: 'inside', count: 5000 } },
        { id: 'sand', type: 'set-material', at: [640, 0], label: 'Sand', params: { material: 'sand' } },
        { id: 'water', type: 'set-material', at: [640, 420], label: 'Water', params: { material: 'liquid' } },
        { id: 'both', type: 'combine-points', at: [960, 210], label: 'Sand and water together' },
        { id: 'sim', type: 'simulate-materials', at: [1280, 210], label: 'Simulate', params: { simulation: 'live', splitOutputs: true, detail: 'draft' } },
        { id: 'cam', type: 'camera', at: [1280, 520], label: 'Camera', params: { rig: 'orbit', elevation: 14, azimuth: -20, distance: 6, fov: 40, targetY: -0.2 } },
        { id: 'draw', type: 'draw-points', at: [1600, 210], label: 'Draw the sand', params: {} },
        { id: 'surface', type: 'liquid-surface', at: [1600, 520], label: 'Draw the water', params: { look: 'water' } },
        { id: 'sky', type: 'gradient', at: [1600, -200], label: 'Backdrop', params: { angle: 90, colors: [[0.14, 0.17, 0.26], [0.45, 0.55, 0.7]] } },
        { id: 'comp', type: 'merge', at: [1920, 210], label: 'Add the sand', params: { mode: 'normal' } },
        { id: 'comp2', type: 'merge', at: [2240, 210], label: 'Add the water', params: { mode: 'normal' } },
        { ...OUT, at: [2560, 210] },
      ],
      ['cube.model>sandPts.model', 'ball.model>waterPts.model', 'sandPts.points>sand.points', 'waterPts.points>water.points', 'sand.points>both.points', 'water.points>both.points', 'both.points>sim.points', 'sim.solids>draw.points', 'sim.liquid>surface.points', 'cam.camera>draw.camera', 'cam.camera>surface.camera', 'sky>comp.background', 'draw>comp.foreground', 'comp>comp2.background', 'surface>comp2.foreground', 'comp2>out'],
      { width: 1280, height: 720, duration: 4, loop: false },
    ),
  }),

  make({
    id: 'ball-through-sand',
    title: 'Ball through sand',
    group: '3D',
    description: 'A ball rolls sideways through a pile of sand and pushes it aside. Click Material Solver: the ball is ticked under Things in the way.',
    graph: build(
      'Ball through sand',
      [
        { id: 'pile', type: 'object-3d', at: [0, 0], label: 'Pile of sand', params: { shape: 'cube', rotX: 0, rotY: 0, rotZ: 0, objectScale: 0.9, posX: 0, posY: -0.505 } },
        { id: 'sandPts', type: 'to-points', at: [320, 0], label: 'Fill the pile', params: { from: 'model', where: 'inside', count: 12000 } },
        { id: 'sand', type: 'set-material', at: [640, 0], label: 'Sand', params: { material: 'sand' } },
        { id: 'move', type: 'animate', at: [0, 420], label: 'Ball moves sideways', params: { wave: 'saw-up', from: -1.3, to: 1.3, cycles: 1 } },
        { id: 'ball', type: 'object-3d', at: [320, 420], label: 'Ball', params: { shape: 'sphere', rotX: 0, rotY: 0, rotZ: 0, objectScale: 0.3, posX: -1.3, posY: -0.7, baseColor: [0.9, 0.3, 0.25, 1] } },
        { id: 'sim', type: 'simulate-materials', at: [960, 0], label: 'Simulate', params: { detail: 'draft' } },
        { id: 'cam', type: 'camera', at: [960, 420], label: 'Camera', params: { rig: 'orbit', elevation: 22, azimuth: -18, distance: 6, fov: 40, targetY: -0.5 } },
        { id: 'draw', type: 'draw-points', at: [1280, 0], label: 'Draw the sand', params: {} },
        { id: 'sky', type: 'gradient', at: [1280, -200], label: 'Backdrop', params: { angle: 90, colors: [[0.14, 0.17, 0.26], [0.45, 0.55, 0.7]] } },
        { id: 'comp', type: 'merge', at: [1600, 0], label: 'Add the sand', params: { mode: 'normal' } },
        { id: 'comp2', type: 'merge', at: [1920, 0], label: 'Add the ball', params: { mode: 'normal' } },
        { ...OUT, at: [2240, 0] },
      ],
      ['pile.model>sandPts.model', 'sandPts.points>sand.points', 'sand.points>sim.points', 'ball.model>sim.things', 'move.value>ball.posX', 'sim.points>draw.points', 'cam.camera>draw.camera', 'cam.camera>ball.camera', 'sky>comp.background', 'draw>comp.foreground', 'comp>comp2.background', 'ball>comp2.foreground', 'comp2>out'],
      { width: 1280, height: 720, duration: 5, loop: false },
    ),
  }),

  make({
    id: 'lit-logo',
    title: 'Lit 2D logo',
    group: '3D',
    description: 'Flat text turned into a bevelled gold object lit by a sweeping light. Replace the text with your logo.',
    graph: build(
      'Lit 2D logo',
      [
        { id: 'logo', type: 'text', params: { text: 'LOGO', fontSize: 300, weight: 900 }, label: 'Your logo here' },
        { id: 'mat', type: 'material', params: { model: 'metal', baseColor: gold, roughness: 0.25, metallic: 1 } },
        { id: 'lit', type: 'material-2d', params: { bevelWidth: 22, depth: 1.2, sweep: 1, shadow: 0.6 } },
        { id: 'bg', type: 'gradient', params: { kind: 'radial', scale: 1.4 } },
        { id: 'comp', type: 'merge', params: { mode: 'normal' } },
        OUT,
      ],
      ['logo>lit', 'mat.material>lit.material', 'bg>comp.background', 'lit>comp.foreground', 'comp>out'],
    ),
  }),

  make({
    id: 'falling-shapes',
    title: 'Falling shapes',
    group: '3D',
    description: 'Five shapes drop onto a floor, bounce and settle, all in one SDF Scene. Open the scene and click the Physics node to change them.',
    graph: {
      schema: 'rsmps/graph',
      version: 2,
      name: 'Falling shapes',
      project: { ...PROJECT, width: 960, height: 720, duration: 4, loop: true },
      nodes: [fallingShapesScene({ x: 0, y: 0 }), { id: 'out', type: 'image-out', x: 300, y: 0, params: {} }],
      edges: [{ id: 'e1', from: { node: 'scene', port: 'image' }, to: { node: 'out', port: 'image' } }],
    },
  }),

  make({
    id: 'things-floating',
    title: 'Things floating in water',
    group: '3D',
    description: 'A box of water with a cube that floats and a ball that sinks. Press play. Select the cube or the ball and open Put in liquid to change what it does.',
    graph: build(
      'Things floating in water',
      [
        {
          id: 'liq',
          type: 'liquid-3d',
          label: 'Water',
          params: {
            look: 'water',
            start: 'dam',
            amount: 2,
            quality: 'phone',
            floaters: [
              { shape: 'box', size: [0.7, 0.7, 0.7], pos: [-0.45, 0.9, 0], rot: [0, 30, 0], heavy: 'floats' },
              { shape: 'sphere', size: [0.3, 1, 1], pos: [0.45, 1.2, 0.1], rot: [0, 0, 0], heavy: 'sinks' },
            ],
          },
        },
        { id: 'cam', type: 'camera', params: { projection: 'perspective', fov: 38, elevation: 22, distance: 4.8, targetY: -0.15, rig: 'orbit' } },
        { id: 'bg', type: 'solid', params: { color: [0.82, 0.88, 0.94, 1] }, label: 'Background' },
        { id: 'cube', type: 'object-3d', label: 'Floating cube', params: { shape: 'cube', objectScale: 0.37, posX: -0.45, posY: 0.9, posZ: 0, rotY: 30, baseColor: [0.95, 0.5, 0.3, 1] } },
        { id: 'ball', type: 'object-3d', label: 'Sinking ball', params: { shape: 'sphere', objectScale: 0.32, posX: 0.45, posY: 1.2, posZ: 0.1, baseColor: [0.35, 0.6, 0.95, 1] } },
        { id: 'stack', type: 'stack' },
        OUT,
      ],
      [
        'cam.camera>liq.camera',
        'cam.camera>cube.camera',
        'cam.camera>ball.camera',
        'liq.motion1>cube.xform@motion',
        'liq.motion2>ball.xform@motion',
        'bg>stack.images',
        'cube>stack.images',
        'ball>stack.images',
        'liq>stack.images',
        'stack>out',
      ],
      { width: 960, height: 720, duration: 4, loop: true },
    ),
  }),

  make({
    id: 'marker-object',
    title: 'An object standing on a marker',
    group: '3D',
    description: 'Augmented reality with a printed marker. Put a Camera In (back camera) in place of the marker picture, print the marker from Marker Camera, and walk round it.',
    graph: build(
      'An object standing on a marker',
      [
        { id: 'cam', type: 'marker', params: { marker: '1', fill: 0.3 }, label: 'Replace with a Camera In (back camera)' },
        { id: 'track', type: 'marker-camera', params: { marker: 'any', fov: 45, objectSize: 1, floor: -0.55, lost: 'fade' }, label: 'Print the marker here' },
        { id: 'obj', type: 'object-3d', params: { shape: 'cube', rotX: 0, rotY: 30, rotZ: 0, baseColor: gold } },
        { id: 'comp', type: 'merge', params: { mode: 'normal' } },
        OUT,
      ],
      ['cam>track', 'track.camera>obj.camera', 'track.picture>obj.size', 'track.picture>comp.background', 'obj>comp.foreground', 'comp>out'],
    ),
  }),

  make({
    id: 'picture-in-picture',
    title: 'Picture in picture',
    group: 'Video art',
    description: 'Your screen or a window fills the picture with your webcam small in the corner, like a streamer. Select Screen Capture and press Choose what to capture. Move the webcam in the Transform node.',
    needs: 'screen',
    graph: build(
      'Picture in picture',
      [
        { id: 'screen', type: 'screen-in', label: 'What you show (press Choose what to capture)' },
        { id: 'cam', type: 'camera-in', label: 'Your camera' },
        { id: 'small', type: 'transform', params: { scale: 0.26, translate: [0.355, 0.33] }, label: 'Make the webcam small' },
        { id: 'both', type: 'merge', label: 'Camera In on top of the screen' },
        OUT,
      ],
      ['screen>both.background', 'cam>small.image', 'small>both.foreground', 'both>out'],
    ),
  }),

  make({
    id: 'stream-alerts',
    title: 'Stream alerts over your camera',
    group: 'Video art',
    description: 'Your webcam with a stream alerts overlay on top, and the alert sounds sent to the Audio Output. Paste your overlay link into URL on Browser Source. Desktop app only.',
    needs: 'camera',
    requires: ['webpage-in'],
    graph: build(
      'Stream alerts over your camera',
      [
        { id: 'cam', type: 'camera-in', label: 'Your camera' },
        { id: 'page', type: 'webpage-in', label: 'Paste your overlay link into URL' },
        { id: 'both', type: 'merge', label: 'Alerts on top of your camera' },
        OUT,
        { id: 'sound', type: 'audio-out', label: 'Alert sounds go here' },
      ],
      ['cam>both.background', 'page.image>both.foreground', 'both>out', 'page.audio>sound.audio'],
    ),
  }),

  make({
    id: 'camera-rain',
    title: 'Rain on your camera',
    group: 'Video art',
    description: 'It rains in your room: drops splash on you and the floor and pass behind you, using live depth. Allow the camera and press play.',
    needs: 'camera',
    graph: build(
      'Rain on your camera',
      [
        { id: 'cam', type: 'camera-in', label: 'Your camera (or swap for a video)' },
        { id: 'depth', type: 'depth-live' },
        { id: 'rain', type: 'rain-on-depth', params: { size: 1.4, streak: 1.6, opacity: 0.6, lit: 0.7, splashDetail: 1 } },
        OUT,
      ],
      ['cam>depth.image', 'cam>rain.image', 'depth.depth>rain.depth', 'rain>out'],
    ),
  }),

  make({
    id: 'camera-smoke',
    title: 'Smoke portrait',
    group: 'Video art',
    description: 'You, made of smoke in 3D, live: drag Turn to look around yourself and set the light and the wind. Move Farthest until only you are left. Allow the camera and press play.',
    needs: 'camera',
    graph: build(
      'Smoke portrait',
      [
        { id: 'cam', type: 'camera-in', label: 'Your camera (or swap for a video)' },
        { id: 'depth', type: 'depth-live' },
        { id: 'smoke', type: 'smoke-from-depth' },
        OUT,
      ],
      ['cam>depth.image', 'cam>smoke.image', 'depth.depth>smoke.depth', 'smoke>out'],
    ),
  }),

  make({
    id: 'camera-fire',
    title: 'Burning portrait',
    group: 'Video art',
    description: 'You, on fire, live: heavy smoke slides off you and flames lick at your outline. Move Farthest until only you are left. Allow the camera and press play.',
    needs: 'camera',
    graph: build(
      'Burning portrait',
      [
        { id: 'cam', type: 'camera-in', label: 'Your camera' },
        { id: 'depth', type: 'depth-live' },
        { id: 'fire', type: 'depth-fire-smoke', params: { fire: 0.55 } },
        OUT,
      ],
      ['cam>depth.image', 'cam>fire.image', 'depth.depth>fire.depth', 'fire>out'],
    ),
  }),

  make({
    id: 'relight-video',
    title: 'Relight a video',
    group: 'Video art',
    description: 'New light on your camera or your own video, with shadows and glow from depth. Allow the camera and press play, then select the Light and move it around.',
    needs: 'camera',
    graph: build(
      'Relight a video',
      [
        { id: 'cam', type: 'camera-in', label: 'Your camera (or swap for a video)', at: [0, 0] },
        { id: 'depth', type: 'depth-live', at: [320, 0] },
        { id: 'lamp', type: 'light-3d', params: { ...VIDEO_LAMP, color: [...VIDEO_LAMP.color] }, at: [320, 380] },
        { id: 'relight', type: 'relight', at: [640, 0] },
        { ...OUT, at: [960, 0] },
      ],
      ['cam>depth.image', 'cam>relight.image', 'depth.depth>relight.depth', 'lamp.model>relight.lights', 'relight>out'],
    ),
  }),

  make({
    id: 'three-point-light',
    title: 'Three-point light',
    group: '3D',
    description: 'A character on a floor lit by a warm Key, a cool Fill and a Rim light from behind. Tap a lamp on the picture and drag it, also behind the figure.',
    graph: threePointTemplate(),
  }),

  make({
    id: 'camera-mocap',
    title: 'Camera motion capture',
    group: '3D',
    description: 'A 3D character copies your moves. Stand back so your whole body shows, press play, and move. Swap the camera for a video to capture from a clip.',
    needs: 'camera',
    graph: build(
      'Camera motion capture',
      [
        { id: 'cam', type: 'camera-in', label: 'Your camera (or swap for a video)' },
        { id: 'body', type: 'body-pose', params: { people: 1, smoothing: 0.5, draw: true } },
        { id: 'who', type: 'character-3d' },
        OUT,
      ],
      ['cam>body.image', 'body.body>who.pose', 'who>out'],
    ),
  }),

  make({
    id: 'finger-frame',
    title: 'Effect in a finger frame',
    group: 'Video art',
    description: 'Hold up both thumbs and index fingers: your camera turns to pixels only inside them. Swap Pixelate for any effect. Allow the camera and press play.',
    needs: 'camera',
    graph: build(
      'Effect in a finger frame',
      [
        { id: 'cam', type: 'camera-in', label: 'Your camera (or swap for a video)' },
        { id: 'hand', type: 'hand-track' },
        { id: 'fx', type: 'pixelate', label: 'Pixelate (swap for any effect)', params: { height: 64 } },
        OUT,
      ],
      ['cam>hand.image', 'cam>fx', 'hand.mask>fx.mask', 'fx>out'],
    ),
  }),

  make({
    id: 'cat-copies-a-cat',
    title: 'Cat copies a cat',
    group: '3D',
    description: 'A 3D cat copies the moves of a real cat or dog. Drop your own cat video or photo on the Media In node.',
    needs: 'clip',
    graph: build(
      'Cat copies a cat',
      [
        { id: 'pic', type: 'media-in', label: 'Drop your cat video or photo here' },
        { id: 'real', type: 'animal-pose', params: { count: 1, smoothing: 0.5, draw: true } },
        { id: 'toy', type: 'animal-3d' },
        OUT,
      ],
      ['pic>real.image', 'real.animal>toy.animal', 'toy>out'],
    ),
  }),

  make({
    id: 'flag-in-the-wind',
    title: 'Flag in the wind',
    group: '3D',
    description: 'A flag on a pole waves in the wind with your picture on it. Swap the gradient and text for your own picture or video.',
    graph: build(
      'Flag in the wind',
      [
        { id: 'sky', type: 'gradient', params: { angle: 0 }, label: 'Your picture here' },
        { id: 'txt', type: 'text', params: { text: 'HELLO', fontSize: 260, weight: 900, color: [1, 1, 1, 1] } },
        { id: 'art', type: 'merge', label: 'Picture on the flag' },
        { id: 'flag', type: 'flag', params: { wind: 4, width: 2.2 } },
        OUT,
      ],
      ['sky>art.background', 'txt>art.foreground', 'art>flag.color', 'flag>out'],
      { duration: 8, loop: false },
    ),
  }),

  // Shelved: Neural cloth is switched off (src/engine/lib/cloth/neural/flag.ts)
  ...(NEURAL_CLOTH_ENABLED ? [make({
    id: 'neural-cloth-flag',
    title: 'Neural cloth flag',
    group: '3D',
    description: 'A flag worked out with the Neural solver: finer, more natural folds. Select the Flag and press Download Neural solver once (0.5 MB); it then simulates before it plays.',
    graph: shownAdvanced('flag', build(
      'Neural cloth flag',
      [
        { id: 'sky', type: 'gradient', params: { angle: 0 }, label: 'Your picture here' },
        { id: 'txt', type: 'text', params: { text: 'HELLO', fontSize: 260, weight: 900, color: [1, 1, 1, 1] } },
        { id: 'art', type: 'merge', label: 'Picture on the flag' },
        { id: 'flag', type: 'flag', label: 'Neural flag', params: { wind: 3, width: 2.2, solver: 'neural', quality: 'phone' } },
        OUT,
      ],
      ['sky>art.background', 'txt>art.foreground', 'art>flag.color', 'flag>out'],
      { duration: 4, loop: false },
    )),
  })] : []),

  make({
    id: 'caped-hero',
    title: 'Caped hero',
    group: '3D',
    description: 'A 3D mannequin with a cape that hangs from its shoulders and flutters in the wind. Wire a Body Pose in to make the hero move.',
    graph: build(
      'Caped hero',
      [
        { id: 'hero', type: 'character-3d', label: 'Hero (wire a Body Pose in to move it)' },
        { id: 'cape', type: 'cape', params: { wind: 2.5, gusts: 0.4, color: [0.78, 0.08, 0.16, 1] } },
        OUT,
      ],
      ['hero.model>cape.character', 'cape>out'],
      { duration: 8, loop: false },
    ),
  }),

  make({
    id: 'cube-riding-a-loop',
    title: 'Cube riding a loop',
    group: '3D',
    description: 'A cube rides round a loop and turns to face where it is going. Change the shape on 3D Path (oval, figure eight, spiral...), or wire a path from Draw Path instead.',
    graph: placed(
      build(
        'Cube riding a loop',
        [
          { id: 'path', type: 'path-3d', label: 'The route (pick a shape)', params: { shape: 'circle', size: 4 } },
          { id: 'ride', type: 'follow-path', label: 'Rides the route' },
          { id: 'view', type: 'camera', label: 'Camera', params: { rig: 'orbit', distance: 7, elevation: 35 } },
          { id: 'cube', type: 'object-3d', label: 'Cube', params: { shape: 'cube', objectScale: 0.7 } },
          OUT,
        ],
        ['path.path>ride.path', 'ride.motion>cube.xform@motion', 'view.camera>cube.camera', 'cube>out'],
        { duration: 6, loop: true },
      ),
      { path: [0, 0], ride: [300, 0], view: [300, 260], cube: [620, 60], out: [900, 60] },
    ),
  }),

  make({
    id: 'fly-through-camera',
    title: 'Fly-through camera',
    group: '3D',
    description: 'A camera flies down a straight route past some 3D objects, looking ahead as it goes, and comes back. Change the route on 3D Path, or the objects in each 3D Object.',
    graph: placed(
      build(
        'Fly-through camera',
        [
          { id: 'path', type: 'path-3d', label: 'The camera route (pick a shape)', params: { shape: 'line', size: 10, height: 0 } },
          { id: 'cam', type: 'path-camera', label: 'Flies along the route', params: { height: 0.4, fov: 60 } },
          { id: 'a', type: 'object-3d', label: 'Cube', params: { shape: 'cube', posX: -3, posZ: 1.5, objectScale: 0.7, baseColor: [0.95, 0.5, 0.3, 1] } },
          { id: 'b', type: 'object-3d', label: 'Cone', params: { shape: 'cone', posX: 0.5, posZ: -1.5, objectScale: 0.8, baseColor: [0.35, 0.8, 0.5, 1] } },
          { id: 'c', type: 'object-3d', label: 'Sphere', params: { shape: 'sphere', posX: 3.5, posZ: 1.5, objectScale: 0.7 } },
          { id: 'scene', type: 'scene-3d', label: 'All together' },
          OUT,
        ],
        ['path.path>cam.path', 'a.model>scene.models', 'b.model>scene.models', 'c.model>scene.models', 'cam.camera>scene.camera', 'scene>out'],
        { duration: 8, loop: true },
      ),
      { path: [0, 0], cam: [300, 0], a: [300, 220], b: [300, 440], c: [300, 660], scene: [620, 220], out: [900, 220] },
    ),
  }),

  make({
    id: 'frozen-in-space',
    title: 'Frozen in space',
    group: '3D',
    description: 'A cube glides across a 3D room filmed by a slowly moving camera and leaves cube statues standing in the room behind it. Press play, then swap the cube for your own video.',
    graph: frozenInSpaceGraph(),
  }),

  make({
    id: 'neon-tube-drawing-on',
    title: 'Neon tube drawing on',
    group: '3D',
    description: 'A glowing neon tube draws itself along a spiral, over and over. Change the shape on 3D Path, the thickness and color on Tube Along Path, or draw your own path.',
    graph: placed(
      build(
        'Neon tube drawing on',
        [
          { id: 'path', type: 'path-3d', label: 'The route (pick a shape)', params: { shape: 'spiral', size: 3, height: 3, turns: 3 } },
          { id: 'grow', type: 'animate', label: 'How much is drawn (0 to 1)', params: { wave: 'saw-up', from: 0, to: 1, cycles: 1 } },
          { id: 'tube', type: 'tube-path', label: 'The neon tube', params: { radius: 0.09, flat: true, color: [0.15, 0.9, 1, 1], viewElevation: 18 } },
          { id: 'glow', type: 'glow', label: 'Neon glow' },
          { id: 'night', type: 'solid', label: 'Night', params: { color: [0.02, 0.02, 0.06, 1] } },
          { id: 'over', type: 'merge', label: 'Tube over the night' },
          OUT,
        ],
        ['path.path>tube.path', 'grow.value>tube.grow', 'tube>glow', 'glow>over.foreground', 'night>over.background', 'over>out'],
        { duration: 5, loop: true },
      ),
      { path: [0, 0], grow: [0, 280], tube: [300, 80], glow: [580, 80], night: [580, 300], over: [860, 120], out: [1120, 120] },
    ),
  }),

  make({
    id: 'floating-objects',
    title: 'Floating objects',
    group: '3D',
    description: 'A lake with a ball that floats and a box that sinks. Both fall in with a splash. Press play. To add your own, select a 3D Object and press Put in water.',
    graph: build(
      'Floating objects',
      [
        { id: 'cam', type: 'camera', label: 'Camera', params: { projection: 'perspective', rig: 'orbit', fov: 40, elevation: 10, distance: 8, targetY: -0.1 } },
        { id: 'lake', type: 'water-surface', label: 'Water', params: { preset: 'lake' } },
        { id: 'ball', type: 'object-3d', label: 'Floating ball', params: { shape: 'sphere', objectScale: 0.5, posX: -1.4, posY: 0, baseColor: [1, 0.45, 0.2, 1] } },
        { id: 'box', type: 'object-3d', label: 'Sinking box', params: { shape: 'cube', objectScale: 0.5, posX: 1.4, posY: 0, baseColor: [0.3, 0.5, 1, 1] } },
        {
          id: 'phys',
          type: 'physics',
          label: 'Physics',
          params: {
            bodies: [
              { shape: 'sphere', size: [0.475, 1, 1], pos: [-1.4, 0.875, 0], rot: [25, 35, 0], vel: [0, 0, 0], spin: [0, 0, 0], mass: 1, bounce: 0.5, friction: 0.6, kind: 'dynamic' },
              { shape: 'box', size: [0.95, 0.95, 0.95], pos: [1.4, 0.875, 0], rot: [25, 35, 0], vel: [0, 0, 0], spin: [0, 0, 0], mass: 1, bounce: 0.5, friction: 0.6, kind: 'dynamic', sinks: true },
            ],
          },
        },
        { id: 'stack', type: 'stack', label: 'Water and objects' },
        OUT,
      ],
      [
        'cam.camera>lake.camera',
        'cam.camera>ball.camera',
        'cam.camera>box.camera',
        'lake.water>phys.water',
        'phys.motion1>ball.xform@motion',
        'phys.motion2>box.xform@motion',
        'lake.image>stack.images',
        'ball.image>stack.images',
        'box.image>stack.images',
        'stack>out',
      ],
      { duration: 6, loop: false },
    ),
  }),

  make({
    id: 'ragdoll-fall',
    title: 'Ragdoll fall',
    group: '3D',
    description: 'The built-in mannequin is hit in the left shoulder from the front one second in, goes limp and falls. Change Start at, or drag the red dot and arrow on the Ragdoll node. Press play.',
    graph: build(
      'Ragdoll fall',
      [
        { id: 'fall', type: 'ragdoll', label: 'Ragdoll', params: { startAt: 1, hitOn: true, hitPart: 'leftShoulder', hitDir: [0, 0, -1], hitStrength: 12 } },
        { id: 'who', type: 'character-3d' },
        OUT,
      ],
      ['fall.ragdoll>who.ragdoll', 'who>out'],
      { duration: 4, loop: false },
    ),
  }),

  make({
    id: 'mountain-landscape',
    title: 'Mountain landscape with lakes',
    group: '3D',
    description: 'A turning mountain range with snowy peaks and lakes in the valleys, all made from black Terrain nodes. Change the Seed on Mountains for another range.',
    graph: build(
      'Mountain landscape with lakes',
      [
        { id: 'mtn', type: 'terrain-mountains', params: { seed: 2 } },
        { id: 'lake', type: 'water-surface', params: { preset: 'lake' } },
        { id: 'land', type: 'terrain-3d', params: { spin: 1 } },
        OUT,
      ],
      ['mtn.terrain>land.terrain', 'lake.water>land.water', 'land>out'],
    ),
  }),

  make({
    id: 'mountain-from-model',
    title: 'Mountain from a model',
    group: '3D',
    description: 'A rock is pressed into rolling hills like a stamp, then rain weathers it into a mountain. Swap the Rock for any 3D shape, or move and size it on Terrain Stamp.',
    graph: build(
      'Mountain from a model',
      [
        { id: 'rock', type: 'rock', params: { seed: 5 } },
        { id: 'hills', type: 'terrain-hills', params: { seed: 4 }, at: [0, 420] },
        { id: 'stamp', type: 'terrain-stamp', params: { size: 0.55, blend: 0.5 } },
        { id: 'rain', type: 'terrain-erosion' },
        { id: 'land', type: 'terrain-3d', params: { spin: 1 } },
        OUT,
      ],
      ['hills.terrain>stamp.terrain', 'rock.model>stamp.model', 'stamp.terrain>rain.terrain', 'rain.terrain>land.terrain', 'land>out'],
    ),
  }),

  make({
    id: 'mountain-coast',
    title: 'Ice-age mountains by the sea',
    group: '3D',
    description: 'Mountains carved by glaciers, with snow on the heights, a sandy coast and a sea. Change the Seed on Mountains for another land, or move Sea level and Snow line.',
    graph: build(
      'Ice-age mountains by the sea',
      [
        { id: 'mtn', type: 'terrain-mountains', params: { seed: 2 } },
        { id: 'ice', type: 'terrain-glacier' },
        { id: 'snow', type: 'terrain-snow' },
        { id: 'coast', type: 'terrain-coastline', params: { sea: 0.5 } },
        { id: 'land', type: 'terrain-3d', params: { spin: 1 } },
        OUT,
      ],
      ['mtn.terrain>ice.terrain', 'ice.terrain>snow.terrain', 'snow.terrain>coast.terrain', 'coast.terrain>land.terrain', 'coast.water>land.water', 'land>out'],
    ),
  }),

  make({
    id: 'face-capture-avatar',
    title: 'Face capture avatar',
    group: '3D',
    description: 'A 3D character copies your face: blinks, smiles, an open mouth and how you turn your head. Face the camera with light on your face and press play. Swap the camera for a video to capture from a clip.',
    needs: 'camera',
    graph: build(
      'Face capture avatar',
      [
        { id: 'cam', type: 'camera-in', label: 'Your camera (or swap for a video)' },
        { id: 'face', type: 'face-capture', params: { faces: 1, smoothing: 0.5, draw: true } },
        { id: 'who', type: 'character-3d', params: FRAME_HEAD },
        OUT,
      ],
      ['cam>face.image', 'face.face>who.face', 'who>out'],
    ),
  }),

  make({
    id: 'cube-on-scope',
    title: 'Draw a spinning cube on an oscilloscope',
    group: '3D',
    description: 'A cube turns its outlines into a sound that an oscilloscope draws. Press Play and turn the sound up. Swap the cube for any picture.',
    graph: build(
      'Draw a spinning cube on an oscilloscope',
      [
        { id: 'obj', type: 'object-3d', params: { shape: 'cube', rotX: 25, rotY: 30, rotZ: 0, spinY: 1, baseColor: gold }, label: 'Replace with any picture' },
        { id: 'lines', type: 'outlines-to-sound', params: { speed: 50, inner: true } },
        { id: 'scope', type: 'oscilloscope', params: { style: 'xy', background: [0, 0, 0, 1], glow: 0.8, thickness: 3 } },
        { id: 'speakers', type: 'audio-out', params: { gain: -12 } },
        OUT,
      ],
      ['obj.image>lines.image', 'obj.depth>lines.depth', 'lines.audio>scope.audio', 'lines.audio>speakers.audio', 'scope>out'],
    ),
  }),

  /* ------------------------------------------ Paper & scan ------------------------------------------ */
  make({ id: 'scan-cleanup', title: 'Scanned drawing cleanup', group: 'Paper & scan', description: 'Photos or scans of pencil drawings: remove the paper, keep the line.', needs: 'photos', graph: builtin('scanned-drawing-cleanup') }),
  make({ id: 'scan-relief', title: 'Scan line relief', group: 'Paper & scan', description: 'Turns scanned lines into lit, raised relief.', needs: 'photos', graph: builtin('scan-line-relief') }),

  /* ------------------------------------------ Design ------------------------------------------ */
  make({
    id: 'poster-in-layers',
    title: 'Poster in layers',
    group: 'Design',
    description: 'A sunset poster in one layer stack: sky gradient, sun shape, drawn hills and birds, a title and grain on top. Open layers on Poster to hide, move or swap them.',
    graph: posterInLayersGraph(),
  }),
  make({
    id: 'sticker-sheet',
    title: 'Sticker sheet',
    group: 'Design',
    description: 'Six drawn stickers with a white rim and a soft shadow on a plain page. Select Six stickers and draw another: it gets the same rim and shadow.',
    graph: stickerSheetGraph(),
  }),

  /* ------------------------------------------ Audio-reactive ------------------------------------------ */
  make({
    id: 'pulse-circle',
    title: 'Pulse to the beat',
    group: 'Audio-reactive',
    description: 'A circle that swells with the loudness of your clip. Drop a clip with sound on the Media In node.',
    needs: 'sound',
    graph: build(
      'Pulse to the beat',
      [
        { id: 'src', type: 'media-in', label: 'Drop your clip with sound here' },
        { id: 'level', type: 'audio-level', params: { attack: 10, release: 160 } },
        { id: 'bg', type: 'gradient', params: { kind: 'radial', scale: 1.3 } },
        { id: 'dot', type: 'shape', params: { kind: 'ellipse', width: 0.2, height: 0.2, fill: [1, 0.55, 0.25, 1] } },
        { id: 'comp', type: 'merge', params: { mode: 'normal' } },
        { id: 'glow', type: 'bloom', params: { intensity: 0.8 } },
        OUT,
      ],
      ['src.audio>level.audio', 'level.level>dot.width', 'level.level>dot.height', 'bg>comp.background', 'dot>comp.foreground', 'comp>glow', 'glow>out'],
    ),
  }),

  make({
    id: 'scope-waterfall',
    title: 'Scope Waterfall',
    group: 'Audio-reactive',
    description: 'A glowing sound line with its past stacked behind it, like a ridge-line album cover. Swap the Oscillator for your sound.',
    graph: build(
      'Scope Waterfall',
      [
        { id: 'tone', type: 'oscillator', params: { wave: 'triangle', frequency: 180 }, label: 'Replace with your sound' },
        { id: 'scope', type: 'oscilloscope', params: { background: [0, 0, 0, 0], gain: -10, auto: true, window: 30, thickness: 3, glow: 0.8 } },
        { id: 'stack', type: 'infinite-zoom', params: { scale: 0.92, centre: [0.5, 0.465], levels: 16, delay: 2, fade: 0.05, hueStep: 4, dissolve: 0.05 } },
        { id: 'bg', type: 'color', params: { color: [0.01, 0.01, 0.03, 1] } },
        { id: 'comp', type: 'merge', params: { mode: 'normal' } },
        OUT,
      ],
      ['tone.audio>scope.audio', 'scope>stack', 'bg.color>comp.background', 'stack>comp.foreground', 'comp>out'],
    ),
  }),

  make({
    id: 'spiral-wobble',
    title: 'Spiral that wobbles with the music',
    group: 'Audio-reactive',
    description: 'A picture spiraling in and in, with the edge of every copy moving like the sound. Swap the Oscillator for your sound and the colored cells for your picture.',
    graph: build(
      'Spiral that wobbles with the music',
      [
        { id: 'pic', type: 'voronoi', params: { mode: 'cells', scale: 60, motion: 0 }, label: 'Replace with your picture' },
        { id: 'tone', type: 'oscillator', params: { wave: 'triangle', frequency: 180 }, label: 'Replace with your sound' },
        { id: 'scope', type: 'oscilloscope', params: { gain: 0, window: 25 } },
        { id: 'spiral', type: 'droste', params: { arms: 1, zoom: 1, edgeAmount: 0.5 } },
        OUT,
      ],
      ['pic>spiral.image', 'tone.audio>scope.audio', 'scope.wave>spiral.edge', 'spiral>out'],
    ),
  }),

  /* ------------------------------------------ Editing ------------------------------------------ */
  make({
    id: 'cut-with-transition',
    title: 'Cut with a custom transition',
    group: 'Video art',
    description: 'Two clips on a Media Timeline with an iris transition on the cut, built in its own frame. Put your clips in place of the two pictures.',
    graph: cutTransitionGraph(),
  }),

  /* ------------------------------------------ Color ------------------------------------------ */
  make({
    id: 'grade-a-clip',
    title: 'Grade a clip',
    group: 'Color',
    description: 'White balance, exposure, color wheels and curves in one frame called Grade. Nothing changes until you move a slider.',
    needs: 'clip',
    graph: gradeClipGraph(),
  }),
  make({
    id: 'teal-orange',
    title: 'Teal and orange grade',
    group: 'Color',
    description: 'The classic split-tone look on a colorful test field. Move the same nodes in front of your clip.',
    graph: build(
      'Teal and orange grade',
      [
        { id: 'src', type: 'voronoi', params: { mode: 'cells', scale: 160, motion: 0 }, label: 'Replace with your clip' },
        { id: 'wheels', type: 'color-wheels', params: { liftColor: [0.4, 0.52, 0.56, 1], gainColor: [0.56, 0.5, 0.42, 1], contrast: 1.1, saturation: 1.1 } },
        { id: 'lv', type: 'levels', params: { gamma: 1.05 } },
        { id: 'vig', type: 'vignette', params: { amount: 0.35 } },
        OUT,
      ],
      ['src>wheels', 'wheels>lv', 'lv>vig', 'vig>out'],
    ),
  }),
  make({
    id: 'halftone-poster',
    title: 'Halftone poster',
    group: 'Color',
    description: 'Newsprint dots in cyan, magenta, yellow and black from a smooth gradient.',
    graph: build(
      'Halftone poster',
      [
        { id: 'src', type: 'gradient', params: { kind: 'radial', scale: 1.2 }, label: 'Replace with your picture' },
        { id: 'ht', type: 'halftone', params: { mode: 'cmyk', dotSize: 10 } },
        OUT,
      ],
      ['src>ht', 'ht>out'],
    ),
  }),

  make({
    id: 'wrapped-color-cycle',
    title: 'Neon color cycle',
    group: 'Color',
    description: 'Your clip repainted in flowing neon bands of green, pink, violet and orange, with a soft glow and grain. Change Colors on the Color Cycle node.',
    needs: 'clip',
    graph: build(
      'Neon color cycle',
      [
        { id: 'src', type: 'gradient', params: { kind: 'radial', scale: 1.1 }, label: 'Replace with your clip' },
        { id: 'soft', type: 'blur', label: 'Softer bands: more blur', params: { radius: 6 } },
        { id: 'cycle', type: 'color-cycle', label: 'Colors: pick a look', params: { look: 'wrapped', hard: true } },
        { id: 'glow', type: 'bloom', label: 'Glow', params: { threshold: 0.5, radius: 28, intensity: 0.6 } },
        { id: 'grain', type: 'grain', params: { amount: 0.12 } },
        OUT,
      ],
      ['src>soft', 'soft>cycle', 'cycle>glow', 'glow>grain', 'grain>out'],
    ),
  }),
  make({
    id: 'wrapped-neon-background',
    title: 'Neon flow background',
    group: 'Color',
    description: 'A moving neon background of flowing green, pink, violet and orange bands. No clip needed. Change Colors or Bands on the Color Cycle node.',
    graph: build(
      'Neon flow background',
      [
        { id: 'src', type: 'noise', label: 'Moving shapes', params: { scale: 380, octaves: 3, evolution: 2 } },
        { id: 'cycle', type: 'color-cycle', label: 'Colors: pick a look', params: { look: 'wrapped', bands: 6, speed: 1, hard: true } },
        OUT,
      ],
      ['src>cycle', 'cycle>out'],
    ),
  }),

  /* ------------------------------------------ Film ------------------------------------------ */
  make({
    id: 'film-super8',
    title: 'Super 8 home movie',
    group: 'Film',
    description: 'Warm consumer film, a wide red halo, heavy grain, dust, an unsteady gate at 18 frames a second, a held camera and light leaks. Put your clip in place of the first node.',
    graph: build(
      'Super 8 home movie',
      [
        { id: 'src', type: 'voronoi', params: { mode: 'cells', scale: 160, motion: 0 }, label: 'Replace with your clip' },
        { id: 'shake', type: 'camera-shake', params: { look: 'calm' } },
        { id: 'stock', type: 'film-stock', params: { stock: 'gold200', exposure: 0.3 } },
        { id: 'halo', type: 'halation', params: { look: 'super8' } },
        { id: 'gauge', type: 'film-gauge', params: { gauge: 'super8', ownWeave: false } },
        { id: 'weave', type: 'gate-weave', params: { look: 'super8', rate: '18' } },
        { id: 'leak', type: 'light-leak', params: { look: 'subtle' } },
        OUT,
      ],
      ['src>shake', 'shake>stock', 'stock>halo', 'halo>gauge', 'gauge>weave', 'weave>leak', 'leak>out'],
    ),
  }),
  make({
    id: 'film-16-documentary',
    title: '16mm documentary',
    group: 'Film',
    description: 'Black-and-white 16mm from the shoulder: classic 400 stock, a white halo, visible grain, a nervous camera and a gate that never sits still.',
    graph: build(
      '16mm documentary',
      [
        { id: 'src', type: 'voronoi', params: { mode: 'cells', scale: 160, motion: 0 }, label: 'Replace with your clip' },
        { id: 'shake', type: 'camera-shake', params: { look: 'documentary' } },
        { id: 'stock', type: 'film-stock', params: { stock: 'bw400' } },
        { id: 'halo', type: 'halation', params: { look: 'bw' } },
        { id: 'gauge', type: 'film-gauge', params: { gauge: 'film16', ownWeave: false } },
        { id: 'weave', type: 'gate-weave', params: { look: 'film16' } },
        OUT,
      ],
      ['src>shake', 'shake>stock', 'stock>halo', 'halo>gauge', 'gauge>weave', 'weave>out'],
    ),
  }),
  make({
    id: 'film-35-cinema',
    title: '35mm cinema',
    group: 'Film',
    description: 'The quiet version: cinema daylight stock, the thin halo of 35mm, fine grain, a camera breathing on its tripod and a gate that is almost steady.',
    graph: build(
      '35mm cinema',
      [
        { id: 'src', type: 'voronoi', params: { mode: 'cells', scale: 160, motion: 0 }, label: 'Replace with your clip' },
        { id: 'shake', type: 'camera-shake', params: { look: 'tripod' } },
        { id: 'stock', type: 'film-stock', params: { stock: 'daylight250' } },
        { id: 'halo', type: 'halation', params: { look: 'film35' } },
        { id: 'gauge', type: 'film-gauge', params: { gauge: 'film35', ownWeave: false } },
        { id: 'weave', type: 'gate-weave', params: { look: 'camera35' } },
        OUT,
      ],
      ['src>shake', 'shake>stock', 'stock>halo', 'halo>gauge', 'gauge>weave', 'weave>out'],
    ),
  }),

  /* ------------------------------------------ Captions ------------------------------------------ */
  make({
    id: 'typing-title',
    title: 'Typing title',
    group: 'Captions',
    description: 'A title that types itself in, each letter in its own color, over a gradient. Change the words in the Text node.',
    graph: build(
      'Typing title',
      [
        { id: 'bg', type: 'gradient', params: { kind: 'linear', angle: 90 } },
        { id: 'type', type: 'write-on', params: { speed: 8, cursor: true } },
        { id: 'tint', type: 'letter-colors', params: { mode: 'gradient' } },
        { id: 'txt', type: 'text', params: { text: 'Hello, world', fontSize: 120, weight: 800, letterSpacing: 0.04 } },
        { id: 'comp', type: 'merge', params: { mode: 'normal' } },
        OUT,
      ],
      ['bg>txt.size', 'type.letters>tint.letters', 'tint.letters>txt.letters', 'bg>comp.background', 'txt>comp.foreground', 'comp>out'],
      { width: 1280, height: 720 },
    ),
  }),
  make({
    id: 'hand-drawn-title',
    title: 'Hand-drawn title',
    group: 'Captions',
    description: 'A handwritten word that draws itself over a soft background, then holds. Draw your own on The word; Writing speed sets the timing.',
    graph: handDrawnTitleGraph(),
  }),
  make({
    id: 'karaoke-captions',
    title: 'Karaoke captions',
    group: 'Captions',
    description: 'Word-by-word highlighted captions over a gradient. Type your lines in the Captions node or load a subtitle file.',
    graph: build(
      'Karaoke captions',
      [
        { id: 'bg', type: 'gradient', params: { kind: 'linear', angle: 90 } },
        { id: 'cap', type: 'subtitles', params: { preset: 'karaoke', mode: 'karaoke', position: 'center' } },
        { id: 'comp', type: 'merge', params: { mode: 'normal' } },
        OUT,
      ],
      ['bg>cap', 'bg>comp.background', 'cap>comp.foreground', 'comp>out'],
      { width: 720, height: 1280 },
    ),
  }),
  {
    id: 'trippy-kart',
    title: 'Trippy Kart',
    group: 'Games',
    kind: 'game',
    description: 'A neon kart race: drive the twisty road, grab the rainbow gems and finish 3 laps.',
    requires: ['game-controller', 'drive', 'race-track', 'track-view', 'lap-counter', 'last-frame', 'pickups', 'score-text', 'color-cycle', 'glow', 'chromatic-aberration'],
    graph: trippyKartGraph(),
  },
  {
    id: 'burrow',
    title: 'Burrow',
    group: 'Games',
    kind: 'game',
    description: 'A dig-and-build side view: walk the hills, dig down into caves for glowing crystals, and build steps back up.',
    requires: ['game-controller', 'platformer', 'last-frame', 'block-world', 'blocks-view', 'gradient', 'score-text'],
    graph: burrowGraph(),
  },
  {
    id: 'swarm-night',
    title: 'Swarm Night',
    group: 'Games',
    kind: 'game',
    description: 'Survive the swarm: walk a dark glowing field while waves of enemies close in, your weapon fires by itself, and gems you collect make you stronger.',
    requires: ['game-controller', 'arena-walker', 'horde', 'auto-attack', 'last-frame', 'gem-drops', 'health', 'game-timer', 'arena-view', 'score-text'],
    graph: swarmNightGraph(),
  },
  {
    id: 'walk-the-hills',
    title: 'Walk the hills',
    group: 'Games',
    kind: 'game',
    description: 'Walk a person over hills with the camera behind them. Arrow keys or the on-screen stick walk, Shift runs, Space jumps.',
    requires: ['game-controller', 'terrain-hills', 'walker', 'walk-run', 'character-3d', 'camera', 'terrain-3d', 'score-text'],
    graph: walkTerrainGraph(),
  },
  /* ------------------------------------------ Web pages ------------------------------------------ */
  {
    id: 'fall-through-pictures',
    title: 'Fall through pictures',
    group: 'Web pages',
    description: 'Scroll down and fall through your pictures: cloud gathers, each turns sharp, and you fly through it into the next.',
    requires: ['page-input', 'media-pick', 'depth-flight', 'cloud-tunnel', 'light-shafts', 'pointer-trail'],
    graph: fallThroughGraph(),
  },
  {
    id: 'live-portfolio',
    title: 'Live portfolio page',
    group: 'Web pages',
    description: 'A whole portfolio website you fall through: your name, your projects over the moving pictures, a page for each, a drifting index and an About page. Press Export website.',
    view: 'site',
    requires: ['page-input', 'media-pick', 'depth-flight', 'cloud-tunnel', 'light-shafts', 'pointer-trail', 'page', 'subject-point'],
    graph: livePortfolioGraph(),
  },
  {
    id: 'two-faces',
    title: 'Two faces',
    group: 'Web pages',
    description: 'A website where a cloud of soft discs turns from one of your pictures into the next as you scroll. Press Export website.',
    view: 'site',
    requires: ['page-input', 'media-pick', 'curve-remap', 'turning-discs', 'page', 'image-out'],
    graph: twoFacesGraph(),
  },
  {
    id: 'picture-river',
    title: 'Picture river',
    group: 'Web pages',
    description: 'A website where all your pictures flow past like a river: fast, they melt into colour; a click opens one. Press Export website.',
    view: 'site',
    requires: ['page-input', 'disc-gallery', 'page', 'image-out'],
    graph: pictureRiverGraph(),
  },
  {
    id: 'flower-net',
    title: 'Flower net',
    group: 'Web pages',
    description: 'A website where your projects are glass buds on striped cords and one opens as a flower of pictures. Press Export website.',
    view: 'site',
    requires: ['page-input', 'flower-net', 'page', 'image-out'],
    graph: flowerNetGraph(),
  },
  {
    id: 'popup-book',
    title: 'Pop-up book',
    group: 'Web pages',
    description: 'A website where your projects stand up out of the pages of a real book, and a scroll turns the page. Press Export website.',
    view: 'site',
    requires: ['page-input', 'popup-book', 'page', 'image-out'],
    graph: popupBookGraph(),
  },
  {
    id: 'endless-rooms',
    title: 'Endless rooms',
    group: 'Web pages',
    description: 'A website where you scroll into the screen of one little room and arrive in the next, for ever. Three made-up rooms; press Export website.',
    view: 'site',
    requires: ['page-input', 'room-set', 'room-title', 'room-screen', 'room-decor', 'nested-rooms', 'page', 'image-out'],
    graph: endlessRoomsGraph(),
  },
  {
    id: 'tv-wall',
    title: 'TV wall',
    group: 'Web pages',
    description: 'A website as a pile of old televisions: point at one and it glows, click it and you fly into its picture. Add your pictures and press Export website.',
    view: 'site',
    requires: ['page-input', 'tv-wall', 'page', 'image-out'],
    graph: tvWallGraph(),
  },
  {
    id: 'road-trip',
    title: 'Road trip',
    group: 'Web pages',
    description: 'A website that drives down an endless road past your pictures on billboards; scroll to drive, click one to pull over. Press Export website.',
    view: 'site',
    requires: ['page-input', 'endless-road', 'page', 'image-out'],
    graph: roadTripGraph(),
  },
  {
    id: 'free-fall',
    title: 'Free fall',
    group: 'Web pages',
    description: 'A website where a figure falls through the sky past your pictures; scroll to fall, click one to face it. Press Export website.',
    view: 'site',
    requires: ['page-input', 'free-fall', 'page', 'image-out'],
    graph: freeFallGraph(),
  },
  {
    id: 'chrome-words-page',
    title: 'Chrome words page',
    group: 'Web pages',
    description: 'A website where chrome balloon words melt into one another as you scroll. Type your words, then press Export website.',
    view: 'site',
    requires: ['page-input', 'curve-remap', 'math', 'chrome-text', 'page', 'image-out'],
    graph: chromeWordsGraph(),
  },
  {
    id: 'one-page-site',
    title: 'One-page site',
    group: 'Web pages',
    description: 'A website with a moving cover, a heading, a few words and a button. Change the words, then press Export website.',
    view: 'page',
    requires: ['noise', 'gradient-map', 'page'],
    graph: onePageSiteGraph(),
  },
  {
    id: 'album-page',
    title: 'Album page',
    group: 'Web pages',
    description: 'A website for a record: square cover loop, music player, track list and link buttons. Export website saves it.',
    view: 'page',
    requires: ['noise', 'gradient-map', 'drum-machine', 'page'],
    graph: albumPageGraph(),
  },
  {
    id: 'album-cover-kit',
    title: 'Album cover kit',
    group: 'Web pages',
    description: 'One cover, three results: a 3000 px still picture, a square looping video and the record web page. Change the title, press Export.',
    requires: ['noise', 'gradient-map', 'text', 'merge', 'drum-machine', 'image-out', 'page'],
    graph: albumCoverKitGraph(),
  },
  /* ------------------------------------------ Build your own ------------------------------------------ */
  ...madeNodeTemplates(),
];

/** Groups in TEMPLATE_GROUPS order, then any group a plugin pack brought, in the order they appear. */
export const templateGroups = (list: readonly Template[] = TEMPLATES): { group: string; items: Template[] }[] => {
  const names: string[] = [...TEMPLATE_GROUPS];
  for (const t of list) if (!names.includes(t.group)) names.push(t.group);
  return names.map((group) => ({ group, items: list.filter((t) => t.group === group) })).filter((g) => g.items.length);
};

/** The tabs the start page and New from template show, in this order. A tab with no template is not shown. */
export const TEMPLATE_TABS = ['Video', 'Motion & graphics', '3D', 'Games', 'Websites', 'Sound', 'Live'] as const;
export type TemplateTab = (typeof TEMPLATE_TABS)[number];

const GROUP_TAB: Record<TemplateGroup, TemplateTab> = {
  Film: 'Video',
  'Video art': 'Video',
  Color: 'Video',
  'Build your own': 'Video',
  'Pixel art': 'Motion & graphics',
  'Paper & scan': 'Motion & graphics',
  Design: 'Motion & graphics',
  Captions: 'Motion & graphics',
  '3D': '3D',
  Games: 'Games',
  'Web pages': 'Websites',
  'Audio-reactive': 'Sound',
};
/** Templates that sit in another tab than their group's. */
const TAB_OVERRIDE: Record<string, TemplateTab> = {
  'logo-zoom': 'Motion & graphics',
  'feedback-tunnel': 'Motion & graphics',
  'matrix-rain': 'Motion & graphics',
  'kaleido-glow': 'Motion & graphics',
  'pixel-reveal': 'Motion & graphics',
  'halftone-poster': 'Motion & graphics',
  'wrapped-neon-background': 'Motion & graphics',
  'cube-on-scope': 'Sound',
  'projection-mapping': 'Live',
  'screen-wall': 'Live',
  'touch-wall': 'Live',
  'projector-camera': 'Live',
  'stream-alerts': 'Live',
  'picture-in-picture': 'Live',
  'camera-mocap': 'Live',
  'face-capture-avatar': 'Live',
  'finger-frame': 'Live',
};
/**
 * The tab a template sits in. A plugin pack's templates are all on the Plugins tab; a pack puts one here as well by naming its group after a
 * tab (or a built-in group). Undefined: the Plugins tab only.
 */
export const templateTab = (t: Template): TemplateTab | undefined => {
  const own = TAB_OVERRIDE[t.id] ?? GROUP_TAB[t.group as TemplateGroup];
  if (!t.pack) return own ?? 'Motion & graphics';
  return own ?? TEMPLATE_TABS.find((tab) => tab === t.group);
};

/** Templates by tab (empty tabs left out), each tab by group. */
export const templateTabs = (list: readonly Template[] = TEMPLATES): { tab: TemplateTab; groups: { group: string; items: Template[] }[] }[] =>
  TEMPLATE_TABS.map((tab) => ({ tab, groups: templateGroups(list.filter((t) => templateTab(t) === tab)) })).filter((x) => x.groups.length);

/** Templates whose nodes all exist in this registry (a missing node type hides the template; it never breaks the gallery). */
export function availableTemplates(registry: { get(id: string): unknown }): Template[] {
  return [...TEMPLATES, ...packTemplates()].filter((t) => t.requires.every((id) => !!registry.get(id)));
}

const NO_GRAPH: GraphDoc = { schema: 'rsmps/graph', version: 2, name: 'Untitled', project: PROJECT, nodes: [], edges: [] };

/** The templates installed plugin packs added (read fresh each time: packs come and go). They sit in the pack's own group. */
export function packTemplates(): Template[] {
  return pluginHost.templates().map((t) => ({
    id: t.id,
    title: t.title,
    group: t.group,
    description: t.description,
    requires: t.graph ? [...typesUsed(t.graph.nodes)] : [],
    graph: t.graph ?? NO_GRAPH,
    build: t.build,
    pack: t.packId,
  }));
}

/** A fresh copy of a template's graph (templates are shared constants; never hand the original to the editor). */
export const templateGraph = (t: Template): GraphDoc => withCurrentEdition(structuredClone(t.graph));

/** True when a project has nothing in it yet: only empty media sources and outputs (what a new tab starts with). */
export function isBlankGraph(graph: GraphDoc, registry: { get(id: string): { category?: string } | undefined }): boolean {
  if (graph.nodes.length > 4) return false;
  return graph.nodes.every((n) => {
    const cat = registry.get(n.type)?.category;
    if (cat === 'output') return true;
    if (cat === 'input') return !Array.isArray(n.params.assets) || n.params.assets.length === 0;
    return false;
  });
}

/** Short stable hash of a template (cache key for its thumbnail: editing the template makes a new picture). */
export function templateHash(t: Template): string {
  const s = JSON.stringify(t.graph);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}
