import { describe, expect, it } from 'vitest';
import { DesktopClient, baseName, desktopUrl, errorText, isDesktop, parseAddon, parseAddonList, parseExportFinish, parseExportInfo, parseExportStart, parseLanInfo, parseMcpInfo, phoneSocketUrl } from './desktop';
import { FFMPEG_CODEC_VALUES, ffmpegFallbackCodec, ffmpegOnlyCodec, needsFfmpeg, videoRoute } from './export-codecs';
import { desktopAddresses, startFailure } from './phone';

describe('desktop helpers', () => {
  it('detects the packaged app by its page protocol only', () => {
    expect(isDesktop({ protocol: 'app:' })).toBe(true);
    expect(isDesktop({ protocol: 'https:' })).toBe(false);
    expect(isDesktop({ protocol: 'http:' })).toBe(false);
    expect(isDesktop(undefined)).toBe(false);
  });
  it('builds urls and the desktop phone socket url', () => {
    expect(desktopUrl('lan-info')).toBe('app://rsmps/__rsmps/lan-info');
    expect(desktopUrl('/addons/ffmpeg/install', 'app://rsmps/__rsmps')).toBe('app://rsmps/__rsmps/addons/ffmpeg/install');
    expect(phoneSocketUrl('wss://127.0.0.1:4444', 'ab12')).toBe('wss://127.0.0.1:4444/__rsmps/phone-ws?role=desktop&token=ab12');
  });
  it('reads error bodies', () => {
    expect(errorText({ error: ' Nope ' }, 409)).toBe('Nope');
    expect(errorText({}, 500)).toContain('500');
  });
  it('parses lan-info, ignoring junk', () => {
    const i = parseLanInfo({
      lan: true,
      desktop: true,
      state: 'on',
      origins: ['https://192.168.0.5:20001', 5],
      candidates: [{ address: '192.168.0.5', adapter: 'Wi-Fi', kind: 'lan', label: 'Wi-Fi 192.168.0.5', url: 'https://192.168.0.5:20001' }, { nope: 1 }],
      port: 20001,
      ws: 'wss://127.0.0.1:20001',
    });
    expect(i.lan).toBe(true);
    expect(i.origins).toEqual(['https://192.168.0.5:20001']);
    expect(desktopAddresses(i)).toEqual([{ url: 'https://192.168.0.5:20001', label: 'Wi-Fi 192.168.0.5', kind: 'lan' }]);
    expect(parseLanInfo({ lan: true, state: 'off' }).lan).toBe(false); // lan is only true when the server is on
    expect(parseLanInfo(null).state).toBe('off');
  });
  it('explains a declined or failed start', () => {
    expect(startFailure(parseLanInfo({ state: 'off', declined: true })).declined).toBe(true);
    expect(startFailure(parseLanInfo({ state: 'error', error: 'Port busy' })).error).toBe('Port busy');
  });
  it('parses add-ons', () => {
    const a = parseAddon({
      id: 'ffmpeg',
      name: 'FFmpeg',
      title: 'T',
      description: 'D',
      homepage: 'https://ffmpeg.org',
      state: 'installing',
      download: { version: '9', size: 10, sizeLabel: '10 MB', host: 'github.com', license: { name: 'GPL', url: 'https://x' }, source: { name: 'S', url: 'https://s' }, sha256: 'ab', hashVerifiedByMaintainer: false },
      bringYourOwn: 'by hand',
      canLocate: true,
      installed: null,
      progress: { phase: 'verifying', received: 5, total: 10 },
    });
    expect(a.state).toBe('installing');
    expect(a.download?.license.name).toBe('GPL');
    expect(a.progress).toEqual({ phase: 'verifying', received: 5, total: 10 });
    expect(parseAddon({ id: 'x', state: 'weird' }).state).toBe('not-installed');
    expect(parseAddonList({ addons: [{ id: 'a' }, { nothing: 1 }] }).map((x) => x.id)).toEqual(['a']);
    expect(parseAddonList('junk')).toEqual([]);
  });
  it('parses export endpoints', () => {
    expect(parseExportInfo({ available: true, source: 'download', version: '9', codecs: [{ id: 'prores', label: 'P', ext: 'mov', alpha: false, even: false, audio: true }, {}], active: false }).codecs).toHaveLength(1);
    expect(() => parseExportStart({})).toThrow();
    expect(parseExportStart({ id: 'a', ext: 'mov', alpha: true, even: false, frameBytes: 16 }).frameBytes).toBe(16);
    expect(parseExportFinish({ saved: false, canceled: true })).toEqual({ saved: false, canceled: true });
    expect(baseName('C:\\Users\\me\\clip.mov')).toBe('clip.mov');
    expect(baseName('/home/me/clip.mov')).toBe('clip.mov');
  });
});

