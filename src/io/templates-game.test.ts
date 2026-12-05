import { describe, expect, it } from 'vitest';
import { Registry } from '../engine/define';
import { registerBuiltins } from '../engine/nodes';
import { connectError, validateGraph } from '../engine/graph';
import { TEMPLATES, TEMPLATE_GROUPS, burrowGraph, starterGameGraph, swarmNightGraph, templateGraph, trippyKartGraph, walkTerrainGraph } from './templates';
import { combineControls, controlsFromKeys, controlsFromPad, controlsFromStick, readGameControl, setGameControls, clearGameControls } from './game-input';

describe('starter game graph', () => {
  const registry = new Registry();
  registerBuiltins(registry);
  const g = starterGameGraph();
  it('uses real nodes, valid wires, 60 fps and no loop', () => {
    for (const n of g.nodes) expect(registry.get(n.type), n.type).toBeTruthy();
    expect(validateGraph(g, registry)).toEqual([]);
    expect(g.project.fps).toBe(60);
    expect(g.project.loop).toBe(false);
    const wired = (a: string, ap: string, b: string, bp: string) => g.edges.some((e) => e.from.node === a && e.from.port === ap && e.to.node === b && e.to.port === bp);
    expect(wired('road', 'track', 'drive', 'track')).toBe(true);
    expect(wired('road', 'track', 'laps', 'track')).toBe(true);
    expect(wired('drive', 'motion', 'laps', 'motion')).toBe(true);
    expect(wired('laps', 'finished', 'stopLate', 'value')).toBe(true);
    expect(wired('stopLate', 'value', 'drive', 'stop')).toBe(true);
    expect(g.nodes.find((n) => n.id === 'drive')?.params?.stopAfterLaps).toBe(0);
    expect(wired('road', 'track', 'roadView', 'track')).toBe(true);
    expect(wired('cam', 'camera', 'roadView', 'camera')).toBe(true);
    expect(wired('road', 'track', 'gems', 'track')).toBe(true);
    expect(wired('drive', 'motion', 'gems', 'motion')).toBe(true);
    expect(wired('cam', 'camera', 'gems', 'camera')).toBe(true);
    expect(wired('gems', 'collected', 'score', 'c')).toBe(true);
    expect(wired('laps', 'lap', 'score', 'a')).toBe(true);
    expect(g.nodes.find((n) => n.id === 'score')?.params?.b).toBe(g.nodes.find((n) => n.id === 'laps')?.params?.laps);
    expect(g.edges.some((e) => e.from.node === 'score' && e.to.node === 'hud' && e.to.port === 'foreground')).toBe(true);
    expect(g.edges.some((e) => e.from.node === 'drive' && e.to.node === 'car' && e.to.port === 'xform@motion')).toBe(true);
  });
});

describe('Trippy Kart template', () => {
  const registry = new Registry();
  registerBuiltins(registry);
  const t = TEMPLATES.find((x) => x.id === 'trippy-kart')!;
  const g = templateGraph(t);
  it('is a Games template that opens as a game tab', () => {
    expect(t.title).toBe('Trippy Kart');
    expect(t.kind).toBe('game');
    expect(t.group).toBe('Games');
    expect(TEMPLATE_GROUPS).toContain('Games');
    expect(TEMPLATES.filter((x) => !['trippy-kart', 'burrow', 'swarm-night', 'walk-the-hills'].includes(x.id)).every((x) => x.kind === undefined)).toBe(true);
    for (const id of t.requires) expect(registry.get(id), id).toBeTruthy();
  });
  it('uses real nodes with valid wires, 3 laps, 16 gems and a Finished message wired to Finished', () => {
    for (const n of g.nodes) expect(registry.get(n.type), n.type).toBeTruthy();
    expect(validateGraph(g, registry)).toEqual([]);
    expect(g.nodes.find((n) => n.id === 'laps')?.params?.laps).toBe(3);
    expect(g.nodes.find((n) => n.id === 'score')?.params?.b).toBe(3);
    expect(g.nodes.find((n) => n.id === 'gems')?.params?.count).toBe(16);
    expect(g.edges.some((e) => e.from.node === 'laps' && e.from.port === 'finished' && e.to.node === 'hud2' && e.to.port === 'opacity')).toBe(true);
    expect(g.edges.some((e) => e.from.node === 'road' && e.from.port === 'track' && e.to.node === 'drive')).toBe(true);
    expect(trippyKartGraph()).not.toBe(trippyKartGraph());
  });
});

