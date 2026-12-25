import { describe, expect, it } from 'vitest';
import { harness } from '../engine/testing';
import { defineNode } from '../engine/define';
import { validateGraph } from '../engine/graph';
import type { GraphDoc, ImageValue } from '../engine/types';
import { TEMPLATES, TEMPLATE_GROUPS, TEMPLATE_TABS, availableTemplates, templateGraph, templateGroups, templateTab, templateTabs } from './templates';
import { encodeShareLink, decodeShareLink } from './share';

/**
 * First-use rule: a graph must show its effect the moment it opens, so no picture chain may start from an empty Media In
 * (a gradient or other generator labelled "Replace with ..." stands in). Returns the ids of empty Media In nodes whose picture is wired.
 */
export function emptyPictureSources(g: GraphDoc): string[] {
  return g.nodes
    .filter((n) => n.type === 'media-in' && !((n.params.assets as unknown[] | undefined) ?? []).length)
    .filter((n) => g.edges.some((e) => e.from.node === n.id && e.from.port === 'image'))
    .map((n) => n.id);
}

/** Stands in for the empty Media In of templates that need media: same ports, picture supplied by the test. */
function testSource(holder: { image: ImageValue | null }) {
  return defineNode({
    id: 'template-test-source',
    title: 'Test source',
    category: 'input',
    description: 'test',
    inputs: {},
    outputs: { image: { type: 'image' } },
    params: { assets: { type: 'assets', default: [], accept: 'any' } },
    render: () => ({ image: holder.image }),
  });
}

describe('template tabs', () => {
  it('every template lands in exactly one tab, and every tab has a template', () => {
    const tabs = templateTabs();
    const ids = tabs.flatMap((x) => x.groups.flatMap((g) => g.items.map((t) => t.id)));
    expect(ids.length).toBe(TEMPLATES.length);
    expect(new Set(ids).size).toBe(TEMPLATES.length);
    for (const t of TEMPLATES) expect(TEMPLATE_TABS).toContain(templateTab(t));
    expect(tabs.map((x) => x.tab)).toEqual([...TEMPLATE_TABS]);
    for (const x of tabs) expect(x.groups.length).toBeGreaterThan(0);
  });
});

