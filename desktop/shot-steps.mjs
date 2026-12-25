// How an exported live page is looked at, position by position: shared by scripts/live-shot.mjs (a headless browser) and
// desktop/shot.mjs (a hidden window of the app). The code sent into the page is plain expressions: the page forbids eval.

/** Waits in the page until `test` is true, at most `ms`; answers whether it became true. */
const until = (test, ms) =>
  `new Promise((done) => { const from = performance.now(); const look = () => { const yes = !!(${test}); if (yes || performance.now() - from > ${ms}) done(yes); else setTimeout(look, 50); }; look(); })`;

/**
 * `evaluate(code)` runs code in the page; `take(name)` takes a picture and returns what to call it. Positions are counted in
 * sections, `at` is the time (seconds) the page stands still at, `wait` the pause before each picture (words gather).
 */
export async function shootPositions({ evaluate, take, say = console.log }, { positions, at = 1, wait = 700, hash = '' }) {
  if (!(await evaluate(until('window.rsmpsLive && window.rsmpsLive.state.firstFrameMs !== null', 90_000)))) {
    say(`No live picture: ${await evaluate("window.rsmpsLive?.state.error ?? 'did not start'")}`);
    await take('still');
    return;
  }
  say(`WebGPU in the page: ${await evaluate("navigator.gpu ? 'present' : 'absent'")}`);
  say(`first live frame after ${Math.round(await evaluate('window.rsmpsLive.state.firstFrameMs'))} ms`);
  for (const p of positions) {
    // stand still: the same position and time every run, full size, and wait until every picture it needs has arrived
    await evaluate(`window.rsmpsLive.hold(${Number(p)}, ${Number(at)})`);
    // (behind a page opened by its address the picture may rest and never count as settled: not waited for long)
    if (!(await evaluate(until('window.rsmpsLive.state.settled >= 2', hash ? 6_000 : 90_000))) && !hash) say(`position ${p}: did not settle`);
    await new Promise((r) => setTimeout(r, wait));
    const name = await take(p);
    const s = await evaluate('({ ...window.rsmpsLive.state })');
    say(`position ${p}: ${s.width}x${s.height}, ${Math.round(s.frameMs)} ms per frame${name ? `, ${name}` : ''}${s.error ? `, error: ${s.error}` : ''}`);
  }
}
