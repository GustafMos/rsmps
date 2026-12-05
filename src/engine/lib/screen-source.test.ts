import { describe, expect, it } from 'vitest';
import { isLivePictureType, liveSourceOfNode, screenCrop, screenCropRect, screenFrameRate, screenSource } from './live-source';
import { sourceKey } from '../../io/live';

describe('Screen Capture source', () => {
  it('has no source until something was chosen', () => {
    expect(screenSource({})).toBeNull();
    expect(screenSource({ captureId: '' })).toBeNull();
    expect(liveSourceOfNode('screen-in', {})).toBeNull();
  });

  it('is a live picture node (it gets the Record button)', () => {
    expect(isLivePictureType('screen-in')).toBe(true);
  });

  it('names the kept stream by the capture id and asks for the project rate', () => {
    const s = screenSource({ captureId: 'cap-1', frameRate: 'project', cursor: 'never' }, 24)!;
    expect(s).toMatchObject({ kind: 'screen', id: 'cap-1', frameRate: 24, capRate: 24, cursor: 'never' });
    expect(liveSourceOfNode('screen-in', { captureId: 'cap-1' })).toMatchObject({ kind: 'screen', id: 'cap-1' });
  });

  it('keys by capture id only (rate, cursor and freeze do not make a new stream)', () => {
    const a = sourceKey(screenSource({ captureId: 'cap-1', freeze: false }, 30)!);
    const b = sourceKey(screenSource({ captureId: 'cap-1', freeze: true, frameRate: '15', cursor: 'never' }, 60)!);
    expect(a).toBe(b);
    expect(a).not.toBe(sourceKey(screenSource({ captureId: 'cap-2' })!));
    expect(a.startsWith('screen|')).toBe(true);
  });

  it('frame rate: Match project, fixed rates, Auto, and the cap when RSMPS is in the picture', () => {
    expect(screenFrameRate({}, 30)).toBe(30);
    expect(screenFrameRate({ frameRate: '15' }, 30)).toBe(15);
    expect(screenFrameRate({ frameRate: 'auto' }, 30)).toBeUndefined();
    expect(screenFrameRate({ frameRate: '60' }, 30, true)).toBe(30);
    expect(screenFrameRate({ frameRate: 'auto' }, 24, true)).toBe(24);
    expect(screenFrameRate({ frameRate: '15' }, 30, true)).toBe(15);
  });

  it('crop: clamps to 0 - 0.49 and always leaves a picture', () => {
    expect(screenCrop({ cropLeft: -1, cropTop: 2, cropRight: 'x', cropBottom: 0.2 })).toEqual({ left: 0, top: 0.49, right: 0, bottom: 0.2 });
    expect(screenCropRect(1000, 500, {})).toMatchObject({ x: 0, y: 0, width: 1000, height: 500, cropped: false });
    expect(screenCropRect(1000, 500, { cropLeft: 0.1, cropRight: 0.2, cropTop: 0.25 })).toMatchObject({ x: 100, y: 125, width: 700, height: 375, cropped: true });
    const extreme = screenCropRect(10, 10, { cropLeft: 0.49, cropRight: 0.49, cropTop: 0.49, cropBottom: 0.49 });
    expect(extreme.width).toBeGreaterThanOrEqual(1);
    expect(extreme.height).toBeGreaterThanOrEqual(1);
  });
});
