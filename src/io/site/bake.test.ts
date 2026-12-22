/** Website export: the temporary graph, the still / moving choice, what ends up in the zip, escaping, and the one-step "Web page". */
import { unzipSync } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import { Registry } from '../../engine/define';
import { addNode, connect, createGraph } from '../../engine/graph';
import { registerBuiltins } from '../../engine/nodes';
import type { GraphDoc } from '../../engine/types';
import type { ExportRequest, ExportedFile } from '../api';
import { bakeSite, buildWebsiteZip, mediaFrame, tempGraph, type BakeDeps } from './bake';
import { zipSite } from './zip';

const registry = new Registry();
registerBuiltins(registry);

/** A Page showing a noise (media1) and a shape (media2), plus the project's own Output and Audio Out. */
function site(pageParams: Record<string, unknown> = {}) {
  let g: GraphDoc = createGraph('Mine');
  const add = (type: string, params: Record<string, unknown> = {}) => {
    const r = addNode(g, registry, type, { x: 0, y: 0 }, params);
    g = r.graph;
    return r.node.id;
  };
  const noise = add('noise');
  const shape = add('shape');
  const out = add('image-out');
  const sound = add('audio-out');
  const page = add('page', { blocks: [{ id: 'b1', type: 'heading', text: 'Hi <script>alert(1)</script>' }, { id: 'b2', type: 'media', slot: 1 }, { id: 'b3', type: 'media', slot: 2 }, { id: 'b4', type: 'media', slot: 3 }, { id: 'b5', type: 'button', label: 'Go', link: 'javascript:alert(1)' }], ...pageParams });
  g = connect(g, registry, { node: noise, port: 'image' }, { node: out, port: 'image' });
  g = connect(g, registry, { node: noise, port: 'image' }, { node: page, port: 'media1' });
  g = connect(g, registry, { node: shape, port: 'image' }, { node: page, port: 'media2' });
  return { g, noise, shape, out, sound, page };
}

/** Deps that "render": a node fed by `moving` changes from frame to frame, and every temporary Output gives a small file. */
function fake(moving: string | null, over: Partial<BakeDeps> = {}) {
  const requests: ExportRequest[] = [];
  const deps: BakeDeps = {
    registry,
    assetKind: () => undefined,
    look: async (g, node, seconds) => {
      const from = g.edges.find((e) => e.to.node === node)!.from.node;
      return from === moving ? { hash: String(seconds), still: false } : { hash: 'same', still: true };
    },
    canH264: async () => true,
    run: async (req) => {
      requests.push(req);
      return req.outputs.map((id): ExportedFile => {
        const p = req.graph.nodes.find((n) => n.id === id)!.params;
        const ext = p.kind === 'video' ? (p.codec === 'vp9' ? 'webm' : 'mp4') : p.imageFormat === 'jpeg' ? 'jpg' : 'png';
        return { name: `${String(p.name)}.${ext}`, blob: new Blob([new Uint8Array([1, 2, 3])]) };
      });
    },
    ...over,
  };
  return { deps, requests };
}

