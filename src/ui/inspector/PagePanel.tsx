import { nodeDisplayName, libraryAssetName } from '../lib/nodeTitle';
import { defOf } from '../../engine/group';
import { setParam } from '../../engine/graph';
import {
  MAX_BLOCKS, MAX_LABEL, MAX_LINK, MAX_TEXT, MUSIC_PORT, PAGE_LINK_PREFIX, PAGE_TYPE, STILLS_PORT, SUBPAGE_SLOTS, freshBlockId, mediaPort, newSection, nextMediaSlot, parseBlocks, safeColor, safeHref, subPagePort,
  type BlockType, type ButtonBlock, type PageBlock, type SectionsBlock,
} from '../../engine/lib/page-blocks';
import { hiddenByPart } from '../../engine/lib/part';
import { PARTS_PORT } from '../../engine/lib/part-port';
import type { ColorValue, NodeInstance, ParamDef } from '../../engine/types';
import { ColorField, SelectField, TextField } from '../components/fields';
import { Icon } from '../components/Icon';
import { PartsPanel } from './PartsPanel';
import { SectionsEditor } from './SectionsEditor';
import { canMakeProjectList } from '../../engine/lib/projects-setup';
import { LIST_PORT } from '../../engine/lib/project-list-port';
import { frameGraph } from '../graph/gestures';
import { hexOf, rgbOf } from '../lib/drag';
import { useApp, useEd } from '../store/context';
import { useIsPhone } from '../viewer/toolDock';
import { openPageSheet } from './pageSheet';
import './page-panel.css';

const KIND_NAME: Record<BlockType, string> = { heading: 'Heading', text: 'Text', media: 'Picture or video', button: 'Button', music: 'Music player', sections: 'Sections' };
const ADD: { type: BlockType; label: string }[] = [
  { type: 'heading', label: 'Heading' },
  { type: 'text', label: 'Text' },
  { type: 'media', label: 'Picture' },
  { type: 'button', label: 'Button' },
  { type: 'music', label: 'Music' },
  { type: 'sections', label: 'Sections' },
];

/** The Page section of the inspector. On a phone it is one button that opens the full-screen editor. */
export function PagePanel({ node }: { node: NodeInstance }) {
  const phone = useIsPhone();
  if (!phone) return <div className="rs-insp__sec"><div className="rs-caps">Page</div><ExportWebsiteButton nodeId={node.id} /><PageEditor nodeId={node.id} /></div>;
  const n = parseBlocks(node.params.blocks).length;
  return (
    <div className="rs-insp__sec">
      <div className="rs-caps">Page</div>
      <button className="rs-btn rs-btn--primary rs-page__open" onClick={() => openPageSheet(node.id)}>Edit page</button>
      <ExportWebsiteButton nodeId={node.id} quiet />
      <p className="rs-insp__hint">{n} {n === 1 ? 'block' : 'blocks'} on this page.</p>
    </div>
  );
}

/** Saves the page (and its sub pages) as a website .zip. Its own button: the top bar's Export is for the Outputs. */
export function ExportWebsiteButton({ nodeId, quiet, className }: { nodeId: string; quiet?: boolean; className?: string }) {
  const { ed } = useApp();
  const busy = useEd((s) => !!s.exportJob);
  return (
    <button className={`rs-btn${quiet ? '' : ' rs-btn--primary'} rs-page__open${className ? ` ${className}` : ''}`} data-export-website disabled={busy} title="Save this page as a website: a .zip with index.html and its pictures and videos" onClick={() => void ed.exportWebsite(nodeId)}>
      Export website
    </button>
  );
}

