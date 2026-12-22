/**
 * make_scene light that changes over time: a setting given as {"keys": [[seconds, value], ...]}. `stripKeys` takes those out of the
 * request (the rest of the builder sees the first value), and the stage writes each as a Keyframes node wired into the setting.
 */
import type { SceneInput } from './scene-request';

export type Keys<T> = [number, T][];
export interface Keyed {
  sunFrom?: Keys<[number, number]>;
  sunStrength?: Keys<number>;
  sunColor?: Keys<string>;
  ambient?: Keys<number>;
  backdrop?: Keys<string | string[]>;
  hazeAmount?: Keys<number>;
  hazeColor?: Keys<string>;
  skyBrightness?: Keys<number>;
  exposure?: Keys<number>;
  weather?: Keys<number>;
  lamps: Record<string, { brightness?: Keys<number>; color?: Keys<string> }>;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
const hex = (v: unknown) => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);
const pair = (v: unknown) => Array.isArray(v) && v.length === 2 && v.every(num);
const colours = (v: unknown) => hex(v) || (Array.isArray(v) && v.length >= 1 && v.length <= 2 && v.every(hex));

export function stripKeys(input: SceneInput): { input: SceneInput; keyed: Keyed | null; errors: string[] } {
  const keyed: Keyed = { lamps: {} };
  const errors: string[] = [];
  let found = false;
  /** `v` as it is, or the first value of its keys (which are kept, in time order). */
  function take<T>(v: unknown, ok: (x: unknown) => boolean, what: string, here: string, keep: (keys: Keys<T>) => void): unknown {
    if (!isObj(v) || !('keys' in v)) return v;
    const list = v.keys;
    if (!Array.isArray(list) || !list.length || !list.every((k) => Array.isArray(k) && k.length === 2 && num(k[0]) && k[0] >= 0 && ok(k[1]))) {
      errors.push(`${here}: {"keys": [[seconds, ${what}], ...]}`);
      return undefined;
    }
    found = true;
    const keys = [...(list as Keys<T>)].sort((a, b) => a[0] - b[0]);
    keep(keys);
    return keys[0][1];
  }
  const out = { ...input } as Record<string, unknown>;
  const put = (o: Record<string, unknown>, k: string, v: unknown) => {
    if (v === undefined) delete o[k];
    else o[k] = v;
  };
  if (isObj(input.sun)) {
    const sun: Record<string, unknown> = { ...input.sun };
    put(sun, 'from', take<[number, number]>(sun.from, pair, '[azimuth, height]', 'sun.from', (k) => (keyed.sunFrom = k)));
    put(sun, 'strength', take<number>(sun.strength, num, '0..1', 'sun.strength', (k) => (keyed.sunStrength = k)));
    put(sun, 'color', take<string>(sun.color, hex, '"#rrggbb"', 'sun.color', (k) => (keyed.sunColor = k)));
    out.sun = sun;
  }
  put(out, 'ambient', take<number>(input.ambient, num, '0..1', 'ambient', (k) => (keyed.ambient = k)));
  put(out, 'backdrop', take<string | string[]>(input.backdrop, colours, '"#rrggbb" or ["#top", "#bottom"]', 'backdrop', (k) => (keyed.backdrop = k)));
  let haze: unknown = take<number>(input.haze, num, 'amount', 'haze', (k) => (keyed.hazeAmount = k));
  if (isObj(haze)) {
    const h: Record<string, unknown> = { ...haze };
    put(h, 'amount', take<number>(h.amount, num, 'amount', 'haze.amount', (k) => (keyed.hazeAmount = k)));
    put(h, 'color', take<string>(h.color, hex, '"#rrggbb"', 'haze.color', (k) => (keyed.hazeColor = k)));
    haze = h;
  }
  put(out, 'haze', haze);
  if (isObj(input.sky)) {
    const sky: Record<string, unknown> = { ...input.sky };
    put(sky, 'brightness', take<number>(sky.brightness, num, 'brightness', 'sky.brightness', (k) => (keyed.skyBrightness = k)));
    out.sky = sky;
  }
  if (isObj(input.weather)) {
    const weather: Record<string, unknown> = { ...input.weather };
    put(weather, 'amount', take<number>(weather.amount, num, '0..1', 'weather.amount', (k) => (keyed.weather = k)));
    out.weather = weather;
  }
  if (isObj(input.finish)) {
    const finish: Record<string, unknown> = { ...input.finish };
    put(finish, 'exposure', take<number>(finish.exposure, num, 'stops', 'finish.exposure', (k) => (keyed.exposure = k)));
    out.finish = finish;
  }
  if (isObj(input.lights)) {
    out.lights = Object.fromEntries(
      Object.entries(input.lights).map(([name, def]) => {
        if (!isObj(def)) return [name, def];
        const l: Record<string, unknown> = { ...def };
        put(l, 'brightness', take<number>(l.brightness, num, 'brightness', `lights.${name}.brightness`, (k) => ((keyed.lamps[name] ??= {}).brightness = k)));
        put(l, 'color', take<string>(l.color, hex, '"#rrggbb"', `lights.${name}.color`, (k) => ((keyed.lamps[name] ??= {}).color = k)));
        return [name, l];
      }),
    );
  }
  return { input: out as unknown as SceneInput, keyed: found ? keyed : null, errors };
}
