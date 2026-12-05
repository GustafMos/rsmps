import { defineNode } from '../../define';
import { terrainTex } from '../../lib/terrain';
import { FLAT_GROUND, groundFromHeights, startWalker, stepWalker, type Ground, type WalkState } from '../../lib/walker-math';
import type { MotionValue } from '../../types';
import { wrapDeg } from './drive.node';

/**
 * Walker: moves a person over the ground. Like Drive it keeps its own place between frames (`keepsState`), so it only makes sense while the Game page plays.
 * Controls are "turn and walk" (like Drive's steer and gas): up walks the way the person faces, left and right turn. With the chase camera that Drive
 * also uses (Angle around = Chase angle) this feels natural on a keyboard and with one on-screen stick.
 * The ground is the terrain's height map, read back from the GPU once (at most 256 texels a side) and kept until the terrain changes. It is placed
 * exactly like Terrain 3D draws it, so the Land size settings must be the same numbers as in Terrain 3D (the defaults are Terrain 3D's defaults).
 */
const GROUND_SIZE = 512;

interface WalkerState extends WalkState {
  /** The ground read from the terrain, with what it was read for (terrain signature and Land size settings). */
  ground?: { key: string; g: Ground };
}

export default defineNode({
  id: 'walker',
  title: 'Walker',
  category: 'input',
  keepsState: true,
  description:
    'Walks a person over the ground. Wire the Controller in, wire Motion into a 3D Character, then press Play on the Game page. With a terrain wired in the person climbs hills and jumps, and stays inside the land.',
  guide: {
    does: 'Moves a person around: forward and back, turning, running and jumping. With a terrain wired in, the feet follow the hills. It remembers where the person is while the game plays.',
    steps: [
      'Wire a Controller\'s Steer into Turn and Gas into Walk. For jumping and running, turn on Advanced outputs on the Controller and wire Button A into Jump and Button B into Run.',
      'Wire Hills or Mountains into a Place the land node, then wire that node into both Terrain 3D and this node. The person walks on exactly what Terrain 3D draws, also after you add terrain edits in front of Place the land. (A plain terrain wired straight in works too, but then Land width and height below must be typed by hand.)',
      'Wire this node\'s Motion into a 3D Character\'s Motion socket.',
      'To follow the person with a Camera, turn on Advanced outputs, then wire Position into the Camera\'s Look-at and Chase angle into its Angle around.',
      'Open the Game page and press Play. Up or W walks, left and right turn, Shift runs, Space jumps.',
    ],
    seeAlso: ['game-controller', 'character-3d', 'terrain-place', 'terrain-3d', 'camera'],
  },
  keywords: ['walk', 'walker', 'person', 'character', 'run', 'jump', 'game', 'motion', 'controller', 'terrain', 'hills', 'explore', 'third person', 'platform'],
  inputs: {
    terrain: { type: 'terrain', label: 'Land', hint: 'Wire Place the land here (the same one that goes into Terrain 3D): the person walks on exactly the ground that is drawn, however the terrain was edited. A plain terrain also works (then set Land width and height below by hand). Without it the ground is flat.' },
  },
  outputs: {
    motion: { type: 'motion', label: 'Motion', hint: 'Where the person stands and which way they face. Wire it into a 3D Character\'s Motion socket.' },
    position: { type: 'vector', label: 'Position', hint: 'The person at chest height (x, up, z). Wire it into a Camera\'s Look-at to follow the person.', visibleIf: (p) => p.advOut === true },
    chase: { type: 'number', label: 'Chase angle', hint: 'Wire into a Camera\'s Angle around: the camera stays behind the person as they turn.', visibleIf: (p) => p.advOut === true },
  },
  params: {
    turn: { type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Turn', hint: 'Left is -1, right is 1. Wire a Controller\'s Steer here.' },
    forward: { type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Walk', hint: 'Forward is 1, backwards is -1 (slower). Wire a Controller\'s Gas here.' },
    jump: { type: 'number', default: 0, min: 0, max: 1, step: 1, label: 'Jump', hint: 'A press (1) jumps. Wire a Controller\'s Button A here.' },
    run: { type: 'number', default: 0, min: 0, max: 1, step: 1, label: 'Run', hint: 'Held (1) the person runs. Wire a Controller\'s Button B here.' },
    walkSpeed: { type: 'number', default: 1.6, min: 0.1, max: 20, softMax: 6, step: 0.05, label: 'Walk speed', hint: 'Scene units per second. A person is about 1.5 units tall.' },
    runSpeed: { type: 'number', default: 4.5, min: 0.1, max: 30, softMax: 10, step: 0.05, label: 'Run speed' },
    jumpHeight: { type: 'number', default: 1, min: 0, max: 10, step: 0.05, label: 'Jump height', hint: 'How high a jump goes, in scene units.' },
    turnSpeed: { type: 'number', default: 140, min: 10, max: 720, step: 1, unit: 'deg', label: 'Turn speed', hint: 'Degrees per second at full left or right.' },
    landWidth: { type: 'number', default: 6, min: 0.5, max: 1000, softMax: 100, step: 0.05, scrubSpan: 20, label: 'Land width', group: 'Match Terrain 3D', advanced: true, hint: 'Only used when a plain terrain (not one that went through Place the land) is wired. The same number as Width in Terrain 3D. The person stays inside this square.' },
    landHeight: { type: 'number', default: 1.5, min: 0, max: 200, softMax: 20, advanced: true, step: 0.01, scrubSpan: 6, label: 'Land height', group: 'Match Terrain 3D', hint: 'Only used with a plain terrain. The same number as Height in Terrain 3D: how tall the mountains are.' },
    landX: { type: 'number', default: 0, min: -500, max: 500, step: 0.01, label: 'Land Move X', group: 'Match Terrain 3D', advanced: true, hint: 'The same as Move X in Terrain 3D.' },
    landY: { type: 'number', default: 0, min: -20, max: 20, step: 0.01, label: 'Land Move Y', group: 'Match Terrain 3D', advanced: true, hint: 'The same as Move Y in Terrain 3D.' },
    landZ: { type: 'number', default: 0, min: -500, max: 500, step: 0.01, label: 'Land Move Z', group: 'Match Terrain 3D', advanced: true, hint: 'The same as Move Z in Terrain 3D.' },
    startX: { type: 'number', default: 0, min: -1000, max: 1000, step: 0.1, label: 'Start left-right', group: 'Start' },
    startZ: { type: 'number', default: 0, min: -1000, max: 1000, step: 0.1, label: 'Start forward', group: 'Start', hint: 'Away from the camera is positive.' },
    startHeading: { type: 'number', default: 0, min: -360, max: 360, step: 1, unit: 'deg', label: 'Start direction', group: 'Start', hint: '0 walks away from the camera. Positive turns right.' },
    advOut: { type: 'bool', default: false, label: 'Advanced outputs', group: 'Advanced settings', hint: 'Shows Position and Chase angle on the node, to wire into a Camera.' },
  },
  summary: (p, wired) => {
    const miss = ['turn', 'forward'].filter((k) => !wired?.has(k));
    if (miss.length) return `not walking yet: wire ${miss.includes('turn') ? 'Steer into Turn' : ''}${miss.length === 2 ? ' and ' : ''}${miss.includes('forward') ? 'Gas into Walk' : ''} from a Controller`;
    return wired?.has('terrain') ? `walks on the terrain at ${p.walkSpeed}, runs at ${p.runSpeed}` : `walks on flat ground (wire a terrain to climb hills)`;
  },
  async render(ctx) {
    const p = ctx.params;
    const terr = ctx.in.terrain ?? null;
    const last = ctx.lastState<WalkerState>();
    // The ground: read back once, then reused for every frame until the terrain or the Land size settings change.
    let ground: { key: string; g: Ground } | undefined = last?.state.ground;
    // Placement: what Terrain 3D drew (carried on the wire), else the hand-typed Match Terrain 3D settings (old projects, plain terrains).
    const place = terr?.place ?? { width: p.landWidth, height: p.landHeight, moveX: p.landX, moveY: p.landY, moveZ: p.landZ };
    const key = terr ? `${ctx.inputSignature('terrain')}|${place.width}|${place.height}|${place.moveX}|${place.moveY}|${place.moveZ}` : 'flat';
    if (!ground || ground.key !== key) {
      if (!terr) ground = { key, g: FLAT_GROUND };
      else {
        // The height (-0.3..1.6, as Terrain 3D clamps it) is packed into two 8-bit channels, so an ordinary 8-bit read-back keeps 16 bits of it.
        const n = Math.min(GROUND_SIZE, terr.size);
        const packed = ctx.gpu.pass({
          label: 'walker ground',
          size: { width: n, height: n, unit: 1 },
          textures: { src: terrainTex(terr) },
          wgsl: `fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let s = textureSampleLevel(src, smp, uv, 0.0);
  let t = clamp((s.r + s.g + 0.3) / 1.9, 0.0, 1.0);
  let v = floor(t * 65535.0 + 0.5);
  let hi = floor(v / 256.0);
  return vec4f(hi / 255.0, (v - hi * 256.0) / 255.0, 0.0, 1.0);
}`,
        });
        const raw = await ctx.gpu.read(packed, true);
        const hs = new Float32Array(n * n);
        for (let i = 0; i < hs.length; i++) hs[i] = ((raw[i * 4] * 256 + raw[i * 4 + 1]) / 65535) * 1.9 - 0.3;
        ground = { key, g: groundFromHeights(hs, n, place) };
      }
    }
    const g = ground.g;
    const dt = last ? (ctx.time.frame - last.frame) / ctx.time.fps : 0;
    const before = last && last.state.ground?.key !== key && last.state.grounded ? { ...last.state, y: g.height(last.state.x, last.state.z) } : last?.state; // new terrain under a standing person: feet back on it
    const w = before ? stepWalker(before, p, dt, g) : startWalker(g, p.startX, p.startZ, p.startHeading);
    const state: WalkerState = { ...w, ground };
    const motion: MotionValue = { kind: 'motion', pos: [w.x, w.y, w.z], rot: [0, w.heading, 0], vel: [w.vx, w.vy, w.vz], grounded: w.grounded };
    return { motion, position: [w.x, w.y + 1, w.z] as [number, number, number], chase: wrapDeg(-w.heading), state };
  },
});
