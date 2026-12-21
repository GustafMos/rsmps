import { useEffect, useRef, useState } from 'react';
import {
  clipEnd,
  editEnd,
  formatTime,
  groupOf,
  moveClip,
  normalizeEdit,
  removeClip,
  snapTargets,
  snapTime,
  splitAt,
  trimEnd,
  trimStart,
  updateClip,
  type EditClip,
  type MediaEdit,
} from '../../engine/lib/media-edit';
import { Icon } from '../components/Icon';
import { MenuPopup, type MenuItem } from '../components/Menu';
import { menuProps } from '../menus/menuRegistry';
import { NumberField } from '../components/NumberField';
import { useApp, useEd } from '../store/context';
import { ClipHandles, ClipWave } from './ClipParts';
import { AddPicker, PICTURE_GROUPS } from './AddPicker';
import type { MediaItem } from '../lib/mediaFilter';
import { wiresInto } from '../../engine/graph';
import { canAddTransition, transitionNodeIds, transitionSources } from '../../engine/lib/transition-setup';
import { frameNodes } from '../graph/gestures';
import { CutHandle, TransitionBlock, TransitionPanel, shadowedIds } from './TransitionParts';
import { dragWindow, usePanelFrame } from './panel';
import './timeline.css';

const TRACK_H_PHONE = 56;
const HEAD_W = 120;
const HEAD_W_PHONE = 64;
const HEAD_W_SHEET = 76;
const TRACK_H_SHEET = 60;
const RULER_H = 24;
const RULER_H_SHEET = 36;

interface Lane {
  kind: 'video' | 'audio';
  track: number;
}

/**
 * The small video editor under the graph for a Media Timeline node: video tracks (top = in front) and sound tracks, clips as blocks
 * labelled with their source, drag to move (also between tracks), drag the edges to trim, fade corners, split at the playhead (S),
 * Delete, snapping to clip edges and the playhead (Alt = free). Linked clips (a video and its own sound) move and trim together.
 * `sheet` (phone): fills the PhoneEditorSheet instead of the resizable strip: one compact toolbar row (Split, Fades, Delete, zoom, "..."),
 * taller tracks, 40 px trim hit areas. Shares its chrome (resizable, collapsible), fade handles and waveform with the audio Timeline editor.
 */
