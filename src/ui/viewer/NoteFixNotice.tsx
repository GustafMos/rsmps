import { createPortal } from 'react-dom';
import { useMemo } from 'react';
import { Icon } from '../components/Icon';
import { applyFixes, fixesUpstream, useFaceVersion } from '../lib/noteFix';
import { useApp, useEd } from '../store/context';
import { useDockElement } from './toolDock';

/** Under the picture: what is shown comes from a node with a one-tap mend (`NodeDef.noteFix`). One tap mends every one of them. */
export function NoteFixNotice() {
  const { ed } = useApp();
  const graph = useEd((s) => s.graph);
  const viewed = useEd((s) => s.viewedNodeId);
  const version = useFaceVersion();
  const fixes = useMemo(() => (viewed ? fixesUpstream(graph, ed.registry, viewed) : []), [graph, viewed, ed, version]);
  const dock = useDockElement();
  if (!fixes.length || !dock) return null;
  const nodes = new Set(fixes.map((f) => f.path.join('/'))).size;
  return createPortal(
    <div className="rs-viewer__guess" role="status" data-nodrag data-note-fix>
      <span className="rs-viewer__guesstext">
        <Icon name="warn" size={16} />
        <span>{fixes[0].fix.note}{nodes > 1 ? `: ${nodes} nodes` : ''}</span>
      </span>
      <button className="rs-btn rs-viewer__fixbtn" onClick={() => applyFixes(ed, fixes)}>
        {fixes[0].fix.label}
      </button>
    </div>,
    dock,
  );
}
