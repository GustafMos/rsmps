import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('./db', () => ({
  idbAll: vi.fn(async () => []),
  idbGet: vi.fn(async () => undefined),
  idbDelete: vi.fn(async () => undefined),
  idbPut: vi.fn(async () => undefined),
}));

import type { AssetInfo } from '../engine/types';
import { idbPut } from './db';
import { Library } from './library';
import { MediaSaving, SAVING_KEY, lostText, notSavedText } from './media-saving';

function memory() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

describe('MediaSaving', () => {
  it('writes the list at once, and empties it when the writes are done', () => {
    const store = memory();
    const s = new MediaSaving(store);
    s.begin([{ id: '1', name: 'a.mp4' }, { id: '2', name: 'work', silent: true }]);
    expect(JSON.parse(store.data.get(SAVING_KEY)!)).toEqual([{ id: '1', name: 'a.mp4' }]);
    expect(s.busy).toBe(2);
    s.done('1');
    s.done('2');
    expect(s.busy).toBe(0);
    expect(store.data.has(SAVING_KEY)).toBe(false);
  });

  it('counts two writes of one id', () => {
    const s = new MediaSaving(memory());
    s.begin([{ id: '1', name: 'a' }]);
    s.begin([{ id: '1', name: 'a' }]);
    s.done('1');
    expect(s.busy).toBe(1);
    s.done('1');
    expect(s.busy).toBe(0);
  });

  it('names what the previous page did not save, once, even when new imports start first', () => {
    const store = memory();
    new MediaSaving(store).begin([{ id: '1', name: 'a.mp4' }, { id: '2', name: 'b.mp4' }]);
    const next = new MediaSaving(store);
    next.begin([{ id: '3', name: 'c.mp4' }]);
    expect(next.takeLost((id) => id === '1')).toEqual(['b.mp4']);
    expect(next.takeLost(() => false)).toEqual([]);
    expect(JSON.parse(store.data.get(SAVING_KEY)!)).toEqual([{ id: '3', name: 'c.mp4' }]);
  });

  it('works without storage and with storage that throws', () => {
    const broken = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); }, removeItem: () => { throw new Error('no'); } };
    for (const s of [new MediaSaving(null), new MediaSaving(broken)]) {
      s.begin([{ id: '1', name: 'a' }]);
      expect(s.busy).toBe(1);
      s.done('1');
      expect(s.takeLost(() => false)).toEqual([]);
    }
  });

  it('shortens long lists', () => {
    expect(lostText(['a', 'b'])).toBe('Not saved before the page closed: a, b. Please add them again.');
    expect(lostText(['a', 'b', 'c', 'd', 'e', 'f', 'g'])).toBe('Not saved before the page closed: a, b, c and 4 more. Please add them again.');
    expect(notSavedText(['clip.mp4'])).toBe('"clip.mp4" could not be saved in this browser and will be gone after a reload. The storage may be full.');
  });
});

describe('Library.add and storage', () => {
  const put = vi.mocked(idbPut);
  const info = (id: string, name: string): AssetInfo => ({ id, name, kind: 'midi', width: 0, height: 0, duration: 0, fps: 0, hasAudio: false });
  const files = (n: number) => Array.from({ length: n }, (_, i) => new File(['x'], `${i}.mid`));
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const make = () => new Library({ device: {}, retain: () => {}, release: () => {} } as never);
  /** Probing under the test's hand: each file finishes when told to. */
  function handProbe(lib: Library) {
    const open = new Map<string, { ok: () => void; fail: () => void }>();
    vi.spyOn(lib as unknown as { probe: (f: File, id: string) => Promise<AssetInfo> }, 'probe').mockImplementation(
      (f, id) => new Promise((ok, no) => open.set(f.name, { ok: () => ok(info(id, f.name)), fail: () => no(new Error('bad')) })),
    );
    return open;
  }
  afterEach(() => {
    put.mockReset();
    put.mockImplementation(async () => undefined);
    vi.restoreAllMocks();
  });

  it('looks at four files at once, writes each as soon as it is known, and keeps file order', async () => {
    const lib = make();
    const open = handProbe(lib);
    let notified = 0;
    lib.subscribe(() => notified++);
    const done = lib.add(files(6));
    expect(lib.saving.busy).toBe(6);
    expect([...open.keys()]).toEqual(['0.mid', '1.mid', '2.mid', '3.mid']);
    open.get('3.mid')!.ok();
    await tick();
    expect(put.mock.calls.map((c) => (c[2] as { info: AssetInfo }).info.name)).toEqual(['3.mid']);
    expect(open.has('4.mid')).toBe(true);
    for (const n of [4, 2, 1, 0]) {
      open.get(`${n}.mid`)!.ok();
      await tick();
    }
    open.get('5.mid')!.ok();
    expect((await done).map((a) => a.name)).toEqual(['0.mid', '1.mid', '2.mid', '3.mid', '4.mid', '5.mid']);
    expect(lib.list().map((a) => a.name)).toEqual(['0.mid', '1.mid', '2.mid', '3.mid', '4.mid', '5.mid']);
    const records = put.mock.calls.map((c) => c[2] as { added: number; info: AssetInfo }).sort((a, b) => a.added - b.added);
    expect(records.map((r) => r.info.name)).toEqual(['0.mid', '1.mid', '2.mid', '3.mid', '4.mid', '5.mid']);
    expect(new Set(records.map((r) => r.added)).size).toBe(6);
    expect(notified).toBe(1);
    expect(lib.saving.busy).toBe(0);
  });

  it('a rejected file does not stop the others; adding does not wait for the writes', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const lib = make();
    const open = handProbe(lib);
    let write!: () => void;
    put.mockImplementationOnce(() => new Promise<void>((ok) => (write = ok)));
    const done = lib.add(files(2));
    open.get('0.mid')!.ok();
    open.get('1.mid')!.fail();
    expect((await done).map((a) => a.name)).toEqual(['0.mid']);
    expect(lib.saving.busy).toBe(1);
    write();
    await tick();
    expect(lib.saving.busy).toBe(0);
  });

  it('reports a write that fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const lib = make();
    const open = handProbe(lib);
    const failed: string[] = [];
    lib.onNotSaved = (name) => failed.push(name);
    put.mockRejectedValueOnce(new Error('full'));
    const done = lib.add(files(1));
    open.get('0.mid')!.ok();
    await done;
    await tick();
    expect(failed).toEqual(['0.mid']);
    expect(lib.saving.busy).toBe(0);
  });

  it('guards recordings too', async () => {
    const lib = make();
    let write!: () => void;
    put.mockImplementationOnce(() => new Promise<void>((ok) => (write = ok)));
    await lib.addRecording('take', { sampleRate: 8000, channels: [new Float32Array(10)] });
    expect(lib.saving.busy).toBe(1);
    write();
    await tick();
    expect(lib.saving.busy).toBe(0);
  });
});