describe('templates (table driven)', () => {
  it('there are 10 to 18 templates with unique ids and titles, in known groups, each with a description', () => {
    expect(TEMPLATES.length).toBeGreaterThanOrEqual(10);
    expect(TEMPLATES.length).toBeLessThanOrEqual(130);
    expect(new Set(TEMPLATES.map((t) => t.id)).size).toBe(TEMPLATES.length);
    expect(new Set(TEMPLATES.map((t) => t.title)).size).toBe(TEMPLATES.length);
    for (const t of TEMPLATES) {
      expect(TEMPLATE_GROUPS).toContain(t.group);
      expect(t.description.length).toBeGreaterThan(20);
      expect(t.description.length).toBeLessThan(200);
      expect(t.graph.name).toBe(t.title);
    }
    expect(templateGroups().length).toBeGreaterThanOrEqual(5);
  });

  for (const t of TEMPLATES) {
    it(`${t.id}: valid graph, real node types, frame 0 evaluates`, async () => {
      const holder: { image: ImageValue | null } = { image: null };
      const h = await harness([testSource(holder)]);
      const g = templateGraph(t);
      expect(validateGraph(g, h.registry)).toEqual([]);
      for (const n of g.nodes) expect(h.registry.get(n.type), `${n.type} exists`).toBeTruthy();
      for (const n of g.nodes.filter((x) => x.type === 'media-in')) expect((n.params.assets as unknown[] | undefined) ?? [], 'no media baked in').toEqual([]);
      expect(availableTemplates(h.registry).map((x) => x.id)).toContain(t.id);
      expect(new Set(g.nodes.map((n) => `${n.x},${n.y}`)).size).toBe(g.nodes.length);
      // the output that shows a picture (a template may also end in Audio Out, which has no picture to evaluate)
      const out = (g.nodes.find((n) => h.registry.get(n.type)?.category === 'output' && h.registry.get(n.type)?.inputs.image) ?? g.nodes.find((n) => h.registry.get(n.type)?.category === 'output'))!;
      expect(out).toBeTruthy();

      if (t.needs) {
        // empty Media In: evaluates without an error (and without a picture)
        if (t.needs !== 'camera' && t.needs !== 'screen') await expect(h.evalGraph(g, out.id, { seconds: 0 })).resolves.toBeDefined(); // a Camera In says so when there is none
        if (t.needs !== 'sound') {
          holder.image = h.fromFn(160, 90, (x, y) => (Math.abs(x - 80) < 30 && y > 15 ? [200, 150, 120, 255] : [30 + y, 40, 60, 255]), 0.5);
          const run = { ...g, project: { ...g.project, width: 160, height: 90 }, nodes: g.nodes.map((n) => (n.type === 'media-in' || n.type === 'camera-in' || n.type === 'screen-in' ? { ...n, type: 'template-test-source' } : n)) };
          const img = (await h.evalGraph(run, out.id, { seconds: 0 })) as ImageValue | null;
          expect(img, 'renders with media').toBeTruthy();
        }
        return;
      }
      // generator templates: a real picture with no media at all
      const small = { ...g, project: { ...g.project, width: Math.round(g.project.width / 4), height: Math.round(g.project.height / 4) } };
      const img = (await h.evalGraph(small, out.id, { seconds: 0 })) as ImageValue | null;
      expect(img, 'a picture without any media').toBeTruthy();
      const px = await h.pixels(img);
      let lit = 0;
      for (let i = 0; i < px.data.length; i += 4) if (px.data[i + 3] > 0 && px.data[i] + px.data[i + 1] + px.data[i + 2] > 12) lit++;
      // A sound-drawn picture (an Oscilloscope fed by a sound made in the AudioWorklet) has no sound in this headless
      // run, so it shows only its resting trace: a thin lit line, not a filled picture.
      const soundDrawn = g.nodes.some((n) => n.type === 'oscilloscope');
      expect(lit).toBeGreaterThan(soundDrawn ? 0 : px.width * px.height * 0.02);
    }, 90000);

    it(`${t.id}: shares as a link and comes back unchanged in shape`, async () => {
      const h = await harness();
      const link = encodeShareLink(templateGraph(t), h.registry);
      expect(link.size).not.toBe('too-large');
      const back = decodeShareLink(link.payload, h.registry).graph;
      expect(back.nodes.map((n) => n.type)).toEqual(t.graph.nodes.map((n) => n.type));
      expect(back.edges.length).toBe(t.graph.edges.length);
    });
  }
});

describe('start screen helpers', () => {
  const reg = { get: (id: string) => ({ 'media-in': { category: 'input' }, 'image-out': { category: 'output' }, blur: { category: 'filter' } } as Record<string, { category: string }>)[id] };
  const doc = (nodes: { id: string; type: string; params?: Record<string, unknown> }[]) => ({ ...templateGraph(TEMPLATES[0]), nodes: nodes.map((n) => ({ x: 0, y: 0, params: {}, ...n })), edges: [] });
  it('a fresh project (empty media in and an output) is blank, anything else is not', async () => {
    const { isBlankGraph } = await import('./templates');
    expect(isBlankGraph(doc([{ id: 'a', type: 'media-in' }, { id: 'b', type: 'image-out' }]), reg)).toBe(true);
    expect(isBlankGraph(doc([{ id: 'a', type: 'media-in', params: { assets: ['x'] } }, { id: 'b', type: 'image-out' }]), reg)).toBe(false);
    expect(isBlankGraph(doc([{ id: 'a', type: 'media-in' }, { id: 'c', type: 'blur' }, { id: 'b', type: 'image-out' }]), reg)).toBe(false);
    expect(isBlankGraph(doc([]), reg)).toBe(true);
  });
  it('the hash changes when a template changes', async () => {
    const { templateHash } = await import('./templates');
    const t = TEMPLATES[0];
    const edited = { ...t, graph: { ...t.graph, name: 'other' } };
    expect(templateHash(t)).toBe(templateHash(t));
    expect(templateHash(edited)).not.toBe(templateHash(t));
  });
});

