import type { AssetInfo } from '../engine/types';

/** What a live page knows about its pictures and videos (media.json). */
export interface MediaEntry {
  /** The asset id the graph names. */
  id: string;
  name: string;
  /** Pictures and videos are drawn; anything else (a model, a LUT) is only handed out as bytes. */
  kind: AssetInfo['kind'];
  width: number;
  height: number;
  /** A tiny version (about 96 px) shown first: a data URL inside the page, or a file. */
  small?: string;
  /** A dozen texels of its colours, inside the page: shown where nothing else of it has arrived. */
  tint?: string;
  /** A middle version (about 480 px on the long side): shown when the tiny one is not inside the page, and good enough as a depth map. */
  medium?: string;
  /** The full version. */
  large: string;
  /** Video only, seconds. */
  duration?: number;
  fps?: number;
}
