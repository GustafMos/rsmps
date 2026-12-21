import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { paramSocketPorts, paramSocketType, Registry } from '../../engine/define';
import crtNode from '../../engine/nodes/stylize/crt.node';

function cssFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return cssFiles(p);
    return e.name.endsWith('.css') ? [p] : [];
  });
}

const UI_DIR = new URL('../', import.meta.url).pathname;

// a selector's last compound: the element the rule actually styles
function lastCompound(sel: string): string {
  const parts = sel.trim().split(/\s*[>+~]\s*|\s+/).filter(Boolean);
  return parts[parts.length - 1] ?? '';
}

const STRETCH = [
  /\.rs-row(?![\w-])/,
  /\.rs-row--[\w-]+/,
  /\.rs-layer(?![\w-])/,
  /\.rs-stops__row(?![\w-])/,
];

describe('node row geometry', () => {
  it('no stylesheet stretches a node row (wires end at computed positions)', () => {
    const offenders: string[] = [];
    for (const file of cssFiles(UI_DIR)) {
      const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const [, selectors, body] = m;
        if (!/(^|[;\s])min-height\s*:/.test(body)) continue;
        for (const raw of selectors.split(',')) {
          const sel = raw.trim();
          if (!sel || sel.startsWith('@') || sel.includes('.rs-layers--big .rs-layer')) continue;
          const target = lastCompound(sel);
          if (STRETCH.some((re) => re.test(target))) offenders.push(`${file}: ${sel}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe('a setting named like an input', () => {
  it('has no dot of its own: CRT has a Mask input (added on registering) and a "mask" setting', () => {
    const reg = new Registry();
    reg.register(crtNode as never);
    const crt = reg.get('crt')!;
    expect(crt.inputs.mask).toBeTruthy();
    expect(paramSocketType(crt, 'mask')).toBeNull();
    expect(paramSocketPorts(crt).some((p) => p.port in crt.inputs)).toBe(false);
  });
});
