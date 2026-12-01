import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { CATEGORIES, type AnyNodeDef, type Category } from '../../engine/types';
import { Icon } from '../components/Icon';
import { NODE_W } from '../lib/layout';
import { REGIONS_SETUPS, regionsSetupAvailable, setupsForMenu } from '../lib/regions-setup';
import { missingCapabilities } from '../lib/requirements';
import { inputsAccepting, outputsFeeding } from '../lib/sockets';
import { getRecent } from '../store/editor';
import { NODE_PREFIX, bindingsOf, eventToBinding, owners, setBindings, useKeymapVersion } from '../keymap';
import { allCommandIds, commandLabel, nodeCommandId } from '../shortcuts';
import { useApp, useDefs, useEd } from '../store/context';
import { groupDefOf } from '../../engine/group';
import { isSdfOnlyDef, SDF_HINT } from '../../engine/sdf-scene-group';
import type { NodePreset } from '../../io/node-presets';
import './menus.css';

/** Lower-case and fold the UK spelling, so "colour" finds "Color" and vice versa. */
const fold = (s: string) => s.toLowerCase().replace(/colour/g, 'color').replace(/grey/g, 'gray').replace(/centre/g, 'center');

function score(def: AnyNodeDef, tokens: string[]): number {
  const title = fold(def.title);
  const id = def.id.toLowerCase();
  const kw = fold((def.keywords ?? []).join(' '));
  const desc = fold(def.description);
  let total = 0;
  for (const t of tokens) {
    let s = 0;
    if (title.startsWith(t)) s = 100;
    else if (title.includes(t)) s = 70;
    else if (kw.split(' ').some((k) => k.startsWith(t))) s = 55;
    else if (id.includes(t)) s = 45;
    else if (kw.includes(t)) s = 35;
    else if (desc.includes(t)) s = 15;
    if (!s) return 0;
    total += s;
  }
  return total;
}

/** While searching, region setups sit after this many node results (so the best node stays first and the setups stay on screen). */
const SETUP_AFTER = 4;

interface Group {
  key: string;
  title: string;
  color: string;
  defs: AnyNodeDef[];
}

export function AddMenu() {
  const req = useEd((s) => s.addMenu);
  if (!req) return null;
  return <AddMenuInner key={`${req.clientX}:${req.clientY}:${req.link?.node ?? ''}:${req.link?.port ?? ''}`} />;
}

