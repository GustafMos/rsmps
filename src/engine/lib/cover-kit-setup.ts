/**
 * "Make a cover kit": one picture becomes the three things a release needs, each an ordinary visible wire from that picture:
 *
 *   picture ─┬─► Output (still cover, 3000 x 3000 PNG)
 *            ├─► Output (looping video cover, 1080 x 1080 MP4)
 *            └─► Page (the web page, saved with Export website)
 *
 * The Outputs carry their own square frame, so the project canvas is left alone. Pure function on one graph level (the editor runs it as
 * ONE undo step). The "Album cover kit" template uses the same settings, so the two cannot drift. A picture that already feeds a cover
 * Output gets nothing twice.
 */
import type { Registry } from '../define';
import { defOf } from '../group';
import { addNode, connect } from '../graph';
import type { GraphDoc, NodeInstance } from '../types';

/** The square size stores ask for on a still cover. */
export const COVER_STILL_SIZE = 3000;
/** The size of the looping video cover. */
export const COVER_LOOP_SIZE = 1080;

export const COVER_STILL = { kind: 'image', imageFormat: 'png', frame: 'custom', frameWidth: COVER_STILL_SIZE, frameHeight: COVER_STILL_SIZE, name: '{name} cover' } as const;
export const COVER_LOOP = { kind: 'video', codec: 'avc', frame: 'custom', frameWidth: COVER_LOOP_SIZE, frameHeight: COVER_LOOP_SIZE, name: '{name} loop' } as const;
export const COVER_LABELS = { still: 'Cover picture 3000', loop: 'Cover loop video', page: 'Web page' } as const;

export const canMakeCoverKit = (node: NodeInstance | undefined, registry: Registry): boolean =>
  !!node && !!defOf(registry, node)?.outputs.image && !!registry.get('image-out') && !!registry.get('page');

/** The still cover Output this picture already feeds, if there is one. */
export function coverKitOf(g: GraphDoc, picId: string): NodeInstance | null {
  return (
    g.nodes.find(
      (n) => n.type === 'image-out' && n.params.frameWidth === COVER_STILL_SIZE && n.params.frameHeight === COVER_STILL_SIZE && g.edges.some((e) => e.from.node === picId && e.to.node === n.id),
    ) ?? null
  );
}

export function makeCoverKit(g: GraphDoc, registry: Registry, picId: string): { graph: GraphDoc; stillId: string; created: boolean } {
  const pic = g.nodes.find((n) => n.id === picId);
  if (!pic || !canMakeCoverKit(pic, registry)) throw new Error('Select a picture to make a cover kit from.');
  const have = coverKitOf(g, picId);
  if (have) return { graph: g, stillId: have.id, created: false };
  const x = pic.x + 340;
  const still = addNode(g, registry, 'image-out', { x, y: pic.y }, { ...COVER_STILL });
  const loop = addNode(still.graph, registry, 'image-out', { x, y: pic.y + 260 }, { ...COVER_LOOP });
  const page = addNode(loop.graph, registry, 'page', { x, y: pic.y + 520 }, {
    blocks: [
      { id: 'b1', type: 'media', slot: 1 },
      { id: 'b2', type: 'heading', text: '' },
      { id: 'b3', type: 'text', text: 'Say something about the record.' },
      { id: 'b4', type: 'button', label: 'Listen', link: 'https://example.com/listen' },
    ],
  });
  let next = page.graph;
  const port = Object.keys(defOf(registry, pic)!.outputs).includes('image') ? 'image' : Object.keys(defOf(registry, pic)!.outputs)[0];
  for (const [to, toPort] of [[still.node.id, 'image'], [loop.node.id, 'image'], [page.node.id, 'media1']]) next = connect(next, registry, { node: picId, port }, { node: to, port: toPort });
  const frame = `cover-kit-${still.node.id}`;
  const labels: Record<string, string> = { [still.node.id]: COVER_LABELS.still, [loop.node.id]: COVER_LABELS.loop, [page.node.id]: COVER_LABELS.page };
  return {
    graph: {
      ...next,
      nodes: next.nodes.map((n) => (labels[n.id] ? { ...n, label: labels[n.id], frame } : n)),
      frames: [...(next.frames ?? []), { id: frame, label: 'Cover kit: press Export for the cover and loop, then Export website on Web page.', color: '#7aa2ff' }],
    },
    stillId: still.node.id,
    created: true,
  };
}
