import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkNow } from './updateNotice';
import type { Editor } from './store/editor';

vi.mock('../../package.json', () => ({ default: { version: '0.90.0-beta.59' } }));

describe('Check for updates on a beta', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('says beta updates are off instead of "latest", and turns them on from there', async () => {
    const stored = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => stored.set(k, v) });
    vi.stubGlobal('window', new EventTarget());
    const release = (tag: string) => ({ tag_name: tag, html_url: `https://github.com/GustafMos/rsmps/releases/tag/${tag}` });
    vi.stubGlobal('fetch', async (url: string) => Response.json(url.endsWith('/latest') ? release('v0.80.1') : [release('v0.90.0-beta.59')]));
    const said: { text: string; run?: () => void }[] = [];
    const ed = { toast: (text: string, _k: string, actions?: { run: () => void }[]) => said.push({ text, run: actions?.[0].run }) } as unknown as Editor;

    await checkNow(ed);
    expect(said[0].text).toContain('Get beta updates is off');
    said[0].run!();
    await vi.waitFor(() => expect(said[1]?.text).toBe('You have the latest version'));
    expect(stored.get('rsmps.update.beta')).toBe('1');
  });
});
