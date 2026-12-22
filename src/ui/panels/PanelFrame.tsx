import { Inspector } from '../inspector/Inspector';
import { MediaContent } from '../sidebar/Sidebar';
import { OutputsSection } from '../sidebar/OutputsSection';
import { DataPanel } from '../data-view/DataView';
import { LayersPanel } from '../layers-panel/LayersPanel';
import { PanelHeader } from './PanelHeader';
import { PANEL_TITLES, type PanelId } from '../store/panels';

/** One side panel with its header, wherever it is shown (a column, or a pop-out window). */
export function PanelFrame({ id }: { id: PanelId }) {
  return (
    <section className={`rs-pnl rs-pnl--${id}`} aria-label={PANEL_TITLES[id]}>
      {id === 'media' && <MediaContent />}
      {id === 'inspector' && (
        <>
          <PanelHeader id="inspector" />
          <Inspector />
        </>
      )}
      {id === 'outputs' && <OutputsSection stacked />}
      {id === 'data' && (
        <>
          <PanelHeader id="data" />
          <DataPanel />
        </>
      )}
      {id === 'layers' && (
        <>
          <PanelHeader id="layers" />
          <LayersPanel />
        </>
      )}
    </section>
  );
}
