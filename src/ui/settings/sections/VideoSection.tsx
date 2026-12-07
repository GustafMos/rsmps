import { isDesktop } from '../../../io/desktop';
import { useDevices } from '../../components/DeviceField';
import { useApp } from '../../store/context';
import { useSelector } from '../../store/createStore';
import { getLive } from '../../store/live';
import { DEFAULT_OPTS, type OutputEnlarge, type OutputFit } from '../../store/output';
import { VIEWER_ENLARGES, resetAppSettings, setAppSettings, useAppSettings } from '../prefs';
import { Choice, Row, Section, Switch } from './ui';

const FITS: readonly { id: OutputFit; label: string }[] = [
  { id: 'fit', label: 'Fit' },
  { id: 'fill', label: 'Fill' },
  { id: 'native', label: 'Real size' },
];

const ENLARGES: readonly { id: OutputEnlarge; label: string }[] = [
  { id: 'sharp', label: 'Sharp pixels' },
  { id: 'smooth', label: 'Smooth' },
];

export function VideoSection() {
  const app = useApp();
  const s = useAppSettings();
  const { devices: cams } = useDevices('video-input');
  const out = getLive(app).output;
  const o = useSelector(out.store, (st) => st.opts);
  const known = !s.camera || cams.some((d) => d.id === s.camera);
  return (
    <Section
      title="Camera & display"
      onReset={() => {
        resetAppSettings(['camera', 'viewerEnlarge']);
        out.setOpts(DEFAULT_OPTS);
      }}
    >
      <Row label="Camera" hint="Used by camera nodes that are left on “Automatic”. A node set to front or back keeps its side." id="rs-set-cam">
        <select id="rs-set-cam" className="rs-select" value={s.camera} onChange={(e) => setAppSettings({ camera: e.target.value })}>
          <option value="">Automatic</option>
          {cams.filter((d) => d.id !== '').map((d) => (
            <option key={d.id} value={d.id}>{d.label || 'Unnamed camera'}</option>
          ))}
          {!known && <option value={s.camera}>Chosen camera (not connected)</option>}
        </select>
      </Row>
      <Row label="Output window: picture size" hint="Fit shows the whole picture. Fill covers the screen. Real size shows one pixel per pixel.">
        <Choice label="Output window picture size" value={o.fit} options={FITS} onChange={(fit) => out.setOpts({ fit })} />
      </Row>
      <Row label="Output window: enlarge with" hint="Sharp pixels keeps hard square pixels. Smooth blends them. This changes the look, not the speed: for speed, use a Render Scale node.">
        <Choice label="Output window enlarge with" value={o.enlarge} options={ENLARGES} onChange={(enlarge) => out.setOpts({ enlarge })} />
      </Row>
      <Row label="Viewer: enlarge with" hint="How the picture in the editor looks when it is bigger than its real size. This changes the look, not the speed.">
        <Choice label="Viewer enlarge with" value={s.viewerEnlarge} options={VIEWER_ENLARGES} onChange={(viewerEnlarge) => setAppSettings({ viewerEnlarge })} />
      </Row>
      <Row label="Output window: background" hint="The colour around the picture.">
        <input className="rs-set__color" type="color" aria-label="Output window background colour" value={o.bg} onChange={(e) => out.setOpts({ bg: e.target.value })} />
      </Row>
      <Row label="Output window: hide the help text" hint="Shows only the picture, with no key hints on top.">
        <Switch label="Hide the help text" on={o.clean} onChange={(clean) => out.setOpts({ clean })} />
      </Row>
      {isDesktop() && (
        <Row label="Output window: which screen" hint="Automatic picks the first screen that is not the main window's." id="rs-set-disp">
          <select id="rs-set-disp" className="rs-select" value={o.display} onChange={(e) => out.setOpts({ display: e.target.value as typeof o.display })}>
            <option value="auto">Automatic</option>
            <option value="1">Screen 1</option>
            <option value="2">Screen 2</option>
            <option value="3">Screen 3</option>
          </select>
        </Row>
      )}
    </Section>
  );
}
