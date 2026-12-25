import { lookParams, LOOKS } from '../../engine/lib/rooms/looks';
import { setThroughParts } from '../lib/room-look';
import { useApp } from '../store/context';

/** Room Set: eight made-up rooms, each written into the settings (or the parts that hold them) in one undo step. */
export function RoomLooks({ nodeId }: { nodeId: string }) {
  const app = useApp();
  return (
    <div className="rs-insp__sec">
      <div className="rs-caps">Looks</div>
      <div className="rs-presetrow__btns">
        {LOOKS.map((l) => (
          <button key={l.id} className="rs-btn" onClick={() => app.ed.editLevel((g) => setThroughParts(g, app.ed.registry, nodeId, lookParams(l)))}>{l.label}</button>
        ))}
      </div>
    </div>
  );
}
