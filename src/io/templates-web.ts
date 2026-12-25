/** "Fall through pictures": a web page you fall through, with made-up pictures, built only from nodes. */
import { build } from './templates-build';
import { lookParams, LOOKS } from '../engine/lib/rooms/looks';
import { REST_THEN_TURN } from '../engine/lib/turn-setup';
import { DEMO_TEXT as SPREADS_TEXT, parseSpreads } from '../engine/lib/popup-book/spreads';
import { DEMO_TEXT } from '../engine/lib/flower-net/graph';
import type { GraphDoc } from '../engine/types';

/** The one place a website template's projects are written: "Your projects", wired to Page Input, the page world and the Page. */
const projectList = (items: readonly object[], at: [number, number]) => ({ id: 'projects', type: 'project-list', at, label: 'Your projects', params: { items: items.map((x) => ({ tags: '', ...x, count: 0 })) } });
/** The list's wires to the nodes that take it. */
const fromList = (...nodes: string[]): string[] => nodes.map((n) => `projects.projects>${n}.list`);

const smoothCurve = (keys: [number, number][]) => ({ keys: keys.map(([t, v]) => ({ t, v, interp: 'smooth' })) });

export function fallThroughGraph(): GraphDoc {
  const curve = (id: string, at: [number, number], label: string, keys: [number, number][]) => ({ id, type: 'curve-remap', at, label, params: { curve: smoothCurve(keys) } });
  const g = build(
    'Fall through pictures',
    [
      { id: 'page', type: 'page-input', at: [0, 300], label: 'Scroll and pointer', params: { sections: 3, start: 0.3 } },
      { id: 'pics', type: 'media-pick', at: [320, 0], label: 'Your pictures' },
      { id: 'trail', type: 'pointer-trail', at: [320, 1100] },
      { id: 'before', type: 'math', at: [320, 560], label: 'The next one, further off', params: { op: 'subtract', b: 1 } },
      { id: 'flight', type: 'depth-flight', at: [640, 0], label: 'This picture' },
      { id: 'coming', type: 'depth-flight', at: [640, 560], label: 'Next picture' },
      { id: 'both', type: 'merge', at: [960, 300] },
      curve('deep', [640, 1100], 'Colors deepen', [[0, 0], [0.12, 0], [0.27, 1], [0.9, 1], [1, 0]]),
      curve('amount', [640, 1400], 'Smoke amount', [[0, 0.6], [0.12, 0.6], [0.27, 0.3], [0.77, 0.3], [1, 0.75]]),
      curve('blend', [640, 1700], 'Air turns to the next', [[0, 0], [0.75, 0], [1, 1]]),
      { id: 'sky', type: 'cloud-tunnel', at: [1280, 0], label: 'Sky and smoke', params: { repeat: 3 } },
      { id: 'shafts', type: 'light-shafts', at: [1600, 0], params: { amount: 0.22 } },
      { id: 'bloom', type: 'bloom', at: [1920, 0], params: { threshold: 0.7, softness: 0.3, radius: 22, intensity: 0.2 } },
      { id: 'grain', type: 'grain', at: [2240, 0], params: { amount: 0.08, size: 1 } },
      { id: 'out', type: 'image-out', at: [2560, 0] },
    ],
    [
      'page.section>pics.index',
      'pics>flight',
      'page.visitor>flight.visitor',
      'page.progress>before.a',
      'pics.next>coming',
      'before.value>coming.progress',
      'page.visitor>coming.visitor',
      'coming>both.background',
      'flight>both.foreground',
      'trail.map>flight.push',
      'trail.map>sky.push',
      'page.progress>deep.value',
      'page.progress>amount.value',
      'page.progress>blend.value',
      'both>sky.behind',
      'flight.depth>sky.depth',
      'page.position>sky.fall',
      'pics>sky.colors',
      'pics.next>sky.nextColors',
      'deep.value>sky.deep',
      'amount.value>sky.amount',
      'blend.value>sky.blend',
      'sky>shafts',
      'shafts>bloom',
      'bloom>grain',
      'grain>out',
    ],
    { duration: 12, loop: true },
  );
  return {
    ...g,
    nodes: g.nodes.map((n) => ({ ...n, frame: 'steps' })),
    frames: [{ id: 'steps', label: '1 Press play: you fall through three pictures.  2 Add your own to Your pictures and set Sections on Scroll and pointer.  3 Wire a depth map into a Depth map for more depth.', color: '#8ab4ff' }],
  };
}

