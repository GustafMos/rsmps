import { useMemo, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { ColorPopover } from '../components/ColorPicker';
import { libraryAssetName } from '../lib/nodeTitle';
import { stopWires, type StopWire } from '../lib/stopWires';
import { makeStop, stopAlpha, stopText, swatchBg, type Stop } from '../lib/stops';
import { STOPS_HEAD_H, STOP_ROW_H } from '../lib/layout';
import { useApp, useEd } from '../store/context';
import { Socket } from './Socket';
import type { NodeInstance, SocketType } from '../../engine/types';

/**
 * A color list on the node face, one row per stop (`stopSockets`): the dot on the left edge of the row takes a picture or a color; a wired row
 * says where it comes from instead of showing the swatch; the last row adds a color. The wires themselves are drawn from the layout's socket
 * positions (`stopsHeight` in lib/layout.ts), so these rows must keep that geometry.
 */
export function StopRows({ node, paramKey, label, value, prefix, max, listSocket }: { node: NodeInstance; paramKey: string; label: string; value: Stop[]; prefix: string; max: number; listSocket: SocketType | null }) {
  const { ed, io } = useApp();
  const colors = Array.isArray(value) ? value : [];
  const sig = useEd((s) => JSON.stringify([...stopWires(s.level.nodes, s.level.edges, node.id, prefix, ed.registry, libraryAssetName(io.library)).entries()]));
  const wires = useMemo(() => new Map<number, StopWire>(JSON.parse(sig) as [number, StopWire][]), [sig]);
  const [open, setOpen] = useState<number | null>(null);
  const anchor = useRef<HTMLButtonElement | null>(null);
  const cur = open !== null ? colors[open] : undefined;
  const pictures = wires.size;

  return (
    <div className="rs-stops" data-nodrag-rows data-param-key={paramKey}>
      <div className="rs-stops__head" style={{ height: STOPS_HEAD_H }}>
        {listSocket && <Socket node={node.id} port={paramKey} type={listSocket} dir="in" title="Wire a whole list of colors here to replace every stop" />}
        <span className="rs-row__label" title={`${label}: one row per color. Wire a picture or a color into the dot on a row to use it for that stop.`}>{label}</span>
        <span className="rs-stops__n rs-num">{colors.length}{pictures ? ` · ${pictures} from wires` : ''}</span>
      </div>
      {colors.map((c, i) => {
        const w = wires.get(i);
        const dot = i < max;
        return (
          <div key={i} className={`rs-stops__row${w ? ' is-wired' : ''}`} style={{ height: STOP_ROW_H }} data-stop-row={i + 1}>
            {dot && <Socket node={node.id} port={`${prefix}${i + 1}`} type="image" dir="in" wired={!!w} title={`Color ${i + 1}: wire a picture or a color here to use it instead of the swatch`} />}
            {w ? (
              <div className="rs-stops__from" title={`Color ${i + 1} comes from ${w.name}`}>
                <Icon name="image" size={13} />
                <span>{w.name}</span>
              </div>
            ) : (
              <button
                type="button"
                className="rs-stops__sw"
                data-nodrag
                style={{ background: swatchBg(c) }}
                title="Tap to change this color"
                aria-label={`Color ${i + 1}, ${stopText(c)}. Tap to change`}
                onClick={(e) => { anchor.current = e.currentTarget; setOpen(open === i ? null : i); }}
              />
            )}
            {!w && <span className="rs-stops__hex rs-mono">{stopText(c)}</span>}
            <span className="rs-stops__idx rs-num">{i + 1}</span>
          </div>
        );
      })}
      <button
        type="button"
        className="rs-stops__add"
        data-nodrag
        style={{ height: STOP_ROW_H }}
        title="Add another color stop"
        onClick={() => { const last = colors[colors.length - 1]; ed.setStopList(node.id, paramKey, [...colors, last ? [...last] : [0.5, 0.5, 0.5]]); }}
      >
        <Icon name="plus" size={13} /> add color
      </button>
      {cur && open !== null && (
        <ColorPopover
          anchor={anchor.current}
          extra={colors.map((c) => [c[0], c[1], c[2]] as [number, number, number])}
          value={[cur[0], cur[1], cur[2], stopAlpha(cur)]}
          onChange={(v) => ed.setParam(node.id, paramKey, colors.map((x, j) => (j === open ? makeStop(v, v[3]) : x)))}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}