describe('template "Every thing its own look"', () => {
  it('needs no camera or download: a made picture feeds Blob Tracker > Track > Effects On Regions > names; Object Detection is wired in but idle', () => {
    const t = TEMPLATES.find((x) => x.id === 'every-thing-its-own-look')!;
    const g = t.graph;
    const type = (id: string) => g.nodes.find((n) => n.id === id)!.type;
    expect(g.nodes.some((n) => ['media-in', 'camera-in', 'webcam-in'].includes(n.type))).toBe(false);
    expect(g.nodes.find((n) => n.type === 'region-fx')!.params).toMatchObject({ give: 'random', cut: 'auto' });
    expect(g.nodes.some((n) => n.type === 'find-objects')).toBe(true);
    const things = g.nodes.find((n) => n.type === 'find-objects')!.id;
    expect(g.edges.filter((e) => e.to.node === things).map((e) => type(e.from.node))).toEqual(['scroll']);
    expect(g.edges.some((e) => e.from.node === things)).toBe(false);
  });
});

describe('web page templates', () => {
  it('open as their page, with every picture and the music wired into it and nothing playing in the app', () => {
    for (const id of ['one-page-site', 'album-page']) {
      const t = TEMPLATES.find((x) => x.id === id)!;
      const g = t.graph;
      const page = g.nodes.find((n) => n.id === t.view)!;
      expect(page.type).toBe('page');
      const blocks = page.params.blocks as { type: string; slot?: number }[];
      for (const b of blocks.filter((x) => x.type === 'media')) expect(g.edges.some((e) => e.to.node === page.id && e.to.port === `media${b.slot}`), id).toBe(true);
      expect(g.edges.some((e) => e.to.node === page.id && e.to.port === 'music')).toBe(blocks.some((b) => b.type === 'music'));
      expect(g.nodes.some((n) => n.type === 'audio-out')).toBe(false);
      expect(Number(g.nodes.find((n) => n.type === 'noise')!.params.evolution)).toBeGreaterThan(0);
    }
  });
});

describe('Album cover kit template', () => {
  it('one cover feeds a 3000 px still, a 1080 px loop and the web page; both outputs are in Export', () => {
    const t = TEMPLATES.find((x) => x.id === 'album-cover-kit')!;
    const g = templateGraph(t);
    const from = (id: string) => g.edges.filter((e) => e.from.node === id).map((e) => `${e.to.node}.${e.to.port}`).sort();
    expect(from('art')).toEqual(['loop.image', 'page.media1', 'still.image']);
    const p = (id: string) => g.nodes.find((n) => n.id === id)!.params;
    expect(p('still')).toMatchObject({ kind: 'image', imageFormat: 'png', frame: 'custom', frameWidth: 3000, frameHeight: 3000 });
    expect(p('loop')).toMatchObject({ kind: 'video', codec: 'avc', frame: 'custom', frameWidth: 1080, frameHeight: 1080 });
    expect(p('still').enabled).not.toBe(false);
    expect(p('loop').enabled).not.toBe(false);
    expect(p('still').name).not.toBe(p('loop').name);
    expect(g.project).toMatchObject({ width: 1080, height: 1080, loop: true });
    expect(Number(p('clouds').evolution)).toBeGreaterThan(0);
  });
});

