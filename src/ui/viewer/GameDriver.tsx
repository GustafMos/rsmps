import { useEffect, useRef, useState } from 'react';
import { controlsFromStick } from '../../io/game-input';
import { GameKeys } from '../../io/game-keys';
import { isGameProject } from '../store/editor';
import { useApp, useEd } from '../store/context';
import { stopGame, useGamePlaying, useGameProject } from '../store/game';
import '../transport/game.css';

const STICK_RADIUS = 56;
const coarse = (): boolean => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

/**
 * The viewer's side of a game: while it plays, keys, a gamepad and the on-screen stick become the Controller node's numbers (read through
 * the signal router). Nothing is published while no game plays.
 */
export function GameDriver() {
  const { io } = useApp();
  const playing = useGamePlaying();
  const isGame = useEd((s) => isGameProject(s, io.registry));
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
  const [thumb, setThumb] = useState({ x: 0, y: 0 });
  const [pressed, setPressed] = useState({ a: false, b: false, c: false });

  const keys = useRef<GameKeys | null>(null);
  useEffect(() => {
    const k = new GameKeys({ onEscape: () => stopGame(io) });
    keys.current = k;
    k.start();
    return () => k.stop();
  }, [io]);

  const onStick = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2);
    const dy = e.clientY - (r.top + r.height / 2);
    keys.current?.setStick(controlsFromStick(dx, dy, STICK_RADIUS));
    const m = Math.hypot(dx, dy);
    const k = m > STICK_RADIUS ? STICK_RADIUS / m : 1;
    setThumb({ x: dx * k, y: dy * k });
  };
  const release = () => {
    keys.current?.setStick({});
    setThumb({ x: 0, y: 0 });
  };
  const hold = (name: 'a' | 'b' | 'c', on: boolean) => {
    keys.current?.setButton(name, on);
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
