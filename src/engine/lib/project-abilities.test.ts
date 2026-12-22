import { describe, expect, it } from 'vitest';
import { Registry } from '../define';
import { registerBuiltins } from '../nodes';
import { createGraph } from '../graph';
import type { GraphDoc, NodeInstance } from '../types';
import { MADE_FOR_VALUES, abilitiesLine, abilitiesOf, abilitiesWithChoice, effectiveWorkMode, hasAnyAbility, hasLiveRowOff, liveNoteApplies, madeForNote } from './project-abilities';

const registry = new Registry();
registerBuiltins(registry);

const node = (type: string, params: Record<string, unknown> = {}, id = type): NodeInstance => ({ id, type, x: 0, y: 0, params });
const doc = (nodes: NodeInstance[], extra: Partial<GraphDoc> = {}): GraphDoc => ({ ...createGraph('t'), nodes, ...extra });

describe('abilitiesOf', () => {
  it('an empty project can do nothing yet', () => {
    const a = abilitiesOf(doc([]), registry);
    expect(a).toEqual({ live: false, file: false, game: false });
    expect(hasAnyAbility(a)).toBe(false);
    expect(abilitiesLine(a)).toMatch(/Nothing yet/);
  });
  it('an Output that saves a file makes a file', () => {
    expect(abilitiesOf(doc([node('image-out')]), registry)).toEqual({ live: false, file: true, game: false });
  });
  it('an Output with its own save row off and no extra row makes nothing', () => {
    expect(abilitiesOf(doc([node('image-out', { enabled: false })]), registry).file).toBe(false);
  });
  it('an extra file row that is on makes a file, one that is off does not', () => {
    const on = abilitiesOf(doc([node('image-out', { enabled: false, sendTo: [{ id: 'd1', kind: 'video', on: true }] })]), registry);
    expect(on.file).toBe(true);
    const off = abilitiesOf(doc([node('image-out', { enabled: false, sendTo: [{ id: 'd1', kind: 'video', on: false }] })]), registry);
    expect(off.file).toBe(false);
  });
  it('a live row that is on makes the project go live; a switched-off one does not', () => {
    expect(abilitiesOf(doc([node('image-out', { enabled: false, sendTo: [{ id: 'd1', kind: 'stream', on: true }] })]), registry)).toEqual({ live: true, file: false, game: false });
    expect(abilitiesOf(doc([node('image-out', { enabled: false, sendTo: [{ id: 'd1', kind: 'stream', on: false }] })]), registry).live).toBe(false);
  });
  it('a Recorder counts as making a file', () => {
    expect(abilitiesOf(doc([node('recorder')]), registry).file).toBe(true);
  });
  it('a game is a game by kind, or by a play node on the graph', () => {
    expect(abilitiesOf(doc([], { kind: 'game' }), registry).game).toBe(true);
    expect(abilitiesOf(doc([node('game-controller')]), registry).game).toBe(true);
    expect(abilitiesOf(doc([node('drive')]), registry).game).toBe(true);
    expect(abilitiesOf(doc([node('image-out'), node('merge')]), registry).game).toBe(false);
  });
  it('looks inside groups', () => {
    const inner = doc([node('image-out')]);
    const g = node('group', { kind: 'group', nodes: inner.nodes, edges: [] });
    expect(abilitiesOf(doc([g]), registry).file).toBe(true);
  });
});

describe('effectiveWorkMode', () => {
  it('an explicit choice wins, even against the outputs', () => {
    const d = doc([node('image-out')]);
    d.project = { ...d.project, workMode: 'live' };
    expect(effectiveWorkMode(d, registry)).toBe('live');
    d.project = { ...d.project, workMode: 'render' };
    expect(effectiveWorkMode(doc([node('image-out', { enabled: false, sendTo: [{ id: 'd1', kind: 'stream', on: true }] })], { project: d.project }), registry)).toBe('render');
  });
  it('without a choice: live only is live, everything else is undefined', () => {
    expect(effectiveWorkMode(doc([node('image-out')]), registry)).toBeUndefined();
    expect(effectiveWorkMode(doc([node('image-out', { enabled: false, sendTo: [{ id: 'a', kind: 'stream', on: true }] })]), registry)).toBe('live');
    expect(effectiveWorkMode(doc([node('image-out', { sendTo: [{ id: 'a', kind: 'stream', on: true }] })]), registry)).toBeUndefined();
    expect(effectiveWorkMode(doc([]), registry)).toBeUndefined();
  });
});

