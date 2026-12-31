/**
 * Decoding one still picture. A browser can refuse a picture it read a moment ago when memory runs short, mostly while resizing
 * a large one, so a refusal is tried again after giving video decoders back, then at full size. The error names the file.
 */
export async function stillBitmap(
  blob: Blob,
  size: { bucket: number; width: number; height: number },
  name: string,
  free: () => Promise<void>,
): Promise<ImageBitmap> {
  const sized = () =>
    size.bucket === 0
      ? createImageBitmap(blob)
      : createImageBitmap(blob, { resizeWidth: size.width, resizeHeight: size.height, resizeQuality: 'high' });
  try {
    return await sized();
  } catch {
    await free();
  }
  try {
    return await sized();
  } catch {
    // the resize itself may be what fails
  }
  try {
    return await createImageBitmap(blob);
  } catch (err) {
    throw new Error(`Could not decode "${name}": ${err instanceof Error ? err.message : String(err)}`);
  }
}