describe('Walk the hills template', () => {
  const registry = new Registry();
  registerBuiltins(registry);
  const t = TEMPLATES.find((x) => x.id === 'walk-the-hills')!;
  const g = templateGraph(t);
  const wired = (a: string, ap: string, b: string, bp: string) => g.edges.some((e) => e.from.node === a && e.from.port === ap && e.to.node === b && e.to.port === bp);
  it('is a Games template that opens as a game tab', () => {
    expect(t.kind).toBe('game');
    expect(t.group).toBe('Games');
    for (const id of t.requires) expect(registry.get(id), id).toBeTruthy();
  });
  it('wires the controller to the Walker, the Walker to the character, the camera and the terrain drawing', () => {
    for (const n of g.nodes) expect(registry.get(n.type), n.type).toBeTruthy();
    expect(validateGraph(g, registry)).toEqual([]);
    expect(g.project.fps).toBe(60);
    expect(wired('ctl', 'steer', 'walker', 'turn')).toBe(true);
    expect(wired('ctl', 'gas', 'walker', 'forward')).toBe(true);
    expect(wired('ctl', 'a', 'walker', 'jump')).toBe(true);
    expect(wired('ctl', 'b', 'walker', 'run')).toBe(true);
    expect(wired('land', 'terrain', 'place', 'terrain')).toBe(true);
    expect(wired('place', 'terrain', 'walker', 'terrain')).toBe(true);
    expect(wired('place', 'terrain', 'view', 'terrain')).toBe(true);
    expect(wired('land', 'terrain', 'walker', 'terrain')).toBe(false);
    expect(wired('walker', 'motion', 'who', 'motion')).toBe(true);
    expect(wired('walker', 'motion', 'walk', 'motion')).toBe(true);
    expect(wired('walk', 'body', 'who', 'pose')).toBe(true);
    expect(wired('walker', 'position', 'cam', 'target@xyz')).toBe(true);
    expect(wired('walker', 'chase', 'cam', 'azimuth')).toBe(true);
    expect(wired('cam', 'camera', 'who', 'camera')).toBe(true);
    expect(wired('cam', 'camera', 'view', 'camera')).toBe(true);
  });
  it('is a big world: the Walker reads the land from what Terrain 3D draws, with no hand-typed size', () => {
    const w = g.nodes.find((n) => n.id === 'walker')!.params!;
    const v = g.nodes.find((n) => n.id === 'place')!.params!;
    expect(w.landWidth).toBeUndefined();
    expect(v.width as number).toBeGreaterThanOrEqual(200);
    expect(walkTerrainGraph()).not.toBe(walkTerrainGraph());
  });
});

describe('game input', () => {
  it('maps keys', () => {
    expect(controlsFromKeys(new Set(['arrowup', 'arrowright']))).toMatchObject({ steer: 1, gas: 1 });
    expect(controlsFromKeys(new Set(['a', 's', 'space', 'shift']))).toMatchObject({ steer: -1, gas: -1, a: 1, b: 1 });
    expect(controlsFromKeys(new Set(['a', 'd'])).steer).toBe(0);
  });
  it('maps a pad with a dead zone, triggers and buttons', () => {
    const btn = (n: number, on: Record<number, number>) => Array.from({ length: n }, (_, i) => ({ pressed: (on[i] ?? 0) > 0.5, value: on[i] ?? 0 }));
    const p = controlsFromPad({ axes: [0.05, 0, 0, 0], buttons: btn(16, { 7: 1, 1: 1 }) });
    expect(p).toMatchObject({ steer: 0, gas: 1, b: 1, a: 0 });
    expect(controlsFromPad({ axes: [-1, 0], buttons: btn(16, { 6: 0.5 }) })).toMatchObject({ steer: -1, gas: -0.5 });
    expect(controlsFromPad(null).gas).toBe(0);
  });
  it('the on-screen stick is clamped and up is positive', () => {
    expect(controlsFromStick(100, -100, 50)).toMatchObject({ steer: expect.closeTo(0.707, 2), gas: expect.closeTo(0.707, 2) });
    expect(controlsFromStick(0, 25, 50).gas).toBe(-0.5);
  });
  it('combining: largest magnitude wins, any button counts', () => {
    expect(combineControls([{ steer: 0.3, gas: -1 }, { steer: -0.8, gas: 0.5 }, { a: 1 }])).toMatchObject({ steer: -0.8, gas: -1, a: 1, b: 0, c: 0 });
  });
  it('reads 0 for every name when not playing', () => {
    setGameControls({ steer: 1, gas: 1, stickX: 0, stickY: 0, a: 1, b: 0, c: 0 });
    expect(readGameControl('steer')).toBe(1);
    clearGameControls();
    expect(readGameControl('steer')).toBe(0);
    expect(readGameControl('nope')).toBe(0);
  });
});

