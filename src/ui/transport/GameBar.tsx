import { useState } from 'react';
import { useApp, useEd } from '../store/context';
import { startGame, stopGame, useGamePlaying } from '../store/game';
import { Icon } from '../components/Icon';
import './game.css';

/** The bar of a game tab, in place of the timeline controls: one big "Play game" button, and what to press. */
export function GameBar({ compact = false }: { compact?: boolean }) {
  const { io, ed } = useApp();
  const playing = useGamePlaying();
  const project = useEd((s) => s.activeProject);
  const [note, setNote] = useState<string | null>(null);
  return (
    <footer className={`rs-gbar${compact ? ' rs-gbar--compact' : ''}`}>
      <button className="rs-btn rs-gbar__play" onClick={() => (playing ? stopGame(io) : setNote(startGame(io, project)))}>
        <Icon name={playing ? 'close' : 'play'} size={18} />
        <span>{playing ? 'Stop' : 'Play game'}</span>
      </button>
      <button className="rs-btn rs-gbar__export" onClick={() => ed.openDialog('export')} aria-label="Export web game" title="Export this game as a web game you can upload to itch.io">
        <Icon name="export" size={16} />
        {!compact && <span>Export web game</span>}
      </button>
      <span className="rs-gbar__hint">
        {note ? note : compact ? 'Use the on-screen stick and buttons.' : 'Move with the arrow keys or W A S D. Space, Shift and Z are buttons A, B and C. A gamepad works too.'}
      </span>
    </footer>
  );
}
