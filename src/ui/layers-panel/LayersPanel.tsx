/**
 * The Layers panel: Stack Layers and its wires as a list, top layer first. It keeps no copy of the layers: every row comes from
 * engine/lib/layer-rows.ts and every change is one of its functions (or a plain graph edit), so it is one undo step.
 */
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { STACK_BLEND_MODES, type StackBlendMode } from '../../engine/lib/blend-modes';
import { addEffect, addLayer, addToGroup, arrangeRows, duplicateRow, groupRows, readRows, removeRow, removeRowMask, setRow, setRowMask, ungroup, ungroupError, type Added, type Row } from '../../engine/lib/layer-rows';
import { readLayers, setLayer, STACK_ID } from '../../engine/lib/stack-layers';
import type { GraphDoc } from '../../engine/types';
import { Icon } from '../components/Icon';
import { MenuButton, type MenuItem } from '../components/Menu';
import { SelectField } from '../components/fields';
import { NumberField } from '../components/NumberField';
import { Inspector } from '../inspector/Inspector';
import { useOwnerWin } from '../lib/ownerDoc';
import { useViewportClass } from '../responsive/viewport';
import { importFilesInto } from '../sidebar/pickImport';
import { useApp, useEd } from '../store/context';
import { drawTarget } from '../viewer/drawLogic';
import { setDraw } from '../viewer/drawStore';
import { ensureSeen, patchLayersUi, useLayersUi } from './layersStore';
import { EFFECTS, MASKS, SOURCES, dropAt, hasLayers, isEffectDef, moveKeys, nodeName, outerStack, pictureOutput, rowHolds, rowName, stackToShow, startLayers } from './model';
import { wantThumb } from './thumbs';
import './layers-panel.css';

/** The panel body, the same docked, popped out, in the tablet drawer and in the phone's sheet. */
export function LayersPanel({ onClose }: { onClose?: () => void }) {
  const app = useApp();
  const { ed } = app;
  const phone = useViewportClass() === 'phone';
  const graph = useEd((s) => s.level);
  const selection = useEd((s) => s.selection);
  const last = useLayersUi((s) => s.stack);
  const tapped = useLayersUi((s) => s.row);
  const stack = useMemo(() => stackToShow(graph, ed.registry, selection, last), [graph, ed, selection, last]);
  const rows = useMemo(() => (stack ? readRows(graph, ed.registry, stack) : []), [graph, ed, stack]);
  const [settings, setSettings] = useState(false);
  useEffect(() => {
    if (stack && stack !== last) patchLayersUi({ stack });
  }, [stack, last]);

  // the phone's look at one layer's settings, inside the sheet, the picture still above
  if (phone && settings && selection.length === 1) {
    return (
      <div className="rs-lp">
        <div className="rs-lp__head">
          <button className="rs-btn rs-btn--ghost" onClick={() => setSettings(false)}><Icon name="chevronLeft" size={16} /> Layers</button>
          <span className="rs-lp__title">{nodeName(graph, ed.registry, selection[0])}</span>
        </div>
        <div className="rs-lp__settings"><Inspector /></div>
      </div>
    );
  }
  const close = onClose && (
    <button className="rs-btn rs-btn--icon rs-btn--ghost" onClick={onClose} aria-label="Close Layers"><Icon name="close" size={16} /></button>
  );
  if (!stack) return <Empty close={close} />;

  const sel = selection.length === 1 ? selection[0] : null;
  const open = sel ? (rows.find((r) => r.key === tapped && rowHolds(r, sel)) ?? rows.find((r) => rowHolds(r, sel))) : undefined;
  const outer = outerStack(graph, ed.registry, stack);
  const goTo = (id: string) => {
    patchLayersUi({ stack: id, row: null });
    ed.select([id]);
  };
  const addButton = <AddLayer stack={stack} above={open?.key} />;
  return (
    <div className="rs-lp">
      <div className="rs-lp__head">
        {outer && (
          <button className="rs-btn rs-btn--ghost rs-lp__back" onClick={() => goTo(outer)} title="Back to the layers outside" aria-label={`Back to ${nodeName(graph, ed.registry, outer)}`}>
            <Icon name="chevronLeft" size={16} />
          </button>
        )}
        <span className="rs-lp__title">{nodeName(graph, ed.registry, stack)}</span>
        {!phone && addButton}
        {close}
      </div>
      <RowList stack={stack} rows={rows} open={open?.key} onSettings={phone ? () => setSettings(true) : undefined} onOpenStack={goTo} />
      {phone && <div className="rs-lp__foot">{addButton}</div>}
    </div>
  );
}

