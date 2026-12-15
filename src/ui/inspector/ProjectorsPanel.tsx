import { useState } from 'react';
import { MAX_OVERLAP } from '../../engine/lib/projector-slices';
import { NumberField } from '../components/NumberField';
import { SelectField } from '../components/fields';
import { frameGraph } from '../graph/gestures';
import type { ActionCtx } from './inspectorActions';

/** Output "Projectors side by side": how many projectors and how much they overlap, then one button that builds the chains. */
export function ProjectorsSideBySide({ id, ed, app }: ActionCtx) {
  const [count, setCount] = useState('2');
  const [overlap, setOverlap] = useState(15);
  return (
    <div className="rs-insp__sec" data-projectors-setup>
      <div className="rs-caps">Projectors side by side</div>
      <div className="rs-insp__row">
        <label className="rs-insp__label"><span className="rs-insp__lt">Projectors</span></label>
        <div className="rs-insp__ctl">
          <SelectField large value={count} options={['2', '3', '4'].map((v) => ({ value: v, label: v }))} onChange={setCount} label="Projectors" />
        </div>
      </div>
      <div className="rs-insp__row">
        <label className="rs-insp__label"><span className="rs-insp__lt">Overlap</span></label>
        <div className="rs-insp__ctl">
          <NumberField large name="Overlap" value={overlap} min={0} max={MAX_OVERLAP} step={1} unit="%" defaultValue={15} onChange={setOverlap} />
        </div>
      </div>
      <button className="rs-btn rs-btn--primary" data-set-up-projectors onClick={() => { if (ed.setUpProjectorsSideBySide(id, Number(count), overlap)) frameGraph(app); }}>Set up projectors</button>
      <p className="rs-insp__hint">Makes one Output per projector, each showing its part of the picture, with soft edges where they overlap.</p>
    </div>
  );
}
