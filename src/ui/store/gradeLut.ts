/** "Export LUT": save the grade of a frame or selection as one .cube file, and add it to the media so a LUT node can pick it. */
import { inGradeFrame } from '../../engine/lib/grade-setup';
import { gradeLutText, lutChain, type LutChain } from '../../engine/lib/grade-lut';
import { sanitizeFileName } from '../../io/naming';
import type { AppCtx } from './context';

export const EXPORT_LUT_LABEL = 'Export LUT';

/** The line of nodes "Export LUT" would save for a node of a Grade frame (the whole frame), or for a selection of several nodes. */
export function lutChainFor(app: AppCtx, nodeId: string, selection: readonly string[] = []): LutChain | null {
  const g = app.ed.level;
  if (selection.length > 1) return lutChain(g, app.ed.registry, selection);
  const node = g.nodes.find((n) => n.id === nodeId);
  if (!node || !inGradeFrame(g, node)) return null;
  return lutChain(g, app.ed.registry, g.nodes.filter((n) => n.frame === node.frame).map((n) => n.id));
}

export async function exportLut(app: AppCtx, found: LutChain | null): Promise<void> {
  const { ed, io } = app;
  if (!found) return;
  if (!found.ok) return void ed.toast(found.reason, 'error');
  try {
    const title = `${ed.state.graph.name.trim() || 'Untitled'} grade`;
    const { text, highPrecision } = await gradeLutText(
      { evaluate: (graph, node, opts) => io.evaluate(graph, node, { ...opts, quality: 'final', proxy: 1 }), gpu: io.engine.gpu },
      { graph: ed.state.graph, path: ed.state.path, chain: found.chain, registry: ed.registry, seconds: io.player.getState().seconds, item: ed.state.item, title },
    );
    const file = new File([text], `${sanitizeFileName(title)}.cube`, { type: 'text/plain' });
    io.exporter.download([{ name: file.name, blob: file }]);
    await io.library.add([file]);
    ed.toast(`Saved ${file.name} and added it to the media.${highPrecision ? '' : ' This device could only use 8 bits, so smooth gradients may band slightly.'}`, 'ok');
  } catch (err) {
    ed.toast(`Could not export the LUT: ${err instanceof Error ? err.message : String(err)}`, 'error');
  }
}
