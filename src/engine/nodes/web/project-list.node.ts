import { defineNode } from '../../define';
import { parseProjectList, readDrafts, demoProjects } from '../../lib/project-list';
import { PROJECT_LIST_TYPE } from '../../lib/project-list-port';

/** `pictures` and `subjects` are edited per project in the inspector's own panel, never as plain rows. */
const inPanel = () => false;

export default defineNode({
  id: PROJECT_LIST_TYPE,
  title: 'Project List',
  category: 'web',
  description: 'The projects of your website, written once: titles, words, links, tags and pictures. One wire each feeds Page Input, the page world and the Page.',
  keywords: ['projects', 'portfolio', 'works', 'list', 'website', 'page', 'titles', 'names', 'pictures', 'sections', 'catalogue', 'web'],
  guide: {
    does: 'Holds your projects once, so the moving picture and the page always agree.',
    steps: [
      'Add it: five made-up projects are ready. Open one and write your own.',
      'Add the pictures of each project in its card.',
      'Drag Projects onto a Page, its page world and Page Input. Or choose Make a project list on a Page.',
    ],
    seeAlso: ['page', 'page-input', 'disc-gallery', 'endless-road'],
  },
  inputs: {},
  outputs: { projects: { type: 'projects', label: 'Projects' } },
  params: {
    items: { type: 'json', default: [] as unknown, label: 'Projects' },
    pictures: { type: 'assets', default: [] as string[], accept: 'image-video', batch: false, label: 'Pictures', visibleIf: inPanel },
    subjects: { type: 'string', default: '', label: 'Subjects', visibleIf: inPanel },
  },
  summary: (p) => {
    const list = readDrafts(p.items, p.pictures, p.subjects);
    const n = list.reduce((s, d) => s + d.pictures.length, 0);
    const made = !(Array.isArray(p.items) && p.items.length);
    return `${made ? `${demoProjects().length} made-up projects` : `${list.length} projects`}${n ? `, ${n} pictures` : ''}`;
  },
  render(ctx) {
    const { items, pictures, subjects } = ctx.params;
    return { projects: { kind: 'projects', items: parseProjectList(items, pictures, subjects) } };
  },
});
