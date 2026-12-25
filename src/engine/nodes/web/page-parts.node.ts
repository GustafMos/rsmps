/** The parts of the Page (lib/part.ts): each holds some of its settings for a live page and sends them in on one wire. */
import { definePart } from '../../lib/part';
import type { AnyNodeDef } from '../../types';
import page from './page.node';

const target = page as unknown as AnyNodeDef;

const guide = (does: string, set: string): NonNullable<AnyNodeDef['guide']> => ({
  does,
  steps: ['Add it next to a Page with Layout Live, or use its + button under Parts there.', 'Check that Part is wired into the page\u2019s Parts.', set],
  seeAlso: ['page'],
});

const live = { layout: 'live' };
const onLive = (p: Record<string, unknown>): boolean => p.layout === 'live';

export default [
  definePart(target, {
    id: 'page-words',
    title: 'Page Words',
    button: 'Words',
    keys: ['textSize', 'wordsAt', 'titleSize', 'lineSize', 'opening', 'bigTitle', 'nameTag', 'captionWhen', 'captionMove', 'captionPlace', 'captionHide', 'wordsStyle', 'wordFill', 'halo', 'haloShape', 'lightFrom', 'lightTo', 'boldName', 'nameFont', 'nameLink', 'lessOnPhone'],
    description: 'How the words of the current project look and move on a live page: their size and place, the opening words, the glow behind them and the name in the corner.',
    keywords: ['website', 'page', 'words', 'text', 'caption', 'title', 'heading', 'size', 'position', 'halo', 'glow', 'motion', 'name'],
    guide: guide('Sets the words on a live page.', 'Turn Title size, or pick a Words position and Opening words.'),
    context: live,
    when: onLive,
  }),
  definePart(target, {
    id: 'page-fonts',
    title: 'Page Fonts',
    button: 'Fonts',
    keys: ['font', 'fontFile', 'bodyFont', 'bodyFile'],
    description: 'The fonts of a live page: one for the titles and one for running text, or your own font files.',
    keywords: ['website', 'page', 'font', 'typeface', 'lettering', 'serif', 'sans', 'woff', 'ttf'],
    guide: guide('Sets the fonts of a live page.', 'Pick a Text font, or choose Font file and add your own.'),
    context: live,
    when: onLive,
  }),
  definePart(target, {
    id: 'project-panel',
    title: 'Project Panel',
    button: 'Panel',
    keys: ['panelSide', 'panelWidth', 'panelHeight', 'panelLook', 'turnTitles', 'related', 'workLayout', 'openPages', 'keepLive', 'pictureOver', 'nextPicture', 'watchText', 'videoOnPicture', 'videoOpens', 'flyIn', 'farFlash', 'lens'],
    description: 'How an open project looks and plays on a live page: the side panel or full page, the next pictures and the video.',
    keywords: ['website', 'page', 'project', 'panel', 'open', 'sheet', 'sidebar', 'video', 'play', 'watch', 'related', 'layout'],
    guide: guide('Sets what a visitor sees when a project opens.', 'Pick a Panel side and Panel look, or type a Watch button word.'),
    context: { ...live, projects: 'beside' },
    when: onLive,
  }),
  definePart(target, {
    id: 'project-index',
    title: 'Project Index',
    button: 'Index',
    keys: ['indexLook', 'indexOrder', 'wideTiles', 'tileStills', 'trailer'],
    description: 'The list of all projects on a live page: its look, the order, and which picture stands on each tile.',
    keywords: ['website', 'page', 'index', 'list', 'grid', 'tiles', 'overview', 'all projects', 'order', 'thumbnails'],
    guide: guide('Sets the list of all projects.', 'Pick an Index look, and type an Index order such as 3 1 2.'),
    context: live,
    when: onLive,
  }),
  definePart(target, {
    id: 'disc-menu',
    title: 'Disc Menu',
    button: 'Disc menu',
    keys: ['menuWords', 'titleFonts', 'menuLooks', 'saverText'],
    description: 'Opens projects from a big title and a list to choose from, like a film disc, and sets its words, fonts and layouts.',
    keywords: ['website', 'page', 'disc', 'dvd', 'menu', 'scenes', 'chapters', 'screensaver'],
    guide: guide('Turns the projects of a live page into a disc menu.', 'Change the Menu words, or type a Screensaver word.'),
    context: { ...live, projects: 'disc' },
    sets: { projects: 'disc' },
    when: onLive,
  }),
  definePart(target, {
    id: 'page-hints',
    title: 'Page Hints',
    button: 'Hints',
    keys: ['hint', 'touchHint', 'hintMoves', 'hintPlace', 'tapRing'],
    description: 'The small helps for a visitor of a live page: a few words on what to do, and a ring where a tap lands.',
    keywords: ['website', 'page', 'hint', 'help', 'instructions', 'swipe', 'scroll', 'touch', 'tap', 'ring'],
    guide: guide('Tells a visitor what to do.', 'Type a Hint such as Swipe it.'),
    summary: (p) => String(p.hint ?? '').trim() || 'type a hint',
    context: live,
    when: onLive,
  }),
  definePart(target, {
    id: 'message-form',
    title: 'Message Form',
    button: 'Message form',
    keys: ['mailForm', 'mailChoices', 'mailWords'],
    description: 'A short form on an About me sub page that writes a mail in the visitor\u2019s own mail program.',
    keywords: ['website', 'page', 'contact', 'form', 'mail', 'email', 'message', 'booking', 'about'],
    guide: {
      does: 'Adds a short contact form to an About me page.',
      steps: ['On a Page wired in as a sub page, set Sub page look to About me and give it a mail button.', 'Press + Message form under Parts there.', 'Type a question and its answers into Form choices.'],
      seeAlso: ['page'],
    },
    context: { subLook: 'about' },
    defaults: { mailForm: true },
    when: (p) => p.subLook === 'about',
  }),
];
