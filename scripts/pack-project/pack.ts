/**
 * The work behind scripts/pack-project.mjs: a project whose asset ids are file paths (as `rsmps render` and the live export use them)
 * as one "Save with media" file. Ids are renamed first, so the folders of this computer are not in the result.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, resolve } from 'node:path';
import { Registry } from '../../src/engine/define';
import { nodeModules } from '../../src/cli/generated-nodes';
import { parseProjectText } from '../../src/io/projects';
import { packProject, remapAssets, mapAssetRefs, unpackProject } from '../../src/io/project-package';
import type { AssetInfo } from '../../src/engine/types';

// only media files are ever read: a project from somebody else cannot name a private file and have it packed
const KINDS: Record<string, AssetInfo['kind']> = {
  png: 'image', jpg: 'image', jpeg: 'image', webp: 'image', gif: 'image', avif: 'image', bmp: 'image', svg: 'image',
  mp4: 'video', webm: 'video', mov: 'video', mkv: 'video', wav: 'audio', mp3: 'audio', m4a: 'audio', ogg: 'audio', flac: 'audio',
  mid: 'midi', midi: 'midi', glb: 'model', gltf: 'model', vrm: 'model', obj: 'model', cube: 'lut', ply: 'splat', splat: 'splat',
  srt: 'subtitles', vtt: 'subtitles', woff2: 'font', woff: 'font', ttf: 'font', otf: 'font',
};

const [input, out] = process.argv.slice(2);
const registry = new Registry();
for (const m of nodeModules) registry.registerModule(m);
const graph = parseProjectText(readFileSync(input, 'utf8'), basename(input), { registry });
const paths = new Map<string, string>();
const short = new Map<string, string>();
mapAssetRefs(graph, registry, (id) => {
  if (!short.has(id)) {
    short.set(id, `a_${short.size + 1}`);
    paths.set(short.get(id)!, id);
  }
  return id;
});
const lost: string[] = [];
const res = await packProject(remapAssets(graph, registry, short), registry, async (id) => {
  const path = paths.get(id) ?? id;
  const kind = KINDS[extname(path).slice(1).toLowerCase()];
  try {
    if (!kind) throw new Error('not a media file');
    return { name: basename(path), kind, blob: new Blob([readFileSync(resolve(dirname(resolve(input)), path))]) };
  } catch {
    lost.push(path);
    return null;
  }
});
const bytes = new Uint8Array(await res.blob.arrayBuffer());
writeFileSync(out, bytes);
const check = unpackProject(bytes, basename(out), { registry });
console.log(`${out}: ${res.files} files, ${(bytes.length / 1048576).toFixed(1)} MB; reads back with ${check.media.length} files, ${check.missing} missing`);
for (const p of lost) console.log(`Not packed: ${p}`);
