/** Timecodes (HH:MM:SS:FF) and the frame rates behind them. Pure. */

/** 23.976, 29.97 and 59.94 are really 24000/1001, 30000/1001 and 60000/1001. */
export function realRate(fps: number): number {
  for (const n of [24, 30, 60]) if (Math.abs(fps - (n * 1000) / 1001) < 0.005) return (n * 1000) / 1001;
  return fps;
}

/** The frame count a timecode counts to: 30 for 29.97. */
export const nominalRate = (fps: number): number => Math.max(1, Math.round(fps));

/** Drop frame exists at 29.97 and 59.94 only. */
export const canDrop = (fps: number): boolean => {
  const r = realRate(fps);
  return r !== nominalRate(fps) && (nominalRate(fps) === 30 || nominalRate(fps) === 60);
};

export const TIMECODE = String.raw`\d{1,2}:\d{2}:\d{2}[:;.,]\d{2,3}`;

/**
 * Seconds of a timecode at `fps`, or null when it is not one. `;` or `.` before the frames means drop frame; `drop` says so for the
 * whole file. Non-drop at 29.97 counts 30 frames to the second but each frame lasts 1001/30000 s.
 */
export function parseTimecode(tc: string, fps: number, drop = false): number | null {
  const m = /^(\d{1,2}):(\d{2}):(\d{2})([:;.,])(\d{2,3})$/.exec(tc.trim());
  if (!m || !(fps > 0)) return null;
  const [h, min, sec] = [Number(m[1]), Number(m[2]), Number(m[3])];
  let ff = Number(m[5]);
  const nominal = nominalRate(fps);
  const dropping = canDrop(fps) && (drop || m[4] === ';' || m[4] === '.');
  const skipped = nominal === 60 ? 4 : 2;
  const minutes = h * 60 + min;
  // the skipped numbers do not exist: read them as the first one that does
  if (dropping && sec === 0 && min % 10 !== 0) ff = Math.max(ff, skipped);
  let frames = (minutes * 60 + sec) * nominal + ff;
  if (dropping) frames -= skipped * (minutes - Math.floor(minutes / 10));
  return frames / realRate(fps);
}
