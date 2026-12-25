/**
 * Start of an exported live page. The export writes a small entry that imports only the node files the graph uses and calls
 * `boot` with them; the graph and the media list sit in the page, the shaders in shaders.json. A page with stills answers
 * the visitor at once; anything that goes wrong leaves the still pictures.
 */
import './gpu-constants';
import { Registry } from '../engine/define';
import { unpackMedia } from './media';
import { startPage, type LiveData } from './runtime';
import { unpackBook, type PackedBook } from './shader-book';

export async function boot(modules: Record<string, unknown>[]): Promise<void> {
  const root = document.getElementById('live');
  const canvas = root?.querySelector('canvas');
  const source = document.getElementById('live-data');
  if (!root || !canvas || !source) return;
  try {
    const data = JSON.parse(source.textContent!) as LiveData & { shaders: string };
    data.media = data.media.map(unpackMedia);
    const registry = new Registry();
    for (const m of modules) registry.registerModule(m);
    // without stills there is nothing to show before the picture, and no page without WebGL2
    if (!data.stills && !document.createElement('canvas').getContext('webgl2')) return;
    const page = startPage(
      canvas,
      data,
      registry,
      () => document.documentElement.classList.add('live-on'),
      () => document.documentElement.classList.remove('live-on'),
    );
    const publish = () => ((window as unknown as { rsmpsLive: unknown }).rsmpsLive = page.run);
    // (before the first wait: the words find it as they start)
    if (data.stills) publish();
    const drawing = await page.picture(async () => {
      const response = await fetch(data.shaders);
      if (!response.ok) throw new Error(`shaders: ${response.status}`);
      return unpackBook((await response.json()) as PackedBook);
    });
    if (!data.stills) {
      if (drawing) publish();
      else page.run.stop();
    }
  } catch (e) {
    console.warn('The live picture could not start; the still stays.', e);
  }
}