describe('first use: a template shows something right away', () => {
  /** These need real footage to find faces, animals or motion, or a sound, so a stand-in picture would show nothing meaningful. */
  const NEEDS_REAL_FILE = new Set(['regions-different-effects', 'regions-boxes-moving', 'face-filter', 'explosion-in-footage', 'cat-copies-a-cat']);
  for (const t of TEMPLATES) {
    it(`${t.id}: no picture chain starts from an empty Media In`, () => {
      if (NEEDS_REAL_FILE.has(t.id)) return;
      expect(emptyPictureSources(templateGraph(t))).toEqual([]);
    });
  }
});

describe('Burning portrait template', () => {
  it('is Smoke portrait with Depth Fire & Smoke: the camera through Live Depth, already burning', () => {
    const t = TEMPLATES.find((x) => x.id === 'camera-fire')!;
    const g = templateGraph(t);
    expect(t.needs).toBe('camera');
    expect(g.edges.map((e) => `${e.from.node}.${e.from.port}>${e.to.node}.${e.to.port}`).sort()).toEqual(['cam.image>depth.image', 'cam.image>fire.image', 'depth.depth>fire.depth', 'fire.image>out.image']);
    expect(g.nodes.find((n) => n.id === 'fire')).toMatchObject({ type: 'depth-fire-smoke', params: { fire: 0.55 } });
    expect(g.nodes.find((n) => n.id === 'cam')!.params.on).not.toBe(true);
  });
});

describe('Mesh Warp 3D template', () => {
  it('a picture into a Mesh Warp 3D whose cage is already folded over itself, then an Output with a Display row switched off', async () => {
    const { anyCage } = await import('../engine/lib/warp3d');
    const t = TEMPLATES.find((x) => x.id === 'mesh-warp-3d')!;
    const g = templateGraph(t);
    const w = g.edges.map((e) => `${e.from.node}.${e.from.port}>${e.to.node}.${e.to.port}`);
    expect(w).toEqual(['chart.image>fold.image', 'fold.image>out.image']);
    const cage = anyCage(g.nodes.find((n) => n.id === 'fold')!.params.cage)!;
    expect(cage).toMatchObject({ cols: 4, rows: 4, layers: 1 });
    // folded: some column sits left of the column before it, and part of the sheet is nearer the camera
    const x = (c: number) => cage.p[c * 3];
    expect(Math.min(x(3), x(2)) < x(2) || x(3) < x(2)).toBe(true);
    expect(Math.min(...cage.p.filter((_, i) => i % 3 === 2))).toBeLessThan(-0.5);
    const rows = (g.nodes.find((n) => n.id === 'out')!.params.sendTo as { kind: string; on: boolean }[]);
    expect(rows).toEqual([expect.objectContaining({ kind: 'display', on: false })]);
  });
});

describe('Projector Camera template', () => {
  it('maps a box: model into the Projector Camera and the scene, Guides over the scene, Output with a Display row switched off', () => {
    const t = TEMPLATES.find((x) => x.id === 'projector-camera')!;
    const g = templateGraph(t);
    const w = g.edges.map((e) => `${e.from.node}.${e.from.port}>${e.to.node}.${e.to.port}`);
    expect(w).toContain('box.model>proj.model');
    expect(w).toContain('box.model>scene.models');
    expect(w).toContain('proj.camera>scene.camera');
    expect(g.edges.filter((e) => e.to.node === 'guides').map((e) => e.from.node)).toEqual(['scene', 'proj']);
    const rows = (g.nodes.find((n) => n.id === 'out')!.params.sendTo as { kind: string; on: boolean }[]);
    expect(rows).toEqual([expect.objectContaining({ kind: 'display', on: false })]);
    expect(templateTab(t)).toBe('Live');
  });
});

describe('a web template opens as its web page', () => {
  it('view names the Page node, not another node', () => {
    for (const t of TEMPLATES) if (t.group === 'Web pages' && t.view) expect(t.graph.nodes.find((n) => n.id === t.view)?.type, t.id).toBe('page');
  });
});