/** Three made-up projects for "Live portfolio page". */
const SAMPLE_PROJECTS = [
  { title: 'Paper Lanterns', line: 'Music video, 2025', text: 'A made-up project to show the shape of a page. Write what it is, what you did and who you did it with.', links: [{ label: 'Website', link: 'https://example.com' }], video: '', still: 0 },
  { title: 'Slow Tide', line: 'Short film, 2024', text: 'Put your own words here. Paste a YouTube address into Video and a Play button appears.', links: [], video: '', still: 0 },
  { title: 'Night Market', line: 'Installation, 2023', text: 'Add as many projects as you like in Your projects, each with its own pictures.', links: [], video: '', still: 0 },
];

/**
 * "Live portfolio page": the fall through pictures finished as a whole site, ready for Export website. A depth map and a
 * Subject Points place for each picture, bloom under the light shafts, a list in drifting mist and an About page.
 */
export function livePortfolioGraph(): GraphDoc {
  const g = fallThroughGraph();
  const blocks = [
    { id: 'b1', type: 'heading', text: 'Your Name' },
    { id: 'b2', type: 'text', text: 'What you make, and where you are.' },
    { id: 'b3', type: 'media', slot: 1 },
    { id: 'b4', type: 'sections', items: [] },
  ];
  const aboutBlocks = [
    { id: 'a1', type: 'heading', text: 'Your Name' },
    { id: 'a2', type: 'media', slot: 1 },
    { id: 'a3', type: 'text', text: 'A few lines about you: what you make, where you are, who you work with.' },
    { id: 'a4', type: 'button', label: 'E-mail', link: 'mailto:you@example.com' },
    { id: 'a5', type: 'button', label: 'Instagram', link: 'https://example.com' },
    { id: 'a6', type: 'button', label: 'YouTube', link: 'https://example.com' },
  ];
  const list = projectList(SAMPLE_PROJECTS, [0, 0]);
  const added = [
    { id: list.id, type: list.type, x: -340, y: 300, label: list.label, params: list.params },
    { id: 'deps', type: 'media-pick', x: 0, y: 1500, label: 'Your depth maps', params: { blank: 'depth' } },
    { id: 'points', type: 'subject-point', x: 320, y: 1500, label: 'Tap the subject', params: {} },
    { id: 'portrait', type: 'media-pick', x: 2240, y: 760, label: 'Your portrait', params: {} },
    { id: 'about', type: 'page', x: 2560, y: 960, label: 'About page', params: { title: 'About', subLook: 'about', blocks: aboutBlocks } },
    { id: 'site', type: 'page', x: 2560, y: 420, params: { title: 'Your Name', layout: 'live', projects: 'beside', buttons: 'mist', blocks } },
    { id: 'words', type: 'page-words', x: 2220, y: 1180, params: { wordsStyle: 'mist', captionPlace: 'empty' } },
    { id: 'panel', type: 'project-panel', x: 2220, y: 1500, params: { panelLook: 'soft' } },
    { id: 'index', type: 'project-index', x: 2220, y: 1820, params: { indexLook: 'dream' } },
  ];
  // the order here: sky, then bloom, then the shafts, then grain
  const moved = new Set(['sky>shafts', 'shafts>bloom', 'bloom>grain']);
  const wires = [
    'sky>bloom',
    'bloom>shafts',
    'shafts>grain',
    'page.section>deps.index',
    'page.section>points.index',
    'pics>points',
    'deps>flight.depth',
    'deps.next>coming.depth',
    'points.point>flight.point',
    'points.across>flight.focus',
    'points.nextPoint>coming.point',
    'points.nextAcross>coming.focus',
    'grain>site.media1',
    'pics>site.stills',
    'portrait>about.media1',
    ...fromList('page', 'pics', 'site'),
    'about.page>site.pages1',
    'words.part>site.parts',
    'panel.part>site.parts',
    'index.part>site.parts',
  ];
  const edges = wires.map((w, i) => {
    const [a, b] = w.split('>');
    const [fn, fp = 'image'] = a.split('.');
    const [tn, tp = 'image'] = b.split('.');
    return { id: `p${i + 1}`, from: { node: fn, port: fp }, to: { node: tn, port: tp } };
  });
  return {
    ...g,
    name: 'Live portfolio page',
    nodes: [...g.nodes.map((n) => (n.id === 'pics' ? { ...n, label: 'Project pictures' } : n)), ...added.map((n) => ({ ...n, frame: 'steps' }))],
    edges: [...g.edges.filter((e) => !moved.has(`${e.from.node}>${e.to.node}`)), ...edges],
    frames: [{ id: 'steps', label: '1 Write your projects and add their pictures in Your projects.  2 Add depth maps.  3 Tap each subject.  4 Export website.', color: '#8ab4ff' }],
  };
}

