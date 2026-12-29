/**
 * What the UI gives plugin packs (`api.react`, `api.ui`, `api.editor()`): the app's own React, a small kit of the components panels already
 * use, and the editor as a short list of actions. Set once at start-up (boot.ts); the editor is filled in when it exists (Root.tsx).
 */
import * as React from 'react';
import type { Io } from '../../io/api';
import type { PluginEditor } from '../../io/plugin-host';
import { NumberField } from '../components/NumberField';
import { CheckField, SelectField } from '../components/fields';
import { useEd } from '../store/context';
import type { Editor } from '../store/editor';
import { viewportStore } from '../responsive/viewport';
import { Preview } from './Preview';
import { DisplayStart, ScreenJoin } from './outputs';

let current: Editor | null = null;
export function setPluginEditor(ed: Editor | null): void {
  current = ed;
}

/** The editor, cut down to what a pack may use. Every change inside `batch` is one undo step. */
export function makePluginEditor(ed: Editor): PluginEditor {
  const batch = <T,>(fn: () => T): T => ed.asOneStep(fn);
  return {
    // never wires by itself: the editor would insert a node added while one node is selected into that node's chain (a hidden connection)
    addNodeAt: (type, at, params) => {
      if (ed.state.selection.length) ed.select([]);
      return ed.addNodeAt(type, at, undefined, params);
    },
    connect: (from, to) => ed.connect(from, to),
    disconnect: (edgeId) => ed.disconnect(edgeId),
    setParam: (nodeId, key, value) => ed.setParam(nodeId, key, value),
    setParams: (nodeId, patch) => ed.setParams(nodeId, patch),
    setParamQuiet: (nodeId, key, value) => ed.setParamQuiet(nodeId, key, value),
    importFiles: async (files) => (await ed.io.library.add(files)).map((a) => ({ id: a.id, name: a.name, kind: a.kind })),
    select: (ids) => ed.select(ids),
    batch,
    undo: () => ed.undo(),
    toast: (text, kind = 'info') => ed.toast(text, kind),
    read: () => {
      const l = ed.level;
      return {
        nodes: l.nodes.map((n) => ({ id: n.id, type: n.type, label: n.label, x: n.x, y: n.y, params: structuredClone(n.params) })),
        edges: l.edges.map((e) => ({ id: e.id, from: { ...e.from }, to: { ...e.to } })),
        selection: [...ed.state.selection],
      };
    },
    stateOf: (nodeId) => ed.liveStateOf(nodeId),
    workMode: () => ed.state.graph.project.workMode,
    setWorkMode: (mode) => ed.setProject({ workMode: mode }),
    playing: () => !!ed.io.player.getState().playing,
    setPlaying: (on) => {
      if (on) {
        void ed.io.player.enableAudio?.();
        ed.io.player.play();
      } else ed.io.player.pause();
    },
    subscribe: (fn) => ed.store.subscribe(fn),
  };
}

/* ---------------------------------------------------------------- the small kit (`api.ui`) */

type Kids = { children?: React.ReactNode };

/** A button (40 px tall on a phone). `primary` is the one main action of a screen. */
function Button({ children, onClick, primary, disabled, title }: Kids & { onClick?: () => void; primary?: boolean; disabled?: boolean; title?: string }) {
  return <button type="button" className={`rs-btn${primary ? ' rs-btn--primary' : ''}`} disabled={disabled} title={title} onClick={onClick}>{children}</button>;
}
function Toggle({ value, onChange, label, title }: { value: boolean; onChange: (v: boolean) => void; label?: string; title?: string }) {
  return <CheckField value={value} onChange={onChange} label={label} title={title} />;
}
function Slider(p: { value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; label?: string; unit?: string; integer?: boolean }) {
  return <NumberField large {...p} />;
}
function Select({ value, options, onChange, label }: { value: string; options: readonly { value: string; label: string }[]; onChange: (v: string) => void; label?: string }) {
  return <SelectField large value={value} options={options} onChange={onChange} label={label} />;
}
function Section({ title, children }: Kids & { title?: string }) {
  return <div className="rs-insp__sec">{title && <div className="rs-caps">{title}</div>}{children}</div>;
}
function Hint({ children }: Kids) {
  return <p className="rs-insp__hint">{children}</p>;
}
/** The graph level now shown, as plain data (nodes, wires, selection); the component re-renders when it changes. */
function useGraph() {
  const level = useEd((s) => s.level);
  const selection = useEd((s) => s.selection);
  return React.useMemo(() => ({
    nodes: level.nodes.map((n) => ({ id: n.id, type: n.type, label: n.label, x: n.x, y: n.y, params: n.params })),
    edges: level.edges.map((e) => ({ id: e.id, from: e.from, to: e.to })),
    selection,
  }), [level, selection]);
}

export const PLUGIN_UI_KIT = { Button, Toggle, Slider, Select, Section, Hint, useGraph, Preview, DisplayStart, ScreenJoin };

/** Hand the runtime to the plugin manager (call before `restore`). */
export function installPluginRuntime(io: Io): void {
  io.plugins.setRuntime({
    react: React,
    ui: PLUGIN_UI_KIT,
    isPhone: () => viewportStore.snapshot().cls === 'phone',
    editor: () => {
      if (!current) throw new Error('The editor is not ready yet.');
      return makePluginEditor(current);
    },
  });
}
