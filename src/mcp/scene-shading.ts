import { faceNormal, type EditMesh } from '../engine/lib/mesh-edit';
import { edgeFaces } from '../engine/lib/mesh-tools-util';

/** Smooth shading for round shapes; a shape with many sharp edges (a box, a plate) keeps the Modeler's Auto, which draws it flat. */
export function shadingOf(m: EditMesh): 'smooth' | 'auto' {
  let edges = 0;
  let sharp = 0;
  const uses = edgeFaces(m);
  for (const faces of uses.values()) {
    if (faces.length !== 2) continue;
    edges++;
    const a = faceNormal(m, faces[0]);
    const b = faceNormal(m, faces[1]);
    if (a[0] * b[0] + a[1] * b[1] + a[2] * b[2] < 0.6) sharp++;
  }
  return edges && sharp / edges < 0.12 ? 'smooth' : 'auto';
}
