import type { InputSchema, OutputSchema } from '../../engine/types';
import { effectiveDuration } from '../../engine/graph';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { MemoryMeter } from './MemoryMeter';
import { ProcessesButton } from './ProcessesButton';
import { Icon } from '../components/Icon';
import { NumberField } from '../components/NumberField';
import { FPS_HINT, LOOP_HINT, clockFieldView, lengthHint, patchLoop, patchLoops } from './clockFields';
import { formatTime } from '../lib/drag';
import { scrubPosition } from '../lib/keying';
import { soundToWire } from '../lib/exportSound';
import { useApp, useEd, usePlayer } from '../store/context';
import { useKeyboardTarget } from '../playKeys';
import { RecordButton } from '../timeline/RecordButton';
import { RenderPause } from './RenderPause';
import { FillCacheSwitch } from './FillCacheSwitch';
import { AudioOutputSelect } from './AudioOutputSelect';
import { GoLiveButton } from '../stream/GoLiveDialog';
import { VirtualOutButton } from '../virtual-out/VirtualOutDialog';
import '../palette/studio.css';
import './transport.css';


/** The "..." button of a narrow transport bar: a small panel with the fields that did not fit. */
function MoreFields({ children }: { children: ReactNode }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const pop = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!at) return;
    const down = (e: PointerEvent) => {
      if (!pop.current?.contains(e.target as Node) && !(e.target as Element).closest?.('.rs-tp__more')) setAt(null);
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setAt(null);
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('keydown', key);
    };
  }, [at]);
  return (
    <>
      <button
        className={`rs-btn rs-btn--icon rs-tp__more${at ? ' is-on' : ''}`}
        title="More fields"
        aria-label="More fields"
        aria-haspopup="dialog"
        aria-expanded={!!at}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setAt(at ? null : { x: Math.max(8, Math.min(r.left, window.innerWidth - 248)), y: r.top });
        }}
      >
        <Icon name="more" />
      </button>
      {at && (
        <div ref={pop} className="rs-tp__morepop" role="dialog" aria-label="More fields" style={{ left: at.x, bottom: window.innerHeight - at.y + 6 }}>
          {children}
        </div>
      )}
    </>
  );
}

