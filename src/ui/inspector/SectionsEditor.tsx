import { useState } from 'react';
import type { ColorValue } from '../../engine/types';
import { MAX_LABEL, MAX_LINK, MAX_SECTIONS, MAX_SECTION_LINKS, MAX_MORE_VIDEOS, MAX_TEXT, MAX_TITLE, DEFAULT_ACCENT, newSection, safeHref, videoOf, type SectionItem, type SectionsBlock } from '../../engine/lib/page-blocks';
import { ColorField, SelectField, TextField } from '../components/fields';
import { hexOf, rgbOf } from '../lib/drag';
import { Icon } from '../components/Icon';

interface Props {
  block: SectionsBlock;
  live: boolean;
  /** Pictures on this level that could be the stills. */
  sources: { value: string; label: string }[];
  stills: { id: string; label: string }[];
  /** Typing (merges into one undo step). */
  type(items: SectionItem[]): void;
  /** One undo step: add, remove, move. */
  step(items: SectionItem[]): void;
  addStills(value: string): void;
  removeStills(wireId: string): void;
}

/** The list of projects of a Sections block, one open at a time. */
export function SectionsEditor({ block, live, sources, stills, type, step, addStills, removeStills }: Props) {
  const [open, setOpen] = useState(0);
  const items = block.items;
  const patch = (i: number, p: Partial<SectionItem>) => type(items.map((s, k) => (k === i ? { ...s, ...p } : s)));
  const move = (i: number, by: number) => {
    const next = [...items];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    setOpen(i + by);
    step(next);
  };
  return (
    <div className="rs-page__projects">
      {!live && <p className="rs-insp__hint">Choose Layout: Live, full screen to show these over a moving picture.</p>}
      {items.map((s, i) => (
        <div key={i} className="rs-page__project" data-project>
          <div className="rs-page__head">
            <button className="rs-btn rs-btn--ghost rs-page__projname" aria-expanded={open === i} onClick={() => setOpen(open === i ? -1 : i)}>
              {i + 1}. {s.title || 'Untitled'}
            </button>
            {open === i && (
              <>
                <button className="rs-btn rs-btn--icon rs-btn--ghost" disabled={i === 0} aria-label="Move project up" title="Move up" onClick={() => move(i, -1)}><Icon name="chevronDown" size={14} className="rs-page__up" /></button>
                <button className="rs-btn rs-btn--icon rs-btn--ghost" disabled={i === items.length - 1} aria-label="Move project down" title="Move down" onClick={() => move(i, 1)}><Icon name="chevronDown" size={14} /></button>
                <button className="rs-btn rs-btn--icon rs-btn--ghost" aria-label="Remove project" title="Remove" onClick={() => step(items.filter((_, k) => k !== i))}><Icon name="trash" size={14} /></button>
              </>
            )}
          </div>
          {open === i && (
            <>
              <TextField large value={s.title} placeholder="Title" onChange={(v) => patch(i, { title: v.slice(0, MAX_TITLE) })} />
              <TextField large value={s.line} placeholder="One line: who, year" onChange={(v) => patch(i, { line: v.slice(0, MAX_TITLE * 2) })} />
              <TextField large multiline value={s.text} placeholder="About this project" onChange={(v) => patch(i, { text: v.slice(0, MAX_TEXT) })} />
              <TextField large value={s.video} placeholder="Video: YouTube or a video file address" onChange={(v) => patch(i, { video: v.slice(0, MAX_LINK) })} />
              {!!s.video.trim() && !videoOf(s.video) && <p className="rs-page__warn" role="alert">This is not a YouTube video or a video file (.mp4, .webm), so no video is shown.</p>}
              {!!s.video.trim() && (
                <>
                  <TextField large value={s.videoName ?? ''} placeholder="Video name, like Trailer" onChange={(v) => patch(i, { videoName: v.slice(0, MAX_LABEL) })} />
                  {(s.videos ?? []).map((l, j) => (
                    <div key={j} className="rs-page__link">
                      <TextField large value={l.label} placeholder="Video name" onChange={(v) => patch(i, { videos: s.videos!.map((x, k) => (k === j ? { ...x, label: v.slice(0, MAX_LABEL) } : x)) })} />
                      <TextField large value={l.link} placeholder="Video address" onChange={(v) => patch(i, { videos: s.videos!.map((x, k) => (k === j ? { ...x, link: v.slice(0, MAX_LINK) } : x)) })} />
                      <button className="rs-btn rs-btn--icon rs-btn--ghost" aria-label="Remove video" title="Remove video" onClick={() => step(items.map((x, k) => (k === i ? { ...x, videos: x.videos!.filter((_, m) => m !== j) } : x)))}><Icon name="trash" size={14} /></button>
                      {!!l.link.trim() && !videoOf(l.link) && <p className="rs-page__warn" role="alert">This is not a YouTube video or a video file.</p>}
                    </div>
                  ))}
                  <button className="rs-btn" disabled={(s.videos?.length ?? 0) >= MAX_MORE_VIDEOS} onClick={() => step(items.map((x, k) => (k === i ? { ...x, videos: [...(x.videos ?? []), { label: '', link: '' }] } : x)))}><Icon name="plus" size={14} /> Video</button>
                </>
              )}
              {s.links.map((l, j) => (
                <div key={j} className="rs-page__link">
                  <TextField large value={l.label} placeholder="Link text" onChange={(v) => patch(i, { links: s.links.map((x, k) => (k === j ? { ...x, label: v.slice(0, MAX_LABEL) } : x)) })} />
                  <TextField large value={l.link} placeholder="https://…" onChange={(v) => patch(i, { links: s.links.map((x, k) => (k === j ? { ...x, link: v.slice(0, MAX_LINK) } : x)) })} />
                  <button className="rs-btn rs-btn--icon rs-btn--ghost" aria-label="Remove link" title="Remove link" onClick={() => step(items.map((x, k) => (k === i ? { ...x, links: x.links.filter((_, m) => m !== j) } : x)))}><Icon name="trash" size={14} /></button>
                  {!!l.link.trim() && safeHref(l.link) === null && <p className="rs-page__warn" role="alert">This link is not safe and is left out. Start it with https:// or mailto:.</p>}
                </div>
              ))}
              <button className="rs-btn" disabled={s.links.length >= MAX_SECTION_LINKS} onClick={() => step(items.map((x, k) => (k === i ? { ...x, links: [...x.links, { label: '', link: '' }] } : x)))}><Icon name="plus" size={14} /> Link</button>
              {(['color', 'ink', 'edge'] as const).map((key) => {
                const label = key === 'color' ? 'Panel color' : key === 'ink' ? 'Panel text color' : 'Panel edge color';
                const value = s[key];
                const rgb = value ? rgbOf(value) : null;
                return rgb ? (
                  <div key={key} className="rs-page__link">
                    <ColorField large label={label} value={[...rgb, 1] as ColorValue} onChange={(c) => patch(i, { [key]: hexOf(c) })} />
                    <button className="rs-btn rs-btn--icon rs-btn--ghost" aria-label={`Remove ${label.toLowerCase()}`} title="Remove" onClick={() => step(items.map((x, k) => (k === i ? { ...x, [key]: undefined } : x)))}><Icon name="trash" size={14} /></button>
                  </div>
                ) : (
                  <button key={key} className="rs-btn" onClick={() => step(items.map((x, k) => (k === i ? { ...x, [key]: key === 'ink' ? '#ffffff' : DEFAULT_ACCENT } : x)))}><Icon name="plus" size={14} /> {label}</button>
                );
              })}
              <label className="rs-page__still">
                <span>Still number</span>
                <TextField large value={s.still ? String(s.still) : ''} placeholder={String(i + 1)} onChange={(v) => patch(i, { still: Math.max(0, Math.min(10000, Math.round(Number(v)) || 0)) })} />
              </label>
            </>
          )}
        </div>
      ))}
      <button className="rs-btn" disabled={items.length >= MAX_SECTIONS} onClick={() => { setOpen(items.length); step([...items, newSection(items.length + 1)]); }}><Icon name="plus" size={14} /> Project</button>
      <div className="rs-page__stills">
        <span className="rs-page__kind">Stills on project pages</span>
        {stills.map((s) => (
          <div key={s.id} className="rs-page__head">
            <span>{s.label}</span>
            <button className="rs-btn rs-btn--icon rs-btn--ghost" aria-label={`Unwire ${s.label}`} title="Unwire" onClick={() => removeStills(s.id)}><Icon name="trash" size={14} /></button>
          </div>
        ))}
        <SelectField large label="Add stills" value="" options={[{ value: '', label: 'Add from…' }, ...sources]} onChange={(v) => v && addStills(v)} />
        {!stills.length && <p className="rs-insp__hint">Wire a Media Switcher into Stills: its first picture goes with the first project, and so on.</p>}
      </div>
    </div>
  );
}
