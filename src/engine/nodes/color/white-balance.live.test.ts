import { expect, it, vi } from 'vitest';
import { scrollingTextureSource } from '../../lib/video-art-testutil';
import { sourceChain } from '../../lib/util-testsource';
import { harness } from '../../testing';

it('automatic mode on a moving picture measures once for the clip, not once per frame', async () => {
  const t = await harness([scrollingTextureSource('wb-scroll', [6, 0])]);
  const { graph, node } = sourceChain(t, 'wb-scroll', 'white-balance', { mode: 'auto' }, { loop: false, duration: 10, width: 64, height: 64 });
  const read = vi.spyOn(t.gpu, 'read');
  for (const s of [0, 0.1, 0.2, 0.3, 0.4, 0.5]) await t.evalGraph(graph, node, { seconds: s, quality: 'preview' });
  expect(read).toHaveBeenCalledTimes(1); // the cast is measured at "Estimate at" and kept
});
