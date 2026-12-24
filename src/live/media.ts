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
  /** A small version shown first (URL or data URL). */
  small?: string;
  /** The full version. */
  large: string;
  /** Video only, seconds. */
  duration?: number;
  fps?: number;
}
