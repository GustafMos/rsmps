import { describe, expect, it } from 'vitest';
import { carryStill, markStill, stillKey } from './still-picture';
import type { ImageValue } from '../types';

const picture = (): ImageValue => ({ kind: 'image', texture: {} as GPUTexture, width: 4, height: 4, unit: 1 });

describe('pictures that never change', () => {
  it('a node that hands a still on keeps its name, a picture that may change gets none', () => {
    const still = picture();
    markStill(still);
    expect(stillKey(carryStill(still, { ...still }))).toBe(stillKey(still));
    expect(stillKey(carryStill(picture(), picture()))).toBeNull();
  });
});
