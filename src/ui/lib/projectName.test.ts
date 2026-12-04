import { describe, expect, it } from 'vitest';
import { autoProjectName, isDefaultProjectName, nameFromFilename } from './projectName';

describe('nameFromFilename', () => {
  it('drops the extension and tidies separators', () => {
    expect(nameFromFilename('scene-1920x1080.png')).toBe('scene 1920x1080');
    expect(nameFromFilename('My__holiday--clip_01.MP4')).toBe('My holiday clip 01');
    expect(nameFromFilename('  sunset.jpeg ')).toBe('sunset');
  });
  it('ignores folders and caps the length', () => {
    expect(nameFromFilename('C:\\a\\b\\photo.png')).toBe('photo');
    expect(nameFromFilename('x'.repeat(80) + '.png').length).toBe(40);
  });
  it('returns empty when nothing usable is left', () => {
    expect(nameFromFilename('___.png')).toBe('');
  });
});

describe('isDefaultProjectName', () => {
  it('only Untitled or empty count as default', () => {
    expect(isDefaultProjectName('Untitled')).toBe(true);
    expect(isDefaultProjectName('')).toBe(true);
    expect(isDefaultProjectName('  untitled ')).toBe(true);
    expect(isDefaultProjectName('My film')).toBe(false);
    expect(isDefaultProjectName('Untitled 2')).toBe(false);
  });
});

describe('autoProjectName', () => {
  it('names a default-named project after the first usable file', () => {
    expect(autoProjectName('Untitled', ['beach_day.mp4', 'b.png'])).toBe('beach day');
    expect(autoProjectName('', ['___.png', 'dog.png'])).toBe('dog');
  });
  it('never overwrites a name the user typed', () => {
    expect(autoProjectName('My film', ['beach_day.mp4'])).toBeNull();
  });
  it('keeps the default when no file gives a name', () => {
    expect(autoProjectName('Untitled', [])).toBeNull();
  });
});
