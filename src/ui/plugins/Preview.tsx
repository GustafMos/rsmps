import * as React from 'react';
import { useIo } from '../store/context';

/**
 * `api.ui.Preview`: a live picture of one Output node (an Image Output), for a plugin page. It reuses the player's node feed (the same one a
 * Display window uses), so the node must be an Output; the feed is counted by holder and stops when the preview goes away.
 * `onTap(u, v)` gets the position of a tap in 0..1 of the picture (u from the left, v from the top).
 */
export function Preview({ nodeId, port, onTap, maxSide = 960, label }: { nodeId: string | null | undefined; port?: string; onTap?: (u: number, v: number) => void; maxSide?: number; label?: string }) {
  const io = useIo();
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = React.useState<{ w: number; h: number } | null>(null);
  const who = React.useId();
  // a 2D canvas the browser lost (the graphics process restarted) is replaced by a fresh one: the picture comes back by itself
  const [gen, setGen] = React.useState(0);

  React.useEffect(() => {
    if (!nodeId) return;
    const holder = `plugin-preview:${who}`;
    io.player.setNodeFeed(nodeId, true, holder, maxSide, port);
    let raf = 0;
    let stopped = false;
    const draw = () => {
      if (stopped) return;
      const src = io.player.nodeFeedCanvas(nodeId, port);
      const dst = canvasRef.current;
      if (src && dst && src.width > 0 && src.height > 0) {
        if (dst.width !== src.width || dst.height !== src.height) {
          dst.width = src.width;
          dst.height = src.height;
          setSize({ w: src.width, h: src.height });
        }
        const g = dst.getContext('2d');
        if (g?.isContextLost?.()) setGen((n) => n + 1);
        else g?.drawImage(src, 0, 0);
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      io.player.setNodeFeed(nodeId, false, holder, undefined, port);
    };
  }, [io, nodeId, port, maxSide, who]);

  const tap = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    if (!onTap || r.width <= 0 || r.height <= 0) return;
    onTap(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)));
  };

  return (
    <div className="rs-plugprev" data-plugin-preview={nodeId ?? ''}>
      <canvas
        key={gen}
        ref={canvasRef}
        className="rs-plugprev__canvas"
        width={size?.w ?? 16}
        height={size?.h ?? 9}
        style={{ aspectRatio: size ? `${size.w} / ${size.h}` : '16 / 9', cursor: onTap ? 'crosshair' : undefined }}
        aria-label={label ?? 'Live picture'}
        onPointerDown={onTap ? tap : undefined}
      />
      {!size && <div className="rs-plugprev__wait">{nodeId ? 'Waiting for the picture. Is the Output wired and the project playing?' : 'No Output to show yet.'}</div>}
    </div>
  );
}
