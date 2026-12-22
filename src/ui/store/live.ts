/**
 * The live-performance helpers of the app in one place per `Io`: MIDI learn, the output window and the small UI state that opens their menus.
 */
import type { Io } from '../../io/api';
import type { Editor } from './editor';
import { createStore, type Store } from './createStore';
import { MidiController } from './midi';
import { OutputController } from './output';
import { WallDisplays } from './wallDisplays';
import { StreamController } from './stream';
import { RecorderController } from './recorder';
import { StopMotionController } from './stopMotion';
import { WorldArVideoController } from './worldArVideo';
import { hasDisplayRowOn } from '../../engine/lib/output-destinations';
import { addFader, hasFader, removeFader, removeFaderOf } from '../../engine/lib/viewer-faders';
import { addNode } from '../../engine/graph';
import type { MenuItem } from '../components/Menu';
import { REACT_FEATURES, reactPatch, reactionOf, soundSources, stopReacting, type ReactFeature, type SoundSource } from './react';

export interface LiveUi {
  /** Where the output window menu is open (viewer button), or null. */
  outputMenu: { x: number; y: number } | null;
  /** A right-clicked setting: shows the context menu. */
  paramMenu: { x: number; y: number; node: string; param: string } | null;
  /** Several sounds in the project: ask which one the music is. */
  soundChooser: { node: string; param: string; feature: ReactFeature; sources: SoundSource[] } | null;
}

export class Live {
  readonly midi: MidiController;
  readonly output: OutputController;
  /** Wired displays of Screen Wall nodes: windows on screens plugged into this computer. */
  readonly wall: WallDisplays;
  /** Go live (desktop app): the output with its sound to a streaming service. */
  readonly stream: StreamController;
  /** The Recorder node's Record button. */
  readonly recorder: RecorderController;
  /** The Stop Motion node's Take picture, snippets and Auto shoot. */
  readonly stopMotion: StopMotionController;
  /** World AR Camera: Save as video. */
  readonly worldArVideo: WorldArVideoController;
  readonly ui: Store<LiveUi> = createStore<LiveUi>({ outputMenu: null, paramMenu: null, soundChooser: null });

  constructor(
    readonly ed: Editor,
    readonly io: Io,
  ) {
    this.midi = new MidiController(ed, io);
    this.output = new OutputController((m, k) => ed.toast(m, k), io.player, () => ed.state.graph.nodes.filter((n) => n.type === 'image-out' && hasDisplayRowOn(n.params)).map((n) => n.id));
    this.wall = new WallDisplays(ed, io, this.output);
    // a window follows its row: deleting the Output or switching its Display row off closes the window (and releases its feed)
    ed.store.subscribe(() => this.output.reconcile());
    this.stream = new StreamController(io.stream, (m, k) => ed.toast(m, k), undefined, io.player);
    this.recorder = new RecorderController(ed, io);
    this.stopMotion = new StopMotionController(ed, io);
    this.worldArVideo = new WorldArVideoController(ed, io, () => (this.recorder.store.get().phase === 'idle' ? null : 'A recording is in progress. Try again when it has finished.'));
  }

  /** "React to sound" on a number setting: one undo step. Asks which sound when the project has several. */
  react(node: string, param: string, feature: ReactFeature, source?: SoundSource): void {
    const sources = soundSources(this.ed.state.level, this.io.registry);
    if (!sources.length) {
      // no sound yet: add a Microphone left of the setting's node and use it, all in one undo step
      let mic = '';
      this.ed.editLevel((g) => {
        const t = g.nodes.find((n) => n.id === node);
        if (!t) return g;
        const made = addNode(g, this.io.registry, 'microphone', { x: t.x - 840, y: t.y }, {});
        mic = made.node.id;
        return reactPatch(made.graph, this.io.registry, { node, param, feature, source: { node: mic, port: 'tap' } }).graph;
      });
      if (mic) this.ed.toast('Added a Microphone: switch it on to hear it. Or wire your own sound into the Beat Detector.', 'ok');
      return;
    }
    const chosen = source ?? (sources.length === 1 ? sources[0] : undefined);
    if (!chosen) {
      this.ui.set((s) => ({ ...s, soundChooser: { node, param, feature, sources } }));
      return;
    }
    this.ui.set((s) => ({ ...s, soundChooser: null }));
    const label = REACT_FEATURES.find((f) => f.id === feature)?.label ?? feature;
    this.ed.editLevel((g) => reactPatch(g, this.io.registry, { node, param, feature, source: { node: chosen.node, port: chosen.port } }).graph);
    this.ed.toast(`Now reacting to ${label.toLowerCase()} of ${chosen.label}. Edit the Remap node to change how far it goes.`, 'ok');
  }

  stopReacting(node: string, param: string): void {
    this.ed.editLevel((g) => stopReacting(g, this.io.registry, node, param));
  }

  /** Show a number setting as a fader on the viewer (or take it off again). One undo step. */
  showFader(node: string, param: string, on = true): void {
    this.ed.edit((g) => (on ? addFader(g, node, param) : removeFaderOf(g, node, param)));
  }

  removeFader(id: string): void {
    this.ed.edit((g) => removeFader(g, id));
  }

  hasFader(node: string, param: string): boolean {
    return hasFader(this.ed.state.graph, node, param);
  }

  isReacting(node: string, param: string): boolean {
    return !!reactionOf(this.ed.state.level, node, param);
  }
}

const lives = new WeakMap<Io, Live>();

export function getLive(app: { ed: Editor; io: Io }): Live {
  let l = lives.get(app.io);
  if (!l) lives.set(app.io, (l = new Live(app.ed, app.io)));
  return l;
}

/** "Audio Reactive" submenu items for one number setting (shared by the setting's More menu everywhere). Empty for other settings. */
export function reactItems(live: Live, node: string, param: string): MenuItem[] {
  const def = live.midi.paramDef(node, param);
  if (!def || def.type !== 'number') return [];
  const level = live.ed.state.level;
  const wired = level.edges.some((e) => e.to.node === node && e.to.port === param);
  const reacting = reactionOf(level, node, param);
  const items: MenuItem[] = REACT_FEATURES.map((f) => ({
    label: f.label,
    checked: reacting?.feature === f.id,
    onClick: () => live.react(node, param, f.id),
    disabled: wired && !reacting,
    reason: wired && !reacting ? 'A wire drives this: take the wire out first' : undefined,
  }));
  if (reacting) items.push({ sep: true }, { label: 'Stop reacting', onClick: () => live.stopReacting(node, param) });
  return items;
}
