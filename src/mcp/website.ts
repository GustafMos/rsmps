/**
 * Words and types of the website tools (`export_website`, `screenshot_website`). The work is done by src/cli/website.ts (the command
 * line) and ./folder-website.ts (the desktop app).
 */
import type { GraphDoc } from '../engine/types';

export interface Shots {
  /** One PNG for each position. */
  pngs: Uint8Array[];
  log: string;
}

export interface WebsiteMaker {
  /** Words for the `folder` setting of export_website. */
  readonly folderHint: string;
  /**
   * Writes the live page of `graph` (its Page node `pageId`) into `folder`; returns where that is and what the exporter said. Which
   * folders may be written is the maker's own rule. Throws in plain words.
   */
  export(site: { graph: GraphDoc; pageId: string }, folder: string): Promise<{ folder: string; log: string }>;
  /** Opens an exported folder at `size` ("360x780") and takes a picture at each position. Throws in plain words. */
  shoot(folder: string, o: { size: string; positions: number[]; page?: string }): Promise<Shots>;
}

export const EXPORT_DESCRIPTION =
  'Export website: writes the live page of a graph (its Page node with Layout "live") into a folder, ready to put on a web host: index.html, the program and the media. Needs a while (about half a minute). Look at the result with screenshot_website.';

export const SHOT_DESCRIPTION =
  'See an exported website as a visitor does: opens the folder in a hidden browser window at a window size and takes a picture at each scroll position. Position is counted in sections: 0.47 is the first picture sharp, 1.47 the second. "360x780" is a phone window (the size only: touch is not imitated).';

export const WEBSITE_INSTRUCTIONS = `
Websites
1. get_look a look from the group "Web pages" (such as "road-trip").
2. edit_projects: titles, words, tags and the pictures of each project (change one, add, remove, reorder).
3. Looks of the page are the small "Parts" nodes around the Page and the moving picture: describe_node lists what each sets, edit_graph changes them. The other words of the page are the Page's "blocks" (describe_node "page").
4. Keep it with save_to ending in .rsmps.zip (the pictures stay in it) and send that path to the next tool.
5. export_website, then screenshot_website at "1440x900" and at "360x780" (render_picture never shows the words).`;
