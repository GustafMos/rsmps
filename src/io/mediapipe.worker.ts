/**
 * Web worker for the pose, face and hand landmarkers (see mediapipe-proxy.ts). Messages in: { id, op: 'create' | 'options' | 'detect' | 'close', ... };
 * out: { id, ok: true, result? } | { id, ok: false, error }. Results are cut down to the plain numbers the page reads.
 */
import { FaceLandmarker, FilesetResolver, HandLandmarker, PoseLandmarker } from '@mediapipe/tasks-vision';

const ctx = self as unknown as { onmessage: ((e: MessageEvent) => void) | null; postMessage(msg: unknown): void };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let lm: any = null;
let task = 'pose';

const plain = (p: { x: number; y: number; z?: number; visibility?: number }) => ({ x: p.x, y: p.y, z: p.z, visibility: p.visibility });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function slim(res: any) {
  if (task === 'pose') {
    return { landmarks: (res.landmarks ?? []).map((l: any[]) => l.map(plain)), worldLandmarks: (res.worldLandmarks ?? []).map((l: any[]) => l.map(plain)) }; // eslint-disable-line @typescript-eslint/no-explicit-any
  }
  if (task === 'hand') return { landmarks: (res.landmarks ?? []).map((l: any[]) => l.map(plain)) }; // eslint-disable-line @typescript-eslint/no-explicit-any
  return {
    faceLandmarks: (res.faceLandmarks ?? []).map((l: any[]) => l.map(plain)), // eslint-disable-line @typescript-eslint/no-explicit-any
    faceBlendshapes: (res.faceBlendshapes ?? []).map((b: any) => ({ categories: (b.categories ?? []).map((c: any) => ({ categoryName: c.categoryName, score: c.score })) })), // eslint-disable-line @typescript-eslint/no-explicit-any
    facialTransformationMatrixes: (res.facialTransformationMatrixes ?? []).map((m: any) => ({ data: Array.from(m.data ?? []) })), // eslint-disable-line @typescript-eslint/no-explicit-any
  };
}

ctx.onmessage = async (e) => {
  const m = e.data;
  try {
    let result: unknown;
    if (m.op === 'create') {
      task = m.task;
      const fileset = await FilesetResolver.forVisionTasks(m.wasmBase);
      const base = { baseOptions: { modelAssetBuffer: m.model as Uint8Array, delegate: m.delegate as 'GPU' | 'CPU' }, runningMode: 'VIDEO' as const };
      lm =
        task === 'pose'
          ? await PoseLandmarker.createFromOptions(fileset, { ...base, numPoses: m.count })
          : task === 'hand'
            ? await HandLandmarker.createFromOptions(fileset, { ...base, numHands: m.count })
            : await FaceLandmarker.createFromOptions(fileset, { ...base, numFaces: m.count, outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true });
    } else if (m.op === 'options') {
      await lm.setOptions(m.options);
    } else if (m.op === 'detect') {
      const image = new ImageData(new Uint8ClampedArray(m.buffer), m.width, m.height);
      result = slim(lm.detectForVideo(image, m.timestampMs));
    } else if (m.op === 'close') {
      lm?.close();
      lm = null;
      return;
    }
    ctx.postMessage({ id: m.id, ok: true, result });
  } catch (err) {
    ctx.postMessage({ id: m.id, ok: false, error: (err instanceof Error ? err.message : String(err)).split('\n')[0].slice(0, 300) });
  }
};
