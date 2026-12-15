import type { ParamDef } from '../../engine/types';

/** The text of a setting's tooltip / "i" note: its hint, then "Also called: ..." with the plain words (`aka`) people may know it by. */
export function paramHintText(p: Pick<ParamDef, 'hint'> & { aka?: string[] }): string | undefined {
  const aka = p.aka?.filter(Boolean) ?? [];
  const also = aka.length ? `Also called: ${aka.join(', ')}.` : '';
  const hint = p.hint?.trim() ?? '';
  if (!hint) return also || undefined;
  return also ? `${hint}${/[.!?]$/.test(hint) ? '' : '.'} ${also}` : p.hint;
}