/** "Chrome words page": scroll a web page and one chrome word melts into the next; a made-up name and words. */
export function chromeWordsGraph(): GraphDoc {
  const g = build(
    'Chrome words page',
    [
      { id: 'page', type: 'page-input', label: 'Scroll', params: { sections: 3, start: 0.3, autoFall: 0.03, restAt: 0.32, rest: 0.9 } },
      { id: 'turn', type: 'curve-remap', label: 'Rest, then change', params: { curve: { keys: [[0, 0], [0.55, 0], [1, 1]].map(([t, v]) => ({ t, v, interp: 'linear' })) } } },
      { id: 'number', type: 'math', label: 'Word number', params: { op: 'add' } },
      { id: 'chrome', type: 'chrome-text', label: 'Your words', params: { perLine: true, text: 'DREAM\n:heart:\nHELLO', motion: 1 } },
      { id: 'site', type: 'page', params: { title: 'Your Name', layout: 'live', look: 'light', blocks: [{ id: 'b1', type: 'heading', text: 'Your Name' }, { id: 'b2', type: 'media', slot: 1 }] } },
      { id: 'words', type: 'page-words', at: [780, 520], params: { opening: 'corner', halo: 0 } },
      { id: 'out', type: 'image-out', at: [1040, 340] },
    ],
    ['words.part>site.parts', 'page.progress>turn.value', 'page.section>number.a', 'turn.value>number.b', 'number.value>chrome.index', 'chrome>site.media1', 'chrome>out'],
    { duration: 9, loop: true },
  );
  return {
    ...g,
    nodes: g.nodes.map((n) => ({ ...n, frame: 'steps' })),
    frames: [{ id: 'steps', label: '1 Press play: one word melts into the next.  2 Type your own words into Your words, one per line, and set Sections on Scroll to how many.  3 Press Export website on the Page node.', color: '#8ab4ff' }],
  };
}

/** "Two faces": a cloud of discs that turns from one made-up picture into the next, as a web page you scroll. */
export function twoFacesGraph(): GraphDoc {
  const g = build(
    'Two faces',
    [
      { id: 'page', type: 'page-input', label: 'Scroll', params: { sections: 4, start: 0.3, restAt: 0.25 } },
      { id: 'pics', type: 'media-pick', label: 'Your pictures' },
      { id: 'turn', type: 'curve-remap', label: 'Rest, then turn', params: { curve: REST_THEN_TURN } },
      { id: 'discs', type: 'turning-discs' },
      { id: 'site', type: 'page', params: { title: 'Your Name', layout: 'live', look: 'light', blocks: [{ id: 'b1', type: 'heading', text: 'Your Name' }, { id: 'b2', type: 'media', slot: 1 }] } },
      { id: 'words', type: 'page-words', at: [520, 520], params: { opening: 'corner', halo: 0 } },
      { id: 'out', type: 'image-out', at: [780, 340] },
    ],
    ['words.part>site.parts', 'page.section>pics.index', 'pics>discs.image', 'pics.next>discs.next', 'page.progress>turn.value', 'turn.value>discs.progress', 'discs>site.media1', 'discs>out'],
    { duration: 12, loop: true },
  );
  return {
    ...g,
    nodes: g.nodes.map((n) => ({ ...n, frame: 'steps' })),
    frames: [{ id: 'steps', label: '1 Press play: the cloud turns from one picture to the next.  2 Add your own to Your pictures and set Sections on Scroll to how many.  3 Press Export website on the Page node.', color: '#8ab4ff' }],
  };
}

