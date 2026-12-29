// The way back to a plugin's page: while the project holds nodes of a pack that adds pages, the pack's first page has its own button in
// the top bar (desktop and phone).
import { pluginHost, type PackPage } from '../../io/plugin-host';
import { Icon } from '../components/Icon';
import { useEd } from '../store/context';
import { usePluginHost } from './hooks';
import { homePages } from './home-pages';

export function PageButtons({ compact = false }: { compact?: boolean }) {
  usePluginHost();
  const nodes = useEd((s) => s.graph.nodes);
  return (
    <>
      {homePages<PackPage>(pluginHost.pages(), nodes).map((p) => (
        <button key={p.id} className={`rs-btn${compact ? ' rs-btn--icon rs-btn--ghost' : ''}`} onClick={() => pluginHost.openPage(p.id)} title={p.title} aria-label={`Open ${p.title}`} data-plugin-page-button={p.id}>
          <Icon name="puzzle" size={compact ? 18 : 16} />{!compact && <span>{p.title}</span>}
        </button>
      ))}
    </>
  );
}
