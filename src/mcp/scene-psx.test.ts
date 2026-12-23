import { describe, expect, it } from 'vitest';
import { createRegistry } from '../cli/nodes';
import { psxSetup } from '../engine/lib/psx-setup';
import { makeScene } from './scene-tool';
import type { SceneInput } from './scene-request';
import type { ToolCtx } from './tools';

const ctx: ToolCtx = { registry: createRegistry(), appUrl: 'https://example.test/app/' };

const YARD: SceneInput = {
  name: 'Yard',
  unit: 'm',
  size: '960x720',
  parts: {
    ground: { recipe: 'box 20 0.2 20 | at 0 -0.1 0', look: 'matte white' },
    post: { recipe: 'box 0.3 2 0.3 | at 0 1 0', look: { base: 'matte', color: '#8a4b38', grain: 0 } },
    crate: { recipe: 'box 1 1 1 | at 2 0.5 0', look: 'matte white' },
  },
  backdrop: ['#131c3c', '#a0596a'],
  haze: 0.2,
  style: { look: 'psx', bits: 4 },
};

describe('make_scene style psx', () => {
  it('switches Retro 3D on, gives looks a grain picture, and ends the chain with Dither and a Sharp Resize', async () => {
    const r = await makeScene(ctx, YARD);
    if (!r.ok) throw new Error(r.errors.join('\n'));
    const { nodes, edges } = r.build.graph;
    const scene = nodes.find((n) => n.type === 'scene-3d')!;
    expect(scene.params).toMatchObject({ pictureLines: 240, vertexSnap: 240, textureWarp: 0.4, vertexLight: true, hardPixels: true });
    const feeds = (id: string) => edges.filter((e) => e.to.node === id).map((e) => `${nodes.find((n) => n.id === e.from.node)!.type}>${e.to.port}`);
    const up = nodes.find((n) => n.id === 'upscale')!;
    expect(up.params).toMatchObject({ mode: 'exact', width: 960, height: 720, filter: 'nearest' });
    expect(feeds('out')).toEqual(['resize>image']);
    expect(feeds(up.id)).toEqual(['dither>image']);
    expect(nodes.find((n) => n.type === 'dither')!.params).toMatchObject({ mode: 'bits', bits: 4 });
    // the big ground wears its grain as a group's Speckle; the small box has a speckle picture; the look with grain 0 has neither
    expect(nodes.find((n) => n.id === 'ground_grain')!.params.speckle).toBeGreaterThan(0);
    expect(edges.filter((e) => e.to.port === 'colorMap')).toHaveLength(1);
    // the backdrop is as small as the scene's picture
    expect(feeds(nodes.find((n) => n.type === 'gradient')!.id)).toEqual(['scene-3d>size']);
  });

  it('weather "snow" puts a Snowfall before the colors, with the camera and the depth wired in', async () => {
    const r = await makeScene(ctx, { ...YARD, weather: 'snow' });
    if (!r.ok) throw new Error(r.errors.join('\n'));
    const { nodes, edges } = r.build.graph;
    const snow = nodes.find((n) => n.type === 'snow-3d')!;
    expect(snow.params).toMatchObject({ shape: 'square' });
    expect(edges.filter((e) => e.to.node === snow.id).map((e) => e.to.port).sort()).toEqual(['camera', 'depth', 'picture']);
    expect(edges.some((e) => e.from.node === snow.id && nodes.find((n) => n.id === e.to.node)!.type === 'dither')).toBe(true);
    const bad = await makeScene(ctx, { ...YARD, weather: 'hail' as never });
    expect((bad as { errors: string[] }).errors.join()).toContain('weather');
  });

  it('grain on land is the group\'s Speckle, square on the slopes, and the land keeps its colors', async () => {
    const r = await makeScene(ctx, { ...YARD, parts: { land: { terrain: { start: 'hills' }, width: 60, height: 9, colors: 'snowy' } } });
    if (!r.ok) throw new Error(r.errors.join('\n'));
    const { nodes, edges } = r.build.graph;
    const group = nodes.find((n) => n.id === 'land')!;
    expect(group.params.speckle).toBeGreaterThan(0);
    expect(group.params.speckleSize).toBeGreaterThan(0);
    // no speckle picture over the land's own colors
    expect(edges.filter((e) => e.to.port === 'colorMap')).toHaveLength(0);
  });

  it('says what is wrong in a style', async () => {
    const bad = await makeScene(ctx, { ...YARD, style: { look: 'psx', bits: 20, wobble: 3, woble: 1 } as never });
    const said = (bad as { errors: string[] }).errors.join('\n');
    expect(said).toContain('style.bits');
    expect(said).toContain('style.wobble');
    expect(said).toContain('wobble');
  });

  it('Retro 3D look sets the scene and adds the two nodes in front of the Output once', async () => {
    const r = await makeScene(ctx, { ...YARD, style: undefined, haze: undefined, backdrop: undefined });
    if (!r.ok) throw new Error(r.errors.join('\n'));
    const scene = r.build.graph.nodes.find((n) => n.type === 'scene-3d')!.id;
    const once = psxSetup(r.build.graph, ctx.registry, scene);
    expect(once.added).toBe(true);
    const last = once.graph.edges.find((e) => once.graph.nodes.find((n) => n.id === e.to.node)!.type === 'image-out')!;
    expect(once.graph.nodes.find((n) => n.id === last.from.node)!.type).toBe('resize');
    const again = psxSetup(once.graph, ctx.registry, scene);
    expect(again.added).toBe(false);
    expect(again.graph.nodes).toHaveLength(once.graph.nodes.length);
  });
});