export function Transport() {
  const { io, ed } = useApp();
  const playing = usePlayer((s) => s.playing);
  const project = useEd((s) => s.graph.project);
  const hasAudio = useEd((s) => s.graph.nodes.some((n) => hasAudioSockets(io.registry.get(n.type))));
  const unwired = useEd((s) => !!soundToWire(s.graph, io.registry, (id) => io.library.assetInfo(id), s.item));
  const lengthSet = useEd((s) => effectiveDuration(s.graph, io.registry) !== null);
  const view = clockFieldView(project);
  const [volume, setVolume] = useState(1);
  const audio = usePlayer((s) => s.audio);
  const kbdTarget = useKeyboardTarget();
  // crowded bar: the lower-priority fields move behind a "..." button so nothing is clipped at the right edge.
  // level 0 = everything shown, 1 = Frames and Loops folded, 2 = the volume and sound output folded too.
  const bar = useRef<HTMLElement>(null);
  const [level, setLevel] = useState(0);
  const need = useRef<number[]>([0, 0]);
  const check = () => {
    const el = bar.current;
    if (!el) return;
    const over = el.scrollWidth > el.clientWidth + 1;
    if (over && level < 2) {
      need.current[level] = el.scrollWidth;
      setLevel(level + 1);
    } else if (!over && level > 0 && el.clientWidth >= need.current[level - 1]!) setLevel(level - 1);
  };
  useEffect(check);
  useEffect(() => {
    const el = bar.current;
    if (!el) return;
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  });
  const narrow = level >= 1;
  const kbdName = useEd((s) => {
    const n = s.graph.nodes.find((x) => x.id === kbdTarget);
    return n ? n.label || io.registry.get(n.type)?.title || n.type : '';
  });

  return (
    <footer className="rs-tp" ref={bar} data-level={level}>
      <div className="rs-tp__group">
        <button className="rs-btn rs-btn--icon" onClick={() => io.player.step(-1)} title="Previous frame (←)"><Icon name="stepBack" /></button>
        <button className={`rs-btn rs-btn--icon rs-tp__play${playing ? ' is-on' : ''}`} onClick={() => io.player.toggle()} title={playing ? 'Pause (Space)' : 'Play (Space)'}>
          <Icon name={playing ? 'pause' : 'play'} size={18} />
        </button>
        <button className="rs-btn rs-btn--icon" onClick={() => io.player.step(1)} title="Next frame (→)"><Icon name="stepFwd" /></button>
        <button
          className={`rs-btn rs-tp__loop${project.loop && !project.keepGoing ? ' is-on' : ''}${project.keepGoing ? ' is-na' : ''}`}
          onClick={() => ed.setProject({ loop: !project.loop })}
          role="switch"
          aria-checked={project.loop}
          title="One-click looping: when on, every animated node repeats exactly over the Loop length, so the last frame flows into the first."
        >
          <Icon name="loop" />
          <span>LOOP</span>
          <span className="rs-tp__loopstate">{project.loop ? 'ON' : 'OFF'}</span>
        </button>
        <button
          className={`rs-btn rs-tp__keep${project.keepGoing ? ' is-on' : ''}`}
          onClick={() => ed.setProject({ keepGoing: !project.keepGoing })}
          role="switch"
          aria-checked={!!project.keepGoing}
          title="Time keeps running and never starts over. Things inside a Repeat node still loop on their own. Exports still use the Length."
        >
          <span>KEEP GOING</span>
          <span className="rs-tp__loopstate">{project.keepGoing ? 'ON' : 'OFF'}</span>
        </button>
        <RenderPause />
      </div>

      <Readout />
      <Scrubber />
      <FillCacheSwitch />

      <div className="rs-tp__group">
        <div className="rs-tp__field rs-tp__field--wide"><NumberField label="Loop" value={view.loopSeconds} min={0.1} max={600} step={0.1} unit="s" defaultValue={4} title={LOOP_HINT} onChange={(v) => ed.setProject(patchLoop(project, v, lengthSet))} /></div>
        <div className="rs-tp__field"><NumberField label="FPS" value={project.fps} min={1} max={120} integer defaultValue={24} title={FPS_HINT} onChange={(v) => ed.setProject({ fps: v })} /></div>
        <div className="rs-tp__field rs-tp__field--wide">
          {view.length.whole ? (
            <NumberField label="Length" value={view.length.value} min={1} max={100} integer unit={view.length.unit} defaultValue={1} disabled={lengthSet} title={lengthHint(true, lengthSet)} onChange={(v) => ed.setProject(patchLoops(project, v))} />
          ) : (
            <NumberField label="Length" value={view.length.value} min={0.1} max={600} step={0.1} unit="s" defaultValue={view.loopSeconds} disabled={lengthSet} title={lengthHint(false, lengthSet)} onChange={(v) => ed.setProject({ duration: v })} />
          )}
        </div>
        <MoreFields>
          <div className="rs-tp__field rs-tp__field--wide"><NumberField label="Frames" value={Math.max(1, Math.round(project.duration * project.fps))} min={1} max={600 * project.fps} integer defaultValue={4 * project.fps} disabled={lengthSet} title={lengthSet ? 'The length follows the Media Timeline' : 'The project length counted in frames'} onChange={(v) => ed.setProject({ duration: v / project.fps })} /></div>
          {(project.loops ?? 1) > 1 && (
            <div className="rs-tp__field"><NumberField label="Export x" value={project.loops ?? 1} min={1} max={100} integer unit="cycles" defaultValue={1} title="An older setting: how many times the project plays in an exported video or sound file. It multiplies the Length. Also in the export dialog." onChange={(v) => ed.setProject({ loops: v })} /></div>
          )}
          {narrow && level >= 2 && (hasAudio || audio.needed) && (
            <>
              <div className="rs-tp__field">
                <NumberField label="Vol" value={volume} min={0} max={1} step={0.01} defaultValue={1} onChange={(v) => { setVolume(v); io.player.setVolume(v); }} />
              </div>
              <AudioOutputSelect />
            </>
          )}
        </MoreFields>
        <RecordButton compact />
        {kbdTarget && (
          <span className="rs-tp__kbd" title="Computer keys play the selected node: A–; notes, 1–9 octave, Z/X octave down/up, C/V softer/harder. Esc or deselect to release the keys.">
            <Icon name="keyboard" size={14} /> Keyboard plays {kbdName}
          </span>
        )}
        {(hasAudio || audio.needed) && (
          <>
            {!audio.running && !audio.interrupted ? (
              <button
                className="rs-btn rs-btn--primary"
                onClick={() => {
                  ed.ensureAudioOutput(); // a clip with sound and no Audio Output yet: add one, wired, so what you hear is what is exported
                  io.player.enableAudio().catch((e) => ed.toast(`Audio: ${e instanceof Error ? e.message : String(e)}`, 'error'));
                }}
                title={audio.micNodes > 0 ? 'Starts sound. The browser will ask for permission to use the microphone.' : unwired ? "Starts sound and adds an Audio Output wired to the clip's sound: what you hear is what is exported" : 'Browsers need a click before they allow sound'}
              >
                <Icon name="volume" /> Enable audio{audio.micNodes > 0 ? ' + mic' : ''}
              </button>
            ) : audio.interrupted ? (
              <button
                className="rs-btn rs-btn--primary"
                onClick={() => io.player.enableAudio().catch((e) => ed.toast(`Audio: ${e instanceof Error ? e.message : String(e)}`, 'error'))}
                title="The device paused the sound. Tap to start it again."
              >
                <Icon name="volume" /> Tap to turn sound back on
              </button>
            ) : (
              <span className="rs-tp__audio" title="The audio engine is running"><span className="rs-ps__dot" /> Audio on</span>
            )}
            {audio.running && unwired && (
              <button className="rs-btn" onClick={() => ed.ensureAudioOutput()} title="The clip has sound but nothing plays it: adds an Audio Output wired to it, so you hear what is exported">
                <Icon name="volume" /> Hear the clip
              </button>
            )}
            {audio.needed && !audio.running && !audio.interrupted && audio.micNodes > 0 && <span className="rs-tp__note">asks for the microphone</span>}
            {level >= 2 ? null : (
              <>
            <div className="rs-tp__field">
              <NumberField label="Vol" value={volume} min={0} max={1} step={0.01} defaultValue={1} onChange={(v) => { setVolume(v); io.player.setVolume(v); }} />
            </div>
            <AudioOutputSelect />
              </>
            )}
          </>
        )}
      </div>
      <GoLiveButton />
      <VirtualOutButton />
      <ProcessesButton />
      <MemoryMeter />
    </footer>
  );
}

