import type { SocketType } from '../../engine/types';

export function Socket({ node, port, type, dir, wired, title }: { node: string; port: string; type: SocketType; dir: 'in' | 'out'; wired?: boolean; title?: string }) {
  return <span className={`rs-sock rs-sock--${type} rs-sock--${dir}${wired ? ' is-wired' : ''}`} data-sock data-node={node} data-port={port} data-dir={dir} data-type={type} title={title} />;
}
