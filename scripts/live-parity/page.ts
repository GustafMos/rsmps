/** Browser side of the parity run: the real engine and nodes on the WebGL2 live device. */
import { nodeModules } from '../../src/cli/generated-nodes';
import { Engine } from '../../src/engine/engine';
import { Registry } from '../../src/engine/define';
import { Gpu } from '../../src/engine/gpu/gpu';
import type { GraphDoc, ImageValue } from '../../src/engine/types';
import { createLiveDevice } from '../../src/live/webgl-device';
import { LiveHost } from '../../src/live/host';
import type { MediaEntry } from '../../src/live/media';
import type { ShaderBook } from '../../src/live/shader-book';
import { blockText } from './cases';

const registry = new Registry();
for (const m of nodeModules) registry.registerModule(m);

interface Run {
  graph: GraphDoc;
  output: string;
  seconds: number;
  book: ShaderBook;
}

const to8 = (half: Uint16Array): Uint8ClampedArray =>
  new Uint8ClampedArray(
    Array.from(half, (h) => {
      const e = (h >> 10) & 31;
      const v = e === 0 ? (h & 1023) * 2 ** -24 : (1 + (h & 1023) / 1024) * 2 ** (e - 15);
      return h & 0x8000 ? 0 : v * 255;
    }),
  );

(window as unknown as Record<string, unknown>).runCase = async (run: Run, media: MediaEntry[]) => {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { antialias: false })!;
  const device = createLiveDevice(gl, { program: (key) => run.book[key], strict: true });
  const gpu = new Gpu(device);
  const host = new LiveHost(gpu, media);
  host.rasterizeText = blockText;
  host.input.aspect = run.graph.project.width / run.graph.project.height;
  const engine = new Engine(gpu, registry, host);
  try {
    const res = await engine.evaluate({ graph: run.graph, node: run.output, seconds: run.seconds });
    await gpu.checkErrors();
    if (res.errors.size) return { error: [...res.errors.values()].join('; ') };
    const v = res.value as ImageValue;
    // a float picture is read as it is (the conversion shader of `gpu.read` is not part of an exported page)
    const raw = v.texture.format === 'rgba16float' ? to8(await gpu.readFloat(v)) : await gpu.read(v, false);
    let text = '';
    for (let i = 0; i < raw.length; i += 32768) text += String.fromCharCode(...raw.subarray(i, i + 32768));
    return { width: v.width, height: v.height, draws: device.draws, data: btoa(text) };
  } catch (e) {
    return { error: (e as Error).message };
  } finally {
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
};
