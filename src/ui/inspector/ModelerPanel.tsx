import { useEffect, useState } from 'react';
import modeler from '../../engine/nodes/generate/modeler-3d.node';
import type { NodeInstance } from '../../engine/types';
import { smoothMesh, startMesh, toObj, type EditMesh } from '../../engine/lib/mesh-edit';
import { loadBooleans } from '../../engine/lib/recipe';
import { modelerShape } from '../../engine/lib/recipe/node';
import { download } from '../palette/formats';
import { useApp } from '../store/context';
import { modelFileName } from '../store/modelSave';

const plural = (n: number, one: string, many: string) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

/** Inspector section of the 3D Modeler: what the shape has, Start over, and saving it as a .obj file (.glb is in SaveModelPanel). */
export function ModelerPanel({ node }: { node: NodeInstance }) {
  const { ed } = useApp();
  const [, setLoaded] = useState(0);
  const shape = modelerShape({ recipe: modeler.params.recipe.default, ...node.params });
  const mesh = shape.mesh;
  useEffect(() => {
    if (shape.pending) void loadBooleans().then(() => setLoaded((n) => n + 1));
  }, [shape.pending]);
  const smooth = Math.min(3, Math.max(0, Math.round(Number(node.params.smooth) || 0)));
  const title = node.label || '3D Modeler';

  const save = () => {
    if (!mesh) return;
    try {
      // the Smooth setting is baked in: the file holds the rounded shape you see, not the blocky one you edit
      const out: EditMesh = smooth > 0 ? smoothMesh(mesh, smooth) : mesh;
      const name = modelFileName(title, 'obj');
      download(name, toObj(out, title), 'text/plain');
      ed.toast(`Saved ${name}`, 'ok');
    } catch (err) {
      ed.toast(err instanceof Error ? err.message : String(err), 'error');
    }
  };
  const startOver = () => ed.setParams(node.id, { mesh: startMesh(String(node.params.startShape ?? 'cube') as 'cube') }, `mesh:reset:${Date.now()}`);

  return (
    <div className="rs-insp__sec" data-modeler-panel>
      <div className="rs-caps">Your shape</div>
      <p className="rs-insp__hint" role="status">
        {shape.pending ? 'Building the recipe…' : mesh ? `${plural(mesh.f.length, 'face', 'faces')}, ${plural(mesh.v.length / 3, 'point', 'points')}${shape.fromRecipe ? ', from the recipe' : ''}` : 'The saved shape could not be read. Press Start over.'}
      </p>
      {shape.error && <p className="rs-insp__hint" role="alert">{`Recipe: ${shape.error}`}</p>}
      <p className="rs-insp__hint">Select this node and tap the picture to shape it. Pick the shape to begin with under Start from, then press Start over.</p>
      <div className="rs-insp__actions">
        <button className="rs-btn" title="Throw away your changes and begin again from the shape chosen under Start from. You can undo it." onClick={startOver}>Start over</button>
      </div>
      <div className="rs-caps">Save the shape only</div>
      <div className="rs-insp__actions">
        <button className="rs-btn" disabled={!mesh} title="Saves a .obj file, the plain format almost every 3D program reads. No colors or materials. Nothing leaves this device." onClick={save}>Save as .obj</button>
      </div>
      <p className="rs-insp__hint">{smooth > 0 ? `Smooth is on (${smooth}): the saved files have the rounded shape you see. Set Smooth to 0 to save the blocky one.` : 'Smooth is 0, so the files hold the blocky shape. Turn Smooth up first to save it rounded off.'}</p>
    </div>
  );
}
