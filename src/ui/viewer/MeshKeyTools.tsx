import { Icon } from '../components/Icon';
import type { MeshKeyPlace } from '../lib/meshKeying';

/** The status line of a keyed mesh / cage: where the play head is among the keys. */
export const keyStatus = (place: MeshKeyPlace): string => (place.count === 0 ? 'No keys yet' : place.here >= 0 ? `Key ${place.here + 1} of ${place.count}` : 'Between keys');

/**
 * The keyframe buttons of a mesh editor row (Mesh Warp and Mesh Warp 3D share them): Key, then, once keyed, previous / next key and delete.
 * `place` is null until the node is keyed. `what` is only for the tooltips ("mesh" / "cage").
 */
export function MeshKeyButtons({ place, phone, what, onKey, onJump, onDelete }: {
  place: MeshKeyPlace | null;
  phone: boolean;
  what: 'mesh' | 'cage';
  onKey: () => void;
  onJump: (seconds: number | null) => void;
  onDelete: () => void;
}) {
  return (
    <>
      <button
        className={`rs-btn rs-btn--ghost rs-warp__key${place ? (place.here >= 0 ? ' is-here' : ' is-keyed') : ''}`}
        data-testid="warp-key"
        aria-label={place ? (place.here >= 0 ? 'Update the key here' : 'Add a key here') : `Key the ${what}`}
        title={place ? `Save the shape shown now as a key at the play head.` : `Animate the ${what}: adds a Mesh Keyframes node with the shape shown now as the first key.`}
        style={phone ? { minWidth: 40, height: 40 } : undefined}
        onClick={onKey}
      >
        <Icon name="diamond" size={14} />
        <span>Key</span>
      </button>
      {place && place.count > 0 && (
        <>
          <button className="rs-btn rs-btn--ghost" data-testid="warp-key-prev" aria-label="Previous key" title="Go to the previous key" style={phone ? { minWidth: 40, height: 40 } : undefined} disabled={place.prev === null} onClick={() => onJump(place.prev)}><Icon name="chevronLeft" size={14} /></button>
          <button className="rs-btn rs-btn--ghost" data-testid="warp-key-next" aria-label="Next key" title="Go to the next key" style={phone ? { minWidth: 40, height: 40 } : undefined} disabled={place.next === null} onClick={() => onJump(place.next)}><Icon name="chevronRight" size={14} /></button>
          <button className="rs-btn rs-btn--ghost" data-testid="warp-key-delete" aria-label="Delete key" title="Delete the key at the play head" style={phone ? { minWidth: 40, height: 40 } : undefined} disabled={place.here < 0} onClick={onDelete}>{phone ? <Icon name="trash" size={14} /> : 'Delete key'}</button>
        </>
      )}
    </>
  );
}

/** The Proportional Edit toggle of a mesh editor row. */
export function SoftButton({ on, phone, onToggle }: { on: boolean; phone: boolean; onToggle: () => void }) {
  return (
    <button
      className={`rs-btn rs-btn--ghost${on ? ' is-on' : ''}`}
      data-testid="warp-soft"
      aria-pressed={on}
      aria-label="Proportional Edit"
      title="Proportional Edit (O): dragging a point softly pulls the points near it along."
      style={phone ? { width: 40, height: 40, minWidth: 40, padding: 0 } : undefined}
      onClick={onToggle}
    >
      {phone ? (
        <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6">
          <circle cx="11" cy="11" r="9" strokeDasharray="3 3" />
          <circle cx="11" cy="11" r="2.5" fill="currentColor" />
        </svg>
      ) : (
        'Proportional Edit'
      )}
    </button>
  );
}
