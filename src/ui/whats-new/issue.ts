/** The GitHub page for sending test results. Nothing is sent from here: the page opens, and the person presses Submit themselves. */
import { reportFooter } from '../lib/bugReport';
import type { Results } from './results';

export interface IssueTry {
  id: string;
  version: string;
  title: string;
}

export const ISSUE_URL_MAX = 7500;
const BASE = 'https://github.com/GustafMos/rsmps/issues/new';

export function countResults(tries: readonly IssueTry[], r: Results): { works: number; broken: number; idea: number; untried: number } {
  let works = 0;
  let broken = 0;
  let idea = 0;
  for (const t of tries) {
    const x = r[t.id]?.result;
    if (x === 'works') works++;
    else if (x === 'broken') broken++;
    else if (x === 'idea') idea++;
  }
  return { works, broken, idea, untried: tries.length - works - broken - idea };
}

const clip = (s: string, n: number): string => (s.length <= n ? s : `${s.slice(0, Math.max(0, n - 1)).trimEnd()}…`);
const oneLine = (s: string): string => s.replace(/\s+/g, ' ').trim();
const MARK = { works: '✅ Works', broken: '❌ Broken', idea: '💡 Idea' } as const;
const FULL_NOTE = '(full results in the downloaded file)';

/**
 * The issue for "Send results": only the tries that were marked (Broken first, then Ideas, then Works), each with title, id, version and the note.
 * `version` is the version that was tried (the project's), `appVersion` the running app (they differ when an older test project is open).
 * The body uses a markdown template (test-results.md): issue forms ignore `body`, which is what left the first issue empty.
 */
export function resultsIssueUrl(version: string, tries: readonly IssueTry[], r: Results, gpu = 'unknown', userAgent: string = typeof navigator === 'undefined' ? 'unknown' : navigator.userAgent, fileName?: string, appVersion?: string): string {
  const c = countResults(tries, r);
  const title = `Test results ${version}`;
  const footer = reportFooter(gpu, userAgent, appVersion);
  const order = ['broken', 'idea', 'works'] as const;
  const marked = order.flatMap((k) => tries.filter((t) => r[t.id]?.result === k));
  const build = (commentMax: number, listMax: number): string => {
    let shortened = marked.length > listMax;
    const lines: string[] = [`Tried ${version}: ${c.broken} broken, ${c.idea} idea${c.idea === 1 ? '' : 's'}, ${c.works} works, ${c.untried} not tried.`, ''];
    marked.slice(0, listMax).forEach((t) => {
      const rec = r[t.id]!;
      lines.push(`**${MARK[rec.result as keyof typeof MARK]}: ${t.title}** (\`${t.id}\`, ${t.version})`);
      const cm = oneLine(rec.comment);
      if (cm) {
        const cut = clip(cm, commentMax);
        if (cut !== cm) shortened = true;
        lines.push(`> ${cut}`);
      }
      lines.push('');
    });
    if (marked.length > listMax) lines.push(`…and ${marked.length - listMax} more marked tries.`, '');
    if (fileName) lines.push(`Also saved on the phone/computer: ${fileName} ${shortened ? FULL_NOTE : ''}`.trim(), '');
    else if (shortened) lines.push(FULL_NOTE, '');
    return [...lines, '---', ...footer].join('\n');
  };
  const url = (body: string) => `${BASE}?template=test-results.md&title=${encodeURIComponent(title)}&labels=beta&body=${encodeURIComponent(body)}`;
  let max = 600;
  let list = marked.length;
  let out = url(build(max, list));
  while (out.length > ISSUE_URL_MAX && (max > 0 || list > 1)) {
    if (max > 0) max = max > 40 ? Math.floor(max * 0.7) : Math.max(0, max - 10);
    else list = Math.max(1, Math.floor(list * 0.8));
    out = url(build(max, list));
  }
  return out;
}
