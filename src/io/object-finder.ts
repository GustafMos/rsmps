/**
 * The small object finder that ships with the app (EfficientDet-Lite0 through MediaPipe, Apache-2.0), shared by Animal Pose and Object Detection.
 * Pixels in, boxes with everyday names out. The model file ships in public/models/ and is checked against its SHA-256; nothing is downloaded
 * from the internet. Runs wherever the caller runs (a worker, or the page).
 */
import { OBJECT_FINDER_MODEL } from '../engine/lib/find-objects-bridge';

/** What we use of an object detection result (tests pass a fake). Boxes are in pixels. */
export interface DetectorLike {
  detect(image: ImageData, minScore: number): { box: [number, number, number, number]; label: string; score: number }[];
  close(): void;
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function defaultLoadModel(pageBase: string) {
  return async (file: string): Promise<Uint8Array> => {
    const res = await fetch(new URL(`models/${file}`, pageBase).href);
    if (!res.ok) throw new Error(`The object finder model "${file}" could not be loaded (${res.status}).`);
    return new Uint8Array(await res.arrayBuffer());
  };
}

export function defaultCreateDetector(pageBase: string) {
  return async (model: Uint8Array): Promise<DetectorLike> => {
    const { FilesetResolver, ObjectDetector } = await import('@mediapipe/tasks-vision');
    const fileset = await FilesetResolver.forVisionTasks(new URL('mediapipe', pageBase).href);
    // Made once, with the lowest score we ever want; the node's own minimum is applied to the answer. (setOptions rebuilds the graph.)
    const od = await ObjectDetector.createFromOptions(fileset, {
      baseOptions: { modelAssetBuffer: model, delegate: 'CPU' },
      runningMode: 'IMAGE',
      maxResults: 20,
      scoreThreshold: 0.2,
    });
    return {
      detect(image) {
        return od.detect(image).detections.flatMap((d) => {
          const b = d.boundingBox;
          const c = d.categories[0];
          return b && c ? [{ box: [b.originX, b.originY, b.originX + b.width, b.originY + b.height] as [number, number, number, number], label: c.categoryName, score: c.score }] : [];
        });
      },
      close: () => od.close(),
    };
  };
}

/** Load the finder file (checked) and make the finder. `what` names it in the error ("finder"). */
export async function loadObjectFinder(
  loadModel: (file: string) => Promise<Uint8Array>,
  createDetector: (model: Uint8Array) => Promise<DetectorLike>,
): Promise<DetectorLike> {
  const bytes = await loadModel(OBJECT_FINDER_MODEL.file);
  if ((await sha256Hex(bytes)) !== OBJECT_FINDER_MODEL.sha256) throw new Error('The object finder model file is not the expected one.');
  return createDetector(bytes);
}