const RIVER_PROJECTS = ['Paper Lanterns', 'Slow Tide', 'Night Market', 'Salt and Wire', 'The Long Stair', 'Quiet Engines', 'Amber Road', 'Glass Orchard', 'North Window'].map((title, i) => ({ title, line: `Short film, ${2025 - (i % 4)}`, text: 'What you did\n\nA made-up project. Write what it is, what you did and who you did it with.', links: [], video: '', still: 0 }));

/** "Picture river": many pictures flow past on a web page; a wheel or swipe throws them on, a click opens one. */
export function pictureRiverGraph(): GraphDoc {
  const count = RIVER_PROJECTS.length;
  const g = build(
    'Picture river',
    [
      { id: 'page', type: 'page-input', label: 'Scroll and pointer', params: { sections: count, start: 0, feel: 'momentum', snap: true, restAt: 0, rest: 0, autoFall: 0, loop: true, throwDrag: 2.7, throwMost: 30, throwStiff: 6, wheelPush: 0.034, dragAxis: 'up' } },
      { id: 'river', type: 'disc-gallery', label: 'The river', params: { openAt: [0.73, 0.53], openSize: [0.48, 0.8], tallAt: [0.5, 0.27], tallSize: [0.93, 0.37] } },
      { id: 'site', type: 'page', params: { title: 'Your Name', layout: 'live', look: 'light', accent: '#b52d16', bodyFont: 'sans', projects: 'on', buttons: 'faces', openText: 'Watch', blocks: [{ id: 'b1', type: 'heading', text: 'Your Name' }, { id: 'b2', type: 'media', slot: 1 }, { id: 'b3', type: 'sections', items: [] }] } },
      { id: 'words', type: 'page-words', at: [520, 600], params: { bigTitle: 'picture', wordsAt: 'low-centre', opening: 'corner', halo: 0.6, haloShape: 'letters', captionMove: 'fade', captionHide: 4, nameLink: 'home', lessOnPhone: true, textSize: 0.9, titleSize: 1.05 } },
      { id: 'panel', type: 'project-panel', at: [520, 840], params: { watchText: 'Watch', flyIn: true, keepLive: true } },
      { id: 'index', type: 'project-index', at: [520, 1160], params: { indexLook: 'rows' } },
      { id: 'out', type: 'image-out', at: [520, 340] },
      projectList(RIVER_PROJECTS, [-340, 0]),
    ],
    ['words.part>site.parts', 'panel.part>site.parts', 'index.part>site.parts', 'page.visitor>river.visitor', 'river>site.media1', 'river>out', ...fromList('page', 'river', 'site')],
    { duration: 18, loop: true },
  );
  return {
    ...g,
    nodes: g.nodes.map((n) => ({ ...n, frame: 'steps' })),
    frames: [{ id: 'steps', label: '1 Press play: the pictures flow past.  2 Write your projects and add their pictures in Your projects.  3 Press Export website on the Page node.', color: '#8ab4ff' }],
  };
}

/** "Endless rooms": scroll a web page and fly from one made-up room into the screen of the next. */
export function endlessRoomsGraph(): GraphDoc {
  const room = (id: string, at: [number, number], look: number) => ({ id, type: 'room-set', at, label: LOOKS[look].label, params: lookParams(LOOKS[look]) });
  // the first room is set by parts, so it shows what can be changed; they hold the first Look, which is the usual start
  const look = lookParams(LOOKS[0]);
  const part = (id: string, type: string, at: [number, number], keys: Record<string, string>) => ({ id, type, at, params: Object.fromEntries(Object.entries(keys).map(([own, k]) => [own, look[k]])) });
  const g = build(
    'Endless rooms',
    [
      { id: 'page', type: 'page-input', at: [0, 0], label: 'Scroll', params: { sections: 3, moves: 'fall', start: 0, restAt: 0, rest: 0, autoFall: 0.036 } },
      { id: 'one', type: 'room-set', at: [0, 420], label: LOOKS[0].label, params: Object.fromEntries(Object.entries(look).filter(([k]) => !['title', 'title2', 'titleColor', 'titleShadow', 'tv', 'decor1'].includes(k))) },
      part('title', 'room-title', [-320, 420], { title: 'title', title2: 'title2', titleColor: 'titleColor', titleShadow: 'titleShadow' }),
      part('screen', 'room-screen', [-320, 640], { tv: 'tv' }),
      part('decor', 'room-decor', [-320, 860], { decor: 'decor1' }),
      room('two', [0, 840], 2),
      room('three', [0, 1260], 5),
      { id: 'rooms', type: 'nested-rooms', at: [360, 420] },
      { id: 'out', type: 'image-out', at: [720, 420] },
      { id: 'site', type: 'page', at: [720, 760], params: { title: 'Your Name', layout: 'live', blocks: [{ id: 'b1', type: 'heading', text: 'Your Name' }, { id: 'b2', type: 'media', slot: 1 }] } },
    ],
    ['page.visitor>rooms.visitor', 'one.room>rooms.rooms', 'two.room>rooms.rooms', 'three.room>rooms.rooms', 'rooms>out', 'rooms>site.media1', 'title.part>one.parts', 'screen.part>one.parts', 'decor.part>one.parts'],
    { duration: 30, loop: true },
  );
  return {
    ...g,
    nodes: g.nodes.map((n) => ({ ...n, frame: 'steps' })),
    frames: [{ id: 'steps', label: '1 Press play: you fly from room to room.  2 Pick another look or change a room.  3 Press Export website on the Page node.', color: '#8ab4ff' }],
  };
}

