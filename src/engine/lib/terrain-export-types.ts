/** A picture read back to the CPU: straight RGBA8, row 0 on top. */
export interface PictureBytes {
  data: Uint8Array | Uint8ClampedArray;
  width: number;
  height: number;
}
