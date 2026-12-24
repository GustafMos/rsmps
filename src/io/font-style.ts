/**
 * Is this font file an italic? A .ttf or .otf says so in its `head` table (and OS/2); a .woff or .woff2 keeps its tables packed,
 * so its file name has to say it (as type foundries name their files). Pure.
 */
export function isItalic(name: string, bytes: Uint8Array): boolean {
  if (bytes.length > 12) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const tag = view.getUint32(0);
    // 0x00010000, 'OTTO', 'true'
    if (tag === 0x00010000 || tag === 0x4f54544f || tag === 0x74727565) {
      const tables = view.getUint16(4);
      for (let i = 0; i < tables && 12 + i * 16 + 16 <= bytes.length; i++) {
        const at = 12 + i * 16;
        // 'head': macStyle, bit 1
        if (view.getUint32(at) !== 0x68656164) continue;
        const offset = view.getUint32(at + 8);
        if (offset + 46 <= bytes.length) return (view.getUint16(offset + 44) & 2) !== 0;
      }
    }
  }
  return /italic|oblique/i.test(name);
}