describe('abilitiesWithChoice', () => {
  it('a project set to live by hand counts as going live', () => {
    const d = doc([node('image-out')]);
    d.project = { ...d.project, workMode: 'live' };
    expect(abilitiesWithChoice(d, registry)).toEqual({ live: true, file: true, game: false });
  });
  it('no allowance any more: a file-only project is not live, one set to render is a file', () => {
    expect(abilitiesWithChoice(doc([node('image-out')]), registry)).toEqual({ live: false, file: true, game: false });
    const r = doc([node('image-out', { enabled: false })]);
    r.project = { ...r.project, workMode: 'render' };
    expect(abilitiesWithChoice(r, registry)).toEqual({ live: false, file: true, game: false });
  });
  it('a Go live or Virtual camera row (on) makes the project live', () => {
    expect(abilitiesOf(doc([node('image-out', { sendTo: [{ id: 'd1', kind: 'camera', on: true }] })]), registry)).toEqual({ live: true, file: true, game: false });
  });
});

describe('the live "Made for" note applies only when asked for', () => {
  it('not for a plain project (the new Output saves a file by default)', () => {
    expect(liveNoteApplies(doc([node('image-out')]))).toBe(false);
  });
  it('for a project set to render, or with a live row switched off', () => {
    const r = doc([node('image-out')]);
    r.project = { ...r.project, workMode: 'render' };
    expect(liveNoteApplies(r)).toBe(true);
    const off = doc([node('image-out', { sendTo: [{ id: 'd1', kind: 'stream', on: false }] })]);
    expect(hasLiveRowOff(off)).toBe(true);
    expect(liveNoteApplies(off)).toBe(true);
    expect(liveNoteApplies(doc([node('image-out', { sendTo: [{ id: 'd1', kind: 'stream', on: true }] })]))).toBe(false);
  });
});

describe('madeForNote', () => {
  const file = { live: false, file: true, game: false };
  it('shows when the project can do things but not what the node is made for', () => {
    expect(madeForNote(['live'], file)).toBe('Made for live shows. This project only makes a file.');
    expect(madeForNote(['game'], file)).toBe('Made for games. Add a game controller to play.');
    expect(madeForNote(['file'], { live: true, file: false, game: false })).toBe('Made for making a file. This project only goes live.');
  });
  it('is hidden in an empty project, when it matches, and for nodes with no madeFor', () => {
    expect(madeForNote(['live'], { live: false, file: false, game: false })).toBeNull();
    expect(madeForNote(['live'], { live: true, file: true, game: false })).toBeNull();
    expect(madeForNote(['live', 'game'], { live: false, file: false, game: true })).toBeNull();
    expect(madeForNote(undefined, file)).toBeNull();
    expect(madeForNote([], file)).toBeNull();
  });
});

describe('madeFor on the built-in nodes', () => {
  const tagged = registry.list().filter((d) => d.madeFor);
  it('only uses known values', () => {
    for (const d of tagged) for (const m of d.madeFor!) expect(MADE_FOR_VALUES, d.id).toContain(m);
  });
  it('tags the live-only sources and the game nodes', () => {
    for (const id of ['screen-in', 'webpage-in', 'camera-in', 'url-in']) expect(registry.get(id)?.madeFor, id).toEqual(['live']);
    for (const id of ['game-controller', 'drive', 'platformer', 'pickups', 'score-text']) expect(registry.get(id)?.madeFor, id).toEqual(['game']);
    expect(registry.get('last-frame')?.madeFor).toBeUndefined();
    expect(registry.get('merge')?.madeFor).toBeUndefined();
  });
  it('every game-category node is tagged for games, except the generic Delay one frame', () => {
    for (const d of registry.list().filter((x) => x.category === 'game' && x.id !== 'last-frame')) expect(d.madeFor, d.id).toEqual(['game']);
  });
});
