import { describe, expect, it } from 'vitest';
import { Registry } from '../../engine/define';
import { registerBuiltins } from '../../engine/nodes';
import { harness } from '../../engine/testing';
import { enabledOutputs, validateGraph } from '../../engine/graph';
import { micNodesOf } from '../../engine/audio/engine';
import { AudioGraphRunner } from '../../engine/audio/runner';
import type { GraphDoc } from '../../engine/types';
import { backgroundCandidates } from '../../engine/process';
import { nodeRects, rectsIntersect } from '../../ui/lib/geometry';
import { ALL_TRIES, TRY_OUTPUT_ID, baseVersion, buildTryProject, buildWhatsNewProject, isBeta, triesFor, whatsNewTitle } from './index';

/** Every try of `version`, each built alone, the way the app builds it when you go to that try. */
function eachTry(version: string, registry: Registry): { id: string; g: GraphDoc }[] {
  return triesFor(version).map((t) => ({ id: t.id, g: buildTryProject(version, t.id, registry) }));
}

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
    expect(whatsNewTitle('0.90.1')).toBe("What's new in 0.9.1");
    const beta = triesFor('0.80.0-beta.9');
    expect(beta.length).toBeGreaterThan(10);
    expect(beta[0].version).toBe('0.80.0-beta.9');
    expect(triesFor('0.80.0-beta.2').every((t) => ['0.80.0-beta.1', '0.80.0-beta.2'].includes(t.version))).toBe(true);
    expect(triesFor('0.80.0').length).toBe(ALL_TRIES.filter((t) => baseVersion(t.version) === '0.80.0').length);
  });

  for (const version of ['0.80.0-beta.9', '0.80.0']) {
    it(`${version}: each try built alone is valid, holds only its own nodes and one Output`, () => {
      const h = { registry: new Registry() };
      registerBuiltins(h.registry);
      const first = buildWhatsNewProject(version, h.registry);
      expect(first.whatsNew?.single).toBe(triesFor(version)[0].id);
      const tries = eachTry(version, h.registry);
      expect(tries.length).toBe(triesFor(version).length);
      expect(tries.length).toBeGreaterThan(0);
      for (const { id, g } of tries) {
        const t = triesFor(version).find((x) => x.id === id)!;
        const idx = triesFor(version).indexOf(t);
        expect(g.name, id).toBe(whatsNewTitle(version));
        expect(g.whatsNew?.mode, id).toBe(isBeta(version) ? 'beta' : 'release');
        expect(g.whatsNew?.single, id).toBe(id);
        expect(g.whatsNew!.tries.length, id).toBe(tries.length);
        expect(validateGraph(g, h.registry), id).toEqual([]);
        for (const n of g.nodes) expect(h.registry.get(n.type), `${id}: ${n.type} exists`).toBeTruthy();
        for (const n of g.nodes) for (const k of Object.keys(n.params)) expect(h.registry.get(n.type)!.params?.[k], `${n.id}: setting ${k} exists on ${n.type}`).toBeTruthy();
        for (const n of g.nodes.filter((x) => x.type === 'media-in')) expect(n.params.assets ?? []).toEqual([]);
        for (const e of g.edges) {
          const a = g.nodes.find((n) => n.id === e.from.node)!;
          const b = g.nodes.find((n) => n.id === e.to.node)!;
          expect(h.registry.get(a.type)!.outputs[e.from.port], `${e.id} from ${e.from.port}`).toBeTruthy();
          expect(h.registry.get(b.type)!.inputs[e.to.port], `${e.id} to ${e.to.port}`).toBeTruthy();
        }
        // only this try: one frame, every node inside it and prefixed with this try's number
        expect(g.frames!.length, id).toBe(1);
        for (const n of g.nodes) {
          expect(n.frame, id).toBe(`f${idx + 1}`);
          expect(n.id.startsWith(`t${idx + 1}_`), `${n.id} belongs to ${id}`).toBe(true);
        }
        const extra = g.nodes.length - t.nodes.length;
        expect(extra === 0 || extra === 1, `${id}: at most the one added Output`).toBe(true);
        // the Output: an image try shows it in the viewer; it never exports on open
        const focus = g.whatsNew!.tries[idx].focus;
        if (extra === 1) {
          expect(g.nodes.some((n) => n.id === `t${idx + 1}_${TRY_OUTPUT_ID}` && n.type === 'image-out' && n.params.enabled === false), id).toBe(true);
          expect(g.edges.some((e) => e.to.node === `t${idx + 1}_${TRY_OUTPUT_ID}`), `${id}: the added Output is wired`).toBe(true);
          expect(focus, id).toBe(`t${idx + 1}_${TRY_OUTPUT_ID}`);
        }
        if (focus) expect(g.nodes.map((n) => n.id), id).toContain(focus);
      }
    });

    it(`${version}: focus nodes evaluate at frame 0 (needs a GPU)`, async (ctx) => {
      const h = await harness().catch(() => null);
      if (!h) return ctx.skip();
      for (const { id, g } of eachTry(version, h.registry)) {
        const small = { ...g, project: { ...g.project, width: 320, height: 180 } };
        const t = g.whatsNew!.tries.find((x) => x.id === id)!;
        const node = g.nodes.find((n) => n.id === t.focus);
        if (!node || SKIP_EVAL.has(node.type) || !h.registry.get(node.type)!.outputs.image) continue;
        await expect(h.evalGraph(small, node.id, { seconds: 0 }), id).resolves.toBeDefined();
      }
    }, 120000);
  }

  // Opening the project runs nothing (CLAUDE.md, "Every version gets a ... project"): only the try being looked at may run.
  describe('opening the project runs nothing', () => {
    for (const version of VERSIONS) {
      it(`${version}: no output is pulled, no live source is on, no sound source plays`, () => {
        const reg = new Registry();
        registerBuiltins(reg);
        // Same functions the app uses to decide what runs: Export everything (enabledOutputs), the browser microphone (micNodesOf),
        // and the sound engine's plan (everything upstream of an Audio Output, plus taps).
        for (const { id, g } of eachTry(version, reg)) {
          expect(enabledOutputs(g, reg).map((n) => n.id), `${id}: outputs that Export / Export everything would pull`).toEqual([]);
          expect(micNodesOf(g, reg).map((n) => n.id), `${id}: nodes that would open the microphone`).toEqual([]);
          for (const n of g.nodes.filter((x) => LIVE_SOURCES.includes(x.type))) expect(n.bypass, `${id}: ${n.id} (${n.type}) is a live source: give it off: true`).toBe(true);
          const runner = new AudioGraphRunner(reg, { sampleRate: 48000 });
          runner.setGraph(g);
          const running = [...((runner as unknown as { nodes: Map<string, { def: { category: string } }> }).nodes)];
          const sources = running.filter(([nid, pn]) => pn.def.category === 'audio-source' && !g.nodes.find((n) => n.id === nid)?.bypass).map(([nid]) => nid);
          expect(sources, `${id}: sound sources that start playing`).toEqual([]);
        }
      });
    }
  });

  it('a try can set project settings; the Live try starts a background cache only when it is viewed', () => {
    const reg = new Registry();
    registerBuiltins(reg);
    const live = buildTryProject('0.81.0-beta.1', 'b81-1-live-background-cache', reg);
    expect(live.project.workMode).toBe('live');
    expect(live.project.width).toBe(1280);
    expect(buildTryProject('0.81.0-beta.1', 'b81-1-fill-cache', reg).project.workMode).toBeUndefined();
    const fire = live.nodes.find((n) => n.type === 'smoke-fire-3d')!;
    const none = () => ({ state: 'none' }) as never;
    // opened: the Output is switched off, nothing is viewed, so nothing caches
    expect(backgroundCandidates(live, reg, none, null)).toEqual([]);
    // viewing the try's Output (what the app does) makes the fire upstream of it a candidate
    expect(backgroundCandidates(live, reg, none, live.whatsNew!.tries.find((t) => t.id === 'b81-1-live-background-cache')!.focus ?? null)).toEqual([fire.id]);
  });

  it('no two nodes of any try overlap when it opens, and the added Output stays clear of the nodes', () => {
    const registry = new Registry();
    registerBuiltins(registry);
    for (const version of VERSIONS) {
      for (const { id, g } of eachTry(version, registry)) {
        const rects = [...nodeRects(g, registry).entries()];
        for (let i = 0; i < rects.length; i++) {
          for (let j = i + 1; j < rects.length; j++) {
            expect(rectsIntersect(rects[i][1], rects[j][1]), `${version} ${id}: ${rects[i][0]} overlaps ${rects[j][0]}`).toBe(false);
          }
        }
      }
    }
  });

  it('b13-straight-wires: Noise, Gradient in the way, Blur, then Output, left to right in one row', () => {
    const registry = new Registry();
    registerBuiltins(registry);
    const g = buildTryProject('0.80.0-beta.15', 'b13-straight-wires', registry);
    const x = (n: string) => g.nodes.find((q) => q.id.endsWith(`_${n}`))!.x;
    expect(x('noise')).toBeLessThan(x('grad'));
    expect(x('grad')).toBeLessThan(x('blur'));
    expect(x('blur')).toBeLessThan(x(TRY_OUTPUT_ID));
  });
});
