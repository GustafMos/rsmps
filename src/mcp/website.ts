/** Words and types of the website tools (`export_website`, `screenshot_website`). The work is done by src/cli/website.ts. */

export interface Shots {
  /** One PNG for each position. */
  pngs: Uint8Array[];
  log: string;
}

export interface WebsiteMaker {
  /** Writes the live page of the project file `project` into `folder`; returns what the exporter said. Throws in plain words. */
  exportSite(project: string, folder: string): Promise<string>;
  /** Opens an exported folder in a headless browser at `size` ("360x780") and takes a picture at each position. */
  shoot(folder: string, o: { size: string; positions: number[]; page?: string }): Promise<Shots>;
}

export const EXPORT_DESCRIPTION =
  'Export website: writes the live page of a graph (its Page node with Layout "live") into a folder, ready to put on a web host: index.html, the program and the media. Needs a while (about half a minute). Look at the result with screenshot_website.';

export const SHOT_DESCRIPTION =
  'See an exported website as a visitor does: opens the folder in a headless browser at a window size and takes a picture at each scroll position. Position is counted in sections: 0.47 is the first picture sharp, 1.47 the second. "360x780" is a phone window (the size only: touch is not imitated).';

export const WEBSITE_INSTRUCTIONS = `
Websites
A web page is a Page Input node (what the visitor does) wired into moving pictures, and a Page node (the words) with those pictures in its media1. Start from a look in the group "Web pages" (get_look "live-portfolio" for a portfolio you fall through), change the words with edit_graph set_params (describe_node "page" gives the format of "blocks": send the whole list), and keep the graph in a file with save_to. render_picture shows the picture only, never the words: to see the page use export_website, then screenshot_website at "1440x900" and at "360x780".`;
