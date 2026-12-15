import type { AnyNodeDef } from '../../engine/types';

/** Lower-case and fold the UK spelling, so "colour" finds "Color" and vice versa. */
export const fold = (s: string) => s.toLowerCase().replace(/colour/g, 'color').replace(/grey/g, 'gray').replace(/centre/g, 'center');

type Searchable = Pick<AnyNodeDef, 'id' | 'title' | 'description' | 'keywords'>;

const EXACT_BONUS = 1000;
const PREFIX_BONUS = 300;

/** Search score of a node for the folded query tokens (0 = no match). Exact title, then title prefix, then word starts, then the lower tiers. */
export function scoreNode(def: Searchable, tokens: string[]): number {
  const title = fold(def.title);
  const id = def.id.toLowerCase();
  const kw = fold((def.keywords ?? []).join(' '));
  const desc = fold(def.description);
  const whole = tokens.join(' ');
  let total = 0;
  for (const t of tokens) {
    let s = 0;
    if (title.startsWith(t)) s = 100;
    else if (title.split(/[^a-z0-9]+/).some((w) => w.startsWith(t))) s = 85;
    else if (title.includes(t)) s = 70;
    else if (kw.split(' ').some((k) => k.startsWith(t))) s = 55;
    else if (id.includes(t)) s = 45;
    else if (kw.includes(t)) s = 35;
    else if (desc.includes(t)) s = 15;
    if (!s) return 0;
    total += s;
  }
  if (title.trim() === whole) total += EXACT_BONUS;
  else if (title.startsWith(whole)) total += PREFIX_BONUS;
  else if (tokens.length) {
    // A plain-word phrase listed as a keyword ("look file" for LUT) lands near the top, like a title would.
    const phrases = (def.keywords ?? []).map((k) => fold(k).trim());
    if (phrases.includes(whole)) total += PREFIX_BONUS;
    else if (phrases.some((k) => k.startsWith(whole))) total += PREFIX_BONUS / 2;
  }
  return total;
}

/** While searching, the "add an SDF Scene first" hint shows only when nothing else matched but an SDF-only node did. */
export const showSdfSearchHint = (resultsCount: number, setupsCount: number, sdfMatches: boolean) => resultsCount === 0 && setupsCount === 0 && sdfMatches;

/** Game nodes (category `game`) are only ADDED on a game tab or when the project's "Show game nodes in the Add menu" setting is on. Existing ones always load and render. */
export const isGameDef = (d: Pick<AnyNodeDef, 'category'> | undefined | null): boolean => d?.category === 'game';
export const gameNodesAddable = (onGameTab: boolean, project: { showGameNodes?: boolean } | undefined): boolean => onGameTab || !!project?.showGameNodes;
/** The Add menu's rule in one place: keep a definition unless it is a game node and game nodes are not addable here. */
export const addableHere = (d: Pick<AnyNodeDef, 'category'>, onGameTab: boolean, project: { showGameNodes?: boolean } | undefined): boolean => !isGameDef(d) || gameNodesAddable(onGameTab, project);
