import { describe, expect, it } from 'vitest';
import { DEFAULT_PROJECT } from '../../engine/types';
import { DEFAULT_APP_SETTINGS, applyNewProjectDefaults, loadAppSettings, saveAppSettings, validateNewProject } from './prefs';

describe('loadAppSettings', () => {
  it('the look defaults to Floating cards and rejects junk', () => {
    expect(loadAppSettings(() => null).look).toBe('float');
    expect(loadAppSettings(() => JSON.stringify({ look: 'x' })).look).toBe('float');
    expect(loadAppSettings(() => JSON.stringify({ look: 'classic' })).look).toBe('classic');
  });

  it('wire motion defaults to on and only an explicit false turns it off', () => {
    expect(loadAppSettings(() => null).wireMotion).toBe(true);
    expect(loadAppSettings(() => JSON.stringify({ wireMotion: 'x' })).wireMotion).toBe(true);
    expect(loadAppSettings(() => JSON.stringify({ wireMotion: false })).wireMotion).toBe(false);
  });

  it('the viewer enlarge choice defaults to today\'s behaviour and rejects junk', () => {
    expect(loadAppSettings(() => null).viewerEnlarge).toBe('auto');
    expect(loadAppSettings(() => JSON.stringify({ viewerEnlarge: 'x' })).viewerEnlarge).toBe('auto');
    expect(loadAppSettings(() => JSON.stringify({ viewerEnlarge: 'smooth' })).viewerEnlarge).toBe('smooth');
  });

  it('gives the defaults for nothing, damage or nonsense', () => {
    expect(loadAppSettings(() => null)).toEqual(DEFAULT_APP_SETTINGS);
    expect(loadAppSettings(() => '{nope')).toEqual(DEFAULT_APP_SETTINGS);
    expect(loadAppSettings(() => '[1,2]')).toEqual(DEFAULT_APP_SETTINGS);
    expect(loadAppSettings(() => { throw new Error('no storage'); })).toEqual(DEFAULT_APP_SETTINGS);
  });
  it('keeps good values and repairs each bad one on its own', () => {
    const s = loadAppSettings(() => JSON.stringify({ theme: 'black', accent: 'pink', uiSize: 110, microphone: 'abc', gpuPower: 'low', camera: 5 }));
    expect(s.theme).toBe('black');
    expect(s.accent).toBe('pink');
    expect(s.uiSize).toBe(110);
    expect(s.microphone).toBe('abc');
    expect(s.gpuPower).toBe('low');
    expect(s.camera).toBe('');
    expect(loadAppSettings(() => JSON.stringify({ theme: 'neon', accent: 'red', uiSize: 300 }))).toEqual(DEFAULT_APP_SETTINGS);
  });
  it('round-trips through save', () => {
    let text = '';
    const s = { ...DEFAULT_APP_SETTINGS, theme: 'dim' as const, newProject: { width: 1080, height: 1920, fps: 30, duration: 10, loop: false } };
    saveAppSettings(s, (t) => (text = t));
    expect(loadAppSettings(() => text)).toEqual(s);
  });
});

describe('new project defaults', () => {
  it('clamps sizes, frame rate and length', () => {
    expect(validateNewProject({ width: 1, height: 99999, fps: 1000, duration: -4, loop: 'yes' })).toEqual({ width: 16, height: 16384, fps: 240, duration: 0.1, loop: DEFAULT_PROJECT.loop });
  });
  it('leaves the built-in project alone when nothing was changed', () => {
    expect(applyNewProjectDefaults(DEFAULT_PROJECT, DEFAULT_APP_SETTINGS)).toEqual(DEFAULT_PROJECT);
  });
  it('puts the chosen size, rate and length on a new project and keeps everything else', () => {
    const p = applyNewProjectDefaults(DEFAULT_PROJECT, { newProject: { width: 1080, height: 1920, fps: 30, duration: 8, loop: false } });
    expect(p).toMatchObject({ width: 1080, height: 1920, fps: 30, duration: 8, loop: false, lengthMode: DEFAULT_PROJECT.lengthMode, referenceSide: DEFAULT_PROJECT.referenceSide });
  });

  it('moves a stored 24 fps from before the 25 fps default to 25 once; a 24 chosen afterwards stays', () => {
    const old = JSON.stringify({ newProject: { width: 1920, height: 1080, fps: 24, duration: 4, loop: true } });
    expect(loadAppSettings(() => old).newProject.fps).toBe(25);
    const chosen = JSON.stringify({ newProject: { width: 1920, height: 1080, fps: 24, duration: 4, loop: true }, fps25: true });
    expect(loadAppSettings(() => chosen).newProject.fps).toBe(24);
    const thirty = JSON.stringify({ newProject: { width: 1920, height: 1080, fps: 30, duration: 4, loop: true } });
    expect(loadAppSettings(() => thirty).newProject.fps).toBe(30);
  });
});
