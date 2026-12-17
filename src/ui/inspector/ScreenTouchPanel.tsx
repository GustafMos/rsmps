import { useEffect, useState } from 'react';
import type { NodeInstance } from '../../engine/types';
import { SelectField } from '../components/fields';
import { useApp, useEd } from '../store/context';
import { wallNodes } from '../store/wallRooms';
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
 * Screen Touch: which Screen Wall it listens to, and whether anything is touching now. The list shows the walls of this project by their
 * names, so it is clear which wall the node follows; the choice is stored as the wall's room (the Screen Wall node keeps it up to date).
 */
export function ScreenTouchPanel({ node }: { node: NodeInstance }) {
  const { ed } = useApp();
  const nodes = useEd((s) => s.level.nodes);
  const room = String(node.params.room ?? '');
  const choices = wallChoices(wallNodes(nodes), room);
  const fingers = useFingers(room);
  const none = choices.walls.length === 0;
  const status = !room ? (none ? 'No Screen Wall: add one, or pick it above.' : 'Pick the Screen Wall to listen to.') : fingers === null ? 'That Screen Wall is not open here yet.' : fingers === 0 ? 'No touches yet: touch any screen.' : `${fingers} finger${fingers === 1 ? '' : 's'} down.`;
  return (
    <div className="rs-insp__sec" data-screen-touch-panel>
      <div className="rs-caps">Screen Wall</div>
      {none ? (
        <p className="rs-insp__hint">This project has no Screen Wall yet. Add one (or open a Screen Wall and press Add touch input), then pick it here.</p>
      ) : (
        <SelectField large label="Screen Wall to listen to" value={choices.value} options={choices.options} onChange={(v) => { if (v !== choices.value) ed.setParams(node.id, { room: v }); }} />
      )}
      <p className="rs-insp__hint" role="status" data-screen-touch-status>{status}</p>
      <p className="rs-insp__hint">Touches on every screen of that wall arrive here, whichever phone or monitor they are on. Wire Position into a shape and it follows the finger.</p>
    </div>
  );
}
