import { defineNode } from '../../define';
import { DEFAULT_ACCENT, DEFAULT_BLOCKS, FONT_EXT, MEDIA_SLOTS, MUSIC_PORT, STILLS_PORT, SUBPAGE_SLOTS, mediaPort, parseBlocks, subPagePort } from '../../lib/page-blocks';
import type { InputDef, SocketType } from '../../types';
import { listInput } from '../../lib/project-list-port';
import { partsInput } from '../../lib/part-port';

const wiredOf = (p: Record<string, unknown>): string[] => (Array.isArray(p.__wired) ? (p.__wired as string[]) : []);

/** Media sockets: the first, the wired ones, the next empty one after a wired one, and any a block asks for. */
const media = (n: number): InputDef => ({
  type: 'image',
  label: `Media ${n}`,
  // the page node never reads pictures itself (the preview and the export ask for each source), so nothing renders for it
  lazy: true,
  ...(n === 1 ? {} : { visibleIf: (p: Record<string, unknown>) => wiredOf(p).includes(`in:${mediaPort(n - 1)}`) || parseBlocks(p.blocks).some((b) => b.type === 'media' && b.slot === n) }),
});

/** Sub page sockets stay hidden until wired, dragged near or "Advanced settings" is ticked; then one empty one follows the last. */
const sub = (n: number): InputDef => ({
  type: 'page' as SocketType,
  label: `Sub page ${n}`,
  lazy: true,
  visibleIf: (p: Record<string, unknown>) => (n === 1 ? !!p.__advanced : wiredOf(p).includes(`in:${subPagePort(n - 1)}`)),
});

/** Hidden until a sound is wired, a Music block asks for it or "Advanced settings" is ticked. */
const music: InputDef = {
  type: 'audio',
  label: 'Music',
  lazy: true,
  visibleIf: (p) => !!p.__advanced || wiredOf(p).includes(`in:${MUSIC_PORT}`) || parseBlocks(p.blocks).some((b) => b.type === 'music'),
};

/** Pictures shown on a project's own page: item n of each Media Switcher wired here belongs to project n. */
const stills: InputDef = {
  type: 'image',
  label: 'Stills',
  multi: true,
  lazy: true,
  visibleIf: (p) => p.layout === 'live' || wiredOf(p).includes(`in:${STILLS_PORT}`) || parseBlocks(p.blocks).some((b) => b.type === 'sections'),
};

const live = (p: Record<string, unknown>): boolean => p.layout === 'live';
const disc = (p: Record<string, unknown>): boolean => live(p) && p.projects === 'disc';

