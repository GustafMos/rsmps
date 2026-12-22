import { STACK_BLEND_MODES, type StackBlendMode } from '../../engine/lib/blend-modes';
import { readLayers, setLayer, type LayerSettings } from '../../engine/lib/stack-layers';
import type { NodeInstance } from '../../engine/types';
import { SelectField } from '../components/fields';
import { Icon } from '../components/Icon';
import { NumberField } from '../components/NumberField';
import { useApp } from '../store/context';
import './stack-layers.css';

/** Under a row of Stack Layers' list: eye, blend and opacity of the layer on wire `k` (0 = the bottom, which has nothing to blend with). */
function StackLayerControls({ node, k }: { node: NodeInstance; k: number }) {
  const { ed } = useApp();
  const s = readLayers(node.params.layers)[k];
  const upper = typeof node.params.opacity === 'number' ? node.params.opacity : 1;
  const usual = k === 0 ? 1 : upper;
  const set = (patch: LayerSettings) => ed.setParam(node.id, 'layers', setLayer(node.params.layers, k, patch));
  return (
    <div className="rs-layercard__set">
      <button className="rs-btn rs-layercard__eye" aria-pressed={!s?.hidden} aria-label={s?.hidden ? 'Show layer' : 'Hide layer'} title={s?.hidden ? 'Show layer' : 'Hide layer'} onClick={() => set({ hidden: !s?.hidden })}>
        <Icon name={s?.hidden ? 'eyeOff' : 'eye'} size={16} />
      </button>
      {k > 0 && <SelectField large label="Blend" value={s?.blend ?? 'normal'} options={STACK_BLEND_MODES} onChange={(v) => set({ blend: v as StackBlendMode })} />}
      <NumberField large label="Opacity" name="Layer opacity" value={s?.opacity ?? usual} min={0} max={1} step={0.01} defaultValue={usual} onChange={(v) => set({ opacity: v })} />
    </div>
  );
}

/** The `controls` of Stack Layers' list. */
export const stackRowControls = (node: NodeInstance) => (k: number) => ({
  hidden: !!readLayers(node.params.layers)[k]?.hidden,
  node: <StackLayerControls node={node} k={k} />,
});
