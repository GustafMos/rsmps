/** The looks of the Endless Road: the air, the ground and what stands beside it. One look per project, melting into the next. */

/** Scenery row: shape, chance per 8 m of road and side, nearest and farthest distance from the middle, smallest and biggest size. */
export type PropRow = [kind: string, chance: number, x0: number, x1: number, s0: number, s1: number];

export interface Look {
  id: string;
  name: string;
  top: string;
  hor: string;
  ridgeCol: string;
  fog: string;
  g1: string;
  g2: string;
  road: string;
  line: string;
  amb: string;
  sunLight: string;
  sunCol: string;
  night: number;
  stars: number;
  thermal: number;
  /** 0 fields, 1 flat colour bars, 2 moon dust, 3 runway. */
  ground: number;
  cloud: number;
  cloudCol: string;
  ridge: number;
  sunSize: number;
  sunX: number;
  sunY: number;
  props: PropRow[];
}

const L = (o: Pick<Look, 'id' | 'name' | 'top' | 'hor' | 'ridgeCol' | 'fog' | 'g1' | 'g2' | 'road' | 'line' | 'sunCol' | 'props'> & Partial<Look>): Look => ({
  night: 0, stars: 0, thermal: 0, ground: 0, cloud: 0, cloudCol: '#ffffff', ridge: 0.06, sunSize: 0.05, sunY: 0.16, sunX: 0.22, amb: '#8c88a8', sunLight: '#ffffff', ...o,
});

