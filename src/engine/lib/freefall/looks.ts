/** The skies of the Free Fall: one per project, melting into the next. */
export interface Sky {
  id: string;
  name: string;
  deep: string;
  mid: string;
  out: string;
  fog: string;
  cloud: string;
  cloudAlpha: number;
  wind: number;
  /** Two colours of the confetti. */
  c1: string;
  c2: string;
  thermal: number;
  stars: number;
  spiral: number;
  /** 1 = tree tops fall past. */
  trees: number;
}

const S = (o: Pick<Sky, 'id' | 'name' | 'deep' | 'mid' | 'out' | 'fog' | 'c1' | 'c2'> & Partial<Sky>): Sky => ({ cloud: '#ffffff', cloudAlpha: 0.8, wind: 0.5, thermal: 0, stars: 0, spiral: 0, trees: 0, ...o });

export const SKIES: Sky[] = [
  S({ id: 'blue', name: 'Blue sky', deep: '#d9f3ff', mid: '#3aaad8', out: '#14609e', fog: '#7ecbea', c1: '#3f7a12', c2: '#e7d23a', cloudAlpha: 0.85, wind: 0.55, trees: 1 }),
  S({ id: 'pink', name: 'Pink evening', deep: '#fff0e4', mid: '#f59ac0', out: '#8b5fb4', fog: '#f7b3cc', c1: '#ff6fa8', c2: '#fff1d8', cloud: '#ffd9e8', cloudAlpha: 1 }),
  S({ id: 'candy', name: 'Candy', deep: '#fff3b0', mid: '#ff8fb0', out: '#38bfae', fog: '#ffa9bd', c1: '#38bfae', c2: '#fff3b0', cloud: '#ffe2d0', wind: 0.4 }),
  S({ id: 'red', name: 'Red heat', deep: '#ffc43a', mid: '#b3140c', out: '#3a0206', fog: '#9c1208', c1: '#7a0d00', c2: '#ffb414', cloud: '#d8603a', cloudAlpha: 0.3, wind: 0.3 }),
  S({ id: 'thermal', name: 'Thermal', deep: '#fff200', mid: '#ff5a00', out: '#c00010', fog: '#ff4a00', c1: '#c00010', c2: '#fff200', cloud: '#ffe070', cloudAlpha: 0.5, wind: 0.5, thermal: 1 }),
  S({ id: 'sea', name: 'Deep sea', deep: '#ff7a2a', mid: '#0c6f78', out: '#02202a', fog: '#0a4b55', c1: '#03303a', c2: '#ff7a1e', cloud: '#3aa0a0', cloudAlpha: 0.3, wind: 0.35 }),
  S({ id: 'space', name: 'Space', deep: '#1b1140', mid: '#07061a', out: '#000006', fog: '#05040f', c1: '#4a3c90', c2: '#c9c0ff', cloud: '#4a3c90', cloudAlpha: 0.28, wind: 0.3, stars: 1 }),
  S({ id: 'spiral', name: 'Spiral', deep: '#ffffff', mid: '#3a2ad0', out: '#0a0430', fog: '#2a1590', c1: '#18e0d0', c2: '#ff2fa0', cloud: '#a8a0ff', cloudAlpha: 0.2, spiral: 0.55 }),
];

const plain = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** The skies of `text` (names, one per line or comma); unknown names are left out. Empty = all of them in turn. */
export function skyList(text: string): Sky[] {
  const found = text
    .split(/[\n,]+/)
    .map(plain)
    .filter(Boolean)
    .flatMap((t) => SKIES.filter((l) => plain(l.name) === t || l.id === t).slice(0, 1));
  return found.length ? found : SKIES;
}
