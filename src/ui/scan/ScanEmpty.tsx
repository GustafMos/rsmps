import { Icon } from '../components/Icon';

/** State A: nothing scanned yet. One card, one main button, the rest are quiet links. */
export function ScanEmpty({ over, onChoose, onSample, onPhone, onBlank, onTexture, onHelp, phoneOpen }: { over: boolean; onChoose: () => void; onSample: () => void; onPhone: () => void; onBlank: () => void; onTexture: () => void; onHelp: () => void; phoneOpen: boolean }) {
  return (
    <section className={`rs-sc__card rs-sc__empty${over ? ' is-over' : ''}`} aria-label="Scan your drawings back">
      <Icon name="image" size={28} />
      <h2 className="rs-sc__title">Scan your drawings back</h2>
      <p className="rs-sc__lead">Photograph your printed sheets, any order, all four corner markers in view.</p>
      <div className="rs-sc__cardbtns">
        <button className="rs-btn rs-btn--primary" onClick={onChoose}>Choose photos…</button>
        <button className={`rs-btn${phoneOpen ? ' is-on' : ''}`} onClick={onPhone}>Use my phone&apos;s camera…</button>
      </div>
      <p className="rs-sc__hint rs-sc__droptip">You can also drop photos here.</p>
      <div className="rs-sc__links">
        <button className="rs-sc__link" onClick={onSample}>Try sample sheets</button>
        <button className="rs-sc__link" onClick={onBlank}>Print blank sheets…</button>
        <button className="rs-sc__link" onClick={onTexture}>Make a paper texture…</button>
        <button className="rs-sc__link" onClick={onHelp}>How to print and photograph</button>
      </div>
    </section>
  );
}
