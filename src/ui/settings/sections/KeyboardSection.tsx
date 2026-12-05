import { useApp } from '../../store/context';
import { Row, Section } from './ui';

export function KeyboardSection() {
  const { ed } = useApp();
  return (
    <Section title="Keyboard & add-ons">
      <Row label="Keyboard shortcuts" hint="See every key that does something.">
        <button type="button" className="rs-btn" onClick={() => ed.openDialog('shortcuts')}>Show shortcuts</button>
      </Row>
      <Row label="Change shortcuts" hint="Pick your own key for any action.">
        <button type="button" className="rs-btn" onClick={() => ed.openDialog('keymap')}>Customize shortcuts…</button>
      </Row>
      <Row label="Plugins and add-ons" hint="Add new nodes, and install extras such as video tools.">
        <button type="button" className="rs-btn" onClick={() => ed.openDialog('plugins')}>Open plugins and add-ons</button>
      </Row>
      <Row label="Backups" hint="Saved copies of your projects, to go back to an earlier one.">
        <button type="button" className="rs-btn" onClick={() => ed.openDialog('backups')}>Open backups</button>
      </Row>
    </Section>
  );
}
