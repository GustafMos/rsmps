import type { ColorValue } from '../../engine/types';
import { MAX_LABEL, MAX_LINK, MAX_SECTION_LINKS, MAX_MORE_VIDEOS, MAX_TEXT, MAX_TITLE, DEFAULT_ACCENT, safeHref, videoOf, type SectionItem } from '../../engine/lib/page-blocks';
import { ColorField, TextField } from '../components/fields';
import { hexOf, rgbOf } from '../lib/drag';
import { Icon } from '../components/Icon';

/** The words, videos, links and colours of one project: the Page's Sections block and the Project List edit the same fields. */
export function ProjectFields({ item: s, patch, step }: {
  item: SectionItem;
  /** Typing (merges into one undo step). */
  patch(p: Partial<SectionItem>): void;
  /** One undo step: add, remove. */
  step(p: Partial<SectionItem>): void;
}) {
  return (
    <>
      <TextField large value={s.title} placeholder="Title" onChange={(v) => patch({ title: v.slice(0, MAX_TITLE) })} />
      <TextField large value={s.line} placeholder="One line: who, year" onChange={(v) => patch({ line: v.slice(0, MAX_TITLE * 2) })} />
      <TextField large multiline value={s.text} placeholder="About this project" onChange={(v) => patch({ text: v.slice(0, MAX_TEXT) })} />
      <TextField large value={s.video} placeholder="Video: YouTube or a video file address" onChange={(v) => patch({ video: v.slice(0, MAX_LINK) })} />
      {!!s.video.trim() && !videoOf(s.video) && <p className="rs-page__warn" role="alert">This is not a YouTube video or a video file (.mp4, .webm), so no video is shown.</p>}
      {!!s.video.trim() && (
        <>
          <TextField large value={s.videoName ?? ''} placeholder="Video name, like Trailer" onChange={(v) => patch({ videoName: v.slice(0, MAX_LABEL) })} />
          {(s.videos ?? []).map((l, j) => (
            <div key={j} className="rs-page__link">
              <TextField large value={l.label} placeholder="Video name" onChange={(v) => patch({ videos: s.videos!.map((x, k) => (k === j ? { ...x, label: v.slice(0, MAX_LABEL) } : x)) })} />
              <TextField large value={l.link} placeholder="Video address" onChange={(v) => patch({ videos: s.videos!.map((x, k) => (k === j ? { ...x, link: v.slice(0, MAX_LINK) } : x)) })} />
              <button className="rs-btn rs-btn--icon rs-btn--ghost" aria-label="Remove video" title="Remove video" onClick={() => step({ videos: s.videos!.filter((_, m) => m !== j) })}><Icon name="trash" size={14} /></button>
              {!!l.link.trim() && !videoOf(l.link) && <p className="rs-page__warn" role="alert">This is not a YouTube video or a video file.</p>}
            </div>
          ))}
          <button className="rs-btn" disabled={(s.videos?.length ?? 0) >= MAX_MORE_VIDEOS} onClick={() => step({ videos: [...(s.videos ?? []), { label: '', link: '' }] })}><Icon name="plus" size={14} /> Video</button>
        </>
      )}
      {s.links.map((l, j) => (
        <div key={j} className="rs-page__link">
          <TextField large value={l.label} placeholder="Link text" onChange={(v) => patch({ links: s.links.map((x, k) => (k === j ? { ...x, label: v.slice(0, MAX_LABEL) } : x)) })} />
          <TextField large value={l.link} placeholder="https://…" onChange={(v) => patch({ links: s.links.map((x, k) => (k === j ? { ...x, link: v.slice(0, MAX_LINK) } : x)) })} />
          <button className="rs-btn rs-btn--icon rs-btn--ghost" aria-label="Remove link" title="Remove link" onClick={() => step({ links: s.links.filter((_, m) => m !== j) })}><Icon name="trash" size={14} /></button>
          {!!l.link.trim() && safeHref(l.link) === null && <p className="rs-page__warn" role="alert">This link is not safe and is left out. Start it with https:// or mailto:.</p>}
        </div>
      ))}
      <button className="rs-btn" disabled={s.links.length >= MAX_SECTION_LINKS} onClick={() => step({ links: [...s.links, { label: '', link: '' }] })}><Icon name="plus" size={14} /> Link</button>
      {(['color', 'ink', 'edge'] as const).map((key) => {
        const label = key === 'color' ? 'Panel color' : key === 'ink' ? 'Panel text color' : 'Panel edge color';
        const value = s[key];
        const rgb = value ? rgbOf(value) : null;
        return rgb ? (
          <div key={key} className="rs-page__link">
            <ColorField large label={label} value={[...rgb, 1] as ColorValue} onChange={(c) => patch({ [key]: hexOf(c) })} />
            <button className="rs-btn rs-btn--icon rs-btn--ghost" aria-label={`Remove ${label.toLowerCase()}`} title="Remove" onClick={() => step({ [key]: undefined })}><Icon name="trash" size={14} /></button>
          </div>
        ) : (
          <button key={key} className="rs-btn" onClick={() => step({ [key]: key === 'ink' ? '#ffffff' : DEFAULT_ACCENT })}><Icon name="plus" size={14} /> {label}</button>
        );
      })}
    </>
  );
}
