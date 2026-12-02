import { useState } from 'react';
import { useApp } from '../store/context';
import type { NodeInstance } from '../../engine/types';
import { addNode, connect, setParam } from '../../engine/graph';
import { MAX_BANDS, MIN_BANDS, SHAPES, STAMP_IDS, bandStart, evenOut, nextFreeStamp, normalizeBands, removeBand, reverseBands, setBandEnd, splitBand, stampIndex, stampsUsed, type Band, type ShapeId } from '../../engine/nodes/stylize/shape-dither-bands';
import './shape-dither.css';

function starPoints(n: number, outer: number, inner: number): string {
  const pts: string[] = [];
  for (let i = 0; i < n * 2; i++) {
    const a = (Math.PI * i) / n - Math.PI / 2;
    const r = i % 2 === 0 ? outer : inner;
    pts.push(`${(12 + Math.cos(a) * r).toFixed(1)},${(12 + Math.sin(a) * r).toFixed(1)}`);
  }
  return pts.join(' ');
}

/** A small picture of a shape (24x24). */
export function ShapeGlyph({ shape, size = 22 }: { shape: ShapeId; size?: number }) {
  let body: React.ReactNode;
  switch (shape) {
    case 'empty': body = <circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 3" opacity="0.6" />; break;
    case 'circle': body = <circle cx="12" cy="12" r="9" fill="currentColor" />; break;
    case 'square': body = <rect x="3.5" y="3.5" width="17" height="17" fill="currentColor" />; break;
    case 'rounded': body = <rect x="3" y="3" width="18" height="18" rx="6" fill="currentColor" />; break;
    case 'octagon': body = <polygon points="8,2.5 16,2.5 21.5,8 21.5,16 16,21.5 8,21.5 2.5,16 2.5,8" fill="currentColor" />; break;
    case 'diamond': body = <polygon points="12,1.5 22.5,12 12,22.5 1.5,12" fill="currentColor" />; break;
    case 'triangle': body = <polygon points="12,3 22,20.5 2,20.5" fill="currentColor" />; break;
    case 'star': body = <polygon points={starPoints(5, 11, 4.6)} fill="currentColor" />; break;
    case 'star4': body = <polygon points={starPoints(4, 11.5, 4)} fill="currentColor" />; break;
    case 'cross': body = <path d="M9 2.5h6v6.5h6.5v6H15v6.5H9V15H2.5V9H9z" fill="currentColor" />; break;
    case 'heart': body = <path d="M12 21.5C4 15 2 11 2 7.6A5.1 5.1 0 0 1 12 6a5.1 5.1 0 0 1 10 1.6C22 11 20 15 12 21.5z" fill="currentColor" />; break;
    default: body = <g><rect x="2.5" y="2.5" width="19" height="19" rx="3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeDasharray="3 2.5" /><text x="12" y="17" textAnchor="middle" fontSize="13" fontWeight="700" fill="currentColor">{'ABCD'[stampIndex(shape)]}</text></g>;
  }
  return <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">{body}</svg>;
}

