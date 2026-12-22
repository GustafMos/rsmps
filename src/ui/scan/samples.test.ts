import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SCAN_SAMPLES } from './samples';

const pub = resolve(__dirname, '../../../public');

describe('sample scan sheets', () => {
  it('every listed sample is a JPEG in public/, together under 500 KB', () => {
    let total = 0;
    for (const path of SCAN_SAMPLES) {
      const file = resolve(pub, path);
      expect(readFileSync(file).subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
      total += statSync(file).size;
    }
    expect(total).toBeLessThan(500 * 1024);
  });

  it('every file in the samples folder is listed', () => {
    expect(readdirSync(resolve(pub, 'samples/scan')).map((f) => `samples/scan/${f}`).sort()).toEqual([...SCAN_SAMPLES].sort());
  });
});
