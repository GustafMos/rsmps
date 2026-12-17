import type { NodeInstance } from '../../engine/types';
import { pluginHost } from '../../io/plugin-host';
import { useApp } from '../store/context';
import { PackBoundary } from './boundary';
import { usePluginHost } from './hooks';
import { makePluginEditor } from './runtime';

/** Extra panels plugin packs add to a node's inspector (`api.inspector.addPanel`). They get the node, its settings and a setParam that is one undo step. */
export function PluginPanels({ node }: { node: NodeInstance }) {
  const { ed } = useApp();
  usePluginHost();
  const panels = pluginHost.panelsFor(node.type);
  if (!panels.length) return null;
  const props = { node, nodeId: node.id, params: node.params, setParam: (key: string, value: unknown) => ed.setParam(node.id, key, value), ed: makePluginEditor(ed) };
  return (
    <>
      {panels.map((p, i) => (
        <PackBoundary key={`${p.packId}:${i}`} what={`A panel from ${pluginHost.info(p.packId)?.name ?? p.packId}`}>
          <p.Component {...props} />
        </PackBoundary>
      ))}
    </>
  );
}
