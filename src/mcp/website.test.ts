import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createRegistry } from '../cli/nodes';
import { createWebsiteMaker } from '../cli/website';
import { anyFiles } from './files';
import { createMcpServer, type ServerOptions } from './server';
import { buildGraph, describeNode, getLook } from './tools';

const registry = createRegistry();
const ctx = { registry, appUrl: 'https://example.test/' };

async function client(opts: Partial<ServerOptions>) {
  const [a, b] = InMemoryTransport.createLinkedPair();
  await createMcpServer(registry, { appUrl: ctx.appUrl, ...opts }).connect(a);
  const c = new Client({ name: 'test', version: '1' });
  await c.connect(b);
  return c;
}

describe('websites over MCP', () => {
  const maker = () => {
    const made: string[] = [];
    return {
      made,
      website: {
        folderHint: 'a folder',
        async export(_site: unknown, folder: string) {
          made.push(folder);
          return { folder, log: 'ok' };
        },
        shoot: async () => ({ pngs: [new Uint8Array([1])], log: 'position 0.47' }),
      },
    };
  };

  it('offers the website tools only to a local server with files', async () => {
    const names = async (o: Partial<ServerOptions>) => (await (await client(o)).listTools()).tools.map((t) => t.name);
    const { website } = maker();
    expect(await names({ local: true, files: anyFiles(), website })).toEqual(expect.arrayContaining(['export_website', 'screenshot_website']));
    expect(await names({ website })).not.toContain('export_website');
  });

  it('exports a live page, and refuses a graph without one', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'site-test-'));
    try {
      const { website, made } = maker();
      const c = await client({ local: true, files: anyFiles(), website });
      const spec = (getLook(ctx, { id: 'live-portfolio' }) as { spec: unknown }).spec as Record<string, unknown>;
      const call = async (graph: unknown, folder: string) => ((await c.callTool({ name: 'export_website', arguments: { graph, folder } })).content as { text: string }[])[0].text;
      expect(await call({ nodes: [{ id: 'a', type: 'media-pick' }, { id: 'o', type: 'image-out' }], wires: ['a.image -> o.image'] }, dir)).toContain('no Page node');
      expect(made).toEqual([]);
      expect(await call(spec, join(dir, 'new'))).toContain('Exported to');
      expect(made).toEqual([join(dir, 'new')]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('refuses a folder with other things in it on the command line', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'site-test-'));
    try {
      await writeFile(join(dir, 'keep.txt'), 'mine');
      const website = createWebsiteMaker()!;
      await expect(website.export({ graph: { nodes: [] } as never, pageId: 'p' }, dir)).rejects.toThrow(/not empty/);
      await expect(website.shoot(dir, { size: '360x780', positions: [0] })).rejects.toThrow(/no index\.html/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('says what page blocks look like, and which are not understood', () => {
    expect(String((describeNode(ctx, { type: 'page' }) as { blocks_format: string }).blocks_format)).toContain('"sections"');
    const r = buildGraph(ctx, { nodes: [{ id: 'm', type: 'media-pick' }, { id: 's', type: 'page', params: { layout: 'live', blocks: [{ type: 'media', slot: 1 }, { type: 'projects' }] } }, { id: 'o', type: 'image-out' }], wires: ['m.image -> s.media1', 'm.image -> o.image'] });
    expect(r.ok && r.warnings.join(' ')).toContain('1 of its blocks');
    // a Page node is an end of its own: it is not said to do nothing
    expect(r.ok && r.warnings.join(' ')).not.toContain('does not feed');
  });
});
