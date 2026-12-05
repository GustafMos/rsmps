/** Test helper: decode a gray16 PNG made by encodePng16. Tests only. */
import { inflateSync } from 'node:zlib';

export function decodePng16(b: Uint8Array): { width: number; height: number; depth: number; type: number; values: Uint16Array } {
  const buf = Buffer.from(b);
  let o = 8;
  let width = 0, height = 0, depth = 0, type = -1;
  const idat: Buffer[] = [];
  while (o < buf.length) {
    const len = buf.readUInt32BE(o);
    const t = buf.toString('ascii', o + 4, o + 8);
    const body = buf.subarray(o + 8, o + 8 + len);
    if (t === 'IHDR') { width = body.readUInt32BE(0); height = body.readUInt32BE(4); depth = body[8]; type = body[9]; }
    if (t === 'IDAT') idat.push(body);
    o += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * 2;
  const values = new Uint16Array(width * height);
  const prev = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)];
    const line = new Uint8Array(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let i = 0; i < stride; i++) {
      if (f === 1) line[i] = (line[i] + (i >= 2 ? line[i - 2] : 0)) & 255;
      else if (f === 2) line[i] = (line[i] + prev[i]) & 255;
    }
    for (let x = 0; x < width; x++) values[y * width + x] = (line[x * 2] << 8) | line[x * 2 + 1];
    prev.set(line);
  }
  return { width, height, depth, type, values };
}

