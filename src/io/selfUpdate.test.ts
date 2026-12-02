import { describe, expect, it } from 'vitest';
import { downloadingText, parseSelfUpdateState, readyText, waitForDownload, type SelfUpdateState } from './selfUpdate';

const st = (phase: SelfUpdateState['phase'], extra: Partial<SelfUpdateState> = {}): SelfUpdateState => ({ supported: true, phase, version: null, percent: 0, error: null, ...extra });

describe('parseSelfUpdateState', () => {
  it('reads a good answer', () => {
    expect(parseSelfUpdateState({ supported: true, phase: 'ready', version: '0.73.1', percent: 100, error: null })).toEqual(st('ready', { version: '0.73.1', percent: 100 }));
  });
  it('rejects junk', () => {
    expect(parseSelfUpdateState(null)).toBeNull();
    expect(parseSelfUpdateState({ supported: 'yes', phase: 'ready' })).toBeNull();
    expect(parseSelfUpdateState({ supported: true, phase: 'exploding' })).toBeNull();
  });
});

describe('texts', () => {
  it('say what happens in plain words', () => {
    expect(readyText('0.73.1')).toBe('RSMPS 0.73.1 is ready. It installs when you close RSMPS.');
    expect(downloadingText('0.73.1')).toBe('Downloading RSMPS 0.73.1…');
  });
});

describe('waitForDownload', () => {
  const noSleep = async () => undefined;
  it('waits through downloading until ready', async () => {
    const seq = [st('downloading'), st('downloading', { percent: 50 }), st('ready', { version: '0.73.1' })];
    let i = 0;
    const r = await waitForDownload(async () => seq[i++], noSleep);
    expect(r?.phase).toBe('ready');
    expect(i).toBe(3);
  });
  it('stops on latest and error', async () => {
    expect((await waitForDownload(async () => st('latest'), noSleep))?.phase).toBe('latest');
    expect((await waitForDownload(async () => st('error'), noSleep))?.phase).toBe('error');
  });
  it('gives up when it takes too long, or when the shell does not answer', async () => {
    expect(await waitForDownload(async () => st('downloading'), noSleep, { everyMs: 10, maxMs: 30 })).toBeNull();
    expect(await waitForDownload(async () => null, noSleep)).toBeNull();
  });
});
