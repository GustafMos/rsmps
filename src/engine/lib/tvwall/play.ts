/**
 * What every set of a TV Wall shows at a moment: which picture, a tear at each cut, the letters before the films and the sign
 * that lights when they are gone. Pure, and it all comes round with the loop.
 */
import type { Slot } from './layout';
import { rgb } from './models';

export const LETTER_COLORS = ['#d9361e', '#f0a50a', '#0f8f86', '#2a4bd7', '#c2246e', '#3f8f2c', '#6a2fb5', '#e0561a', '#0d6fb8', '#b3122f', '#8a7a06', '#177a52', '#b02a9a', '#2f6fe0', '#cf4a12', '#5b34c0', '#1f8a3a', '#c71f55', '#a86a00', '#0a7f9a'];

export interface Play {
  phase: number;
  loopSeconds: number;
  position: number;
  cut: number;
  /** Share of the loop the letters stay. */
  letters: number;
  /** Number of pictures, how many each item has, and how many items. */
  assets: number;
  counts: number[];
  items: number;
  /** Seconds since the page started: the letters and the sign's lighting happen once, not every loop. */
  age?: number;
}

export interface Showing {
  /** Which picture: now, the one before and the next. */
  index: number;
  before: number;
  next: number;
  tear: number;
  roll: number;
  letter: { color: string } | null;
  /** A light colour of its own, for a letter screen. */
  light: [number, number, number] | null;
  zap: boolean;
}

const mod = (i: number, n: number) => ((i % n) + n) % n;
const fract = (v: number) => v - Math.floor(v);
const tearAfter = (s: number) => (s < 0 ? 0 : s < 0.08 ? 1 : Math.exp(-(s - 0.08) * 16));

/** The first picture and the number of pictures of one item. */
export function picturesOf(item: number, p: Pick<Play, 'assets' | 'counts'>): { from: number; count: number } {
  if (!p.assets) return { from: 0, count: 3 };
  if (!p.counts.length) return { from: mod(item, p.assets), count: 1 };
  if (p.counts.length === 1) return { from: mod(item * p.counts[0], p.assets), count: Math.max(1, p.counts[0]) };
  let from = 0;
  for (let i = 0; i < item; i++) from += p.counts[mod(i, p.counts.length)];
  return { from: mod(from, p.assets), count: Math.max(1, p.counts[mod(item, p.counts.length)]) };
}

/** A screen's light: its colour pushed a little more colourful and never quite out. */
export function lightColor(c: readonly number[], k = 1): [number, number, number] {
  const l = 0.3 * c[0] + 0.55 * c[1] + 0.15 * c[2];
  const gain = Math.min(2.4, Math.sqrt(0.36 / Math.max(l, 0.03))) * k;
  return [0, 1, 2].map((i) => Math.max(0, l + (c[i] - l) * 1.9) * gain) as [number, number, number];
}

/** How lit the sign is, `s` seconds after it was switched on. */
export const signFlicker = (s: number): number => (s < 0 ? 0 : s < 0.08 ? 0.6 : s < 0.22 ? 0.05 : s < 0.3 ? 0.85 : s < 0.5 ? 0.25 : Math.min(1, 0.25 + (s - 0.5) * 3));

export function plan(slots: readonly Slot[], p: Play) {
  const t = p.age ?? p.phase * p.loopSeconds;
  const primary = new Map<number, number>();
  slots.forEach((s, i) => {
    if (!primary.has(s.item)) primary.set(s.item, i);
  });
  // letters are read top row first, left to right, and tune in in that order
  const lettered = slots.map((s, i) => ({ s, i })).filter(({ s }) => s.letter && !s.stacked).sort((a, b) => b.s.row - a.s.row || a.s.x - b.s.x);
  const until = p.letters >= 1 ? Infinity : p.letters * p.loopSeconds;
  const switchAt = (order: number) => until + order * 0.11 + ((order * 7) % 3) * 0.04;
  const order = new Map(lettered.map(({ i }, k) => [i, k]));
  const rolls = Math.max(1, Math.round(p.loopSeconds * 0.23));
  const zapSlots = Math.max(1, Math.round(p.loopSeconds / 2.6));
  const zapAt = Math.floor(p.phase * zapSlots) % zapSlots;
  const zapSet = zapAt > 0 && fract(p.phase * zapSlots) < 0.7 ? (zapAt * 13) % Math.max(1, slots.length) : -1;

  const of = (item: number, k: number) => {
    const { from, count } = picturesOf(item, p);
    return p.assets ? mod(from + mod(k, count), p.assets) : mod(item + k, 3);
  };
  const sets = slots.map((slot, i): Showing => {
    const { count } = picturesOf(slot.item, p);
    // a second set of the same project starts on another of its pictures
    const base = primary.get(slot.item) === i ? 0 : (1 + i) % count;
    // a step changes the channel a quarter of the way on, in a burst of snow: whole and half positions, where a page rests, are clean
    let k = base + Math.floor(p.position + 0.75);
    let tear = Math.max(0, 1 - Math.abs(fract(p.position) - 0.25) / 0.15);
    if (p.cut > 0 && count > 1) {
      const period = p.cut * (1 + ((i * 29) % 50) / 100);
      // a whole number of rounds through its pictures per loop
      const cuts = count * Math.max(1, Math.round(p.loopSeconds / (period * count)));
      // (never right at a cut as the loop starts)
      const at = p.phase * cuts + 0.2 + 0.75 * fract(i * 0.618);
      k += Math.floor(at);
      tear = Math.max(tear, tearAfter((fract(at) * p.loopSeconds) / cuts));
    }
    const o = order.get(i);
    const on = o !== undefined && p.letters > 0 && t < switchAt(o);
    if (o !== undefined && p.letters > 0 && !on) tear = Math.max(tear, tearAfter(t - switchAt(o)));
    const color = o === undefined ? '' : LETTER_COLORS[o % LETTER_COLORS.length];
    return {
      index: of(slot.item, k),
      before: of(slot.item, k - 1),
      next: of(slot.item, k + 1),
      tear: on ? 0 : tear,
      roll: slot.roll ? fract(0.3 + p.phase * rolls) : 0,
      letter: on ? { color } : null,
      light: on ? lightColor(rgb(color), 0.62) : null,
      zap: i === zapSet,
    };
  });
  const allGone = lettered.length && p.letters > 0 ? switchAt(lettered.length - 1) : null;
  const dips = Math.sin(p.phase * Math.PI * 2 * Math.round(p.loopSeconds * 5.9)) > 0.995 ? 0.88 : 1;
  const signLit = allGone === null ? dips : signFlicker(t - allGone) * (t - allGone > 1 ? dips : 1);
  return { sets, primary, signLit, of };
}
