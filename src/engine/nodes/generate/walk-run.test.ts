import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import { Registry } from '../../define';
import { registerBuiltins } from '..';
import { addNode, connect, createGraph } from '../../graph';
import type { BodyValue, MotionValue } from '../../types';
import { clipSeconds, loadClip, samplePerson } from '../../lib/anim-library';

const motion = (speed: number, grounded = true): MotionValue => ({ kind: 'motion', pos: [0, 0, 0], rot: [0, 0, 0], vel: [0, 0, speed], grounded });

/** Runs the node over `seconds` at 30 fps with a constant motion (state is kept between frames) and returns the body at each frame. */
async function play(speedAt: (t: number) => MotionValue | null, seconds: number, params: Record<string, unknown> = {}) {
  const t = await harness([]);
  const reg = t.registry;
  const probe = 'test-motion-source';
  let current: MotionValue | null = null;
  reg.register({ id: probe, title: probe, category: 'input', description: 'x', inputs: {}, outputs: { motion: { type: 'motion' } }, params: {}, render: (ctx) => { void ctx.time.seconds; return { motion: current }; } });
  let g = createGraph();
  const w = addNode(g, reg, 'walk-run', { x: 0, y: 0 });
  g = w.graph;
  const s = addNode(g, reg, probe, { x: -200, y: 0 });
  g = connect(s.graph, reg, { node: s.node.id, port: 'motion' }, { node: w.node.id, port: 'motion' });
  g = { ...g, nodes: g.nodes.map((n) => (n.id === w.node.id ? { ...n, params: { ...n.params, ...params } } : n)) };
  const out: BodyValue[] = [];
  for (let f = 0; f <= seconds * 30; f++) {
    current = speedAt(f / 30);
    out.push((await t.evalGraph(g, w.node.id, { seconds: f / 30, port: 'body' })) as BodyValue);
  }
  return out;
}

const ankleZ = (b: BodyValue, i = 27) => b.people[0].world[i][2];

describe('walk-run node', () => {
  it('has a Motion input and a Body pose output, small face', () => {
    const r = new Registry();
    registerBuiltins(r);
    const d = r.get('walk-run')!;
    expect(d.inputs.motion).toMatchObject({ type: 'motion', label: 'Motion' });
    expect(d.outputs.body).toMatchObject({ type: 'body', label: 'Body pose' });
    expect(d.params.walkSpeed).toMatchObject({ default: 1.6 });
    expect(d.params.runSpeed).toMatchObject({ default: 4.5 });
    for (const k of ['idleMove', 'walkMove', 'runMove', 'sprintMove', 'jumpMove', 'fallMove', 'landMove']) expect(d.params[k]).toMatchObject({ advanced: true, type: 'enum' });
    expect(d.summary!({ walkSpeed: 1.6, runSpeed: 4.5 } as never, new Set() as never)).toMatch(/wire a Motion/);
  });

  it('with no motion it stands (the idle move)', async () => {
    const t = await harness([]);
    const out = (await t.run('walk-run', {}, {}, { seconds: 0.7 })).body as BodyValue;
    const want = samplePerson(await loadClip('idle'), 0.7).world;
    out.people[0].world.forEach((p, i) => p.forEach((v, k) => expect(v).toBeCloseTo(want[i][k], 2)));
  });

  it('standing still stays idle; walking and running move the legs, running more', async () => {
    const still = await play(() => motion(0), 1);
    const walk = await play(() => motion(1.6), 1.5);
    const run = await play(() => motion(4.5), 1.5);
    const range = (bs: BodyValue[]) => Math.max(...bs.map((b) => ankleZ(b))) - Math.min(...bs.map((b) => ankleZ(b)));
    expect(range(still)).toBeLessThan(0.05);
    expect(range(walk)).toBeGreaterThan(0.3);
    expect(range(run)).toBeGreaterThan(range(walk));
  });

  it('the stride is continuous while the speed changes (no jumps between frames)', async () => {
    const bs = await play((t) => motion(t < 1 ? 0 : Math.min(5, (t - 1) * 2)), 4);
    let worst = 0, worstAt = '';
    for (let i = 1; i < bs.length; i++) for (const k of [25, 26, 27, 28]) {
      const a = bs[i - 1].people[0].world[k], b = bs[i].people[0].world[k];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      if (d > worst) { worst = d; worstAt = `frame ${i} point ${k}`; }
    }
    expect(worst).toBeLessThan(0.3); // about 7 m/s of foot at full sprint is the clip's own top speed
  });

  it('feet follow the speed: twice the speed through the walk, twice the strides', async () => {
    const count = async (speed: number) => {
      const bs = await play(() => motion(speed), 3);
      let n = 0;
      for (let i = 1; i < bs.length; i++) if (ankleZ(bs[i - 1]) < ankleZ(bs[i - 1], 28) && ankleZ(bs[i]) >= ankleZ(bs[i], 28)) n++;
      return n;
    };
    const slow = await count(0.9), quick = await count(1.6);
    expect(quick).toBeGreaterThan(slow);
    const walkSeconds = clipSeconds(await loadClip('walk'));
    expect(Math.abs(quick - 3 / walkSeconds)).toBeLessThanOrEqual(1);
  });

  it('in the air it jumps then falls, and lands back on the ground move', async () => {
    const air = await play((t) => motion(0, t < 0.5 || t > 2.0), 3);
    const tucked = air[Math.round(1.0 * 30)].people[0];
    const stand = air[0].people[0];
    // knees are lifted in the air compared with standing
    expect(tucked.world[25][2] + tucked.world[26][2]).toBeGreaterThan(stand.world[25][2] + stand.world[26][2] + 0.1);
    const end = air[air.length - 1].people[0];
    expect(end.world[25][2]).toBeCloseTo(stand.world[25][2], 1);
  });

  it('the jump dips the hips on take-off and again on landing, and above the run speed it sprints', async () => {
    const air = await play((t) => motion(0, t < 0.5 || t > 1.5), 3);
    const lift = (f: number) => air[f].people[0].hipsLift ?? 0;
    expect(lift(Math.round(1.0 * 30))).toBeGreaterThan(-0.15); // in the air the body is up
    expect(Math.min(...air.slice(46, 70).map((b) => b.people[0].hipsLift ?? 0))).toBeLessThan(-0.15); // the landing crouch
    expect(lift(air.length - 1)).toBeGreaterThan(-0.12); // and it stands again
    const run = await play(() => motion(4.5), 2), sprint = await play(() => motion(9), 2);
    expect(Math.max(...sprint.map((b) => ankleZ(b))) - Math.min(...sprint.map((b) => ankleZ(b)))).toBeGreaterThan(0.5);
    expect(Math.min(...sprint.map((b) => b.people[0].hipsLift ?? 0))).not.toBeCloseTo(Math.min(...run.map((b) => b.people[0].hipsLift ?? 0)), 2);
  });
});
