import { useApp } from '../store/context';
import { showMenu } from '../menus/menuRegistry';
import { wayMenuItems, type ChipInfo } from './wireChipModel';
import type { Pt } from './wireRoute';
import './wirechip.css';

/** The small pill in the middle of a converting wire. Tap it to pick another way (or to insert a node that does the same job with settings). */
export function WireChip({ edgeId, info, at }: { edgeId: string; info: ChipInfo; at: Pt }) {
  const { ed } = useApp();
  const open = (x: number, y: number) =>
    showMenu({ x, y }, wayMenuItems(info, edgeId, at, {
      setWay: (id, way) => ed.setWireConversion(id, way),
      insertNode: (id, type, p) => ed.insertNodeOnWire(id, type, p),
      titleOf: (type) => ed.registry.get(type)?.title,
    }), 'Change conversion');
  return (
    <button
      type="button"
      className="rs-convchip"
      data-nodrag
      style={{ ['--cx' as string]: at.x, ['--cy' as string]: at.y }}
      title={`${info.chip}: ${info.way.describe} Tap to change.`}
      aria-label={`Wire converts: ${info.chip}. Change`}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        open(r.left + r.width / 2, r.bottom + 4);
      }}
    >
      <span className="rs-convchip__pill">{info.chip}</span>
    </button>
  );
}
