import { useEffect, useRef, useState } from 'react';
import {
  addAudioClip,
  addMidiClip,
  addTrack,
  clipEnd,
  duplicateClip,
  gridSeconds,
  isMidiClip,
  moveClip,
  normalizeTimeline,
  removeClip,
  removeTrack,
  snapTime,
  splitClip,
  trimClipEnd,
  trimClipStart,
  updateClip,
  updateTrack,
  type Grid,
  type TimelineClip,
  type TimelineData,
} from '../../engine/audio/timeline';
import { Icon } from '../components/Icon';
import { MenuPopup, type MenuItem } from '../components/Menu';
import { menuProps } from '../menus/menuRegistry';
import { NumberField } from '../components/NumberField';
import { ASSET_MIME } from '../graph/gestures';
import { useApp, useEd } from '../store/context';
import { RecordButton } from './RecordButton';
import { usePanelFrame } from './panel';
import { ClipHandles, ClipWave } from './ClipParts';
import { AddPicker, SOUND_GROUPS } from './AddPicker';
import type { MediaItem } from '../lib/mediaFilter';
import { PianoRoll } from './PianoRoll';
import './timeline.css';

const TRACK_H = 52;
const HEAD_W = 210;
const HEAD_W_SHEET = 112;
const TRACK_H_SHEET = 64;
const RULER_H_SHEET = 36;

/** Shape detection (never a node id): a json `clips` param plus recordAudio / recordMidi inputs. */
export function isTimelineDef(def: { params: object; inputs: object } | undefined): boolean {
  if (!def) return false;
  const p = def.params as Record<string, { type?: string }>;
  const i = def.inputs as Record<string, unknown>;
  return p.clips?.type === 'json' && 'recordAudio' in i && 'recordMidi' in i;
}

/**
 * Arrangement-style editor: tracks, clips (move, trim, split, duplicate, delete), arm / mute / solo, recording.
 * `sheet` (phone): fills the PhoneEditorSheet: one toolbar row (Record, Split, Edit, Delete, zoom -/+, "..."), taller tracks, a
 * tappable track header that opens the track's settings, 40 px trim hit areas, and the piano roll opens inside the sheet. Nothing
 * needs hover, right-click or double-click: "Edit" replaces double-click, "..." holds "Add MIDI clip".
 */
