/** Entry for scripts/gen-handbook.mjs: the whole handbook as files (Markdown and HTML), keyed by path inside the handbook folder. */
import { createRegistry } from '../cli/nodes';
import { TEMPLATES } from '../io/templates';
import { buildHandbook, fileFor, pageToHtml, pageToMarkdown, searchIndex } from './handbook';

export function handbookFiles(format: 'md' | 'html', appUrl?: string): Record<string, string> {
  const registry = createRegistry();
  const hb = buildHandbook(registry, TEMPLATES);
  const out: Record<string, string> = {};
  for (const p of hb.pages.values()) out[fileFor(p.id, format)] = format === 'md' ? pageToMarkdown(hb, p) : pageToHtml(hb, p, { appUrl });
  if (format === 'html') out['search.json'] = JSON.stringify(searchIndex(hb));
  return out;
}
