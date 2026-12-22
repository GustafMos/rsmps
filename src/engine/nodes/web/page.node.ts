import { defineNode } from '../../define';
import { DEFAULT_ACCENT, DEFAULT_BLOCKS, MEDIA_SLOTS, MUSIC_PORT, SUBPAGE_SLOTS, mediaPort, parseBlocks, subPagePort } from '../../lib/page-blocks';
import type { InputDef, SocketType } from '../../types';

const wiredOf = (p: Record<string, unknown>): string[] => (Array.isArray(p.__wired) ? (p.__wired as string[]) : []);

/** Media sockets: the first, the wired ones, the next empty one after a wired one, and any a block asks for. */
const media = (n: number): InputDef => ({
  type: 'image',
  label: `Media ${n}`,
  // the page node never reads pictures itself (the preview and the export ask for each source), so nothing renders for it
  lazy: true,
  ...(n === 1 ? {} : { visibleIf: (p: Record<string, unknown>) => wiredOf(p).includes(`in:${mediaPort(n - 1)}`) || parseBlocks(p.blocks).some((b) => b.type === 'media' && b.slot === n) }),
});

/** Sub page sockets stay hidden until wired, dragged near or "Advanced settings" is ticked; then one empty one follows the last. */
const sub = (n: number): InputDef => ({
  type: 'page' as SocketType,
  label: `Sub page ${n}`,
  lazy: true,
  visibleIf: (p: Record<string, unknown>) => (n === 1 ? !!p.__advanced : wiredOf(p).includes(`in:${subPagePort(n - 1)}`)),
});

/** Hidden until a sound is wired, a Music block asks for it or "Advanced settings" is ticked. */
const music: InputDef = {
  type: 'audio',
  label: 'Music',
  lazy: true,
  visibleIf: (p) => !!p.__advanced || wiredOf(p).includes(`in:${MUSIC_PORT}`) || parseBlocks(p.blocks).some((b) => b.type === 'music'),
};

export default defineNode({
  id: 'page',
  title: 'Page',
  category: 'web',
  description: 'A web page made from your project: a heading, text, your moving pictures and buttons, stacked from top to bottom. The viewer shows the page as it will look.',
  keywords: ['website', 'web page', 'webpage', 'html', 'site', 'landing page', 'portfolio', 'album page', 'music player'],
  guide: {
    does: 'Builds a web page out of your pictures and words. The viewer shows it as you edit.',
    steps: [
      'Wire a picture or video into Media 1.',
      'Change the heading and text in the Page panel. On a phone, tap Edit page.',
      'Add more blocks there: text, a picture, a button with a link, or Music and wire a sound into it.',
      'Press Export website to get a .zip you can unzip and put online.',
    ],
  },
  inputs: {
    ...(Object.fromEntries(Array.from({ length: MEDIA_SLOTS }, (_, i) => [mediaPort(i + 1), media(i + 1)])) as Record<string, InputDef>),
    [MUSIC_PORT]: music,
    ...(Object.fromEntries(Array.from({ length: SUBPAGE_SLOTS }, (_, i) => [subPagePort(i + 1), sub(i + 1)])) as Record<string, InputDef>),
  },
  outputs: { page: { type: 'page', label: 'Page' } },
  params: {
    title: { type: 'string', default: '', label: 'Title', hint: 'Shown in the browser tab, and as the heading when a heading block is empty. Empty uses the project name.' },
    blocks: { type: 'json', default: DEFAULT_BLOCKS as unknown, label: 'Blocks' },
    look: { type: 'enum', default: 'dark', label: 'Look', options: [{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }] },
    layout: {
      type: 'enum',
      default: 'column',
      label: 'Layout',
      hint: 'Column keeps everything in a narrow middle column. Cover shows the first picture edge to edge at the top.',
      options: [{ value: 'column', label: 'Column' }, { value: 'cover', label: 'Cover' }],
    },
    accent: { type: 'json', default: DEFAULT_ACCENT as unknown, label: 'Accent color' },
    mediaSize: {
      advanced: true,
      type: 'enum',
      default: '1280',
      label: 'Media size',
      hint: 'The longest side of the pictures and videos in the exported website.',
      options: [{ value: '720', label: '720' }, { value: '1280', label: '1280' }, { value: '1920', label: '1920' }],
    },
  },
  summary: (p, wired) => {
    const blocks = parseBlocks(p.blocks);
    const slots = blocks.flatMap((b) => (b.type === 'media' ? [b.slot] : []));
    const count = `${blocks.length} ${blocks.length === 1 ? 'block' : 'blocks'}`;
    if (!wired) return count;
    const missing = slots.find((s) => !wired.has(mediaPort(s)));
    if (missing) return `Wire a picture into Media ${missing}`;
    const sound = blocks.some((b) => b.type === 'music');
    if (sound && !wired.has(MUSIC_PORT)) return 'Wire a sound into Music';
    return `${count}, ${slots.length} ${slots.length === 1 ? 'picture' : 'pictures'}${sound ? ', music' : ''}`;
  },
  render: () => ({ page: { kind: 'page' as const } }),
});