function Empty({ close }: { close: React.ReactNode }) {
  const app = useApp();
  const { ed } = app;
  const graph = useEd((s) => s.level);
  const selection = useEd((s) => s.selection);
  const source = selection.length === 1 ? graph.nodes.find((n) => n.id === selection[0]) : undefined;
  const from = pictureOutput(ed.registry, source) ? source : undefined;
  const start = () => {
    let id = '';
    ed.editLevel((g) => {
      const made = startLayers(g, ed.registry, from?.id ?? null);
      id = made.stack;
      return made.graph;
    });
    if (!id) return;
    patchLayersUi({ stack: id, row: null });
    ed.select([id]);
    ed.setViewed(ed.fullId(id));
  };
  return (
    <div className="rs-lp">
      {close && <div className="rs-lp__head"><span className="rs-lp__title" />{close}</div>}
      <div className="rs-lp__empty">
        <p>Layers stack pictures on top of each other.</p>
        <button className="rs-btn rs-btn--primary rs-lp__start" onClick={start}>{from ? `Start layers from ${nodeName(graph, ed.registry, from.id)}` : 'Start layers'}</button>
      </div>
    </div>
  );
}

/** A new Drawing is drawn on at once: the Pen, on a picture that shows it. */
function penOn({ ed }: ReturnType<typeof useApp>, stack: string): void {
  setDraw({ tool: 'pen' });
  if (!drawTarget(ed.level, ed.registry, ed.state.path, ed.state.selection, ed.state.viewedNodeId)?.on) ed.setViewed(ed.fullId(stack));
}

/** A new row, selected, and on screen in the viewer. */
function useAddRow(stack: string) {
  const app = useApp();
  const { ed } = app;
  return (make: (g: GraphDoc) => Added) => {
    let added: Added | undefined;
    ed.editLevel((g) => (added = make(g)).graph);
    if (!added) return;
    patchLayersUi({ row: added.key });
    ed.select([added.nodeId]);
    ensureSeen(app, stack);
  };
}

