/**
 * "Art look" templates (real-time generative video looks). Each uses only built-in sources (no camera, no download) and opens already
 * showing its look. The picture looks loop exactly (every moving part uses whole cycles per loop); the two 3D ones are simulations
 * that start from a solid shape and then fall, so they play once (Material Solver is not looped). Built with `build` and fixed positions so
 * nothing overlaps; step notes are in each graph's frame.
 */
import { build, type Spec } from './templates-build';
import type { GraphDoc } from '../engine/types';

const OUT: Spec = { id: 'out', type: 'image-out' };

/** Put every node in one frame whose title is the three-step note. */
function framed(g: GraphDoc, label: string): GraphDoc {
  return { ...g, nodes: g.nodes.map((n) => ({ ...n, frame: 'steps' })), frames: [{ id: 'steps', label, color: '#7aa2ff' }] };
}

/** "Melting sun": a glowing disc, pulled down in drips, smeared by a falling trail and painted with a warm gradient. */
export function meltingSunGraph(): GraphDoc {
  return framed(
    build(
      'Melting Sun',
      [
        { id: 'sky', type: 'gradient', at: [0, 0], label: 'Sky', params: { kind: 'linear', angle: 90, colors: [[0.1, 0.02, 0.2], [0.5, 0.06, 0.25], [0.9, 0.3, 0.12]] } },
        { id: 'bob', type: 'animate', at: [0, 300], label: 'Sun rises and sinks', params: { wave: 'sine', from: 0.4, to: 0.46, cycles: 1 } },
        { id: 'sun', type: 'shape', at: [320, 300], label: 'Sun disc', params: { kind: 'ellipse', x: 0.5, y: 0.43, width: 0.5, height: 0.5, fill: [1, 0.93, 0.6, 1], soft: 24 } },
        { id: 'both', type: 'merge', at: [640, 0], label: 'Sun on the sky' },
        { id: 'noise', type: 'noise', at: [320, 600], label: 'Where it drips (moves in a loop)', params: { scale: 220, octaves: 2, evolution: 2 } },
        { id: 'where', type: 'image-to-mask', at: [640, 600], label: 'Noise as a mask' },
        { id: 'melt', type: 'drip', at: [960, 0], label: 'Melt', params: { length: 360, unevenness: 0.8, streakWidth: 22, grow: false, from: 'light' } },
        { id: 'trail', type: 'feedback', at: [1280, 0], label: 'Warm decaying trail', params: { memory: 48, decay: 0.93, zoom: 1.0, shiftY: 5 } },
        { id: 'warm', type: 'gradient-map', at: [1600, 0], label: 'Warm colors', params: { palette: [[0.03, 0, 0.07], [0.45, 0.04, 0.16], [0.95, 0.32, 0.08], [1, 0.8, 0.35], [1, 0.97, 0.85]] } },
        { ...OUT, at: [1920, 0] },
      ],
      ['bob.value>sun.y', 'sky>both.background', 'sun>both.foreground', 'noise>where', 'both>melt', 'where.mask>melt.amount', 'melt>trail', 'trail>warm', 'warm>out'],
      { duration: 4, loop: true },
    ),
    '1 Press play: the sun melts and leaves a warm trail.  2 On Melt, raise Length for longer drips.  3 On Warm decaying trail, change Gain: higher keeps the trail longer.',
  );
}

