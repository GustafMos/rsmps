import { fitLoops } from '../../engine/lib/fit-loops';
import { useApp, useEd } from '../store/context';

const s = (v: number) => `${Math.round(v * 100) / 100} s`;

/**
 * Whether the loops inside an outer loop fit in it: a Repeat or Loop Group of the open level (`id`), or the whole project (null).
 * Shows nothing when there is no loop inside.
 */
export function LoopFitLine({ id }: { id: string | null }) {
  const { ed, io } = useApp();
  const graph = useEd((st) => (id === null ? st.graph : st.level));
  const fit = fitLoops(graph, io.registry, id);
  if (!fit) return null;
  const wired = fit.unknown ? `${fit.unknown} ${fit.unknown === 1 ? 'has a wired length' : 'have a wired length'}` : '';
  const text =
    fit.state === 'fits' ? 'All loops inside fit.'
    : fit.state === 'suggest' ? `Loops inside line up every ${s(fit.seconds!)}.`
    : fit.state === 'never' ? `Loops inside don't line up within ${id === null ? '10 minutes' : 'an hour'}.`
    : '';
  return (
    <div className="rs-insp__loopfit" data-loop-fit={fit.state}>
      <p className="rs-insp__hint">{text ? `${text}${wired ? ` (${wired})` : ''}` : `Loops inside: ${wired}.`}</p>
      {fit.state === 'suggest' && (
        <button type="button" className="rs-btn" onClick={() => ed.setOuterLoop(id, fit.seconds!)}>
          Set to {s(fit.seconds!)}
        </button>
      )}
    </div>
  );
}