/** Shape Dither's inspector section: the tone bar and one row per tone band. Every edit writes the whole list in one undo step. */
export function ShapeDitherPanel({ node, wired }: { node: NodeInstance; wired: ReadonlySet<string> }) {
  const { ed } = useApp();
  const bands = normalizeBands(node.params.bands);
  const [sel, setSel] = useState(0);
  const cur = Math.min(sel, bands.length - 1);
  const write = (next: Band[] | null) => { if (next) ed.setParam(node.id, 'bands', next); };
  const patch = (i: number, p: Partial<Band>) => write(bands.map((b, k) => (k === i ? { ...b, ...p } : b)));
  const missingShape = stampsUsed(bands).filter((k) => !wired.has(STAMP_IDS[k]));
  /** One undo step: a new Shape node, wired into the socket this band needs (or the next free one), and the band pointed at it. */
  const useShapeNode = (i: number) => {
    const own = stampIndex(bands[i].shape);
    const slot = own >= 0 && !wired.has(STAMP_IDS[own]) ? own : nextFreeStamp(bands, wired);
    if (slot < 0) { ed.toast('All four Shape sockets are taken. Point a band at one that is wired, or disconnect one first.', 'info'); return; }
    ed.editLevel((g) => {
      const r = addNode(g, ed.registry, 'shape', { x: node.x - 300, y: node.y + 150 * slot }, { kind: 'star', sides: 5, fill: [1, 1, 1, 1], width: 0.5, height: 0.5 });
      const g2 = connect(r.graph, ed.registry, { node: r.node.id, port: 'image' }, { node: node.id, port: STAMP_IDS[slot] });
      return setParam(g2, node.id, 'bands', bands.map((b, k) => (k === i ? { ...b, shape: STAMP_IDS[slot] } : b)));
    });
  };
  // the widest band is the one "Add band" splits when none is picked
  const widest = bands.reduce((best, b, i) => (b.upTo - bandStart(bands, i) > bands[best].upTo - bandStart(bands, best) ? i : best), 0);

  return (
    <div className="rs-insp__sec rs-sd" data-testid="shape-dither-panel">
      <div className="rs-caps">Tones</div>
      <p className="rs-insp__hint">Dark on the left, bright on the right. Each band gets its own shape. Tap a band to edit it.</p>
      <div className="rs-sd__bar" role="group" aria-label="Brightness bands, dark to bright">
        {bands.map((b, i) => (
          <button key={i} type="button" className={`rs-sd__seg${i === cur ? ' is-sel' : ''}`} style={{ flexGrow: Math.max(b.upTo - bandStart(bands, i), 6), background: `rgb(${Math.round(((bandStart(bands, i) + b.upTo) / 2))} ${Math.round(((bandStart(bands, i) + b.upTo) / 2))} ${Math.round(((bandStart(bands, i) + b.upTo) / 2))})` }} aria-pressed={i === cur} title={`Band ${i + 1}: ${SHAPES.find((s) => s.id === b.shape)?.label}, brightness ${bandStart(bands, i)} to ${b.upTo}`} onClick={() => setSel(i)}>
            <ShapeGlyph shape={b.shape} size={20} />
          </button>
        ))}
      </div>
      <div className="rs-sd__scale"><span>dark</span><span>bright</span></div>
      {bands.map((b, i) => (
        <div key={i} className={`rs-sd__row${i === cur ? ' is-sel' : ''}`} onClick={() => setSel(i)}>
          <div className="rs-sd__head">
            <span className="rs-sd__ico"><ShapeGlyph shape={b.shape} size={26} /></span>
            <select aria-label={`Shape of band ${i + 1}`} value={b.shape} onChange={(e) => patch(i, { shape: e.target.value as ShapeId })}>
              {SHAPES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
            <button type="button" className="rs-btn rs-sd__x" aria-label={`Remove band ${i + 1}`} title="Remove this band" disabled={bands.length <= MIN_BANDS} onClick={(e) => { e.stopPropagation(); write(removeBand(bands, i)); setSel(0); }}>×</button>
          </div>
          {i === cur && (
            <div className="rs-sd__detail">
              {b.shape !== 'empty' && <button type="button" className="rs-btn" title="Adds a Shape node, wires it into the next free Shape socket and uses it for this band" onClick={() => useShapeNode(i)}>Use a Shape node</button>}
              <label className="rs-sd__f"><span>{i === bands.length - 1 ? 'Up to the brightest' : `Up to brightness ${b.upTo}`}</span>
                <input type="range" min={0} max={255} step={1} value={b.upTo} disabled={i === bands.length - 1} onChange={(e) => write(setBandEnd(bands, i, Number(e.target.value)))} /></label>
              <label className="rs-sd__f"><span>Size {Math.round(b.size)}%</span>
                <input type="range" min={5} max={200} step={1} value={b.size} onChange={(e) => patch(i, { size: Number(e.target.value) })} /></label>
              <label className="rs-sd__f"><span>Width {Math.round(b.width)}%</span>
                <input type="range" min={20} max={200} step={1} value={b.width} onChange={(e) => patch(i, { width: Number(e.target.value) })} /></label>
            </div>
          )}
        </div>
      ))}
      <div className="rs-sd__btns">
        <button type="button" className="rs-btn" disabled={bands.length >= MAX_BANDS} title="Split the picked band in two" onClick={() => { write(splitBand(bands, sel < bands.length ? cur : widest)); }}>Add band</button>
        <button type="button" className="rs-btn" title="Give every band the same share of the brightness range" onClick={() => write(evenOut(bands))}>Even out</button>
        <button type="button" className="rs-btn" title="Swap the order of the shapes: dark shapes become light ones" onClick={() => write(reverseBands(bands))}>Reverse</button>
      </div>
      {missingShape.length > 0 && <p className="rs-insp__err" role="status">Nothing is wired into Shape {missingShape.map((k) => 'ABCD'[k]).join(', ')} yet, so circles are drawn there. Press Use a Shape node on that band, or wire any picture into it.</p>}
      <p className="rs-insp__hint">Shape A to D: wire any picture in (a Shape node, a drawing, a logo). Only the drawn part is used, cropped to fit the cell. If the picture has see-through parts, its outline is the stamp. If it is solid, its bright parts are the stamp.</p>
    </div>
  );
}
