import type { Io } from '../../io/api';
import { clearGameControls } from '../../io/game-input';
import { createStore, useSelector } from './createStore';

/** Whether the game on the open game tab is playing (the play view is up, the car and every other keeps-state node is running). */
export const gameStore = createStore<{ playing: boolean }>({ playing: false });
export const useGamePlaying = (): boolean => useSelector(gameStore, (s) => s.playing);

/** Play game: everything starts from its start, time counts up for as long as the player likes, and the picture fills the window. */
export function startGame(io: Io): void {
  if (gameStore.get().playing) return;
  io.player.pause();
  io.engine.resetState();
  io.player.setRunOn(true);
  io.player.seek(0);
  gameStore.set({ playing: true });
  io.player.play();
}

/** Stop: back to the editor, and the car is back at its start. */
export function stopGame(io: Io): void {
  if (!gameStore.get().playing) return;
  gameStore.set({ playing: false });
  clearGameControls();
  io.player.pause();
  io.player.setRunOn(false);
  io.player.seek(0);
  io.engine.resetState();
}
