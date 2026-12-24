/** What a live page knows about its pictures and videos (media.json). */
export interface MediaEntry {
  /** The asset id the graph names. */
  id: string;
  name: string;
  kind: 'image' | 'video';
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
