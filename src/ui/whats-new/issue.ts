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

export function countResults(tries: readonly IssueTry[], r: Results): { works: number; broken: number; idea: number; note: number; untried: number } {
  let works = 0;
  let broken = 0;
  let idea = 0;
  let note = 0;
  for (const t of tries) {
    const x = r[t.id]?.result;
    if (x === 'works') works++;
    else if (x === 'broken') broken++;
    else if (x === 'idea') idea++;
    else if (r[t.id]?.comment.trim()) note++;
  }
  return { works, broken, idea, note, untried: tries.length - works - broken - idea - note };
}

const clip = (s: string, n: number): string => (s.length <= n ? s : `${s.slice(0, Math.max(0, n - 1)).trimEnd()}…`);
const oneLine = (s: string): string => s.replace(/\s+/g, ' ').trim();
const MARK = { works: '✅ Works', broken: '❌ Broken', idea: '💡 Idea', note: '📝 Note' } as const;
const FILE_NOTE = '(full results in the downloaded file)';
const PASTE_NOTE = '(shortened: paste the copied results here for the full text)';

/** The tries that go into a report: Broken, then Ideas, then unmarked tries with a note, then Works. */
function reported(tries: readonly IssueTry[], r: Results): { t: IssueTry; kind: keyof typeof MARK }[] {
  const kindOf = (t: IssueTry) => r[t.id]?.result ?? (r[t.id]?.comment.trim() ? 'note' : null);
  return (['broken', 'idea', 'note', 'works'] as const).flatMap((kind) => tries.filter((t) => kindOf(t) === kind).map((t) => ({ t, kind })));
}

function countLine(version: string, tries: readonly IssueTry[], r: Results): string {
  const c = countResults(tries, r);
  const notes = c.note ? `, ${c.note} note${c.note === 1 ? '' : 's'}` : '';
  return `Tried ${version}: ${c.broken} broken, ${c.idea} idea${c.idea === 1 ? '' : 's'}${notes}, ${c.works} works, ${c.untried} not tried.`;
}

const entryHead = (t: IssueTry, kind: keyof typeof MARK): string => `**${MARK[kind]}: ${t.title}** (\`${t.id}\`, ${t.version})`;
const fileLine = (fileName: string): string => `Also saved on the phone/computer: ${fileName}`;

/** The whole report, nothing shortened: what gets copied, to paste into the GitHub box. */
export function resultsReport(version: string, tries: readonly IssueTry[], r: Results, gpu = 'unknown', userAgent: string = typeof navigator === 'undefined' ? 'unknown' : navigator.userAgent, fileName?: string, appVersion?: string): string {
  const lines: string[] = [countLine(version, tries, r), ''];
  for (const { t, kind } of reported(tries, r)) {
    lines.push(entryHead(t, kind));
    const cm = r[t.id]!.comment.trim();
    if (cm) lines.push(...cm.split(/\r?\n/).map((l) => `> ${l}`.trimEnd()));
    lines.push('');
  }
  if (fileName) lines.push(fileLine(fileName), '');
  return [...lines, '---', ...reportFooter(gpu, userAgent, appVersion)].join('\n');
}

/**
 * The issue for "Send results": only the tries that were marked or have a note, each with title, id, version and the note.
 * `version` is the version that was tried (the project's), `appVersion` the running app (they differ when an older test project is open).
 * The body uses a markdown template (test-results.md): issue forms ignore `body`, which is what left the first issue empty.
 */
export function resultsIssueUrl(version: string, tries: readonly IssueTry[], r: Results, gpu = 'unknown', userAgent: string = typeof navigator === 'undefined' ? 'unknown' : navigator.userAgent, fileName?: string, appVersion?: string): string {
  const title = `Test results ${version}`;
  const footer = reportFooter(gpu, userAgent, appVersion);
  const marked = reported(tries, r);
  const build = (commentMax: number, listMax: number): string => {
    let shortened = marked.length > listMax;
    const lines: string[] = [countLine(version, tries, r), ''];
    marked.slice(0, listMax).forEach(({ t, kind }) => {
      lines.push(entryHead(t, kind));
      const cm = oneLine(r[t.id]!.comment);
      if (cm) {
        const cut = clip(cm, commentMax);
        if (cut !== cm) shortened = true;
        lines.push(`> ${cut}`);
      }
      lines.push('');
    });
    if (marked.length > listMax) lines.push(`…and ${marked.length - listMax} more tries.`, '');
    if (fileName) lines.push(`${fileLine(fileName)} ${shortened ? FILE_NOTE : ''}`.trim(), '');
    else if (shortened) lines.push(PASTE_NOTE, '');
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

/**
 * Copy `text`, waiting at most `ms`: true when it was copied in time. `late` is called if it succeeds afterwards.
 * Call it straight from a tap, the write starts before anything is awaited.
 */
export function copyWithin(text: string, ms = 400, late?: () => void): Promise<boolean> {
  let write: Promise<boolean>;
  try {
    write = navigator.clipboard.writeText(text).then(() => true, () => false);
  } catch {
    return Promise.resolve(false);
  }
  return new Promise((resolve) => {
    let waiting = true;
    const done = (ok: boolean) => {
      if (waiting) {
        waiting = false;
        clearTimeout(timer);
        resolve(ok);
      } else if (ok) late?.();
    };
    const timer = setTimeout(() => {
      waiting = false;
      resolve(false);
    }, ms);
    void write.then(done);
  });
}
