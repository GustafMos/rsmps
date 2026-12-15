import { defineNode } from '../../define';

interface TimerState {
  s: number;
}

/** Game Timer: counts seconds while the game runs. Wire Dead into Stop to freeze the score. */
export default defineNode({
  id: 'game-timer',
  title: 'Game Timer',
  category: 'game',
  madeFor: ['game'],
  keepsState: true,
  description: 'Counts the seconds since the game started. It stops counting while Stop is above 0 (wire a Health\'s Dead through From last frame), so it shows how long you lasted.',
  guide: {
    does: 'Counts how long you have been playing.',
    steps: ['Wire its Seconds into a Score Text.', 'Wire a Health\'s Dead (through a From last frame) into Stop so it freezes when the game is over.'],
    seeAlso: ['health', 'score-text'],
  },
  keywords: ['timer', 'time', 'seconds', 'clock', 'survive', 'game', 'score'],
  inputs: { stop: { type: 'number', label: 'Stop', hint: 'The timer stops while this is above 0.' } },
  outputs: { seconds: { type: 'number', label: 'Seconds', hint: 'Seconds counted so far.' } },
  params: {},
  summary: (_p, wired) => (wired?.has('stop') ? 'counts seconds until Stop' : 'counts seconds, never stops'),
  render(ctx) {
    const last = ctx.lastState<TimerState>();
    const dt = last ? Math.max(0, Math.min(0.05, (ctx.time.frame - last.frame) / ctx.time.fps)) : 0;
    const prev = last && typeof last.state.s === 'number' ? last.state.s : 0;
    const s = (ctx.in.stop ?? 0) > 0.5 ? prev : prev + dt;
    return { seconds: s, state: { s } };
  },
});