/** "Oscilloscope portrait": a made face (shapes) drawn as green wave lines on black, on a CRT screen. */
export function oscilloscopePortraitGraph(): GraphDoc {
  const shape = (id: string, at: [number, number], label: string, p: Record<string, unknown>): Spec => ({ id, type: 'shape', at, label, params: { kind: 'ellipse', ...p } });
  return framed(
    build(
      'Oscilloscope Portrait',
      [
        { id: 'bg', type: 'gradient', at: [0, 0], label: 'Dark backdrop (replace all of this with your portrait)', params: { kind: 'radial', colors: [[0.0, 0.0, 0.0], [0.0, 0.0, 0.0]] } },
        shape('shoulders', [0, 300], 'Shoulders', { x: 0.5, y: 1.0, width: 1.05, height: 0.7, fill: [0.55, 0.55, 0.55, 1], soft: 70 }),
        shape('head', [0, 600], 'Head', { x: 0.5, y: 0.46, width: 0.62, height: 0.78, fill: [0.92, 0.92, 0.92, 1], soft: 50 }),
        shape('eyeL', [0, 900], 'Left eye', { x: 0.4, y: 0.4, width: 0.08, height: 0.04, fill: [0.04, 0.04, 0.04, 1], soft: 8 }),
        shape('eyeR', [0, 1200], 'Right eye', { x: 0.6, y: 0.4, width: 0.08, height: 0.04, fill: [0.04, 0.04, 0.04, 1], soft: 8 }),
        shape('mouth', [0, 1500], 'Mouth', { x: 0.5, y: 0.62, width: 0.16, height: 0.035, fill: [0.12, 0.12, 0.12, 1], soft: 8 }),
        { id: 'm1', type: 'merge', at: [320, 0], label: 'Add shoulders' },
        { id: 'm2', type: 'merge', at: [640, 0], label: 'Add head' },
        { id: 'm3', type: 'merge', at: [960, 0], label: 'Add left eye' },
        { id: 'm4', type: 'merge', at: [1280, 0], label: 'Add right eye' },
        { id: 'm5', type: 'merge', at: [1600, 0], label: 'Add mouth' },
        { id: 'scope', type: 'wave-lines', at: [1920, 0], label: 'Brightness wiggles the lines', params: { lines: 44, shape: 'straight', wiggle: 1, width: 3.5, lineColor: [0.25, 1, 0.45, 1], background: [0, 0.02, 0.005, 1], glow: 0.6, speed: 2 } },
        { id: 'crt', type: 'crt-display', at: [2240, 0], label: 'Phosphor screen', params: { preset: 'terminal', glow: 0.7, scanStrength: 0.2, motion: 0.5 } },
        { ...OUT, at: [2560, 0] },
      ],
      ['bg>m1.background', 'shoulders>m1.foreground', 'm1>m2.background', 'head>m2.foreground', 'm2>m3.background', 'eyeL>m3.foreground', 'm3>m4.background', 'eyeR>m4.foreground', 'm4>m5.background', 'mouth>m5.foreground', 'm5>scope', 'scope>crt', 'crt>out'],
      { duration: 4, loop: true },
    ),
    '1 Press play: the portrait is drawn in green wavy lines.  2 On Brightness wiggles the lines, change Lines and Wiggle.  3 Swap the made face for your own picture.',
  );
}