describe('Ragdoll fall template', () => {
  const registry = new Registry();
  registerBuiltins(registry);
  const t = TEMPLATES.find((x) => x.id === 'ragdoll-fall')!;
  it('is wired Ragdoll -> 3D Character -> Output with a left shoulder hit at 1 s', () => {
    const g = templateGraph(t);
    expect(t.group).toBe('3D');
    for (const n of g.nodes) expect(registry.get(n.type), n.type).toBeTruthy();
    expect(validateGraph(g, registry)).toEqual([]);
    expect(g.edges.some((e) => e.from.node === 'fall' && e.from.port === 'ragdoll' && e.to.node === 'who' && e.to.port === 'ragdoll')).toBe(true);
    expect(g.edges.some((e) => e.from.node === 'who' && e.to.node === 'out')).toBe(true);
    const p = g.nodes.find((n) => n.id === 'fall')!.params;
    expect(p).toMatchObject({ startAt: 1, hitOn: true, hitPart: 'leftShoulder' });
  });
});

describe('empty game graph', () => {
  it('is valid, with a Controller and a hint on screen', async () => {
    const { emptyGameGraph } = await import('./templates');
    const registry = new Registry();
    registerBuiltins(registry);
    const g = emptyGameGraph();
    expect(validateGraph(g, registry)).toEqual([]);
    expect(g.nodes.some((n) => n.type === 'game-controller')).toBe(true);
    expect(g.nodes.find((n) => n.type === 'score-text')?.params?.text).toContain('Controller');
  });
});

describe('Burrow template', () => {
  const registry = new Registry();
  registerBuiltins(registry);
  const t = TEMPLATES.find((x) => x.id === 'burrow')!;
  const g = templateGraph(t);
  const wired = (a: string, ap: string, b: string, bp: string) => g.edges.some((e) => e.from.node === a && e.from.port === ap && e.to.node === b && e.to.port === bp);
  it('is a Games template that opens as a game tab, with real nodes and valid wires at 60 fps', () => {
    expect(t.kind).toBe('game');
    expect(t.group).toBe('Games');
    for (const id of t.requires) expect(registry.get(id), id).toBeTruthy();
    for (const n of g.nodes) expect(registry.get(n.type), n.type).toBeTruthy();
    expect(validateGraph(g, registry)).toEqual([]);
    expect(g.project.fps).toBe(60);
    expect(g.project.loop).toBe(false);
  });
  it('wires the controls, closes the dig loop through From last frame and draws the world', () => {
    expect(wired('ctl', 'steer', 'hero', 'move')).toBe(true);
    expect(wired('ctl', 'a', 'hero', 'jump')).toBe(true);
    expect(wired('ctl', 'b', 'world', 'dig')).toBe(true);
    expect(wired('ctl', 'c', 'world', 'build')).toBe(true);
    expect(wired('world', 'blocks', 'hero', 'blocks')).toBe(true);
    expect(wired('hero', 'aim', 'aimLate', 'value')).toBe(true);
    expect(wired('aimLate', 'value', 'world', 'digAt')).toBe(true);
    expect(wired('aimLate', 'value', 'world', 'buildAt')).toBe(true);
    expect(g.nodes.find((n) => n.id === 'aimLate')?.params?.kind).toBe('vector');
    expect(wired('hero', 'position', 'view', 'player')).toBe(true);
    expect(wired('world', 'collected', 'score', 'a')).toBe(true);
    expect(burrowGraph()).not.toBe(burrowGraph());
  });
  it('a From last frame set to Position accepts a vector wire in the editor check', () => {
    expect(connectError(g, registry, { node: 'hero', port: 'aim' }, { node: 'aimLate', port: 'value' })).toBeNull();
    expect(connectError(g, registry, { node: 'world', port: 'blocks' }, { node: 'aimLate', port: 'value' })).not.toBeNull();
  });
});

