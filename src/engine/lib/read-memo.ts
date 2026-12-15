/**
 * Keeps what a node read back from the graphics card, so a picture that does not change is read once, not every frame (a read
 * stops the frame until the card has finished everything queued).
 *
 * The key is what the input is MADE of (the wiring and settings upstream, and the quality it was drawn at), never the texture: textures are recycled, so the same
 * one can hold other content next frame. An input that moves (anything upstream depends on time) gets the frame number in its key,
 * so it is read every frame, as before. Entries are bounded by count and by size; the oldest goes first.
 */

/** What a node's render ctx offers for building the key (the real ctx does). */
export interface ReadKeyCtx {
  readonly nodeId: string;
  readonly time: { readonly frame: number };
  readonly item: { readonly index: number };
  readonly quality: string;
  inputSignature(input: never): string;
  inputVaries(input: never): boolean;
  inputProcessKey(input: never): string;
}

/** The key for something read from `input`: this node, what the input is made of, and (only when it moves) the frame. */
export function inputReadKey(ctx: ReadKeyCtx, input: string, ...extra: (string | number)[]): string {
  const i = input as never;
  return [ctx.nodeId, input, ctx.inputSignature(i), ctx.inputProcessKey(i), ctx.inputVaries(i) ? ctx.time.frame : 'still', ctx.item.index, ctx.quality, ...extra].join('|');
}

export class ReadMemo<T> {
  private readonly items = new Map<string, { value: T; bytes: number }>();
  private total = 0;
  constructor(
    private readonly maxEntries: number,
    private readonly maxBytes: number,
    private readonly sizeOf: (v: T) => number,
  ) {}

  /** The kept value for `key`, or `read()` (and keep it). */
  async get(key: string, read: () => Promise<T>): Promise<T> {
    const hit = this.items.get(key);
    if (hit) {
      this.items.delete(key); // most recently used goes last
      this.items.set(key, hit);
      return hit.value;
    }
    const value = await read();
    const bytes = this.sizeOf(value);
    // two frames may have asked for the same thing at once: the later answer replaces the earlier one, counted once
    const had = this.items.get(key);
    if (had) this.total -= had.bytes;
    this.items.set(key, { value, bytes });
    this.total += bytes;
    // the newest entry always stays, even when it alone is over the byte limit
    while (this.items.size > 1 && (this.items.size > this.maxEntries || this.total > this.maxBytes)) {
      const oldest = this.items.keys().next().value as string;
      this.total -= this.items.get(oldest)!.bytes;
      this.items.delete(oldest);
    }
    return value;
  }

  get size(): number {
    return this.items.size;
  }

  clear(): void {
    this.items.clear();
    this.total = 0;
  }
}