/** The block list: add, change, reorder and remove the blocks of one Page node. `settings` also shows title, look and layout (phone). */
export function PageEditor({ nodeId, settings }: { nodeId: string; settings?: boolean }) {
  const app = useApp();
  const { io, ed } = app;
  const level = useEd((s) => s.level);
  const node = level.nodes.find((n) => n.id === nodeId);
  if (!node || node.type !== PAGE_TYPE) return null;
  const blocks = parseBlocks(node.params.blocks);
  const layout = node.params.layout === 'cover' || node.params.layout === 'live' ? node.params.layout : 'column';
  const wires = new Map(level.edges.filter((e) => e.to.node === nodeId).map((e) => [e.to.port, e]));
  const wiredSlots = new Set([...wires.keys()].flatMap((p) => (/^media\d$/.test(p) ? [Number(p.slice(5))] : [])));
  const title = (n: NodeInstance) => nodeDisplayName(n, defOf(io.registry, n), libraryAssetName(io.library));
  // the same rule as the node face and the inspector: what a part holds is set there (engine/lib/part.ts)
  const partWires = level.edges.filter((e) => e.to.node === nodeId && e.to.port === PARTS_PORT).map((e) => `part:${level.nodes.find((n) => n.id === e.from.node)?.type}`);
  const wiredSet = new Set([...wires.keys(), ...partWires]);
  const here = (key: string) => !hiddenByPart(PAGE_TYPE, key, (ed.registry.get(PAGE_TYPE)!.params as Record<string, ParamDef>)[key], node.params[key], wiredSet, node.params);

  /** Typing: the steps merge into one undo. Adding, moving and removing are one step each. */
  const type = (next: PageBlock[]) => ed.setParam(nodeId, 'blocks', next);
  const step = (next: PageBlock[]) => ed.editLevel((g) => setParam(g, nodeId, 'blocks', next));
  const patch = (id: string, p: Partial<PageBlock>) => type(blocks.map((b) => (b.id === id ? ({ ...b, ...p } as PageBlock) : b)));
  const move = (i: number, by: number) => {
    const next = [...blocks];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    step(next);
  };
  const add = (kind: BlockType) => {
    const id = freshBlockId(blocks);
    if (kind === 'media') {
      const slot = nextMediaSlot(blocks, wiredSlots);
      if (slot !== null) step([...blocks, { id, type: kind, slot }]);
    } else if (kind === 'music') step([...blocks, { id, type: kind }]);
    else if (kind === 'sections') step([...blocks, { id, type: kind, items: [newSection(1)] }]);
    else if (kind === 'button') step([...blocks, { id, type: kind, label: 'Visit', link: '' }]);
    else step([...blocks, { id, type: kind, text: kind === 'text' ? 'New text' : '' }]);
  };

  // what can be wired in: any node on this level that makes a picture (or a sound)
  const outputsOfType = (type: 'image' | 'audio') =>
    level.nodes.flatMap((n) => {
      const def = defOf(io.registry, n);
      if (!def || n.id === nodeId || def.category === 'output') return [];
      const port = Object.entries(def.outputs as Record<string, { type: string }>).find(([, o]) => o.type === type)?.[0];
      return port ? [{ value: `${n.id}|${port}`, label: title(n) }] : [];
    });
  const sources = outputsOfType('image');
  const sounds = outputsOfType('audio');
  const subPages = Array.from({ length: SUBPAGE_SLOTS }, (_, i) => wires.get(subPagePort(i + 1))).flatMap((e) => {
    const p = e && level.nodes.find((n) => n.id === e.from.node && n.type === PAGE_TYPE);
    return p ? [{ value: PAGE_LINK_PREFIX + p.id, label: `Page: ${(typeof p.params.title === 'string' && p.params.title) || title(p)}` }] : [];
  });

  const pickSource = (port: string, value: string) => {
    const wire = wires.get(port);
    if (!value) {
      if (wire) ed.disconnect(wire.id);
      return;
    }
    const [from, out] = value.split('|');
    ed.connect({ node: from, port: out }, { node: nodeId, port });
  };

  const linkRow = (b: ButtonBlock) => {
    const toPage = b.link.startsWith(PAGE_LINK_PREFIX);
    const bad = !toPage && !!b.link.trim() && safeHref(b.link) === null;
    const bare = !toPage && !bad && /^[^/:?#@]+\.[a-z]{2,}(\/|$)/i.test(b.link.trim()) && !/\.html?$/i.test(b.link.trim());
    return (
      <>
        {subPages.length > 0 && (
          <SelectField large value={toPage ? b.link : ''} options={[{ value: '', label: 'Web address' }, ...subPages]} onChange={(v) => step(blocks.map((x) => (x.id === b.id ? { ...b, link: v } : x)))} label="Goes to" />
        )}
        {!toPage && <TextField large value={b.link} placeholder="https://…" onChange={(v) => patch(b.id, { link: v.slice(0, MAX_LINK) })} />}
        {bad && <p className="rs-page__warn" role="alert">This link is not safe, so the button shows as plain text. Start it with https:// or mailto:.</p>}
        {bare && <p className="rs-page__warn">Put https:// in front, or this is read as a file on your own site.</p>}
        {!toPage && !b.link.trim() && <p className="rs-insp__hint">Without a link the button shows as plain text.</p>}
      </>
    );
  };

  // projects from a Project List: its own panel edits them
  const listWire = wires.get(LIST_PORT);
  const listName = listWire && level.nodes.find((n) => n.id === listWire.from.node);
  const fromList = listWire && (
    <>
      <p className="rs-insp__hint">Projects come from {listName ? title(listName) : 'a Project List'}.</p>
      <button className="rs-btn" onClick={() => { openPageSheet(null); ed.select([listWire.from.node]); }}>Edit projects</button>
    </>
  );
  const accent = rgbOf(safeColor(node.params.accent))!;
  const stillWires = level.edges.filter((e) => e.to.node === nodeId && e.to.port === STILLS_PORT);
  return (
    <div className="rs-page" data-page-editor>
      {settings && (
        <div className="rs-page__card">
          <span className="rs-page__kind">Title</span>
          <TextField large value={String(node.params.title ?? '')} placeholder="Project name" onChange={(v) => ed.setParam(nodeId, 'title', v)} />
          <span className="rs-page__kind">Look</span>
          <SelectField large label="Look" value={node.params.look === 'light' ? 'light' : 'dark'} options={[{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }]} onChange={(v) => ed.setParam(nodeId, 'look', v)} />
          <span className="rs-page__kind">Layout</span>
          <SelectField large label="Layout" value={layout} options={[{ value: 'column', label: 'Column' }, { value: 'cover', label: 'Cover' }, { value: 'live', label: 'Live, full screen' }]} onChange={(v) => ed.setParam(nodeId, 'layout', v)} />
          <SelectField large label="In top menu" value={node.params.inMenu === false ? 'off' : 'on'} options={[{ value: 'on', label: 'In the top menu' }, { value: 'off', label: 'Not in the menu (sub page)' }]} onChange={(v) => ed.setParam(nodeId, 'inMenu', v === 'on')} />
          {layout === 'live' && (
            <>
              <span className="rs-page__kind">Words</span>
              {here('font') && <SelectField large label="Text font" value={String(node.params.font ?? 'serif')} options={[{ value: 'serif', label: 'System serif' }, { value: 'sans', label: 'System sans' }, { value: 'file', label: 'Font file (add it on a computer)' }]} onChange={(v) => ed.setParam(nodeId, 'font', v)} />}
              {here('textSize') && <SelectField large label="Text size" value={String(node.params.textSize ?? 1)} options={[{ value: '0.8', label: 'Small' }, { value: '1', label: 'Medium' }, { value: '1.25', label: 'Large' }]} onChange={(v) => ed.setParam(nodeId, 'textSize', Number(v))} />}
              {here('titleSize') && <SelectField large label="Title size" value={String(node.params.titleSize ?? 1)} options={[{ value: '0.45', label: 'Small' }, { value: '0.7', label: 'Medium' }, { value: '1', label: 'Large' }]} onChange={(v) => ed.setParam(nodeId, 'titleSize', Number(v))} />}
              <SelectField large label="Arrows" value={node.params.arrows === true ? 'on' : 'off'} options={[{ value: 'off', label: 'No arrows' }, { value: 'on', label: 'Previous and next arrows' }]} onChange={(v) => ed.setParam(nodeId, 'arrows', v === 'on')} />
              <span className="rs-page__kind">Open button</span>
              <TextField large value={String(node.params.openText ?? '')} placeholder="Empty: no button" onChange={(v) => ed.setParam(nodeId, 'openText', v)} />
              {here('hint') && (
                <>
                  <span className="rs-page__kind">Hint</span>
                  <TextField large value={String(node.params.hint ?? '')} placeholder="Empty: no hint" onChange={(v) => ed.setParam(nodeId, 'hint', v)} />
                </>
              )}
              {here('wordsAt') && <SelectField large label="Words position" value={String(node.params.wordsAt ?? 'bottom-left')} options={[{ value: 'bottom-left', label: 'Bottom left' }, { value: 'bottom-right', label: 'Bottom right' }, { value: 'top-left', label: 'Top left' }, { value: 'low', label: 'Low left, small' }, { value: 'front', label: 'Front panel' }]} onChange={(v) => ed.setParam(nodeId, 'wordsAt', v)} />}
              <SelectField large label="Projects open" value={String(node.params.projects ?? 'over')} options={[{ value: 'over', label: 'Over the picture' }, { value: 'beside', label: 'Beside the picture' }]} onChange={(v) => ed.setParam(nodeId, 'projects', v)} />
              {here('opening') && <SelectField large label="Opening words" value={String(node.params.opening ?? 'big')} options={[{ value: 'big', label: 'Big' }, { value: 'top', label: 'Big, at the top' }, { value: 'corner', label: 'In the corner' }]} onChange={(v) => ed.setParam(nodeId, 'opening', v)} />}
              <SelectField large label="Buttons" value={String(node.params.buttons ?? 'plain')} options={[{ value: 'plain', label: 'Plain' }, { value: 'keys', label: 'Keys' }]} onChange={(v) => ed.setParam(nodeId, 'buttons', v)} />
              {here('indexLook') && <SelectField large label="Index look" value={String(node.params.indexLook ?? 'tiles')} options={[{ value: 'tiles', label: 'Soft tiles' }, { value: 'wall', label: 'Wall of screens' }]} onChange={(v) => ed.setParam(nodeId, 'indexLook', v)} />}
            </>
          )}
          <PartsPanel node={node} onPick={() => openPageSheet(null)} />
        </div>
      )}
      <ColorField large label="Accent" value={[...accent, 1] as ColorValue} onChange={(c) => ed.setParam(nodeId, 'accent', hexOf(c))} />
      {blocks.map((b, i) => {
        const wire = b.type === 'media' ? wires.get(mediaPort(b.slot)) : undefined;
        return (
          <div key={b.id} className="rs-page__card" data-block={b.type}>
            <div className="rs-page__head">
              <span className="rs-page__kind">{KIND_NAME[b.type]}</span>
              <button className="rs-btn rs-btn--icon rs-btn--ghost" disabled={i === 0} aria-label={`Move ${KIND_NAME[b.type]} up`} title="Move up" onClick={() => move(i, -1)}><Icon name="chevronDown" size={14} className="rs-page__up" /></button>
              <button className="rs-btn rs-btn--icon rs-btn--ghost" disabled={i === blocks.length - 1} aria-label={`Move ${KIND_NAME[b.type]} down`} title="Move down" onClick={() => move(i, 1)}><Icon name="chevronDown" size={14} /></button>
              <button className="rs-btn rs-btn--icon rs-btn--ghost" aria-label={`Remove ${KIND_NAME[b.type]}`} title="Remove" onClick={() => step(blocks.filter((x) => x.id !== b.id))}><Icon name="trash" size={14} /></button>
            </div>
            {b.type === 'heading' && <TextField large value={b.text} placeholder="Uses the title" onChange={(v) => patch(b.id, { text: v.slice(0, MAX_TEXT) })} />}
            {b.type === 'text' && <TextField large multiline value={b.text} placeholder="Your words" onChange={(v) => patch(b.id, { text: v.slice(0, MAX_TEXT) })} />}
            {b.type === 'media' && (
              <>
                <SelectField large label={`Media ${b.slot}`} value={wire ? `${wire.from.node}|${wire.from.port}` : ''} options={[{ value: '', label: 'Nothing wired' }, ...sources, ...(wire && !sources.some((s) => s.value === `${wire.from.node}|${wire.from.port}`) ? [{ value: `${wire.from.node}|${wire.from.port}`, label: 'Wired' }] : [])]} onChange={(v) => pickSource(mediaPort(b.slot), v)} />
                {!wire && <p className="rs-insp__hint">{sources.length ? 'Pick what to show, or drag a wire onto the Page node.' : 'Add a picture or video node, then pick it here.'}</p>}
              </>
            )}
            {b.type === 'music' && (() => {
              const w = wires.get(MUSIC_PORT);
              const now = w ? `${w.from.node}|${w.from.port}` : '';
              return (
                <>
                  <SelectField large label="Music" value={now} options={[{ value: '', label: 'Nothing wired' }, ...sounds, ...(w && !sounds.some((s) => s.value === now) ? [{ value: now, label: 'Wired' }] : [])]} onChange={(v) => pickSource(MUSIC_PORT, v)} />
                  {!w && <p className="rs-insp__hint">{sounds.length ? 'Pick what to play, or drag a sound wire onto the Page node.' : 'Add a sound node, then pick it here.'}</p>}
                  {w && <p className="rs-insp__hint">One loop of the sound. The visitor presses play.</p>}
                </>
              );
            })()}
            {b.type === 'sections' && fromList}
            {b.type === 'sections' && canMakeProjectList(level, node, ed.registry) && (
              <button className="rs-btn rs-btn--ghost" title="Writes these projects once: one list feeds the page, its moving picture and Page Input" onClick={() => { if (ed.makeProjectList(nodeId)) { openPageSheet(null); frameGraph(app); } }}>Make a project list</button>
            )}
            {b.type === 'sections' && !listWire && (
              <SectionsEditor
                block={b as SectionsBlock}
                live={layout === 'live'}
                sources={sources}
                stills={stillWires.map((w) => ({ id: w.id, label: sources.find((s) => s.value === `${w.from.node}|${w.from.port}`)?.label ?? 'Wired' }))}
                type={(items) => type(blocks.map((x) => (x.id === b.id ? { ...b, items } : x)))}
                step={(items) => step(blocks.map((x) => (x.id === b.id ? { ...b, items } : x)))}
                addStills={(v) => { const [from, out] = v.split('|'); ed.connect({ node: from, port: out }, { node: nodeId, port: STILLS_PORT }); }}
                removeStills={(id) => ed.disconnect(id)}
              />
            )}
            {b.type === 'button' && (
              <>
                <TextField large value={b.label} placeholder="Button text" onChange={(v) => patch(b.id, { label: v.slice(0, MAX_LABEL) })} />
                {linkRow(b)}
              </>
            )}
          </div>
        );
      })}
      {!blocks.some((b) => b.type === 'sections') && fromList && <div className="rs-page__card">{fromList}</div>}
      <div className="rs-page__add" role="group" aria-label="Add a block">
        {ADD.map((a) => (
          <button key={a.type} className="rs-btn" disabled={blocks.length >= MAX_BLOCKS || (a.type === 'media' && nextMediaSlot(blocks) === null) || ((a.type === 'music' || a.type === 'sections') && blocks.some((b) => b.type === a.type))} onClick={() => add(a.type)}>
            <Icon name="plus" size={14} /> {a.label}
          </button>
        ))}
      </div>
    </div>
  );
}