export function TimelineEditor({ nodeId, onClose, sheet = false }: { nodeId: string; onClose: () => void; sheet?: boolean }) {
  const { ed, io } = useApp();
  const node = useEd((s) => s.graph.nodes.find((n) => n.id === nodeId));
  const project = useEd((s) => s.graph.project);
  const armed = useEd((s) => s.armed);
  const [pps, setPps] = useState(60); // pixels per second
  const frame = usePanelFrame();
  const { h, toggle, grip } = frame;
  const collapsed = sheet ? false : frame.collapsed;
  const [sel, setSel] = useState<string | null>(null);
  const [roll, setRoll] = useState<string | null>(null);
  const [pop, setPop] = useState<string | null>(null);
  const [trackPop, setTrackPop] = useState<string | null>(null);
  const [more, setMore] = useState<{ x: number; y: number } | null>(null);
  const [adding, setAdding] = useState<{ anchor: DOMRect | null } | null>(null);
  const heads = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const tl = normalizeTimeline(node?.params.clips);
  const tlRef = useRef(tl);
  tlRef.current = tl;
  const bpm = Number(node?.params.bpm ?? 120);
  const grid = (String(node?.params.quantize ?? '1/16') as Grid) || 'off';
  const total = Math.max(project.duration, ...tl.clips.map(clipEnd), 4) + 2;
  const write = (next: TimelineData) => ed.setParam(nodeId, 'clips', next);
  const trackH = sheet ? TRACK_H_SHEET : TRACK_H;
  const rulerH = sheet ? RULER_H_SHEET : undefined;
  const selClip = sel ? tl.clips.find((c) => c.id === sel) : undefined;
  const removeSelClip = () => { if (!sel) return; write(removeClip(tlRef.current, sel)); setSel(null); setPop(null); };
  const splitSel = () => {
    const at = io.player.getState().seconds;
    const list = tlRef.current.clips;
    const c = (sel ? list.find((x) => x.id === sel) : undefined) ?? list.find((x) => at > x.start && at < clipEnd(x));
    if (c && at > c.start && at < clipEnd(c)) write(splitClip(tlRef.current, c.id, at).timeline);
    else ed.toast('Move the play head over a clip first (tap the ruler).', 'info');
  };
  const duplicateSel = () => { if (!sel) return; const r = duplicateClip(tlRef.current, sel); write(r.timeline); setSel(r.clip.id); };
  /**
   * "Add sound": the picked file as a clip at the play head, on the selected audio track (else the first one; a track is made if there is
   * none). The same addAudioClip + one setParam as dropping a file from the Media panel, so it is one undo step.
   */
  const addSoundHere = (item: MediaItem) => {
    let next = tlRef.current;
    const selTrack = selClip && next.tracks.find((t) => t.id === selClip.track && t.kind === 'audio');
    let track = selTrack ?? next.tracks.find((t) => t.kind === 'audio');
    if (!track) { const r = addTrack(next, 'audio'); next = r.timeline; track = r.track; }
    const len = item.duration || 1;
    const r = addAudioClip(next, { track: track.id, start: snapTime(io.player.getState().seconds, bpm, grid), length: len, asset: item.id, name: item.name });
    write(r.timeline);
    setSel(r.clip.id);
    setAdding(null);
    ed.toast(`Added "${item.name}" at the play head.`, 'ok');
  };
  /** A new empty MIDI clip at the play head, on the selected MIDI track (else the first one; a track is made if there is none). */
  const addMidiHere = () => {
    let next = tlRef.current;
    const selTrack = selClip && next.tracks.find((t) => t.id === selClip.track && t.kind === 'midi');
    let track = selTrack ?? next.tracks.find((t) => t.kind === 'midi');
    if (!track) { const r = addTrack(next, 'midi'); next = r.timeline; track = r.track; }
    const b = 60 / bpm;
    const r = addMidiClip(next, { track: track.id, start: snapTime(io.player.getState().seconds, bpm, grid), length: b * 4, name: 'MIDI clip' });
    write(r.timeline);
    setSel(r.clip.id);
    setRoll(r.clip.id);
  };

  // playhead without React per frame
  useEffect(() => {
    const place = () => {
      if (head.current) head.current.style.transform = `translateX(${io.player.getState().seconds * pps}px)`;
    };
    place();
    return io.player.subscribe(place);
  }, [io, pps]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === 'INPUT' || t.tagName === 'SELECT') return;
      if (!sel) return;
      const clip = tlRef.current.clips.find((c) => c.id === sel);
      if (!clip) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        write(removeClip(tlRef.current, sel));
        setSel(null);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        const r = duplicateClip(tlRef.current, sel);
        write(r.timeline);
        setSel(r.clip.id);
      } else if (e.key.toLowerCase() === 's' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'e')) {
        e.preventDefault();
        const at = io.player.getState().seconds;
        if (at > clip.start && at < clipEnd(clip)) write(splitClip(tlRef.current, sel, at).timeline);
      }
    };
    const el = scroller.current?.closest('.rs-tl');
    el?.addEventListener('keydown', key as EventListener);
    return () => el?.removeEventListener('keydown', key as EventListener);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel, nodeId]);

  /** The right-click / long-press menu of one clip. */
  const clipMenu = (c: TimelineClip): MenuItem[] => {
    const at = io.player.getState().seconds;
    const inside = at > c.start && at < clipEnd(c);
    return [
      { label: 'Split at the play head', shortcut: 'S', disabled: !inside, reason: 'Move the play head over this clip first', onClick: () => write(splitClip(tlRef.current, c.id, at).timeline) },
      { label: 'Duplicate', icon: 'copy', shortcut: 'Ctrl+D', onClick: () => { const r = duplicateClip(tlRef.current, c.id); write(r.timeline); setSel(r.clip.id); } },
      { label: isMidiClip(c) ? 'Open the piano roll' : 'Gain, fades and loop…', onClick: () => (isMidiClip(c) ? setRoll(c.id) : setPop(c.id)) },
      { sep: true },
      { label: 'Delete', icon: 'trash', shortcut: 'Del', onClick: () => { write(removeClip(tlRef.current, c.id)); setSel(null); } },
    ];
  };

  const snap = (t: number, alt: boolean) => (alt ? t : snapTime(t, bpm, grid));

  const dragClip = (e: React.PointerEvent, clip: TimelineClip, part: 'move' | 'l' | 'r') => {
    e.preventDefault();
    e.stopPropagation();
    setSel(clip.id);
    const x0 = e.clientX;
    ed.beginHold();
    const base = tlRef.current;
    const mv = (ev: PointerEvent) => {
      const dt = (ev.clientX - x0) / pps;
      try {
        if (part === 'move') {
          const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>('[data-lane]');
          const lane = el?.dataset.lane;
          const target = lane && base.tracks.find((t) => t.id === lane && (t.kind === 'midi') === isMidiClip(clip)) ? lane : undefined;
          write(moveClip(base, clip.id, snap(clip.start + dt, ev.altKey), target));
        } else if (part === 'l') write(trimClipStart(base, clip.id, snap(clip.start + dt, ev.altKey)));
        else write(trimClipEnd(base, clip.id, snap(clipEnd(clip) + dt, ev.altKey)));
      } catch {
        /* a move to an incompatible track is ignored */
      }
    };
    const up = () => {
      window.removeEventListener('pointermove', mv);
      window.removeEventListener('pointerup', up);
      ed.endHold();
    };
    window.addEventListener('pointermove', mv);
    window.addEventListener('pointerup', up);
  };

  /** Fade corners and the loop handle: one undo step per gesture. A click on the loop handle toggles looping. */
  const dragPart = (e: React.PointerEvent, clip: TimelineClip, part: 'fadeIn' | 'fadeOut' | 'loop') => {
    e.preventDefault();
    e.stopPropagation();
    setSel(clip.id);
    const x0 = e.clientX;
    let moved = false;
    const base = tlRef.current;
    ed.beginHold();
    const mv = (ev: PointerEvent) => {
      const dt = (ev.clientX - x0) / pps;
      if (Math.abs(ev.clientX - x0) > 3) moved = true;
      if (!moved) return;
      if (part === 'fadeIn') write(updateClip(base, clip.id, { fadeIn: Math.max(0, Math.min(clip.length - clip.fadeOut, clip.fadeIn + dt)) }));
      else if (part === 'fadeOut') write(updateClip(base, clip.id, { fadeOut: Math.max(0, Math.min(clip.length - clip.fadeIn, clip.fadeOut - dt)) }));
      else write(updateClip(base, clip.id, { loop: true, srcLength: clip.srcLength ?? clip.length, length: Math.max(0.05, snap(clipEnd(clip) + dt, ev.altKey) - clip.start) }));
    };
    const up = () => {
      window.removeEventListener('pointermove', mv);
      window.removeEventListener('pointerup', up);
      if (!moved && part === 'loop') write(updateClip(base, clip.id, clip.loop ? { loop: false } : { loop: true, srcLength: clip.srcLength ?? clip.length }));
      ed.endHold();
    };
    window.addEventListener('pointermove', mv);
    window.addEventListener('pointerup', up);
  };

  const dropOn = (e: React.DragEvent, trackId: string) => {
    const raw = e.dataTransfer.getData(ASSET_MIME);
    if (!raw) return;
    e.preventDefault();
    const track = tl.tracks.find((t) => t.id === trackId);
    if (track?.kind !== 'audio') return ed.toast('Drop audio on an audio track.', 'error');
    const lane = e.currentTarget.getBoundingClientRect();
    const start = snap(Math.max(0, (e.clientX - lane.left) / pps), e.altKey);
    let next = tl;
    let at = start;
    for (const id of JSON.parse(raw) as string[]) {
      const info = io.library.list().find((a) => a.id === id);
      if (!info || info.kind !== 'audio') continue;
      next = addAudioClip(next, { track: trackId, start: at, length: info.duration || 1, asset: id, name: info.name }).timeline;
      at += info.duration || 1;
    }
    write(next);
  };

  const ticks: number[] = [];
  const beat = 60 / bpm;
  const step = pps * beat < (sheet ? 56 : 24) ? beat * 4 : beat;
  for (let t = 0; t <= total; t += step) ticks.push(t);

  if (!node) return null;
  return (
    <div className={`rs-tl${collapsed ? ' is-collapsed' : ''}${sheet ? ' rs-tl--sheet' : ''}`} style={collapsed || sheet ? undefined : { height: h }} tabIndex={-1} role="region" aria-label="Timeline">
      {!collapsed && !sheet && <div className="rs-tl__grip" onPointerDown={grip} role="separator" aria-orientation="horizontal" title="Drag to resize the timeline" />}
      {sheet ? (
        <div className="rs-tl__head rs-tl__head--sheet">
          <RecordButton nodeId={nodeId} compact />
          <button className="rs-btn rs-tl__tbtn rs-tl__addbtn" onClick={() => setAdding({ anchor: null })} title="Pick a sound from this project's media and add it at the play head">Add sound</button>
          <button className="rs-btn rs-tl__tbtn" onClick={splitSel} title="Cut the selected clip at the play head">Split</button>
          <button className="rs-btn rs-tl__tbtn" onClick={() => selClip && (isMidiClip(selClip) ? setRoll(selClip.id) : setPop(selClip.id))} disabled={!selClip} aria-label={selClip && isMidiClip(selClip) ? 'Edit the notes of the selected clip' : 'Gain, fades and loop of the selected clip'} title={selClip ? 'Edit the selected clip' : 'Tap a clip first'}>{selClip && isMidiClip(selClip) ? 'Notes' : 'Edit'}</button>
          <button className="rs-btn rs-btn--icon rs-tl__tbtn" onClick={removeSelClip} disabled={!sel} aria-label="Delete the selected clip" title={sel ? 'Delete the selected clip' : 'Tap a clip first'}><Icon name="trash" size={18} /></button>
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
                { label: 'Add an audio track', onClick: () => write(addTrack(tlRef.current, 'audio').timeline) },
                { label: 'Add a MIDI track', onClick: () => write(addTrack(tlRef.current, 'midi').timeline) },
                { label: 'Add a MIDI clip at the play head', onClick: addMidiHere },
                { sep: true },
                { label: 'Duplicate the selected clip', icon: 'copy', disabled: !sel, reason: 'Tap a clip first', onClick: duplicateSel },
                { label: 'Reset zoom', onClick: () => setPps(60) },
              ]}
            />
          )}
        </div>
      ) : (
      <div className="rs-tl__head">
        <button className="rs-btn rs-btn--icon rs-btn--ghost" onClick={toggle} aria-expanded={!collapsed} title={collapsed ? 'Expand the timeline' : 'Collapse the timeline'}><span style={{ display: 'inline-flex', transform: collapsed ? 'rotate(180deg)' : undefined }}><Icon name="chevronDown" /></span></button>
        <span className="rs-caps">Timeline{node.label ? ` · ${node.label}` : ''}</span>
        <RecordButton nodeId={nodeId} />
        {!collapsed && <button className="rs-btn" onClick={(e) => setAdding({ anchor: e.currentTarget.getBoundingClientRect() })} title="Pick a sound from this project's media and add it at the play head (or drag it from the Media panel)"><Icon name="plus" /> Add sound</button>}
        <span className="rs-tl__sp" />
        {!collapsed && <>
        <button className="rs-btn" onClick={() => write(addTrack(tl, 'audio').timeline)}><Icon name="plus" /> Audio track</button>
        <button className="rs-btn" onClick={() => write(addTrack(tl, 'midi').timeline)}><Icon name="plus" /> MIDI track</button>
        <div style={{ width: 120 }}><NumberField label="Zoom" min={10} max={400} integer value={pps} defaultValue={60} onChange={setPps} /></div>
        </>}
        <button className="rs-btn rs-btn--icon rs-btn--ghost" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
      </div>
      )}
      {!collapsed && <div className="rs-tl__body">
        <div ref={heads} className="rs-tl__heads" style={{ width: sheet ? HEAD_W_SHEET : HEAD_W }}>
          <div className="rs-tl__corner" style={rulerH ? { height: rulerH } : undefined} />
          {tl.tracks.map((t) => sheet ? (
            <button key={t.id} className="rs-tl__thead rs-tl__thead--btn" style={{ height: trackH }} onClick={() => setTrackPop(t.id)} aria-label={`Track ${t.name}: settings`}>
              <span className="rs-tl__trow"><Icon name={t.kind === 'midi' ? 'midi' : 'audio'} size={14} /><span className="rs-tl__tname">{t.name}</span></span>
              <span className="rs-tl__tchips">
                {t.mute && <b>Muted</b>}{t.solo && <b>Solo</b>}{armed?.track === t.id && <b className="is-rec">Armed</b>}
                {!t.mute && !t.solo && armed?.track !== t.id && <i>Tap for settings</i>}
              </span>
            </button>
          ) : (
            <div key={t.id} className="rs-tl__thead" style={{ height: TRACK_H }}>
              <div className="rs-tl__trow">
                <Icon name={t.kind === 'midi' ? 'midi' : 'audio'} size={13} />
                <input className="rs-tl__name" value={t.name} aria-label="Track name" onKeyDown={(e) => e.stopPropagation()} onChange={(e) => write(updateTrack(tl, t.id, { name: e.target.value }))} />
                <button className={`rs-tl__b${t.mute ? ' is-on' : ''}`} title="Mute" onClick={() => write(updateTrack(tl, t.id, { mute: !t.mute }))}>M</button>
                <button className={`rs-tl__b${t.solo ? ' is-on' : ''}`} title="Solo" onClick={() => write(updateTrack(tl, t.id, { solo: !t.solo }))}>S</button>
                <button
                  className={`rs-tl__b rs-tl__rec${armed?.track === t.id ? ' is-on' : ''}`}
                  title={armed?.track === t.id ? 'Armed for recording: click to disarm' : 'Arm this track for recording'}
                  onClick={() => ed.armTrack(nodeId, armed?.track === t.id ? null : { track: t.id, kind: t.kind })}
                >●</button>
                <button className="rs-tl__b" title="Remove track" onClick={() => { write(removeTrack(tl, t.id)); }}>×</button>
              </div>
              {t.kind === 'audio' && (
                <div className="rs-tl__trow">
                  <div style={{ flex: 1 }}><NumberField label="Gain" step={0.5} unit="db" value={t.gain} defaultValue={0} onChange={(v) => write(updateTrack(tl, t.id, { gain: v }))} /></div>
                  <div style={{ flex: 1 }}><NumberField label="Pan" min={-1} max={1} step={0.05} value={t.pan} defaultValue={0} onChange={(v) => write(updateTrack(tl, t.id, { pan: v }))} /></div>
                </div>
              )}
            </div>
          ))}
        </div>
        <div className="rs-tl__scroll" ref={scroller} onScroll={sheet ? (e) => { if (heads.current) heads.current.scrollTop = e.currentTarget.scrollTop; } : undefined}>
          <div className="rs-tl__canvas" style={{ width: total * pps }}>
            <div
              className="rs-tl__ruler"
              style={rulerH ? { height: rulerH } : undefined}
              onPointerDown={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                const seek = (cx: number) => io.player.seek(Math.max(0, (cx - r.left) / pps));
                seek(e.clientX);
                const mv = (ev: PointerEvent) => seek(ev.clientX);
                const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
                window.addEventListener('pointermove', mv);
                window.addEventListener('pointerup', up);
              }}
            >
              <div className="rs-tl__loop" style={{ width: project.duration * pps }} title="Project loop" />
              {ticks.map((t) => (
                <span key={t} className="rs-tl__tick rs-num" style={{ left: t * pps }}>{Number(t.toFixed(2))}s</span>
              ))}
            </div>
            {tl.tracks.map((t) => (
              <div key={t.id} className="rs-tl__lane" data-lane={t.id} style={{ height: trackH }} onDragOver={(e) => e.dataTransfer.types.includes(ASSET_MIME) && e.preventDefault()} onDrop={(e) => dropOn(e, t.id)} onDoubleClick={t.kind === 'midi' ? (e) => {
                if (e.target !== e.currentTarget && !(e.target as HTMLElement).classList.contains('rs-tl__loop')) return;
                const lane = e.currentTarget.getBoundingClientRect();
                const r = addMidiClip(tl, { track: t.id, start: snap(Math.max(0, (e.clientX - lane.left) / pps), e.altKey), length: beat * 4, name: 'MIDI clip' });
                write(r.timeline);
                setSel(r.clip.id);
                setRoll(r.clip.id);
              } : undefined} title={t.kind === 'midi' ? 'Double-click an empty spot to add a MIDI clip' : undefined}>
                <div className="rs-tl__loop rs-tl__loop--lane" style={{ width: project.duration * pps }} />
                {tl.clips.filter((c) => c.track === t.id).map((c) => (
                  <div
                    key={c.id}
                    className={`rs-tl__clip${c.id === sel ? ' is-sel' : ''}${isMidiClip(c) ? ' is-midi' : ''}${c.muted ? ' is-muted' : ''}`}
                    style={{ left: c.start * pps, width: Math.max(4, c.length * pps) }}
                    onPointerDown={(e) => dragClip(e, c, 'move')}
                    onDoubleClick={() => (isMidiClip(c) ? setRoll(c.id) : setPop(c.id))}
                    {...menuProps(() => { setSel(c.id); return clipMenu(c); })}
                    title={`${c.name ?? (isMidiClip(c) ? 'MIDI clip' : 'Audio clip')} · drag to move (Alt: no snap) · edges trim · Del · Ctrl+D · S splits at the playhead · double-click: ${isMidiClip(c) ? 'piano roll' : 'gain, fades, loop'}`}
                  >
                    {!isMidiClip(c) && c.asset && <ClipWave clip={c} pps={pps} />}
                    <span className="rs-tl__edge rs-tl__edge--l" onPointerDown={(e) => dragClip(e, c, 'l')} />
                    <span className="rs-tl__cname">{c.name ?? (isMidiClip(c) ? 'MIDI' : 'Audio')}</span>
                    {isMidiClip(c) && (c.notes ?? []).slice(0, 400).map((n, i) => (
                      <i key={i} className="rs-tl__note" style={{ left: `${(n.t / Math.max(0.001, c.srcLength ?? c.length)) * 100}%`, width: `${Math.max(0.5, (n.d / Math.max(0.001, c.srcLength ?? c.length)) * 100)}%`, bottom: `${(n.note / 127) * 70 + 4}%`, opacity: 0.4 + n.vel * 0.6 }} />
                    ))}
                    <ClipHandles clip={c} pps={pps} onGrab={(ev, part) => dragPart(ev, c, part)} />
                    <span className="rs-tl__edge rs-tl__edge--r" onPointerDown={(e) => dragClip(e, c, 'r')} />
                  </div>
                ))}
              </div>
            ))}
            {tl.tracks.length === 0 && <div className="rs-tl__empty" style={sheet ? { position: 'absolute', left: 0, right: 0, top: RULER_H_SHEET } : undefined}>{sheet ? 'Tap the ... button to add an audio or MIDI track, then record or add sounds.' : 'Add an audio or MIDI track, then drop sounds from the Media panel or record.'}</div>}
            <div ref={head} className="rs-tl__playhead" />
          </div>
        </div>
      </div>}
      {!collapsed && pop && tl.clips.find((c) => c.id === pop) && (() => {
        const c = tl.clips.find((x) => x.id === pop)!;
        return (
          <div className="rs-tl__pop" style={sheet ? { left: 8, right: 8, bottom: 8, width: 'auto' } : { right: 12, top: 36 }} onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
            <div className="rs-caps"><span>{c.name ?? 'Audio clip'}</span><button className="rs-btn rs-btn--icon rs-btn--ghost" onClick={() => setPop(null)} aria-label="Close"><Icon name="close" size={12} /></button></div>
            <NumberField label="Gain" step={0.5} min={-60} max={24} unit="db" value={c.gain} defaultValue={0} onChange={(v) => write(updateClip(tl, c.id, { gain: v }))} />
            <NumberField label="Fade in" step={0.01} min={0} unit="s" value={Number(c.fadeIn.toFixed(3))} defaultValue={0} onChange={(v) => write(updateClip(tl, c.id, { fadeIn: Math.max(0, Math.min(c.length - c.fadeOut, v)) }))} />
            <NumberField label="Fade out" step={0.01} min={0} unit="s" value={Number(c.fadeOut.toFixed(3))} defaultValue={0} onChange={(v) => write(updateClip(tl, c.id, { fadeOut: Math.max(0, Math.min(c.length - c.fadeIn, v)) }))} />
            <div className="rs-insp__actions">
              <button className={`rs-btn${c.loop ? ' is-on' : ''}`} onClick={() => write(updateClip(tl, c.id, c.loop ? { loop: false } : { loop: true, srcLength: c.srcLength ?? c.length }))}>Loop</button>
              <button className={`rs-btn${c.muted ? ' is-on' : ''}`} onClick={() => write(updateClip(tl, c.id, { muted: !c.muted }))}>Mute clip</button>
            </div>
          </div>
        );
      })()}
      {!collapsed && sheet && trackPop && tl.tracks.find((t) => t.id === trackPop) && (() => {
        const t = tl.tracks.find((x) => x.id === trackPop)!;
        const isArmed = armed?.track === t.id;
        return (
          <div className="rs-tl__pop" style={{ left: 8, right: 8, bottom: 8, width: 'auto' }} onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
            <div className="rs-caps"><span>Track</span><button className="rs-btn rs-btn--icon rs-btn--ghost" onClick={() => setTrackPop(null)} aria-label="Close"><Icon name="close" size={14} /></button></div>
            <input className="rs-tl__tinput" value={t.name} aria-label="Track name" onChange={(e) => write(updateTrack(tl, t.id, { name: e.target.value }))} />
            <div className="rs-insp__actions">
              <button className={`rs-btn${t.mute ? ' is-on' : ''}`} onClick={() => write(updateTrack(tl, t.id, { mute: !t.mute }))} aria-pressed={t.mute}>Mute</button>
              <button className={`rs-btn${t.solo ? ' is-on' : ''}`} onClick={() => write(updateTrack(tl, t.id, { solo: !t.solo }))} aria-pressed={t.solo}>Solo</button>
              <button className={`rs-btn${isArmed ? ' is-on' : ''}`} onClick={() => ed.armTrack(nodeId, isArmed ? null : { track: t.id, kind: t.kind })} aria-pressed={isArmed}>Record here</button>
            </div>
            {t.kind === 'audio' && <>
              <NumberField label="Gain" step={0.5} unit="db" value={t.gain} defaultValue={0} onChange={(v) => write(updateTrack(tl, t.id, { gain: v }))} />
              <NumberField label="Pan" min={-1} max={1} step={0.05} value={t.pan} defaultValue={0} onChange={(v) => write(updateTrack(tl, t.id, { pan: v }))} />
            </>}
            <div className="rs-insp__actions"><button className="rs-btn rs-btn--danger" onClick={() => { write(removeTrack(tl, t.id)); setTrackPop(null); }}>Remove track</button></div>
          </div>
        );
      })()}
      {adding && <AddPicker title="Add sound" groups={SOUND_GROUPS} accept="audio/*" emptyText="No sounds in this project yet. Import one from your device." anchor={sheet ? null : adding.anchor} onPick={addSoundHere} onClose={() => setAdding(null)} />}
      {!collapsed && roll && <PianoRoll clipId={roll} tl={tl} bpm={bpm} grid={grid} write={write} onClose={() => setRoll(null)} sheet={sheet} />}
      {!collapsed && <div className="rs-tl__foot rs-insp__hint">Grid {gridSeconds(bpm, grid) > 0 ? `1/${String(grid).split('/')[1]} note` : 'off'} · {bpm} BPM · shaded area = project loop · click the ruler to seek</div>}
    </div>
  );
}
