import { wrapIndex } from '../../lib/wrap-index';
import { carryStill } from '../../lib/still-picture';
import { defineNode } from '../../define';
import { DEMO_PICTURES, demoPicture } from '../../lib/fall/demo';
import { mediaMaxSide } from '../../lib/media-time';
import type { AssetInfo, CanvasInfo, Host, ImageValue } from '../../types';
import { pickProjects } from '../../lib/project-list';
import { listInput } from '../../lib/project-list-port';

export { wrapIndex };

interface PickContext {
  host: Host;
  time: { readonly seconds: number };
  params: { fullRes: boolean };
  proxy: number;
  canvas: CanvasInfo;
  unitFor(width: number, height: number): number;
}

async function pick(ctx: PickContext, assetId: string): Promise<ImageValue> {
  const info: AssetInfo | null = ctx.host.assetInfo(assetId);
  if (!info) throw new Error('Media file is missing. Re-add it to this node.');
  // only a video reads the clock, so stills stay cached
  const seconds = info.kind === 'video' && info.duration > 0 ? ctx.time.seconds % info.duration : 0;
  const frame = await ctx.host.assetFrame(assetId, seconds, mediaMaxSide(info, ctx.params.fullRes, ctx.proxy, ctx.canvas));
  if (!frame) throw new Error(`Could not decode "${info.name}".`);
  // (a still of a live page keeps its name, so work done on it is done once)
  return carryStill(frame, { kind: 'image', texture: frame.texture, width: frame.width, height: frame.height, unit: ctx.unitFor(frame.width, frame.height) });
}

export default defineNode({
  id: 'media-pick',
  title: 'Media Switcher',
  category: 'input',
  description:
    'Holds a list of pictures or videos and shows the one a number asks for. Next is the one after it, so a passage can prepare what comes. With no files it shows made-up pictures. Make depth maps makes a depth map for each picture (a video: of its first frame).',
  keywords: ['list', 'gallery', 'pick', 'index', 'slideshow', 'playlist', 'switch', 'choose', 'media', 'projects', 'web'],
  guide: {
    does: 'Shows one picture out of many, chosen by a number.',
    steps: [
      'Add it. Without files it shows made-up pictures.',
      'Add your pictures to Media, then drag Index to step through them.',
      'Press Make depth maps in the Inspector for a depth map of every picture, wired in where one is used.',
      'Wire Page Input Section into Index, so every section of a page shows the next one.',
    ],
    seeAlso: ['page-input', 'depth-flight', 'media-in', 'subject-point'],
  },
  projects: pickProjects,
  inputs: { list: listInput() },
  outputs: {
    image: { type: 'image', label: 'Picture' },
    next: { type: 'image', label: 'Next' },
  },
  optionalOutputs: ['next'],
  defaultPins: ['index'],
  params: {
    // a list to choose from, not a batch: exporting does not run the graph once per file
    assets: { type: 'assets', hideWhenWired: 'list', default: [], accept: 'image-video', label: 'Media', batch: false },
    index: { type: 'number', default: 0, min: -100000, max: 100000, softMin: 0, softMax: 12, step: 1, label: 'Index', hint: 'Which one: 0 is the first. It wraps around, and parts of a number are dropped.' },
    blank: {
      type: 'enum',
      default: 'pictures',
      label: 'Without files',
      hint: 'What shows while no files are added. Depth maps match the made-up pictures, for a second switcher that feeds a Depth map input.',
      visibleIf: (p) => !(p.assets as string[] | undefined)?.length,
      options: [{ value: 'pictures', label: 'Made-up pictures' }, { value: 'depth', label: 'Made-up depth maps' }],
    },
    // written by "Make depth maps": which picture each file of a depth switcher is the map of, in the same order. Never shown.
    mapsOf: { type: 'json', default: [] as unknown, label: 'Maps of', internal: true, visibleIf: () => false },
    fullRes: { type: 'bool', default: false, label: 'Full resolution', group: 'Advanced', hint: 'Off: files larger than the project frame are read at project size.' },
  },
  shownAssets: (p, wants) => {
    const assets = (p.assets as string[] | undefined) ?? [];
    if (!assets.length) return [];
    const i = wrapIndex(Number(p.index), assets.length);
    return wants('next') ? [assets[i], assets[wrapIndex(i + 1, assets.length)]] : [assets[i]];
  },
  summary: (p, wired) => (wired?.has('list') ? 'from the project list' : p.assets.length === 0 ? (p.blank === 'depth' ? 'made-up depth maps' : 'made-up pictures') : `${p.assets.length} files`),
  async render(ctx) {
    const { assets, index } = ctx.params;
    const want = ctx.wants('next');
    if (assets.length === 0) {
      const i = wrapIndex(index, DEMO_PICTURES);
      const depth = ctx.params.blank === 'depth';
      return { image: demoPicture(ctx.gpu, ctx.canvas, i, depth), next: want ? demoPicture(ctx.gpu, ctx.canvas, i + 1, depth) : null };
    }
    const i = wrapIndex(index, assets.length);
    const image = await pick(ctx, assets[i]);
    return { image, next: want ? await pick(ctx, assets[wrapIndex(i + 1, assets.length)]) : null };
  },
});