function AddLayer({ stack, above }: { stack: string; above?: string }) {
  const app = useApp();
  const { ed, io } = app;
  const add = useAddRow(stack);
  const win = useOwnerWin();
  const empty = !useEd((s) => hasLayers(s.level, stack));
  const size = () => ed.state.graph.project;
  const media = () => {
    const input = win.document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*,video/*';
    input.hidden = true;
    input.onchange = () => {
      const files = Array.from(input.files ?? []);
      input.remove();
      void importFilesInto(app, files, null, (assets) => {
        // (the layer is named after its file: several "Media In" rows would look alike)
        const label = assets.length ? io.library.assetInfo(assets[0])?.name.replace(/\.[^.]+$/, '') : undefined;
        if (assets.length) add((g) => addLayer(g, ed.registry, stack, 'media-in', { above, label, params: { assets: assets.slice(0, 1) } }));
      });
    };
    input.addEventListener('cancel', () => input.remove());
    win.document.body.appendChild(input);
    input.click();
  };
  const effect = (type: string, params?: Record<string, unknown>) => add((g) => addEffect(g, ed.registry, stack, type, { above, params }));
  const items: MenuItem[] = [
    { label: 'Picture or video…', icon: 'image', onClick: media },
    ...SOURCES.filter((s) => io.registry.get(s.type)).map((s): MenuItem => ({
      label: s.label,
      icon: 'plus',
      onClick: () => {
        add((g) => addLayer(g, ed.registry, stack, s.type, { above, params: s.params?.(size().width, size().height) }));
        if (s.type === 'draw') penOn(app, stack);
      },
    })),
    { sep: true },
    {
      label: 'Effect layer',
      icon: 'brush',
      page: true,
      disabled: empty,
      reason: 'Add a layer first: an effect changes what is below it',
      items: [
        ...EFFECTS.filter((e) => io.registry.get(e.type)).map((e): MenuItem => ({ label: e.label, onClick: () => effect(e.type, e.params?.(size().width, size().height)) })),
        { sep: true },
        {
          label: 'All effects…',
          icon: 'search',
          onClick: () => {
            const at = { clientX: Math.max(8, win.innerWidth / 2 - 260), clientY: 80, world: { x: 0, y: 0 } };
            ed.openAddMenu({ ...at, pick: { title: 'Effects for your layers', accepts: isEffectDef, onPick: (type) => effect(type) } });
          },
        },
      ],
    },
  ];
  return (
    <MenuButton className="rs-btn rs-btn--primary rs-lp__add" items={items} title="Add a layer above the selected one (or on top)">
      <Icon name="plus" size={14} /> Layer
    </MenuButton>
  );
}

function RowList({ stack, rows, open, onSettings, onOpenStack }: { stack: string; rows: Row[]; open?: string; onSettings?: () => void; onOpenStack: (id: string) => void }) {
  const { ed } = useApp();
  const list = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ key: string; slot: number } | null>(null);
  const cancel = useRef<(() => void) | null>(null);
  useEffect(() => () => cancel.current?.(), []);
  const shown = [...rows].reverse();
  const arrange = (keys: string[] | null) => keys && ed.editLevel((g) => arrangeRows(g, ed.registry, stack, keys));

  const grab = (key: string) => (e: ReactPointerEvent<HTMLButtonElement>) => {
    const box = list.current;
    if (!box || e.button > 0) return;
    e.preventDefault();
    const handle = e.currentTarget;
    const win = handle.ownerDocument.defaultView!;
    handle.setPointerCapture(e.pointerId);
    let now = dropAt(rows, key, shown.findIndex((r) => r.key === key));
    const move = (ev: PointerEvent) => {
      const frame = box.getBoundingClientRect();
      if (ev.clientY < frame.top + 24) box.scrollTop -= 12;
      else if (ev.clientY > frame.bottom - 24) box.scrollTop += 12;
      const slot = [...box.querySelectorAll('.rs-lp__row')].filter((el) => {
        const r = el.getBoundingClientRect();
        return ev.clientY > r.top + r.height / 2;
      }).length;
      now = dropAt(rows, key, slot);
      setDrag({ key, slot: now.slot });
    };
    const end = (drop: boolean) => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', stop);
      win.removeEventListener('keydown', esc, true);
      cancel.current = null;
      setDrag(null);
      if (drop) arrange(now.keys);
    };
    const up = () => end(true);
    const stop = () => end(false);
    const esc = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      ev.preventDefault();
      ev.stopPropagation();
      end(false);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', stop);
    win.addEventListener('keydown', esc, true);
    cancel.current = stop;
    setDrag({ key, slot: now.slot });
  };

  const line = <div key="line" className="rs-lp__drop" aria-hidden="true" />;
  return (
    <div className="rs-lp__list" ref={list}>
      {shown.length === 0 && <p className="rs-lp__hint">No layers yet. Add one with + Layer.</p>}
      {shown.flatMap((row, i) => [
        ...(drag?.slot === i ? [line] : []),
        <RowView key={row.key} stack={stack} rows={rows} row={row} open={row.key === open} dragged={drag?.key === row.key} onGrab={grab(row.key)} arrange={arrange} onSettings={onSettings} onOpenStack={onOpenStack} />,
      ])}
      {drag?.slot === shown.length && line}
    </div>
  );
}

function Thumb({ node, port }: { node: string; port?: string }) {
  const app = useApp();
  const win = useOwnerWin();
  const box = useRef<HTMLSpanElement>(null);
  const [seen, setSeen] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const category = useEd((s) => app.io.registry.get(s.level.nodes.find((n) => n.id === node)?.type ?? '')?.category);
  useEffect(() => {
    const Observer = (win as Window & typeof globalThis).IntersectionObserver;
    const io = new Observer((entries) => setSeen(entries[entries.length - 1].isIntersecting));
    io.observe(box.current!);
    return () => io.disconnect();
  }, [win]);
  useEffect(() => (seen ? wantThumb(app, node, setUrl, port) : undefined), [app, node, port, seen]);
  return (
    <span className="rs-lp__thumb" ref={box}>
      {url ? <img src={url} alt="" draggable={false} /> : <Icon name={category === 'input' ? 'image' : category === 'composite' ? 'stack' : 'brush'} size={18} />}
    </span>
  );
}

interface RowProps {
  stack: string;
  rows: Row[];
  row: Row;
  open: boolean;
  dragged: boolean;
  onGrab: (e: ReactPointerEvent<HTMLButtonElement>) => void;
  arrange: (keys: string[] | null) => void;
  onSettings?: () => void;
  onOpenStack: (id: string) => void;
}

function RowView({ stack, rows, row, open, dragged, onGrab, arrange, onSettings, onOpenStack }: RowProps) {
  const app = useApp();
  const { ed } = app;
  const graph = useEd((s) => s.level);
  const name = rowName(graph, ed.registry, row);
  const named = row.chain?.[0] ?? row.node;
  const group = row.kind === 'layer' && graph.nodes.find((n) => n.id === row.node)?.type === STACK_ID;
  const hidden = !!row.settings.hidden;
  const opacity = row.settings.opacity ?? 1;
  const host = graph.nodes.find((n) => n.id === row.stack);
  const upper = typeof host?.params.opacity === 'number' ? host.params.opacity : 1;
  const [renaming, setRenaming] = useState<string | null>(null);
  const select = () => {
    patchLayersUi({ row: row.key });
    ed.select([row.node]);
  };
  const rename = () => {
    const label = renaming?.trim();
    setRenaming(null);
    if (label === undefined || label === name) return;
    ed.editLevel((g) => ({ ...g, nodes: g.nodes.map((n) => (n.id === named ? { ...n, label: label || undefined } : n)) }));
  };
  const remove = (deleteNodes: boolean) => {
    ed.editLevel((g) => removeRow(g, ed.registry, stack, row.key, { deleteNodes }));
    ed.select([]);
  };
  const duplicate = () => {
    let added: Added | undefined;
    ed.editLevel((g) => (added = duplicateRow(g, ed.registry, stack, row.key)).graph);
    if (!added) return;
    patchLayersUi({ row: added.key });
    ed.select([added.nodeId]);
  };
  // the mask's node is selected (its handles or the brush are on the picture), with the stack still in the viewer
  const toMask = (node: string, type: string | undefined) => {
    patchLayersUi({ row: row.key });
    ed.select([node]);
    if (type === 'paint-mask') ed.setViewed(ed.fullId(stack));
    else ensureSeen(app, stack);
  };
  const addMask = (m: (typeof MASKS)[number]) => {
    let added: Added | undefined;
    ed.editLevel((g) => (added = setRowMask(g, ed.registry, stack, row.key, m.type, m.params)).graph);
    if (added) toMask(added.nodeId, m.type);
  };
  const kinds: MenuItem[] = MASKS.filter((m) => app.io.registry.get(m.type)).map((m) => ({ label: m.label, onClick: () => addMask(m) }));
  const mask = row.mask;
  const maskItems: MenuItem[] = !mask
    ? kinds
    : [
        {
          label: 'Edit mask',
          onClick: () => {
            const type = graph.nodes.find((n) => n.id === mask.node)?.type;
            toMask(mask.node, type);
            if (type !== 'paint-mask') onSettings?.();
          },
        },
        { label: 'Invert', checked: mask.invert, onClick: () => ed.editLevel((g) => setRow(g, ed.registry, stack, row.key, { maskInvert: mask.invert ? undefined : true })) },
        { label: 'Replace with', page: true, items: kinds },
        {
          label: 'Remove mask',
          onClick: () => {
            ed.editLevel((g) => removeRowMask(g, ed.registry, stack, row.key));
            ed.select([row.node]);
          },
        },
      ];
  // grouping: with the row below, or into it when that is a group already
  const under = rows[rows.findIndex((r) => r.key === row.key) - 1];
  const intoGroup = under?.kind === 'layer' && graph.nodes.find((n) => n.id === under.node)?.type === STACK_ID;
  const toRow = (make: (g: GraphDoc) => Added, pick: 'group' | 'row') => {
    let added: Added | undefined;
    ed.editLevel((g) => (added = make(g)).graph);
    if (!added) return;
    // the group row ends up selected and open
    const groupNode = pick === 'group' ? added.nodeId : under.node;
    const groupKey = pick === 'group' ? added.key : under.key;
    patchLayersUi({ row: groupKey });
    ed.select([groupNode]);
    ensureSeen(app, stack);
  };
  const groupItem: MenuItem[] = under
    ? [
        intoGroup
          ? { label: 'Add to group below', icon: 'stack', onClick: () => toRow((g) => addToGroup(g, ed.registry, stack, under.key, row.key), 'row') }
          : {
              label: 'Group with layer below',
              icon: 'stack',
              disabled: under.kind === 'effect',
              reason: under.kind === 'effect' ? 'A group cannot start with an effect' : undefined,
              onClick: () => toRow((g) => groupRows(g, ed.registry, stack, [under.key, row.key]), 'group'),
            },
      ]
    : [];
  const whyNot = group ? ungroupError(graph, ed.registry, stack, row.key) : null;
  const ungroupIt = () => {
    ed.editLevel((g) => ungroup(g, ed.registry, stack, row.key));
    ed.select([]);
  };
  const count = group ? readRows(graph, ed.registry, row.node).length : 0;
  const up = moveKeys(rows, row.key, 'up');
  const down = moveKeys(rows, row.key, 'down');
  const items: MenuItem[] = [
    ...(group ? [{ label: 'Open these layers', icon: 'stack' as const, onClick: () => onOpenStack(row.node) }] : []),
    ...groupItem,
    ...(group ? [{ label: 'Ungroup', icon: 'minus' as const, disabled: !!whyNot, reason: whyNot ?? undefined, onClick: ungroupIt }] : []),
    { label: 'Rename', icon: 'rename', onClick: () => setRenaming(nodeName(graph, ed.registry, named)) },
    { label: 'Duplicate', icon: 'copy', onClick: duplicate },
    { label: 'Move up', icon: 'sortUp', disabled: !up, onClick: () => arrange(up) },
    { label: 'Move down', icon: 'sortDown', disabled: !down, onClick: () => arrange(down) },
    ...(row.kind === 'layer' ? [{ label: 'Remove from layers', icon: 'minus' as const, hint: 'The node stays in the graph', onClick: () => remove(false) }] : []),
    { label: 'Delete', icon: 'trash', onClick: () => remove(true) },
  ];
  return (
    <div className={`rs-lp__row${open ? ' is-open' : ''}${hidden ? ' is-hidden' : ''}${dragged ? ' is-dragged' : ''}`} data-key={row.key}>
      <div className="rs-lp__line" onClick={select}>
        <button className="rs-lp__handle" onPointerDown={onGrab} aria-label={`Drag ${name} to reorder`} title="Drag to reorder">
          <Icon name="drag" size={14} />
        </button>
        {row.kind === 'effect' ? <span className="rs-lp__thumb rs-lp__thumb--fx">fx</span> : <Thumb node={row.node} />}
        {mask && (
          <button
            className={`rs-lp__mask${mask.invert ? ' is-inverted' : ''}`}
            aria-label={`Mask of ${name}`}
            title="Mask: tap to change it"
            onClick={(e) => {
              e.stopPropagation();
              toMask(mask.node, graph.nodes.find((n) => n.id === mask.node)?.type);
            }}
          >
            <Thumb node={mask.node} port={mask.port} />
          </button>
        )}
        {renaming === null ? (
          <button className="rs-lp__name" aria-expanded={open}>
            <span>{name}</span>
            {row.kind === 'effect' && <small>Changes all below</small>}
            {group && <small>{count === 1 ? '1 layer' : `${count} layers`}</small>}
          </button>
        ) : (
          <input
            className="rs-lp__rename"
            autoFocus
            value={renaming}
            aria-label="Layer name"
            onClick={(e) => e.stopPropagation()}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => setRenaming(e.target.value)}
            onBlur={rename}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') rename();
              if (e.key === 'Escape') setRenaming(null);
            }}
          />
        )}
        {Math.round(opacity * 100) !== 100 && <span className="rs-lp__pct rs-num">{Math.round(opacity * 100)}%</span>}
        <button
          className="rs-lp__eye"
          aria-pressed={!hidden}
          aria-label={hidden ? `Show ${name}` : `Hide ${name}`}
          title={hidden ? 'Show layer' : 'Hide layer'}
          onClick={(e) => {
            e.stopPropagation();
            ed.editLevel((g) => setRow(g, ed.registry, stack, row.key, { hidden: !hidden }));
          }}
        >
          <Icon name={hidden ? 'eyeOff' : 'eye'} size={16} />
        </button>
      </div>
      {open && (
        <div className={`rs-lp__set${group ? ' is-group' : ''}`}>
          {row.key !== rows[0].key && (
            <label className="rs-lp__blend">
              <span>Blend</span>
              <SelectField large label="Blend" value={row.settings.blend ?? 'normal'} options={STACK_BLEND_MODES} onChange={(v) => ed.editLevel((g) => setRow(g, ed.registry, stack, row.key, { blend: v as StackBlendMode }))} />
            </label>
          )}
          <NumberField large label="Opacity" name="Layer opacity" value={opacity} min={0} max={1} step={0.01} defaultValue={row.wire === 0 ? 1 : upper} onChange={(v) => ed.setParam(row.stack, 'layers', setLayer(readLayers(host?.params.layers), row.wire, { opacity: v }))} />
          {group && <button className="rs-btn rs-lp__openbtn" onClick={() => onOpenStack(row.node)}>Open</button>}
          <MenuButton className="rs-btn rs-lp__maskbtn" items={maskItems} ariaLabel={`Mask for ${name}`} title={mask ? 'Change or remove the mask' : 'Hide parts of this layer'}>
            Mask
          </MenuButton>
          {onSettings && (
            <button
              className="rs-btn rs-lp__more"
              onClick={() => {
                // (the mask stays selected if it was: then these are its settings)
                if (!(ed.state.selection.length === 1 && rowHolds(row, ed.state.selection[0]))) select();
                onSettings();
              }}
            >
              Settings
            </button>
          )}
          <MenuButton className="rs-btn rs-btn--icon rs-lp__dots" items={items} ariaLabel={`More for ${name}`} title="Rename, duplicate, move, remove">
            <Icon name="more" size={16} />
          </MenuButton>
        </div>
      )}
    </div>
  );
}
