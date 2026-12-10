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

export function countResults(tries: readonly IssueTry[], r: Results): { works: number; broken: number; untried: number } {
  let works = 0;
  let broken = 0;
  for (const t of tries) {
    const x = r[t.id]?.result;
    if (x === 'works') works++;
    else if (x === 'broken') broken++;
  }
  return { works, broken, untried: tries.length - works - broken };
}

const clip = (s: string, n: number): string => (s.length <= n ? s : `${s.slice(0, Math.max(0, n - 1)).trimEnd()}…`);
const oneLine = (s: string): string => s.replace(/\s+/g, ' ').trim();

export function resultsIssueUrl(version: string, tries: readonly IssueTry[], r: Results, gpu = 'unknown', userAgent: string = typeof navigator === 'undefined' ? 'unknown' : navigator.userAgent, fileName?: string): string {
  const c = countResults(tries, r);
  const title = `Test results for ${version}: ${c.works} work, ${c.broken} broken, ${c.untried} not tried`;
  const footer = reportFooter(gpu, userAgent);
  const build = (commentMax: number): { body: string; shortened: boolean } => {
    let shortened = false;
    const lines: string[] = fileName ? [`Please drag the file ${fileName} from your Downloads into this box so the test projects come along.`, ''] : [];
    tries.forEach((t, i) => {
      const rec = r[t.id];
      const mark = rec?.result === 'works' ? '✅' : rec?.result === 'broken' ? '❌' : '⏳';
      lines.push(`${mark} ${i + 1}. ${t.title} (${t.version})`);
      const cm = oneLine(rec?.comment ?? '');
      if (cm) {
        const cut = clip(cm, commentMax);
        if (cut !== cm) shortened = true;
        lines.push(`    ${cut}`);
      }
    });
    if (shortened) lines.push('', '(shortened)');
    return { body: [...lines, '', '---', ...footer].join('\n'), shortened };
  };
  const url = (body: string) => `${BASE}?title=${encodeURIComponent(title)}&labels=beta&body=${encodeURIComponent(body)}`;
  let max = 600;
  let out = url(build(max).body);
  while (out.length > ISSUE_URL_MAX && max > 0) {
    max = max > 40 ? Math.floor(max * 0.7) : max - 10;
    out = url(build(Math.max(0, max)).body);
  }
  return out;
}
