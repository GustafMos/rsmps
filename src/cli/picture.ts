/**
 * Headless pictures on the command line, for the MCP server's `make_scene` / `render_picture` and `rsmps model scene --picture`:
 * the renderer of src/io/picture-core.ts with sharp for PNG and the command line's host for media.
 */
import sharp from 'sharp';
import type { Registry } from '../engine/define';
import { Gpu, createHeadlessDevice } from '../engine/gpu/gpu';
import { createPictureRendererWith, type PictureRenderer, type PictureTools } from '../io/picture-core';
import { NodeHost } from './host';
import { nodeFiles } from './prepare';

export * from '../io/picture-core';

function nodeTools(registry: Registry, device: () => Promise<GPUDevice>): PictureTools {
  return {
    gpu: async () => new Gpu(await device()),
    async host(gpu, graph) {
      const host = new NodeHost(gpu, { sequenceFps: graph.project.fps });
      try {
        for (const n of graph.nodes) {
          const assets = n.params.assets;
          if (!n.bypass && Array.isArray(assets)) for (const id of assets) if (typeof id === 'string') await host.register(id);
        }
        // a character, LUT or splat file: without it the node says itself what is missing
        for (const file of nodeFiles(graph.nodes, registry)) await host.register(file).catch(() => null);
      } catch (err) {
        host.close();
        throw err;
      }
      return host;
    },
    png: (rgba, width, height, toWidth, toHeight) =>
      // over black: a see-through background would look different in every viewer
      sharp(Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength), { raw: { width, height, channels: 4 } })
        .flatten({ background: '#000000' })
        .resize(toWidth, toHeight, { fit: 'fill' })
        .png()
        .toBuffer(),
    join: (pngs, width, height) =>
      sharp({ create: { width: width * pngs.length + 4 * (pngs.length - 1), height, channels: 3, background: '#808080' } })
        .composite(pngs.map((p, i) => ({ input: Buffer.from(p), left: i * (width + 4), top: 0 })))
        .png()
        .toBuffer(),
    rgb: (png) => sharp(png).removeAlpha().raw().toBuffer(),
    shrink: (png, maxSide) => sharp(png).resize(maxSide, maxSide, { fit: 'inside' }).png().toBuffer(),
  };
}

export function createPictureRenderer(registry: Registry, o: { device?: () => Promise<GPUDevice>; limitMs?: number } = {}): PictureRenderer {
  return createPictureRendererWith(registry, nodeTools(registry, o.device ?? createHeadlessDevice), { limitMs: o.limitMs });
}