const WALL_WORDS = ['Night shift', 'Low tide', 'Paper moon', 'Static', 'Glass city', 'Slow train', 'Orchard', 'Signal', 'Last reel'];

/** "TV wall": a pile of old televisions as a website; point at one and it glows, click it and you fly into its picture. */
export function tvWallGraph(): GraphDoc {
  const items = WALL_WORDS.map((title) => ({ title, line: 'Made-up project', text: 'A few words about this one.', links: [], video: '', still: 0 }));
  const g = build(
    'TV wall',
    [
      { id: 'page', type: 'page-input', at: [0, 0], label: 'Visitor', params: { sections: WALL_WORDS.length, moves: 'step', start: 0, restAt: 0, autoFall: 0 } },
      { id: 'wall', type: 'tv-wall', at: [360, 0], params: { shade: 'all' } },
      { id: 'out', type: 'image-out', at: [720, 0] },
      { id: 'site', type: 'page', at: [720, 340], params: { title: 'Your Name', layout: 'live', projects: 'disc', blocks: [{ id: 'b1', type: 'heading', text: 'Your Name' }, { id: 'b2', type: 'media', slot: 1 }, { id: 'b3', type: 'sections', items: [] }] } },
      { id: 'words', type: 'page-words', at: [440, 720], params: { opening: 'none', wordsAt: 'none' } },
      { id: 'hints', type: 'page-hints', at: [440, 960], params: { hint: 'Pick a set' } },
      projectList(items, [-340, 0]),
    ],
    ['words.part>site.parts', 'hints.part>site.parts', 'page.visitor>wall.visitor', 'page.drag>wall.turn', 'wall>out', 'wall>site.media1', ...fromList('page', 'wall', 'site')],
    { duration: 30, loop: true },
  );
  return {
    ...g,
    nodes: g.nodes.map((n) => ({ ...n, frame: 'steps' })),
    frames: [{ id: 'steps', label: '1 Write your projects and add their pictures in Your projects.  2 Press Export website.', color: '#8ab4ff' }],
  };
}

const ROAD_PROJECTS = ['Night ferry', 'Salt flats', 'Glass orchard', 'Low tide', 'Signal fire', 'Quiet engines'].map((title, i) => ({ title, line: `Short film, ${2025 - (i % 3)}`, text: 'A made-up project. Write what it is, what you did and who you did it with.', links: [], video: '', still: 0 }));

