/**
 * Radiance RGBE (.hdr) reader, for the built-in skies. Handles the header, the "-Y h +X w" size line (the layout every
 * panorama uses), new-style run-length encoded scanlines and flat (uncompressed) pixels. Output is linear float RGBA (alpha 1),
 * top row first.
 */
export interface HdrImage {
  width: number;
  height: number;
  /** width * height * 4 floats, linear, top row first. */
  data: Float32Array;
}

export class HdrError extends Error {}

export function parseHdr(bytes: Uint8Array): HdrImage {
  let pos = 0;
  const line = (): string => {
    let s = '';
    while (pos < bytes.length && bytes[pos] !== 10) s += String.fromCharCode(bytes[pos++]);
    pos++;
    return s;
  };
  const magic = line();
  if (!magic.startsWith('#?')) throw new HdrError('This is not a .hdr picture (it does not start with #?RADIANCE).');
  let flip = false;
  for (let guard = 0; guard < 64; guard++) {
    const l = line();
    if (l.trim() === '') break;
    if (l.startsWith('FORMAT=') && !l.includes('32-bit_rle_rgbe')) throw new HdrError('Only 32-bit RGBE .hdr pictures can be read.');
  }
  const size = line().trim().split(/\s+/);
  if (size.length !== 4 || (size[0] !== '-Y' && size[0] !== '+Y') || (size[2] !== '+X' && size[2] !== '-X')) throw new HdrError('This .hdr picture has an unsupported layout.');
  flip = size[0] === '+Y';
  const height = Number(size[1]);
  const width = Number(size[3]);
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width * height > 64_000_000) throw new HdrError('This .hdr picture has an unreadable size.');
  const data = new Float32Array(width * height * 4);
  const scan = new Uint8Array(width * 4);
  for (let y = 0; y < height; y++) {
    if (pos + 4 > bytes.length) throw new HdrError('This .hdr picture is cut short.');
    const rle = width >= 8 && width < 32768 && bytes[pos] === 2 && bytes[pos + 1] === 2 && (bytes[pos + 2] & 0x80) === 0;
    if (rle) {
      if (((bytes[pos + 2] << 8) | bytes[pos + 3]) !== width) throw new HdrError('This .hdr picture has a damaged line.');
      pos += 4;
      for (let c = 0; c < 4; c++) {
        let x = 0;
        while (x < width) {
          if (pos >= bytes.length) throw new HdrError('This .hdr picture is cut short.');
          let n = bytes[pos++];
          if (n > 128) {
            n -= 128;
            if (x + n > width || pos >= bytes.length) throw new HdrError('This .hdr picture has a damaged line.');
            const v = bytes[pos++];
            for (let i = 0; i < n; i++) scan[(x++) * 4 + c] = v;
          } else {
            if (n === 0 || x + n > width || pos + n > bytes.length) throw new HdrError('This .hdr picture has a damaged line.');
            for (let i = 0; i < n; i++) scan[(x++) * 4 + c] = bytes[pos++];
          }
        }
      }
    } else {
      if (pos + width * 4 > bytes.length) throw new HdrError('This .hdr picture is cut short.');
      scan.set(bytes.subarray(pos, pos + width * 4));
      pos += width * 4;
    }
    const row = flip ? height - 1 - y : y;
    for (let x = 0; x < width; x++) {
      const e = scan[x * 4 + 3];
      const o = (row * width + x) * 4;
      if (e === 0) {
        data[o + 3] = 1;
        continue;
      }
      const f = Math.pow(2, e - 136); // 2^(e-128) / 256
      data[o] = scan[x * 4] * f;
      data[o + 1] = scan[x * 4 + 1] * f;
      data[o + 2] = scan[x * 4 + 2] * f;
      data[o + 3] = 1;
    }
  }
  return { width, height, data };
}
