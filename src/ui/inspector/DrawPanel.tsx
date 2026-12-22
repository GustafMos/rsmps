import { setParam } from '../../engine/graph';
import { MAX_ITEMS, MAX_POINTS, readItems, sampleItems, type Item } from '../../engine/lib/drawing/model';
import { MAX_SVG_CHARS, readSvg, writeSvg } from '../../engine/lib/drawing/svg';
import type { NodeInstance } from '../../engine/types';
import { Icon } from '../components/Icon';
import { download } from '../palette/formats';
import { useLayersUi } from '../layers-panel/layersStore';
import { showTab } from '../responsive/shellStore';
import { useViewportClass } from '../responsive/viewport';
import { useApp } from '../store/context';
import { drawMatrix, drawTarget } from '../viewer/drawLogic';
import { setDraw, type DrawSettings } from '../viewer/drawStore';
import { keyedSettings, paramsWithKeys } from '../viewer/keyedHandles';

const pickSvg = (then: (file: File) => void) => {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.svg,image/svg+xml';
  input.hidden = true;
  input.onchange = () => {
    const file = input.files?.[0];
    input.remove();
    if (file) then(file);
  };
  input.addEventListener('cancel', () => input.remove());
  document.body.appendChild(input);
  input.click();
};

const points = (items: Item[]) => items.reduce((n, i) => n + i.subs.reduce((m, s) => m + s.p.length / 2, 0), 0);

/** A Draw node's strokes are made on the picture, not typed: a button that leads there, how many there are, and SVG in and out. */
export function DrawPanel({ node, fullId }: { node: NodeInstance; fullId: string }) {
  const { ed, io } = useApp();
  const phone = useViewportClass() === 'phone';
  const inLayers = useLayersUi((s) => s.sheet);
  const items = node.params.items;
  const n = Array.isArray(items) ? items.length : null;
  const blank = n === 0;
  const draw = (tool: DrawSettings['tool'] = 'pen') => {
    ed.select([node.id]);
    if (!drawTarget(ed.level, ed.registry, ed.state.path, [node.id], ed.state.viewedNodeId)?.on) ed.setViewed(fullId);
    setDraw({ tool });
    // (the Layers sheet already has the picture and the tools above it)
    if (phone && !inLayers) showTab('view');
  };
  const importSvg = async (file: File) => {
    try {
      if (file.size > MAX_SVG_CHARS) throw new Error('This SVG is over 10 MB, too large to import.');
      const read = readSvg(await file.text());
      const left = read.skipped.length ? `Left out: ${read.skipped.join(', ')}` : '';
      if (!read.items.length) return ed.toast(`Nothing to import in that file.${left && ` ${left}`}`, 'info');
      // (reading takes a moment: take the drawing as it is now)
      const now = ed.state.level.nodes.find((x) => x.id === node.id);
      if (!now) return;
      const base = Array.isArray(now.params.items) ? (now.params.items as Item[]) : [];
      const stamp = `v${Date.now().toString(36)}`;
      const all = [...base, ...read.items.map((item, i) => ({ ...item, id: `${stamp}-${i}` }))];
      if (all.length > MAX_ITEMS || points(readItems(base)) + points(read.items) > MAX_POINTS) return ed.toast('Too much for one drawing. Import it into another Draw node.', 'info');
      ed.commitLevel(setParam(ed.level, node.id, 'items', all));
      draw('move');
      const count = read.items.length;
      ed.toast(`Imported ${count} shape${count === 1 ? '' : 's'}${left && `. ${left}`}`, 'ok');
    } catch (err) {
      ed.toast(err instanceof Error ? err.message : String(err), 'error');
    }
  };
  /** The whole drawing as it is placed now, at the project's size. */
  const saveSvg = () => {
    const def = io.registry.get('draw')!;
    const params = paramsWithKeys(ed.level, node.id, def, keyedSettings(ed.level, node.id, def), ed.keyClock());
    const { width, height } = ed.state.graph.project;
    const drawing = Array.isArray(items) ? readItems(items) : sampleItems();
    download('drawing.svg', writeSvg(drawing, { width, height }, drawMatrix(params, width, height)), 'image/svg+xml');
  };
  return (
    <div className="rs-insp__sec">
      <div className="rs-insp__actions">
        <button className="rs-btn rs-btn--primary" onClick={() => draw()}><Icon name="brush" /> Draw on the picture</button>
      </div>
      <div className="rs-insp__actions">
        <button className="rs-btn" onClick={() => pickSvg((file) => void importSvg(file))} title="Add the shapes of an SVG file, such as a logo, to the drawing">Import SVG</button>
        <button className="rs-btn" onClick={saveSvg} disabled={blank} title={blank ? 'Nothing is drawn yet' : 'Save the drawing as an SVG file, placed as you see it'}>Save SVG</button>
      </div>
      <p className="rs-insp__hint">{n === null ? 'Sample drawing: your first stroke replaces it.' : n ? `${n} stroke${n === 1 ? '' : 's'}` : 'Blank: nothing to save yet.'}</p>
    </div>
  );
}
