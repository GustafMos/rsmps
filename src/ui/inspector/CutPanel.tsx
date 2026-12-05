import { useApp } from '../store/context';

/** Shape / 3D Object: one button that adds a second shape and the node that cuts with it (lib/boolean-setup.ts). */
export function CutPanel({ id, three }: { id: string; three: boolean }) {
  const { ed } = useApp();
  return (
    <div className="rs-insp__sec" data-cut-panel>
      <div className="rs-caps">Cut or join</div>
      <div className="rs-insp__actions">
        <button className="rs-btn" data-cut-with-shape title={three ? 'Adds a second 3D Object and a 3D Boolean node, wired for you.' : 'Adds a second Shape and a Combine Shapes node, wired for you.'} onClick={() => ed.cutWithShape(id)}>
          Cut with another shape
        </button>
      </div>
      <p className="rs-insp__hint">Adds a second shape that takes a bite out of this one. Move it to change the cut.{three ? ' Cut out, Join or Keep overlap is set on the 3D Boolean.' : ''}</p>
    </div>
  );
}

/** 3D Boolean: one button that adds a Transform 3D after the result, so it can be moved, turned or spun as one piece. */
export function MoveResultPanel({ id }: { id: string }) {
  const { ed } = useApp();
  return (
    <div className="rs-insp__sec" data-move-result-panel>
      <div className="rs-caps">Move the result</div>
      <div className="rs-insp__actions">
        <button className="rs-btn" data-move-result title="Adds a Transform 3D node after this one, wired for you." onClick={() => ed.moveResultAsOne(id)}>
          Move / spin the result as one
        </button>
      </div>
      <p className="rs-insp__hint">Adds a Transform 3D after the cut, so the whole result moves, turns or spins together.</p>
    </div>
  );
}
