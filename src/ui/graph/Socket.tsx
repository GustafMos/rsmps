import { KIND_INFO, kindLabel } from '../../engine/families';
import type { SocketType } from '../../engine/types';

export function Socket({ node, port, type, dir, wired, title, pix }: { node: string; port: string; type: SocketType; dir: 'in' | 'out'; wired?: boolean; title?: string; /** a number setting that takes a picture pixel by pixel */ pix?: boolean }) {
  const kind = kindLabel(type);
  return <span className={`rs-sock rs-sock--${type} rs-sock--${dir}${wired ? ' is-wired' : ''}`} data-sock data-node={node} data-port={port} data-dir={dir} data-type={type} data-pix={pix ? '' : undefined} data-mark={KIND_INFO[type]?.mark} title={title ? `${title}\n${kind}` : kind} />;
}