/** "Tape decay loop": a moving picture copied again and again, then played through an analog tape and PAL decoder. */
export function tapeDecayGraph(): GraphDoc {
  const blob = (id: string, y: number, label: string, p: Record<string, unknown>): Spec => ({ id, type: 'shape', at: [0, y], label, params: p });
  return framed(
    build(
      'Tape Decay Loop',
      [
        { id: 'bg', type: 'gradient', at: [0, 0], label: 'Backdrop', params: { kind: 'linear', angle: 90, colors: [[0.05, 0.1, 0.35], [0.7, 0.2, 0.5], [1, 0.6, 0.25]] } },
        blob('s1', 300, 'Yellow circle', { kind: 'ellipse', x: 0.2, y: 0.3, width: 0.3, height: 0.3, fill: [1, 0.9, 0.2, 1] }),
        blob('s2', 600, 'Cyan star', { kind: 'star', x: 0.55, y: 0.65, width: 0.34, height: 0.34, fill: [0.1, 0.9, 1, 1], sides: 5 }),
        blob('s3', 900, 'White ring', { kind: 'ring', x: 0.82, y: 0.32, width: 0.3, height: 0.3, fill: [1, 1, 1, 1], thickness: 26 }),
        { id: 'm1', type: 'merge', at: [320, 0], label: 'Add circle' },
        { id: 'm2', type: 'merge', at: [640, 0], label: 'Add star' },
        { id: 'm3', type: 'merge', at: [960, 0], label: 'Add ring' },
        { id: 'move', type: 'scroll', at: [1280, 0], label: 'Moving picture (swap for your video)', params: { cyclesX: 1, cyclesY: 0 } },
        { id: 'copy', type: 'generation-loss', at: [1600, 0], label: 'Copied again and again', params: { medium: 'tape', generations: 14, wear: 1.4, shimmer: true } },
        { id: 'tape', type: 'analog-video', at: [1920, 0], label: 'Worn tape', params: { chromaBlur: 3, noise: 0.12, jitter: 1.5, wobble: 2, tracking: 0.4, trackCycles: 1, tearing: 0.2 } },
        { id: 'pal', type: 'pal-decode', at: [2240, 0], label: 'Color goes wrong', params: { phaseError: 25, delayLine: false } },
        { ...OUT, at: [2560, 0] },
      ],
      ['bg>m1.background', 's1>m1.foreground', 'm1>m2.background', 's2>m2.foreground', 'm2>m3.background', 's3>m3.foreground', 'm3>move', 'move>copy', 'copy>tape', 'tape>pal', 'pal>out'],
      { duration: 4, loop: true },
    ),
    '1 Press play: the picture looks like a worn tape.  2 On Copied again and again, raise Generations for more damage.  3 On Color goes wrong, turn Delay Line on to see how a real PAL set hides the color error.',
  );
}

/** "Crumbling statue": a stone figure of points that holds its shape for a moment and then turns into sand. */
export function crumblingStatueGraph(): GraphDoc {
  return framed(
    build(
      'Crumbling Statue',
      [
        { id: 'statue', type: 'character-3d', at: [0, 0], label: 'Statue (swap for any 3D Object)', params: { colorMode: 'override', baseColor: [0.85, 0.83, 0.8, 1], posY: -0.17, objectScale: 1 } },
        { id: 'fill', type: 'to-points', at: [320, 0], label: 'Fill it with points', params: { from: 'model', where: 'inside', count: 14000 } },
        { id: 'stone', type: 'set-material', at: [640, 0], label: 'Stone that crumbles into sand', params: { material: 'snow', hardness: 1, changeTo: 'sand', changeWhen: 'age', changeAt: 0.3, changeSpread: 0.4 } },
        { id: 'sim', type: 'simulate-materials', at: [960, 0], label: 'Simulate', params: { detail: 'draft', floorY: -1 } },
        { id: 'cam', type: 'camera', at: [960, 380], label: 'Camera', params: { rig: 'orbit', elevation: 6, azimuth: -20, distance: 5, fov: 40, targetY: -0.1 } },
        { id: 'draw', type: 'draw-points', at: [1280, 0], label: 'Draw the grains', params: { size: 1.8 } },
        { id: 'sky', type: 'gradient', at: [1280, 380], label: 'Backdrop', params: { angle: 90, colors: [[0.1, 0.1, 0.14], [0.42, 0.4, 0.45]] } },
        { id: 'show', type: 'merge', at: [1600, 0], label: 'Statue over the backdrop' },
        { ...OUT, at: [1920, 0] },
      ],
      ['statue.model>fill.model', 'fill.points>stone.points', 'stone.points>sim.points', 'sim.points>draw.points', 'cam.camera>draw.camera', 'sky>show.background', 'draw>show.foreground', 'show>out'],
      { width: 1280, height: 720, duration: 4, loop: false },
    ),
    '1 Press play: the statue stands, then crumbles into sand.  2 On Stone that crumbles into sand, change Seconds under Changes into.  3 Change Material to Jelly, Metal or Foam for a different statue.',
  );
}

