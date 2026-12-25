/**
 * The work behind scripts/pack-project.mjs: a project whose asset ids are file paths (as `rsmps render` and the live export use them)
 * as one "Save with media" file. The packing itself is src/cli/project-files.ts.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { Registry } from '../../src/engine/define';
import { nodeModules } from '../../src/cli/generated-nodes';
import { packFiles } from '../../src/cli/project-files';
import { parseProjectText } from '../../src/io/projects';
import { unpackProject } from '../../src/io/project-package';

const [input, out] = process.argv.slice(2);
const registry = new Registry();
for (const m of nodeModules) registry.registerModule(m);
const graph = parseProjectText(readFileSync(input, 'utf8'), basename(input), { registry });
const { bytes, files, lost } = await packFiles(graph, registry, dirname(resolve(input)));
writeFileSync(out, bytes);
const check = unpackProject(bytes, basename(out), { registry });
console.log(`${out}: ${files} files, ${(bytes.length / 1048576).toFixed(1)} MB; reads back with ${check.media.length} files, ${check.missing} missing`);
for (const p of lost) console.log(`Not packed: ${p}`);