describe('DesktopClient', () => {
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  it('never calls fetch outside the desktop app', async () => {
    let called = 0;
    const c = new DesktopClient(async () => (called++, reply({})), undefined, () => false);
    await expect(c.lanInfo()).rejects.toThrow(/desktop/);
    await expect(c.info()).rejects.toThrow();
    expect(called).toBe(0);
  });
  it('POSTs with the right urls and turns error bodies into messages', async () => {
    const seen: string[] = [];
    const c = new DesktopClient(
      async (u, init) => {
        seen.push(`${init?.method ?? 'GET'} ${u}`);
        if (u.endsWith('/locate')) return reply({ error: 'That is not FFmpeg.' }, 400);
        return reply({ id: 'ffmpeg', state: 'installing' });
      },
      undefined,
      () => true,
    );
    const r = await c.addonAction('ffmpeg', 'install');
    expect(r.info.state).toBe('installing');
    await expect(c.addonAction('ffmpeg', 'locate')).rejects.toThrow('That is not FFmpeg.');
    expect(seen).toEqual(['POST app://rsmps/__rsmps/addons/ffmpeg/install', 'POST app://rsmps/__rsmps/addons/ffmpeg/locate']);
  });
});

describe('codec lookup', () => {
  it('marks the FFmpeg-only formats and maps them to endpoint ids', () => {
    expect(FFMPEG_CODEC_VALUES.slice(0, 2)).toEqual(['dxv', 'prores-proxy']);
    expect(FFMPEG_CODEC_VALUES).toEqual(expect.arrayContaining(['prores', 'prores4444', 'qtrle', 'webm-alpha']));
    // HAP, Motion JPEG, PNG MOV, GIF and APNG are written by the app itself, not by FFmpeg
    for (const v of ['hap', 'hap_alpha', 'hap_q', 'mjpeg', 'png-mov', 'gif', 'apng']) expect(FFMPEG_CODEC_VALUES).not.toContain(v);
    expect(ffmpegOnlyCodec('png-mov')).toBeNull();
    expect(ffmpegOnlyCodec('prores4444')).toMatchObject({ alpha: true, even: false, ext: 'mov' });
    expect(ffmpegOnlyCodec('webm-alpha')).toMatchObject({ alpha: true, even: true, ext: 'webm' });
    expect(ffmpegOnlyCodec('prores')?.alpha).toBe(false);
    for (const v of ['avc', 'hevc', 'vp9', 'av1']) expect(needsFfmpeg(v)).toBe(false);
  });
  it('allows H.264 / H.265 through FFmpeg only as a fallback', () => {
    expect(ffmpegFallbackCodec('avc')?.id).toBe('h264');
    expect(ffmpegFallbackCodec('hevc')?.id).toBe('hevc');
    expect(ffmpegFallbackCodec('vp9')).toBeNull();
    expect(videoRoute('avc', true)).toBe('webcodecs');
    expect(videoRoute('prores', true)).toBe('ffmpeg');
    expect(videoRoute('prores', false)).toBe('missing');
  });
});

