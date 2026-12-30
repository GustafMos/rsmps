/**
 * The right-click / long-press menu of one setting (a row in the inspector or on a node): the same items wherever the setting is shown.
 */
import type { MenuItem } from '../components/Menu';
import type { ParamDef } from '../../engine/types';
import { paramSocketType } from '../../engine/define';
import { defOf } from '../../engine/group';
import { findKeying, keyKindOf } from '../lib/keying';
import { effectivePins } from '../lib/layout';
import { setPin } from '../store/nodeView';
import type { AppCtx } from '../store/context';
import { getLive, reactItems } from '../store/live';
import { reactionOf } from '../store/react';
import { openHelp } from '../help/openHelp';
import { canGiveOwnLoop } from '../../engine/lib/boolean-setup';
import { rateSwitch } from '../lib/rateSwitch';

/** Settings whose default is a plain setting, so "back to the default" is safe to offer (files, drawn data and code are work, not a setting). */
export function canResetSetting(p: ParamDef): boolean {
  return p.type !== 'assets' && p.type !== 'json' && !(p.type === 'string' && (p.kind === 'code' || p.multiline));
}

/** The last copied setting value (inside the app, so Paste value works without the browser asking for the clipboard). */
let valueClip: { type: string; json: string } | null = null;
export const hasCopiedValue = (): boolean => valueClip !== null;
export function copiedValueFor(type: string): unknown | undefined {
  return valueClip && valueClip.type === type ? JSON.parse(valueClip.json) : undefined;
}
export function copyValue(type: string, value: unknown): void {
  valueClip = { type, json: JSON.stringify(value ?? null) };
  try {
    void navigator.clipboard?.writeText(typeof value === 'string' ? value : JSON.stringify(value));
  } catch {
    /* the in-app copy still works */
  }
}

export interface SettingMenuOpts {
  /** Where the menu is opening, used to place the node picker for "Wire a node into this…". */
  at: { x: number; y: number };
  /** Leave out "Show on the node" (the setting is already on a node and the node menu has its own). */
  nodeFace?: boolean;
}

export function settingItems(app: AppCtx, nodeId: string, key: string, o: SettingMenuOpts): MenuItem[] {
  const { ed, graphCtl } = app;
  const node = ed.level.nodes.find((n) => n.id === nodeId);
  const def = node ? defOf(ed.registry, node) : undefined;
  const p = def?.params[key] as ParamDef | undefined;
  if (!node || !def || !p) return [];
  const label = p.label ?? key;
  const wire = ed.level.edges.find((e) => e.to.node === nodeId && e.to.port === key);
  const keying = keyKindOf(def.id, p) ? findKeying(ed.level, nodeId, key) : null;
  const keyKind = keyKindOf(def.id, p);
  const value = node.params[key] ?? p.absent ?? p.default;
  const changed = JSON.stringify(value) !== JSON.stringify(p.default);
  const sock = paramSocketType(def, key);
  const pins = effectivePins(def, node);
  const pinned = pins.includes(key);
  const items: MenuItem[] = [];
  items.push({
    label: 'Reset to default',
    icon: 'undo',
    onClick: () => ed.setParam(nodeId, key, p.default),
    disabled: !canResetSetting(p) || !changed || !!wire || !!keying,
    reason: wire ? 'A wire drives this' : keying ? 'It is animated with keys' : !canResetSetting(p) ? 'This holds your own work, so it is not reset' : !changed ? 'Already the default' : undefined,
  });
  if (keyKind) {
    if (keying) items.push({ label: 'Add a key here', icon: 'diamond', onClick: () => void ed.keySetting(nodeId, key) }, { label: 'Stop animating (remove the keys)', icon: 'close', onClick: () => ed.unkeySetting(nodeId, key) });
    else items.push({ label: 'Animate: add a key here', icon: 'diamond', onClick: () => void ed.keySetting(nodeId, key), disabled: !!wire, reason: wire ? 'A wire drives this: take the wire out first' : undefined });
  }
  if (p.type === 'number') {
    const sub = reactItems(getLive(app), nodeId, key);
    if (sub.length) items.push({ label: reactionOf(ed.level, nodeId, key) ? 'Audio Reactive: change' : 'Audio Reactive', icon: 'audio', items: sub, page: true });
  }
  items.push({ sep: true });
  items.push({
    label: 'Copy value',
    icon: 'copy',
    onClick: () => copyValue(p.type, value),
  });
  const pasted = copiedValueFor(p.type);
  items.push({
    label: 'Paste value',
    icon: 'copy',
    onClick: () => ed.setParam(nodeId, key, copiedValueFor(p.type)),
    disabled: pasted === undefined || !!wire || !!keying,
    reason: wire || keying ? 'Something else is driving this' : pasted === undefined ? (hasCopiedValue() ? 'The copied value is a different kind of setting' : 'Copy a value first') : undefined,
  });
  items.push({ sep: true });
  if (wire) {
    items.push({ label: 'Take the wire out', icon: 'close', onClick: () => ed.disconnect(wire.id) });
  } else if (sock) {
    items.push({
      label: 'Wire a node into this…',
      icon: 'plug',
      onClick: () => ed.openAddMenu({ clientX: o.at.x, clientY: o.at.y, world: graphCtl.toWorld(o.at.x, o.at.y), link: { side: 'in', node: nodeId, port: key, type: sock } }),
    });
  }
  if (!o.nodeFace) {
    items.push({ label: pinned ? 'Hide from the node' : 'Show on the node', icon: 'pin', onClick: () => setPin(ed, nodeId, key, !pinned, pins) });
  }
  const rate = rateSwitch(def, node, key, () => ed.level.project);
  if (rate) {
    const meaning = wire || keying ? 'Only changes what the driving number means' : undefined;
    for (const second of [false, true]) {
      items.push({
        label: second ? 'Per second' : 'Per loop',
        checked: rate.perSecond === second,
        reason: meaning,
        onClick: () => {
          const patch = rate.patch(second);
          if (patch) ed.setParams(nodeId, patch, `rate:${nodeId}:${key}:${second}`);
        },
      });
    }
  }
  if (p.type === 'number' && p.unit === 'cycles' && canGiveOwnLoop(ed.registry, node)) {
    items.push({ label: 'Give it its own loop', icon: 'loop', onClick: () => ed.giveOwnLoop(nodeId) });
  }
  items.push({ label: `What's this? (${label})`, icon: 'help', onClick: () => openHelp({ kind: 'setting', type: node.type, param: key }) });
  return items;
}
