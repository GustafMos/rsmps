import { Inspector } from '../inspector/Inspector';
import { OutputsSection } from '../sidebar/OutputsSection';
import { LayersPanel } from '../layers-panel/LayersPanel';
import { setPanelOpen, usePanels } from '../store/panels';

/** The tablet's Inspector drawer: the inspector with the Outputs list stacked below it (the same arrangement as the desktop's right column). */
export function TabletInspector() {
  const layers = usePanels((s) => s.panels.layers.open);
  return (
    <aside className="rs-right rs-right--tablet">
      {layers && (
        <div className="rs-right__insp">
          <LayersPanel onClose={() => setPanelOpen('layers', false)} />
        </div>
      )}
      <div className="rs-right__insp">
        <Inspector />
      </div>
      <OutputsSection />
    </aside>
  );
}