describe('website export', () => {
  it('renders from a temporary graph and leaves the project as it was', async () => {
    const s = site();
    const before = JSON.stringify(s.g);
    const f = fake(s.noise);
    await bakeSite(f.deps, s.g, s.page, { item: 0 });
    expect(JSON.stringify(s.g)).toBe(before);
    const req = f.requests[0]!;
    expect(req.zip).toBe(false);
    expect(req.graph.nodes.some((n) => n.id === s.out || n.id === s.sound)).toBe(false);
    expect(req.graph.project.loops).toBe(1);
    // the only Audio Out left is a switched-off one, so no video carries sound
    expect(req.graph.nodes.filter((n) => n.type === 'audio-out').map((n) => n.params.enabled)).toEqual([false]);
  });

  it('makes a video with a poster for a moving picture and a PNG for a still one', async () => {
    const s = site({ mediaSize: '720' });
    const f = fake(s.noise);
    const { files } = await bakeSite(f.deps, s.g, s.page, { item: 0 });
    expect(Object.keys(files).sort()).toEqual(['assets/home-1.jpg', 'assets/home-1.mp4', 'assets/home-2.png', 'index.html', 'style.css']);
    const g = f.requests[0]!.graph;
    const video = g.nodes.find((n) => n.params.kind === 'video')!;
    expect(video.params.frameWidth).toBe(mediaFrame(g.project, 720).width);
    // over the page's background: a colour below the picture
    const into = g.edges.find((e) => e.to.node === video.id)!.from.node;
    expect(g.nodes.find((n) => n.id === into)!.type).toBe('stack');
    expect(g.edges.filter((e) => e.to.node === into).map((e) => g.nodes.find((n) => n.id === e.from.node)!.type)).toEqual(['solid', 'noise']);
    const html = files['index.html'] as string;
    expect(html).toContain('<video class="pg-media" autoplay muted loop playsinline poster="assets/home-1.jpg" src="assets/home-1.mp4"></video>');
    expect(html).toContain('<img class="pg-media" src="assets/home-2.png" alt="">');
    expect(html).not.toContain('Wire a picture');
  });

  it('uses WebM where H.264 cannot be written, and a loop that changes only every third is still a video', async () => {
    const s = site();
    const f = fake(null, {
      canH264: async () => false,
      // repeats three times per loop: the frames at 0, 1/3 and 2/3 match, the second frame does not
      look: async (g, _node, seconds) => ({ hash: String(Math.round(seconds * g.project.fps) % Math.round((g.project.duration * g.project.fps) / 3)), still: false }),
    });
    const { files } = await bakeSite(f.deps, s.g, s.page, { item: 0 });
    expect(Object.keys(files)).toContain('assets/home-1.webm');
  });

  it('the length is one master loop', () => {
    const s = site();
    const g = { ...s.g, project: { ...s.g.project, duration: 12, loopLength: 4, loops: 3 } };
    expect(tempGraph(g, registry).project).toMatchObject({ duration: 4, loops: 1 });
    expect(mediaFrame({ width: 1080, height: 1350 }, 1280)).toEqual({ width: 1024, height: 1280 });
  });

  it('escapes text, drops unsafe links, loads nothing from outside and needs no script', async () => {
    const s = site();
    const { files } = await bakeSite(fake(s.noise).deps, s.g, s.page, { item: 0 });
    const html = files['index.html'] as string;
    expect(html).not.toContain('<script');
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('javascript:');
    expect(html).toContain("script-src 'none'");
    expect(html + (files['style.css'] as string)).not.toMatch(/https?:\/\/|url\(|@import/);
  });

  it('zips the pages and assets, sub pages included, at safe relative paths', async () => {
    const s = site();
    let g = s.g;
    const about = addNode(g, registry, 'page', { x: 0, y: 0 }, { title: 'About ../me', blocks: [{ id: 'b1', type: 'media', slot: 1 }] });
    g = connect(about.graph, registry, { node: s.shape, port: 'image' }, { node: about.node.id, port: 'media1' });
    g = connect(g, registry, { node: about.node.id, port: 'page' }, { node: s.page, port: 'pages1' });
    const { zip, fileName } = await buildWebsiteZip(fake(s.noise).deps, g, s.page, { item: 0 });
    expect(fileName).toBe('mine-website.zip');
    const names = Object.keys(unzipSync(new Uint8Array(await zip.arrayBuffer()))).sort();
    expect(names).toEqual(['about-me.html', 'assets/home-1.jpg', 'assets/home-1.mp4', 'assets/home-2.png', 'index.html', 'style.css']);
    await expect(zipSite({ '../x.html': 'x' })).rejects.toThrow(/Unsafe/);
    await expect(zipSite({ '/x.html': 'x' })).rejects.toThrow(/Unsafe/);
  });

  it('says why when a picture cannot be rendered, and stops when cancelled', async () => {
    const s = site();
    const bad = fake(s.noise, { run: async () => [{ name: 'errors.txt', blob: new Blob(['Picture home-1: broke']) }] });
    await expect(bakeSite(bad.deps, s.g, s.page, { item: 0 })).rejects.toThrow(/broke/);
    const ac = new AbortController();
    ac.abort();
    await expect(bakeSite(fake(s.noise).deps, s.g, s.page, { item: 0, signal: ac.signal })).rejects.toThrow(/canceled/i);
  });
});

/** A Page with a Music block wired from a drum machine, plus a sub page playing the same beat and linking back. */
function musicSite() {
  const s = site();
  let g = s.g;
  const beat = addNode(g, registry, 'drum-machine', { x: 0, y: 0 });
  g = connect(beat.graph, registry, { node: beat.node.id, port: 'audio' }, { node: s.page, port: 'music' });
  const about = addNode(g, registry, 'page', { x: 0, y: 0 }, { title: 'About', blocks: [{ id: 'b1', type: 'music' }, { id: 'b2', type: 'media', slot: 1 }] });
  g = connect(about.graph, registry, { node: beat.node.id, port: 'audio' }, { node: about.node.id, port: 'music' });
  g = connect(g, registry, { node: s.shape, port: 'image' }, { node: about.node.id, port: 'media1' });
  g = connect(g, registry, { node: about.node.id, port: 'page' }, { node: s.page, port: 'pages1' });
  g = { ...g, nodes: g.nodes.map((n) => (n.id === s.page ? { ...n, params: { ...n.params, blocks: [{ id: 'b1', type: 'music' }, { id: 'b2', type: 'media', slot: 1 }, { id: 'b3', type: 'button', label: 'About', link: `page:${about.node.id}` }] } } : n)) };
  return { ...s, g, beat: beat.node.id, about: about.node.id };
}

/** The fake exporter, plus: an Audio Out asked for by id gives a sound file. */
function fakeWithSound(moving: string | null) {
  const f = fake(moving);
  const run = f.deps.run;
  f.deps.run = async (req) => {
    if (req.audioFormat) {
      f.requests.push(req);
      return [{ name: 'Mine.m4a', blob: new Blob([new Uint8Array([9])]) }];
    }
    return run(req);
  };
  return f;
}

describe('website music and sub pages', () => {
  it('renders the wired sound once, apart from the pictures, and puts a player that never autoplays on both pages', async () => {
    const s = musicSite();
    const f = fakeWithSound(s.noise);
    const { files } = await bakeSite(f.deps, s.g, s.page, { item: 0 });
    const sound = f.requests.filter((r) => r.audioFormat);
    expect(sound).toHaveLength(1);
    expect(sound[0].audioFormat).toBe('m4a');
    // only the music's own Audio Out, so nothing else is in the file
    const outs = sound[0].graph.nodes.filter((n) => n.type === 'audio-out');
    expect(outs.map((n) => n.id)).toEqual(sound[0].outputs);
    expect(sound[0].graph.edges.filter((e) => e.to.node === outs[0].id).map((e) => e.from.node)).toEqual([s.beat]);
    // the picture run has no enabled Audio Out, so videos stay silent
    const pictures = f.requests.find((r) => !r.audioFormat)!;
    expect(pictures.graph.nodes.filter((n) => n.type === 'audio-out').map((n) => n.params.enabled)).toEqual([false]);
    expect(files['assets/home-music.m4a']).toEqual(new Uint8Array([9]));
    for (const page of ['index.html', 'about.html']) {
      expect(files[page]).toContain('<audio class="pg-audio" controls loop preload="none" src="assets/home-music.m4a"></audio>');
      expect(files[page]).not.toMatch(/<audio[^>]*autoplay/);
    }
  });

  it('two pages link to each other with relative links, and both are in the zip', async () => {
    const s = musicSite();
    const { zip } = await buildWebsiteZip(fakeWithSound(s.noise).deps, s.g, s.page, { item: 0 });
    const z = unzipSync(new Uint8Array(await zip.arrayBuffer()));
    const text = (n: string) => new TextDecoder().decode(z[n]);
    expect(Object.keys(z)).toEqual(expect.arrayContaining(['index.html', 'about.html', 'style.css', 'assets/home-music.m4a']));
    for (const [page, here] of [['index.html', 'Mine'], ['about.html', 'About']] as const) {
      const html = text(page);
      expect(html).toContain('<a href="index.html" data-page="0"');
      expect(html).toContain('<a href="about.html" data-page="1"');
      expect(html).toContain(`aria-current="page">${here}</a>`);
      expect(html).toContain('href="style.css"');
      for (const m of html.matchAll(/(?:href|src|poster)="([^"]*)"/g)) if (!m[1].startsWith('mailto:')) expect(z[m[1]], `${page} -> ${m[1]}`).toBeDefined();
    }
  });

  it('an empty Music block is left out of the website', async () => {
    const s = site({ blocks: [{ id: 'b1', type: 'music' }] });
    const f = fakeWithSound(null);
    const { files } = await bakeSite(f.deps, s.g, s.page, { item: 0 });
    expect(files['index.html']).not.toContain('<audio');
    expect(f.requests.filter((r) => r.audioFormat)).toHaveLength(0);
  });

  it('a loop between pages, or a page wired into itself, cannot be made and does not hang a hand-made file', async () => {
    const s = musicSite();
    expect(() => connect(s.g, registry, { node: s.page, port: 'page' }, { node: s.about, port: 'pages1' })).toThrow();
    expect(() => connect(s.g, registry, { node: s.page, port: 'page' }, { node: s.page, port: 'pages2' })).toThrow();
    const looped: GraphDoc = { ...s.g, edges: [...s.g.edges, { id: 'back', from: { node: s.page, port: 'page' }, to: { node: s.about, port: 'pages1' } }, { id: 'self', from: { node: s.page, port: 'page' }, to: { node: s.page, port: 'pages2' } }] };
    const f = fakeWithSound(s.noise);
    const { files } = await bakeSite(f.deps, looped, s.page, { item: 0 });
    expect(Object.keys(files).filter((n) => n.endsWith('.html')).sort()).toEqual(['about.html', 'index.html']);
    // Page nodes render nothing, so they (and their loop) stay out of the temporary graphs
    for (const r of f.requests) expect(r.graph.nodes.some((n) => n.type === 'page')).toBe(false);
  });
});

describe('Add a destination > Web page', () => {
  it('adds a Page wired from what the Output shows, in one undo step', async () => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
    const { Editor } = await import('../../ui/store/editor');
    const ed = new Editor({ registry, library: { list: () => [] }, player: { getState: () => ({ seconds: 0 }) } } as never);
    const s = site();
    ed.loadGraph(s.g);
    const before = ed.state.graph;
    const id = ed.addWebPageFrom(s.out)!;
    const g = ed.state.graph;
    expect(g.nodes.find((n) => n.id === id)!.type).toBe('page');
    expect(g.edges.filter((e) => e.to.node === id).map((e) => [e.from.node, e.to.port])).toEqual([[s.noise, 'media1']]);
    ed.undo();
    expect(ed.state.graph.nodes.length).toBe(before.nodes.length);
    expect(ed.state.graph.edges.length).toBe(before.edges.length);
    expect(ed.addWebPageFrom(s.sound)).toBeNull();
    vi.unstubAllGlobals();
  });
});
