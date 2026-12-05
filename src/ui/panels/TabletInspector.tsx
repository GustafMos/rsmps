import { Inspector } from '../inspector/Inspector';
import { OutputsSection } from '../sidebar/OutputsSection';

/** The tablet's Inspector drawer: the inspector with the Outputs list stacked below it (the same arrangement as the desktop's right column). */
export function TabletInspector() {
  return (
    <aside className="rs-right rs-right--tablet">
      <div className="rs-right__insp">
        <Inspector />
      </div>
      <OutputsSection />
    </aside>
  );
}
