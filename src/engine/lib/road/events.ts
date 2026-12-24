/** The Events text of the Endless Road: one line per project, events separated by commas, arguments by spaces. */
export function parseEvents(text: string, count: number): Array<Array<{ word: string; args: string[] }>> {
  const lines = text.split('\n');
  return Array.from({ length: Math.max(0, count) }, (_, i) =>
    (lines[i] ?? '')
      .split(',')
      .map((part) => part.trim().toLowerCase().split(/\s+/).filter(Boolean))
      .filter((words) => words.length)
      .map(([word, ...args]) => ({ word, args })),
  );
}