/** "Road trip": a web page that drives past your pictures on billboards; scroll to drive, click one to pull over. */
export function roadTripGraph(): GraphDoc {
  const count = ROAD_PROJECTS.length;
  const g = build(
    'Road trip',
    [
      { id: 'page', type: 'page-input', label: 'Scroll and pointer', params: { sections: count, start: 0, feel: 'momentum', restAt: 0, rest: 0, autoFall: 0.07, hold: 0.12 } },
      { id: 'road', type: 'endless-road', label: 'The road' },
      { id: 'site', type: 'page', params: { title: 'Your Name', layout: 'live', projects: 'beside', blocks: [{ id: 'b1', type: 'heading', text: 'Your Name' }, { id: 'b2', type: 'media', slot: 1 }, { id: 'b3', type: 'sections', items: [] }] } },
      { id: 'words', type: 'page-words', at: [520, 520], params: { opening: 'corner' } },
      { id: 'hints', type: 'page-hints', at: [520, 760], params: { hint: 'Scroll to drive' } },
      { id: 'out', type: 'image-out', at: [520, 340] },
      projectList(ROAD_PROJECTS, [-340, 0]),
    ],
    ['words.part>site.parts', 'hints.part>site.parts', 'page.visitor>road.visitor', 'road>site.media1', 'road>out', ...fromList('page', 'road', 'site')],
    { duration: 30, loop: true },
  );
  return {
    ...g,
    nodes: g.nodes.map((n) => ({ ...n, frame: 'steps' })),
    frames: [{ id: 'steps', label: '1 Press play: the car drives past the billboards.  2 Write your projects and add their pictures in Your projects.  3 Press Export website on the Page node.', color: '#8ab4ff' }],
  };
}

const FALL_PROJECTS = ROAD_PROJECTS.map((p) => ({ ...p }));

/** "Free fall": a web page where a figure falls past your pictures; scroll to fall, click one to face it. */
export function freeFallGraph(): GraphDoc {
  const count = FALL_PROJECTS.length;
  const g = build(
    'Free fall',
    [
      { id: 'page', type: 'page-input', label: 'Scroll and pointer', params: { sections: count, start: 0, feel: 'momentum', restAt: 0, rest: 0, autoFall: 0.07 } },
      { id: 'fall', type: 'free-fall', label: 'The fall' },
      { id: 'site', type: 'page', params: { title: 'Your Name', layout: 'live', projects: 'beside', blocks: [{ id: 'b1', type: 'heading', text: 'Your Name' }, { id: 'b2', type: 'media', slot: 1 }, { id: 'b3', type: 'sections', items: [] }] } },
      { id: 'words', type: 'page-words', at: [520, 520], params: { opening: 'corner' } },
      { id: 'hints', type: 'page-hints', at: [520, 760], params: { hint: 'Scroll to fall' } },
      { id: 'out', type: 'image-out', at: [520, 340] },
      projectList(FALL_PROJECTS, [-340, 0]),
    ],
    ['words.part>site.parts', 'hints.part>site.parts', 'page.visitor>fall.visitor', 'fall>site.media1', 'fall>out', ...fromList('page', 'fall', 'site')],
    { duration: 30, loop: true },
  );
  return {
    ...g,
    nodes: g.nodes.map((n) => ({ ...n, frame: 'steps' })),
    frames: [{ id: 'steps', label: '1 Press play: the figure falls past the pictures.  2 Write your projects and add their pictures in Your projects.  3 Press Export website on the Page node.', color: '#8ab4ff' }],
  };
}

const BOOK_SPREADS = parseSpreads(SPREADS_TEXT);

