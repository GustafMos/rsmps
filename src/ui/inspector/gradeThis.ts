import type { AppCtx } from '../store/context';
import type { Editor } from '../store/editor';
import { frameNodes } from '../graph/gestures';
import { pickInspectorTab } from './inspectorTabs';

/** "Grade this" from a button or menu: the four new nodes are framed in the graph and the inspector shows the Color Wheels settings. */
export function gradeThisAndShow(ed: Editor, app: AppCtx, id: string): void {
  if (!ed.gradeThis(id)) return;
  pickInspectorTab('settings');
  const frame = ed.level.nodes.find((n) => n.id === ed.state.selection[0])?.frame;
  frameNodes(app, ed.level.nodes.filter((n) => frame && n.frame === frame).map((n) => n.id));
}