describe('files the app writes itself, and FFmpeg conversions that return a file', () => {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fake = (reply: (url: string) => Response) => new DesktopClient(async (url, init) => (calls.push({ url, init }), reply(url)), 'app://rsmps/__rsmps/', () => true);
  const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status });

  it('start asks for the Save dialog by name and extension, write goes to a position, finish and cancel by id', async () => {
    calls.length = 0;
    const c = fake((u) => (u.endsWith('/start') ? json({ saved: true, id: 'ab', path: 'C:\out\a.mov' }) : u.endsWith('/finish') ? json({ saved: true, path: 'C:\out\a.mov', bytes: 12 }) : json({ bytes: 5 })));
    expect(await c.fileStart({ name: 'clip', ext: 'mov' })).toEqual({ saved: true, id: 'ab', path: 'C:\out\a.mov' });
    await c.fileWrite('ab', 4096, new Uint8Array(5));
    await c.fileWrite('ab', -3.7, new Uint8Array(1)); // never a negative or fractional position
    expect(await c.fileFinish('ab')).toEqual({ path: 'C:\out\a.mov', bytes: 12 });
    await c.fileCancel('ab');
    expect(calls.map((x) => x.url)).toEqual([
      'app://rsmps/__rsmps/export/file/start',
      'app://rsmps/__rsmps/export/file/ab/write?at=4096',
      'app://rsmps/__rsmps/export/file/ab/write?at=0',
      'app://rsmps/__rsmps/export/file/ab/finish',
      'app://rsmps/__rsmps/export/file/ab/cancel',
    ]);
    expect(JSON.parse(String(calls[0].init!.body))).toEqual({ name: 'clip', ext: 'mov' });
    expect(calls.every((x) => x.init?.method === 'POST')).toBe(true);
    expect(await fake(() => json({ saved: false, canceled: true })).fileStart({ name: 'a', ext: 'mov' })).toEqual({ saved: false });
  });

  it('convertStill and convertAudio return the bytes, and report an error body as a plain message', async () => {
    calls.length = 0;
    const c = fake(() => new Response(new Uint8Array([1, 2, 3])));
    expect(Array.from(await c.convertStill('dpx', new Uint8Array(16), 2, 2))).toEqual([1, 2, 3]);
    expect(Array.from(await c.convertAudio('mp3', new Float32Array(4), 48000, 2))).toEqual([1, 2, 3]);
    expect(calls.map((x) => x.url)).toEqual(['app://rsmps/__rsmps/export/ffmpeg/still?codec=dpx&width=2&height=2', 'app://rsmps/__rsmps/export/ffmpeg/sound?codec=mp3&rate=48000&channels=2']);
    await expect(fake(() => json({ error: 'FFmpeg is not set up.' }, 409)).convertStill('dpx', new Uint8Array(16), 2, 2)).rejects.toThrow('FFmpeg is not set up.');
  });

  it('refuses outside the desktop app', async () => {
    const web = new DesktopClient(async () => json({}), 'app://rsmps/__rsmps/', () => false);
    await expect(web.fileStart({ name: 'a', ext: 'mov' })).rejects.toThrow(/desktop app/);
    await expect(web.convertStill('dpx', new Uint8Array(4), 1, 1)).rejects.toThrow(/desktop app/);
  });
});

describe('go live: what the main process reports', () => {
  it('parses the state and tolerates anything else', async () => {
    const { parseLiveInfo } = await import('./desktop');
    const info = parseLiveInfo({ available: true, services: [{ id: 'twitch', label: 'Twitch' }, { nope: 1 }], current: { id: 'a', live: true, seconds: 12.5, wallSeconds: 13, fps: 30, kbps: 2900.4, speed: 1.01, error: null, destinations: [{ label: 'TikTok', ok: false, error: 'could not connect' }], settings: { key: 'never read' } }, last: null });
    expect(info).toEqual({ available: true, services: [{ id: 'twitch', label: 'Twitch' }], current: { id: 'a', live: true, seconds: 12.5, wallSeconds: 13, fps: 30, kbps: 2900.4, speed: 1.01, error: null, destinations: [{ label: 'TikTok', ok: false, error: 'could not connect' }] }, last: null });
    expect(parseLiveInfo(null)).toEqual({ available: false, services: [], current: null, last: null });
    expect(parseLiveInfo({ last: { id: 'b', error: 'Could not reach the streaming server.' } }).last).toMatchObject({ live: false, error: 'Could not reach the streaming server.' });
  });
  it('the client posts the pieces to the live endpoints and passes the reason of a failure on', async () => {
    const { DesktopClient } = await import('./desktop');
    const calls: { url: string; method?: string }[] = [];
    const client = new DesktopClient(
      async (url, init) => {
        calls.push({ url, method: init?.method });
        if (url.includes('live/chunk')) return new Response(JSON.stringify({ error: 'The stream key may be wrong.' }), { status: 410 });
        if (url.includes('live/start')) return new Response(JSON.stringify({ id: 'S1', encoder: 'libx264', secure: true }), { status: 200 });
        return new Response(JSON.stringify({ available: true, services: [], current: null, last: null }), { status: 200 });
      },
      'app://rsmps/__rsmps/',
      () => true,
    );
    expect(await client.liveStart({ destinations: [{ service: 'twitch', key: 'k' }], width: 1280, height: 720, fps: 30, videoKbps: 3000, hasAudio: true })).toEqual({ id: 'S1', encoder: 'libx264', secure: true });
    await expect(client.liveChunk('S1', new Uint8Array([1, 2]))).rejects.toThrow(/stream key may be wrong/);
    await client.liveStop('S1');
    expect(calls.map((c) => `${c.method} ${c.url.replace('app://rsmps/__rsmps/', '')}`)).toEqual(['POST live/start', 'POST live/chunk?id=S1', 'POST live/stop?id=S1']);
  });
});

describe('parseMcpInfo', () => {
  it('reads the folder and whether pictures can be drawn', () => {
    expect(parseMcpInfo({ available: true, folder: '/tmp/x', draws: true })).toMatchObject({ folder: '/tmp/x', draws: true });
    expect(parseMcpInfo({ folder: 5 })).toMatchObject({ folder: '', draws: false });
  });
});
