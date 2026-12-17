import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { PACK_LIMITS, compareSemver, isHttpsUrl, readPack, safePackPath, validateManifest } from './plugin-pack';

const manifest = { format: 2, id: 'rsmps-tabletop', name: 'Tabletop', version: '1.0.0', author: 'RSMPS', description: 'Maps.', minApp: '0.90.0', entry: 'main.js' };
const zip = (files: Record<string, string | Uint8Array>) => zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, typeof v === 'string' ? strToU8(v) : v])));
const good = { 'plugin.json': JSON.stringify(manifest), 'main.js': 'export default function register(){}', 'assets/a.png': new Uint8Array([1, 2, 3]) };

describe('plugin pack: manifest', () => {
  it('accepts a good manifest and drops unknown keys', () => {
    const m = validateManifest({ ...manifest, extra: 1 }, '0.90.0-beta.37');
    expect(m.id).toBe('rsmps-tabletop');
    expect('extra' in m).toBe(false);
  });
  it('rejects bad ids, versions and formats', () => {
    for (const bad of [{ id: 'Bad Id' }, { id: '-x' }, { version: '1.0' }, { format: 1 }, { name: '' }, { minApp: 'x' }, { entry: '../main.js' }, { entry: 'assets/x.js' }]) {
      expect(() => validateManifest({ ...manifest, ...bad }, '1.0.0')).toThrow();
    }
  });
  it('refuses a pack that needs a newer app', () => {
    expect(() => validateManifest({ ...manifest, minApp: '2.0.0' }, '1.0.0')).toThrow(/needs RSMPS 2.0.0/);
  });
  it('validates the licence block', () => {
    const lic = { kind: 'gumroad', productId: 'abc==', buyUrl: 'https://shop.example.com/l/tabletop' };
    expect(validateManifest({ ...manifest, licence: lic }, '1.0.0').licence).toEqual(lic);
    for (const bad of [{ buyUrl: 'http://x.example.com' }, { buyUrl: 'javascript:alert(1)' }, { kind: 'stripe' }, { productId: 'a b' }]) {
      expect(() => validateManifest({ ...manifest, licence: { ...lic, ...bad } }, '1.0.0')).toThrow();
    }
  });
  it('compares versions and checks addresses and paths', () => {
    expect(compareSemver('0.90.0-beta.37', '0.90.0')).toBe(0);
    expect(compareSemver('1.2.0', '1.10.0')).toBeLessThan(0);
    expect(isHttpsUrl('https://a.example.com/x')).toBe(true);
    expect(isHttpsUrl('https://user:pw@a.example.com')).toBe(false);
    expect(isHttpsUrl('ftp://a.example.com')).toBe(false);
    for (const p of ['../x', '/x', 'a/../b', 'C:/x', 'a\\b', 'a//b', '']) expect(safePackPath(p)).toBe(false);
    expect(safePackPath('assets/tokens/orc.png')).toBe(true);
  });
});

describe('plugin pack: reading the zip', () => {
  it('reads manifest, main and assets', () => {
    const p = readPack(zip(good), '0.90.0');
    expect(p.manifest.name).toBe('Tabletop');
    expect(p.main).toContain('register');
    expect([...p.assets.keys()]).toEqual(['a.png']);
  });
  it('is not fooled by a file that is not a zip', () => {
    expect(() => readPack(strToU8('hello'), '1.0.0')).toThrow(/not a plugin file/);
  });
  it('needs plugin.json and the entry', () => {
    expect(() => readPack(zip({ 'main.js': 'x' }), '1.0.0')).toThrow(/no plugin.json/);
    expect(() => readPack(zip({ 'plugin.json': JSON.stringify(manifest) }), '1.0.0')).toThrow(/no "main.js"/);
  });
  it('refuses unsafe paths, odd asset types and too many files', () => {
    expect(() => readPack(zip({ ...good, '../evil.js': 'x' }), '1.0.0')).toThrow(/unsafe path/);
    expect(() => readPack(zip({ ...good, '/abs.js': 'x' }), '1.0.0')).toThrow(/unsafe path/);
    expect(() => readPack(zip({ ...good, 'assets/run.exe': 'x' }), '1.0.0')).toThrow(/not a picture/);
    const many: Record<string, string | Uint8Array> = { ...good };
    for (let i = 0; i < PACK_LIMITS.maxFiles + 1; i++) many[`assets/f${i}.json`] = '{}';
    expect(() => readPack(zip(many), '1.0.0')).toThrow(/too many files/);
  });
  it('refuses a main.js over the limit', () => {
    const big = new Uint8Array(PACK_LIMITS.maxMainBytes + 1).fill(97);
    expect(() => readPack(zip({ ...good, 'main.js': big }), '1.0.0')).toThrow(/too big/);
  });
});
