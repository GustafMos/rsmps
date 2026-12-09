import { describe, expect, it } from 'vitest';
import { Registry } from '../../engine/define';
import { registerBuiltins } from '../../engine/nodes';
import { harness } from '../../engine/testing';
import { enabledOutputs, validateGraph } from '../../engine/graph';
import { micNodesOf } from '../../engine/audio/engine';
import { AudioGraphRunner } from '../../engine/audio/runner';
import { frameRects } from '../../ui/lib/geometry';
import { ALL_TRIES, baseVersion, buildWhatsNewProject, isBeta, triesFor, whatsNewTitle } from './index';

/** Nodes that open the microphone, camera or screen, or listen to the outside world. In a try they must start switched off (`off: true`). */
const LIVE_SOURCES = ['microphone', 'camera-in', 'screen-in', 'phone-camera', 'phone-camera-rig', 'phone-link', 'url-in', 'webpage-in', 'crowd-cameras', 'world-ar', 'midi-device'];
/** Every version that has tries, as the project would be built for it (each beta, and the full release). */
const VERSIONS = [...new Set(ALL_TRIES.map((t) => t.version))].flatMap((v) => [v, baseVersion(v)]).filter((v, i, a) => a.indexOf(v) === i);

const ID_RULE = /^b\d+-[a-z0-9-]+$|^r-[a-z0-9-]+$/;
/** Nodes that need a camera, a screen, a model download or sound, so a headless run only checks they do not throw where it can. */
const SKIP_EVAL = new Set(['screen-in', 'animal-pose', 'microphone', 'modeler-3d']);

describe('whats-new tries', () => {
  it('ids are unique and follow the rule; steps and titles are short', () => {
    expect(new Set(ALL_TRIES.map((t) => t.id)).size).toBe(ALL_TRIES.length);
    for (const t of ALL_TRIES) {
      expect(t.id, t.id).toMatch(ID_RULE);
      expect(t.steps.length, t.id).toBeGreaterThanOrEqual(1);
      expect(t.steps.length, t.id).toBeLessThanOrEqual(5);
      expect(t.title.length, t.id).toBeLessThanOrEqual(40);
      expect(t.expect.length, t.id).toBeGreaterThan(10);
      expect(new Set(t.nodes.map((n) => n.id)).size, t.id).toBe(t.nodes.length);
      if (t.focus) expect(t.nodes.map((n) => n.id), t.id).toContain(t.focus);
    }
  });

  it('versions', () => {
    expect(isBeta('0.80.0-beta.9')).toBe(true);
    expect(baseVersion('0.80.0-beta.9')).toBe('0.80.0');
    expect(whatsNewTitle('0.80.0-beta.9')).toBe('Test this beta');
    expect(whatsNewTitle('0.80.0')).toBe("What's new in 0.8");
    const beta = triesFor('0.80.0-beta.9');
    expect(beta.length).toBeGreaterThan(10);
    expect(beta[0].version).toBe('0.80.0-beta.9');
    expect(triesFor('0.80.0-beta.2').every((t) => ['0.80.0-beta.1', '0.80.0-beta.2'].includes(t.version))).toBe(true);
    expect(triesFor('0.80.0').length).toBe(ALL_TRIES.filter((t) => baseVersion(t.version) === '0.80.0').length);
  });

  for (const version of ['0.80.0-beta.9', '0.80.0']) {
    it(`${version}: project is valid and frames do not overlap`, () => {
      const h = { registry: new Registry() };
      registerBuiltins(h.registry);
      const g = buildWhatsNewProject(version);
      expect(g.name).toBe(whatsNewTitle(version));
      expect(g.whatsNew?.mode).toBe(isBeta(version) ? 'beta' : 'release');
      expect(g.whatsNew?.tries.length).toBe(triesFor(version).length);
      expect(g.whatsNew!.tries.length).toBeGreaterThan(0);
      expect(validateGraph(g, h.registry)).toEqual([]);
      for (const n of g.nodes) expect(h.registry.get(n.type), `${n.type} exists`).toBeTruthy();
      for (const n of g.nodes) for (const k of Object.keys(n.params)) expect(h.registry.get(n.type)!.params?.[k], `${n.id}: setting ${k} exists on ${n.type}`).toBeTruthy();
      for (const n of g.nodes.filter((x) => x.type === 'media-in')) expect(n.params.assets ?? []).toEqual([]);
      for (const e of g.edges) {
        const a = g.nodes.find((n) => n.id === e.from.node)!;
        const b = g.nodes.find((n) => n.id === e.to.node)!;
        expect(h.registry.get(a.type)!.outputs[e.from.port], `${e.id} from ${e.from.port}`).toBeTruthy();
        expect(h.registry.get(b.type)!.inputs[e.to.port], `${e.id} to ${e.to.port}`).toBeTruthy();
      }
      const rects = [...frameRects(g, h.registry).entries()];
      expect(rects.length).toBe(g.frames!.length);
      for (let i = 0; i < rects.length; i++)
        for (let j = i + 1; j < rects.length; j++) {
          const [a, b] = [rects[i][1], rects[j][1]];
          const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
          expect(apart, `${rects[i][0]} and ${rects[j][0]} overlap`).toBe(true);
        }
    });

    it(`${version}: focus nodes evaluate at frame 0 (needs a GPU)`, async (ctx) => {
      const h = await harness().catch(() => null);
      if (!h) return ctx.skip();
      const g = buildWhatsNewProject(version);
      const small = { ...g, project: { ...g.project, width: 320, height: 180 } };
      for (const t of g.whatsNew!.tries) {
        const node = g.nodes.find((n) => n.id === t.focus);
        if (!node || SKIP_EVAL.has(node.type) || !h.registry.get(node.type)!.outputs.image) continue;
        await expect(h.evalGraph(small, node.id, { seconds: 0 }), t.id).resolves.toBeDefined();
      }
    }, 120000);
  }

  // Opening the project runs nothing (CLAUDE.md, "Every version gets a ... project"): only the try being looked at may run.
  describe('opening the project runs nothing', () => {
    for (const version of VERSIONS) {
      it(`${version}: no output is pulled, no live source is on, no sound source plays`, () => {
        const reg = new Registry();
        registerBuiltins(reg);
        const g = buildWhatsNewProject(version);
        // Same functions the app uses to decide what runs: Export everything (enabledOutputs), the browser microphone (micNodesOf),
        // and the sound engine's plan (everything upstream of an Audio Output, plus taps).
        expect(enabledOutputs(g, reg).map((n) => n.id), 'outputs that Export / Export everything would pull').toEqual([]);
        expect(micNodesOf(g, reg).map((n) => n.id), 'nodes that would open the microphone').toEqual([]);
        for (const n of g.nodes.filter((x) => LIVE_SOURCES.includes(x.type))) expect(n.bypass, `${n.id} (${n.type}) is a live source: give it off: true`).toBe(true);
        const runner = new AudioGraphRunner(reg, { sampleRate: 48000 });
        runner.setGraph(g);
        const running = [...((runner as unknown as { nodes: Map<string, { def: { category: string } }> }).nodes)];
        const sources = running.filter(([id, pn]) => pn.def.category === 'audio-source' && !g.nodes.find((n) => n.id === id)?.bypass).map(([id]) => id);
        expect(sources, 'sound sources that start playing').toEqual([]);
      });
    }
  });
});
