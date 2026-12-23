import { describe, expect, it } from 'vitest';
import type { GraphDoc } from '../types';
import { mediaMaxSide } from './media-time';
import { upcomingMedia } from './upcoming-media';

const node = (id: string, type: string, params: Record<string, unknown> = {}) => ({ id, type, x: 0, y: 0, params });
const wire = (from: string, to: string, port: string) => ({ id: `${from}>${to}.${port}`, from: { node: from, port: 'image' }, to: { node: to, port } });
const video = (k: number, source: number, start: number, inn: number) => ({ id: 'c' + k, kind: 'video', source, track: 0, start, in: inn, duration: 2 });
const info = () => ({ duration: 10, fps: 30 });

function graph(edit: unknown, extra: ReturnType<typeof wire>[] = []): GraphDoc {
  return {
    nodes: [
      node('a', 'media-in', { assets: ['A0', 'A1'] }),
      node('b', 'media-in', { assets: ['B'], trim: [0.5, 1], fullRes: true }),
      node('blur', 'blur'),
      node('t', 'media-timeline', { edit }),
      node('out', 'image-out'),
      node('other', 'image-out'),
    ],
    edges: [wire('a', 't', 'clips'), wire('b', 'blur', 'image'), wire('blur', 't', 'clips'), wire('t', 'out', 'image'), ...extra],
  } as unknown as GraphDoc;
}

describe('upcoming media', () => {
  const edit = { clips: [video(0, 0, 0, 3), video(1, 1, 2, 1), video(2, 0, 4, 8)] };

  it('lists each clip start with the file time Media In shows then, through other nodes', () => {
    expect(upcomingMedia(graph(edit), ['out'], 0, info)).toEqual([
      { at: 0, asset: 'A0', seconds: 3, fullRes: false },
      { at: 2, asset: 'B', seconds: 6, fullRes: true }, // trimmed to 5..10
      { at: 4, asset: 'A0', seconds: 8, fullRes: false },
    ]);
  });

  it('picks the batch item like Media In, and lists nothing for a timeline nothing shows', () => {
    expect(upcomingMedia(graph(edit), ['out'], 1, info)[0].asset).toBe('A1');
    expect(upcomingMedia(graph(edit), ['other'], 0, info)).toEqual([]);
    expect(upcomingMedia(graph(edit), ['out'], 0, () => null)).toEqual([]);
  });

  it('a wired custom transition needs the incoming clip half its length earlier', () => {
    const tr = { ...edit, transitions: [{ id: 'x', at: 'c1', source: 0, duration: 1 }] };
    expect(upcomingMedia(graph(tr), ['out'], 0, info)[1]).toMatchObject({ at: 2, seconds: 6 }); // not wired: a plain cut
    expect(upcomingMedia(graph(tr, [wire('a', 't', 'transitions')]), ['out'], 0, info)[1]).toMatchObject({ at: 1.5, seconds: 5.5 });
  });

  it('the size Media In decodes at', () => {
    const hd = { width: 1920, height: 1080 };
    expect(mediaMaxSide(hd, false, 1, hd)).toBe(0);
    expect(mediaMaxSide(hd, false, 0.25, hd)).toBe(480);
    expect(mediaMaxSide({ width: 3840, height: 2160 }, false, 1, hd)).toBe(1920);
    expect(mediaMaxSide({ width: 3840, height: 2160 }, true, 1, hd)).toBe(0);
  });
});