export function MediaEditor({ nodeId, onClose, sheet = false }: { nodeId: string; onClose: () => void; sheet?: boolean }) {
  const app = useApp();
  const { ed, io } = app;
  const node = useEd((s) => s.graph.nodes.find((n) => n.id === nodeId));
  const level = useEd((s) => s.level);
  const project = useEd((s) => s.graph.project);
  const [pps, setPps] = useState(60);
  const frame = usePanelFrame();
  const { h, toggle, grip } = frame;
  const collapsed = sheet ? false : frame.collapsed;
  const [sel, setSel] = useState<string | null>(null);
  const [pop, setPop] = useState<string | null>(null);
  const [more, setMore] = useState<{ x: number; y: number } | null>(null);
  const [adding, setAdding] = useState<{ anchor: DOMRect | null } | null>(null);
  const [trSel, setTrSel] = useState<string | null>(null);
  const [cutMenu, setCutMenu] = useState<{ clip: EditClip; x: number; y: number } | null>(null);
  const head = useRef<HTMLDivElement>(null);
  const heads = useRef<HTMLDivElement>(null);
  const coarse = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
  const TRACK_H = sheet ? TRACK_H_SHEET : coarse ? TRACK_H_PHONE : 40;
  const RULER = sheet ? RULER_H_SHEET : RULER_H;
  const headW = sheet ? HEAD_W_SHEET : typeof window !== 'undefined' && window.innerWidth < 600 ? HEAD_W_PHONE : HEAD_W;
  const root = useRef<HTMLDivElement>(null);
  const edit = normalizeEdit(node?.params.edit);
  const editRef = useRef(edit);
  editRef.current = edit;
  const write = (next: MediaEdit) => ed.setParam(nodeId, 'edit', next);
  const end = editEnd(edit);
  const total = Math.max(project.duration, end, 6) + 2;
  const setsLength = node?.params.setsLength === true;

  const maxOf = (kind: Lane['kind']) => Math.max(-1, ...edit.clips.filter((c) => c.kind === kind).map((c) => c.track));
  const nV = Math.max(2, maxOf('video') + 2);
  const nA = Math.max(1, maxOf('audio') + 2);
  const lanes: Lane[] = [
    ...Array.from({ length: nV }, (_, i) => ({ kind: 'video' as const, track: nV - 1 - i })),
    ...Array.from({ length: nA }, (_, i) => ({ kind: 'audio' as const, track: i })),
  ];

  // playhead without React per frame
  useEffect(() => {
    const place = () => {
      if (head.current) head.current.style.transform = `translateX(${io.player.getState().seconds * pps}px)`;
    };
    place();
    return io.player.subscribe(place);
  }, [io, pps]);

  const playhead = () => io.player.getState().seconds;

  /** Cut the selected clip (else the front video clip under the playhead) at the playhead. */
  const split = () => {
    const at = playhead();
    const list = editRef.current.clips;
    const clip = (sel ? list.find((c) => c.id === sel) : undefined) ?? list.find((c) => c.kind === 'video' && at > c.start && at < clipEnd(c));
    if (!clip) return;
    const r = splitAt(editRef.current, clip.id, at);
    if (r.right.length) write(r.edit);
  };
  /**
   * "Add clip": a clip is a picture wired into this node's Clips input (the node keeps its edit in step with its wires and puts the new
   * clip, with its own sound, at the end). So this makes a REAL Media In node holding the picked file and wires it in, in one undo step,
   * exactly what dragging the file to the graph and wiring it would do.
   */
  const addClipFrom = (item: MediaItem) => {
    const at = ed.state.level.nodes.find((n) => n.id === nodeId);
    const n = wiresInto(ed.state.level, nodeId, 'clips').length;
    const id = ed.addNodeAt('media-in', { x: Math.round((at?.x ?? 0) - 300), y: Math.round((at?.y ?? 0) + n * 170) }, { side: 'in', node: nodeId, port: 'clips', type: 'image' }, { assets: [item.id] });
    setAdding(null);
    if (id) ed.toast(`Added "${item.name}" at the end of the edit (a Media In node wired into Clips).`, 'ok');
  };
  const remove = () => {
    if (!sel) return;
    write(removeClip(editRef.current, sel));
    setSel(null);
    setPop(null);
  };

  /** Transitions: the wires of the Transitions input by the frame they come from, and what is covered by another. */
  const sources = transitionSources(level, io.registry, nodeId);
  const shadowed = shadowedIds(edit);
  const selTr = trSel ? edit.transitions?.find((t) => t.id === trSel) : undefined;
  const addTransitionAt = (clip: EditClip, wire?: number) => {
    const id = ed.addTransition(nodeId, clip.id, wire);
    setCutMenu(null);
    if (id) setTrSel(id);
  };
  const openCutMenu = (clip: EditClip, anchor: DOMRect) => {
    setSel(clip.id);
    setCutMenu({ clip, x: Math.max(8, Math.min(window.innerWidth - 232, anchor.left)), y: anchor.bottom + 4 });
  };
  const openOnGraph = (trId: string) => {
    const t = edit.transitions?.find((x) => x.id === trId);
    if (!t) return;
    const ids = transitionNodeIds(ed.state.level, nodeId, t.source);
    onClose();
    if (!ids.length) return ed.toast('That transition has no frame wired in yet.', 'info');
    ed.select(ids);
    frameNodes(app, ids);
  };

  /** The right-click / long-press menu of one clip. */
  const clipMenu = (c: EditClip): MenuItem[] => {
    const at = playhead();
    const inside = at > c.start && at < clipEnd(c);
    const why = 'Move the play head over this clip first';
    return [
      { label: 'Split at the play head', shortcut: 'S', disabled: !inside, reason: why, onClick: () => { const r = splitAt(editRef.current, c.id, at); if (r.right.length) write(r.edit); } },
      { label: 'Cut off the start up to the play head', disabled: !inside, reason: why, onClick: () => write(trimStart(editRef.current, c.id, at)) },
      { label: 'Cut off the end after the play head', disabled: !inside, reason: why, onClick: () => write(trimEnd(editRef.current, c.id, at)) },
      { sep: true },
      ...(canAddTransition(editRef.current, c.id) ? [{ label: 'Add transition before this clip', onClick: () => { setSel(c.id); addTransitionAt(c); } } as MenuItem] : []),
      { label: c.kind === 'video' ? 'Opacity and fades…' : 'Volume and fades…', onClick: () => { setSel(c.id); setPop(c.id); } },
      { sep: true },
      { label: 'Delete', icon: 'trash', shortcut: 'Del', onClick: () => { write(removeClip(editRef.current, c.id)); setSel(null); setPop(null); } },
    ];
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === 'INPUT' || t.tagName === 'SELECT') return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (!sel) return;
        e.preventDefault();
        remove();
      } else if (e.key.toLowerCase() === 's' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        split();
      }
    };
    const el = root.current;
    el?.addEventListener('keydown', key as EventListener);
    return () => el?.removeEventListener('keydown', key as EventListener);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel, nodeId]);

  const thr = 8 / pps;

  const dragClip = (e: React.PointerEvent, clip: EditClip, part: 'move' | 'l' | 'r') => {
    e.preventDefault();
    e.stopPropagation();
    setSel(clip.id);
    root.current?.focus();
    const x0 = e.clientX;
    ed.beginHold();
    const base = editRef.current;
    const ids = new Set(groupOf(base, clip.id).map((c) => c.id));
    const targets = snapTargets(base, ids, playhead());
    const snap = (t: number, alt: boolean) => (alt ? t : snapTime(t, targets, thr));
    dragWindow(
      (ev) => {
        const dt = (ev.clientX - x0) / pps;
        if (part === 'move') {
          const ns = clip.start + dt;
          const a = snap(ns, ev.altKey);
          const b = snap(ns + clip.duration, ev.altKey) - clip.duration;
          const start = a !== ns ? a : b;
          const lane = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>('[data-lane]');
          const track = lane && lane.dataset.kind === clip.kind ? Number(lane.dataset.track) : undefined;
          write(moveClip(base, clip.id, start, track));
        } else if (part === 'l') write(trimStart(base, clip.id, snap(clip.start + dt, ev.altKey)));
        else write(trimEnd(base, clip.id, snap(clipEnd(clip) + dt, ev.altKey)));
      },
      () => ed.endHold(),
    );
  };

  const dragFade = (e: React.PointerEvent, clip: EditClip, part: 'fadeIn' | 'fadeOut' | 'loop') => {
    if (part === 'loop') return;
    e.preventDefault();
    e.stopPropagation();
    setSel(clip.id);
    const x0 = e.clientX;
    const base = editRef.current;
    ed.beginHold();
    dragWindow(
      (ev) => {
        const dt = (ev.clientX - x0) / pps;
        if (part === 'fadeIn') write(updateClip(base, clip.id, { fadeIn: Math.max(0, Math.min(clip.duration - clip.fadeOut, clip.fadeIn + dt)) }));
        else write(updateClip(base, clip.id, { fadeOut: Math.max(0, Math.min(clip.duration - clip.fadeIn, clip.fadeOut - dt)) }));
      },
      () => ed.endHold(),
    );
  };

  const step = pps >= 100 ? 1 : pps >= 40 ? 2 : pps >= 18 ? 5 : 10;
  const ticks: number[] = [];
  for (let t = 0; t <= total; t += step) ticks.push(t);

  if (!node) return null;
  const popClip = pop ? edit.clips.find((c) => c.id === pop) : undefined;
  return (
    <div ref={root} className={`rs-tl${collapsed ? ' is-collapsed' : ''}${sheet ? ' rs-tl--sheet' : ''}`} style={collapsed || sheet ? undefined : { height: h }} tabIndex={-1} role="region" aria-label="Media timeline">
      {!collapsed && !sheet && <div className="rs-tl__grip" onPointerDown={grip} role="separator" aria-orientation="horizontal" title="Drag to resize the editor" />}
      {sheet ? (
        <div className="rs-tl__head rs-tl__head--sheet">
          <button className="rs-btn rs-tl__tbtn rs-tl__addbtn" onClick={() => setAdding({ anchor: null })} title="Pick a picture or video from this project's media and add it to the edit">Add clip</button>
          <button className="rs-btn rs-tl__tbtn" onClick={split} title="Cut the selected clip at the play head">Split</button>
          <button className="rs-btn rs-tl__tbtn" onClick={() => setPop(sel)} disabled={!sel} aria-label="Opacity, volume and fades of the selected clip" title={sel ? 'Opacity, volume and fades' : 'Tap a clip first'}>Fades</button>
          <button className="rs-btn rs-btn--icon rs-tl__tbtn" onClick={remove} disabled={!sel} aria-label="Delete the selected clip" title={sel ? 'Delete the selected clip' : 'Tap a clip first'}><Icon name="trash" size={18} /></button>
          <span className="rs-tl__sp" />
          <button className="rs-btn rs-btn--icon rs-tl__tbtn" onClick={() => setPps((v) => Math.max(10, Math.round(v / 1.4)))} aria-label="Zoom out"><Icon name="minus" size={18} /></button>
          <button className="rs-btn rs-btn--icon rs-tl__tbtn" onClick={() => setPps((v) => Math.min(400, Math.round(v * 1.4)))} aria-label="Zoom in"><Icon name="plus" size={18} /></button>
          <button className="rs-btn rs-btn--icon rs-tl__tbtn" aria-label="More" aria-haspopup="menu" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMore({ x: r.right - 8, y: r.bottom + 2 }); }}><Icon name="more" size={18} /></button>
          {more && (
            <MenuPopup
              x={Math.max(8, more.x - 260)}
              y={more.y}
              onClose={() => setMore(null)}
              items={[
                { label: 'Set project length to this edit', checked: setsLength, onClick: () => ed.setParam(nodeId, 'setsLength', !setsLength) },
                { label: 'Reset zoom', onClick: () => setPps(60) },
              ]}
            />
          )}
        </div>
      ) : (
      <div className="rs-tl__head">
        <button className="rs-btn rs-btn--icon rs-btn--ghost" onClick={toggle} aria-expanded={!collapsed} title={collapsed ? 'Expand the editor' : 'Collapse the editor'}><span style={{ display: 'inline-flex', transform: collapsed ? 'rotate(180deg)' : undefined }}><Icon name="chevronDown" /></span></button>
        <span className="rs-caps">Edit{node.label ? ` · ${node.label}` : ''}</span>
        <span className="rs-tl__len rs-num" title="Length of the edit">{formatTime(end)}</span>
        <span className="rs-tl__sp" />
        {!collapsed && <>
          <button className="rs-btn" onClick={(e) => setAdding({ anchor: e.currentTarget.getBoundingClientRect() })} title="Pick a picture or video from this project's media and add it to the end of the edit"><Icon name="plus" /> Add clip</button>
          <button className={`rs-btn${setsLength ? ' is-on' : ''}`} onClick={() => ed.setParam(nodeId, 'setsLength', !setsLength)} aria-pressed={setsLength} title="The whole project (playback and export) becomes exactly as long as this edit.">Set project length</button>
          <button className="rs-btn" onClick={split} title="Cut the selected clip at the playhead (S)">Split</button>
          <button className="rs-btn" onClick={remove} disabled={!sel} title="Delete the selected clip (Del)"><Icon name="trash" /></button>
          <div style={{ width: 120 }}><NumberField label="Zoom" min={10} max={400} integer value={pps} defaultValue={60} onChange={setPps} /></div>
        </>}
        <button className="rs-btn rs-btn--icon rs-btn--ghost" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
      </div>
      )}
      {!collapsed && <div className="rs-tl__body">
        <div ref={heads} className="rs-tl__heads" style={{ width: headW }}>
          <div className="rs-tl__corner" style={{ height: RULER }} />
          {lanes.map((l, i) => (
            <div key={`${l.kind}${l.track}`} className={`rs-tl__thead${i === nV ? ' rs-tl__lane--split' : ''}`} style={{ height: TRACK_H }}>
              <div className="rs-tl__trow">
                <Icon name={l.kind === 'video' ? 'video' : 'audio'} size={13} />
                <span className="rs-tl__lbl rs-num">{l.kind === 'video' ? 'V' : 'A'}{l.track + 1}</span>
              </div>
              {l.kind === 'video' && l.track === nV - 1 && <span className="rs-tl__front">front</span>}
            </div>
          ))}
        </div>
        <div className="rs-tl__scroll" onScroll={(e) => { if (heads.current) heads.current.scrollTop = e.currentTarget.scrollTop; }}>
          <div className="rs-tl__canvas" style={{ width: total * pps }}>
            <div
              className="rs-tl__ruler"
              style={{ height: RULER }}
              onPointerDown={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                const seek = (cx: number) => io.player.seek(Math.max(0, (cx - r.left) / pps));
                seek(e.clientX);
                dragWindow((ev) => seek(ev.clientX));
              }}
            >
              <div className="rs-tl__loop" style={{ width: project.duration * pps }} title="Project length" />
              {ticks.map((t) => (
                <span key={t} className="rs-tl__tick rs-num" style={{ left: t * pps }}>{t}s</span>
              ))}
            </div>
            {lanes.map((l, i) => (
              <div key={`${l.kind}${l.track}`} className={`rs-tl__lane${i === nV ? ' rs-tl__lane--split' : ''}`} data-lane={`${l.kind}${l.track}`} data-kind={l.kind} data-track={l.track} style={{ height: TRACK_H }} onPointerDown={(e) => { if (e.target === e.currentTarget) setSel(null); }}>
                <div className="rs-tl__loop rs-tl__loop--lane" style={{ width: project.duration * pps }} />
                {edit.clips.filter((c) => c.kind === l.kind && c.track === l.track).map((c) => (
                  <div
                    key={c.id}
                    className={`rs-tl__clip ${c.kind === 'video' ? 'rs-tl__clip--v' : 'rs-tl__clip--a'}${c.id === sel ? ' is-sel' : ''}${c.mute ? ' is-muted' : ''}`}
                    style={{ left: c.start * pps, width: Math.max(4, c.duration * pps) }}
                    onPointerDown={(e) => dragClip(e, c, 'move')}
                    onDoubleClick={() => setPop(c.id)}
                    {...menuProps(() => { setSel(c.id); return clipMenu(c); })}
                    title={`${c.name ?? (c.kind === 'video' ? 'Clip' : 'Sound')} · ${formatTime(c.start)} to ${formatTime(clipEnd(c))} · drag to move (Alt: no snap) · edges trim · S splits at the playhead · Del · double-click: opacity, fades`}
                  >
                    {c.kind === 'audio' && c.asset && <ClipWave clip={{ length: c.duration, offset: c.in, loop: false, srcLength: c.duration, asset: c.asset }} pps={pps} />}
                    <span className="rs-tl__edge rs-tl__edge--l" onPointerDown={(e) => dragClip(e, c, 'l')} />
                    <span className="rs-tl__cname">{c.name ?? (c.kind === 'video' ? 'Clip' : 'Sound')}</span>
                    <ClipHandles clip={{ length: c.duration, fadeIn: c.fadeIn, fadeOut: c.fadeOut, loop: false }} pps={pps} loopHandle={false} onGrab={(ev, part) => dragFade(ev, c, part)} />
                    <span className="rs-tl__edge rs-tl__edge--r" onPointerDown={(e) => dragClip(e, c, 'r')} />
                  </div>
                ))}
                {l.kind === 'video' && edit.clips.filter((c) => c.kind === 'video' && c.track === l.track && canAddTransition(edit, c.id)).map((c) => (
                  <CutHandle key={`cut-${c.id}`} clip={c} pps={pps} onOpen={openCutMenu} />
                ))}
                {l.kind === 'video' && (edit.transitions ?? []).map((tr) => {
                  const inc = edit.clips.find((c) => c.id === tr.at && c.kind === 'video' && c.track === l.track);
                  return inc ? (
                    <TransitionBlock
                      key={tr.id}
                      tr={tr}
                      cut={inc.start}
                      pps={pps}
                      selected={tr.id === trSel}
                      shadowed={shadowed.has(tr.id)}
                      onSelect={() => { setTrSel(tr.id); setPop(null); }}
                      onLength={(v) => ed.setTransitionLength(nodeId, tr.id, v)}
                      onHold={(on) => (on ? ed.beginHold() : ed.endHold())}
                    />
                  ) : null;
                })}
              </div>
            ))}
            {edit.clips.length === 0 && <div className="rs-tl__empty" style={{ position: 'absolute', left: 0, right: 0, top: RULER + TRACK_H }}>{sheet ? 'Tap Add clip to put a picture or video here. Each one is added at the end.' : 'Click Add clip, or wire pictures into the Clips input of this node (and sounds into Sounds): each one is added at the end.'}</div>}
            <div className="rs-tl__end" style={{ left: end * pps }} title="End of the edit" />
            <div ref={head} className="rs-tl__playhead" />
          </div>
        </div>
      </div>}
      {adding && <AddPicker title="Add clip" groups={PICTURE_GROUPS} accept="image/*,video/*" emptyText="No pictures or videos in this project yet. Import one from your device." anchor={sheet ? null : adding.anchor} onPick={addClipFrom} onClose={() => setAdding(null)} />}
      {!collapsed && popClip && (
        <div className="rs-tl__pop" style={sheet ? { left: 8, right: 8, bottom: 8, width: 'auto' } : { right: 12, top: 36 }} onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
          <div className="rs-caps"><span>{popClip.name ?? 'Clip'}</span><button className="rs-btn rs-btn--icon rs-btn--ghost" onClick={() => setPop(null)} aria-label="Close"><Icon name="close" size={12} /></button></div>
          <NumberField label={popClip.kind === 'video' ? 'Opacity' : 'Volume'} unit="%" step={1} min={0} max={200} integer value={Math.round(popClip.level * 100)} defaultValue={100} onChange={(v) => write(updateClip(edit, popClip.id, { level: v / 100 }))} />
          <NumberField label="Fade in" step={0.01} min={0} unit="s" value={Number(popClip.fadeIn.toFixed(3))} defaultValue={0} onChange={(v) => write(updateClip(edit, popClip.id, { fadeIn: Math.max(0, Math.min(popClip.duration - popClip.fadeOut, v)) }))} />
          <NumberField label="Fade out" step={0.01} min={0} unit="s" value={Number(popClip.fadeOut.toFixed(3))} defaultValue={0} onChange={(v) => write(updateClip(edit, popClip.id, { fadeOut: Math.max(0, Math.min(popClip.duration - popClip.fadeIn, v)) }))} />
          <div className="rs-insp__actions">
            <button className={`rs-btn${popClip.mute ? ' is-on' : ''}`} onClick={() => write(updateClip(edit, popClip.id, { mute: !popClip.mute }))}>Mute clip</button>
          </div>
        </div>
      )}
      {!collapsed && selTr && (
        <TransitionPanel
          tr={selTr}
          edit={edit}
          sources={sources}
          shadowed={shadowed.has(selTr.id)}
          sheet={sheet}
          onClose={() => setTrSel(null)}
          onLength={(v) => ed.setTransitionLength(nodeId, selTr.id, v)}
          onSource={(w) => ed.setTransitionSource(nodeId, selTr.id, w)}
          onOpenGraph={() => openOnGraph(selTr.id)}
          onRemove={() => { ed.removeTransition(nodeId, selTr.id); setTrSel(null); ed.toast('Removed the transition from this cut. Its frame stays on the graph.', 'info'); }}
        />
      )}
      {cutMenu && (
        <MenuPopup
          x={cutMenu.x}
          y={cutMenu.y}
          onClose={() => setCutMenu(null)}
          items={[
            ...sources.map((s) => ({ label: `Use ${s.label}`, onClick: () => addTransitionAt(cutMenu.clip, s.wire) } as MenuItem)),
            { label: sources.length ? 'New transition' : 'Add transition', onClick: () => addTransitionAt(cutMenu.clip) },
          ]}
        />
      )}
      {!collapsed && <div className="rs-tl__foot rs-insp__hint">Higher video tracks are in front · clips overlapping on one track cross-dissolve · + on a cut adds a transition · drag to move, edges trim, S splits at the playhead, Del removes · Alt = no snapping · dashed line = end of the edit</div>}
    </div>
  );
}
