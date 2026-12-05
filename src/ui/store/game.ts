import type { Io } from '../../io/api';
import { clearGameControls } from '../../io/game-input';
import { createStore, useSelector } from './createStore';

/**
 * Whether the game on the open game tab is playing (the play view is up, the car and every other keeps-state node is running).
 * `project` is the project it was started in: the game stops when another project becomes the open one.
 */
export const gameStore = createStore<{ playing: boolean; project: string | null }>({ playing: false, project: null });
export const useGamePlaying = (): boolean => useSelector(gameStore, (s) => s.playing);
export const useGameProject = (): string | null => useSelector(gameStore, (s) => s.project);

let runOnBefore = false;

/** Play game: everything starts from its start, time counts up for as long as the player likes, and the picture fills the window. Returns a plain message when it cannot start. */
export function startGame(io: Io, project: string | null = null): string | null {
  if (gameStore.get().playing) return null;
  if (io.liveRecorder.state !== 'idle') return 'Finish the recording first, then play the game.';
  io.player.pause();
  io.engine.resetState();
  runOnBefore = io.player.getRunOn();
  io.player.setRunOn(true);
  io.player.setLean(true);
  io.player.seek(0);
  gameStore.set({ playing: true, project });
  io.player.play();
  return null;
}

/** Stop: back to the editor, and the car is back at its start. */
export function stopGame(io: Io): void {
  if (!gameStore.get().playing) return;
  gameStore.set({ playing: false, project: null });
  clearGameControls();
  io.player.pause();
  io.player.setLean(false);
  io.player.setRunOn(runOnBefore);
  io.player.seek(0);
  io.engine.resetState();
}