function AddMenuInner() {
  const { ed, io } = useApp();
  const req = useEd((s) => s.addMenu)!;
  const regDefs = useDefs();
  // saved group nodes (Save group as node…) sit in their category, marked with the stack glyph; adding one makes an editable copy
  const presets = useSyncExternalStore(io.nodePresets.subscribe.bind(io.nodePresets), () => io.nodePresets.list(), () => io.nodePresets.list());
  const defs = useMemo(() => [...regDefs, ...presets.map(presetDef)], [regDefs, presets]);
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState(0);
  const [item, setItem] = useState(0);
  const [focus, setFocus] = useState<'cats' | 'items'>('cats');
  const [pos, setPos] = useState({ x: req.clientX, y: req.clientY });
  const [assign, setAssign] = useState<{ type: string; pending?: { binding: string; other: string } } | null>(null);
  useKeymapVersion();
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const link = req.link;

  // SDF nodes only go inside an SDF Scene: elsewhere the menu shows just the SDF Scene and says why
  const inScene = ed.inSdfScene();
  const allowed = useMemo(
    () =>
      defs.filter((d) => {
        if (d.hidden) return false;
        if (!inScene && isSdfOnlyDef(d)) return false;
        if (!link) return true;
        return link.side === 'out' ? inputsAccepting(d, link.type).length > 0 : outputsFeeding(d, link.type).length > 0;
      }),
    [defs, link, inScene],
  );

  const groups: Group[] = useMemo(() => {
    const out: Group[] = [];
    const recent = getRecent()
      .map((id) => allowed.find((d) => d.id === id))
      .filter((d): d is AnyNodeDef => !!d);
    if (recent.length) out.push({ key: '_recent', title: 'Recent', color: 'var(--yellow)', defs: recent });
    for (const key of Object.keys(CATEGORIES) as Category[]) {
      const list = allowed.filter((d) => d.category === key).sort((a, b) => a.title.localeCompare(b.title));
      if (list.length) out.push({ key, title: CATEGORIES[key].title, color: CATEGORIES[key].color, defs: list });
    }
    return out;
  }, [allowed]);

  const results = useMemo(() => {
    const tokens = fold(query).split(/\s+/).filter(Boolean);
    if (!tokens.length) return [];
    return allowed
      .map((d) => ({ d, s: score(d, tokens) }))
      .filter((r) => r.s > 0)
      .sort((a, b) => b.s - a.s || a.d.title.localeCompare(b.d.title))
      .map((r) => r.d)
      .slice(0, 60);
  }, [allowed, query]);

  const searching = query.trim().length > 0;
  const sdfHidden = useMemo(() => {
    const tokens = fold(query).split(/\s+/).filter(Boolean);
    return !inScene && tokens.length > 0 && defs.some((d) => !d.hidden && isSdfOnlyDef(d) && score(d, tokens) > 0);
  }, [defs, inScene, query]);
  const items = searching ? results : (groups[cat]?.defs ?? []);

  useLayoutEffect(() => {
    const r = root.current?.getBoundingClientRect();
    if (!r) return;
    setPos({
      x: Math.max(8, Math.min(req.clientX, window.innerWidth - r.width - 8)),
      y: Math.max(8, Math.min(req.clientY, window.innerHeight - r.height - 8)),
    });
  }, [req.clientX, req.clientY]);
  useEffect(() => input.current?.focus(), []);
  useEffect(() => {
    if (req.quick && groups[0]?.key === '_recent') setFocus('items');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) ed.openAddMenu(null);
    };
    window.addEventListener('pointerdown', down, true);
    return () => window.removeEventListener('pointerdown', down, true);
  }, [ed]);
  useEffect(() => {
    root.current?.querySelector('[data-active="1"]')?.scrollIntoView({ block: 'nearest' });
  }, [cat, item, focus, query]);

  const selId = !link && ed.state.selection.length === 1 ? ed.state.selection[0] : null;
  const selNode = selId ? ed.state.level.nodes.find((n) => n.id === selId) : undefined;
  const selTitle = selNode ? selNode.label || ed.registry.get(selNode.type)?.title || selNode.type : '';
  // "Regions: do it for me": ready-made chains after the selected picture node
  // Only on the Regions (Detect & Track) tab, or when the typed words are about regions; never for other searches.
  const setupsOk = !!selId && regionsSetupAvailable(ed.level, ed.registry, selId);
  const setups = setupsForMenu(setupsOk, query, groups[cat]?.key);
  const runSetup = (id: (typeof REGIONS_SETUPS)[number]['id']) => { ed.openAddMenu(null); if (selId) ed.addRegionsSetup(selId, id); };
  const setupRows = setups.length > 0 && (
    <div className="rs-add__setups" data-testid="regions-setups">
      {setups.map((s) => (
        <button key={s.id} className="rs-add__item rs-add__setupitem" title={s.hint} data-setup={s.id} onClick={() => runSetup(s.id)}>
          <span className="rs-add__chip" style={{ background: CATEGORIES.track.color }} />
          <span className="rs-add__item-main"><span className="rs-add__item-title">{s.label}</span>{searching && <span className="rs-add__item-desc">{s.hint}</span>}</span>
          <span className="rs-add__item-cat">Setup after {selTitle}</span>
        </button>
      ))}
    </div>
  );
  const canDrive = (def: AnyNodeDef) => !isPreset(def) && !!selNode && (Object.values(def.outputs as Record<string, { type: string }>)[0]?.type === 'number');
  /** Add a number-producing node and open the socket picker on the selected node to choose which parameter it drives. */
  const drive = (def: AnyNodeDef) => {
    if (!selId) return;
    const at = { x: Math.round(req.world.x), y: Math.round(req.world.y - 14) };
    ed.openAddMenu(null);
    const nid = ed.addNodeAt(def.id, at);
    const nn = nid ? ed.state.level.nodes.find((n) => n.id === nid) : undefined;
    const port = Object.keys(def.outputs)[0];
    if (nn) ed.openSocketPicker({ node: selId, from: { node: nn.id, port, type: 'number' }, x: req.clientX, y: req.clientY });
  };
  const choose = (def: AnyNodeDef) => {
    const at = link?.side === 'in' ? { x: req.world.x - NODE_W, y: req.world.y - 20 } : { x: req.world.x, y: req.world.y - 14 };
    ed.openAddMenu(null);
    const preset = isPreset(def) ? presets.find((p) => PRESET_PREFIX + p.id === def.id) : undefined;
    if (preset) {
      ed.addGroupNode(io.nodePresets.instantiate(preset), { x: Math.round(at.x), y: Math.round(at.y) }, link);
      return;
    }
    const id = ed.addNodeAt(def.id, { x: Math.round(at.x), y: Math.round(at.y) }, link);
    if (id && req.insertEdge) ed.insertOnEdge(id, req.insertEdge);
  };

  const onKey = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    const n = items.length;
    if (assign) {
      e.preventDefault();
      const id = nodeCommandId(assign.type);
      if (e.key === 'Escape') return setAssign(null);
      if (e.key === 'Backspace' || e.key === 'Delete') {
        setBindings(id, []);
        return setAssign(null);
      }
      const binding = eventToBinding(e.nativeEvent);
      if (!binding) return;
      const other = owners(binding, allCommandIds(), id)[0];
      if (other && assign.pending?.binding !== binding) {
        return setAssign({ type: assign.type, pending: { binding, other: commandLabel(other, (t) => defs.find((d) => d.id === t)?.title) } });
      }
      if (other) setBindings(other, bindingsOf(other).filter((b) => b !== binding));
      setBindings(id, [binding]);
      return setAssign(null);
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && items[item]) {
      e.preventDefault();
      return setAssign({ type: items[item].id });
    }
    if (e.key === 'Escape') {
      ed.openAddMenu(null);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (searching || focus === 'items') setItem((i) => (n ? (i + 1) % n : 0));
      else setCat((c) => (c + 1) % Math.max(1, groups.length));
      if (!searching && focus === 'cats') setItem(0);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (searching || focus === 'items') setItem((i) => (n ? (i - 1 + n) % n : 0));
      else setCat((c) => (c - 1 + groups.length) % Math.max(1, groups.length));
      if (!searching && focus === 'cats') setItem(0);
    } else if (e.key === 'ArrowRight' && !searching && (focus === 'cats' || !query)) {
      if (focus === 'cats') {
        e.preventDefault();
        setFocus('items');
        setItem(0);
      }
    } else if (e.key === 'ArrowLeft' && !searching && focus === 'items') {
      e.preventDefault();
      setFocus('cats');
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if ((searching || focus === 'items') && e.shiftKey && items[item] && canDrive(items[item])) drive(items[item]);
      else if (searching || focus === 'items') items[item] && choose(items[item]);
      else {
        setFocus('items');
        setItem(0);
      }
    }
  };

  const label = link ? (link.side === 'out' ? `Nodes that accept ${link.type}` : `Nodes that output ${link.type}`) : null;

  return (
    <div ref={root} className="rs-add" style={{ left: pos.x, top: pos.y }} onKeyDown={onKey} role="dialog" aria-label="Add node">
      <div className="rs-add__search">
        <Icon name="search" size={14} />
        <input
          ref={input}
          value={query}
          placeholder="Search nodes…"
          spellCheck={false}
          onChange={(e) => {
            setQuery(e.target.value);
            setItem(0);
          }}
        />
        <span className="rs-kbd">Esc</span>
        <button className="rs-btn rs-btn--icon rs-btn--ghost rs-add__x" onClick={() => ed.openAddMenu(null)} aria-label="Close" title="Close"><Icon name="close" size={18} /></button>
      </div>
      {label && <div className="rs-add__filter rs-caps">{label}</div>}
      <div className="rs-add__body">
        {!searching && (
          <div className="rs-add__cats">
            {groups.map((g, i) => (
              <button
                key={g.key}
                className={`rs-add__cat${i === cat ? ' is-active' : ''}${i === cat && focus === 'cats' ? ' is-focus' : ''}`}
                data-active={i === cat && focus === 'cats' ? 1 : 0}
                onPointerEnter={() => {
                  setCat(i);
                  setItem(0);
                }}
                onClick={() => {
                  setCat(i);
                  setFocus('items');
                }}
              >
                <span className="rs-add__chip" style={{ background: g.color }} />
                <span className="rs-add__cat-title">{g.title}</span>
                {g.key === 'track' && setupsOk && <span className="rs-add__item-cat">1-step setups</span>}
                <Icon name="chevronRight" size={12} />
              </button>
            ))}
          </div>
        )}
        <div className="rs-add__items">
          {!searching && setupRows}
          {items.length === 0 && setups.length === 0 && <div className="rs-add__none">{searching ? `No node matches "${query}"` : 'No compatible nodes'}</div>}
          {!inScene && (searching ? sdfHidden : groups[cat]?.key === 'sdf') && <div className="rs-add__none" data-testid="sdf-hint">{SDF_HINT}</div>}
          {items.map((d, i) => (
            <Fragment key={d.id}>
              {searching && i === SETUP_AFTER && setupRows}
            <button
              key={d.id}
              className={`rs-add__item${i === item && (searching || focus === 'items') ? ' is-active' : ''}`}
              data-active={i === item && (searching || focus === 'items') ? 1 : 0}
              title={d.description}
              onPointerEnter={() => setItem(i)}
              onClick={() => choose(d)}
            >
              <span className="rs-add__chip" style={{ background: CATEGORIES[d.category]?.color }} />
              {isPreset(d) && <Icon name="stack" size={14} className="rs-add__stack" />}
              <span className="rs-add__item-main">
                <span className={`rs-add__item-title${missingCapabilities(io, d).length ? ' is-unavailable' : ''}`}>{d.title}</span>
                {searching && <span className="rs-add__item-desc">{d.description}</span>}
              </span>
              {bindingsOf(nodeCommandId(d.id))[0] && <span className="rs-kbd rs-add__key">{bindingsOf(nodeCommandId(d.id))[0]}</span>}
              {missingCapabilities(io, d)[0] && <span className="rs-add__req" title={missingCapabilities(io, d)[0].explanation}>{missingCapabilities(io, d)[0].label}</span>}
              {searching && <span className="rs-add__item-cat">{CATEGORIES[d.category]?.title}</span>}
              {canDrive(d) && <span className="rs-add__drive" role="button" title={`Drive a parameter of ${selTitle}… (Shift+Enter)`} onClick={(ev) => { ev.stopPropagation(); drive(d); }}>Drive {selTitle}…</span>}
              {!isPreset(d) && <span className="rs-add__assign" role="button" title="Assign a hotkey that adds this node (Ctrl+K)" onClick={(ev) => { ev.stopPropagation(); setAssign({ type: d.id }); input.current?.focus(); }}><Icon name="keyboard" size={14} /></span>}
            </button>
            </Fragment>
          ))}
          {searching && items.length <= SETUP_AFTER && setupRows}
        </div>
      </div>
      {assign && (
        <div className="rs-add__assign-bar" role="status">
          {assign.pending ? `${assign.pending.binding} is used by “${assign.pending.other}”. Press it again to take it over, or another key.` : `Press the key for “${defs.find((d) => d.id === assign.type)?.title ?? assign.type}”. Esc cancels, Backspace clears.`}
        </div>
      )}
      {req.context && (
        <div className="rs-add__ctx">
          <button className="rs-btn rs-btn--ghost" disabled={!ed.hasClipboard()} onClick={() => { ed.openAddMenu(null); ed.paste(req.world); }}><Icon name="copy" size={16} /> Paste <span className="rs-kbd">Ctrl+V</span></button>
          <button className="rs-btn rs-btn--ghost" onClick={() => { ed.openAddMenu(null); ed.selectAll(); }}><Icon name="selectAll" size={16} /> Select all <span className="rs-kbd">Ctrl+A</span></button>
        </div>
      )}
      <div className="rs-add__foot">
        <span><span className="rs-kbd">↑↓</span> move</span>
        <span><span className="rs-kbd">→</span> open</span>
        <span><span className="rs-kbd">Enter</span> add</span>
        <span><span className="rs-kbd">Ctrl+K</span> assign hotkey</span>
      </div>
    </div>
  );
}

/** Saved group nodes appear in the add menu as definitions with this id prefix. */
const PRESET_PREFIX = 'preset:';
const isPreset = (d: AnyNodeDef) => d.id.startsWith(PRESET_PREFIX);
const presetDefCache = new WeakMap<NodePreset, AnyNodeDef>();
function presetDef(p: NodePreset): AnyNodeDef {
  let d = presetDefCache.get(p);
  if (!d) {
    const g = groupDefOf({ type: 'group', params: p.group.params });
    d = { ...g, id: PRESET_PREFIX + p.id, title: p.name, category: p.category, description: `${p.description || 'A saved group.'} Adds an editable copy.`, keywords: [...p.keywords, 'saved', 'group'], hidden: false };
    presetDefCache.set(p, d);
  }
  return d;
}