export const ROAD_LOOKS: Look[] = [
  L({ id: 'violet', name: 'Violet night', top: '#1b0f4e', hor: '#e79bd2', ridgeCol: '#4a2a7a', fog: '#b985cf', g1: '#3b2a6e', g2: '#48337e', road: '#2a2350', line: '#e9f4ff', night: 0.55, stars: 0.7, cloud: 0.55, cloudCol: '#ffb3e0', sunCol: '#fff0fb', amb: '#8a74c0', sunLight: '#e8c8ee', sunX: -0.34, props: [['chrome', 0.34, 12, 40, 0.8, 2.4], ['pylon', 0.08, 30, 90, 1, 2]] }),
  L({ id: 'meadow', name: 'Meadow noon', top: '#2e3fb8', hor: '#cfd2f6', ridgeCol: '#2f6b45', fog: '#c3ccef', g1: '#3f9d1f', g2: '#58b92a', road: '#5b5766', line: '#ffffff', cloud: 0.9, sunCol: '#ffd21a', sunSize: 0.07, sunY: 0.24, amb: '#8890b0', ridge: 0.028, props: [['tree', 0.16, 34, 120, 1, 1.8], ['tuft', 0.9, 8.6, 30, 0.5, 1]] }),
  L({ id: 'golden', name: 'Golden evening', top: '#4a3670', hor: '#ffbe62', ridgeCol: '#6a3b3a', fog: '#e8a470', g1: '#9a7424', g2: '#b0872a', road: '#4a3a44', line: '#ffe9bd', cloud: 0.5, cloudCol: '#ffd9a0', sunCol: '#fff1b0', sunSize: 0.11, sunY: 0.09, sunX: 0.12, amb: '#8a6470', sunLight: '#ffc680', props: [['poplar', 0.45, 11, 26, 0.9, 1.5], ['tree', 0.22, 16, 60, 1, 1.9], ['rail', 1, 8.7, 8.7, 1, 1], ['tuft', 0.5, 10, 30, 0.6, 1]] }),
  L({ id: 'paper', name: 'Paper day', top: '#e9e6da', hor: '#fbf7e8', ridgeCol: '#232b3a', fog: '#f3efdf', g1: '#1d2f9c', g2: '#1d2f9c', road: '#1f1f28', line: '#ffffff', ground: 1, sunCol: '#d8261c', sunSize: 0.12, sunY: 0.22, sunX: -0.2, amb: '#b8b4ac', ridge: 0.02, props: [['slab', 0.09, 24, 60, 0.8, 2]] }),
  L({ id: 'blossom', name: 'Pagoda blossom', top: '#2f8fe0', hor: '#dff2ff', ridgeCol: '#4b7fc0', fog: '#f0d8e4', g1: '#f08fb4', g2: '#f7a3c2', road: '#7d5b86', line: '#ffe14a', cloud: 0.6, sunCol: '#ffffff', sunSize: 0.03, amb: '#b090a8', ridge: 0.11, props: [['pagoda', 0.12, 17, 60, 0.9, 1.9], ['peak', 0.06, 60, 120, 1, 2], ['blossom', 0.25, 11, 40, 0.7, 1.3]] }),
  L({ id: 'dry', name: 'Dry summer', top: '#2a7fc4', hor: '#cfe6e4', ridgeCol: '#56684a', fog: '#c8d6c0', g1: '#b79a45', g2: '#c9ab50', road: '#6b5c52', line: '#f6e7c0', cloud: 0.35, sunCol: '#fff6c8', sunSize: 0.06, sunY: 0.3, sunX: -0.3, amb: '#908880', sunLight: '#fff0c8', props: [['pine', 0.5, 11, 55, 0.8, 1.8], ['tuft', 1.1, 8.4, 28, 0.7, 1.5], ['rock', 0.1, 11, 30, 0.5, 1.4]] }),
  L({ id: 'red', name: 'Red night', top: '#0c0108', hor: '#c3121f', ridgeCol: '#2a0410', fog: '#5e0816', g1: '#22030b', g2: '#300512', road: '#130610', line: '#ffd61a', night: 1, stars: 0.35, sunCol: '#ff3b1a', sunSize: 0.14, sunY: 0.08, sunX: 0, amb: '#8a3440', sunLight: '#ffa060', ridge: 0.09, props: [['foil', 0.5, 12, 45, 0.8, 2.6], ['neon', 0.09, 10, 16, 0.8, 1.2], ['foil', 0.3, 40, 110, 3, 7]] }),
  L({ id: 'hot', name: 'Hot thermal', top: '#d4150a', hor: '#ffd800', ridgeCol: '#8a0606', fog: '#ff9d00', g1: '#e8b500', g2: '#ffd000', road: '#7a0d10', line: '#ffee20', thermal: 1, sunCol: '#fff36a', sunSize: 0.13, sunY: 0.2, sunX: 0.18, amb: '#c8a070', props: [['tree', 0.2, 20, 80, 1, 2], ['parked', 0.1, 12, 22, 1, 1], ['tuft', 0.7, 8.4, 26, 0.7, 1.3]] }),
  L({ id: 'teal', name: 'Teal night', top: '#020a14', hor: '#0f4a52', ridgeCol: '#041418', fog: '#06222a', g1: '#04181c', g2: '#062026', road: '#0a1418', line: '#35e8e0', night: 1, stars: 0.8, sunCol: '#ff7a20', sunSize: 0, amb: '#3a6470', sunLight: '#ff9050', props: [['rock', 0.5, 14, 40, 1.5, 4]] }),
  L({ id: 'moon', name: 'Moon', top: '#000004', hor: '#141c2c', ridgeCol: '#4a5060', fog: '#10141f', g1: '#777b86', g2: '#8b8f99', road: '#4a4e5c', line: '#c8f8ee', night: 0.35, stars: 1.6, sunCol: '#8fd8ff', sunSize: 0, amb: '#50566a', sunLight: '#eef4ff', ground: 2, ridge: 0.05, props: [['rock', 0.5, 9, 60, 0.5, 2.8], ['flag', 0.04, 9, 20, 1, 1.3]] }),
  L({ id: 'dusk', name: 'Dusk violet', top: '#2a1a60', hor: '#e8a808', ridgeCol: '#401850', fog: '#6a3a70', g1: '#3a1a48', g2: '#4a2058', road: '#22102e', line: '#ffffff', night: 0.6, stars: 0.5, sunSize: 0, sunCol: '#ffffff', amb: '#8868a0', props: [['foil', 0.25, 14, 60, 1, 3]] }),
  L({ id: 'clouds', name: 'Above clouds', top: '#1f66bb', hor: '#f3bdd0', ridgeCol: '#9a7fb0', fog: '#e4b6d2', g1: '#7a88b8', g2: '#8d97c4', road: '#4a4d68', line: '#ffffff', cloud: 1.2, cloudCol: '#ffd6e6', ground: 3, sunCol: '#ffffff', sunSize: 0.03, sunY: 0.34, amb: '#b0a8c8', props: [['puff', 0.7, 10, 60, 1, 4], ['rwlight', 1, 8, 8, 1, 1]] }),
  L({ id: 'town', name: 'Town night', top: '#0e1440', hor: '#ff7a5c', ridgeCol: '#2a1c4a', fog: '#8a5a80', g1: '#1f3a38', g2: '#264440', road: '#26223a', line: '#ffe27a', night: 0.85, stars: 0.8, sunCol: '#ffb070', sunSize: 0.09, sunY: 0.03, sunX: -0.1, amb: '#66608c', sunLight: '#ffa078', props: [['house', 0.42, 17, 38, 0.9, 1.4], ['house', 0.2, 40, 80, 1, 1.8], ['tree', 0.15, 13, 17, 0.6, 0.9], ['lamp', 0.12, 9, 9, 1, 1]] }),
  L({ id: 'snow', name: 'Snow', top: '#4a6aa8', hor: '#e8eefc', ridgeCol: '#6a7ca8', fog: '#d8e0f0', g1: '#e4ebf8', g2: '#f4f7ff', road: '#555a70', line: '#ffd23a', cloud: 0.8, cloudCol: '#ffffff', sunCol: '#fff8e8', sunSize: 0.04, sunY: 0.2, amb: '#98a4c0', ridge: 0.1, props: [['pine', 0.6, 11, 60, 0.8, 1.9], ['rock', 0.1, 11, 30, 0.6, 1.6], ['house', 0.05, 20, 40, 1, 1.3], ['rail', 1, 8.7, 8.7, 1, 1]] }),
];

const plain = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** The looks of `text` (names, one per line or comma); unknown names are left out. Empty = all of them in turn. */
export function lookList(text: string): Look[] {
  const found = text
    .split(/[\n,]+/)
    .map(plain)
    .filter(Boolean)
    .flatMap((t) => ROAD_LOOKS.filter((l) => plain(l.name) === t || l.id === t).slice(0, 1));
  return found.length ? found : ROAD_LOOKS;
}
