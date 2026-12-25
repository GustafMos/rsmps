/**
 * The "Events" text of the Endless Road: one line per project, in the order of the projects. Events on a line are separated by
 * commas, their arguments by spaces: "cones, tunnel rings 3". An empty line is a project with nothing special.
 */
export interface RoadEvent {
  word: string;
  args: string[];
}

export const EVENT_WORDS = ['cones', 'balloons', 'ramps', 'fly', 'moon', 'tunnel', 'sky', 'train', 'plane', 'fall', 'figures'] as const;

/** The events of `count` projects. Lines past the last project are left out, projects without a line have none. */
export function parseEvents(text: string, count: number): Array<Array<{ word: string; args: string[] }>> {
  const lines = String(text ?? '').split(/\r?\n/);
  return Array.from({ length: Math.max(0, count) }, (_, i) =>
    (lines[i] ?? '').split(',').flatMap((part) => {
      const [word, ...args] = part.trim().split(/\s+/);
      return word ? [{ word: word.toLowerCase(), args }] : [];
    }),
  );
}

/** Words that mean nothing, each once. */
export function unknownWords(events: RoadEvent[][]): string[] {
  return [...new Set(events.flat().map((e) => e.word))].filter((w) => !(EVENT_WORDS as readonly string[]).includes(w));
}

export const hasEvent = (events: RoadEvent[] | undefined, word: string): boolean => !!events?.some((e) => e.word === word);