function hasAudioSockets(def: ReturnType<ReturnType<typeof useApp>['io']['registry']['get']>): boolean {
  if (!def) return false;
  return Object.values(def.outputs as OutputSchema).some((o) => o.type === 'audio') || Object.values(def.inputs as InputSchema).some((i) => i.type === 'audio');
}

/** Time and frame readout: updated straight from the player, never through React state. */
export function Readout() {
  const { io, ed } = useApp();
  const time = useRef<HTMLSpanElement>(null);
  const frame = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const draw = () => {
      const s = io.player.getState();
      if (time.current) time.current.textContent = formatTime(s.seconds, ed.state.graph.project.fps);
      if (frame.current) frame.current.textContent = `${s.frame + 1} / ${s.totalFrames}`;
    };
    draw();
    return io.player.subscribe(draw);
  }, [io, ed]);
  return (
    <div className="rs-tp__read rs-num">
      <span ref={time} className="rs-tp__time">0:00.00</span>
      <span ref={frame} className="rs-tp__frame">1 / 1</span>
    </div>
  );
}

/** Scrubber with the cached-frames bar. Everything is imperative. */
export function Scrubber() {
  const { io, ed } = useApp();
  const track = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const fill = useRef<HTMLDivElement>(null);
  const cache = useRef<HTMLCanvasElement>(null);
  const last = useRef<{ set: ReadonlySet<number> | null; size: number; total: number; w: number }>({ set: null, size: -1, total: 0, w: 0 });

  useEffect(() => {
    const draw = () => {
      const s = io.player.getState();
      const t = track.current;
      if (!t) return;
      const total = Math.max(1, s.totalFrames);
      const pos = scrubPosition(s.frame, total);
      if (head.current) head.current.style.left = `${pos * 100}%`;
      if (fill.current) fill.current.style.transform = `scaleX(${pos})`; // a transform: no layout per frame
      const cv = cache.current;
      const l = last.current;
      const w = t.clientWidth;
      if (cv && (l.set !== s.cachedFrames || l.size !== s.cachedFrames.size || l.total !== total || l.w !== w)) {
        last.current = { set: s.cachedFrames, size: s.cachedFrames.size, total, w };
        cv.width = w;
        cv.height = 4;
        const ctx = cv.getContext('2d')!;
        ctx.clearRect(0, 0, w, 4);
        ctx.fillStyle = '#5fd68a';
        let run = -1;
        for (let f = 0; f <= total; f++) {
          const on = f < total && s.cachedFrames.has(f);
          if (on && run < 0) run = f;
          if (!on && run >= 0) {
            ctx.fillRect(Math.floor((run / total) * w), 0, Math.max(1, Math.ceil(((f - run) / total) * w)), 4);
            run = -1;
          }
        }
      }
    };
    draw();
    const unsub = io.player.subscribe(draw);
    const ro = new ResizeObserver(() => {
      last.current.w = -1;
      draw();
    });
    if (track.current) ro.observe(track.current);
    return () => {
      unsub();
      ro.disconnect();
    };
  }, [io]);

  const seekTo = (clientX: number) => {
    const t = track.current!;
    const r = t.getBoundingClientRect();
    const s = io.player.getState();
    const total = Math.max(1, s.totalFrames);
    const frame = Math.min(total - 1, Math.max(0, Math.floor(((clientX - r.left) / r.width) * total)));
    io.player.seek(frame / ed.state.graph.project.fps);
  };
  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    seekTo(e.clientX);
  };
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) seekTo(e.clientX);
  };

  return (
    <div className="rs-tp__scrub" ref={track} onPointerDown={down} onPointerMove={move} title="Drag to scrub. Green = cached frames that play back instantly.">
      <div className="rs-tp__rail" />
      <canvas ref={cache} className="rs-tp__cache" />
      <div ref={fill} className="rs-tp__fillbar" />
      <div ref={head} className="rs-tp__head" />
    </div>
  );
}
