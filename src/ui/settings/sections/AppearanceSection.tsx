import { useState } from 'react';
import { saveWiresGoAround, wiresGoAround } from '../../graph/controller';
import { resetPanelLayout } from '../../store/panels';
import { useApp } from '../../store/context';
import { nodeViewStore } from '../../store/nodeView';
import { ACCENTS, THEMES, UI_SIZES, resetAppSettings, setAppSettings, useAppSettings } from '../prefs';
import { Choice, Row, Section } from './ui';

export function AppearanceSection() {
  const { graphCtl } = useApp();
  const s = useAppSettings();
  const [around, setAround] = useState(wiresGoAround);
  const setWires = (on: boolean) => {
    setAround(on);
    saveWiresGoAround(on);
    graphCtl.setRouting(on);
    nodeViewStore.set((v) => ({ ...v })); // draw the wires again
  };
  return (
    <Section
      title="Appearance"
      onReset={() => {
        resetAppSettings(['theme', 'accent', 'uiSize']);
        setWires(true);
      }}
    >
      <Row label="Theme" hint={THEMES.find((t) => t.id === s.theme)?.hint ?? ''}>
        <Choice label="Theme" value={s.theme} options={THEMES} onChange={(theme) => setAppSettings({ theme })} />
      </Row>
      <Row label="Accent colour" hint="The colour of buttons and highlights.">
        <div className="rs-set__swatches" role="radiogroup" aria-label="Accent colour">
          {ACCENTS.map((a) => (
            <button key={a.id} type="button" role="radio" aria-checked={a.id === s.accent} aria-label={a.label} title={a.label} className={`rs-set__swatch${a.id === s.accent ? ' is-on' : ''}`} style={{ background: a.accent }} onClick={() => setAppSettings({ accent: a.id })} />
          ))}
        </div>
      </Row>
      <Row label="Text size" hint="Makes the writing bigger or smaller. Buttons and the node canvas keep their size.">
        <Choice label="Text size" value={s.uiSize} options={UI_SIZES.map((n) => ({ id: n, label: `${n}%` }))} onChange={(uiSize) => setAppSettings({ uiSize })} />
      </Row>
      <Row label="Wires" hint="Curved wires steer around the nodes in their way. Straight ones go the short way.">
        <Choice label="Wires" value={around ? 'around' : 'plain'} options={[{ id: 'around', label: 'Curved' }, { id: 'plain', label: 'Straight' }]} onChange={(v) => setWires(v === 'around')} />
      </Row>
      <Row label="Panel layout" hint="Puts every panel back in its usual place and brings popped-out panels home.">
        <button type="button" className="rs-btn" onClick={() => resetPanelLayout()}>Reset panel layout</button>
      </Row>
    </Section>
  );
}
