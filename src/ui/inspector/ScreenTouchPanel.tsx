import { useEffect, useState } from 'react';
import { PATH_SEP } from '../../engine/group';
import { WALL, wallFeeding } from '../../engine/lib/touch-setup';
import type { NodeInstance } from '../../engine/types';
import { SelectField } from '../components/fields';
import { useApp, useEd } from '../store/context';
import { wallChoices } from './screenTouchChoices';

export const TOUCH_NODE = 'screen-touch';

/** How many fingers are down, read twice a second while the panel is open (a number only; it never changes the project). */
function useFingers(room: string): number | null {
  const { io } = useApp();
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    if (!room) { setN(null); return; }
    const read = () => setN(io.wall.touchSignal(room, 'live') === 1 ? io.wall.touchSignal(room, 'count') : null);
    read();
    const t = window.setInterval(read, 500);
    return () => clearInterval(t);
  }, [io, room]);
  return n;
}

/**
 * Screen Touch: which Screen Wall it listens to, and whether anything is touching now. The list shows the walls beside the node by their
 * names; picking one makes the WIRE from that wall's Touches (one undo step). An older node that still names a room says so, with a button.
 */
export function ScreenTouchPanel({ node }: { node: NodeInstance }) {
  const { ed } = useApp();
  const nodes = useEd((s) => s.level.nodes);
  const edges = useEd((s) => s.level.edges);
  const graph = useEd((s) => s.graph);
  const path = useEd((s) => s.path);
  const room = String(node.params.room ?? '');
  const wired = edges.some((e) => e.to.node === node.id && e.to.port === 'touches');
  // followed through groups too: the wall may be outside the group this node is in
  const fed = wired ? wallFeeding(graph, ed.registry, [...path, node.id].join(PATH_SEP)) : null;
  const beside = nodes.filter((n) => n.type === WALL);
  const choices = wallChoices(beside, { wallId: fed?.id.split(PATH_SEP).pop(), wired, room });
  const byRoom = !wired && room ? beside.find((w) => w.id === choices.value) : undefined;
  const listens = wired ? String(fed?.params.session ?? '') : room;
  const fingers = useFingers(listens);
  const none = choices.walls.length === 0;
  const status = wired && !fed ? 'Touches is not wired from a Screen Wall that is on.'
    : !wired && !room ? (none ? 'No Screen Wall: add one, then pick it above.' : 'Pick the Screen Wall: that wires its Touches in.')
    : fingers === null ? 'That Screen Wall is not open here yet.'
    : fingers === 0 ? 'No touches yet: touch any screen.' : `${fingers} finger${fingers === 1 ? '' : 's'} down.`;
  return (
    <div className="rs-insp__sec" data-screen-touch-panel>
      <div className="rs-caps">Screen Wall</div>
      {none && !wired ? (
        <p className="rs-insp__hint">No Screen Wall here yet. Add one (or open a Screen Wall and press Add touch input), then pick it here.</p>
      ) : (
        <SelectField large label="Screen Wall to listen to" value={choices.value} options={choices.options} onChange={(v) => { if (!wired || v !== choices.value) ed.wireScreenTouch(node.id, v); }} />
      )}
      {byRoom && (
        <>
          <p className="rs-insp__hint">This node follows that wall without a wire.</p>
          <button className="rs-btn" data-touch-use-wire onClick={() => ed.wireScreenTouch(node.id, byRoom.id)}>Use a wire</button>
        </>
      )}
      <p className="rs-insp__hint" role="status" data-screen-touch-status>{status}</p>
      <p className="rs-insp__hint">Wire Position into a shape and it follows the finger.</p>
    </div>
  );
}