describe('Swarm Night template', () => {
  const registry = new Registry();
  registerBuiltins(registry);
  const t = TEMPLATES.find((x) => x.id === 'swarm-night')!;
  const g = templateGraph(t);
  const wired = (a: string, ap: string, b: string, bp: string) => g.edges.some((e) => e.from.node === a && e.from.port === ap && e.to.node === b && e.to.port === bp);
  it('is a Games template that opens as a game tab, with real nodes and valid wires at 60 fps', () => {
    expect(t.kind).toBe('game');
    expect(t.group).toBe('Games');
    for (const id of t.requires) expect(registry.get(id), id).toBeTruthy();
    for (const n of g.nodes) expect(registry.get(n.type), n.type).toBeTruthy();
    expect(validateGraph(g, registry)).toEqual([]);
    expect(g.project.fps).toBe(60);
    expect(g.project.loop).toBe(false);
  });
  it('wires the hero, the swarm, the weapon (through From last frame as a Crowd), health and game over', () => {
    expect(wired('ctl', 'steer', 'hero', 'x')).toBe(true);
    expect(wired('ctl', 'gas', 'hero', 'y')).toBe(true);
    for (const to of [['horde', 'target'], ['atk', 'from'], ['gems', 'hero'], ['view', 'hero']]) expect(wired('hero', 'position', to[0], to[1])).toBe(true);
    expect(wired('horde', 'enemies', 'atk', 'enemies')).toBe(true);
    expect(wired('atk', 'hits', 'hitsLate', 'value')).toBe(true);
    expect(wired('hitsLate', 'value', 'horde', 'hits')).toBe(true);
    expect(g.nodes.find((n) => n.id === 'hitsLate')?.params?.kind).toBe('crowd');
    expect(wired('horde', 'touching', 'health', 'damage')).toBe(true);
    expect(wired('health', 'dead', 'deadLate', 'value')).toBe(true);
    for (const to of [['hero', 'slow'], ['horde', 'pause'], ['timer', 'stop']]) expect(wired('deadLate', 'value', to[0], to[1])).toBe(true);
    expect(wired('health', 'dead', 'hud4', 'opacity')).toBe(true);
    expect(wired('horde', 'fallen', 'gems', 'fallen')).toBe(true);
    expect(wired('gems', 'collected', 'atk', 'power')).toBe(true);
    expect(g.nodes.find((n) => n.id === 'score')?.params?.text).toBe('Wave {a}   Defeated {b}   Gems {c}');
    expect(swarmNightGraph()).not.toBe(swarmNightGraph());
  });
  it('the weapon loop needs the From last frame: wiring Hits straight into the Horde is refused', () => {
    expect(connectError(g, registry, { node: 'atk', port: 'hits' }, { node: 'horde', port: 'hits' })).toBe('That would create a loop');
    expect(connectError(g, registry, { node: 'atk', port: 'hits' }, { node: 'hitsLate', port: 'value' })).toBeNull();
    expect(connectError(g, registry, { node: 'horde', port: 'enemies' }, { node: 'hero', port: 'slow' })).not.toBeNull(); // a crowd is not a number
  });
});

describe('game node family', () => {
  const registry = new Registry();
  registerBuiltins(registry);
  it('every game node is in the game category, ids unchanged, and the template graphs still validate', () => {
    for (const id of ['game-controller', 'drive', 'lap-counter', 'race-track', 'track-view', 'pickups', 'score-text', 'platformer', 'block-world', 'blocks-view', 'last-frame', 'arena-walker', 'horde', 'auto-attack', 'health', 'gem-drops', 'game-timer', 'arena-view']) {
      expect(registry.get(id)?.category, id).toBe('game');
    }
    for (const g of [starterGameGraph(), trippyKartGraph(), burrowGraph(), swarmNightGraph()]) expect(validateGraph(g, registry)).toEqual([]);
  });
});
