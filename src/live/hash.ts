/** A 53-bit string hash (two 32-bit multiply-xor lanes): the key under which a translated shader is stored and found again. */
export function hashText(text: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/** The key of one render pipeline's pair of translated shaders. */
export function shaderKey(
  vertex: { code: string; entry: string; constants?: Record<string, number> },
  fragment: { code: string; entry: string; constants?: Record<string, number> } | null,
): string {
  const c = (k?: Record<string, number>) =>
    k && Object.keys(k).length
      ? JSON.stringify(Object.keys(k).sort().map((n) => [n, k[n]]))
      : '';
  // without comment lines, indentation and empty lines: the page's program carries its shader text packed (scripts/live-slim.mjs)
  const bare = (code: string) => code.replace(/^[ \t]*\/\/.*$/gm, '').replace(/\n\s+/g, '\n');
  const part = (s: { code: string; entry: string; constants?: Record<string, number> }) => `${hashText(bare(s.code))}.${s.entry}${c(s.constants)}`;
  return fragment ? `${part(vertex)}+${part(fragment)}` : part(vertex);
}