/** "Pop-up book": a real book on a table, one spread of standing paper for each project; scroll or swipe turns the page. */
export function popupBookGraph(): GraphDoc {
  const items = BOOK_SPREADS.map((s) => ({ title: s.title, line: s.by, text: 'What you did\n\nA made-up project. Write what it is and who you did it with. A line that starts with a star stands out.', links: [], video: '', still: 0, color: s.label, ink: s.ink, edge: s.paper }));
  const g = build(
    'Pop-up book',
    [
      { id: 'page', type: 'page-input', at: [0, 0], label: 'Visitor', params: { sections: items.length, moves: 'leaf', start: 0, restAt: 0, autoFall: 0 } },
      { id: 'book', type: 'popup-book', at: [360, 0], label: 'Your projects', params: { spreads: SPREADS_TEXT, startPage: 1, title: 'Your\nName', openWord: 'Open', backText: 'Your Name\n\nyou@example.com' } },
      { id: 'out', type: 'image-out', at: [720, 0] },
      { id: 'site', type: 'page', at: [720, 340], params: { title: 'Your Name', layout: 'live', look: 'dark', accent: '#ffd92e', arrows: true, buttons: 'paper', openText: 'Open', projects: 'beside', indexLook: 'list', blocks: [{ id: 'b1', type: 'heading', text: 'Your Name' }, { id: 'b2', type: 'media', slot: 1 }, { id: 'b3', type: 'sections', items }] } },
      { id: 'words', type: 'page-words', at: [440, 720], params: { opening: 'corner', halo: 0, wordsAt: 'low-centre', titleSize: 0.45, captionWhen: 'section', captionMove: 'fade' } },
      { id: 'hints', type: 'page-hints', at: [440, 960], params: { hint: 'Scroll or drag to turn pages', touchHint: 'Swipe to turn pages' } },
      { id: 'panel', type: 'project-panel', at: [440, 1200], params: { watchText: 'Watch', videoOnPicture: true, panelSide: 'right', panelWidth: 44, panelHeight: 64, keepLive: true } },
    ],
    ['words.part>site.parts', 'hints.part>site.parts', 'panel.part>site.parts', 'page.visitor>book.visitor', 'book>out', 'book>site.media1'],
    { duration: 30, loop: true },
  );
  return {
    ...g,
    nodes: g.nodes.map((n) => ({ ...n, frame: 'steps' })),
    frames: [{ id: 'steps', label: '1 Press play: the pages turn.  2 Write your own in Spreads on Your projects and add their pictures.  3 Press Export website on the Page node.', color: '#8ab4ff' }],
  };
}

const NET_PROJECTS = DEMO_TEXT.split('\n').map((l) => l.split('|').map((v) => v.trim()));

/** "Flower net": projects as glass buds tied by cords, one open as a flower; scroll or swipe for the next. */
export function flowerNetGraph(): GraphDoc {
  const items = NET_PROJECTS.map(([title, tags, color]) => {
    const words = tags.split(',').map((w) => w.trim());
    return { title, line: `${words[0]}, ${words.at(-1)}`, text: `${words.slice(1, -1).join(', ')}\n\nWhat you did on it, in a line or two.\n\nA made-up project. Write what it is and who you did it with. A line that starts with a star stands out.`, links: [], video: '', still: 0, color, ink: '#2b0a22' };
  });
  const g = build(
    'Flower net',
    [
      { id: 'page', type: 'page-input', at: [0, 0], label: 'Visitor', params: { sections: items.length, moves: 'roam', tour: '1 4 0', restAt: 0, loop: false } },
      { id: 'net', type: 'flower-net', at: [360, 0], label: 'The net', params: { motion: 'own', bigName: 'Your\nName', clear: [0.34, 0.12] } },
      { id: 'out', type: 'image-out', at: [720, 0] },
      { id: 'site', type: 'page', at: [720, 340], params: { title: 'Your Name', layout: 'live', look: 'light', accent: '#ffd60a', font: 'sans', bodyFont: 'sans', openText: 'Open', projects: 'beside', buttons: 'tags', indexLook: 'list', blocks: [{ id: 'b1', type: 'heading', text: 'Your Name' }, { id: 'b2', type: 'media', slot: 1 }, { id: 'b3', type: 'sections', items: [] }] } },
      { id: 'words', type: 'page-words', at: [440, 720], params: { opening: 'corner', halo: 0.9, wordsAt: 'low-centre', captionMove: 'fade' } },
      { id: 'hints', type: 'page-hints', at: [440, 960], params: { hint: 'Hover a bud', touchHint: 'Tap a bud', hintPlace: 'top' } },
      { id: 'panel', type: 'project-panel', at: [440, 1200], params: { watchText: 'Watch', related: true } },
      projectList(items.map((x, i) => ({ ...x, tags: NET_PROJECTS[i][1] })), [-340, 0]),
    ],
    ['words.part>site.parts', 'hints.part>site.parts', 'panel.part>site.parts', 'page.visitor>net.visitor', 'net>out', 'net>site.media1', ...fromList('page', 'net', 'site')],
    { duration: 30, loop: true },
  );
  return {
    ...g,
    nodes: g.nodes.map((n) => ({ ...n, frame: 'steps' })),
    frames: [{ id: 'steps', label: '1 Press Export website on the Page node and open it: hover or tap a bud, drag the net.  2 Write your projects and add their pictures in Your projects.  3 Write your name in Big name on The net and in Title on Page.', color: '#8ab4ff' }],
  };
}
