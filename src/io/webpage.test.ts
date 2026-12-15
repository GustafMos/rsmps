import { describe, expect, it } from 'vitest';
import type { GraphDoc } from '../engine/types';
import { WebPageAudioRouter, bgraToRgba, pageIdOf, requestKey, webpageAudioWired, webpageSoundNodes } from './webpage';
import { looksLikeWebPage, isOverlayAddress, webpageAddress, webpageSize, webpageSource, webpageShort } from '../engine/lib/live-source';
import { loadFailureMessage, unsupportedUrlMessage } from './live';

const graph = (edges: GraphDoc['edges'], bypass = false): GraphDoc =>
  ({ nodes: [{ id: 'w', type: 'webpage-in', params: {}, x: 0, y: 0, ...(bypass ? { bypass: true } : {}) }, { id: 'o', type: 'audio-out', params: {}, x: 0, y: 0 }], edges }) as unknown as GraphDoc;
const wire = [{ id: 'e', from: { node: 'w', port: 'audio' }, to: { node: 'o', port: 'audio' } }] as GraphDoc['edges'];

describe('web page pictures and ids', () => {
  it('turns BGRA (premultiplied) into RGBA', () => {
    const src = new Uint8Array([0, 0, 128, 128, 10, 20, 30, 255]); // half red, then an opaque pixel
    expect([...bgraToRgba(src)]).toEqual([128, 0, 0, 128, 30, 20, 10, 255]);
  });
  it('makes window ids the desktop app accepts', () => {
    expect(pageIdOf('group/n 1')).toBe('group_n_1');
    expect(pageIdOf('')).toBe('page');
    expect(requestKey({ id: 'a', url: 'u', width: 1, height: 2, fps: 30, transparent: true, css: '', zoom: 1 })).not.toBe(requestKey({ id: 'a', url: 'u', width: 1, height: 2, fps: 60, transparent: true, css: '', zoom: 1 }));
  });
});

describe('Browser Source node settings', () => {
  it('reads the address and the size', () => {
    expect(webpageAddress({ url: 'ko-fi.com/streamalerts/overlay/x' })).toBe('https://ko-fi.com/streamalerts/overlay/x');
    expect(webpageAddress({ url: 'file:///etc/passwd' })).toBe('');
    expect(webpageAddress({ url: '  ' })).toBe('');
    expect(webpageSize({}, { width: 1920, height: 1080 })).toEqual({ width: 1920, height: 1080 });
    expect(webpageSize({ size: '1280x720' }, { width: 100, height: 100 })).toEqual({ width: 1280, height: 720 });
    expect(webpageSize({ size: 'custom', width: 99999, height: 3 }, { width: 100, height: 100 })).toEqual({ width: 3840, height: 16 });
    expect(webpageSource('n1', { url: 'https://a.org', frameRate: '60', zoom: 2 }, { width: 640, height: 360 })).toMatchObject({ kind: 'webpage', id: 'n1', width: 640, height: 360, fps: 60, zoom: 2, transparent: true });
    expect(webpageSource('n1', {}, { width: 1, height: 1 })).toBeNull();
    expect(webpageShort('https://www.ko-fi.com/streamalerts/overlay/sa_123456789012345678901234567890')).toMatch(/^ko-fi\.com\/streamalerts/);
  });
});

describe('Stream In and web pages', () => {
  const kofi = 'https://ko-fi.com/streamalerts/overlay/sa_abc123';
  it('knows overlay pages', () => {
    expect(isOverlayAddress(kofi)).toBe(true);
    expect(isOverlayAddress('https://ko-fi.com/ripscorpy')).toBe(false);
    expect(looksLikeWebPage('https://streamlabs.com/alert-box/v3/abc')).toBe(true);
    expect(looksLikeWebPage('https://example.com/some/page')).toBe(true);
  });
  it('does not call pictures, streams and cameras web pages', () => {
    for (const u of ['https://example.com/a.jpg', 'https://example.com/live/stream.m3u8', 'http://192.168.1.5:8080/video', 'https://cam.example.com/mjpeg', 'http://example.com/page', 'rtsp://1.2.3.4/x']) expect(looksLikeWebPage(u), u).toBe(false);
  });
  it('says plainly that it is a web page, not the CORS message', () => {
    expect(unsupportedUrlMessage(kofi)).toBe('This address is a web page, not a picture or video. Use the Browser Source node (desktop app) for overlays and alerts.');
    expect(loadFailureMessage('https://example.com/some/page', 'https:', 'https://app.example')).toContain('Browser Source node');
    expect(loadFailureMessage('https://example.com/a.jpg', 'https:', 'https://app.example')).toContain('CORS');
  });
});

describe('Browser Source sound', () => {
  it('finds nodes whose Sound is wired and not bypassed', () => {
    expect([...webpageSoundNodes(graph(wire))]).toEqual(['w']);
    expect(webpageAudioWired(graph([]))).toBe(false);
    expect(webpageAudioWired(graph(wire, true))).toBe(false);
  });
  it('hands the page sound to the node and takes it away again', () => {
    const calls: Array<[string, unknown]> = [];
    const stream = { getAudioTracks: () => [{}] } as unknown as MediaStream;
    let current: MediaStream | null = null;
    let wanted: Set<string> | null = null;
    const r = new WebPageAudioRouter((id, s) => calls.push([id, s]), { setSoundWanted: (n: Set<string>) => (wanted = n), streamOf: () => current });
    r.setGraph(graph(wire));
    expect([...(wanted as unknown as Set<string>)]).toEqual(['w']);
    expect(calls).toEqual([]);
    current = stream;
    r.refresh();
    expect(calls).toEqual([['w', stream]]);
    current = null;
    r.refresh();
    expect(calls[1]).toEqual(['w', null]);
  });
});
