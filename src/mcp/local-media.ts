/**
 * Media files of this computer for the tools (`media`, `pictures`, `.rsmps.zip`). The work is done by src/cli/project-files.ts
 * (the command line: any path) and ./folder-media.ts (the desktop app: only the chosen folder).
 */
import type { AssetsParam, GraphDoc } from '../engine/types';

export interface LocalMedia {
  /** Words for the `media` setting's description: where the files are. */
  readonly pathHint?: string;
  /** Called with every path a tool call names, before `files` or `assign` (which cannot wait). Never throws: they do. */
  prepare?(paths: string[]): Promise<void>;
  /** A project saved with media: its files are unpacked to temporary ones, and it names no other file. Throws in plain words. */
  open(path: string): Promise<{ path: string; graph: GraphDoc; missing: number }>;
  /** Files, folders and globs as ids; only picture, video and data files the node takes. Throws in plain words. */
  files(paths: string[], accept: AssetsParam['accept']): string[];
  /** `{ node: paths }` put into the graph; a Project List gets them added after the pictures it has. */
  assign(graph: GraphDoc, media: Record<string, string[]>): GraphDoc;
  /** The "Save with media" file. Only ever give it a graph that went through `keepMedia` (./media-guard.ts). */
  pack(graph: GraphDoc): Promise<{ bytes: Uint8Array; files: number; lost: string[] }>;
}
