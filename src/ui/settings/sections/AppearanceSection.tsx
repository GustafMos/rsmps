import { useState } from 'react';
import { saveWireStyle, wireStyle } from '../../graph/controller';
import type { WireStyle } from '../../graph/wireRoute';
import { resetPanelLayout } from '../../store/panels';
import { useApp } from '../../store/context';
import { nodeViewStore } from '../../store/nodeView';
import { ACCENTS, LOOKS, THEMES, UI_SIZES, resetAppSettings, setAppSettings, useAppSettings } from '../prefs';
import { Choice, Row, Section, Switch } from './ui';

export function AppearanceSection() {
  const { graphCtl } = useApp();
  const s = useAppSettings();
  const [style, setStyle] = useState(wireStyle);
  const setWires = (st: WireStyle) => {
    setStyle(st);
    saveWireStyle(st);
    graphCtl.setWireStyle(st);
    nodeViewStore.set((v) => ({ ...v })); // draw the wires again
  };
  return (
    <Section
      title="Appearance"
      onReset={() => {
        resetAppSettings(['look', 'wireMotion', 'theme', 'accent', 'uiSize']);
        setWires('curved');
      }}
    >
      <Row label="Look" hint={LOOKS.find((l) => l.id === s.look)?.hint ?? ''}>
        <Choice label="Look" value={s.look} options={LOOKS} onChange={(look) => setAppSettings({ look })} />
      </Row>
      <Row label="Wire motion" hint="Wires glow and move while the graph is working. Turn off on slow devices.">
        <Switch label="Wire motion" on={s.wireMotion} onChange={(v) => setAppSettings({ wireMotion: v })} />
      </Row>
      <Row label="Theme" hint={THEMES.find((t) => t.id === s.theme)?.hint ?? ''}>
        <Choice label="Theme" value={s.theme} options={THEMES} onChange={(theme) => setAppSettings({ theme })} />
      </Row>
      <Row label="Accent colour" hint="The colour of buttons and highlights.">
        <div className="rs-set__swatches" role="radiogroup" aria-label="Accent colour">
          {ACCENTS.map((a) => {
            // in the Floating cards look the first swatch is the look's own colour (teal), so it is called "Default" and drawn from a token
            const own = a.id === 'blue' && s.look === 'float';
            const label = own ? 'Default' : a.label;
            return <button key={a.id} type="button" role="radio" aria-checked={a.id === s.accent} aria-label={label} title={own ? 'Default: follows the look' : label} data-default={own ? '' : undefined} className={`rs-set__swatch${a.id === s.accent ? ' is-on' : ''}`} style={own ? undefined : { background: a.accent }} onClick={() => setAppSettings({ accent: a.id })} />;
          })}
        </div>
      </Row>
      <Row label="Text size" hint="Makes the writing bigger or smaller. Buttons and the node canvas keep their size.">
        <Choice label="Text size" value={s.uiSize} options={UI_SIZES.map((n) => ({ id: n, label: `${n}%` }))} onChange={(uiSize) => setAppSettings({ uiSize })} />
      </Row>
      <Row label="Wires" hint="How wires are drawn. Both kinds go around the nodes in their way: Curved ones bend smoothly, Straight ones only turn at right angles.">
        <Choice label="Wires" value={style} options={[{ id: 'curved', label: 'Curved' }, { id: 'square', label: 'Straight' }]} onChange={(v) => setWires(v as WireStyle)} />
      </Row>
      <Row label="Panel layout" hint="Puts every panel back in its usual place and brings popped-out panels home.">
        <button type="button" className="rs-btn" onClick={() => resetPanelLayout()}>Reset panel layout</button>
      </Row>
    </Section>
  );
}
