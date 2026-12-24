/**
 * Start of an exported live page. The export writes a small entry that imports only the node files the graph uses and calls
 * `boot` with them; the graph and the media list sit in the page, the shaders in shaders.json. Anything that goes wrong
 * leaves the still picture that is already on the page.
 */
import './gpu-constants';
import { Registry } from '../engine/define';
import { unpackMedia } from './media';
import { startLive, type LiveData } from './runtime';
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
    const response = await fetch(data.shaders);
    if (!response.ok) throw new Error(`shaders: ${response.status}`);
    const book = unpackBook((await response.json()) as PackedBook);
    const run = await startLive(
      canvas,
      data,
      book,
      registry,
      () => document.documentElement.classList.add('live-on'),
      () => document.documentElement.classList.remove('live-on'),
    );
    if (run) (window as unknown as { rsmpsLive: unknown }).rsmpsLive = run;
  } catch (e) {
    console.warn('The live picture could not start; the still stays.', e);
  }
}
