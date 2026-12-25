/**
 * The website tools of the desktop app's server: the export runs in a hidden window of the app (desktop/draw.mjs), the files go into
 * a new folder inside the chosen one (./files.ts), and a second hidden window looks at them (desktop/shot.mjs).
 */
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { unzipSync } from 'fflate';
import type { GraphDoc } from '../engine/types';
import type { FolderFiles } from './files';
import type { FolderMedia, JobMedia } from './folder-media';
import { MAX_FILE_BYTES, MAX_PROJECT_BYTES } from './folder-media';
import type { Shots, WebsiteMaker } from './website';

const MAX_ENTRIES = 5000;
const MAX_ZIP_BYTES = 1024 * 1024 * 1024;

export interface SiteWindows {
  /** Writes the live page as a zip to `file`. */
  site(ask: { graph: GraphDoc; pageId: string; file: string }, media: JobMedia[]): Promise<{ programBytes: number; baked: string[]; notes: string[] }>;
  /** Looks at a website whose files `read` gives (null: not there). */
  shoot(read: (name: string) => Promise<Uint8Array | null>, o: { size: string; positions: number[]; page?: string }): Promise<Shots>;
}

/** A website's zip as files, with limits on how many there are and how much they unpack to. Names are checked again when written. */
export function unzipSite(bytes: Uint8Array, limits: { entries?: number; total?: number } = {}): Map<string, Uint8Array> {
  const no = (why: string) => new Error(`The website could not be unpacked: ${why}.`);
  const maxEntries = limits.entries ?? MAX_ENTRIES;
  const maxTotal = limits.total ?? MAX_PROJECT_BYTES;
  const declared = new Map<string, number>();
  let total = 0;
  const out = unzipSync(bytes, {
    filter: (f) => {
      if (f.name.endsWith('/')) return false;
      if (f.name.startsWith('/') || f.name.includes('\\') || f.name.split('/').some((p) => !p || p.startsWith('.'))) throw no(`${JSON.stringify(f.name)} is not a file name it may hold`);
      if (declared.size >= maxEntries) throw no('it has too many files');
      if (declared.has(f.name)) throw no('it names one file twice');
      const size = Math.max(f.size, f.originalSize);
      total += size;
      if (size > MAX_FILE_BYTES || total > maxTotal) throw no('it is too large');
      declared.set(f.name, f.originalSize);
      return true;
    },
  });
  for (const [name, data] of Object.entries(out)) if (data.length !== declared.get(name)) throw no('a file in it is not the size it says');
  return new Map(Object.entries(out));
}

export function createFolderWebsite(files: FolderFiles, media: FolderMedia, windows: SiteWindows): WebsiteMaker {
  return {
    folderHint: 'The name of a new folder inside the folder the person chose',
    async export({ graph, pageId }, folder) {
      await files.claimSite(folder);
      const work = await mkdtemp(join(tmpdir(), 'rsmps-site-'));
      try {
        const zip = join(work, 'site.zip');
        const made = await windows.site({ graph, pageId, file: zip }, media.forJob(graph));
        if ((await stat(zip)).size > MAX_ZIP_BYTES) throw new Error('The website is too large.');
        const site = unzipSite(await readFile(zip));
        const path = await files.writeSite(folder, site);
        const log = [
          `${site.size} files, ${Math.round(made.programBytes / 1024)} KB before media.`,
          ...(made.baked.length ? [`Turned into video or picture, because they cannot run live: ${made.baked.join(', ')}.`] : []),
          ...made.notes,
        ].join('\n');
        return { folder: path, log };
      } finally {
        await rm(work, { recursive: true, force: true });
      }
    },
    async shoot(folder, o) {
      const dir = await files.madeSite(folder);
      return windows.shoot((name) => files.read(join(dir, ...name.split('/')), MAX_FILE_BYTES).catch(() => null), o);
    },
  };
}
