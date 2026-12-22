// The gate scenes and the cloth numbers, shared by preview.mjs (clips) and measure.mjs (tables). Run through tsx.
import { drapeColliders, drapeSettings, drapeStart, drapeWind, SHAPES } from '../../src/engine/lib/cloth/drape.ts';
import { flagFrame, flagLayout } from '../../src/engine/lib/cloth/flag.ts';
import { clothSettings } from '../../src/engine/lib/cloth/presets.ts';
import { Cloth } from '../../src/engine/lib/cloth/solver.ts';

export const FPS = 30;
export const SCENES = ['hang', 'flag', 'limp', 'drape'];

/** Each scene: settings, start pose, frameAt(f), camera, static props to draw, default frame count. */
export function makeScene(name, fabric, quality) {
  if (name === 'hang') {
    const s = clothSettings({ width: 1.2, height: 1.2, fabric, quality, fps: FPS, pins: [] });
    const { nx, ny } = s;
    s.pins = Array.from({ length: nx }, (_, i) => i);
    const start = new Float64Array(nx * ny * 3);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = (j * nx + i) * 3;
      start[k] = (i / (nx - 1) - 0.5) * 1.2;
      start[k + 1] = 1.5 - (j / (ny - 1)) * 1.2;
      // a 2 mm ripple under the rod: a sheet that starts exactly flat can never leave its plane, whatever the solver
      if (j > 0) start[k + 2] = 0.002 * Math.sin(i * 1.7 + j * 2.3);
    }
    const pinsAt = (f) => {
      // the rod sways sideways for the first 1.5 s, then stops: a hanging sheet that is pushed, then settles
      const t = f / FPS;
      const dx = t < 1.5 ? 0.25 * Math.sin((t / 1.5) * Math.PI * 2) : 0;
      const out = new Float64Array(s.pins.length * 3);
      s.pins.forEach((p, q) => out.set([start[p * 3] + dx, start[p * 3 + 1], start[p * 3 + 2]], q * 3));
      return out;
    };
    return {
      settings: s, start, frames: 120, pinsAt0: pinsAt(0),
      frameAt: (f) => ({ pins: pinsAt(f), colliders: [{ kind: 'plane', normal: [0, 1, 0], offset: 0 }] }),
      cam: { eye: [0.9, 1.0, -3.4], target: [0, 0.8, 0], fov: 38 },
      props: { floor: true, rod: { y: 1.5, x: (f) => pinsAt(f)[0] + 0.6, half: 0.65 } },
    };
  }
  if (name === 'flag' || name === 'limp') {
    // `limp`: the same flag in still air, falling from its straight start (no run-up: each solver does the fall itself)
    const layout = flagLayout({ aspect: 1.5, width: 1.5, wind: name === 'limp' ? 0 : 4, windDir: 0, gusts: 0.4, fabric, pole: true, quality, fps: FPS });
    const fr = flagFrame(layout);
    return {
      settings: layout.settings, start: layout.start, warmup: name === 'limp' ? 0 : layout.warmup, frames: 120, pinsAt0: layout.pinTargets,
      frameAt: () => fr,
      cam: { eye: [1.0, 1.3, -4.6], target: [0.9, 1.3, 0], fov: 40 },
      props: { floor: true, pole: { height: layout.poleHeight, radius: layout.poleRadius } },
    };
  }
  if (name === 'drape') {
    const spec = { size: 2, hold: 'none', drop: 0.4, fabric, quality, fps: FPS };
    const s = drapeSettings(spec);
    const ball = [{ kind: 'sphere', center: [...SHAPES.ball.centre], radius: SHAPES.ball.radius }];
    const f0 = drapeStart(s, spec, { min: [-0.5, 0, -0.5], max: [0.5, 1, 0.5] });
    const fr = { pins: f0.pinTargets, wind: drapeWind(0, 0), colliders: drapeColliders(ball, f0.ground) };
    return {
      settings: s, start: f0.start, frames: 150, pinsAt0: f0.pinTargets,
      frameAt: () => fr,
      cam: { eye: [1.9, 1.6, -3.3], target: [0, 0.5, 0], fov: 40 },
      props: { floor: true, ball: { c: SHAPES.ball.centre, r: SHAPES.ball.radius } },
    };
  }
  throw new Error(`Unknown scene ${name} (hang, flag, limp, drape, all)`);
}

/** The pose and velocity both solvers start from: the XPBD run-up of the scene (the Detailed cloth takes over from it, as Cache simulation does). */
export function warmStart(sc) {
  const c = new Cloth(sc.settings);
  c.reset(sc.start, sc.pinsAt0.length ? sc.pinsAt0 : null);
  for (let w = 0; w < (sc.warmup ?? 0); w++) c.step(sc.frameAt(0));
  return { pos: Float64Array.from(c.pos), vel: Float64Array.from(c.vel) };
}

/** Put a fresh solver (Fast or Detailed) on the warm start. */
export function startSolver(c, sc, warm, fast) {
  c.reset(warm.pos, sc.pinsAt0.length ? sc.pinsAt0 : null, fast ? undefined : warm.vel);
  if (fast) c.vel.set(warm.vel);
  return c;
}
