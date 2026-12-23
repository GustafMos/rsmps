import { updateNodeAtPath } from '../../engine/group';
import type { WorkModeNote } from '../../engine/lib/work-mode';
import { CheckField } from '../components/fields';
import { useApp } from '../store/context';
import type { Editor } from '../store/editor';
import './render-quality-list.css';

/** Set or clear "keep the quality of this node as it is" (`NodeInstance.keepQuality`), at any depth of groups, in one undo step. */
export function setKeepQuality(ed: Editor, nodeId: string, keep: boolean): void {
  ed.commit(
    updateNodeAtPath(ed.state.graph, nodeId, (n) => {
      const { keepQuality: _, ...rest } = n;
      return keep ? { ...rest, keepQuality: true } : rest;
    }),
  );
}

/** What a High quality render raises, one switch per node: off, the node stays as the user set it. */
export function RenderQualityList({ choices }: { choices: readonly (WorkModeNote & { keep: boolean })[] }) {
  const { ed } = useApp();
  return (
    <ul className="rs-exp__changes rs-bestlist">
      {choices.map((c) => (
        <li key={c.nodeId}>
          <CheckField value={!c.keep} onChange={(raise) => setKeepQuality(ed, c.nodeId, !raise)} label={`${c.title}: ${c.keep ? 'stays as you set it' : c.text}`} />
        </li>
      ))}
    </ul>
  );
}