/** "Bead ball": a ball of jelly points dropped on the floor, drawn as shiny beads. */
export function beadBallGraph(): GraphDoc {
  return framed(
    build(
      'Bead Ball',
      [
        { id: 'ball', type: 'object-3d', at: [0, 0], label: 'Ball', params: { shape: 'sphere', rotX: 0, rotY: 0, rotZ: 0, objectScale: 0.55, posY: 1.5 } },
        { id: 'fill', type: 'to-points', at: [320, 0], label: 'Fill it with points', params: { from: 'model', where: 'inside', count: 1500 } },
        { id: 'jelly', type: 'set-material', at: [640, 0], label: 'Bouncy jelly', params: { material: 'jelly', stiff: 0.2, wobble: 1 } },
        { id: 'sim', type: 'simulate-materials', at: [960, 0], label: 'Simulate', params: { detail: 'draft' } },
        { id: 'bead', type: 'object-3d', at: [960, 380], label: 'One bead', params: { shape: 'sphere', rotX: 0, rotY: 0, rotZ: 0, objectScale: 1, specular: 0.9, gloss: 90, baseColor: [1, 0.6, 0.75, 1] } },
        { id: 'beads', type: 'copies-on-points', at: [1280, 0], label: 'A bead on every point', params: { size: 0.9 } },
        { id: 'cam', type: 'camera', at: [1280, 380], label: 'Camera', params: { rig: 'orbit', elevation: 14, azimuth: -20, distance: 7, fov: 40, targetY: 0.2 } },
        { id: 'room', type: 'scene-3d', at: [1600, 0], label: '3D Scene' },
        { id: 'sky', type: 'gradient', at: [1600, 380], label: 'Backdrop', params: { angle: 90, colors: [[0.12, 0.1, 0.2], [0.5, 0.42, 0.6]] } },
        { id: 'floor', type: 'shape', at: [1600, 760], label: 'Floor', params: { kind: 'rectangle', x: 0.5, y: 0.87, width: 3, height: 0.3, cornerRadius: 0, fill: [0.2, 0.16, 0.3, 1] } },
        { id: 'ground', type: 'merge', at: [1920, 380], label: 'Floor on the backdrop' },
        { id: 'show', type: 'merge', at: [2240, 0], label: 'Beads over the backdrop' },
        { ...OUT, at: [2560, 0] },
      ],
      ['ball.model>fill.model', 'fill.points>jelly.points', 'jelly.points>sim.points', 'sim.points>beads.points', 'bead.model>beads.model', 'beads.model>room.models', 'cam.camera>room.camera', 'sky>ground.background', 'floor>ground.foreground', 'ground>show.background', 'room>show.foreground', 'show>out'],
      { width: 1280, height: 720, duration: 4, loop: false },
    ),
    '1 Press play: the ball of beads drops, bounces and settles.  2 On Bouncy jelly, change Stiffness and Wobble.  3 On One bead, change Color or Shininess.',
  );
}

