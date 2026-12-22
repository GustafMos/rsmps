/**
 * The `handbook` tool: a node's or wire type's page from the node handbook (src/help/handbook.ts), as text. Same pages as the Help panel
 * and docs/handbook. Pure, like the other tools.
 */
import { buildHandbook, pageToText, searchHandbook, type Handbook } from '../help/handbook';
import { TEMPLATES } from '../io/templates';
import { recipeReference } from '../engine/lib/recipe';
import type { ToolCtx } from './tools';
import { sceneReference } from './scene-page';

let cache: { registry: unknown; hb: Handbook } | null = null;
const handbookFor = (ctx: ToolCtx): Handbook => {
  if (cache?.registry !== ctx.registry) cache = { registry: ctx.registry, hb: buildHandbook(ctx.registry, TEMPLATES) };
  return cache.hb;
};

/** A part that looks bought: a coarse cage subdivided, a thick rounded rim, a foot ring, a flowing handle softly joined, coffee inside. */
const MUG = [
  'Example, a mug that looks bought (two parts, look: glazed ceramic "plastic" with roughness 0.12; coffee the same with roughness 0.05):',
  'mug:    wall = poly 0,3 29,3 31,0 37,0 40,4 42,50 41,91 42,95 39,97.5 36.5,95 36,60 34,12 0,9',
  '        lathe wall 16 | subd 3 | join (pipe 5.5 (path 39,76,0 54,78,0 65,69,0 68,54,0 64,39,0 54,30,0 39,26,0) sides=24 smooth=1 bends=10) soft=4',
  'coffee: cyl 36.3 3 | at 0 84 0',
  'Make the cage coarse (12-16 sides) and subdivide each solid before joining it; soft= then fills the joint like a ball rolled along it.',
].join('\n');

export function handbookTool(ctx: ToolCtx, args: { page?: string; query?: string }): { text: string } | { error: string } {
  const hb = handbookFor(ctx);
  const page = args.page?.trim();
  if (page?.toLowerCase() === 'recipe') return { text: `${recipeReference()}\n\n${MUG}\n\nMaterials: a recipe is shape only. To get parts with looks (glass, metal, plastic...), water and a picture in one call, use make_scene.` };
  if (page?.toLowerCase() === 'scene') return { text: sceneReference() };
  if (!page && !args.query?.trim()) return { text: pageToText(hb, hb.get('index')!) };
  if (page) {
    const key = page.toLowerCase();
    const p =
      hb.get(page) ??
      hb.get(`node/${page}`) ??
      hb.get(`node/${key}`) ??
      hb.get(`wire/${key}`) ??
      [...hb.pages.values()].find((x) => x.kind !== 'index' && x.title.toLowerCase() === key);
    if (p) return { text: pageToText(hb, p) };
  }
  const hits = searchHandbook(hb, args.query ?? page ?? '', 10);
  if (!hits.length) return { error: `No handbook page for "${args.query ?? page}". Call handbook with no arguments for the index, or use find_nodes.` };
  const list = hits.map((h) => `- ${h.id}: ${h.title}. ${h.summary.slice(0, 100)}`).join('\n');
  return page && !args.query ? { error: `There is no page "${page}". Closest pages:\n${list}` } : { text: `Pages that match "${args.query}" (ask for one with the page argument):\n${list}` };
}