export default defineNode({
  id: 'page',
  title: 'Page',
  category: 'web',
  description: 'A web page made from your project: a heading, text, your moving pictures and buttons, stacked from top to bottom. The viewer shows the page as it will look.',
  keywords: ['website', 'web page', 'webpage', 'html', 'site', 'landing page', 'portfolio', 'album page', 'music player', 'live website', 'scroll', 'interactive', 'projects', 'full screen'],
  guide: {
    does: 'Builds a web page out of your pictures and words. The viewer shows it as you edit.',
    steps: [
      'Wire a picture or video into Media 1.',
      'Change the heading and text in the Page panel. On a phone, tap Edit page.',
      'Add more blocks there: text, a picture, a button with a link, or Music and wire a sound into it.',
      'Press Export website to get a .zip you can unzip and put online. For a moving page choose Layout Live, full screen.',
    ],
  },
  inputs: {
    ...(Object.fromEntries(Array.from({ length: MEDIA_SLOTS }, (_, i) => [mediaPort(i + 1), media(i + 1)])) as Record<string, InputDef>),
    [MUSIC_PORT]: music,
    [STILLS_PORT]: stills,
    list: { ...listInput(), lazy: true },
    parts: partsInput(),
    ...(Object.fromEntries(Array.from({ length: SUBPAGE_SLOTS }, (_, i) => [subPagePort(i + 1), sub(i + 1)])) as Record<string, InputDef>),
  },
  outputs: { page: { type: 'page', label: 'Page' } },
  params: {
    title: { type: 'string', default: '', label: 'Title', hint: 'Shown in the browser tab, and as the heading when a heading block is empty. Empty uses the project name.' },
    blocks: { type: 'json', default: DEFAULT_BLOCKS as unknown, label: 'Blocks' },
    look: { type: 'enum', default: 'dark', label: 'Look', options: [{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }] },
    layout: {
      type: 'enum',
      default: 'column',
      label: 'Layout',
      hint: 'Column keeps everything in a narrow middle column. Cover shows the first picture edge to edge at the top. Live draws the first picture live behind the words and reacts to the visitor.',
      options: [{ value: 'column', label: 'Column' }, { value: 'cover', label: 'Cover' }, { value: 'live', label: 'Live, full screen' }],
    },
    font: {
      type: 'enum',
      default: 'serif',
      label: 'Text font',
      visibleIf: live,
      options: [{ value: 'serif', label: 'System serif' }, { value: 'sans', label: 'System sans' }, { value: 'file', label: 'Font file' }],
    },
    fontFile: { type: 'assets', default: [] as string[], accept: 'font', label: 'Font files', hint: 'Your own .woff2 or .ttf, up to 4 (for example one for other alphabets).', visibleIf: (p) => live(p) && p.font === 'file', batch: false },
    bodyFont: {
      advanced: true,
      type: 'enum',
      default: 'same',
      label: 'Body font',
      hint: 'The font of running text: project pages, sub pages and the third line under a title.',
      visibleIf: live,
      options: [{ value: 'same', label: 'Same as title' }, { value: 'sans', label: 'System sans' }, { value: 'serif', label: 'System serif' }, { value: 'file', label: 'Font file' }],
    },
    bodyFile: { advanced: true, type: 'assets', default: [] as string[], accept: 'font', label: 'Body font files', hint: 'Your own .woff2 or .ttf for running text, up to 4.', visibleIf: (p) => live(p) && p.bodyFont === 'file', batch: false },
    textSize: { type: 'number', default: 1, min: 0.6, max: 1.6, step: 0.05, label: 'Text size', visibleIf: live },
    wordsAt: {
      type: 'enum',
      default: 'bottom-left',
      label: 'Words position',
      hint: 'On a phone the words are always at the bottom. Low left, small: a quiet caption low in the corner, with a large underlined Open button.',
      visibleIf: live,
      options: [{ value: 'bottom-left', label: 'Bottom left' }, { value: 'bottom-right', label: 'Bottom right' }, { value: 'top-left', label: 'Top left' }, { value: 'low', label: 'Low left, small' }, { value: 'low-centre', label: 'Low centre, small' }, { value: 'front', label: 'Front panel' }, { value: 'none', label: 'No caption' }],
      optionHints: { front: 'A dark strip along the bottom with the title, its line and an Open button, like the front of an old set.', none: 'No words under the picture: only the hint and the menu.' },
    },
    projects: {
      type: 'enum',
      default: 'over',
      label: 'Projects open',
      hint: 'Beside: a coloured panel slides in at the side (at the bottom on a phone) and the picture stays live next to it. On the picture: the words stand straight on the live picture. Disc menu: a big title and a list to choose from, like a film disc.',
      visibleIf: live,
      options: [{ value: 'over', label: 'Over the picture' }, { value: 'beside', label: 'Beside the picture' }, { value: 'on', label: 'On the picture' }, { value: 'disc', label: 'Disc menu' }],
    },
    menuWords: { advanced: true, type: 'string', default: '', label: 'Menu words', hint: 'The words of the disc menu, with commas between: Play, Scenes, Credits, Next, Close, Back. Two more name the arrows between scenes: Previous, Next.', visibleIf: disc },
    titleFonts: { advanced: true, type: 'assets', default: [] as string[], accept: 'font', label: 'Title fonts', hint: 'A font for the big title of each project, in the order of the projects. Missing ones use the text font.', visibleIf: disc, batch: false },
    menuLooks: { advanced: true, type: 'string', default: '', label: 'Menu layouts', hint: 'A layout for each project\u2019s disc menu, in order: list, stair, glow, pop, strip, studio. Empty = one look for all.', visibleIf: disc },
    saverText: { advanced: true, type: 'string', default: '', label: 'Screensaver word', hint: 'After 20 seconds in a disc menu this word bounces about until the visitor does something. Empty = never.', visibleIf: disc },
    bigTitle: {
      advanced: true,
      type: 'enum',
      default: 'off',
      label: 'Big title',
      hint: 'A very large name over the picture. It fades while the picture moves fast.',
      visibleIf: live,
      options: [{ value: 'off', label: 'Off' }, { value: 'name', label: 'Page name, centre' }, { value: 'picture', label: 'On middle picture' }],
      optionHints: { picture: 'Names the project in the middle and sits on its top edge. Works with pictures that can be clicked, like Disc Gallery.' },
    },
    nameTag: { advanced: true, type: 'bool', default: false, label: 'Name on hover', hint: 'A small name label on the thing in the picture the mouse is over.', visibleIf: live },
    buttons: {
      advanced: true,
      type: 'enum',
      default: 'plain',
      label: 'Buttons',
      hint: 'How the menu and the buttons under the words look.',
      visibleIf: live,
      options: [{ value: 'plain', label: 'Plain' }, { value: 'keys', label: 'Keys' }, { value: 'signs', label: 'Road signs' }, { value: 'falling', label: 'Falling letters' }, { value: 'faces', label: 'Two faces' }, { value: 'tags', label: 'Luggage tags' }, { value: 'paper', label: 'Paper strips' }, { value: 'mist', label: 'Words in mist' }, { value: 'green', label: 'Screen green' }],
      optionHints: { keys: 'Ivory keys like on an old television.', faces: 'Italic words that turn round and come back upright.', paper: 'Cut paper: bookmarks from the top edge and strips.' },
    },
    indexLook: {
      advanced: true,
      type: 'enum',
      default: 'tiles',
      label: 'Index look',
      hint: 'How the list of all projects looks. The colours come from the projects.',
      visibleIf: live,
      options: [{ value: 'tiles', label: 'Soft tiles' }, { value: 'wall', label: 'Wall of screens' }, { value: 'exits', label: 'Exit signs' }, { value: 'rows', label: 'Rows' }, { value: 'boards', label: 'Boards' }, { value: 'pop', label: 'Popping screens' }, { value: 'cards', label: 'Cards' }, { value: 'dream', label: 'Drifting mist' }, { value: 'list', label: 'Round pictures' }, { value: 'teletext', label: 'Teletext' }],
      optionHints: { rows: 'A list with small pictures. With Keep picture live, the row under the mouse shows in the picture.', dream: 'Soft tiles in drifting mist; their Stills flicker under the mouse.', teletext: 'A numbered list on black, like television text; typing a number opens it. Sub pages look the same.' },
    },
    indexOrder: { advanced: true, type: 'string', default: '', label: 'Index order', hint: 'The order of the list of projects, as their numbers on the page, like 3 1 2. Projects left out follow. Empty = the order of the page.', visibleIf: live },
    wideTiles: { advanced: true, type: 'string', default: '', label: 'Wide tiles', hint: 'Numbers of the projects, as on the page, whose tile is twice as wide in the Drifting mist list. Empty = every seventh tile.', visibleIf: (p) => live(p) && p.indexLook === 'dream' },
    tileStills: { advanced: true, type: 'string', default: '', label: 'Tile stills', hint: 'Which of its Stills stands on each project\u2019s tile in the list, one number for each project, like 1 3 2. Empty = the first.', visibleIf: live },
    pictureFocus: { advanced: true, type: 'string', hideWhenWired: 'list', default: '', label: 'Picture focus', hint: 'Where the subject is in the still on each project\u2019s tile, kept in view when it is cropped: across and down from 0 to 1, one pair for each project, like 0.5 0.3, 0.2 0.4. Missing = the middle.', visibleIf: live },
    opening: {
      type: 'enum',
      default: 'big',
      label: 'Opening words',
      hint: 'Big fills the start of the page and then shrinks into the corner. Big, at the top stands centred with a glow in the accent colour until the first move. In the corner leaves the picture free from the start.',
      visibleIf: live,
      options: [{ value: 'big', label: 'Big' }, { value: 'top', label: 'Big, at the top' }, { value: 'corner', label: 'In the corner' }, { value: 'none', label: 'Not shown' }, { value: 'sign', label: 'On a road sign' }],
      optionHints: { sign: 'The heading and the first line stand on a sign that the picture passes under after the first input.' },
    },
    titleSize: { type: 'number', default: 1, min: 0.4, max: 1.5, step: 0.05, label: 'Title size', hint: 'How large the words of the current project are.', visibleIf: live },
    lineSize: { advanced: true, type: 'number', default: 1, min: 0.6, max: 1.6, step: 0.05, label: 'Line size', hint: 'The small line under each title.', visibleIf: live },
    arrows: { type: 'bool', default: false, label: 'Arrows', hint: 'Previous and next buttons at the bottom right.', visibleIf: live },
    arrowsAt: {
      advanced: true,
      type: 'enum',
      default: 'corner',
      label: 'Arrows place',
      hint: 'Over the sides: no buttons to see, a click on the left or right of the picture goes back or on.',
      visibleIf: (p) => live(p) && p.arrows === true,
      options: [{ value: 'corner', label: 'Bottom right' }, { value: 'sides', label: 'Over the sides' }],
    },
    openText: { type: 'string', default: '', label: 'Open button', hint: 'Words of a button under the title that opens the project, like Open. Empty = no button. A project whose first link is a page of this site, like #about, shows that link instead.', visibleIf: live },
    hint: { advanced: true, type: 'string', default: '', label: 'Hint', hint: 'A few words that go away after the first touch, like Swipe it. Empty = none.', visibleIf: live },
    menuLink: {
      advanced: true,
      type: 'enum',
      default: 'top',
      label: 'Link shows in',
      hint: 'For a sub page: the top menu, small in the bottom corner, or only at the end of the index and of the other sub pages.',
      options: [{ value: 'top', label: 'Top menu' }, { value: 'bottom', label: 'Bottom corner' }, { value: 'index', label: 'Index only' }],
    },
    subLook: {
      advanced: true,
      type: 'enum',
      default: 'plain',
      label: 'Sub page look',
      hint: 'For a sub page of a live page. Poster: the accent color from edge to edge, the picture beside the words.',
      options: [{ value: 'plain', label: 'Plain' }, { value: 'poster', label: 'Poster' }, { value: 'about', label: 'About me' }],
      optionHints: { about: 'The picture as a portrait, a list starting with - as chips, a line ending in ? large, mail and social buttons.' },
    },
    mailForm: { advanced: true, type: 'bool', default: false, label: 'Message form', hint: 'Under the mail button: a short form that writes a mail in the visitor\u2019s own mail program.', visibleIf: (p) => p.subLook === 'about' },
    mailChoices: { advanced: true, type: 'string', default: '', label: 'Form choices', hint: 'A question and its answers to tap, above the message form: What is it? Music video, Photo, Something else. The tapped answer becomes the subject of the mail.', visibleIf: (p) => p.subLook === 'about' && p.mailForm === true },
    mailWords: { advanced: true, type: 'string', default: '', label: 'Form words', hint: 'The words of the form, with a | between them: Your name | Message | Write mail | Copy address | a small line under the button. Empty = English.', visibleIf: (p) => p.subLook === 'about' && p.mailForm === true },
    watchText: { advanced: true, type: 'string', default: '', label: 'Watch button', hint: 'Words of the button that plays a project\u2019s video. Empty = Play.', visibleIf: live },
    videoOnPicture: { advanced: true, type: 'bool', default: false, label: 'Video on picture', hint: 'A tap on a moving picture that can be watched, or Play, plays the video right there in the picture, with Stop under it. Needs Page Input Watch wired into the picture.', visibleIf: live },
    videoOpens: { advanced: true, type: 'enum', default: 'page', label: 'Watch opens', visibleIf: live, options: [{ value: 'page', label: 'In the page' }, { value: 'tab', label: 'A new tab' }] },
    stillCounts: { advanced: true, type: 'string', hideWhenWired: 'list', default: '', label: 'Stills per project', hint: 'For one long Stills list: how many of its pictures each project has, in order, like 3 5 4. Empty = one wire for each picture place.', visibleIf: live },
    nextPicture: { advanced: true, type: 'number', default: 0, min: 0, max: 20, step: 0.1, label: 'Next picture', hint: 'Seconds before an open project shows its next picture. 0 = only when the visitor picks one.', visibleIf: live },
    keepLive: { advanced: true, type: 'bool', default: false, label: 'Keep picture live', hint: 'The picture goes on behind an open project, the index and the sub pages, and stays on the project last read.', visibleIf: live },
    pictureOver: { advanced: true, type: 'bool', default: false, label: 'Picture on top', hint: 'The live picture lies over the open pages. With a picture that has no background, its figures play on top of the words.', visibleIf: (p) => live(p) && p.openPages === 'paper' && p.keepLive === true },
    panelSide: { advanced: true, type: 'enum', default: 'left', label: 'Panel side', visibleIf: (p) => live(p) && p.projects === 'beside', options: [{ value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }] },
    panelWidth: { advanced: true, type: 'number', default: 41, min: 20, max: 65, step: 1, label: 'Panel width', hint: 'Percent of a wide window.', visibleIf: (p) => live(p) && p.projects === 'beside' },
    panelHeight: { advanced: true, type: 'number', default: 56, min: 30, max: 80, step: 1, label: 'Panel height', hint: 'Percent of a phone\u2019s height, from the bottom.', visibleIf: (p) => live(p) && p.projects === 'beside' },
    panelLook: { advanced: true, type: 'enum', default: 'plain', label: 'Panel look', visibleIf: (p) => live(p) && p.projects === 'beside', options: [{ value: 'plain', label: 'Sheet with a bar' }, { value: 'soft', label: 'Soft fade' }], optionHints: { soft: 'The words rise out of a soft fade and Close stands in the corner. A paragraph that starts with * stands between two lines.' } },
    hintPlace: { advanced: true, type: 'enum', default: 'bottom', label: 'Hint place', visibleIf: live, options: [{ value: 'bottom', label: 'At the bottom' }, { value: 'top', label: 'Top left' }] },
    turnTitles: { advanced: true, type: 'bool', default: false, label: 'Next with titles', hint: 'The panel ends with the titles of the project before and after.', visibleIf: (p) => live(p) && p.projects === 'beside' },
    related: { advanced: true, type: 'bool', default: false, label: 'Related projects', hint: 'A project ends with up to four others that share its maker (in the line) or its jobs (in the first paragraph, separated by commas).', visibleIf: (p) => live(p) && p.projects === 'beside' },
    captionWhen: { advanced: true, type: 'enum', default: 'section', label: 'Caption shows', visibleIf: live, options: [{ value: 'section', label: 'When sharp' }, { value: 'always', label: 'Always' }, { value: 'ahead', label: 'Nearest ahead' }], optionHints: { ahead: 'Names the largest clickable thing in the picture, and hides when there is none.' } },
    captionMove: { advanced: true, type: 'enum', default: 'letters', label: 'Caption motion', visibleIf: live, options: [{ value: 'letters', label: 'Letters gather' }, { value: 'slide', label: 'Letters slide up' }, { value: 'fade', label: 'Fade up' }] },
    captionPlace: { advanced: true, type: 'enum', default: 'corner', label: 'Caption place', hint: 'Where the words stand on each picture. The emptiest corner is found when the website is exported.', visibleIf: live, options: [{ value: 'corner', label: 'As set' }, { value: 'empty', label: 'Emptiest corner' }] },
    captionHide: { advanced: true, type: 'number', default: 0, min: 0, max: 20, step: 0.05, label: 'Hide when fast', hint: 'The caption hides above this speed, in sections a second. 0 = never.', visibleIf: live },
    nameLink: { advanced: true, type: 'enum', default: 'off', label: 'Name links to', hint: 'What a click on the name in the corner does.', visibleIf: live, options: [{ value: 'off', label: 'Nothing' }, { value: 'home', label: 'The start' }, { value: 'about', label: 'About page' }] },
    touchHint: { advanced: true, type: 'string', default: '', label: 'Hint on touch', hint: 'Other words for a touch screen, like Swipe to go on.', visibleIf: live },
    hintMoves: { advanced: true, type: 'bool', default: false, label: 'Hint bobs', hint: 'The hint bobs, and leaves by itself after 14 seconds.', visibleIf: live },
    farFlash: { advanced: true, type: 'bool', default: false, label: 'Flash when far', hint: 'A flash of light when a project far from the one in sight opens.', visibleIf: live },
    tapRing: { advanced: true, type: 'bool', default: false, label: 'Tap ring', hint: 'A ring opens where a tap landed.', visibleIf: live },
    wordsStyle: { advanced: true, type: 'enum', default: 'plain', label: 'Words style', visibleIf: live, options: [{ value: 'plain', label: 'Plain' }, { value: 'bold', label: 'Upright bold' }, { value: 'mist', label: 'Gathering mist' }], optionHints: { mist: 'Large titles that gather letter by letter on a soft patch of fog, a small second line, a quiet hint.', bold: 'The name small on one line, an upright bold menu and a large Open button, like a printed poster.' } },
    openPages: { advanced: true, type: 'enum', default: 'veil', label: 'Open pages', visibleIf: live, options: [{ value: 'veil', label: 'Tinted veil' }, { value: 'paper', label: 'Plain paper' }], optionHints: { paper: 'A solid page that drops in, Close at the top left. With Keep picture live, a strip of the picture stays at the bottom and Open is told to it for every page.' } },
    workLayout: { advanced: true, type: 'enum', default: 'stack', label: 'Project layout', visibleIf: live, options: [{ value: 'stack', label: 'One column' }, { value: 'facts', label: 'Facts and grid' }], optionHints: { facts: 'A large title, the first paragraph beside the rest of the words, then all stills in a grid.' } },
    wordFill: { advanced: true, type: 'enum', default: 'plain', label: 'Button words', hint: 'Liquid chrome: the large Open, Play and Close words are filled with moving bands of colour.', visibleIf: live, options: [{ value: 'plain', label: 'Plain' }, { value: 'liquid', label: 'Liquid chrome' }] },
    lens: { advanced: true, type: 'bool', default: false, label: 'Lens on pictures', hint: 'A drop of mercury follows the mouse or a finger over the small pictures and magnifies them.', visibleIf: live },
    flyIn: { advanced: true, type: 'bool', default: false, label: 'Fly into video', hint: 'The Open button of a project with a video flies into the picture: it breaks into discs that open like curtains on the film.', visibleIf: live },
    trailer: { advanced: true, type: 'bool', default: false, label: 'Hover plays stills', hint: 'With the mouse resting on the clickable picture, the Stills of that project flick past.', visibleIf: live },
    boldName: { advanced: true, type: 'bool', default: false, label: 'Bold name', hint: 'The small name in the corner is large and bold.', visibleIf: live },
    nameFont: { advanced: true, type: 'assets', default: [] as string[], accept: 'font', label: 'Name font', hint: 'A font for the bold name in the corner, such as the upright one when the text font is italic.', visibleIf: (p) => live(p) && p.boldName === true, batch: false },
    lessOnPhone: { advanced: true, type: 'bool', default: false, label: 'Less on phones', hint: 'On a phone the third caption line goes away where there is an Open button, and the corner links move to the end of the other pages.', visibleIf: live },
    halo: { advanced: true, type: 'number', default: 0.7, min: 0, max: 1, step: 0.05, label: 'Halo behind words', hint: 'A soft glow of the background colour behind the words. 0 turns it off.', visibleIf: live },
    haloShape: { advanced: true, type: 'enum', default: 'soft', label: 'Halo shape', hint: 'Soft glow: a cloud behind the words. Around letters: a tight shadow, for words on a busy picture.', visibleIf: live, options: [{ value: 'soft', label: 'Soft glow' }, { value: 'letters', label: 'Around letters' }] },
    lightFrom: { advanced: true, type: 'number', default: 0, min: 0, max: 1, step: 0.005, label: 'Light words from', hint: 'For a picture that turns dark in part of every section: the words over it are light from here (0 to 1 through the section) until Light words until. Equal = never.', visibleIf: live },
    lightTo: { advanced: true, type: 'number', default: 0, min: 0, max: 1, step: 0.005, label: 'Light words until', visibleIf: live },
    accent: { type: 'json', default: DEFAULT_ACCENT as unknown, label: 'Accent color' },
    mediaSize: {
      advanced: true,
      type: 'enum',
      default: '1280',
      label: 'Media size',
      hint: 'The longest side of the pictures and videos in the exported website.',
      options: [{ value: '720', label: '720' }, { value: '1280', label: '1280' }, { value: '1920', label: '1920' }],
    },
  },
  summary: (p, wired) => {
    const blocks = parseBlocks(p.blocks);
    const slots = blocks.flatMap((b) => (b.type === 'media' ? [b.slot] : []));
    const count = `${blocks.length} ${blocks.length === 1 ? 'block' : 'blocks'}`;
    if (!wired) return count;
    const missing = slots.find((s) => !wired.has(mediaPort(s)));
    if (p.layout === 'live' && !slots.length) return 'Add a Picture block for the live picture';
    if (missing) return `Wire a picture into Media ${missing}`;
    const sound = blocks.some((b) => b.type === 'music');
    if (sound && !wired.has(MUSIC_PORT)) return 'Wire a sound into Music';
    return `${count}, ${slots.length} ${slots.length === 1 ? 'picture' : 'pictures'}${sound ? ', music' : ''}`;
  },
  render: () => ({ page: { kind: 'page' as const } }),
});
