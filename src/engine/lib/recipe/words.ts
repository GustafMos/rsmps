/** "Did you mean": the few known words that look most like one that is not known. */
function editDistance(a: string, b: string): number {
  // two swapped letters ("tpo") count as one slip
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

export function closest(name: string, candidates: string[], limit = 3): string[] {
  const n = name.toLowerCase().slice(0, 40);
  return candidates
    .map((c) => ({ c, s: c.includes(n) || n.includes(c) ? 0.3 : editDistance(n, c.toLowerCase()) / Math.max(n.length, c.length) }))
    .filter((x) => x.s <= 0.5 && x.c.length > 1)
    .sort((a, b) => a.s - b.s || a.c.localeCompare(b.c))
    .slice(0, limit)
    .map((x) => x.c);
}
