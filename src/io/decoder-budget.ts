/**
 * A video decoder is a scarce thing (the graphics chip has only so many, and Chromium then answers "codec not supported"). Each
 * file that was read keeps its reader, but a reader only keeps its DECODER while it is in use or among the few used last.
 */

/** Decoders kept standing when idle. More can be open at once while that many clips are really playing. */
export const MAX_OPEN_DECODERS = 6;
/** A reader asked this recently is in use: never closed. */
export const DECODER_BUSY_MS = 1000;

/** Which to close so at most `max` stay open: the idle ones asked longest ago. Pure. */
export function decodersToClose<T extends { open: boolean; askedAt: number }>(readers: readonly T[], now: number, max = MAX_OPEN_DECODERS): T[] {
  const open = readers.filter((r) => r.open);
  if (open.length <= max) return [];
  return open
    .filter((r) => now - r.askedAt >= DECODER_BUSY_MS)
    .sort((a, b) => a.askedAt - b.askedAt)
    .slice(0, open.length - max);
}
