// Two of the app's own output controls, lent to plugin pages (`api.ui.DisplayStart` and `api.ui.ScreenJoin`), so a page can put its
// picture on a projector or on phones without sending the person to the node graph.
import { newDestination, readDestinations } from '../../engine/lib/output-destinations';
import { DisplayControls } from '../inspector/DisplayRow';
import { ScreenWallPanel } from '../inspector/ScreenWallPanel';
import { useApp, useEd } from '../store/context';
import { getLive } from '../store/live';

/** The Display row of an Output: one button the first time, then the display picker and Start / Stop. */
export function DisplayStart({ nodeId, label = 'Open on a projector or TV' }: { nodeId: string; label?: string }) {
  const app = useApp();
  const node = useEd((s) => s.level.nodes.find((n) => n.id === nodeId));
  if (!node) return null;
  const rows = readDestinations(node.params);
  if (rows.some((r) => r.kind === 'display' && r.on)) return <DisplayControls nodeId={nodeId} rowOn name={node.label || 'Output'} />;
  const start = () => {
    const have = rows.some((r) => r.kind === 'display');
    app.ed.setParam(nodeId, 'sendTo', have ? rows.map((r) => (r.kind === 'display' ? { ...r, on: true } : r)) : [...rows, newDestination('display', rows)]);
    getLive(app).output.openFor(nodeId); // in the same click, or the browser blocks the window
  };
  return <button className="rs-btn rs-btn--primary" onClick={start}>{label}</button>;
}

/** A Screen Wall's own panel: the code to scan, the photo of the screens and the list of them. */
export function ScreenJoin({ nodeId }: { nodeId: string }) {
  const node = useEd((s) => s.level.nodes.find((n) => n.id === nodeId));
  return node?.type === 'screen-wall' ? <ScreenWallPanel node={node} /> : null;
}
