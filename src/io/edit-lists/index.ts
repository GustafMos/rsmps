/** Open an edit list from another editor: EDL, Final Cut Pro 7 XML, FCPXML or OTIO. The content decides, not the file name. */
import { readEdl, looksLikeEdl } from './edl';
import { readFcpxml } from './fcpxml';
import { broken, EditListError, finish, LIMITS, tooBig, type EditList, type Read } from './model';
import { readOtio } from './otio';
import { readXmeml } from './xmeml';
import { parseXml } from './xml';

export { EditListError, LIMITS } from './model';
export type { EditList, EditListFormat, ListClip, ListSource } from './model';
export { matchFiles, placeEditList, type FileFacts, type MediaItem } from './place';

export const EDIT_LIST_EXT = ['.edl', '.xml', '.fcpxml', '.otio'];

export const looksLikeEditList = (fileName: string): boolean => EDIT_LIST_EXT.some((e) => fileName.toLowerCase().endsWith(e));

const unknown = (): EditListError => new EditListError('This is not an edit list we can read (EDL, Final Cut XML or OTIO).');

function read(text: string, fileName: string, fps?: number): Read {
  const head = text.slice(0, 1000).replace(/^[\s\uFEFF]+/, '');
  if (head.startsWith('<')) {
    const root = parseXml(text.replace(/^[\s\uFEFF]+/, ''));
    if (root.name === 'xmeml') return readXmeml(root, fileName);
    if (root.name === 'fcpxml') return readFcpxml(root, fileName);
    throw unknown();
  }
  if (head.startsWith('{') || head.startsWith('[')) {
    if (!text.includes('"OTIO_SCHEMA"')) throw unknown();
    return readOtio(text.replace(/^\uFEFF/, ''), fileName);
  }
  if (looksLikeEdl(text)) return readEdl(text, fileName, fps);
  throw unknown();
}

/** `fps` is used for EDLs, which do not state theirs (25 when not given). Throws `EditListError` with one plain sentence. */
export function readEditList(text: string, fileName: string, opts: { fps?: number } = {}): EditList {
  if (text.length > LIMITS.maxChars) throw tooBig();
  try {
    const r = read(text, fileName, opts.fps);
    const list = finish(r, r.fps ?? opts.fps ?? 25);
    if (!list.clips.length && !list.notes.length) throw new EditListError('This edit list has no clips in it.');
    return list;
  } catch (e) {
    if (e instanceof EditListError) throw e;
    throw broken();
  }
}
