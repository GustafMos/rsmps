import { useEffect, useRef, useState } from 'react';
import { clearGameControls, combineControls, controlsFromKeys, controlsFromPad, controlsFromStick, setGameControls, type GameControls } from '../../io/game-input';
import { isGameTab } from '../store/editor';
import { useApp, useEd } from '../store/context';
import { stopGame, useGamePlaying, useGameProject } from '../store/game';
import '../transport/game.css';

const STICK_RADIUS = 56;
const KEY_ALIASES: Record<string, string> = { ' ': 'space', spacebar: 'space' };
const keyName = (e: KeyboardEvent): string => {
  const k = e.key.toLowerCase();
  return KEY_ALIASES[k] ?? k;
};
const GAME_KEYS = new Set(['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd', 'space', 'enter', 'shift', 'x', 'z', 'c']);
const coarse = (): boolean => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

/**
 * The viewer's side of a game: while it plays, keys, a gamepad and the on-screen stick become the Controller node's numbers (read through
 * the signal router). Nothing is published while no game plays.
 */
export function GameDriver() {
  const { io } = useApp();
  const playing = useGamePlaying();
  const isGame = useEd((s) => isGameTab(s));
  const startedIn = useGameProject();
  const project = useEd((s) => s.activeProject);
  // leaving the game tab (or closing it) ends the game
  useEffect(() => {
    if (playing && (!isGame || (startedIn !== null && project !== startedIn))) stopGame(io);
  }, [playing, isGame, startedIn, project, io]);
  return playing && isGame ? <Playing /> : null;
}

function Playing() {
  const { io } = useApp();
  const [touch] = useState(coarse);
  const held = useRef(new Set<string>());
  const stick = useRef<Partial<GameControls>>({});
  const buttons = useRef({ a: 0, b: 0, c: 0 });
  const [thumb, setThumb] = useState({ x: 0, y: 0 });
  const [pressed, setPressed] = useState({ a: false, b: false, c: false });

  useEffect(() => {
    const typing = (e: KeyboardEvent): boolean => {
      const t = e.target as HTMLElement | null;
      return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
    };
    const down = (e: KeyboardEvent) => {
      if (typing(e)) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        stopGame(io);
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = keyName(e);
      if (!GAME_KEYS.has(k)) return;
      held.current.add(k);
      e.preventDefault();
      e.stopImmediatePropagation(); // Space must not toggle the timeline, arrows must not step frames
    };
    const up = (e: KeyboardEvent) => held.current.delete(keyName(e));
    const clear = () => {
      held.current.clear();
      stick.current = {};
      buttons.current = { a: 0, b: 0, c: 0 };
    };
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    window.addEventListener('blur', clear);
    document.addEventListener('visibilitychange', clear);
    let raf = 0;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
      const pad = Array.from(pads).find((p) => p && p.connected) ?? null;
      setGameControls(combineControls([controlsFromKeys(held.current), controlsFromPad(pad), stick.current, buttons.current]));
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', up, true);
      window.removeEventListener('blur', clear);
      document.removeEventListener('visibilitychange', clear);
      clearGameControls();
    };
  }, [io]);

  const onStick = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2);
    const dy = e.clientY - (r.top + r.height / 2);
    stick.current = controlsFromStick(dx, dy, STICK_RADIUS);
    const m = Math.hypot(dx, dy);
    const k = m > STICK_RADIUS ? STICK_RADIUS / m : 1;
    setThumb({ x: dx * k, y: dy * k });
  };
  const release = () => {
    stick.current = {};
    setThumb({ x: 0, y: 0 });
  };
  const hold = (name: 'a' | 'b' | 'c', on: boolean) => {
    buttons.current[name] = on ? 1 : 0;
    setPressed((p) => ({ ...p, [name]: on }));
  };
  const btn = (name: 'a' | 'b' | 'c') => (
    <button
      className={`rs-btn rs-game__btn${pressed[name] ? ' is-on' : ''}`}
      aria-label={`Button ${name.toUpperCase()}`}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); hold(name, true); }}
      onPointerUp={() => hold(name, false)}
      onPointerCancel={() => hold(name, false)}
    >
      {name.toUpperCase()}
    </button>
  );

  return (
    <div className="rs-game" data-touch={touch ? 'on' : 'off'} data-nodrag>
      <button className="rs-btn rs-game__stop" onClick={() => stopGame(io)} aria-label="Stop the game">Stop</button>
      <p className="rs-game__help">Arrow keys or W A S D to move · Space, Shift, Z buttons A, B, C · Esc to stop</p>
      <div
        className="rs-game__stick"
        role="presentation"
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); onStick(e); }}
        onPointerMove={(e) => { if (e.buttons || e.pointerType === 'touch') onStick(e); }}
        onPointerUp={release}
        onPointerCancel={release}
      >
        <div className="rs-game__thumb" style={{ transform: `translate(${thumb.x}px, ${thumb.y}px)` }} />
      </div>
      <div className="rs-game__btns">{btn('c')}{btn('b')}{btn('a')}</div>
    </div>
  );
}