/** "Broken broadcast": a made head in side light with drifting smoke, grey, then seen through Carrier Loss. */
export function brokenBroadcastGraph(): GraphDoc {
  const shape = (id: string, row: number, label: string, p: Record<string, unknown>): Spec => ({ id, type: 'shape', at: [0, row * 300], label, params: { kind: 'ellipse', ...p } });
  const g = (v: number): number[] => [v, v, v, 1];
  const parts: Spec[] = [
    { id: 'bg', type: 'gradient', at: [0, 0], label: 'Near black (swap all of this for your portrait)', params: { colors: [[0.015, 0.015, 0.015], [0.03, 0.03, 0.03]] } },
    shape('back', 1, 'Back of the hair', { x: 0.49, y: 0.43, width: 0.76, height: 0.94, fill: g(0.27), soft: 30 }),
    { id: 'neck', type: 'shape', at: [0, 600], label: 'Neck', params: { kind: 'rectangle', x: 0.5, y: 0.66, width: 0.3, height: 0.58, cornerRadius: 60, fill: g(0.85), soft: 16 } },
    shape('shoulders', 3, 'Shoulders', { x: 0.5, y: 0.965, width: 1.3, height: 0.8, fill: g(0.72), soft: 28 }),
    shape('chin', 4, 'Shadow under the chin', { x: 0.49, y: 0.665, width: 0.33, height: 0.1, fill: g(0.2), soft: 44 }),
    shape('head', 5, 'Head', { x: 0.5, y: 0.43, width: 0.6, height: 0.83, fill: g(1), soft: 10 }),
    shape('hair', 6, 'Hair', { x: 0.47, y: 0.255, width: 0.66, height: 0.33, rotation: -10, fill: g(0.1), soft: 14 }),
    shape('socketL', 7, 'Left eye hollow', { x: 0.39, y: 0.415, width: 0.19, height: 0.11, fill: g(0.38), soft: 44 }),
    shape('socketR', 8, 'Right eye hollow', { x: 0.61, y: 0.415, width: 0.18, height: 0.1, fill: g(0.5), soft: 44 }),
    shape('browL', 9, 'Left brow', { x: 0.39, y: 0.385, width: 0.17, height: 0.028, rotation: -4, fill: g(0.18), soft: 9 }),
    shape('browR', 10, 'Right brow', { x: 0.61, y: 0.385, width: 0.17, height: 0.028, rotation: 4, fill: g(0.24), soft: 9 }),
    shape('eyeL', 11, 'Left eye', { x: 0.395, y: 0.418, width: 0.1, height: 0.036, fill: g(0.05), soft: 4 }),
    shape('eyeR', 12, 'Right eye', { x: 0.605, y: 0.418, width: 0.1, height: 0.036, fill: g(0.07), soft: 4 }),
    shape('nose', 13, 'Shadow side of the nose', { x: 0.468, y: 0.47, width: 0.06, height: 0.2, fill: g(0.42), soft: 26 }),
    shape('tip', 14, 'Light on the nose', { x: 0.51, y: 0.5, width: 0.1, height: 0.06, fill: g(0.96), soft: 16 }),
    shape('nostril', 15, 'Under the nose', { x: 0.495, y: 0.52, width: 0.14, height: 0.028, fill: g(0.3), soft: 10 }),
    shape('lipTop', 16, 'Upper lip', { x: 0.5, y: 0.562, width: 0.22, height: 0.034, fill: g(0.22), soft: 7 }),
    shape('lipLow', 17, 'Lower lip', { x: 0.5, y: 0.58, width: 0.17, height: 0.038, fill: g(0.55), soft: 9 }),
  ];
  return framed(
    build(
      'Broken Broadcast',
      [
        ...parts,
        { id: 'face', type: 'stack', at: [320, 0], label: 'Head and shoulders' },
        { id: 'side', type: 'gradient', at: [320, 600], label: 'Light from the right', params: { angle: 0, colors: [[0.1, 0.1, 0.1], [0.42, 0.42, 0.42], [1, 1, 1], [1, 1, 1]] } },
        { id: 'lit', type: 'merge', at: [640, 0], label: 'One side falls into shadow', params: { mode: 'multiply' } },
        { id: 'noise', type: 'noise', at: [320, 1200], label: 'Smoke (drifts in a loop)', params: { scale: 420, octaves: 5, evolution: 1, seed: 7, colorA: g(0), colorB: g(1) } },
        { id: 'wisps', type: 'levels', at: [640, 1200], label: 'Thin it into wisps', params: { inBlack: 0.6, inWhite: 0.95 } },
        { id: 'air', type: 'merge', at: [960, 0], label: 'Smoke over the head', params: { mode: 'screen', opacity: 0.5 } },
        { id: 'loss', type: 'carrier-loss', at: [1280, 0], label: 'Carrier Loss' },
        { ...OUT, at: [1600, 0] },
      ],
      [...parts.map((s) => `${s.id}>face.images`), 'face>lit.background', 'side>lit.foreground', 'noise>wisps', 'lit>air.background', 'wisps>air.foreground', 'air>loss', 'loss>out'],
      { width: 1080, height: 1920, duration: 4, loop: true },
    ),
    '1 Press play: the head breaks up like a bad broadcast.  2 On Carrier Loss, change Damage, Vertical Smear and Blue Bleed.  3 Swap the made head for your own portrait.',
  );
}
